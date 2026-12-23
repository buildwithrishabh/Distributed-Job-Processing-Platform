import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  LoaderCircle,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Shield,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../api";
import { useSocket } from "../context/SocketContext";
import { errorText, fmtDate, shortId } from "../utils";
import { ConfirmModal, ErrorPanel, Field, FormSelect, InlineError } from "./Common";
import { DetailField } from "./JobDetailModal";
import { LoadingRows } from "./JobsTable";

const TIMEZONE_OPTIONS = [
  { value: "UTC", label: "UTC", desc: "Coordinated Universal Time" },
  { value: "Asia/Kolkata", label: "Asia/Kolkata", desc: "India Standard Time (UTC+5:30)" },
  { value: "America/New_York", label: "America/New_York", desc: "US Eastern Time" },
  { value: "America/Los_Angeles", label: "America/Los_Angeles", desc: "US Pacific Time" },
  { value: "Europe/London", label: "Europe/London", desc: "UK (GMT / BST)" },
  { value: "Asia/Tokyo", label: "Asia/Tokyo", desc: "Japan Standard Time (UTC+9)" },
  { value: "Asia/Singapore", label: "Asia/Singapore", desc: "Singapore Time (UTC+8)" },
];

const MISFIRE_OPTIONS = [
  { value: "SKIP", label: "SKIP", desc: "Ignore missed runs after downtime" },
  { value: "RUN_ONCE", label: "RUN_ONCE", desc: "Catch up once if missed" },
];

const scheduleStatusKind = (status) => {
  if (status === "ACTIVE" || status === "COMPLETED") return "completed";
  if (status === "PAUSED") return "retrying";
  if (status === "CANCELLED") return "cancelled";
  return "pending";
};

const execStatusKind = (status) => {
  if (status === "COMPLETED") return "completed";
  if (status === "FAILED") return "failed";
  if (status === "SKIPPED") return "cancelled";
  return "pending";
};

export function ScheduleDetailModal({ id, onClose, onChanged, onSelectJob, notify }) {
  const [schedule, setSchedule] = useState(null);
  const [executions, setExecutions] = useState([]);
  const [error, setError] = useState("");
  const [editError, setEditError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState("");
  const [confirmState, setConfirmState] = useState(null);
  const [editing, setEditing] = useState(false);
  const touchStartRef = useRef(null);

  const [editName, setEditName] = useState("");
  const [editCron, setEditCron] = useState("");
  const [editTimezone, setEditTimezone] = useState("UTC");
  const [editMisfire, setEditMisfire] = useState("SKIP");
  const [editPriority, setEditPriority] = useState(0);

  const load = useCallback(async () => {
    try {
      const [schedRes, execRes] = await Promise.all([
        api.schedule(id),
        api.scheduleExecutions(id, 1, 10),
      ]);
      const s = schedRes.schedule;
      setSchedule(s);
      setExecutions(execRes.executions || []);
      setEditName(s.name || "");
      setEditCron(s.cronExpression || "");
      setEditTimezone(s.timezone || "UTC");
      setEditMisfire(s.misfirePolicy || "SKIP");
      setEditPriority(s.priority ?? 0);
    } catch (e) {
      setError(errorText(e));
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const { socket } = useSocket();

  useEffect(() => {
    if (!socket) return;
    const onUpdate = (payload) => {
      if (!payload?.scheduleId || payload.scheduleId === id) {
        load();
      }
    };
    socket.on("schedule:updated", onUpdate);
    socket.on("job:updated", onUpdate);
    return () => {
      socket.off("schedule:updated", onUpdate);
      socket.off("job:updated", onUpdate);
    };
  }, [socket, id, load]);

  const executeAction = async (actionFn, msg, closeAfter = false) => {
    setBusy(true);
    try {
      await actionFn(id);
      notify(msg);
      onChanged?.();
      if (closeAfter) {
        onClose();
      } else {
        await load();
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
      setConfirmState(null);
    }
  };

  const handleAction = async (actionFn, msg, closeAfter = false) => {
    if ([api.cancelSchedule, api.deleteSchedule].includes(actionFn)) {
      const isDelete = actionFn === api.deleteSchedule;
      const targetName = schedule?.name || shortId(id);
      setConfirmState({
        title: isDelete ? "Delete schedule?" : "Cancel schedule?",
        description: isDelete
          ? `This will permanently delete "${targetName}" and remove it from your workspace.`
          : `This will cancel "${targetName}" so no future jobs are triggered.`,
        confirmLabel: isDelete ? "Delete schedule" : "Cancel schedule",
        actionFn,
        msg,
        closeAfter,
      });
      return;
    }
    await executeAction(actionFn, msg, closeAfter);
  };

  const saveEdit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setEditError("");
    try {
      const updates = {
        name: editName,
        misfirePolicy: editMisfire,
        priority: Number(editPriority),
        ...(schedule.scheduleType === "RECURRING"
          ? { cronExpression: editCron, timezone: editTimezone }
          : {}),
      };
      await api.updateSchedule(id, updates);
      notify("Schedule updated.");
      setEditing(false);
      onChanged?.();
      await load();
    } catch (err) {
      setEditError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const copyToClipboard = async (text, key) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? "" : prev)), 2000);
    } catch {
      notify("Could not copy to clipboard.", "error");
    }
  };

  const formattedPayload = JSON.stringify(schedule?.payload || {}, null, 2);

  return (
    <div
      className="overlay modal-center"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="detail-drawer detail-popup modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sched-detail-title"
        onTouchStart={(event) => {
          const touch = event.touches[0];
          touchStartRef.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
        }}
        onTouchEnd={(event) => {
          const start = touchStartRef.current;
          const touch = event.changedTouches[0];
          const body = event.currentTarget.querySelector(".drawer-body");
          if (
            start && touch && window.matchMedia?.("(max-width: 767px)").matches &&
            touch.clientY - start.y > 100 && Math.abs(touch.clientX - start.x) < 70 &&
            (!body || body.scrollTop <= 0)
          ) onClose();
          touchStartRef.current = null;
        }}
      >
        <div className="drawer-header">
          <div className="drawer-title-group">
            <div className="drawer-eyebrow-row">
              <div className="eyebrow">
                <span className="terminal-dot" /> SCHEDULE DETAILS
              </div>
              {schedule && (
                <span className={`status status-${scheduleStatusKind(schedule.status)}`}>
                  <i />
                  {schedule.status}
                </span>
              )}
            </div>
            <div className="drawer-id-row">
              <h2 id="sched-detail-title">{schedule?.name || shortId(id)}</h2>
              <button
                type="button"
                className="drawer-copy-pill mono"
                title="Copy full schedule ID"
                onClick={() => copyToClipboard(schedule?.scheduleId || id, "id")}
              >
                {copiedKey === "id" ? <Check size={12} /> : <Copy size={12} />}
                <span>{copiedKey === "id" ? "Copied ID" : shortId(schedule?.scheduleId || id)}</span>
              </button>
              {schedule && ["ACTIVE", "PAUSED"].includes(schedule.status) && (
                <button
                  type="button"
                  className="drawer-copy-pill"
                  title={editing ? "Cancel edit" : "Edit schedule"}
                  onClick={() => {
                    setEditError("");
                    setEditing((v) => !v);
                  }}
                >
                  <Pencil size={12} />
                  <span>{editing ? "Cancel" : "Edit"}</span>
                </button>
              )}
            </div>
          </div>
          <div className="drawer-header-actions">
            <kbd className="shortcut-badge">ESC</kbd>
            <button
              type="button"
              className="icon-button bordered"
              onClick={onClose}
              aria-label="Close schedule details"
              title="Close drawer (Esc)"
            >
              <X size={17} />
            </button>
          </div>
        </div>

        <div className="drawer-body">
          {error ? (
            <ErrorPanel message={error} />
          ) : !schedule ? (
            <LoadingRows />
          ) : (
            <>
              {editing ? (
                <section className="drawer-section drawer-edit-card">
                  <div className="drawer-section-label mono">EDIT SCHEDULE</div>
                  <form onSubmit={saveEdit} className="form-stack">
                    <Field label="Schedule name">
                      <input
                        required
                        disabled={busy}
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                      />
                    </Field>
                    {schedule.scheduleType === "RECURRING" && (
                      <div className="form-row-2">
                        <Field label="Cron expression">
                          <input
                            required
                            disabled={busy}
                            className="mono"
                            value={editCron}
                            onChange={(e) => setEditCron(e.target.value)}
                          />
                        </Field>
                        <Field label="Timezone">
                          <FormSelect
                            value={editTimezone}
                            onChange={setEditTimezone}
                            options={TIMEZONE_OPTIONS}
                            ariaLabel="Timezone"
                          />
                        </Field>
                      </div>
                    )}
                    <div className="form-row-2">
                      <Field label="Misfire policy">
                        <FormSelect
                          value={editMisfire}
                          onChange={setEditMisfire}
                          options={MISFIRE_OPTIONS}
                          ariaLabel="Misfire policy"
                        />
                      </Field>
                      <Field label="Priority (higher = sooner)">
                        <input
                          type="number"
                          min="0"
                          disabled={busy}
                          value={editPriority}
                          onChange={(e) => setEditPriority(e.target.value)}
                        />
                      </Field>
                    </div>
                    {editError && <InlineError>{editError}</InlineError>}
                    <div className="drawer-edit-actions">
                      <button
                        type="button"
                        className="button secondary small"
                        disabled={busy}
                        onClick={() => setEditing(false)}
                      >
                        Cancel
                      </button>
                      <button type="submit" className="button primary small" disabled={busy}>
                        {busy ? "Saving..." : "Save changes"}
                      </button>
                    </div>
                  </form>
                </section>
              ) : (
                <>
                  <section className="drawer-section">
                    <div className="drawer-section-label mono">SCHEDULE CONFIGURATION</div>
                    <div className="detail-grid">
                      <DetailField label="Type" value={schedule.scheduleType} mono />
                      <DetailField
                        label="Cron / Run At"
                        value={
                          schedule.scheduleType === "RECURRING"
                            ? schedule.cronExpression
                            : fmtDate(schedule.runAt)
                        }
                        mono
                      />
                      <DetailField label="Timezone" value={schedule.timezone || "UTC"} mono />
                      <DetailField label="Misfire Policy" value={schedule.misfirePolicy} mono />
                    </div>
                  </section>

                  <section className="drawer-section">
                    <div className="drawer-section-label mono">EXECUTION SUMMARY</div>
                    <div className="detail-grid">
                      <DetailField label="Next Run" value={fmtDate(schedule.nextRunAt)} />
                      <DetailField label="Last Run" value={fmtDate(schedule.lastRunAt)} />
                      <DetailField label="Run Count" value={schedule.runCount ?? 0} mono />
                      <DetailField label="Failures" value={schedule.failureCount ?? 0} mono />
                      {schedule.lastJobId && (
                        <DetailField
                          label="Last Job ID"
                          value={shortId(schedule.lastJobId)}
                          mono
                        />
                      )}
                    </div>
                  </section>
                </>
              )}

              <section className="payload-block">
                <div className="payload-block-head">
                  <span>PAYLOAD (JSON)</span>
                  <button
                    type="button"
                    className="drawer-copy-pill mono"
                    title="Copy JSON payload"
                    onClick={() => copyToClipboard(formattedPayload, "payload")}
                  >
                    {copiedKey === "payload" ? <Check size={12} /> : <Copy size={12} />}
                    <span>{copiedKey === "payload" ? "Copied" : "Copy"}</span>
                  </button>
                </div>
                <pre>{formattedPayload}</pre>
              </section>

              <section className="drawer-section">
                <div className="payload-block-head">
                  <span>RECENT EXECUTIONS ({executions.length})</span>
                  <button
                    type="button"
                    className="drawer-copy-pill"
                    title="Refresh executions"
                    onClick={load}
                  >
                    <RefreshCw size={12} />
                    <span>Refresh</span>
                  </button>
                </div>
                {executions.length === 0 ? (
                  <p className="muted" style={{ margin: 0, fontSize: "13px" }}>
                    No executions recorded yet.
                  </p>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Triggered</th>
                          <th>Status</th>
                          <th>Job / Note</th>
                        </tr>
                      </thead>
                      <tbody>
                        {executions.map((ex) => (
                          <tr key={ex._id}>
                            <td style={{ fontSize: "12px" }}>{fmtDate(ex.triggeredAt)}</td>
                            <td>
                              <span className={`status status-${execStatusKind(ex.status)}`}>
                                <i />
                                {ex.status}
                              </span>
                            </td>
                            <td>
                              {ex.jobId ? (
                                <button
                                  type="button"
                                  className="text-button mono"
                                  style={{ fontSize: "12px" }}
                                  onClick={() => {
                                    onClose();
                                    onSelectJob?.(ex.jobId);
                                  }}
                                >
                                  {shortId(ex.jobId)}
                                </button>
                              ) : (
                                <span className="muted" style={{ fontSize: "12px" }}>
                                  {ex.error || "—"}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
        </div>

        {schedule && !error && (
          <div className="drawer-footer" style={{ display: "flex", gap: 8 }}>
            {schedule.status === "ACTIVE" && (
              <>
                <button
                  type="button"
                  className="button secondary full"
                  disabled={busy}
                  onClick={() => handleAction(api.pauseSchedule, "Schedule paused.")}
                >
                  {busy ? <LoaderCircle size={14} className="spin" /> : <Pause size={14} />} Pause
                </button>
                <button
                  type="button"
                  className="button danger full"
                  disabled={busy}
                  onClick={() => handleAction(api.cancelSchedule, "Schedule cancelled.")}
                >
                  <X size={14} /> Cancel
                </button>
              </>
            )}
            {schedule.status === "PAUSED" && (
              <>
                <button
                  type="button"
                  className="button primary full"
                  disabled={busy}
                  onClick={() => handleAction(api.resumeSchedule, "Schedule resumed.")}
                >
                  {busy ? <LoaderCircle size={14} className="spin" /> : <Play size={14} />} Resume
                </button>
                <button
                  type="button"
                  className="button danger full"
                  disabled={busy}
                  onClick={() => handleAction(api.cancelSchedule, "Schedule cancelled.")}
                >
                  <X size={14} /> Cancel
                </button>
              </>
            )}
            {["COMPLETED", "CANCELLED"].includes(schedule.status) && (
              <button
                type="button"
                className="button danger full"
                disabled={busy}
                onClick={() => handleAction(api.deleteSchedule, "Schedule deleted.", true)}
              >
                <Trash2 size={14} /> Delete schedule
              </button>
            )}
            {!["ACTIVE", "PAUSED", "COMPLETED", "CANCELLED"].includes(schedule.status) && (
              <span className="footnote">
                <Shield size={13} /> No actions available.
              </span>
            )}
          </div>
        )}
      </div>

      {confirmState && (
        <ConfirmModal
          title={confirmState.title}
          description={confirmState.description}
          confirmLabel={confirmState.confirmLabel}
          busy={busy}
          onConfirm={() =>
            executeAction(confirmState.actionFn, confirmState.msg, confirmState.closeAfter)
          }
          onCancel={() => setConfirmState(null)}
        />
      )}
    </div>
  );
}

export default ScheduleDetailModal;
