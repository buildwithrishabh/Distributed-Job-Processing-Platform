import { describe, it, expect, vi, beforeEach } from "vitest";
import { createRequire } from "module";
const require = createRequire(import.meta.url);

let capturedProcessor;
const capturedHandlers = {};
const mockWorkerInstance = {
  on: vi.fn((event, handler) => {
    capturedHandlers[event] = handler;
  }),
  close: vi.fn(),
};

const MockWorker = vi.fn(function (queueName, processor, opts) {
  capturedProcessor = processor;
  this.queueName = queueName;
  this.opts = opts;
  return mockWorkerInstance;
});

const mockJobModel = {
  findOne: vi.fn(),
  findOneAndUpdate: vi.fn(),
};

const mockScheduleModel = {
  findOneAndUpdate: vi.fn(),
};

const mockScheduleExecutionModel = {
  findOneAndUpdate: vi.fn(),
};

const mockProcessors = {
  processJobDispatch: vi.fn(),
};

const mockLock = {
  acquireLock: vi.fn(),
  releaseLock: vi.fn(),
};

require.cache[require.resolve("bullmq")] = {
  id: require.resolve("bullmq"),
  filename: require.resolve("bullmq"),
  loaded: true,
  exports: {
    Worker: MockWorker,
    Queue: vi.fn(function () {}),
    UnrecoverableError: class UnrecoverableError extends Error {},
  },
};

require.cache[require.resolve("../../../src/models/job")] = {
  id: require.resolve("../../../src/models/job"),
  filename: require.resolve("../../../src/models/job"),
  loaded: true,
  exports: mockJobModel,
};

require.cache[require.resolve("../../../src/models/schedule")] = {
  id: require.resolve("../../../src/models/schedule"),
  filename: require.resolve("../../../src/models/schedule"),
  loaded: true,
  exports: mockScheduleModel,
};

require.cache[require.resolve("../../../src/models/scheduleExecution")] = {
  id: require.resolve("../../../src/models/scheduleExecution"),
  filename: require.resolve("../../../src/models/scheduleExecution"),
  loaded: true,
  exports: mockScheduleExecutionModel,
};

require.cache[require.resolve("../../../src/processors")] = {
  id: require.resolve("../../../src/processors"),
  filename: require.resolve("../../../src/processors"),
  loaded: true,
  exports: mockProcessors,
};

require.cache[require.resolve("../../../src/utils/lock")] = {
  id: require.resolve("../../../src/utils/lock"),
  filename: require.resolve("../../../src/utils/lock"),
  loaded: true,
  exports: mockLock,
};

delete require.cache[require.resolve("../../../src/worker/jobWorker")];
const { createJobWorker } = require("../../../src/worker/jobWorker");
const { JOB_STATUS } = require("../../../src/config/constant");

describe("Worker: jobWorker", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.keys(capturedHandlers).forEach((k) => delete capturedHandlers[k]);
    createJobWorker("worker_test_1", 5);
  });

  it("should throw if distributed lock cannot be acquired (duplicate execution prevention)", async () => {
    mockLock.acquireLock.mockResolvedValue(null);

    await expect(
      capturedProcessor({ data: { jobId: "job_1", type: "email", payload: {} } })
    ).rejects.toThrow("Could not acquire lock for job: job_1");

    expect(mockJobModel.findOne).not.toHaveBeenCalled();
  });

  it("should skip execution and release lock when job is not found in DB", async () => {
    mockLock.acquireLock.mockResolvedValue("tok-1");
    mockJobModel.findOne.mockResolvedValue(null);

    const res = await capturedProcessor({ data: { jobId: "job_missing", type: "email", payload: {} } });

    expect(res).toEqual({ skipped: true, reason: "Job not found in database" });
    expect(mockLock.releaseLock).toHaveBeenCalledWith("worker:job:job_missing", "tok-1");
  });

  it("should skip execution when job is already COMPLETED or CANCELLED", async () => {
    mockLock.acquireLock.mockResolvedValue("tok-2");
    mockJobModel.findOne.mockResolvedValueOnce({ jobId: "job_done", status: JOB_STATUS.COMPLETED });

    const res1 = await capturedProcessor({ data: { jobId: "job_done", type: "email", payload: {} } });
    expect(res1).toEqual({ skipped: true, reason: "Job already completed" });

    mockJobModel.findOne.mockResolvedValueOnce({ jobId: "job_can", status: JOB_STATUS.CANCELLED });
    const res2 = await capturedProcessor({ data: { jobId: "job_can", type: "email", payload: {} } });
    expect(res2).toEqual({ skipped: true, reason: "Job was cancelled by user" });
    expect(mockProcessors.processJobDispatch).not.toHaveBeenCalled();
  });

  it("should execute job, mark COMPLETED, update scheduleExecution, and release lock", async () => {
    mockLock.acquireLock.mockResolvedValue("tok-3");
    mockJobModel.findOne.mockResolvedValue({ jobId: "job_ok", status: JOB_STATUS.PENDING });
    mockJobModel.findOneAndUpdate
      .mockResolvedValueOnce({ jobId: "job_ok", status: JOB_STATUS.PROCESSING, scheduleId: "sched_1" })
      .mockResolvedValueOnce({ jobId: "job_ok", status: JOB_STATUS.COMPLETED });
    mockProcessors.processJobDispatch.mockResolvedValue({ delivered: true });
    mockScheduleExecutionModel.findOneAndUpdate.mockResolvedValue({});

    const bullJob = { data: { jobId: "job_ok", type: "email", payload: { to: "a@b.com", subject: "Hi" } } };
    const res = await capturedProcessor(bullJob);

    expect(res).toEqual({ success: true, jobId: "job_ok", result: { delivered: true } });
    expect(mockScheduleExecutionModel.findOneAndUpdate).toHaveBeenCalledWith(
      { jobId: "job_ok" },
      { status: "COMPLETED" }
    );
    expect(mockLock.releaseLock).toHaveBeenCalledWith("worker:job:job_ok", "tok-3");
  });

  it("should release lock even when processor throws an error", async () => {
    mockLock.acquireLock.mockResolvedValue("tok-4");
    mockJobModel.findOne.mockResolvedValue({ jobId: "job_err", status: JOB_STATUS.PENDING });
    mockJobModel.findOneAndUpdate.mockResolvedValueOnce({ jobId: "job_err", status: JOB_STATUS.PROCESSING });
    mockProcessors.processJobDispatch.mockRejectedValue(new Error("SMTP down"));

    await expect(
      capturedProcessor({ data: { jobId: "job_err", type: "email", payload: {} } })
    ).rejects.toThrow("SMTP down");

    expect(mockLock.releaseLock).toHaveBeenCalledWith("worker:job:job_err", "tok-4");
  });

  it("should mark job RETRYING on transient failure when attempts remain", async () => {
    mockJobModel.findOneAndUpdate.mockResolvedValue({ jobId: "job_retry", status: JOB_STATUS.RETRYING });

    await capturedHandlers.failed(
      { data: { jobId: "job_retry" }, attemptsMade: 1, opts: { attempts: 3 } },
      new Error("Temporary network error")
    );

    expect(mockJobModel.findOneAndUpdate).toHaveBeenCalledWith(
      { jobId: "job_retry", status: { $nin: [JOB_STATUS.COMPLETED, JOB_STATUS.CANCELLED] } },
      expect.objectContaining({ status: JOB_STATUS.RETRYING }),
      { new: true }
    );
    expect(mockScheduleModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("should mark job DEAD and update schedule failureCount when max attempts exhausted or UnrecoverableError", async () => {
    mockJobModel.findOneAndUpdate.mockResolvedValue({
      jobId: "job_dead",
      status: JOB_STATUS.DEAD,
      scheduleId: "sched_99",
    });
    mockScheduleExecutionModel.findOneAndUpdate.mockResolvedValue({});
    mockScheduleModel.findOneAndUpdate.mockResolvedValue({});

    const unrecErr = new Error("Invalid email");
    unrecErr.name = "UnrecoverableError";

    await capturedHandlers.failed(
      { data: { jobId: "job_dead" }, attemptsMade: 1, opts: { attempts: 3 } },
      unrecErr
    );

    expect(mockJobModel.findOneAndUpdate).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: JOB_STATUS.DEAD }),
      { new: true }
    );
    expect(mockScheduleExecutionModel.findOneAndUpdate).toHaveBeenCalledWith(
      { jobId: "job_dead" },
      { status: "FAILED", error: "Invalid email" }
    );
    expect(mockScheduleModel.findOneAndUpdate).toHaveBeenCalledWith(
      { scheduleId: "sched_99" },
      { $inc: { failureCount: 1 } }
    );
  });

  it("should handle MongoDB failure inside worker 'failed' handler without throwing", async () => {
    mockJobModel.findOneAndUpdate.mockRejectedValue(new Error("Mongo disconnected"));

    await expect(
      capturedHandlers.failed(
        { data: { jobId: "job_db_down" }, attemptsMade: 3, opts: { attempts: 3 } },
        new Error("Task failed")
      )
    ).resolves.toBeUndefined();
  });
});
