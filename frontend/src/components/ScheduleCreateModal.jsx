import { useState } from "react";
import {
  CalendarClock,
  Clock3,
  LoaderCircle,
  Plus,
  Settings2,
  Shield,
  Sparkles,
  X,
} from "lucide-react";
import { api } from "../api";
import { errorText } from "../utils";
import { Field, FormSelect, InlineError } from "./Common";

const SCHEDULE_TYPE_OPTIONS = [
  { value: "RECURRING", label: "Recurring (Cron)", desc: "Runs automatically on a cron schedule" },
  { value: "ONCE", label: "One-time (Run once)", desc: "Runs once at a specific date & time" },
];

const TIMEZONE_OPTIONS = [
  { value: "UTC", label: "UTC", desc: "Coordinated Universal Time" },
  { value: "Asia/Kolkata", label: "Asia/Kolkata", desc: "India Standard Time (UTC+5:30)" },
  { value: "America/New_York", label: "America/New_York", desc: "US Eastern Time" },
  { value: "America/Chicago", label: "America/Chicago", desc: "US Central Time" },
  { value: "America/Los_Angeles", label: "America/Los_Angeles", desc: "US Pacific Time" },
  { value: "Europe/London", label: "Europe/London", desc: "UK (GMT / BST)" },
  { value: "Europe/Berlin", label: "Europe/Berlin", desc: "Central European Time" },
  { value: "Asia/Dubai", label: "Asia/Dubai", desc: "Gulf Standard Time (UTC+4)" },
  { value: "Asia/Singapore", label: "Asia/Singapore", desc: "Singapore Time (UTC+8)" },
  { value: "Asia/Tokyo", label: "Asia/Tokyo", desc: "Japan Standard Time (UTC+9)" },
  { value: "Australia/Sydney", label: "Australia/Sydney", desc: "Australian Eastern Time" },
];

const MISFIRE_OPTIONS = [
  { value: "SKIP", label: "SKIP (Ignore missed)", desc: "Skip missed runs after downtime" },
  { value: "RUN_ONCE", label: "RUN_ONCE (Catch up once)", desc: "Trigger once immediately if missed" },
];

const CRON_PRESETS = [
  { label: "Every 1 min", expr: "* * * * *" },
  { label: "Every 5 mins", expr: "*/5 * * * *" },
  { label: "Hourly", expr: "0 * * * *" },
  { label: "Daily 9 AM", expr: "0 9 * * *" },
  { label: "Mon 9 AM", expr: "0 9 * * 1" },
];

const describeCron = (expr = "") => {
  const map = {
    "* * * * *": "Runs every minute",
    "*/5 * * * *": "Runs every 5 minutes",
    "0 * * * *": "Runs at minute 0 of every hour",
    "0 9 * * *": "Runs daily at 09:00 in selected timezone",
    "0 9 * * 1": "Runs every Monday at 09:00 in selected timezone",
  };
  return map[expr.trim()] || "5-field cron: minute · hour · day · month · weekday";
};

export function ScheduleCreateModal({ onClose, onCreated }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});

  const [name, setName] = useState("");
  const [scheduleType, setScheduleType] = useState("RECURRING");
  const [runAtLocal, setRunAtLocal] = useState("");
  const [cronExpression, setCronExpression] = useState("*/5 * * * *");
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [misfirePolicy, setMisfirePolicy] = useState("SKIP");
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [html, setHtml] = useState("");
  const [text, setText] = useState("");
  const [priority, setPriority] = useState(0);
  const [maxAttempts, setMaxAttempts] = useState(3);

  const applyEmailPreset = (kind) => {
    setFieldErrors({});
    setError("");
    if (kind === "digest") {
      setName("Daily Platform Digest");
      setScheduleType("RECURRING");
      setCronExpression("0 9 * * *");
      setTo("user@example.com");
      setSubject("Daily Job Throughput Digest");
      setBody("Here is your scheduled daily platform summary.");
      setHtml("<p>Here is your scheduled <strong>daily platform summary</strong>.</p>");
      setText("Here is your scheduled daily platform summary.");
      setPriority(1);
    } else if (kind === "reminder") {
      setName("Weekly Cleanup Reminder");
      setScheduleType("RECURRING");
      setCronExpression("0 9 * * 1");
      setTo("ops@example.com");
      setSubject("Weekly DLQ & Queue Audit");
      setBody("Reminder: review failed or dead jobs in your workspace.");
      setHtml("<p>Reminder: review <strong>failed or dead jobs</strong> in your workspace.</p>");
      setText("Reminder: review failed or dead jobs in your workspace.");
      setPriority(2);
    }
  };

  const validate = () => {
    const next = {};
    if (!name.trim()) next.name = "Schedule name is required.";
    if (scheduleType === "ONCE") {
      if (!runAtLocal) {
        next.runAtLocal = "Select a date and time.";
      } else if (Number.isNaN(new Date(runAtLocal).getTime())) {
        next.runAtLocal = "Enter a valid date and time.";
      }
    } else {
      const parts = cronExpression.trim().split(/\s+/).filter(Boolean);
      if (!cronExpression.trim()) {
        next.cronExpression = "Cron expression is required.";
      } else if (parts.length < 5 || parts.length > 6) {
        next.cronExpression = "Expected 5 space-separated cron fields (e.g. */5 * * * *).";
      }
    }
    const cleanTo = to.trim();
    if (!cleanTo) {
      next.to = "Recipient email is required.";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanTo)) {
      next.to = "Enter a valid email address.";
    }
    if (!subject.trim()) next.subject = "Subject is required.";
    return next;
  };

  async function submit(event) {
    event.preventDefault();
    if (busy) return;

    const nextErrors = validate();
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setBusy(true);
    setError("");

    try {
      const payload = {
        to: to.trim(),
        subject: subject.trim(),
        ...(body ? { body } : {}),
        ...(html ? { html } : {}),
        ...(text ? { text } : {}),
      };

      const bodyData = {
        name: name.trim(),
        jobType: "email",
        payload,
        scheduleType,
        timezone,
        misfirePolicy,
        priority: Number(priority),
        maxAttempts: Number(maxAttempts),
        ...(scheduleType === "ONCE"
          ? { runAt: new Date(runAtLocal).toISOString() }
          : { cronExpression: cronExpression.trim() }),
      };

      const res = await api.createSchedule(bodyData);
      onCreated(res.schedule);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="overlay modal-center"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="modal-dialog create-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-schedule-title"
      >
        <div className="modal-header">
          <div className="modal-title-wrap">
            <div className="eyebrow modal-eyebrow">
              <span className="terminal-dot" /> SCHEDULE NEW JOB
            </div>
            <h2 id="modal-schedule-title">Create Email Schedule</h2>
          </div>
          <div className="modal-header-actions">
            <kbd className="shortcut-badge">ESC</kbd>
            <button
              type="button"
              className="icon-button bordered"
              onClick={onClose}
              aria-label="Close modal"
              title="Close modal (Esc)"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="modal-body">
          <div className="info-callout">
            <span className="callout-icon">
              <CalendarClock size={16} />
            </span>
            <div>
              <strong>Distributed Scheduler · BullMQ</strong>
              <p>
                Persisted in MongoDB with UTC-normalized triggers, Redis locks, and automatic retry backoff.
              </p>
            </div>
          </div>

          <div className="template-pills">
            <span className="template-pills-label">
              <Sparkles size={12} /> Quick templates:
            </span>
            <button
              type="button"
              className="template-pill"
              disabled={busy}
              onClick={() => applyEmailPreset("digest")}
            >
              Daily Digest
            </button>
            <button
              type="button"
              className="template-pill"
              disabled={busy}
              onClick={() => applyEmailPreset("reminder")}
            >
              Weekly Audit
            </button>
          </div>

          <form id="create-schedule-form" onSubmit={submit} className="form-stack modal-form" noValidate>
            <div className="form-section-title mono">1 · SCHEDULE TIMING</div>
            <div className="form-row-2">
              <Field
                label={
                  <>
                    Schedule name <span className="req-mark">*</span>
                  </>
                }
              >
                <input
                  name="name"
                  required
                  disabled={busy}
                  placeholder="e.g., Daily Digest"
                  value={name}
                  aria-invalid={Boolean(fieldErrors.name)}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (fieldErrors.name) setFieldErrors((p) => ({ ...p, name: "" }));
                  }}
                />
                {fieldErrors.name && (
                  <span className="field-error-text">{fieldErrors.name}</span>
                )}
              </Field>
              <Field label="Schedule type">
                <FormSelect
                  value={scheduleType}
                  onChange={(val) => {
                    setScheduleType(val);
                    setFieldErrors((p) => ({ ...p, runAtLocal: "", cronExpression: "" }));
                  }}
                  options={SCHEDULE_TYPE_OPTIONS}
                  ariaLabel="Schedule type"
                />
              </Field>
            </div>

            {scheduleType === "ONCE" ? (
              <Field
                label={
                  <>
                    Run at (local time) <span className="req-mark">*</span>
                  </>
                }
              >
                <input
                  name="runAt"
                  type="datetime-local"
                  required
                  disabled={busy}
                  value={runAtLocal}
                  aria-invalid={Boolean(fieldErrors.runAtLocal)}
                  onChange={(e) => {
                    setRunAtLocal(e.target.value);
                    if (fieldErrors.runAtLocal) setFieldErrors((p) => ({ ...p, runAtLocal: "" }));
                  }}
                />
                {fieldErrors.runAtLocal ? (
                  <span className="field-error-text">{fieldErrors.runAtLocal}</span>
                ) : (
                  <span className="field-helper-text">
                    <Clock3 size={11} /> Interpreted in your local browser timezone and stored as UTC.
                  </span>
                )}
              </Field>
            ) : (
              <>
                <div className="template-pills">
                  <span className="template-pills-label">Cron presets:</span>
                  {CRON_PRESETS.map((p) => (
                    <button
                      key={p.expr}
                      type="button"
                      disabled={busy}
                      className={`template-pill ${
                        cronExpression.trim() === p.expr ? "is-selected" : ""
                      }`}
                      onClick={() => {
                        setCronExpression(p.expr);
                        if (fieldErrors.cronExpression) {
                          setFieldErrors((prev) => ({ ...prev, cronExpression: "" }));
                        }
                      }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <div className="form-row-2">
                  <Field
                    label={
                      <>
                        Cron expression <span className="req-mark">*</span>
                      </>
                    }
                  >
                    <input
                      name="cronExpression"
                      required
                      disabled={busy}
                      className="mono"
                      placeholder="*/5 * * * *"
                      value={cronExpression}
                      aria-invalid={Boolean(fieldErrors.cronExpression)}
                      onChange={(e) => {
                        setCronExpression(e.target.value);
                        if (fieldErrors.cronExpression) {
                          setFieldErrors((p) => ({ ...p, cronExpression: "" }));
                        }
                      }}
                    />
                    {fieldErrors.cronExpression ? (
                      <span className="field-error-text">{fieldErrors.cronExpression}</span>
                    ) : (
                      <span className="field-helper-text">{describeCron(cronExpression)}</span>
                    )}
                  </Field>
                  <Field label="Timezone">
                    <FormSelect
                      value={timezone}
                      onChange={setTimezone}
                      options={TIMEZONE_OPTIONS}
                      ariaLabel="Timezone"
                    />
                    <span className="field-helper-text mono">Active: {timezone}</span>
                  </Field>
                </div>
              </>
            )}

            <div className="form-section-title mono">2 · EMAIL PAYLOAD</div>
            <div className="form-row-2">
              <Field
                label={
                  <>
                    Recipient email <span className="req-mark">*</span>
                  </>
                }
              >
                <input
                  name="to"
                  type="email"
                  required
                  disabled={busy}
                  placeholder="name@example.com"
                  value={to}
                  aria-invalid={Boolean(fieldErrors.to)}
                  onChange={(e) => {
                    setTo(e.target.value);
                    if (fieldErrors.to) setFieldErrors((p) => ({ ...p, to: "" }));
                  }}
                />
                {fieldErrors.to && <span className="field-error-text">{fieldErrors.to}</span>}
              </Field>
              <Field
                label={
                  <>
                    Subject <span className="req-mark">*</span>
                  </>
                }
              >
                <input
                  name="subject"
                  required
                  disabled={busy}
                  placeholder="Your email subject"
                  value={subject}
                  aria-invalid={Boolean(fieldErrors.subject)}
                  onChange={(e) => {
                    setSubject(e.target.value);
                    if (fieldErrors.subject) setFieldErrors((p) => ({ ...p, subject: "" }));
                  }}
                />
                {fieldErrors.subject && (
                  <span className="field-error-text">{fieldErrors.subject}</span>
                )}
              </Field>
            </div>

            <Field label="Body (Plain Text)">
              <textarea
                name="body"
                rows={3}
                disabled={busy}
                placeholder="A plain text message..."
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </Field>

            <div className="form-row-2">
              <Field label="HTML content (optional)">
                <textarea
                  name="html"
                  rows={2}
                  className="mono"
                  disabled={busy}
                  placeholder="<p>Optional HTML content</p>"
                  value={html}
                  onChange={(e) => setHtml(e.target.value)}
                />
              </Field>
              <Field label="Text fallback (optional)">
                <textarea
                  name="text"
                  rows={2}
                  disabled={busy}
                  placeholder="Optional plain text version"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
              </Field>
            </div>

            <details className="advanced">
              <summary>
                <Settings2 size={14} /> Advanced scheduler settings
              </summary>
              <div className="advanced-fields">
                <Field label="Priority (higher = sooner)">
                  <input
                    name="priority"
                    type="number"
                    min="0"
                    disabled={busy}
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                  />
                </Field>
                <Field label="Max attempts">
                  <input
                    name="maxAttempts"
                    type="number"
                    min="1"
                    step="1"
                    disabled={busy}
                    value={maxAttempts}
                    onChange={(e) => setMaxAttempts(e.target.value)}
                  />
                </Field>
                <div className="form-span-2">
                  <Field label="Misfire policy">
                    <FormSelect
                      value={misfirePolicy}
                      onChange={setMisfirePolicy}
                      options={MISFIRE_OPTIONS}
                      ariaLabel="Misfire policy"
                      dropUp
                    />
                  </Field>
                </div>
              </div>
            </details>

            {error && <InlineError>{error}</InlineError>}
          </form>
        </div>

        <div className="modal-footer">
          <div className="modal-footer-hint">
            <Shield size={13} />
            <span>Redis BullMQ Scheduler</span>
          </div>
          <div className="modal-footer-actions">
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="create-schedule-form"
              className="button primary"
              disabled={busy}
            >
              {busy ? (
                <>
                  <LoaderCircle className="spin" size={15} /> Creating...
                </>
              ) : (
                <>
                  <Plus size={15} /> Create schedule
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default ScheduleCreateModal;
