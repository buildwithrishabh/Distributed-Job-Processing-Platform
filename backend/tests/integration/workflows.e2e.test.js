import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import http from "http";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { Server } from "socket.io";
import { io as Client } from "socket.io-client";
import { EventEmitter } from "events";
import { createRequire } from "module";
const require = createRequire(import.meta.url);

// In-memory stores simulating MongoDB + Redis + BullMQ for full-workflow E2E tests
const jobsStore = new Map();
const usersStore = new Map();
const schedulesStore = new Map();
const executionsStore = [];
const bullQueueStore = new Map();
const redisStore = new Map();
const lockStore = new Map();

let capturedWorkerProcessor;
const workerHandlers = {};
const queueEventsEmitter = new EventEmitter();

class MockBullWorker {
  constructor(name, processor) {
    capturedWorkerProcessor = processor;
  }
  on(event, cb) {
    workerHandlers[event] = cb;
  }
  close() {}
}

class MockQueueEvents {
  on(event, cb) {
    queueEventsEmitter.on(event, cb);
  }
  close() {}
}

class MockUnrecoverableError extends Error {
  constructor(msg) {
    super(msg);
    this.name = "UnrecoverableError";
  }
}

const makeQueryChain = (doc) => ({
  select: vi.fn().mockResolvedValue(doc),
});

const mockUserModel = {
  findOne: vi.fn((query) => {
    let found = null;
    for (const u of usersStore.values()) {
      if (query.email && u.email === query.email) found = u;
      if (query.refreshToken && u.refreshToken === query.refreshToken) found = u;
    }
    const chain = {
      select: vi.fn().mockResolvedValue(found),
      then: (resolve) => resolve(found),
    };
    return chain;
  }),
  findById: vi.fn((id) => {
    const found = usersStore.get(String(id)) || null;
    return makeQueryChain(found);
  }),
  create: vi.fn(async (data) => {
    const id = `507f1f77bcf86cd79943${String(usersStore.size + 1).padStart(4, "0")}`;
    const user = {
      _id: id,
      ...data,
      role: data.role || "user",
      save: async function () {
        usersStore.set(String(this._id), this);
        return this;
      },
    };
    usersStore.set(id, user);
    return user;
  }),
};

const mockJobModel = {
  create: vi.fn(async (data) => {
    if (data.idempotencyKey) {
      for (const existing of jobsStore.values()) {
        if (
          String(existing.userId) === String(data.userId) &&
          existing.idempotencyKey === data.idempotencyKey
        ) {
          const err = new Error("Duplicate idempotencyKey");
          err.code = 11000;
          throw err;
        }
      }
    }
    const job = {
      _id: `65f1a2b3c4d5e6f7a8b9${String(jobsStore.size + 1).padStart(4, "0")}`,
      attempts: 0,
      status: "PENDING",
      createdAt: new Date(),
      updatedAt: new Date(),
      ...data,
      save: async function () {
        this.updatedAt = new Date();
        jobsStore.set(this.jobId, this);
        return this;
      },
    };
    jobsStore.set(job.jobId, job);
    return job;
  }),
  findOne: vi.fn((query) => {
    let found = null;
    for (const j of jobsStore.values()) {
      const matchJobId = !query.jobId || j.jobId === query.jobId;
      const matchId = !query._id || j._id === query._id;
      const matchUser = !query.userId || String(j.userId) === String(query.userId);
      const matchIdemp = !query.idempotencyKey || j.idempotencyKey === query.idempotencyKey;
      if (matchJobId && matchId && matchUser && matchIdemp) {
        found = j;
        break;
      }
    }
    return {
      select: vi.fn().mockResolvedValue(found),
      then: (resolve) => resolve(found),
    };
  }),
  findOneAndUpdate: vi.fn(async (filter, update) => {
    const job = jobsStore.get(filter.jobId);
    if (!job) return null;
    if (filter.status?.$in && !filter.status.$in.includes(job.status)) return null;
    if (filter.status?.$nin && filter.status.$nin.includes(job.status)) return null;
    if (typeof filter.status === "string" && job.status !== filter.status) return null;

    if (update.$inc) {
      for (const [k, v] of Object.entries(update.$inc)) {
        job[k] = (job[k] || 0) + v;
      }
    }
    const { $inc, ...rest } = update;
    Object.assign(job, rest, { updatedAt: new Date() });
    jobsStore.set(job.jobId, job);
    return job;
  }),
  findByIdAndUpdate: vi.fn(async (id, update) => {
    for (const j of jobsStore.values()) {
      if (j._id === id) {
        Object.assign(j, update);
        return j;
      }
    }
    return null;
  }),
  find: vi.fn((query) => {
    const matched = [...jobsStore.values()].filter(
      (j) =>
        (!query.userId || String(j.userId) === String(query.userId)) &&
        (!query.status || j.status === query.status)
    );
    return {
      sort: () => ({
        skip: () => ({
          limit: async () => matched,
        }),
      }),
    };
  }),
  countDocuments: vi.fn(async (query) => {
    return [...jobsStore.values()].filter(
      (j) =>
        (!query.userId || String(j.userId) === String(query.userId)) &&
        (!query.status || j.status === query.status)
    ).length;
  }),
};

const mockScheduleModel = {
  create: vi.fn(async (data) => {
    const s = { _id: `sched_obj_${schedulesStore.size + 1}`, runCount: 0, failureCount: 0, ...data };
    schedulesStore.set(s.scheduleId, s);
    return s;
  }),
  find: vi.fn((query) => {
    const matched = [...schedulesStore.values()].filter(
      (s) =>
        (!query.status || s.status === query.status) &&
        (!query.nextRunAt?.$lte || new Date(s.nextRunAt) <= query.nextRunAt.$lte)
    );
    return {
      sort: () => ({
        limit: async () => matched,
      }),
    };
  }),
  findOneAndUpdate: vi.fn(async (filter, update) => {
    for (const s of schedulesStore.values()) {
      const matchId = !filter._id || s._id === filter._id;
      const matchSchedId = !filter.scheduleId || s.scheduleId === filter.scheduleId;
      const matchStatus = !filter.status || s.status === filter.status;
      if (matchId && matchSchedId && matchStatus) {
        if (update.$set) Object.assign(s, update.$set);
        if (update.$inc) {
          for (const [k, v] of Object.entries(update.$inc)) {
            s[k] = (s[k] || 0) + v;
          }
        }
        return s;
      }
    }
    return null;
  }),
  findByIdAndUpdate: vi.fn(async (id, update) => {
    for (const s of schedulesStore.values()) {
      if (s._id === id) {
        if (update.$set) Object.assign(s, update.$set);
        if (update.$inc) {
          for (const [k, v] of Object.entries(update.$inc)) {
            s[k] = (s[k] || 0) + v;
          }
        }
        return s;
      }
    }
    return null;
  }),
};

const mockScheduleExecutionModel = {
  create: vi.fn(async (data) => {
    const exec = { _id: `exec_${executionsStore.length + 1}`, ...data };
    executionsStore.push(exec);
    return exec;
  }),
  findOneAndUpdate: vi.fn(async (filter, update) => {
    const exec = executionsStore.find((e) => e.jobId === filter.jobId);
    if (exec) Object.assign(exec, update);
    return exec || null;
  }),
};

const mockRedis = {
  set: vi.fn(async (key, val, ...args) => {
    if (args.includes("NX") && redisStore.has(key)) return null;
    redisStore.set(key, val);
    return "OK";
  }),
  get: vi.fn(async (key) => redisStore.get(key) ?? null),
  del: vi.fn(async (key) => (redisStore.delete(key) ? 1 : 0)),
  multi: vi.fn(() => ({
    zremrangebyscore: vi.fn().mockReturnThis(),
    zadd: vi.fn().mockReturnThis(),
    zcard: vi.fn().mockReturnThis(),
    pexpire: vi.fn().mockReturnThis(),
    exec: vi.fn().mockResolvedValue([
      [null, 0],
      [null, 1],
      [null, 1],
      [null, 1],
    ]),
  })),
  on: vi.fn(),
};

const mockQueue = {
  QUEUE_NAME: "job-queue",
  jobQueue: {
    name: "job-queue",
    getWaitingCount: vi.fn(async () => bullQueueStore.size),
    getJob: vi.fn(async (jobId) => {
      const entry = bullQueueStore.get(jobId);
      if (!entry) return null;
      return {
        ...entry,
        remove: async () => bullQueueStore.delete(jobId),
      };
    }),
  },
  addJobToQueue: vi.fn(async (jobRecord) => {
    const bullJob = {
      id: jobRecord.jobId,
      data: {
        jobId: jobRecord.jobId,
        userId: String(jobRecord.userId),
        type: jobRecord.type,
        payload: jobRecord.payload,
      },
      opts: { attempts: jobRecord.maxAttempts || 3 },
      attemptsMade: 0,
      updateProgress: vi.fn(),
    };
    bullQueueStore.set(jobRecord.jobId, bullJob);
    return bullJob;
  }),
};

const mockLock = {
  acquireLock: vi.fn(async (key) => {
    if (lockStore.has(key)) return null;
    const tok = `tok_${Math.random()}`;
    lockStore.set(key, tok);
    return tok;
  }),
  releaseLock: vi.fn(async (key, tok) => {
    if (lockStore.get(key) === tok) {
      lockStore.delete(key);
      return true;
    }
    return false;
  }),
};

require.cache[require.resolve("bullmq")] = {
  id: require.resolve("bullmq"),
  filename: require.resolve("bullmq"),
  loaded: true,
  exports: {
    Worker: MockBullWorker,
    QueueEvents: MockQueueEvents,
    UnrecoverableError: MockUnrecoverableError,
  },
};
require.cache[require.resolve("../../src/models/user")] = {
  id: require.resolve("../../src/models/user"),
  filename: require.resolve("../../src/models/user"),
  loaded: true,
  exports: mockUserModel,
};
require.cache[require.resolve("../../src/models/job")] = {
  id: require.resolve("../../src/models/job"),
  filename: require.resolve("../../src/models/job"),
  loaded: true,
  exports: mockJobModel,
};
require.cache[require.resolve("../../src/models/schedule")] = {
  id: require.resolve("../../src/models/schedule"),
  filename: require.resolve("../../src/models/schedule"),
  loaded: true,
  exports: mockScheduleModel,
};
require.cache[require.resolve("../../src/models/scheduleExecution")] = {
  id: require.resolve("../../src/models/scheduleExecution"),
  filename: require.resolve("../../src/models/scheduleExecution"),
  loaded: true,
  exports: mockScheduleExecutionModel,
};
require.cache[require.resolve("../../src/config/redis")] = {
  id: require.resolve("../../src/config/redis"),
  filename: require.resolve("../../src/config/redis"),
  loaded: true,
  exports: mockRedis,
};
require.cache[require.resolve("../../src/queues/job.queue")] = {
  id: require.resolve("../../src/queues/job.queue"),
  filename: require.resolve("../../src/queues/job.queue"),
  loaded: true,
  exports: mockQueue,
};
require.cache[require.resolve("../../src/utils/lock")] = {
  id: require.resolve("../../src/utils/lock"),
  filename: require.resolve("../../src/utils/lock"),
  loaded: true,
  exports: mockLock,
};

const app = require("../../src/app");
const env = require("../../src/config/env");
const { createJobWorker } = require("../../src/worker/jobWorker");
const { processDueSchedules } = require("../../src/scheduler/schedulerEngine");
const socketAuthMiddleware = require("../../src/socket/auth.middleware");
const { registerJobHandlers } = require("../../src/socket/handlers/jobHandler");
const { startQueueEventListener } = require("../../src/socket/listeners/queueEvents");

describe("E2E Workflows A-F & Security Verification", () => {
  let httpServer;
  let ioServer;
  let port;
  let stopQueueListener;

  beforeAll(async () => {
    createJobWorker("e2e_worker", 5);
    httpServer = http.createServer(app);
    ioServer = new Server(httpServer, {
      cors: { origin: "*", credentials: true },
    });
    ioServer.use(socketAuthMiddleware);
    ioServer.on("connection", (socket) => {
      socket.join(`user:${socket.user._id}`);
      registerJobHandlers(ioServer, socket);
    });
    stopQueueListener = startQueueEventListener(ioServer);

    await new Promise((resolve) => {
      httpServer.listen(0, () => {
        port = httpServer.address().port;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await stopQueueListener?.();
    await new Promise((resolve) => ioServer.close(() => httpServer.close(resolve)));
  });

  beforeEach(() => {
    jobsStore.clear();
    usersStore.clear();
    schedulesStore.clear();
    executionsStore.length = 0;
    bullQueueStore.clear();
    redisStore.clear();
    lockStore.clear();
    vi.clearAllMocks();
  });

  async function registerAndLogin(email = "e2e@example.com", password = "password123") {
    const regRes = await request(app)
      .post("/api/auth/register")
      .send({ name: "E2E User", email, password });
    expect(regRes.status).toBe(201);

    const loginRes = await request(app)
      .post("/api/auth/login")
      .send({ email, password });
    expect(loginRes.status).toBe(200);
    return {
      accessToken: loginRes.body.accessToken,
      cookies: loginRes.headers["set-cookie"],
      user: loginRes.body.user,
    };
  }

  it("Workflow A: User -> API -> Idempotency -> MongoDB -> BullMQ -> Worker -> COMPLETED", async () => {
    const { accessToken } = await registerAndLogin();

    const createRes = await request(app)
      .post("/api/jobs")
      .set("Authorization", `Bearer ${accessToken}`)
      .set("Idempotency-Key", "idem-wf-a")
      .send({
        type: "email",
        payload: { to: "recipient@example.com", subject: "Workflow A" },
      });

    expect(createRes.status).toBe(202);
    const jobId = createRes.body.job.jobId;
    expect(bullQueueStore.has(jobId)).toBe(true);

    // Duplicate request with same Idempotency-Key returns 200 with same jobId
    const dupRes = await request(app)
      .post("/api/jobs")
      .set("Authorization", `Bearer ${accessToken}`)
      .set("Idempotency-Key", "idem-wf-a")
      .send({
        type: "email",
        payload: { to: "recipient@example.com", subject: "Workflow A" },
      });
    expect(dupRes.status).toBe(200);
    expect(dupRes.body.isDuplicate).toBe(true);
    expect(dupRes.body.job.jobId).toBe(jobId);

    // Worker executes the enqueued BullMQ job
    const bullJob = bullQueueStore.get(jobId);
    const workerResult = await capturedWorkerProcessor(bullJob);
    expect(workerResult.success).toBe(true);

    const getRes = await request(app)
      .get(`/api/jobs/${jobId}`)
      .set("Authorization", `Bearer ${accessToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.status).toBe("COMPLETED");
    expect(getRes.body.attempts).toBe(1);
  });

  it("Workflow B: Job Creation -> Worker Failure -> Retrying -> Max Attempts -> DEAD -> DLQ Retry", async () => {
    const { accessToken } = await registerAndLogin();

    const createRes = await request(app)
      .post("/api/jobs")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({
        type: "email",
        payload: { to: "fail@example.com", subject: "Transient Failure" },
        maxAttempts: 2,
      });

    expect(createRes.status).toBe(202);
    const jobId = createRes.body.job.jobId;
    const bullJob = bullQueueStore.get(jobId);

    // Attempt 1 fails -> RETRYING
    await expect(capturedWorkerProcessor(bullJob)).rejects.toThrow("SMTP Gateway Connection Timeout");
    bullJob.attemptsMade = 1;
    await workerHandlers.failed(bullJob, new Error("SMTP Gateway Connection Timeout"));
    expect(jobsStore.get(jobId).status).toBe("RETRYING");

    // Attempt 2 fails -> DEAD
    await expect(capturedWorkerProcessor(bullJob)).rejects.toThrow("SMTP Gateway Connection Timeout");
    bullJob.attemptsMade = 2;
    await workerHandlers.failed(bullJob, new Error("SMTP Gateway Connection Timeout"));
    expect(jobsStore.get(jobId).status).toBe("DEAD");

    // Verify appears in DLQ
    const dlqRes = await request(app)
      .get("/api/jobs/dead")
      .set("Authorization", `Bearer ${accessToken}`);
    expect(dlqRes.status).toBe(200);
    expect(dlqRes.body.jobs.some((j) => j.jobId === jobId)).toBe(true);

    // Retry from DLQ -> returns to PENDING
    const retryRes = await request(app)
      .post(`/api/jobs/${jobId}/retry`)
      .set("Authorization", `Bearer ${accessToken}`);
    expect(retryRes.status).toBe(200);
    expect(jobsStore.get(jobId).status).toBe("PENDING");
    expect(jobsStore.get(jobId).attempts).toBe(0);
  });

  it("Workflow C: Authorization + Job Cancellation -> BullMQ Removal -> Worker Skips", async () => {
    const owner = await registerAndLogin("owner@example.com");
    const intruder = await registerAndLogin("intruder@example.com");

    const createRes = await request(app)
      .post("/api/jobs")
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .send({ type: "email", payload: { to: "x@y.com", subject: "Cancel Test" } });
    const jobId = createRes.body.job.jobId;

    // IDOR check: intruder cannot read or cancel owner's job
    const intruderCancel = await request(app)
      .delete(`/api/jobs/${jobId}`)
      .set("Authorization", `Bearer ${intruder.accessToken}`);
    expect(intruderCancel.status).toBe(404);

    // Owner cancels job
    const cancelRes = await request(app)
      .delete(`/api/jobs/${jobId}`)
      .set("Authorization", `Bearer ${owner.accessToken}`);
    expect(cancelRes.status).toBe(200);
    expect(jobsStore.get(jobId).status).toBe("CANCELLED");
    expect(bullQueueStore.has(jobId)).toBe(false);

    // Even if worker somehow had a stale copy, it skips CANCELLED jobs
    const skipRes = await capturedWorkerProcessor({
      data: { jobId, type: "email", payload: {} },
    });
    expect(skipRes).toEqual({ skipped: true, reason: "Job was cancelled by user" });
  });

  it("Workflow D: Schedule Creation -> Scheduler Trigger -> Queue -> Worker -> COMPLETED", async () => {
    const { accessToken } = await registerAndLogin();
    const futureRun = new Date(Date.now() + 60000).toISOString();

    const schedRes = await request(app)
      .post("/api/schedules")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({
        name: "Welcome Digest",
        jobType: "email",
        payload: { to: "digest@example.com", subject: "Scheduled" },
        scheduleType: "ONCE",
        runAt: futureRun,
      });
    expect(schedRes.status).toBe(201);
    const scheduleId = schedRes.body.schedule.scheduleId;

    // Simulate schedule becoming due
    const storedSched = schedulesStore.get(scheduleId);
    storedSched.nextRunAt = new Date(Date.now() - 1000);

    await processDueSchedules();

    expect(storedSched.status).toBe("COMPLETED");
    expect(storedSched.runCount).toBe(1);
    expect(storedSched.lastJobId).toBeDefined();
    expect(executionsStore).toHaveLength(1);
    expect(executionsStore[0].status).toBe("TRIGGERED");

    // Worker runs the triggered job
    const bullJob = bullQueueStore.get(storedSched.lastJobId);
    await capturedWorkerProcessor(bullJob);
    expect(jobsStore.get(storedSched.lastJobId).status).toBe("COMPLETED");
    expect(executionsStore[0].status).toBe("COMPLETED");
  });

  it("Workflow E: Worker/QueueEvents -> Socket.IO Room (job_<id> & user room) -> Client", async () => {
    const { accessToken, user } = await registerAndLogin();

    const createRes = await request(app)
      .post("/api/jobs")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({ type: "email", payload: { to: "rt@example.com", subject: "Live" } });
    const jobId = createRes.body.job.jobId;

    const client = Client(`http://localhost:${port}`, {
      transports: ["websocket"],
      reconnection: false,
      extraHeaders: { cookie: `accessToken=${accessToken}` },
    });

    await new Promise((resolve) => client.on("connect", resolve));

    // Subscribe using job_<id> (the exact ID the frontend JobDetailModal sends)
    client.emit("job:subscribe", jobId);
    await new Promise((r) => setTimeout(r, 50));

    const userRoomUpdate = new Promise((resolve) => client.on("job:updated", resolve));
    const jobRoomProgress = new Promise((resolve) => client.on("job:progress", resolve));
    const jobRoomCompleted = new Promise((resolve) => client.on("job:completed", resolve));

    queueEventsEmitter.emit("active", { jobId });
    queueEventsEmitter.emit("progress", { jobId, data: 70 });
    queueEventsEmitter.emit("completed", { jobId, returnvalue: { delivered: true } });

    const [updatedEvt, progressEvt, completedEvt] = await Promise.all([
      userRoomUpdate,
      jobRoomProgress,
      jobRoomCompleted,
    ]);

    expect(updatedEvt.jobId).toBe(jobId);
    expect(progressEvt).toEqual({ jobId, progress: 70 });
    expect(completedEvt).toMatchObject({ jobId, status: "COMPLETED" });

    client.close();
  });

  it("Workflow F: Login -> Expired Access Token -> Refresh Rotation -> Protected Route", async () => {
    const { cookies, user } = await registerAndLogin();
    const refreshCookie = cookies.find((c) => c.startsWith("refreshToken="));

    const accessSecret =
      process.env.JWT_ACCESS_SECRET || env.ACCESS_TOKEN_SECRET || env.JWT_SECRET;
    const expiredAccess = jwt.sign({ id: user.id, email: user.email }, accessSecret, {
      expiresIn: "-10s",
    });

    // Expired access token returns 401 with TOKEN_EXPIRED
    const expiredRes = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${expiredAccess}`);
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.body.code).toBe("TOKEN_EXPIRED");

    // Wait 1.1s so JWT `iat` (1s resolution) advances and rotated refresh token differs
    await new Promise((r) => setTimeout(r, 1100));

    // Refresh rotates tokens
    const refreshRes = await request(app)
      .post("/api/auth/refresh")
      .set("Cookie", refreshCookie);
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.accessToken).toBeDefined();

    // New access token works
    const meRes = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${refreshRes.body.accessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe("e2e@example.com");

    // Reusing old refresh token is rejected with 403
    const reuseRes = await request(app)
      .post("/api/auth/refresh")
      .set("Cookie", refreshCookie);
    expect(reuseRes.status).toBe(403);
  });

  it("Security: should reject short passwords, invalid emails, and missing login fields with 400 (never 500)", async () => {
    const shortPw = await request(app)
      .post("/api/auth/register")
      .send({ name: "Bob", email: "bob@example.com", password: "123" });
    expect(shortPw.status).toBe(400);

    const badEmail = await request(app)
      .post("/api/auth/register")
      .send({ name: "Bob", email: "not-an-email", password: "password123" });
    expect(badEmail.status).toBe(400);

    const missingLoginPw = await request(app)
      .post("/api/auth/login")
      .send({ email: "bob@example.com" });
    expect(missingLoginPw.status).toBe(400);
  });
});
