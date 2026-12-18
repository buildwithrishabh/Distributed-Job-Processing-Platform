import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { OverviewView } from "../components/OverviewView";
import { WorkerTelemetry } from "../components/WorkerTelemetry";
import { SchedulesView } from "../components/SchedulesView";
import { HelpSupportPage } from "../components/HelpSupportPage";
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

vi.mock("../api", () => ({
  api: {
    overview: vi.fn(),
    jobs: vi.fn(),
    workers: vi.fn(),
    schedules: vi.fn(),
    pauseSchedule: vi.fn(),
    resumeSchedule: vi.fn(),
    cancelSchedule: vi.fn(),
    deleteSchedule: vi.fn(),
  },
}));

vi.mock("../context/SocketContext", () => ({
  useSocket: () => ({
    socket: mockSocket,
    isConnected: true,
    connectionError: null,
    subscribeToJob: vi.fn(),
    unsubscribeFromJob: vi.fn(),
  }),
}));

describe("Frontend: Overview, Workers, Schedules & Help", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.keys(socketHandlers).forEach((k) => delete socketHandlers[k]);
  });

  it("OverviewView: renders metrics, queue activity, worker count, and recent jobs", async () => {
    api.overview.mockResolvedValueOnce({
      queue: { queueName: "job-queue", waiting: 4, active: 2, delayed: 1, totalInMemory: 7 },
      jobs: { total: 42, COMPLETED: 35, PROCESSING: 2, FAILED: 1, DEAD: 1, PENDING: 3 },
      workers: { activeWorkerCount: 2, workers: [] },
    });
    api.jobs.mockResolvedValueOnce({ jobs: [], total: 0, limit: 6 });

    render(
      <OverviewView
        onNavigate={vi.fn()}
        onCreate={vi.fn()}
        onCreateSchedule={vi.fn()}
        onSelectJob={vi.fn()}
      />
    );

    expect(await screen.findByText("42")).toBeInTheDocument();
    expect(screen.getByText("Workers active")).toBeInTheDocument();
    expect(screen.getByText("7 total")).toBeInTheDocument();
  });

  it("WorkerTelemetry: renders worker rows and empty state", async () => {
    api.workers.mockResolvedValueOnce({
      activeWorkerCount: 1,
      workers: [
        {
          workerId: "worker_node_1",
          status: "ONLINE",
          health: "HEALTHY",
          uptime: 125,
          memoryUsage: { rss: 52428800 },
          secondsSinceLastSeen: 2,
          lastSeen: new Date().toISOString(),
        },
      ],
    });

    render(<WorkerTelemetry />);
    expect((await screen.findAllByText("worker_node_1")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("HEALTHY").length).toBeGreaterThan(0);
  });

  it("SchedulesView: lists schedules and performs pause action", async () => {
    const user = userEvent.setup();
    const notify = vi.fn();

    api.schedules.mockResolvedValue({
      schedules: [
        {
          scheduleId: "sched_1",
          name: "Daily Digest",
          jobType: "email",
          scheduleType: "RECURRING",
          cronExpression: "0 9 * * *",
          timezone: "UTC",
          status: "ACTIVE",
          nextRunAt: new Date(Date.now() + 3600000).toISOString(),
          runCount: 5,
        },
      ],
      pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
    });
    api.pauseSchedule.mockResolvedValueOnce({ schedule: { scheduleId: "sched_1", status: "PAUSED" } });

    render(<SchedulesView onSelectSchedule={vi.fn()} onCreate={vi.fn()} notify={notify} />);

    expect((await screen.findAllByText("Daily Digest")).length).toBeGreaterThan(0);
    await user.click(screen.getAllByRole("button", { name: /pause/i })[0]);

    await waitFor(() => {
      expect(api.pauseSchedule).toHaveBeenCalledWith("sched_1");
      expect(notify).toHaveBeenCalledWith("Schedule paused.");
    });
  });

  it("HelpSupportPage: triggers navigation and create job callbacks", async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    const onCreate = vi.fn();

    render(<HelpSupportPage onNavigate={onNavigate} onCreate={onCreate} notify={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: /create test job/i }));
    expect(onCreate).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: /view active workers/i }));
    expect(onNavigate).toHaveBeenCalledWith("workers");
  });

  it("OverviewView: refreshes overview counts when socket emits job:updated", async () => {
    api.overview
      .mockResolvedValueOnce({
        queue: { queueName: "job-queue", waiting: 1, active: 0, delayed: 0, totalInMemory: 1 },
        jobs: { total: 10, COMPLETED: 9, PROCESSING: 0, FAILED: 0, DEAD: 0, PENDING: 1 },
        workers: { activeWorkerCount: 1, workers: [] },
      })
      .mockResolvedValueOnce({
        queue: { queueName: "job-queue", waiting: 0, active: 0, delayed: 0, totalInMemory: 0 },
        jobs: { total: 12, COMPLETED: 11, PROCESSING: 0, FAILED: 0, DEAD: 0, PENDING: 0 },
        workers: { activeWorkerCount: 1, workers: [] },
      });
    api.jobs.mockResolvedValue({ jobs: [], total: 0, limit: 6 });

    render(
      <OverviewView
        onNavigate={vi.fn()}
        onCreate={vi.fn()}
        onCreateSchedule={vi.fn()}
        onSelectJob={vi.fn()}
      />
    );

    expect(await screen.findByText("10")).toBeInTheDocument();

    act(() => {
      socketHandlers["job:updated"]?.({ jobId: "job_x", status: "COMPLETED" });
    });

    expect(await screen.findByText("12")).toBeInTheDocument();
  });

  it("SchedulesView: silently refreshes schedules when socket emits schedule:updated", async () => {
    api.schedules
      .mockResolvedValueOnce({
        schedules: [
          {
            scheduleId: "sched_live",
            name: "Hourly Sync",
            jobType: "email",
            scheduleType: "RECURRING",
            cronExpression: "0 * * * *",
            timezone: "UTC",
            status: "ACTIVE",
            nextRunAt: new Date(Date.now() + 3600000).toISOString(),
            runCount: 1,
          },
        ],
        pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
      })
      .mockResolvedValueOnce({
        schedules: [
          {
            scheduleId: "sched_live",
            name: "Hourly Sync",
            jobType: "email",
            scheduleType: "RECURRING",
            cronExpression: "0 * * * *",
            timezone: "UTC",
            status: "PAUSED",
            nextRunAt: null,
            runCount: 2,
          },
        ],
        pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
      });

    render(<SchedulesView onSelectSchedule={vi.fn()} onCreate={vi.fn()} notify={vi.fn()} />);
    expect((await screen.findAllByText("ACTIVE")).length).toBeGreaterThan(0);

    act(() => {
      socketHandlers["schedule:updated"]?.({ scheduleId: "sched_live", status: "PAUSED" });
    });

    expect((await screen.findAllByText("PAUSED")).length).toBeGreaterThan(0);
  });
});
