import { describe, it, expect, vi, beforeEach } from "vitest";
import { createRequire } from "module";
const require = createRequire(import.meta.url);

const mockJobModel = {
  find: vi.fn(),
};

const mockQueueModule = {
  jobQueue: {
    getJob: vi.fn(),
  },
  addJobToQueue: vi.fn(),
};

require.cache[require.resolve("../../../src/models/job")] = {
  id: require.resolve("../../../src/models/job"),
  filename: require.resolve("../../../src/models/job"),
  loaded: true,
  exports: mockJobModel,
};

require.cache[require.resolve("../../../src/queues/job.queue")] = {
  id: require.resolve("../../../src/queues/job.queue"),
  filename: require.resolve("../../../src/queues/job.queue"),
  loaded: true,
  exports: mockQueueModule,
};

delete require.cache[require.resolve("../../../src/cron/orphanJobSweeper")];
const { recoverOrphanJobs, startOrphanJobSweeper } = require("../../../src/cron/orphanJobSweeper");

describe("Cron: orphanJobSweeper", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should re-enqueue stuck PENDING jobs that are missing from BullMQ", async () => {
    const orphanJob = { jobId: "job_orphan_1", type: "email" };
    const existingJob = { jobId: "job_present_2", type: "email" };

    mockJobModel.find.mockReturnValue({
      limit: vi.fn().mockResolvedValue([orphanJob, existingJob]),
    });

    mockQueueModule.jobQueue.getJob
      .mockResolvedValueOnce(null) // orphan
      .mockResolvedValueOnce({ id: "job_present_2" }); // already in BullMQ

    mockQueueModule.addJobToQueue.mockResolvedValue({ id: "job_orphan_1" });

    await recoverOrphanJobs();

    expect(mockQueueModule.addJobToQueue).toHaveBeenCalledTimes(1);
    expect(mockQueueModule.addJobToQueue).toHaveBeenCalledWith(orphanJob);
  });

  it("should continue recovering remaining jobs if one job fails to re-enqueue", async () => {
    const job1 = { jobId: "job_fail_1" };
    const job2 = { jobId: "job_ok_2" };

    mockJobModel.find.mockReturnValue({
      limit: vi.fn().mockResolvedValue([job1, job2]),
    });

    mockQueueModule.jobQueue.getJob.mockResolvedValue(null);
    mockQueueModule.addJobToQueue
      .mockRejectedValueOnce(new Error("Redis write timeout"))
      .mockResolvedValueOnce({ id: "job_ok_2" });

    await expect(recoverOrphanJobs()).resolves.toBeUndefined();
    expect(mockQueueModule.addJobToQueue).toHaveBeenCalledTimes(2);
  });

  it("should handle DB query failures gracefully and allow starting/stopping sweeper", async () => {
    mockJobModel.find.mockReturnValue({
      limit: vi.fn().mockRejectedValue(new Error("Mongo unavailable")),
    });

    const stop = startOrphanJobSweeper();
    expect(typeof stop).toBe("function");
    stop();
  });
});
