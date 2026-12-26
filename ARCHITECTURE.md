# Architecture Documentation

This document describes the architecture of the **Distributed Job Processing Platform** as evidenced by the codebase. For setup commands and API quick reference, see [README.md](README.md).

## Table of Contents

1. [Purpose and Scope](#1-purpose-and-scope)
2. [System Context](#2-system-context)
3. [High-Level Architecture](#3-high-level-architecture)
4. [Component Responsibilities](#4-component-responsibilities)
5. [Request Lifecycle](#5-request-lifecycle)
6. [Data Flow](#6-data-flow)
7. [Authentication and Authorization Flow](#7-authentication-and-authorization-flow)
8. [Background Processing](#8-background-processing)
9. [Data Model](#9-data-model)
10. [External Integrations](#10-external-integrations)
11. [Configuration and Environments](#11-configuration-and-environments)
12. [Deployment and Infrastructure](#12-deployment-and-infrastructure)
13. [Cross-Cutting Concerns](#13-cross-cutting-concerns)
14. [Testing Strategy](#14-testing-strategy)
15. [Key Architectural Decisions](#15-key-architectural-decisions)
16. [Known Limitations and Technical Debt](#16-known-limitations-and-technical-debt)

---

## 1. Purpose and Scope

This document covers the backend REST API, Socket.IO real-time layer, BullMQ worker runtime, distributed scheduler, MongoDB/Redis data stores, observability stack, React SPA frontend, and CI/CD pipelines found in this repository.

## 2. System Context

Users interact with the React web dashboard (or any HTTP client) to authenticate, submit asynchronous jobs, manage one-time or recurring schedules, inspect dead-letter jobs, and monitor cluster health. External systems are MongoDB (durable state), Redis (queue broker, locks, rate limits, pub/sub adapter), Brevo (outbound email delivery), and Prometheus/Grafana (metrics scraping and visualization).

```mermaid
flowchart TB
    User["User / Browser"] -->|HTTPS| Frontend["React SPA (frontend/)"]
    Client["API Client"] -->|REST + Bearer/Cookie| API["Express 5 API (backend/src/server.js)"]
    Frontend -->|REST + Socket.IO| API
    API --> Mongo[("MongoDB")]
    API --> Redis[("Redis")]
    Worker["BullMQ Worker (backend/src/worker.js)"] --> Mongo
    Worker --> Redis
    Worker -->|HTTPS POST| Brevo["Brevo Email API"]
    Prometheus["Prometheus"] -->|GET /metrics| API
    Grafana["Grafana"] -->|PromQL| Prometheus
```

## 3. High-Level Architecture

The backend follows a **layered, decoupled producer–consumer architecture**:

- **Presentation Layer**: React SPA built with Vite (`frontend/src/`), communicating via `fetch` (`frontend/src/api.js`) and `socket.io-client` (`frontend/src/context/SocketContext.jsx`).
- **API & Coordination Process** (`backend/src/server.js`): Runs Express 5 HTTP server, Socket.IO server with Redis adapter, BullMQ `QueueEvents` bridge, the orphan job recovery sweeper (`cron/orphanJobSweeper.js`), and the distributed schedule engine (`scheduler/schedulerEngine.js`).
- **Worker Execution Process** (`backend/src/worker.js`): Runs the BullMQ `Worker` (`worker/jobWorker.js`), sends Redis heartbeats (`utils/heartBeat.js`), and exposes a lightweight HTTP health endpoint on port `10000` for Render web-service compatibility.
- **Internal Layering** (inside `backend/src/`): `routes/` → `middleware/` → `controllers/` → `services/` → `models/` / `queues/` / `utils/`.

```mermaid
flowchart LR
    subgraph APIProcess["API Process (server.js)"]
        Routes["routes/"] --> MW["middleware/"]
        MW --> Ctrl["controllers/"]
        Ctrl --> Svc["services/"]
        Sched["schedulerEngine"] --> Svc
        Sweep["orphanJobSweeper"] --> QueueProd["job.queue.js"]
        QE["queueEvents.js"] --> IO["Socket.IO Server"]
    end

    subgraph WorkerProcess["Worker Process (worker.js)"]
        W["jobWorker.js"] --> Proc["processors/email.processor.js"]
        HB["heartBeat.js"]
    end

    Svc --> DB[("MongoDB")]
    Svc --> QueueProd
    QueueProd --> Redis[("Redis")]
    Redis --> W
    Redis --> QE
    HB --> Redis
    W --> DB
    Proc -->|Optional| Brevo["Brevo API"]
```

## 4. Component Responsibilities

| Component | Key Files | Responsibility |
| --- | --- | --- |
| Express App & Middleware | `backend/src/app.js`, `middleware/*.js` | Helmet, CORS, `pino-http` logging, JSON/cookie parsing, request metrics, route mounting, 404 & error handler |
| Auth | `routes/authRoutes.js`, `controllers/authController.js`, `middleware/auth.js`, `utils/jwt.js` | Registration, login, refresh rotation, logout, JWT verification (header or HTTP-only cookie) |
| Jobs | `routes/jobRoutes.js`, `controllers/jobController.js`, `services/jobService.js`, `models/job.js` | Job ingestion, pagination, lookup, cancellation of `PENDING` jobs |
| Dead Letter Queue | `routes/dlqRoutes.js`, `controllers/dlqController.js`, `services/dlqService.js` | Listing `DEAD` jobs and re-enqueuing retries |
| Schedules | `routes/scheduleRoutes.js`, `controllers/scheduleController.js`, `services/scheduleService.js`, `scheduler/schedulerEngine.js`, `utils/cronHelper.js` | CRUD, pause/resume/cancel, 5s polling loop, misfire handling, execution audit history |
| Orphan Recovery | `backend/src/cron/orphanJobSweeper.js` | Scans every 2 minutes for `PENDING` jobs older than 5 minutes absent from BullMQ and re-enqueues them |
| Worker Execution | `backend/src/worker.js`, `worker/jobWorker.js`, `processors/email.processor.js`, `utils/lock.js`, `utils/timeout.js` | Distributed lock acquisition, atomic state transitions, 15s timeout via `AbortSignal`, retry/DEAD persistence |
| Real-Time Layer | `backend/src/socket/index.js`, `socket/auth.middleware.js`, `socket/handlers/jobHandler.js`, `socket/listeners/queueEvents.js` | Redis-backed Socket.IO server, authenticated user/job rooms, BullMQ event bridging |
| Monitoring & Logging | `routes/monitoringRoutes.js`, `services/monitoringService.js`, `utils/metrics.js`, `utils/logger.js`, `utils/heartBeat.js` | Prometheus `/metrics`, cluster/queue/worker REST APIs, Redis heartbeats, structured Pino logging |
| Frontend Dashboard | `frontend/src/main.jsx`, `api.js`, `context/SocketContext.jsx`, `components/*.jsx` | Landing page, auth views, live job/schedule/DLQ/worker dashboard, centered pop-up modals (`ConfirmModal`, `JobDetailModal`, `ScheduleDetailModal`), root mobile desktop-only gate (`<= 768px`) |

## 5. Request Lifecycle

Primary write path: `POST /api/jobs` passes through Express security/logging/metrics middleware, JWT auth, Redis sliding-window rate limiter, queue backpressure check, Redis idempotency check, Zod validation, and finally controller/service persistence and enqueue.

```mermaid
sequenceDiagram
    participant C as Client
    participant A as Express Middleware
    participant R as Redis
    participant M as MongoDB
    participant Q as BullMQ Queue

    C->>A: POST /api/jobs (Idempotency-Key)
    A->>A: authenticate (JWT)
    A->>R: slidingWindowRateLimiter (multi ZREMRANGEBYSCORE/ZADD/ZCARD/PEXPIRE)
    A->>Q: backpressureGuard (getWaitingCount > MAX_QUEUE_CAPACITY?)
    A->>R: idempotencyMiddleware (SET NX EX 30 "IN_PROGRESS")
    A->>A: validateCreateJob (Zod)
    A->>M: Create Job (status: PENDING)
    A->>Q: addJobToQueue (BullMQ job-queue)
    A->>R: saveIdempotency (jobId, TTL 86400s)
    A-->>C: 201 / 202 JSON Response
```

If `Idempotency-Key` is already `IN_PROGRESS`, the middleware returns `409 Conflict`. If a `jobId` is already cached, it returns `200 OK` with `isDuplicate: true`. Rate limiter and backpressure middleware both fail open on Redis errors so temporary metric/Redis issues do not block requests (`middleware/rateLimiter.js`, `middleware/backpressure.js`).

## 6. Data Flow

1. **Ingestion**: Client/Scheduler → API (`jobService.createJobService`) → MongoDB `Job` (`PENDING`) → Redis BullMQ `job-queue`.
2. **Execution**: Worker pops job from Redis → acquires lock → transitions MongoDB `PENDING`/`RETRYING` → `PROCESSING` → calls `emailProcessor` → updates MongoDB `COMPLETED` (or `RETRYING`/`DEAD`) and, if scheduled, updates `ScheduleExecution` / `Schedule.failureCount`.
3. **Real-Time Broadcast**: BullMQ emits `active`/`progress`/`completed`/`failed` on Redis streams → API's `QueueEvents` listener queries MongoDB for `userId` and status → emits over Socket.IO (via Redis adapter) to `user:<userId>` and `job:<jobId>`.
4. **Observability**: API records request durations/counts in memory; on `GET /metrics`, `updateDynamicGauges()` reads BullMQ counts, Redis worker heartbeats, and (when MongoDB is connected) `Schedule` status counts.

```mermaid
flowchart LR
    API["API Server"] -->|Write PENDING| Mongo[("MongoDB")]
    API -->|Enqueue| Redis[("Redis / BullMQ")]
    Redis -->|Dequeue| Worker["Worker"]
    Worker -->|Update Status| Mongo
    Worker -->|Heartbeat| Redis
    Redis -->|QueueEvents Stream| QE["queueEvents.js"]
    QE -->|Emit| IO["Socket.IO + Redis Adapter"]
    IO -->|WebSocket| UI["React Dashboard"]
```

## 7. Authentication and Authorization Flow

- **Token Extraction** (`backend/src/middleware/auth.js`): Checks `Authorization: Bearer <token>` first, then cookies `accessToken` or `token`.
- **Verification**: Verifies signature using `process.env.JWT_ACCESS_SECRET || ACCESS_TOKEN_SECRET || JWT_SECRET`, loads the `User` from MongoDB excluding `password` and `refreshToken`, and attaches `req.user`.
- **Expiry Handling**: Expired tokens return `401` with `code: "TOKEN_EXPIRED"` so clients can call `POST /api/auth/refresh`.
- **Socket.IO Auth** (`backend/src/socket/auth.middleware.js`): Authenticates connections during the handshake and automatically joins each socket to `user:<userId>`.
- **Data Scoping**: Jobs, schedules, and schedule executions are scoped by `userId`.

```mermaid
sequenceDiagram
    participant U as Client
    participant Auth as /api/auth
    participant MW as authenticate
    participant DB as MongoDB

    U->>Auth: POST /api/auth/login
    Auth->>DB: Verify user & bcryptjs password
    Auth-->>U: Access + Refresh JWT (HTTP-only cookies / JSON)
    U->>MW: Protected request (Bearer or Cookie)
    MW->>MW: jwt.verify()
    MW->>DB: User.findById(decoded.id)
    alt Valid token
        MW-->>U: Proceed to handler
    else Expired token
        MW-->>U: 401 code=TOKEN_EXPIRED
        U->>Auth: POST /api/auth/refresh
        Auth-->>U: New access token
    end
```

## 8. Background Processing

### Job Queue & Worker Lifecycle (`queues/job.queue.js`, `worker/jobWorker.js`)

- Queue name: `job-queue`
- Default options: `attempts: 3`, exponential backoff (`delay: 2000ms`), `removeOnComplete` (`age: 3600s, count: 1000`), `removeOnFail` (`age: 86400s, count: 5000`).
- Worker acquires Redis lock `worker:job:<jobId>` (20s TTL) and wraps processor execution with `withTimeout(..., 15000)` passing an `AbortSignal`.
- On failure: `UnrecoverableError` or `attemptsMade >= maxAttempts` sets `DEAD`; otherwise `RETRYING`.

```mermaid
stateDiagram-v2
    [*] --> PENDING
    PENDING --> CANCELLED : DELETE /api/jobs/:id
    PENDING --> PROCESSING : Worker acquires lock
    PROCESSING --> COMPLETED : Processor succeeds
    PROCESSING --> RETRYING : Transient error
    RETRYING --> PROCESSING : Next BullMQ attempt
    RETRYING --> DEAD : Attempts exhausted
    PROCESSING --> DEAD : UnrecoverableError
    DEAD --> PENDING : POST /api/jobs/:id/retry
```

### Distributed Scheduler (`scheduler/schedulerEngine.js`)

- Polls every `5000ms` for up to 50 `ACTIVE` schedules with `nextRunAt <= now`.
- Acquires Redis lock `scheduler:schedule:<scheduleId>` (`15s` TTL).
- Performs an **atomic claim** (`Schedule.findOneAndUpdate` matching `status: ACTIVE` and exact `nextRunAt`) before creating a job.
- Misfire threshold: `60000ms`. If late and `misfirePolicy === "SKIP"`, logs a `SKIPPED` `ScheduleExecution` and notifies the UI. Otherwise creates a job with deterministic `idempotencyKey = sched:<scheduleId>:<scheduledFor.toISOString()>`, updates `lastJobId`, and records a `TRIGGERED` `ScheduleExecution`.

### Orphan Job Sweeper (`cron/orphanJobSweeper.js`)

- Runs immediately on API startup and every `2 minutes`.
- Queries up to 50 `PENDING` jobs older than `5 minutes`; if absent from BullMQ (`jobQueue.getJob`), re-enqueues them.

## 9. Data Model

Derived directly from `backend/src/models/*.js`:

```mermaid
erDiagram
    USER ||--o{ JOB : submits
    USER ||--o{ SCHEDULE : owns
    USER ||--o{ SCHEDULE_EXECUTION : owns
    SCHEDULE ||--o{ SCHEDULE_EXECUTION : records
    SCHEDULE ||--o{ JOB : generates

    USER {
        ObjectId _id PK
        string name
        string email UK
        string password "select:false"
        string role "user|admin"
        string refreshToken "select:false"
        date createdAt
        date updatedAt
    }

    JOB {
        ObjectId _id PK
        ObjectId userId FK
        string jobId UK
        string type "email"
        string scheduleId "nullable"
        date scheduledFor "nullable"
        mixed payload
        string status "PENDING|PROCESSING|COMPLETED|FAILED|CANCELLED|DEAD|RETRYING"
        number attempts
        number maxAttempts
        number priority
        object error "message,stack,failedAt"
        string idempotencyKey "sparse, unique per userId"
        date startedAt
        date completedAt
        date failedAt
    }

    SCHEDULE {
        ObjectId _id PK
        string scheduleId UK
        ObjectId userId FK
        string name
        string jobType "email"
        mixed payload
        number priority
        number maxAttempts
        string scheduleType "ONCE|RECURRING"
        date runAt "nullable"
        string cronExpression "nullable"
        string timezone "default UTC"
        string status "ACTIVE|PAUSED|COMPLETED|CANCELLED"
        date nextRunAt
        date lastRunAt
        string lastJobId
        number runCount
        number failureCount
        string misfirePolicy "SKIP|RUN_ONCE"
    }

    SCHEDULE_EXECUTION {
        ObjectId _id PK
        string scheduleId FK
        ObjectId userId FK
        string jobId "nullable"
        date scheduledFor
        date triggeredAt
        string status "TRIGGERED|COMPLETED|FAILED|SKIPPED"
        string error "nullable"
    }
```

### Notable Indexes
- `Job`: `{ status: 1, createdAt: -1 }`, `{ userId: 1, createdAt: -1 }`, `{ userId: 1, status: 1, createdAt: -1 }`, unique partial index `{ userId: 1, idempotencyKey: 1 }` where `idempotencyKey` is a string.
- `Schedule`: `{ status: 1, nextRunAt: 1 }` (for polling due schedules), `{ userId: 1, createdAt: -1 }`.
- `ScheduleExecution`: `{ scheduleId: 1, triggeredAt: -1 }`.

## 10. External Integrations

| Service | Purpose | Implementation | Configuration | Failure Handling |
| --- | --- | --- | --- | --- |
| MongoDB | Primary durable store | `mongoose` (`backend/src/config/db.js`) | `MONGO_URI` (fallback `MONGODB_URI`) | Connection errors logged; scheduler/metrics guard `readyState === 1` |
| Redis | BullMQ queue, locks, rate limits, idempotency, heartbeats, Socket.IO adapter | `ioredis` (`config/redis.js`, `config/queueConnection.js`) | `REDIS_URL` or `REDIS_HOST`/`PORT`/`PASSWORD` | `maxRetriesPerRequest: null` (BullMQ requirement); rate limiter & backpressure fail open |
| Brevo REST API | Outbound transactional email | `fetch("https://api.brevo.com/v3/smtp/email")` (`processors/email.processor.js`) | `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME` | HTTP `400` throws `UnrecoverableError`; other non-OK statuses retry; blank key triggers 500ms simulation |
| Prometheus & Grafana | Metrics scraping and visualization | `prom-client` (`utils/metrics.js`), `monitoring/` | `monitoring/prometheus/prometheus.yml` (5s scrape) | `updateDynamicGauges()` wraps Redis queries in `withGaugeTimeout(2000ms)` and logs warnings via `logger.warn` |
| Render | Managed Docker hosting | `backend/render.yaml`, `.github/workflows/cd.yaml` | `RENDER_API_DEPLOY_HOOK`, `RENDER_WORKER_DEPLOY_HOOK`, `API_HEALTH_URL` | Post-deploy `/health` retry loop (18 × 10s) |

## 11. Configuration and Environments

- Backend validates environment variables at startup using Zod in `backend/src/config/env.js`.
- `NODE_ENV` controls:
  - **CORS**: Non-production allows any origin; production checks comma-separated `CLIENT_URL` (`app.js`, `socket/index.js`).
  - **Logging**: Non-production uses `pino-pretty` colorized output at `debug`; production outputs structured JSON at `info` (overridable via `LOG_LEVEL`).
- Frontend reads `VITE_API_URL` (`frontend/vite.config.js` strips `/api` to configure local dev proxies for `/api`, `/health`, and `/socket.io`).

## 12. Deployment and Infrastructure

- **Docker (`backend/Dockerfile`)**: Single `node:20-alpine` image installing production deps (`npm ci --omit=dev`), running as non-root `USER node`, exposing port `5000`, with a `HEALTHCHECK` (`30s` interval, `5000/health` or `10000/`), defaulting to `node src/server.js`.
- **Docker Compose (`backend/docker-compose.yml`)**: Runs `api`, 3 `worker` replicas (overriding command to `node src/worker.js`), `prom/prometheus:v2.55.1` (`:9090`), and `grafana/grafana:11.3.1` (`:3001`) on bridge network `job-network`, all with `restart: unless-stopped`. Grafana admin credentials default via `${GF_SECURITY_ADMIN_USER:-admin}` / `${GF_SECURITY_ADMIN_PASSWORD:-admin}`.
- **Render (`backend/render.yaml`)**: Two Docker web services (`job-platform-api` on `/health`, `job-platform-worker` on `/` port `10000`).
- **CI/CD (`.github/workflows/`)**: Both workflows enforce least-privilege `permissions: { contents: read }`.
  - `ci.yml`: Runs backend tests (with `redis:7-alpine` service container), frontend tests/build, `npm audit --audit-level=high`, and a Docker build check on push/PR to `main`.
  - `cd.yaml`: Runs on `workflow_run` when `CI` succeeds on a `push` to `main`; triggers both Render deploy hooks and polls `API_HEALTH_URL` for `"OK"`.

## 13. Cross-Cutting Concerns

- **Logging**: `pino` + `pino-http` (`utils/logger.js`, `middleware/httpLogger.js`) with redaction of `req.headers.authorization`, `req.headers.cookie`, `password`, `token`, and `brevoApiKey`.
- **Validation**: Zod schemas for env config (`config/env.js`, including production enforcement of non-default JWT secrets) and request payloads (`middleware/validateRequest.js`).
- **Security Headers & Proxy**: `helmet()` and `app.set("trust proxy", 1)` for accurate client IP/cookies behind reverse proxies (`app.js`). Redis `rediss://` TLS connections verify certificates by default (`REDIS_TLS_REJECT_UNAUTHORIZED !== "false"`).
- **Error Handling**: Centralized Express error handler (`middleware/errorHandler.js`) and 404 JSON fallback.
- **Metrics**: `http_request_duration_seconds` and `http_request_total` exclude `/metrics` itself (`app.js`). Dynamic gauges track BullMQ queue counts, active workers, and schedule status counts with a `2000ms` timeout guard (`utils/metrics.js`). Worker execution counters/histograms (`jobs_processed_total`, `job_execution_duration_seconds`) are recorded via `QueueEvents` (`socket/listeners/queueEvents.js`). Traffic/recovery counters track backpressure rejections, idempotency outcomes, rate-limit blocks, and orphan recoveries/errors.
- **Graceful Shutdown**: Both `server.js` and `worker.js` handle `SIGINT`/`SIGTERM` by stopping background loops, closing HTTP servers, disconnecting MongoDB (`mongoose.connection.close()`), and quitting Redis (`redisClient.quit()`).

## 14. Testing Strategy

- **Backend Unit Tests (`backend/tests/unit/`, 24 files)**: Covers middlewares, models, processors, scheduler engine, services, socket handlers/events, worker logic, orphan sweeper, and utilities using Vitest with mocked dependencies.
- **Backend Integration Tests (`backend/tests/integration/`, 9 files)**: Uses Supertest and `socket.io-client` to test auth, jobs, DLQ, schedules, monitoring, health/metrics, DevOps reliability, socket events, and end-to-end workflows.
- **Load Tests (`backend/tests/load/`, 5 k6 scripts)**: `smoke.js`, `job-ingestion.js`, `rate-limiting.js`, `idempotency.js`, and `socket-connection.js`.
- **Frontend Tests (`frontend/src/tests/`, 5 files)**: Uses Vitest + React Testing Library + jsdom for API client, auth screen, jobs/DLQ views, monitoring/schedules views, and `SocketContext`.

## 15. Key Architectural Decisions

| Decision | Evidence | Consequences / Trade-offs |
| --- | --- | --- |
| Separate API and Worker processes sharing one Docker image | `backend/Dockerfile`, `backend/docker-compose.yml`, `backend/render.yaml` | Workers scale independently without blocking HTTP threads; requires passing `node src/worker.js` command override |
| Worker exposes an HTTP health server on port `10000` | `backend/src/worker.js` (comments note Render web service port detection) | Enables running workers as Render web services rather than dedicated background workers |
| Dual-store design: MongoDB + Redis/BullMQ | `models/*.js`, `queues/job.queue.js`, `config/redis.js` | Durable history and complex queries live in MongoDB while fast queueing/locking/rate-limiting live in Redis; requires orphan sweeper to reconcile crashes between the two writes |
| Atomic claim + distributed lock + deterministic idempotency in scheduler | `backend/src/scheduler/schedulerEngine.js` | Prevents duplicate triggers across multiple API replicas at the cost of extra Redis/Mongo round trips per tick |
| `maxRetriesPerRequest: null` for Redis/BullMQ | `config/redis.js`, `config/queueConnection.js` | Required by BullMQ, but commands hang instead of failing fast if Redis is unreachable |
| `QueueEvents` bridge + `@socket.io/redis-adapter` | `socket/index.js`, `socket/listeners/queueEvents.js` | Supports multi-instance Socket.IO fan-out for worker events without direct coupling between workers and HTTP servers |
| Root desktop-only gate on mobile (`<= 768px`) | `frontend/src/main.jsx`, `frontend/src/styles.css` | Hides home, auth, and dashboard views on mobile and displays `"Open Queue on a desktop"` |

## 16. Known Limitations and Technical Debt

- **No automated linting/formatting**: No ESLint or Prettier config exists in the repo, and CI does not run a lint step.
- **Cross-origin cookie CSRF hardening**: Production cookies use `sameSite: "none"` (`backend/src/controllers/authController.js`) without an explicit CSRF token or `Origin` check on mutating routes.
- **No Prometheus alerting rules / CD worker check**: `monitoring/prometheus/prometheus.yml` has no `rule_files:` / `alerting:` config, newly added P1 counters are not yet plotted in `job_platform_dashboard.json`, and `.github/workflows/cd.yaml` verifies only `API_HEALTH_URL`.
- **Liveness-only `/health`**: `GET /health` returns `200 { status: "OK" }` without checking MongoDB or Redis readiness.
- **Unused packages**: `morgan` (`backend/package.json` dependencies) and `jest` (`backend/package.json` devDependencies) are installed but not used in active source/tests.
- **Standalone `LICENSE` file missing**: `package.json` declares `"ISC"`, but no `LICENSE` file exists at the repo root.
