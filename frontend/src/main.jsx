import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  AlertCircle,
  BookOpen,
  Check,
  ChevronDown,
  CircleHelp,
  EyeOff,
  LoaderCircle,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  X,
} from "lucide-react";
import { api } from "./api";
import { nav, shortId } from "./utils";
import { HomePage } from "./components/HomePage";
import { AuthScreen } from "./components/AuthScreen";
import { HelpSupportPage } from "./components/HelpSupportPage";
import { OverviewView } from "./components/OverviewView";
import { JobsView } from "./components/JobsView";
import { DeadJobsView } from "./components/DeadJobsView";
import { WorkerTelemetry } from "./components/WorkerTelemetry";
import { JobSubmitModal } from "./components/JobSubmitModal";
import { JobDetailModal } from "./components/JobDetailModal";
import { SchedulesView } from "./components/SchedulesView";
import { ScheduleCreateModal } from "./components/ScheduleCreateModal";
import { ScheduleDetailModal } from "./components/ScheduleDetailModal";
import { SocketProvider, useSocket } from "./context/SocketContext";
import "./styles.css";

const SIDEBAR_STORAGE_KEY = "queue:sidebar-state";

function readInitialSidebarState() {
  try {
    const saved = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (saved === "expanded" || saved === "collapsed" || saved === "hidden") {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return "expanded";
}

function DashboardShell({ user, onSignOut }) {
  const [page, setPage] = useState("overview");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarState, setSidebarState] = useState(readInitialSidebarState);
  const [profileOpen, setProfileOpen] = useState(false);
  const [notice, setNotice] = useState(null);
  const [detail, setDetail] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [scheduleDetail, setScheduleDetail] = useState(null);
  const [createScheduleOpen, setCreateScheduleOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const { socket, isConnected, connectionError } = useSocket();

  const updateSidebarState = useCallback((nextState) => {
    setSidebarState(nextState);
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, nextState);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const toggleCollapseSidebar = () => {
    updateSidebarState(sidebarState === "collapsed" ? "expanded" : "collapsed");
  };

  const notify = useCallback((message, kind = "success") => {
    setNotice({ message, kind });
    window.setTimeout(() => setNotice(null), 4500);
  }, []);

  // Lock body scroll when mobile drawer or modal is open
  useEffect(() => {
    const hasOpenLayer = mobileOpen || createOpen || createScheduleOpen || Boolean(detail) || Boolean(scheduleDetail);
    if (!hasOpenLayer) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mobileOpen, createOpen, createScheduleOpen, detail, scheduleDetail]);

  // Global ESC key listener to close mobile drawer, profile menu, and modal drawers
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        if (profileOpen) setProfileOpen(false);
        else if (mobileOpen) setMobileOpen(false);
        else if (createOpen) setCreateOpen(false);
        else if (createScheduleOpen) setCreateScheduleOpen(false);
        else if (detail) setDetail(null);
        else if (scheduleDetail) setScheduleDetail(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [profileOpen, mobileOpen, createOpen, createScheduleOpen, detail, scheduleDetail]);

  // Close profile menu when clicking outside
  useEffect(() => {
    if (!profileOpen) return undefined;
    const handleClickOutside = (e) => {
      if (!e.target.closest(".user-menu-wrap")) {
        setProfileOpen(false);
      }
    };
    window.addEventListener("mousedown", handleClickOutside);
    return () => window.removeEventListener("mousedown", handleClickOutside);
  }, [profileOpen]);

  // Global background notifications for terminal job events.
  // Fix #6: skip the toast if the detail modal is already open for that job —
  // the user can see the status change in real time inside the drawer, so a
  // redundant toast would be noise.
  useEffect(() => {
    if (!socket) return;

    const handleGlobalJobUpdate = (payload) => {
      if (detail === payload.jobId) return;

      if (payload.status === "COMPLETED") {
        notify(`Job ${shortId(payload.jobId)} completed successfully`, "success");
      } else if (payload.status === "FAILED" || payload.status === "DEAD") {
        notify(`Job ${shortId(payload.jobId)} failed: ${payload.error || "Execution error"}`, "error");
      }
    };

    socket.on("job:updated", handleGlobalJobUpdate);
    return () => {
      socket.off("job:updated", handleGlobalJobUpdate);
    };
  }, [socket, notify, detail]);

  const current = nav.find((item) => item.id === page);
  const pageTitle = page === "docs" ? "Help & support" : current?.label;
  const isCollapsed = sidebarState === "collapsed";
  const isHidden = sidebarState === "hidden";

  return (
    <div className={`app-shell sidebar-${sidebarState}`}>
      <div className="home-ambient" aria-hidden="true" />
      <aside
        className={`sidebar ${mobileOpen ? "open" : ""} ${isCollapsed ? "is-collapsed" : ""} ${
          isHidden ? "is-hidden" : ""
        }`}
        aria-hidden={isHidden && !mobileOpen ? true : undefined}
      >
        <div className="brand">
          <div className="brand-mark">Q</div>
          <span className="brand-label">
            queue<span className="brand-dot">.</span>
          </span>
          <div className="brand-controls">
            <button
              type="button"
              className="icon-button sidebar-collapse-btn"
              aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              onClick={toggleCollapseSidebar}
            >
              {isCollapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
            </button>
            {!isCollapsed && (
              <button
                type="button"
                className="icon-button sidebar-hide-btn"
                aria-label="Hide sidebar"
                title="Hide sidebar"
                onClick={() => updateSidebarState("hidden")}
              >
                <EyeOff size={14} />
              </button>
            )}
            <button
              type="button"
              className="icon-button mobile-close"
              aria-label="Close navigation"
              onClick={() => setMobileOpen(false)}
            >
              <X size={17} />
            </button>
          </div>
        </div>

        <div
          className="workspace"
          title={isCollapsed ? `${user.name || "Workspace"} · Personal workspace` : undefined}
          data-tooltip={isCollapsed ? `${user.name || "Workspace"}` : undefined}
        >
          <div className="workspace-icon">
            {user.name?.slice(0, 1)?.toUpperCase() || "W"}
          </div>
          <div className="workspace-copy">
            <strong>{user.name || "Workspace"}</strong>
            <span>Personal workspace</span>
          </div>
          <ChevronDown size={14} className="muted workspace-chevron" />
        </div>

        <div className="nav-caption">PLATFORM</div>
        <nav aria-label="Main navigation">
          {nav.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={`nav-link ${page === id ? "selected" : ""}`}
              aria-label={label}
              title={isCollapsed ? label : undefined}
              data-tooltip={isCollapsed ? label : undefined}
              onClick={() => {
                setPage(id);
                setMobileOpen(false);
              }}
            >
              <Icon size={16} strokeWidth={1.85} />
              <span className="nav-label">{label}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div
            className="api-chip"
            data-tooltip={
              isCollapsed
                ? isConnected
                  ? "Live (WebSocket)"
                  : connectionError === "auth"
                  ? "Auth Error"
                  : "Connecting..."
                : undefined
            }
            title={
              isConnected
                ? "Real-time WebSocket connected"
                : connectionError === "auth"
                ? "Authentication error — please sign out and sign back in"
                : "Reconnecting to WebSocket server..."
            }
          >
            <span className={`live-dot ${isConnected ? "connected" : "disconnected"}`} />
            <span className="api-chip-label">
              {isConnected ? "Live (WebSocket)" : connectionError === "auth" ? "Auth Error" : "Connecting..."}
            </span>
            <span className="api-chip-right">v1</span>
          </div>

          <button
            type="button"
            className={`nav-link ${page === "docs" ? "selected" : ""}`}
            aria-label="Help & support"
            title={isCollapsed ? "Help & support" : undefined}
            data-tooltip={isCollapsed ? "Help & support" : undefined}
            onClick={() => {
              setPage("docs");
              setMobileOpen(false);
            }}
          >
            <CircleHelp size={16} />
            <span className="nav-label">Help &amp; support</span>
            <BookOpen size={13} className="nav-end" />
          </button>

          <div className="account">
            <div className="avatar" title={isCollapsed ? `${user.name} (${user.email})` : undefined}>
              {user.name?.slice(0, 1)?.toUpperCase()}
            </div>
            <div className="account-copy">
              <strong>{user.name}</strong>
              <span>{user.email}</span>
            </div>
            <button
              type="button"
              title="Sign out"
              aria-label="Sign out"
              className="icon-button account-signout"
              onClick={onSignOut}
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>

      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          className="scrim"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <main className="main">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="icon-button mobile-menu"
              aria-label="Open navigation"
              onClick={() => setMobileOpen(true)}
            >
              <Menu size={18} />
            </button>
            {isHidden && (
              <button
                type="button"
                className="icon-button bordered desktop-sidebar-reopen"
                aria-label="Show sidebar"
                title="Show sidebar"
                onClick={() => updateSidebarState("expanded")}
              >
                <PanelLeftOpen size={16} />
              </button>
            )}
            <div className="breadcrumbs">
              <span>Workspace</span>
              <span className="crumb-slash">/</span>
              <strong>{pageTitle}</strong>
            </div>
          </div>
          <div className="top-actions">
            <span
              className="environment"
              title={
                isConnected
                  ? "Real-time WebSocket connected"
                  : connectionError === "auth"
                  ? "Authentication error — please sign out and sign back in"
                  : "WebSocket disconnected"
              }
            >
              <span className={`live-dot ${isConnected ? "connected" : "disconnected"}`} />
              {isConnected ? "Live" : connectionError === "auth" ? "Auth Error" : "Offline"}
            </span>
            <span className="top-separator" />
            <button
              type="button"
              className="icon-button bordered"
              title="Refresh data"
              aria-label="Refresh data"
              onClick={() => setRefreshKey((v) => v + 1)}
            >
              <RefreshCw size={15} />
            </button>
            <div className="user-menu-wrap">
              <button
                type="button"
                className="user-mini"
                aria-label={`${user.name} account menu`}
                aria-expanded={profileOpen}
                onClick={() => setProfileOpen((v) => !v)}
              >
                {user.name?.slice(0, 1)?.toUpperCase()}
              </button>
              {profileOpen && (
                <div className="user-menu-popover" role="menu">
                  <div className="user-menu-header">
                    <strong>{user.name}</strong>
                    <span>{user.email}</span>
                  </div>
                  <div className="user-menu-divider" />
                  <button
                    type="button"
                    role="menuitem"
                    className="user-menu-item"
                    onClick={() => {
                      setPage("docs");
                      setProfileOpen(false);
                    }}
                  >
                    <CircleHelp size={14} />
                    <span>Help &amp; support</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="user-menu-item is-danger"
                    onClick={() => {
                      setProfileOpen(false);
                      onSignOut();
                    }}
                  >
                    <LogOut size={14} />
                    <span>Sign out</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <div className="content">
          {page === "overview" && (
            <OverviewView
              key={refreshKey}
              onNavigate={setPage}
              onCreate={() => setCreateOpen(true)}
              onCreateSchedule={() => setCreateScheduleOpen(true)}
              onSelectJob={setDetail}
            />
          )}
          {page === "jobs" && (
            <JobsView
              key={`jobs-${refreshKey}`}
              onSelectJob={setDetail}
              onCreate={() => setCreateOpen(true)}
              notify={notify}
            />
          )}
          {page === "schedules" && (
            <SchedulesView
              key={`schedules-${refreshKey}`}
              onSelectSchedule={setScheduleDetail}
              onCreate={() => setCreateScheduleOpen(true)}
              notify={notify}
            />
          )}
          {page === "dead" && (
            <DeadJobsView
              key={`dead-${refreshKey}`}
              onSelectJob={setDetail}
              notify={notify}
            />
          )}
          {page === "workers" && <WorkerTelemetry key={`workers-${refreshKey}`} />}
          {page === "docs" && (
            <HelpSupportPage
              onNavigate={setPage}
              onCreate={() => setCreateOpen(true)}
              notify={notify}
            />
          )}
        </div>
      </main>

      {detail && (
        <JobDetailModal
          id={detail}
          onClose={() => setDetail(null)}
          onChanged={() => {
            setRefreshKey((v) => v + 1);
          }}
          notify={notify}
        />
      )}

      {createOpen && (
        <JobSubmitModal
          onClose={() => setCreateOpen(false)}
          onCreated={(job) => {
            setCreateOpen(false);
            setPage("jobs");
            setRefreshKey((v) => v + 1);
            notify(`Job ${job.jobId} submitted.`);
          }}
        />
      )}

      {scheduleDetail && (
        <ScheduleDetailModal
          id={scheduleDetail}
          onClose={() => setScheduleDetail(null)}
          onChanged={() => setRefreshKey((v) => v + 1)}
          onSelectJob={(jobId) => setDetail(jobId)}
          notify={notify}
        />
      )}

      {createScheduleOpen && (
        <ScheduleCreateModal
          onClose={() => setCreateScheduleOpen(false)}
          onCreated={(schedule) => {
            setCreateScheduleOpen(false);
            setPage("schedules");
            setRefreshKey((v) => v + 1);
            notify(`Schedule "${schedule.name}" created.`);
          }}
        />
      )}

      {notice && (
        <div className={`toast ${notice.kind}`}>
          <span>
            {notice.kind === "success" ? (
              <Check size={16} />
            ) : (
              <AlertCircle size={16} />
            )}
          </span>
          {notice.message}
          <button className="icon-button" onClick={() => setNotice(null)}>
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

function App() {
  const [user, setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authView, setAuthView] = useState("home");

  useEffect(() => {
    api
      .me()
      .then((data) => setUser(data.user))
      .catch(() => setUser(null))
      .finally(() => setAuthChecking(false));
  }, []);

  useEffect(() => {
    const handleUnauthorized = () => {
      setUser(null);
    };
    window.addEventListener("auth:unauthorized", handleUnauthorized);
    return () => window.removeEventListener("auth:unauthorized", handleUnauthorized);
  }, []);

  const signOut = async () => {
    await api.logout().catch(() => {});
    setUser(null);
    setAuthView("home");
  };

  if (authChecking) {
    return (
      <div className="splash">
        <div className="brand-mark">Q</div>
        <LoaderCircle className="spin" size={18} />
      </div>
    );
  }

  if (!user) {
    if (authView === "home") {
      return <HomePage onNavigateAuth={(mode) => setAuthView(mode)} />;
    }
    return (
      <AuthScreen
        initialMode={authView}
        onBack={() => setAuthView("home")}
        onLogin={setUser}
        notify={() => {}}
      />
    );
  }

  return (
    <SocketProvider user={user}>
      <DashboardShell user={user} onSignOut={signOut} />
    </SocketProvider>
  );
}

createRoot(document.getElementById("root")).render(<App />);
