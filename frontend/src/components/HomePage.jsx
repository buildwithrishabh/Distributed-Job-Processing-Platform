import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Cpu,
  Database,
  Layers,
  Lock,
  Play,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldCheck,
  Terminal,
  Zap,
} from "lucide-react";

const SCENARIOS = {
  email: {
    id: "email",
    label: "Email Dispatch",
    endpoint: "POST /api/jobs",
    badge: "PRIORITY: HIGH",
    payload: `{
  "type": "EMAIL",
  "priority": "high",
  "idempotencyKey": "welcome_usr_9821",
  "payload": {
    "to": "alex@acme.dev",
    "template": "workspace-ready"
  }
}`,
    steps: [
      {
        title: "API Gateway",
        detail: "Zod validated · Idempotency key cached · Rate limit OK",
        log: "POST /api/jobs 202 Accepted (3.8ms) · key=welcome_usr_9821",
      },
      {
        title: "BullMQ + Redis",
        detail: "Enqueued in bull:jobs:high · Backpressure 12%",
        log: "Enqueued job_7f9a2c into Redis priority stream [attempt 1/3]",
      },
      {
        title: "Worker Node",
        detail: "Acquired SET NX EX lock · Dispatched via Brevo API",
        log: "Worker-02 acquired lock:job_7f9a2c (TTL 30s) · 200 OK",
      },
      {
        title: "Socket.IO Push",
        detail: "Emitted job:updated -> room:user_9821 [COMPLETED]",
        log: "WebSocket pushed COMPLETED event to 1 active client",
      },
    ],
  },
  cron: {
    id: "cron",
    label: "Cron Schedule",
    endpoint: "POST /api/schedules",
    badge: "CRON: 0 9 * * *",
    payload: `{
  "name": "Daily Platform Digest",
  "cronExpression": "0 9 * * *",
  "timezone": "Asia/Kolkata",
  "misfirePolicy": "SKIP",
  "type": "EMAIL"
}`,
    steps: [
      {
        title: "Scheduler Tick",
        detail: "5s poll · Timezone Asia/Kolkata matched nextRunAt",
        log: "Scheduler detected due schedule sched_09er1 (09:00 IST)",
      },
      {
        title: "Atomic Claim",
        detail: "MongoDB findOneAndUpdate + Redis distributed lock",
        log: "Claimed sched_09er1 atomically · advanced nextRunAt +24h",
      },
      {
        title: "Deterministic Enqueue",
        detail: "Enqueued with key sched_09er1:1795933800000",
        log: "Zero duplicate execution guaranteed across 4 replicas",
      },
      {
        title: "Socket.IO Push",
        detail: "Updated runCount=4 · Emitted schedule:triggered",
        log: "Dashboard telemetry updated in real time",
      },
    ],
  },
  dlq: {
    id: "dlq",
    label: "DLQ Replay",
    endpoint: "POST /api/jobs/:id/retry",
    badge: "DEAD -> RETRIED",
    payload: `{
  "jobId": "job_3d81e0",
  "previousState": "DEAD",
  "attempts": 3,
  "reason": "Upstream 503 timeout",
  "action": "REPLAY_FROM_DLQ"
}`,
    steps: [
      {
        title: "DLQ Inspection",
        detail: "Located dead job_3d81e0 · Preserved full stack trace",
        log: "POST /api/jobs/job_3d81e0/retry · resetting attempt counter",
      },
      {
        title: "Re-Enqueue",
        detail: "Moved from dead-letter state back to BullMQ active",
        log: "Job job_3d81e0 re-queued with fresh exponential backoff",
      },
      {
        title: "Worker Recovery",
        detail: "Executed within 15s AbortSignal deadline",
        log: "Worker-01 completed job_3d81e0 in 142ms",
      },
      {
        title: "Socket.IO Push",
        detail: "Cleared from DLQ · Emitted job:updated [COMPLETED]",
        log: "DLQ count decremented · Prometheus gauge synced",
      },
    ],
  },
};

const CAPABILITIES = [
  {
    icon: Lock,
    tag: "CONCURRENCY",
    title: "Redis Distributed Locks",
    desc: "Atomic SET NX EX locks and MongoDB atomic claims guarantee zero duplicate executions even across horizontally scaled workers.",
  },
  {
    icon: ShieldCheck,
    tag: "RELIABILITY",
    title: "Idempotency & Backpressure",
    desc: "Deduplicate retries with Idempotency-Key caching and automatically shed excess load with 503 Retry-After protection.",
  },
  {
    icon: RotateCcw,
    tag: "FAULT TOLERANCE",
    title: "Dead Letter Queue & Replay",
    desc: "Jobs exhausting exponential backoff retries are quarantined in the DLQ with full error context and one-click replay.",
  },
  {
    icon: CalendarClock,
    tag: "AUTOMATION",
    title: "Timezone Cron Scheduler",
    desc: "Orchestrate one-time and recurring cron jobs with IANA timezone support and configurable SKIP or RUN_ONCE misfire policies.",
  },
  {
    icon: Zap,
    tag: "REAL-TIME",
    title: "WebSocket Telemetry",
    desc: "Socket.IO with Redis Adapter streams live job transitions, worker heartbeats, and queue depth straight to your dashboard.",
  },
  {
    icon: Activity,
    tag: "OBSERVABILITY",
    title: "Prometheus & Pino Tracing",
    desc: "Pre-wired /metrics scraping, Grafana dashboards, and structured Pino request-ID logs for sub-second incident debugging.",
  },
];

function SpotlightCard({ children, className = "" }) {
  const cardRef = useRef(null);

  const handleMouseMove = (e) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${e.clientX - rect.left}px`);
    el.style.setProperty("--my", `${e.clientY - rect.top}px`);
  };

  return (
    <div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      className={`home-spotlight-card ${className}`}
    >
      {children}
    </div>
  );
}

export function HomePage({ onNavigateAuth }) {
  const [scenarioKey, setScenarioKey] = useState("email");
  const [activeStep, setActiveStep] = useState(3);
  const [running, setRunning] = useState(false);
  const [heroGlowing, setHeroGlowing] = useState(false);
  const heroRef = useRef(null);
  const timersRef = useRef([]);

  const handleHeroMouseMove = (e) => {
    const el = heroRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--hx", `${e.clientX - rect.left}px`);
    el.style.setProperty("--hy", `${e.clientY - rect.top}px`);
    if (!heroGlowing) setHeroGlowing(true);
  };

  const scenario = SCENARIOS[scenarioKey];

  const clearTimers = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  };

  useEffect(() => {
    return () => clearTimers();
  }, []);

  const runSimulation = (targetKey = scenarioKey) => {
    clearTimers();
    setScenarioKey(targetKey);
    setRunning(true);
    setActiveStep(0);

    [1, 2, 3].forEach((stepIdx, i) => {
      const id = window.setTimeout(() => {
        setActiveStep(stepIdx);
        if (stepIdx === 3) {
          setRunning(false);
        }
      }, (i + 1) * 520);
      timersRef.current.push(id);
    });
  };

  return (
    <div className="home-page">
      <div className="home-ambient" aria-hidden="true" />

      <header className="home-nav-wrap">
        <div className="home-nav">
          <a href="#top" className="home-brand">
            <div className="brand-mark">Q</div>
            <span>
              queue<span className="brand-dot">.</span>
            </span>
          </a>

          <nav className="home-nav-links" aria-label="Primary">
            <a href="#pipeline">Live Pipeline</a>
            <a href="#capabilities">Capabilities</a>
            <a href="#architecture">Architecture</a>
          </nav>

          <div className="home-nav-actions">
            <button
              type="button"
              className="button"
              onClick={() => onNavigateAuth("login")}
            >
              Sign in
            </button>
            <button
              type="button"
              className="button primary"
              onClick={() => onNavigateAuth("register")}
            >
              Get started <ArrowRight size={15} />
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="home-main">
        {/* Hero Section */}
        <section
          ref={heroRef}
          onMouseMove={handleHeroMouseMove}
          onMouseEnter={() => setHeroGlowing(true)}
          onMouseLeave={() => setHeroGlowing(false)}
          className={`home-hero ${heroGlowing ? "is-glowing" : ""}`}
        >
          <div className="home-hero-glow" aria-hidden="true" />
          <div className="home-hero-grid-glow" aria-hidden="true" />

          <div className="home-pill">
            <span className="live-dot connected" />
            <span>BULLMQ · REDIS · MONGODB · SOCKET.IO</span>
          </div>

          <h1 className="home-hero-title">
            Distributed jobs,{" "}
            <span className="home-hero-highlight">executed at scale.</span>
          </h1>

          <p className="home-hero-sub">
            An enterprise-grade background job processing platform with{" "}
            <strong>Redis distributed locks</strong>,{" "}
            <strong>idempotent ingestion</strong>,{" "}
            <strong>timezone-aware cron scheduling</strong>, and{" "}
            <strong>real-time WebSocket telemetry</strong>.
          </p>

          <div className="home-hero-ctas">
            <button
              type="button"
              className="button primary home-cta-lg"
              onClick={() => onNavigateAuth("register")}
            >
              Launch workspace <ArrowRight size={16} />
            </button>
            <a href="#pipeline" className="button home-cta-lg">
              <Play size={14} /> Try live pipeline
            </a>
          </div>

          <div className="home-stats-strip">
            <SpotlightCard className="home-stat-item">
              <strong>&lt; 5ms</strong>
              <span>API enqueue latency</span>
            </SpotlightCard>
            <SpotlightCard className="home-stat-item">
              <strong>3x Backoff</strong>
              <span>Automatic retry &amp; DLQ</span>
            </SpotlightCard>
            <SpotlightCard className="home-stat-item">
              <strong>100% Atomic</strong>
              <span>Redis locks &amp; idempotency</span>
            </SpotlightCard>
            <SpotlightCard className="home-stat-item">
              <strong>161 Tests</strong>
              <span>Vitest unit &amp; integration</span>
            </SpotlightCard>
          </div>
        </section>

        {/* Interactive Live Pipeline Simulator */}
        <section id="pipeline" className="home-section">
          <div className="home-section-head">
            <span className="eyebrow">INTERACTIVE SIMULATOR</span>
            <h2>Watch a job travel through the cluster</h2>
            <p>
              Switch between execution modes and trigger a simulated run to see how{" "}
              <strong>queue.</strong> validates, locks, processes, and streams events.
            </p>
          </div>

          <div className="panel home-simulator">
            <div className="home-sim-topbar">
              <div className="home-sim-tabs" role="tablist" aria-label="Job scenarios">
                {Object.values(SCENARIOS).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={scenarioKey === item.id}
                    className={`home-sim-tab ${scenarioKey === item.id ? "active" : ""}`}
                    onClick={() => runSimulation(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="home-sim-controls">
                <span className="mono home-sim-badge">{scenario.badge}</span>
                <button
                  type="button"
                  className="button primary small"
                  onClick={() => runSimulation(scenarioKey)}
                  disabled={running}
                >
                  {running ? (
                    <>
                      <RefreshCw size={13} className="spin" /> Running...
                    </>
                  ) : (
                    <>
                      <Play size={13} /> Trigger job
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="home-sim-grid">
              <div className="home-sim-steps">
                {scenario.steps.map((step, idx) => {
                  const isDone = idx < activeStep || (idx === 3 && activeStep === 3 && !running);
                  const isActive = idx === activeStep && running;
                  const isReached = idx <= activeStep;

                  return (
                    <div
                      key={step.title}
                      className={`home-sim-step ${isReached ? "reached" : ""} ${
                        isActive ? "active" : ""
                      } ${isDone ? "done" : ""}`}
                    >
                      <div className="home-sim-step-icon">
                        {isDone ? (
                          <CheckCircle2 size={16} />
                        ) : isActive ? (
                          <RefreshCw size={15} className="spin" />
                        ) : (
                          <span>0{idx + 1}</span>
                        )}
                      </div>
                      <div className="home-sim-step-copy">
                        <strong>{step.title}</strong>
                        <span>{step.detail}</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="home-sim-terminal">
                <div className="home-terminal-head">
                  <div className="home-terminal-dots" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </div>
                  <span className="mono">{scenario.endpoint}</span>
                  <Terminal size={13} className="muted" />
                </div>

                <pre className="home-terminal-code mono">{scenario.payload}</pre>

                <div className="home-terminal-logs">
                  <div className="home-terminal-logs-title">STREAMING WORKER LOGS</div>
                  {scenario.steps.slice(0, activeStep + 1).map((step, idx) => (
                    <div key={step.title} className="home-log-line mono">
                      <span className="home-log-level">
                        {idx === 3 && !running ? "DONE" : "INFO"}
                      </span>
                      <span>{step.log}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Capabilities Bento Grid */}
        <section id="capabilities" className="home-section">
          <div className="home-section-head">
            <span className="eyebrow">BUILT FOR PRODUCTION</span>
            <h2>Everything a distributed queue needs</h2>
            <p>
              Engineered from the ground up for high-throughput ingestion, strict
              fault-tolerance, and zero-blindspot observability.
            </p>
          </div>

          <div className="home-bento-grid">
            {CAPABILITIES.map(({ icon: Icon, tag, title, desc }) => (
              <SpotlightCard key={title} className="panel home-feature-card">
                <div className="home-feature-top">
                  <div className="home-feature-icon">
                    <Icon size={18} strokeWidth={1.9} />
                  </div>
                  <span className="home-feature-tag mono">{tag}</span>
                </div>
                <h3>{title}</h3>
                <p>{desc}</p>
              </SpotlightCard>
            ))}
          </div>
        </section>

        {/* Architecture Flow */}
        <section id="architecture" className="home-section">
          <div className="panel home-arch-panel">
            <div className="home-arch-copy">
              <span className="eyebrow">SYSTEM ARCHITECTURE</span>
              <h2>Decoupled ingestion, horizontal execution</h2>
              <p>
                API servers validate and enqueue jobs in milliseconds while isolated
                worker nodes acquire distributed locks, execute tasks with strict
                timeouts, and broadcast state changes over Redis-backed WebSockets.
              </p>
            </div>

            <div className="home-arch-flow">
              <div className="home-arch-node">
                <Server size={18} />
                <strong>Express 5 API</strong>
                <span>JWT · Zod · Rate Limit</span>
              </div>
              <ArrowRight size={16} className="home-arch-arrow" />
              <div className="home-arch-node">
                <Layers size={18} />
                <strong>BullMQ + Redis</strong>
                <span>Priority · Locks · Pub/Sub</span>
              </div>
              <ArrowRight size={16} className="home-arch-arrow" />
              <div className="home-arch-node">
                <Cpu size={18} />
                <strong>Worker Cluster</strong>
                <span>Backoff · AbortSignal</span>
              </div>
              <ArrowRight size={16} className="home-arch-arrow" />
              <div className="home-arch-node">
                <Database size={18} />
                <strong>MongoDB + Grafana</strong>
                <span>Audit Trail · Metrics</span>
              </div>
            </div>
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="home-cta-banner">
          <h2>Ready to queue without limits?</h2>
          <p>
            Create your workspace in seconds and monitor every job, schedule, and
            worker in real time.
          </p>
          <div className="home-hero-ctas">
            <button
              type="button"
              className="button primary home-cta-lg"
              onClick={() => onNavigateAuth("register")}
            >
              Create free workspace <ArrowRight size={16} />
            </button>
            <button
              type="button"
              className="button home-cta-lg"
              onClick={() => onNavigateAuth("login")}
            >
              Sign in to dashboard
            </button>
          </div>
        </section>
      </main>

      <footer className="home-footer">
        <div className="home-footer-inner">
          <div className="home-brand">
            <div className="brand-mark">Q</div>
            <span>
              queue<span className="brand-dot">.</span>
            </span>
          </div>
          <span className="muted">
            Distributed Job Processing Platform · Protected by Redis locks &amp; HTTP-only sessions
          </span>
        </div>
      </footer>
    </div>
  );
}

export default HomePage;
