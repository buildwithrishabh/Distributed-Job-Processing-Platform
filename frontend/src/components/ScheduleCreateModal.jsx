import { useState } from "react";
import { CalendarClock, LoaderCircle, Plus, Settings2, Sparkles, X } from "lucide-react";
import { api } from "../api";
import { errorText } from "../utils";
import { Field, InlineError } from "./Common";

const TIMEZONES = [
  "UTC",
  "Asia/Kolkata",
  "America/New_York",
  "America/Los_Angeles",
  "Europe/London",
  "Asia/Tokyo",
  "Asia/Singapore",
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
    "0 9 * * *": "Runs daily at 09:00 in the selected timezone",
    "0 9 * * 1": "Runs every Monday at 09:00 in the selected timezone",
  };
  return map[expr.trim()] || "Format: minute · hour · day · month · weekday";
};

export function ScheduleCreateModal({ onClose, onCreated }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [name, setName] = useState("");
  const [scheduleType, setScheduleType] = useState("RECURRING");
  const [runAtLocal, setRunAtLocal] = useState("");
  const [cronExpression, setCronExpression] = useState("*/5 * * * *");
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [misfirePolicy, setMisfirePolicy] = useState("SKIP");
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [priority, setPriority] = useState(0);
  const [maxAttempts, setMaxAttempts] = useState(3);

  const applyEmailPreset = (kind) => {
    if (kind === "digest") {
      setName("Daily Platform Digest");
      setTo("user@example.com");
      setSubject("Daily Job Throughput Digest");
      setBody("Here is your scheduled daily platform summary.");
    } else if (kind === "reminder") {
      setName("Weekly Cleanup Reminder");
      setTo("ops@example.com");
      setSubject("Weekly DLQ & Queue Audit");
      setBody("Reminder: review failed or dead jobs in your workspace.");
    }
  };

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");

    try {
      const payload = {
        to,
        subject,
        ...(body ? { body } : {}),
      };

      const bodyData = {
        name,
        jobType: "email",
        payload,
        scheduleType,
        timezone,
        misfirePolicy,
        priority: Number(priority),
        maxAttempts: Number(maxAttempts),
        ...(scheduleType === "ONCE"
          ? { runAt: new Date(runAtLocal).toISOString() }
          : { cronExpression }),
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
              <span className="terminal-dot" /> NEW JOB SCHEDULE
            </div>
            <h2 id="modal-schedule-title">Create Schedule</h2>
          </div>
          <div className="modal-header-actions">
            <kbd className="shortcut-badge">ESC</kbd>
            <button className="icon-button bordered" onClick={onClose} title="Close modal (Esc)">
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="modal-body">
          <div className="info-callout">
            <span>⏱</span>
            <div>
              <strong>Distributed Scheduler · BullMQ</strong>
              <p>
                Persisted in MongoDB with UTC-normalized timestamps and automatic worker dispatch.
              </p>
            </div>
          </div>

          <div className="template-pills">
            <span className="template-pills-label">
              <Sparkles size={12} color="var(--primary)" /> Quick templates:
            </span>
            <button
              type="button"
              className="template-pill"
              onClick={() => applyEmailPreset("digest")}
            >
              Daily Digest
            </button>
            <button
              type="button"
              className="template-pill"
              onClick={() => applyEmailPreset("reminder")}
            >
              Weekly Audit
            </button>
          </div>

          <form id="create-schedule-form" onSubmit={submit} className="form-stack modal-form">
            <div className="form-row-2">
              <Field label="Schedule name">
                <input
                  required
                  placeholder="e.g., Daily Digest"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
              <Field label="Schedule type">
                <div style={{ display: "flex", gap: 6 }}>
                  <button
                    type="button"
                    className={`button small full ${scheduleType === "RECURRING" ? "primary" : "secondary"}`}
                    onClick={() => setScheduleType("RECURRING")}
                  >
                    Recurring (Cron)
                  </button>
                  <button
                    type="button"
                    className={`button small full ${scheduleType === "ONCE" ? "primary" : "secondary"}`}
                    onClick={() => setScheduleType("ONCE")}
                  >
                    One-time
                  </button>
                </div>
              </Field>
            </div>

            {scheduleType === "ONCE" ? (
              <Field label="Run at (local time)">
                <input
                  type="datetime-local"
                  required
                  value={runAtLocal}
                  onChange={(e) => setRunAtLocal(e.target.value)}
                />
              </Field>
            ) : (
              <>
                <div className="template-pills">
                  <span className="template-pills-label">Cron presets:</span>
                  {CRON_PRESETS.map((p) => (
                    <button
                      key={p.expr}
                      type="button"
                      className="template-pill"
                      onClick={() => setCronExpression(p.expr)}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <div className="form-row-2">
                  <Field label="Cron expression">
                    <input
                      required
                      className="mono"
                      placeholder="*/5 * * * *"
                      value={cronExpression}
                      onChange={(e) => setCronExpression(e.target.value)}
                    />
                    <small className="muted" style={{ fontSize: "11px", marginTop: 4 }}>
                      {describeCron(cronExpression)}
                    </small>
                  </Field>
                  <Field label="Timezone">
                    <select value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                      {TIMEZONES.map((tz) => (
                        <option key={tz} value={tz}>
                          {tz}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
              </>
            )}

            <div className="form-row-2">
              <Field label="Recipient email">
                <input
                  type="email"
                  required
                  placeholder="name@example.com"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                />
              </Field>
              <Field label="Email subject">
                <input
                  required
                  placeholder="Scheduled report"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                />
              </Field>
            </div>

            <Field label="Email body (optional)">
              <textarea
                rows={2}
                placeholder="Plain text message..."
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </Field>

            <details className="advanced">
              <summary>
                <Settings2 size={14} /> Advanced scheduler settings
              </summary>
              <div className="advanced-fields">
                <div className="form-row-2">
                  <Field label="Misfire policy">
                    <select
                      value={misfirePolicy}
                      onChange={(e) => setMisfirePolicy(e.target.value)}
                    >
                      <option value="SKIP">SKIP (Ignore missed)</option>
                      <option value="RUN_ONCE">RUN_ONCE (Catch up once)</option>
                    </select>
                  </Field>
                  <Field label="Priority">
                    <input
                      type="number"
                      min="0"
                      value={priority}
                      onChange={(e) => setPriority(e.target.value)}
                    />
                  </Field>
                </div>
                <Field label="Max attempts">
                  <input
                    type="number"
                    min="1"
                    value={maxAttempts}
                    onChange={(e) => setMaxAttempts(e.target.value)}
                  />
                </Field>
              </div>
            </details>

            {error && <InlineError>{error}</InlineError>}
          </form>
        </div>

        <div className="modal-footer">
          <div className="modal-footer-hint">
            <CalendarClock size={13} />
            <span>Dispatches into BullMQ job-queue</span>
          </div>
          <div className="modal-footer-actions">
            <button type="button" className="button secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              form="create-schedule-form"
              className="button primary"
              disabled={busy}
            >
              {busy ? <LoaderCircle className="spin" size={15} /> : <Plus size={15} />}{" "}
              Create schedule
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default ScheduleCreateModal;
