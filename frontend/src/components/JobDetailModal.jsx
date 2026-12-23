import { useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  LoaderCircle,
  RefreshCw,
  Shield,
  X,
} from "lucide-react";
import { api } from "../api";
import { errorText, fmtDate, shortId } from "../utils";
import { ErrorPanel } from "./Common";
import { LoadingRows, Status } from "./JobsTable";
import { useSocket } from "../context/SocketContext";

export function DetailField({ label, value, mono }) {
  return (
    <div className="detail-field">
      <span>{label}</span>
      <strong className={mono ? "mono" : ""}>{value ?? "—"}</strong>
    </div>
  );
}

export function JobDetailModal({ id, onClose, onChanged, notify }) {
  const [job, setJob] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState("");
  const [liveProgress, setLiveProgress] = useState(null);
  const touchStartRef = useRef(null);

  const { socket, subscribeToJob, unsubscribeFromJob } = useSocket();

  const loadJob = () => {
    setJob(null);
    setError("");
    setLiveProgress(null);
    api.job(id).then(setJob).catch((e) => setError(errorText(e)));
  };

  useEffect(() => {
    loadJob();
  }, [id]);

  useEffect(() => {
    if (!socket || !id) return;

    const onProgress = (data) => {
      if (data.jobId === id) {
        const val =
          typeof data.progress === "number"
            ? data.progress
            : data.progress?.percent ?? 50;
        setLiveProgress(val);
      }
    };

    const onState = async (data) => {
      if (data.jobId === id) {
        if (["COMPLETED", "FAILED", "DEAD", "CANCELLED"].includes(data.status)) {
          try {
            const updated = await api.job(id);
            setJob(updated);
          } catch {
            setJob((prev) => (prev ? { ...prev, status: data.status } : prev));
          }
        } else {
          setJob((prev) => (prev ? { ...prev, status: data.status } : prev));
        }
        onChanged?.();
      }
    };

    const onUpdated = async (data) => {
      if (data.jobId === id) {
        try {
          const updated = await api.job(id);
          setJob(updated);
        } catch {
          setJob((prev) =>
            prev
              ? {
                  ...prev,
                  status: data.status || prev.status,
                  completedAt: data.completedAt || prev.completedAt,
                }
              : prev
          );
        }
        if (data.status === "COMPLETED") setLiveProgress(100);
        onChanged?.();
      }
    };

    const onReconnect = () => {
      api.job(id).then(setJob).catch(() => {});
    };

    const onCompleted = async (data) => {
      if (data.jobId === id) {
        try {
          const updated = await api.job(id);
          setJob(updated);
        } catch {
          setJob((prev) =>
            prev ? { ...prev, status: "COMPLETED", result: data.result } : prev
          );
        }
        setLiveProgress(100);
        onChanged?.();
      }
    };

    const onFailed = async (data) => {
      if (data.jobId === id) {
        try {
          const updated = await api.job(id);
          setJob(updated);
        } catch {
          setJob((prev) =>
            prev
              ? {
                  ...prev,
                  status: data.status || "FAILED",
                  error: { message: data.reason || "Job failed" },
                }
              : prev
          );
        }
        onChanged?.();
      }
    };

    socket.on("job:progress", onProgress);
    socket.on("job:state", onState);
    socket.on("job:updated", onUpdated);
    socket.on("job:completed", onCompleted);
    socket.on("job:failed", onFailed);
    socket.on("connect", onReconnect);

    subscribeToJob(id);

    return () => {
      socket.off("job:progress", onProgress);
      socket.off("job:state", onState);
      socket.off("job:updated", onUpdated);
      socket.off("job:completed", onCompleted);
      socket.off("job:failed", onFailed);
      socket.off("connect", onReconnect);
      unsubscribeFromJob(id);
    };
  }, [socket, id, onChanged, subscribeToJob, unsubscribeFromJob]);

  const copyToClipboard = async (text, key) => {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard access is unavailable.");
      }
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? "" : prev)), 2000);
    } catch {
      notify("Could not copy to clipboard. Check browser permissions.", "error");
    }
  };

  async function cancel() {
    setBusy(true);
    try {
      await api.cancelJob(id);
      notify("Job cancelled.");
      api.job(id).then(setJob).catch(() => {});
      onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function retry() {
    setBusy(true);
    try {
      await api.retryJob(id);
      notify("Job re-queued for processing.");
      api.job(id).then(setJob).catch(() => {});
      onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const formattedPayload = JSON.stringify(job?.payload || {}, null, 2);
  const formattedResult =
    job?.result == null
      ? ""
      : typeof job.result === "string"
        ? job.result
        : JSON.stringify(job.result, null, 2);

  return (
    <div
      className="overlay modal-center"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="detail-drawer detail-popup modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="detail-title"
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
                <span className="terminal-dot" /> JOB DETAILS
              </div>
              {job && <Status value={job.status} />}
            </div>
            <div className="drawer-id-row">
              <h2 id="detail-title" className="mono" title={job?.jobId || id}>
                {shortId(job?.jobId || id)}
              </h2>
              <button
                type="button"
                className="drawer-copy-pill mono"
                title="Copy full job ID"
                onClick={() => copyToClipboard(job?.jobId || id, "id")}
              >
                {copiedKey === "id" ? <Check size={12} /> : <Copy size={12} />}
                <span>{copiedKey === "id" ? "Copied ID" : "Copy ID"}</span>
              </button>
            </div>
          </div>

          <div className="drawer-header-actions">
            <kbd className="shortcut-badge">ESC</kbd>
            <button
              type="button"
              className="icon-button bordered"
              onClick={onClose}
              aria-label="Close job details"
              title="Close drawer (Esc)"
            >
              <X size={17} />
            </button>
          </div>
        </div>

        <div className="drawer-body">
          {error ? (
            <ErrorPanel message={error} onRetry={loadJob} />
          ) : !job ? (
            <LoadingRows />
          ) : (
            <>
              {(job.status === "PROCESSING" || liveProgress !== null) && (
                <div className="live-progress-container">
                  <div className="live-progress-header">
                    <span>LIVE EXECUTION PROGRESS</span>
                    <strong>
                      {liveProgress !== null ? `${liveProgress}%` : "In progress..."}
                    </strong>
                  </div>
                  <div className="live-progress-track">
                    <div
                      className="live-progress-fill"
                      style={{
                        width: `${
                          liveProgress !== null
                            ? Math.min(100, Math.max(5, liveProgress))
                            : 50
                        }%`,
                      }}
                    />
                  </div>
                </div>
              )}

              <section className="drawer-section">
                <div className="drawer-section-label mono">EXECUTION</div>
                <div className="detail-grid">
                  <DetailField label="Type" value={job.type} mono />
                  <DetailField
                    label="Attempts"
                    value={`${job.attempts ?? 0} / ${job.maxAttempts ?? 3}`}
                    mono
                  />
                  <DetailField label="Priority" value={job.priority ?? 0} mono />
                  {job.scheduleId && (
                    <DetailField
                      label="Schedule ID"
                      value={shortId(job.scheduleId)}
                      mono
                    />
                  )}
                </div>
              </section>

              <section className="drawer-section">
                <div className="drawer-section-label mono">TIMESTAMPS</div>
                <div className="detail-grid">
                  <DetailField label="Created" value={fmtDate(job.createdAt)} />
                  <DetailField label="Started" value={fmtDate(job.startedAt)} />
                  <DetailField label="Completed" value={fmtDate(job.completedAt)} />
                  <DetailField label="Updated" value={fmtDate(job.updatedAt)} />
                </div>
              </section>

              {job.error?.message && (
                <section className="error-block" role="alert">
                  <div className="error-block-head">
                    <span>LAST ERROR</span>
                    {job.failedAt && <small>{fmtDate(job.failedAt)}</small>}
                  </div>
                  <p>{job.error.message}</p>
                </section>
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
                    {copiedKey === "payload" ? (
                      <Check size={12} />
                    ) : (
                      <Copy size={12} />
                    )}
                    <span>{copiedKey === "payload" ? "Copied" : "Copy"}</span>
                  </button>
                </div>
                <pre>{formattedPayload}</pre>
              </section>

              {job.result != null && (
                <section className="payload-block">
                  <div className="payload-block-head">
                    <span className="result-label">EXECUTION RESULT</span>
                    <button
                      type="button"
                      className="drawer-copy-pill mono"
                      title="Copy execution result"
                      onClick={() => copyToClipboard(formattedResult, "result")}
                    >
                      {copiedKey === "result" ? (
                        <Check size={12} />
                      ) : (
                        <Copy size={12} />
                      )}
                      <span>{copiedKey === "result" ? "Copied" : "Copy"}</span>
                    </button>
                  </div>
                  <pre>{formattedResult}</pre>
                </section>
              )}
            </>
          )}
        </div>

        {job && !error && (
          <div className="drawer-footer">
            {job.status === "PENDING" ? (
              <button
                type="button"
                className="button danger full"
                disabled={busy}
                onClick={cancel}
              >
                {busy ? (
                  <LoaderCircle size={14} className="spin" />
                ) : (
                  <X size={14} />
                )}{" "}
                {busy ? "Cancelling..." : "Cancel job"}
              </button>
            ) : ["FAILED", "DEAD"].includes(job.status) ? (
              <button
                type="button"
                className="button primary full"
                disabled={busy}
                onClick={retry}
              >
                {busy ? (
                  <LoaderCircle size={14} className="spin" />
                ) : (
                  <RefreshCw size={14} />
                )}{" "}
                {busy ? "Re-queueing..." : "Retry job"}
              </button>
            ) : (
              <span className="footnote">
                <Shield size={13} /> This job has no available state actions.
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default JobDetailModal;
