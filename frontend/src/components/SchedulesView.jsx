import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  CalendarClock,
  CheckCircle2,
  Clock3,
  LoaderCircle,
  Pause,
  PauseCircle,
  Play,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../api";
import { useSocket } from "../context/SocketContext";
import { errorText, fmtDate, shortId } from "../utils";
import { ConfirmModal, ErrorPanel, PageHeading, StatusDropdown } from "./Common";
import { EmptyState, LoadingRows, Pagination } from "./JobsTable";
import { Metric } from "./MetricsCards";

const SCHEDULE_STATUS_OPTIONS = [
  { value: "", label: "All statuses", desc: "Show all one-time & recurring schedules", dot: "all" },
  { value: "ACTIVE", label: "ACTIVE", desc: "Waiting for nextRunAt to become due", dot: "completed" },
  { value: "PAUSED", label: "PAUSED", desc: "Temporarily suspended by user", dot: "retrying" },
  { value: "COMPLETED", label: "COMPLETED", desc: "One-time schedule finished triggering", dot: "completed" },
  { value: "CANCELLED", label: "CANCELLED", desc: "Permanently cancelled schedule", dot: "cancelled" },
];

const statusKind = (status) => {
  if (status === "ACTIVE" || status === "COMPLETED") return "completed";
  if (status === "PAUSED") return "retrying";
  if (status === "CANCELLED") return "cancelled";
  return "pending";
};

const cronHint = (expression) => ({
  "* * * * *": "Every minute",
  "*/5 * * * *": "Every 5 minutes",
  "0 * * * *": "Every hour",
  "0 9 * * *": "Daily at 9:00",
  "0 9 * * 1": "Every Monday at 9:00",
}[expression] || "Custom recurring schedule");

const formatRelative = (dateValue, now = Date.now()) => {
  if (!dateValue) return "";
  const diffMs = new Date(dateValue).getTime() - now;
  if (Number.isNaN(diffMs)) return "";
  if (diffMs <= 0) return "due now";
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return `in ${Math.ceil(diffMs / 1000)}s`;
  if (mins < 60) return `in ${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `in ${hrs}h ${mins % 60}m`;
  const days = Math.floor(hrs / 24);
  return `in ${days}d ${hrs % 24}h`;
};

export function SchedulesView({ onSelectSchedule, onCreate, notify }) {
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [confirmState, setConfirmState] = useState(null);
  const [now, setNow] = useState(() => Date.now());

  const { socket } = useSocket();

  const load = useCallback(
    (silent = false) => {
      const isSilent = silent === true;
      if (!isSilent) setLoading(true);
      setError("");
      api
        .schedules(page, 10, status)
        .then(setData)
        .catch((e) => {
          if (!isSilent) setError(errorText(e));
        })
        .finally(() => {
          if (!isSilent) setLoading(false);
        });
    },
    [page, status]
  );

  useEffect(() => {
    load();
  }, [load]);

  // 1s live countdown ticker for relative Next Run labels
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Real-time WebSocket update when scheduler triggers, skips, or fails a schedule
  useEffect(() => {
    if (!socket) return;
    const onScheduleUpdated = () => load(true);
    socket.on("schedule:updated", onScheduleUpdated);
    return () => socket.off("schedule:updated", onScheduleUpdated);
  }, [socket, load]);

  // Silent fallback sync every 10s
  useEffect(() => {
    const interval = setInterval(() => load(true), 10000);
    return () => clearInterval(interval);
  }, [load]);

  const executeAction = async (scheduleId, actionFn, successMsg) => {
    setBusyId(scheduleId);
    try {
      await actionFn(scheduleId);
      notify(successMsg);
      load(true);
    } catch (e) {
      notify(errorText(e), "error");
    } finally {
      setBusyId("");
      setConfirmState(null);
    }
  };

  const runAction = async (event, scheduleId, actionFn, successMsg, scheduleName = "") => {
    event.stopPropagation();
    if ([api.cancelSchedule, api.deleteSchedule].includes(actionFn)) {
      const isDelete = actionFn === api.deleteSchedule;
      const targetName = scheduleName || shortId(scheduleId);
      setConfirmState({
        title: isDelete ? "Delete schedule?" : "Cancel schedule?",
        description: isDelete
          ? `This will permanently delete "${targetName}" and remove it from your workspace.`
          : `This will cancel "${targetName}" so no future jobs are triggered.`,
        confirmLabel: isDelete ? "Delete schedule" : "Cancel schedule",
        scheduleId,
        actionFn,
        successMsg,
      });
      return;
    }
    await executeAction(scheduleId, actionFn, successMsg);
  };

  const allSchedules = data?.schedules || [];
  const filtered = allSchedules.filter((s) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      s.name?.toLowerCase().includes(q) ||
      s.scheduleId?.toLowerCase().includes(q) ||
      s.cronExpression?.toLowerCase().includes(q) ||
      s.payload?.to?.toLowerCase().includes(q)
    );
  });

  const pagination = data?.pagination || {};
  const pages = Math.max(1, pagination.totalPages || 1);

  const activeCount = allSchedules.filter((s) => s.status === "ACTIVE").length;
  const pausedCount = allSchedules.filter((s) => s.status === "PAUSED").length;
  const totalRuns = allSchedules.reduce((acc, s) => acc + (s.runCount || 0), 0);

  return (
    <>
      <PageHeading
        eyebrow="SCHEDULER"
        title="Schedules"
        description="Orchestrate one-time and recurring cron jobs with timezone & misfire protection."
        action={
          <button className="button primary" onClick={onCreate}>
            <Plus size={16} /> Create schedule
          </button>
        }
      />

      <div className="metric-grid">
        <Metric
          label="Total schedules"
          value={data ? pagination.total ?? allSchedules.length : undefined}
          icon={CalendarClock}
          note="Across your workspace"
        />
        <Metric
          label="Active (page)"
          value={data ? activeCount : undefined}
          icon={CheckCircle2}
          note="Polling every 5s"
        />
        <Metric
          label="Paused (page)"
          value={data ? pausedCount : undefined}
          icon={PauseCircle}
          note="Temporarily suspended"
        />
        <Metric
          label="Executions (page)"
          value={data ? totalRuns : undefined}
          icon={Activity}
          note="Total triggered runs"
        />
      </div>

      <section className="panel list-panel">
        <div className="list-toolbar">
          <div className="search-input-wrap">
            <Search size={14} />
            <input
              type="text"
              aria-label="Search schedules"
              placeholder="Search schedules..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button
                type="button"
                className="icon-button"
                aria-label="Clear search"
                style={{ width: 20, height: 20 }}
                onClick={() => setSearch("")}
              >
                <X size={12} />
              </button>
            )}
          </div>

          <StatusDropdown
            value={status}
            options={SCHEDULE_STATUS_OPTIONS}
            entity="schedules"
            onChange={(value) => {
              setStatus(value);
              setPage(1);
            }}
          />

          <div className="toolbar-right">
            <span>
              {data
                ? search.trim()
                  ? `${filtered.length} shown · ${pagination.total ?? filtered.length} total`
                  : `${pagination.total ?? filtered.length} schedules`
                : "Loading schedules"}
            </span>
            {(search || status) && (
              <button
                type="button"
                className="text-button clear-filters"
                onClick={() => {
                  setSearch("");
                  setStatus("");
                  setPage(1);
                }}
              >
                Clear filters
              </button>
            )}
            <button
              type="button"
              className="icon-button bordered"
              onClick={() => load(false)}
              disabled={loading}
              title="Refresh"
              aria-label="Refresh schedules"
            >
              <RefreshCw size={14} className={loading ? "spin" : ""} />
            </button>
          </div>
        </div>

        {error ? (
          <ErrorPanel message={error} onRetry={() => load(false)} />
        ) : loading ? (
          <LoadingRows />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={CalendarClock}
            title="No schedules found"
            description={
              pagination.total
                ? "Try a different search or status, or clear the current filters."
                : "Create a one-time or recurring cron schedule to get started."
            }
          />
        ) : (
          <>
            <div className="table-wrap desktop-table-view">
              <table>
                <thead>
                  <tr>
                    <th>Schedule</th>
                    <th>Timing</th>
                    <th>Status</th>
                    <th>Next Run</th>
                    <th>Last Run</th>
                    <th>Runs</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((s) => {
                    const rel = s.status === "ACTIVE" ? formatRelative(s.nextRunAt, now) : "";
                    return (
                      <tr
                        key={s.scheduleId}
                        className="clickable-row"
                        tabIndex={0}
                        aria-label={`Open schedule ${s.name || s.scheduleId}`}
                        onClick={() => onSelectSchedule(s.scheduleId)}
                        onKeyDown={(event) => {
                          if (event.target !== event.currentTarget) return;
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            onSelectSchedule(s.scheduleId);
                          }
                        }}
                      >
                        <td>
                          <strong>{s.name}</strong>
                          <div className="muted mono" style={{ fontSize: "12px" }}>
                            {shortId(s.scheduleId)}
                            {s.payload?.to ? ` · ${s.payload.to}` : ""}
                          </div>
                        </td>
                        <td>
                          <div>
                            <span className="priority">{s.scheduleType}</span>{" "}
                            <span className="mono" style={{ fontSize: "12px" }}>
                              {s.scheduleType === "RECURRING"
                                ? s.cronExpression
                                : fmtDate(s.runAt)}
                            </span>
                          </div>
                          <div className="muted" style={{ fontSize: "12px" }}>
                            {s.timezone || "UTC"} · {s.misfirePolicy || "SKIP"}
                          </div>
                        </td>
                        <td>
                          <span className={`status status-${statusKind(s.status)}`}>
                            <i />
                            {s.status}
                          </span>
                        </td>
                        <td>
                          <div>{fmtDate(s.nextRunAt)}</div>
                          {rel && (
                            <div
                              className="muted"
                              style={{ fontSize: "11px", display: "flex", alignItems: "center", gap: 4 }}
                            >
                              <Clock3 size={10} /> {rel}
                            </div>
                          )}
                        </td>
                        <td>{fmtDate(s.lastRunAt)}</td>
                        <td>
                          <span>{s.runCount ?? 0}</span>
                          {s.failureCount > 0 && (
                            <span style={{ color: "var(--red-text)", marginLeft: 6, fontSize: "12px" }}>
                              ({s.failureCount} err)
                            </span>
                          )}
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: 6 }}>
                            {s.status === "ACTIVE" && (
                              <button
                                className="button small secondary"
                                disabled={busyId === s.scheduleId}
                                onClick={(e) =>
                                  runAction(e, s.scheduleId, api.pauseSchedule, "Schedule paused.")
                                }
                              >
                                {busyId === s.scheduleId ? (
                                  <LoaderCircle size={12} className="spin" />
                                ) : (
                                  <Pause size={12} />
                                )}{" "}
                                Pause
                              </button>
                            )}
                            {s.status === "PAUSED" && (
                              <button
                                className="button small primary"
                                disabled={busyId === s.scheduleId}
                                onClick={(e) =>
                                  runAction(e, s.scheduleId, api.resumeSchedule, "Schedule resumed.")
                                }
                              >
                                {busyId === s.scheduleId ? (
                                  <LoaderCircle size={12} className="spin" />
                                ) : (
                                  <Play size={12} />
                                )}{" "}
                                Resume
                              </button>
                            )}
                            {["ACTIVE", "PAUSED"].includes(s.status) && (
                              <button
                                className="button small danger"
                                disabled={busyId === s.scheduleId}
                                title="Cancel schedule"
                                aria-label="Cancel schedule"
                                onClick={(e) =>
                                  runAction(e, s.scheduleId, api.cancelSchedule, "Schedule cancelled.", s.name)
                                }
                              >
                                <X size={12} />
                              </button>
                            )}
                            {["COMPLETED", "CANCELLED"].includes(s.status) && (
                              <button
                                type="button"
                                className="button small danger"
                                disabled={busyId === s.scheduleId}
                                onClick={(e) =>
                                  runAction(e, s.scheduleId, api.deleteSchedule, "Schedule deleted.", s.name)
                                }
                              >
                                <Trash2 size={12} /> Delete
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mobile-card-list">
              {filtered.map((s) => {
                const rel = s.status === "ACTIVE" ? formatRelative(s.nextRunAt, now) : "";
                return (
                  <article
                    key={s.scheduleId}
                    className="mobile-data-card mobile-schedule-card"
                  >
                    <div className="mobile-card-top">
                      <div className="mobile-card-id">
                        <button
                          type="button"
                          className="mobile-card-open-btn"
                          title={s.name}
                          aria-label={`Open schedule ${s.name || s.scheduleId}`}
                          onClick={() => onSelectSchedule(s.scheduleId)}
                        >
                          {s.name}
                        </button>
                        <span className="priority">{s.scheduleType}</span>
                      </div>
                      <span className={`status status-${statusKind(s.status)}`}>
                        <i />
                        {s.status}
                      </span>
                    </div>
                    <div className="mobile-card-meta">
                      <span className="mono mobile-schedule-id" title={s.scheduleId}>
                        ID {shortId(s.scheduleId)}
                      </span>
                      <span className="mono">
                        {s.scheduleType === "RECURRING" ? s.cronExpression : fmtDate(s.runAt)}
                      </span>
                      {s.scheduleType === "RECURRING" && (
                        <span className="mobile-cron-hint">{cronHint(s.cronExpression)}</span>
                      )}
                      <span>{s.timezone || "UTC"}</span>
                      <span>Next: {fmtDate(s.nextRunAt)}{rel ? ` (${rel})` : ""}</span>
                      <span>Runs: <b className="mono">{s.runCount ?? 0}</b></span>
                    </div>
                    <div className="mobile-card-actions">
                      {s.status === "ACTIVE" && (
                        <button
                          type="button"
                          className="button small secondary"
                          disabled={busyId === s.scheduleId}
                          onClick={(e) =>
                            runAction(e, s.scheduleId, api.pauseSchedule, "Schedule paused.", s.name)
                          }
                        >
                          <Pause size={12} /> Pause
                        </button>
                      )}
                      {s.status === "PAUSED" && (
                        <button
                          type="button"
                          className="button small primary"
                          disabled={busyId === s.scheduleId}
                          onClick={(e) =>
                            runAction(e, s.scheduleId, api.resumeSchedule, "Schedule resumed.", s.name)
                          }
                        >
                          <Play size={12} /> Resume
                        </button>
                      )}
                      {["ACTIVE", "PAUSED"].includes(s.status) && (
                        <button
                          type="button"
                          className="button small danger"
                          disabled={busyId === s.scheduleId}
                          onClick={(e) =>
                            runAction(e, s.scheduleId, api.cancelSchedule, "Schedule cancelled.", s.name)
                          }
                        >
                          <X size={12} /> Cancel
                        </button>
                      )}
                      {["COMPLETED", "CANCELLED"].includes(s.status) && (
                        <button
                          type="button"
                          className="button small danger"
                          disabled={busyId === s.scheduleId}
                          onClick={(e) =>
                            runAction(e, s.scheduleId, api.deleteSchedule, "Schedule deleted.", s.name)
                          }
                        >
                          <Trash2 size={12} /> Delete
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}

        <Pagination
          page={page}
          pages={pages}
          total={pagination.total || 0}
          limit={pagination.limit || 10}
          onChange={setPage}
        />
      </section>

      <p className="footnote">
        <Shield size={13} /> Protected by Redis distributed locks, MongoDB atomic claims, and deterministic idempotency keys.
      </p>

      {confirmState && (
        <ConfirmModal
          title={confirmState.title}
          description={confirmState.description}
          confirmLabel={confirmState.confirmLabel}
          busy={busyId === confirmState.scheduleId}
          onConfirm={() =>
            executeAction(
              confirmState.scheduleId,
              confirmState.actionFn,
              confirmState.successMsg,
            )
          }
          onCancel={() => setConfirmState(null)}
        />
      )}
    </>
  );
}

export default SchedulesView;
