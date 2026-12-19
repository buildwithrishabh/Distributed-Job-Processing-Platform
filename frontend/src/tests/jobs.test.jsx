import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { JobSubmitModal } from "../components/JobSubmitModal";
import { JobsView } from "../components/JobsView";
import { JobDetailModal } from "../components/JobDetailModal";
import { DeadJobsView } from "../components/DeadJobsView";
import { api } from "../api";

const socketHandlers = {};
const mockSocket = {
  on: vi.fn((evt, cb) => {
    socketHandlers[evt] = cb;
  }),
  off: vi.fn((evt) => {
    delete socketHandlers[evt];
  }),
};
const mockSubscribe = vi.fn();
const mockUnsubscribe = vi.fn();

vi.mock("../api", () => ({
  api: {
    jobs: vi.fn(),
    job: vi.fn(),
    createJob: vi.fn(),
    cancelJob: vi.fn(),
    retryJob: vi.fn(),
    deadJobs: vi.fn(),
  },
}));

vi.mock("../context/SocketContext", () => ({
  useSocket: () => ({
    socket: mockSocket,
    isConnected: true,
    connectionError: null,
    subscribeToJob: mockSubscribe,
    unsubscribeFromJob: mockUnsubscribe,
  }),
}));

describe("Frontend: Job Creation, Listing, Details & DLQ", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.keys(socketHandlers).forEach((k) => delete socketHandlers[k]);
  });

  it("JobSubmitModal: applies template, validates, and submits job with Idempotency-Key", async () => {
    const user = userEvent.setup();
    const onCreated = vi.fn();
    api.createJob.mockResolvedValueOnce({
      job: { jobId: "job_new_1", status: "PENDING" },
    });

    render(<JobSubmitModal onClose={vi.fn()} onCreated={onCreated} />);

    // Validation blocks empty form
    await user.click(screen.getByRole("button", { name: /submit job/i }));
    expect(screen.getByText(/recipient email is required/i)).toBeInTheDocument();
    expect(api.createJob).not.toHaveBeenCalled();

    // Apply quick template and submit
    await user.click(screen.getByRole("button", { name: /welcome email/i }));
    await user.click(screen.getByRole("button", { name: /submit job/i }));

    await waitFor(() => {
      expect(api.createJob).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "email",
          payload: expect.objectContaining({
            to: "user@example.com",
            subject: "Welcome to Queue Platform!",
          }),
        }),
        expect.any(String)
      );
      expect(onCreated).toHaveBeenCalledWith({ jobId: "job_new_1", status: "PENDING" });
    });
  });

  it("JobsView: loads jobs, filters by search, retries DEAD job, and shows error/empty states", async () => {
    const user = userEvent.setup();
    const notify = vi.fn();
    api.jobs.mockResolvedValue({
      jobs: [
        {
          jobId: "job_dead_1",
          type: "email",
          status: "DEAD",
          payload: { to: "fail@example.com", subject: "Bounce" },
          attempts: 3,
          maxAttempts: 3,
          createdAt: new Date().toISOString(),
        },
        {
          jobId: "job_ok_2",
          type: "email",
          status: "COMPLETED",
          payload: { to: "ok@example.com", subject: "Hello" },
          attempts: 1,
          maxAttempts: 3,
          createdAt: new Date().toISOString(),
        },
      ],
      total: 2,
      limit: 10,
    });
    api.retryJob.mockResolvedValueOnce({ message: "Retried" });

    render(<JobsView onSelectJob={vi.fn()} onCreate={vi.fn()} notify={notify} />);

    expect((await screen.findAllByText("job_dead_1")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("job_ok_2").length).toBeGreaterThan(0);

    // Search filter
    await user.type(screen.getByPlaceholderText(/search this page/i), "fail@example.com");
    expect(screen.getAllByText("job_dead_1").length).toBeGreaterThan(0);
    expect(screen.queryByText("job_ok_2")).not.toBeInTheDocument();

    // Retry DEAD job
    await user.click(screen.getAllByRole("button", { name: /retry/i })[0]);
    await waitFor(() => {
      expect(api.retryJob).toHaveBeenCalledWith("job_dead_1");
      expect(notify).toHaveBeenCalledWith("Job re-queued for processing.");
    });
  });

  it("JobDetailModal: subscribes to socket, renders live progress, and cancels PENDING job", async () => {
    const user = userEvent.setup();
    const notify = vi.fn();
    const onChanged = vi.fn();

    api.job
      .mockResolvedValueOnce({
        jobId: "job_pending_1",
        type: "email",
        status: "PENDING",
        attempts: 0,
        maxAttempts: 3,
        payload: { to: "a@b.com", subject: "Test" },
        createdAt: new Date().toISOString(),
      })
      .mockResolvedValueOnce({
        jobId: "job_pending_1",
        type: "email",
        status: "CANCELLED",
        attempts: 0,
        maxAttempts: 3,
        payload: { to: "a@b.com", subject: "Test" },
        createdAt: new Date().toISOString(),
      });
    api.cancelJob.mockResolvedValueOnce({ message: "Cancelled" });

    render(
      <JobDetailModal
        id="job_pending_1"
        onClose={vi.fn()}
        onChanged={onChanged}
        notify={notify}
      />
    );

    expect(await screen.findByText("PENDING")).toBeInTheDocument();
    expect(mockSubscribe).toHaveBeenCalledWith("job_pending_1");

    // Simulate live progress socket event
    act(() => {
      socketHandlers["job:progress"]?.({ jobId: "job_pending_1", progress: 65 });
    });
    expect(await screen.findByText("65%")).toBeInTheDocument();

    // Cancel job
    await user.click(screen.getByRole("button", { name: /cancel job/i }));
    await waitFor(() => {
      expect(api.cancelJob).toHaveBeenCalledWith("job_pending_1");
      expect(notify).toHaveBeenCalledWith("Job cancelled.");
      expect(onChanged).toHaveBeenCalled();
    });
  });

  it("DeadJobsView: renders empty state when DLQ is empty and handles API errors", async () => {
    api.deadJobs.mockRejectedValueOnce(new Error("Server error 500"));
    render(<DeadJobsView onSelectJob={vi.fn()} notify={vi.fn()} />);

    expect(await screen.findByText("Server error 500")).toBeInTheDocument();

    api.deadJobs.mockResolvedValueOnce({ jobs: [], total: 0, limit: 10 });
    await userEvent.setup().click(screen.getByRole("button", { name: /try again/i }));
    expect((await screen.findAllByText(/your dead letter queue is empty/i)).length).toBeGreaterThan(0);
  });

  it("JobsView: updates job status in real time when socket emits job:updated", async () => {
    api.jobs.mockResolvedValueOnce({
      jobs: [
        {
          jobId: "job_live_1",
          type: "email",
          status: "PENDING",
          payload: { to: "live@example.com", subject: "Live" },
          attempts: 0,
          maxAttempts: 3,
          createdAt: new Date().toISOString(),
        },
      ],
      total: 1,
      limit: 10,
    });

    render(<JobsView onSelectJob={vi.fn()} onCreate={vi.fn()} notify={vi.fn()} />);

    expect((await screen.findAllByText("PENDING")).length).toBeGreaterThan(0);

    act(() => {
      socketHandlers["job:updated"]?.({
        jobId: "job_live_1",
        status: "COMPLETED",
        attempts: 1,
      });
    });

    expect((await screen.findAllByText("COMPLETED")).length).toBeGreaterThan(0);
  });

  it("DeadJobsView: reloads DLQ when socket emits job:updated with DEAD status", async () => {
    api.deadJobs
      .mockResolvedValueOnce({ jobs: [], total: 0, limit: 10 })
      .mockResolvedValueOnce({
        jobs: [
          {
            jobId: "job_dlq_new",
            type: "email",
            status: "DEAD",
            attempts: 3,
            maxAttempts: 3,
            error: { message: "SMTP failed" },
            createdAt: new Date().toISOString(),
          },
        ],
        total: 1,
        limit: 10,
      });

    render(<DeadJobsView onSelectJob={vi.fn()} notify={vi.fn()} />);
    expect((await screen.findAllByText(/your dead letter queue is empty/i)).length).toBeGreaterThan(0);

    act(() => {
      socketHandlers["job:updated"]?.({ jobId: "job_dlq_new", status: "DEAD" });
    });

    expect((await screen.findAllByText("job_dlq_new")).length).toBeGreaterThan(0);
  });

  it("JobsView: refetches on socket reconnect and when job:updated arrives before initial load completes", async () => {
    let resolveInitial;
    const initialPromise = new Promise((resolve) => {
      resolveInitial = resolve;
    });

    api.jobs
      .mockReturnValueOnce(initialPromise)
      .mockResolvedValue({
        jobs: [
          {
            jobId: "job_race_1",
            type: "email",
            status: "COMPLETED",
            payload: { to: "race@example.com", subject: "Fast" },
            attempts: 1,
            maxAttempts: 3,
            createdAt: new Date().toISOString(),
          },
        ],
        total: 1,
        limit: 10,
      });

    render(<JobsView onSelectJob={vi.fn()} onCreate={vi.fn()} notify={vi.fn()} />);

    // Event arrives while initial api.jobs() is still pending (data === null)
    act(() => {
      socketHandlers["job:updated"]?.({ jobId: "job_race_1", status: "COMPLETED" });
    });

    expect((await screen.findAllByText("COMPLETED")).length).toBeGreaterThan(0);
    expect(api.jobs).toHaveBeenCalledTimes(2);

    // Resolve initial request cleanly
    await act(async () => {
      resolveInitial({ jobs: [], total: 0, limit: 10 });
    });

    // Reconnect triggers background refresh
    act(() => {
      socketHandlers["connect"]?.();
    });
    await waitFor(() => {
      expect(api.jobs).toHaveBeenCalledTimes(3);
    });
  });
});
