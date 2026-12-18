import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Check,
  Copy,
  Cpu,
  RefreshCw,
} from "lucide-react";
import { api } from "../api";
import { errorText } from "../utils";
import { ErrorPanel, PageHeading } from "./Common";
import { EmptyState, LoadingRows, Status } from "./JobsTable";

const formatUptime = (seconds = 0) => {
  const s = Math.floor(seconds);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
};

export function WorkerTelemetry() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [copiedId, setCopiedId] = useState("");

  const copyWorkerId = async (workerId) => {
    try {
      await navigator.clipboard?.writeText(workerId);
      setCopiedId(workerId);
      setTimeout(() => setCopiedId((prev) => (prev === workerId ? "" : prev)), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const load = useCallback(
    () =>
      api
        .workers()
        .then((result) => {
          setData(result);
          setError("");
        })
        .catch((e) => setError(errorText(e))),
    []
  );

  useEffect(() => {
    load();
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, [load]);

  return (
    <>
      <PageHeading
        eyebrow="INFRASTRUCTURE"
        title="Workers"
        description="Live heartbeat telemetry reported by worker instances."
        action={
          <button className="button secondary" onClick={load}>
            <RefreshCw size={14} /> Refresh
          </button>
        }
      />
      {error ? (
        <ErrorPanel message={error} onRetry={load} />
      ) : (
        <section className="panel list-panel">
          <div className="workers-heading">
            <div>
              <span className="metric-value">
                {data?.activeWorkerCount ?? "—"}
              </span>
              <span className="workers-caption">active workers</span>
            </div>
            <span className="live-label">
              <span className="live-dot" /> Auto-sync · 15s
            </span>
          </div>
          <div className="table-wrap desktop-table-view">
            <table>
              <thead>
                <tr>
                  <th>WORKER</th>
                  <th>STATUS</th>
                  <th>HEALTH</th>
                  <th>UPTIME</th>
                  <th>MEMORY</th>
                  <th>LAST SEEN</th>
                </tr>
              </thead>
              <tbody>
                {!data ? (
                  <tr>
                    <td colSpan="6">
                      <LoadingRows />
                    </td>
                  </tr>
                ) : !data.workers?.length ? (
                  <tr>
                    <td colSpan="6">
                      <EmptyState
                        title="No active workers"
                        description="Workers appear here when their Redis heartbeat ping is active."
                        icon={Cpu}
                      />
                    </td>
                  </tr>
                ) : (
                  data.workers.map((worker) => (
                    <tr key={worker.workerId}>
                      <td>
                        <div className="worker-name">
                          <span className="worker-icon">
                            <Cpu size={15} />
                          </span>
                          <div>
                            <strong>{worker.workerId}</strong>
                            <small>PID {worker.pid}</small>
                          </div>
                        </div>
                      </td>
                      <td>{worker.status}</td>
                      <td>
                        <Status value={worker.health} />
                      </td>
                      <td>{formatUptime(worker.uptime)}</td>
                      <td>
                        {Math.round(
                          (worker.memoryUsage?.rss || 0) / 1024 / 1024
                        )}{" "}
                        MB
                      </td>
                      <td>{worker.secondsSinceLastSeen}s ago</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="mobile-card-list">
            {!data ? (
              <LoadingRows />
            ) : !data.workers?.length ? (
              <EmptyState
                title="No active workers"
                description="Workers appear here when their Redis heartbeat ping is active."
                icon={Cpu}
              />
            ) : (
              data.workers.map((worker) => (
                <div key={worker.workerId} className="mobile-data-card mobile-worker-card">
                  <div className="mobile-card-top">
                    <div className="mobile-card-id mobile-worker-id-wrap">
                      <strong className="mono mobile-worker-id" title={worker.workerId}>
                        {worker.workerId}
                      </strong>
                      <button
                        type="button"
                        className="drawer-copy-pill mono"
                        aria-label={`Copy worker ID ${worker.workerId}`}
                        onClick={() => copyWorkerId(worker.workerId)}
                      >
                        {copiedId === worker.workerId ? <Check size={11} /> : <Copy size={11} />}
                      </button>
                    </div>
                    <Status value={worker.health} />
                  </div>
                  <div className="mobile-card-kv">
                    <div className="mobile-kv-item">
                      <span>STATUS</span>
                      <strong>{worker.status}</strong>
                    </div>
                    <div className="mobile-kv-item">
                      <span>UPTIME</span>
                      <strong className="mono">{formatUptime(worker.uptime)}</strong>
                    </div>
                    <div className="mobile-kv-item">
                      <span>MEMORY</span>
                      <strong className="mono">
                        {Math.round((worker.memoryUsage?.rss || 0) / 1024 / 1024)} MB
                      </strong>
                    </div>
                    <div className="mobile-kv-item">
                      <span>LAST SEEN</span>
                      <strong className="mono">{worker.secondsSinceLastSeen}s ago</strong>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}
      <p className="footnote">
        <Activity size={13} /> Heartbeats automatically expire after 30 seconds.
        Memory indicates resident set size (RSS).
      </p>
    </>
  );
}

export default WorkerTelemetry;
