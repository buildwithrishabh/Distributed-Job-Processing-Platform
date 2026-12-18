import { useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Database,
  Layers,
  Lock,
  Menu,
  Play,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldCheck,
  Terminal,
  X,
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
        latency: "3.8ms",
        detail: "Zod validated · Idempotency key cached · Rate limit OK",
        log: "POST /api/jobs 202 Accepted (3.8ms) · key=welcome_usr_9821",
      },
      {
        title: "BullMQ + Redis",
        latency: "1.9ms",
        detail: "Enqueued in bull:jobs:high · Backpressure 12%",
        log: "Enqueued job_7f9a2c into Redis priority stream [attempt 1/3]",
      },
      {
        title: "Worker Node",
        latency: "118ms",
        detail: "Acquired SET NX EX lock · Dispatched via Brevo API",
        log: "Worker-02 acquired lock:job_7f9a2c (TTL 30s) · 200 OK",
        failDetail: "Brevo upstream 503 · Exponential backoff scheduled (2s)",
        failLog: "Worker-02 error: Brevo 503 Service Unavailable · moving to RETRYING [1/3]",
      },
      {
        title: "Socket.IO Push",
        latency: "1.2ms",
        detail: "Emitted job:updated -> room:user_9821 [COMPLETED]",
        log: "WebSocket pushed COMPLETED event to 1 active client",
        failDetail: "Emitted job:updated -> room:user_9821 [RETRYING -> DLQ]",
        failLog: "WebSocket pushed RETRYING event · DLQ guard armed at maxAttempts=3",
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
        latency: "2.1ms",
        detail: "5s poll · Timezone Asia/Kolkata matched nextRunAt",
        log: "Scheduler detected due schedule sched_09er1 (09:00 IST)",
      },
      {
        title: "Atomic Claim",
        latency: "4.4ms",
        detail: "MongoDB findOneAndUpdate + Redis distributed lock",
        log: "Claimed sched_09er1 atomically · advanced nextRunAt +24h",
      },
      {
        title: "Deterministic Enqueue",
        latency: "2.6ms",
        detail: "Enqueued with key sched_09er1:1795933800000",
        log: "Zero duplicate execution guaranteed across 4 replicas",
        failDetail: "Misfire window exceeded (>60s) · Policy SKIP applied",
        failLog: "Misfire detected on sched_09er1 · recorded SKIPPED execution",
      },
      {
        title: "Socket.IO Push",
        latency: "1.4ms",
        detail: "Updated runCount=4 · Emitted schedule:triggered",
        log: "Dashboard telemetry updated in real time",
        failDetail: "Emitted schedule:updated [SKIPPED] · nextRunAt preserved",
        failLog: "WebSocket pushed SKIPPED state to workspace subscribers",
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
        latency: "3.1ms",
        detail: "Located dead job_3d81e0 · Preserved full stack trace",
        log: "POST /api/jobs/job_3d81e0/retry · resetting attempt counter",
      },
      {
        title: "Re-Enqueue",
        latency: "2.3ms",
        detail: "Moved from dead-letter state back to BullMQ active",
        log: "Job job_3d81e0 re-queued with fresh exponential backoff",
      },
      {
        title: "Worker Recovery",
        latency: "142ms",
        detail: "Executed within 15s AbortSignal deadline",
        log: "Worker-01 completed job_3d81e0 in 142ms",
        failDetail: "15s AbortSignal deadline exceeded · Returned to DEAD",
        failLog: "Worker-01 aborted job_3d81e0 after 15000ms · quarantined in DLQ",
      },
      {
        title: "Socket.IO Push",
        latency: "1.1ms",
        detail: "Cleared from DLQ · Emitted job:updated [COMPLETED]",
        log: "DLQ count decremented · Prometheus gauge synced",
        failDetail: "Emitted job:updated [DEAD] · Failure trace persisted",
        failLog: "DLQ alert emitted · Prometheus dead_jobs gauge incremented",
      },
    ],
  },
};

const HERO_METRICS = [
  { value: "< 5ms", label: "API enqueue latency", tag: "INGESTION" },
  { value: "3x Backoff", label: "Automatic retry & DLQ", tag: "RECOVERY" },
  { value: "100% Atomic", label: "Redis locks & idempotency", tag: "CONSISTENCY" },
  { value: "161 Tests", label: "Vitest unit & integration", tag: "VERIFIED" },
];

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

const ARCH_NODES = [
  {
    icon: Server,
    tier: "01 · INGESTION",
    title: "Express 5 API",
    meta: "JWT · Zod · Rate Limit",
    edgeLabel: "enqueue",
  },
  {
    icon: Layers,
    tier: "02 · BROKER",
    title: "BullMQ + Redis",
    meta: "Priority · Locks · Pub/Sub",
    edgeLabel: "dispatch",
  },
  {
    icon: Cpu,
    tier: "03 · EXECUTION",
    title: "Worker Cluster",
    meta: "Backoff · AbortSignal",
    edgeLabel: "persist & emit",
  },
  {
    icon: Database,
    tier: "04 · TELEMETRY",
    title: "MongoDB + Grafana",
    meta: "Audit Trail · Metrics",
    edgeLabel: null,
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
  const [simulateFailure, setSimulateFailure] = useState(false);
  const [activeStep, setActiveStep] = useState(3);
  const [running, setRunning] = useState(false);
  const [copiedPayload, setCopiedPayload] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pageGlowing, setPageGlowing] = useState(false);

  const pageRef = useRef(null);
  const timersRef = useRef([]);

  const handlePageMouseMove = (e) => {
    const el = pageRef.current;
    if (!el) return;
    el.style.setProperty("--hx", `${e.clientX}px`);
    el.style.setProperty("--hy", `${e.clientY}px`);
    if (!pageGlowing) setPageGlowing(true);
  };

  const scenario = SCENARIOS[scenarioKey];

  const clearTimers = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  };

  useEffect(() => {
    return () => clearTimers();
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileMenuOpen]);

  useEffect(() => {
    const sections = Array.from(document.querySelectorAll(".home-reveal"));
    if (!sections.length) return undefined;

    if (
      typeof window.IntersectionObserver === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      sections.forEach((el) => el.classList.add("is-visible"));
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
    );

    sections.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  const runSimulation = (targetKey = scenarioKey, failureMode = simulateFailure) => {
    clearTimers();
    setScenarioKey(targetKey);
    setSimulateFailure(failureMode);
    setRunning(true);
    setActiveStep(0);

    [1, 2, 3].forEach((stepIdx, i) => {
      const id = window.setTimeout(() => {
        setActiveStep(stepIdx);
        if (stepIdx === 3) {
          setRunning(false);
        }
      }, (i + 1) * 480);
      timersRef.current.push(id);
    });
  };

  const handleCopyPayload = async () => {
    try {
      await navigator.clipboard.writeText(scenario.payload);
      setCopiedPayload(true);
      window.setTimeout(() => setCopiedPayload(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleNavClick = (mode) => {
    setMobileMenuOpen(false);
    onNavigateAuth(mode);
  };

  const isFailedOutcome = simulateFailure && !running && activeStep === 3;

  return (
    <div
      ref={pageRef}
      onMouseMove={handlePageMouseMove}
      onMouseEnter={() => setPageGlowing(true)}
      onMouseLeave={() => setPageGlowing(false)}
      className={`home-page ${pageGlowing ? "is-glowing" : ""}`}
    >
      <div className="home-ambient" aria-hidden="true">
        <div className="home-cursor-glow" />
        <div className="home-cursor-grid" />
      </div>

      <header className="home-nav-wrap">
        <div className="home-nav">
          <a href="#top" className="home-brand" aria-label="queue home">
            <div className="brand-mark">Q</div>
            <span className="home-brand-text">
              queue<span className="brand-dot">.</span>
            </span>
            <span className="home-brand-env mono">v2.0</span>
          </a>

          <nav className="home-nav-links" aria-label="Primary">
            <a href="#pipeline">Live Pipeline</a>
            <a href="#capabilities">Capabilities</a>
            <a href="#architecture">Architecture</a>
          </nav>

          <div className="home-nav-actions">
            <button
              type="button"
              className="button home-nav-signin"
              onClick={() => handleNavClick("login")}
            >
              Sign in
            </button>
            <button
              type="button"
              className="button primary"
              onClick={() => handleNavClick("register")}
            >
              Get started <ArrowRight size={15} />
            </button>
            <button
              type="button"
              className="icon-button home-mobile-toggle"
              aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={mobileMenuOpen}
              aria-controls="home-mobile-menu"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
            >
              {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div id="home-mobile-menu" className="home-mobile-drawer">
            <nav className="home-mobile-links" aria-label="Mobile navigation">
              <a href="#pipeline" onClick={() => setMobileMenuOpen(false)}>
                Live Pipeline
              </a>
              <a href="#capabilities" onClick={() => setMobileMenuOpen(false)}>
                Capabilities
              </a>
              <a href="#architecture" onClick={() => setMobileMenuOpen(false)}>
                Architecture
              </a>
            </nav>
            <div className="home-mobile-actions">
              <button
                type="button"
                className="button full"
                onClick={() => handleNavClick("login")}
              >
                Sign in
              </button>
              <button
                type="button"
                className="button primary full"
                onClick={() => handleNavClick("register")}
              >
                Get started <ArrowRight size={15} />
              </button>
            </div>
          </div>
        )}
      </header>

      <main id="top" className="home-main">
        {/* Hero Section */}
        <section className="home-hero">
          <div className="home-pill">
            <span className="home-pill-dot" aria-hidden="true" />
            <span>EXPRESS 5 · BULLMQ · REDIS · MONGODB</span>
          </div>

          <h1 className="home-hero-title">
            Distributed jobs,{" "}
            <span className="home-hero-highlight">executed at scale.</span>
          </h1>

          <p className="home-hero-sub">
            A production-grade background job orchestration platform with{" "}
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

          <div className="home-stats-strip" role="region" aria-label="Platform metrics">
            {HERO_METRICS.map((metric) => (
              <div key={metric.label} className="home-stat-item">
                <span className="home-stat-tag mono">{metric.tag}</span>
                <strong className="mono">{metric.value}</strong>
                <span className="home-stat-label">{metric.label}</span>
              </div>
            ))}
          </div>
        </section>

        {/* Interactive Live Pipeline Simulator */}
        <section id="pipeline" className="home-section home-reveal">
          <div className="home-section-head">
            <span className="eyebrow">INTERACTIVE SIMULATOR</span>
            <h2>Watch a job travel through the cluster</h2>
            <p>
              Switch between execution modes and trigger a simulated run to inspect how{" "}
              <strong>queue.</strong> validates, locks, processes, and streams state transitions.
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
                    onClick={() => runSimulation(item.id, simulateFailure)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="home-sim-controls">
                <button
                  type="button"
                  role="switch"
                  aria-checked={simulateFailure}
                  className={`home-sim-mode-btn mono ${simulateFailure ? "is-fail" : ""}`}
                  onClick={() => runSimulation(scenarioKey, !simulateFailure)}
                  disabled={running}
                  title="Toggle simulated failure and DLQ recovery path"
                >
                  <span className="home-sim-mode-dot" aria-hidden="true" />
                  {simulateFailure ? "Failure path" : "Success path"}
                </button>

                <span className="mono home-sim-badge">{scenario.badge}</span>

                <button
                  type="button"
                  className="button primary small home-trigger-btn"
                  onClick={() => runSimulation(scenarioKey, simulateFailure)}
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
                <div className="home-sim-pane-head">
                  <span className="mono">EXECUTION PIPELINE</span>
                  <span
                    className={`home-sim-status-pill mono ${
                      running ? "is-running" : isFailedOutcome ? "is-failed" : "is-success"
                    }`}
                  >
                    {running ? "DISPATCHING" : isFailedOutcome ? "RETRY / DLQ" : "COMPLETED"}
                  </span>
                </div>

                <div className="home-sim-step-list">
                  {scenario.steps.map((step, idx) => {
                    const isFailedStep = simulateFailure && idx >= 2 && idx <= activeStep;
                    const isDone =
                      !isFailedStep &&
                      (idx < activeStep || (idx === 3 && activeStep === 3 && !running));
                    const isActive = idx === activeStep && running;
                    const isReached = idx <= activeStep;
                    const detailText =
                      simulateFailure && step.failDetail ? step.failDetail : step.detail;

                    return (
                      <div
                        key={step.title}
                        className={`home-sim-step ${isReached ? "reached" : ""} ${
                          isActive ? "active" : ""
                        } ${isDone ? "done" : ""} ${isFailedStep ? "failed" : ""}`}
                      >
                        <div className="home-sim-step-icon">
                          {isFailedStep ? (
                            <AlertTriangle size={15} />
                          ) : isDone ? (
                            <CheckCircle2 size={16} />
                          ) : isActive ? (
                            <RefreshCw size={15} className="spin" />
                          ) : (
                            <span>0{idx + 1}</span>
                          )}
                        </div>
                        <div className="home-sim-step-copy">
                          <div className="home-sim-step-row">
                            <strong>{step.title}</strong>
                            <span className="home-sim-latency mono">{step.latency}</span>
                          </div>
                          <span>{detailText}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="home-sim-terminal">
                <div className="home-terminal-head">
                  <div className="home-terminal-dots" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </div>
                  <span className="mono home-terminal-endpoint">{scenario.endpoint}</span>
                  <div className="home-terminal-actions">
                    <span className="home-sim-env-tag mono">SIMULATED</span>
                    <button
                      type="button"
                      className="home-copy-btn mono"
                      onClick={handleCopyPayload}
                      aria-label="Copy JSON payload"
                    >
                      {copiedPayload ? <Check size={12} /> : <Copy size={12} />}
                      <span>{copiedPayload ? "Copied" : "Copy"}</span>
                    </button>
                  </div>
                </div>

                <pre className="home-terminal-code mono">{scenario.payload}</pre>

                <div className="home-terminal-logs">
                  <div className="home-terminal-logs-header">
                    <span className="home-terminal-logs-title">
                      <Terminal size={12} /> STREAMING WORKER LOGS
                    </span>
                    <span className="mono home-terminal-count">
                      {activeStep + 1}/4 events
                    </span>
                  </div>

                  <div className="home-log-stream" aria-live="polite">
                    {scenario.steps.slice(0, activeStep + 1).map((step, idx) => {
                      const isFailLog = simulateFailure && idx >= 2;
                      const logText = simulateFailure && step.failLog ? step.failLog : step.log;
                      const levelLabel = isFailLog
                        ? idx === 3
                          ? "WARN"
                          : "ERR"
                        : idx === 3 && !running
                          ? "DONE"
                          : "INFO";

                      return (
                        <div key={step.title} className="home-log-line mono">
                          <span
                            className={`home-log-level ${
                              isFailLog ? "is-error" : levelLabel === "DONE" ? "is-done" : ""
                            }`}
                          >
                            {levelLabel}
                          </span>
                          <span className="home-log-msg">{logText}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Capabilities Bento Grid */}
        <section id="capabilities" className="home-section home-reveal">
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
        <section id="architecture" className="home-section home-reveal">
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
              {ARCH_NODES.map((node) => {
                const NodeIcon = node.icon;
                return (
                  <div key={node.title} className="home-arch-segment">
                    <div className="home-arch-node">
                      <div className="home-arch-node-top">
                        <div className="home-arch-node-icon">
                          <NodeIcon size={17} />
                        </div>
                        <span className="home-arch-tier mono">{node.tier}</span>
                      </div>
                      <strong>{node.title}</strong>
                      <span className="home-arch-meta mono">{node.meta}</span>
                    </div>

                    {node.edgeLabel && (
                      <div className="home-arch-connector" aria-hidden="true">
                        <span className="home-arch-edge-label mono">{node.edgeLabel}</span>
                        <div className="home-arch-edge-line">
                          <ArrowRight size={14} className="home-arch-arrow" />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="home-cta-banner home-reveal">
          <span className="eyebrow">START ORCHESTRATING</span>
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
          <div className="home-footer-brand">
            <div className="home-brand">
              <div className="brand-mark">Q</div>
              <span>
                queue<span className="brand-dot">.</span>
              </span>
            </div>
            <span className="home-footer-copy">
              Distributed Job Processing Platform · Protected by Redis locks &amp; HTTP-only sessions
            </span>
          </div>

          <nav className="home-footer-links" aria-label="Footer">
            <a href="#pipeline">Live Pipeline</a>
            <a href="#capabilities">Capabilities</a>
            <a href="#architecture">Architecture</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}

export default HomePage;
