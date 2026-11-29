import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Eye, EyeOff, LoaderCircle } from "lucide-react";
import { api } from "../api";
import { errorText } from "../utils";
import { Field, InlineError } from "./Common";

export function AuthScreen({ onLogin, notify, initialMode = "login", onBack }) {
  const [mode, setMode] = useState(initialMode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [pageGlowing, setPageGlowing] = useState(false);
  const pageRef = useRef(null);
  const cardRef = useRef(null);

  useEffect(() => {
    setMode(initialMode);
    setError("");
    setNotice("");
  }, [initialMode]);

  const handleMouseMove = (e) => {
    const el = pageRef.current;
    if (!el) return;
    el.style.setProperty("--hx", `${e.clientX}px`);
    el.style.setProperty("--hy", `${e.clientY}px`);
    if (!pageGlowing) setPageGlowing(true);
  };

  const handleCardMouseMove = (e) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${e.clientX - rect.left}px`);
    el.style.setProperty("--my", `${e.clientY - rect.top}px`);
  };

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    const form = new FormData(event.currentTarget);
    try {
      if (mode === "register") {
        await api.register(
          form.get("name"),
          form.get("email"),
          form.get("password")
        );
        const msg = "Account created. Sign in to continue.";
        setNotice(msg);
        notify?.(msg);
        setMode("login");
      } else {
        const data = await api.login(form.get("email"), form.get("password"));
        onLogin(data.user);
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      ref={pageRef}
      onMouseMove={handleMouseMove}
      onMouseEnter={() => setPageGlowing(true)}
      onMouseLeave={() => setPageGlowing(false)}
      className={`auth-page ${pageGlowing ? "is-glowing" : ""}`}
    >
      <div className="home-ambient" aria-hidden="true">
        <div className="home-cursor-glow" />
        <div className="home-cursor-grid" />
      </div>

      <header className="home-nav-wrap auth-nav-wrap">
        <div className="home-nav">
          <div className="home-brand">
            <div className="brand-mark">Q</div>
            <span>
              queue<span className="brand-dot">.</span>
            </span>
          </div>

          <div className="home-nav-actions">
            {onBack && (
              <button type="button" className="button" onClick={onBack}>
                <ArrowLeft size={14} /> Back to home
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="auth-main">
        <div
          ref={cardRef}
          onMouseMove={handleCardMouseMove}
          className="auth-card home-spotlight-card"
        >
          <div className="auth-eyebrow">
            <span className="live-dot connected" />
            <span>DISTRIBUTED JOB PLATFORM</span>
          </div>

          <div className="auth-mode-tabs" role="tablist" aria-label="Authentication mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              className={`auth-mode-tab ${mode === "login" ? "active" : ""}`}
              onClick={() => {
                setMode("login");
                setError("");
              }}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "register"}
              className={`auth-mode-tab ${mode === "register" ? "active" : ""}`}
              onClick={() => {
                setMode("register");
                setError("");
                setNotice("");
              }}
            >
              Create account
            </button>
          </div>

          <h1>{mode === "login" ? "Welcome back" : "Create account"}</h1>
          <p>
            {mode === "login"
              ? "Sign in to manage and monitor background jobs."
              : "Set up your workspace to process jobs at scale."}
          </p>
          {notice && <div className="auth-notice">{notice}</div>}
          <form onSubmit={submit} className="form-stack">
            {mode === "register" && (
              <Field label="Full name">
                <input
                  name="name"
                  autoComplete="name"
                  placeholder="Alex Developer"
                  required
                />
              </Field>
            )}
            <Field label="Email address">
              <input
                name="email"
                type="email"
                autoComplete="email"
                placeholder="alex@example.com"
                required
              />
            </Field>
            <Field label="Password">
              <div className="password-input-wrap">
                <input
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  minLength={6}
                  placeholder="••••••••"
                  required
                />
                <button
                  type="button"
                  className="password-toggle-btn"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  title={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </Field>
            {error && <InlineError>{error}</InlineError>}
            <button className="button primary full" disabled={busy}>
              {busy ? (
                <LoaderCircle className="spin" size={15} />
              ) : (
                <>
                  {mode === "login" ? "Sign in" : "Create account"}
                  <ArrowRight size={15} />
                </>
              )}
            </button>
          </form>
          <div className="auth-switch">
            {mode === "login" ? "New to Queue?" : "Already have an account?"}{" "}
            <button
              onClick={() => {
                setMode(mode === "login" ? "register" : "login");
                setError("");
              }}
            >
              {mode === "login" ? "Create account" : "Sign in"}
            </button>
          </div>
        </div>
        <div className="auth-footer">Secure access · HTTP-only session cookies</div>
      </main>
    </div>
  );
}

export default AuthScreen;
