import { useState } from "react";
import {
  Code2,
  LoaderCircle,
  Mail,
  Plus,
  Settings2,
  Shield,
  X,
  Zap,
} from "lucide-react";
import { api } from "../api";
import { errorText } from "../utils";
import { Field, InlineError } from "./Common";

export function JobSubmitModal({ onClose, onCreated }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [useIdempotency, setUseIdempotency] = useState(true);

  // Form states to support one-click preset templates
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [html, setHtml] = useState("");
  const [text, setText] = useState("");
  const [priority, setPriority] = useState(0);
  const [maxAttempts, setMaxAttempts] = useState(3);

  const applyTemplate = (type) => {
    setFieldErrors({});
    setError("");
    if (type === "welcome") {
      setTo("user@example.com");
      setSubject("Welcome to Queue Platform!");
      setBody("Your account has been activated. Welcome to high-throughput background processing!");
      setHtml("<p>Your account has been <strong>activated</strong>.</p>");
      setText("Your account has been activated.");
      setPriority(1);
    } else if (type === "reset") {
      setTo("security@example.com");
      setSubject("Security: Reset your authorization token");
      setBody("Please use token 984-219 to verify your identity.");
      setHtml("<p>Use verification token: <code>984-219</code></p>");
      setText("Use verification token: 984-219");
      setPriority(5);
    } else if (type === "report") {
      setTo("analytics@example.com");
      setSubject("Weekly Job Throughput Digest (Sample)");
      setBody("Sample weekly summary email generated for testing the background worker.");
      setHtml("<p>Sample weekly summary email for testing the background worker.</p>");
      setText("Sample weekly summary email for testing the background worker.");
      setPriority(2);
    }
  };

  const payloadObj = {
    to: to.trim() || "name@example.com",
    subject: subject.trim() || "Your email subject",
    ...(body ? { body } : {}),
    ...(html ? { html } : {}),
    ...(text ? { text } : {}),
  };

  const validate = () => {
    const next = {};
    const cleanTo = to.trim();
    if (!cleanTo) {
      next.to = "Recipient email is required.";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanTo)) {
      next.to = "Enter a valid email address.";
    }
    if (!subject.trim()) {
      next.subject = "Subject is required.";
    }
    return next;
  };

  async function submit(event) {
    event.preventDefault();
    if (busy) return;

    const nextErrors = validate();
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      const firstInvalid = Object.keys(nextErrors)[0];
      document.querySelector(`#create-job-form [name="${firstInvalid}"]`)?.focus();
      return;
    }

    setBusy(true);
    setError("");

    try {
      const submitPayload = {
        to: to.trim(),
        subject: subject.trim(),
        ...(body ? { body } : {}),
        ...(html ? { html } : {}),
        ...(text ? { text } : {}),
      };

      const jobData = {
        type: "email",
        payload: submitPayload,
        priority: Number(priority),
        maxAttempts: Number(maxAttempts),
      };

      const result = await api.createJob(
        jobData,
        useIdempotency ? crypto.randomUUID() : ""
      );
      onCreated(result.job);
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
        aria-labelledby="modal-create-title"
      >
        <div className="modal-header">
          <div className="modal-title-wrap">
            <div className="eyebrow modal-eyebrow">
              <span className="terminal-dot" /> DISPATCH NEW JOB
            </div>
            <h2 id="modal-create-title">Create Email Job</h2>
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
              <Mail size={16} />
            </span>
            <div>
              <strong>Email Processor · BullMQ</strong>
              <p>
                Asynchronously processed by distributed Node.js workers with automatic retry backoff.
              </p>
            </div>
          </div>

          <div className="template-pills">
            <span className="template-pills-label">
              <Zap size={12} /> Quick templates:
            </span>
            <button
              type="button"
              className="template-pill"
              disabled={busy}
              onClick={() => applyTemplate("welcome")}
            >
              Welcome Email
            </button>
            <button
              type="button"
              className="template-pill"
              disabled={busy}
              onClick={() => applyTemplate("reset")}
            >
              Password Reset
            </button>
            <button
              type="button"
              className="template-pill"
              disabled={busy}
              onClick={() => applyTemplate("report")}
            >
              System Report
            </button>
          </div>

          <form id="create-job-form" onSubmit={submit} className="form-stack modal-form" noValidate>
            <div className="form-section-title mono">1 · DELIVERY</div>
            <div className="form-row-2">
              <Field
                label={
                  <>
                    Recipient email <span className="req-mark">*</span>
                  </>
                }
              >
                <input
                  id="job-to-input"
                  name="to"
                  type="email"
                  required
                  disabled={busy}
                  placeholder="name@example.com"
                  value={to}
                  aria-invalid={Boolean(fieldErrors.to)}
                  aria-describedby={fieldErrors.to ? "job-to-error" : undefined}
                  onChange={(e) => {
                    setTo(e.target.value);
                    if (fieldErrors.to) setFieldErrors((p) => ({ ...p, to: "" }));
                  }}
                />
                {fieldErrors.to && (
                  <span id="job-to-error" className="field-error-text" role="alert">
                    {fieldErrors.to}
                  </span>
                )}
              </Field>
              <Field
                label={
                  <>
                    Subject <span className="req-mark">*</span>
                  </>
                }
              >
                <input
                  id="job-subject-input"
                  name="subject"
                  required
                  disabled={busy}
                  placeholder="Your email subject"
                  value={subject}
                  aria-invalid={Boolean(fieldErrors.subject)}
                  aria-describedby={fieldErrors.subject ? "job-subject-error" : undefined}
                  onChange={(e) => {
                    setSubject(e.target.value);
                    if (fieldErrors.subject) setFieldErrors((p) => ({ ...p, subject: "" }));
                  }}
                />
                {fieldErrors.subject && (
                  <span id="job-subject-error" className="field-error-text" role="alert">
                    {fieldErrors.subject}
                  </span>
                )}
              </Field>
            </div>

            <div className="form-section-title mono">2 · MESSAGE CONTENT</div>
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
                <Settings2 size={14} /> Advanced execution settings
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
                <label className="check-row">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={useIdempotency}
                    onChange={(e) => setUseIdempotency(e.target.checked)}
                  />
                  <span>Protect against duplicate submissions (Idempotency-Key)</span>
                </label>
              </div>
            </details>

            <details className="advanced">
              <summary>
                <Code2 size={14} /> JSON payload preview
              </summary>
              <pre className="modal-json-preview mono">
                {JSON.stringify(
                  {
                    type: "email",
                    priority: Number(priority),
                    maxAttempts: Number(maxAttempts),
                    payload: payloadObj,
                  },
                  null,
                  2
                )}
              </pre>
            </details>

            {error && <InlineError>{error}</InlineError>}
          </form>
        </div>

        <div className="modal-footer">
          <div className="modal-footer-hint">
            <Shield size={13} />
            <span>Redis BullMQ Queue</span>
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
              form="create-job-form"
              className="button primary"
              disabled={busy}
            >
              {busy ? (
                <>
                  <LoaderCircle className="spin" size={15} /> Submitting...
                </>
              ) : (
                <>
                  <Plus size={15} /> Submit job
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default JobSubmitModal;
