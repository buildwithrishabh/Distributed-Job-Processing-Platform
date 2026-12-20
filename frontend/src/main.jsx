import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  LoaderCircle,
  LogOut,
  Menu,
  Monitor,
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
    if (saved === "expanded" || saved === "collapsed") {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return "expanded";
}

function DashboardShell({ user, onSignOut, onGoHome }) {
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
  const touchStartXRef = useRef(null);
  const openLayersRef = useRef(null);
  const dashboardLayerOpen = mobileOpen || createOpen || createScheduleOpen || Boolean(detail) || Boolean(scheduleDetail);
  openLayersRef.current = { mobileOpen, createOpen, createScheduleOpen, detail, scheduleDetail };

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
    if (!dashboardLayerOpen) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mobileOpen, createOpen, createScheduleOpen, detail, scheduleDetail]);

  useEffect(() => {
    const hasOpenLayer = mobileOpen || createOpen || createScheduleOpen || Boolean(detail) || Boolean(scheduleDetail);
    if (!hasOpenLayer) return undefined;

    let handledPop = false;
    window.history.pushState(
      { ...(window.history.state || {}), dashboardOverlay: true },
      "",
      window.location.href
    );
    const closeOnBack = () => {
      handledPop = true;
      const layers = openLayersRef.current;
      if (layers.detail) setDetail(null);
      else if (layers.scheduleDetail) setScheduleDetail(null);
      else if (layers.createOpen) setCreateOpen(false);
      else if (layers.createScheduleOpen) setCreateScheduleOpen(false);
      else if (layers.mobileOpen) setMobileOpen(false);
    };
    window.addEventListener("popstate", closeOnBack);

    return () => {
      window.removeEventListener("popstate", closeOnBack);
      if (!handledPop && window.history.state?.dashboardOverlay) {
        window.history.back();
      }
    };
  }, [dashboardLayerOpen]);

  useEffect(() => {
    const modal = document.querySelector(
      '.dashboard-root .overlay[aria-modal="true"]'
    );
    const activeLayer = modal || (mobileOpen ? document.getElementById("dashboard-navigation") : null);
    if (!activeLayer) return undefined;

    const previousFocus = document.activeElement;
    const selector =
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const getFocusable = () =>
      [...activeLayer.querySelectorAll(selector)].filter(
        (element) => element.getClientRects().length > 0
      );
    getFocusable()[0]?.focus({ preventScroll: true });

    const trapTab = (event) => {
      if (event.key !== "Tab") return;
      const focusable = getFocusable();
      if (!focusable.length) {
        event.preventDefault();
        activeLayer.focus({ preventScroll: true });
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !activeLayer.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !activeLayer.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", trapTab, true);
    return () => {
      document.removeEventListener("keydown", trapTab, true);
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, [mobileOpen, createOpen, createScheduleOpen, detail, scheduleDetail]);

  // Global ESC key listener to close mobile drawer, profile menu, and modal drawers
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.defaultPrevented) return;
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

  return (
    <div className="dashboard-root">
    <section
      className="mobile-desktop-notice"
      aria-label="Desktop recommended notice"
    >
      <div className="mobile-desktop-card">
        <div className="mobile-desktop-brand">
          <div className="brand-mark">Q</div>
          <span className="brand-label">
            queue<span className="brand-dot">.</span>
          </span>
        </div>
        <div className="mobile-desktop-icon" aria-hidden="true">
          <Monitor size={28} strokeWidth={1.75} />
        </div>
        <h1>Use desktop for a better experience</h1>
        <p>
          The dashboard is built for larger screens. Please switch to a desktop
          device to manage jobs, schedules, and workers.
        </p>
        <div className="mobile-desktop-actions">
          <button
            type="button"
            className="mobile-desktop-btn primary"
            onClick={onGoHome}
          >
            <ArrowLeft size={16} />
            <span>Back to Home</span>
          </button>
          <button
            type="button"
            className="mobile-desktop-btn secondary"
            onClick={onSignOut}
          >
            <LogOut size={16} />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </section>
    <div className={`app-shell sidebar-${sidebarState}`}>
      <div className="home-ambient" aria-hidden="true" />
      <aside
        id="dashboard-navigation"
        role={mobileOpen ? "dialog" : undefined}
        aria-modal={mobileOpen ? "true" : undefined}
        aria-label={mobileOpen ? "Mobile navigation" : undefined}
        className={`sidebar ${mobileOpen ? "open" : ""} ${isCollapsed ? "is-collapsed" : ""}`}
        onTouchStart={(event) => {
          touchStartXRef.current = event.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(event) => {
          const startX = touchStartXRef.current;
          const endX = event.changedTouches[0]?.clientX;
          if (mobileOpen && startX !== null && endX !== undefined && startX - endX > 80) {
            setMobileOpen(false);
          }
          touchStartXRef.current = null;
        }}
      >
        <div className="brand">
          <div className="brand-mark">Q</div>
          <span className="brand-label">
            queue<span className="brand-dot">.</span>
          </span>
          <button
            type="button"
            className="icon-button mobile-close"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
          >
            <X size={17} />
          </button>
        </div>

        <button
          type="button"
          className="sidebar-edge-toggle"
          aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          onClick={toggleCollapseSidebar}
        >
          {isCollapsed ? <ChevronRight size={13} /> : <ChevronLeft size={13} />}
        </button>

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
              aria-expanded={mobileOpen}
              aria-controls="dashboard-navigation"
              onClick={() => setMobileOpen(true)}
            >
              <Menu size={18} />
            </button>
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
          <button className="icon-button" aria-label="Dismiss notification" onClick={() => setNotice(null)}>
            <X size={14} />
          </button>
        </div>
      )}
    </div>
    </div>
  );
}

function App() {
  const [user, setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authView, setAuthView] = useState("home");
  const [showHome, setShowHome] = useState(false);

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
      setShowHome(false);
    };
    window.addEventListener("auth:unauthorized", handleUnauthorized);
    return () => window.removeEventListener("auth:unauthorized", handleUnauthorized);
  }, []);

  const signOut = async () => {
    await api.logout().catch(() => {});
    setUser(null);
    setShowHome(false);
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

  if (showHome) {
    return <HomePage onNavigateAuth={() => setShowHome(false)} />;
  }

  return (
    <SocketProvider user={user}>
      <DashboardShell
        user={user}
        onSignOut={signOut}
        onGoHome={() => setShowHome(true)}
      />
    </SocketProvider>
  );
}

createRoot(document.getElementById("root")).render(<App />);
