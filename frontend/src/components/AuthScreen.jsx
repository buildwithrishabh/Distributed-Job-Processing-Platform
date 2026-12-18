import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  LoaderCircle,
  Lock,
} from "lucide-react";
import { api } from "../api";
import { errorText } from "../utils";

function validateField(fieldName, value, mode) {
  const trimmed = value.trim();
  if (fieldName === "name" && mode === "register") {
    if (!trimmed) return "Full name is required.";
    if (trimmed.length < 2) return "Enter at least 2 characters.";
  }
  if (fieldName === "email") {
    if (!trimmed) return "Email address is required.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      return "Enter a valid email address.";
    }
  }
  if (fieldName === "password") {
    if (!value) return "Password is required.";
    if (value.length < 6) return "Password must be at least 6 characters.";
  }
  return "";
}

export function AuthScreen({ onLogin, notify, initialMode = "login", onBack }) {
  const [mode, setMode] = useState(initialMode);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [pageGlowing, setPageGlowing] = useState(false);

  const pageRef = useRef(null);
  const cardRef = useRef(null);
  const errorRef = useRef(null);

  useEffect(() => {
    setMode(initialMode);
    setFieldErrors({});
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

  const switchMode = (nextMode) => {
    if (busy || nextMode === mode) return;
    setMode(nextMode);
    setFieldErrors({});
    setError("");
    if (nextMode === "register") {
      setNotice("");
    }
  };

  const handleFieldBlur = (fieldName, value) => {
    if (!value.trim()) return;
    const msg = validateField(fieldName, value, mode);
    setFieldErrors((prev) => ({ ...prev, [fieldName]: msg }));
  };

  const handleFieldChange = (fieldName, value, setter) => {
    setter(value);
    if (fieldErrors[fieldName]) {
      const msg = validateField(fieldName, value, mode);
      setFieldErrors((prev) => ({ ...prev, [fieldName]: msg }));
    }
    if (error) setError("");
  };

  async function submit(event) {
    event.preventDefault();
    if (busy) return;

    const nextErrors = {};
    if (mode === "register") {
      const nameErr = validateField("name", name, mode);
      if (nameErr) nextErrors.name = nameErr;
    }
    const emailErr = validateField("email", email, mode);
    if (emailErr) nextErrors.email = emailErr;
    const passwordErr = validateField("password", password, mode);
    if (passwordErr) nextErrors.password = passwordErr;

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");

    try {
      if (mode === "register") {
        await api.register(name.trim(), email.trim(), password);
        const msg = "Account created. Sign in to continue.";
        setNotice(msg);
        notify?.(msg);
        setPassword("");
        setFieldErrors({});
        setMode("login");
      } else {
        const data = await api.login(email.trim(), password);
        onLogin(data.user);
      }
    } catch (e) {
      setError(errorText(e));
      window.requestAnimationFrame(() => {
        errorRef.current?.focus();
      });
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
          {onBack ? (
            <button
              type="button"
              className="home-brand auth-brand-btn"
              onClick={onBack}
              aria-label="queue home"
            >
              <div className="brand-mark">Q</div>
              <span className="home-brand-text">
                queue<span className="brand-dot">.</span>
              </span>
              <span className="home-brand-env mono">v2.0</span>
            </button>
          ) : (
            <div className="home-brand">
              <div className="brand-mark">Q</div>
              <span className="home-brand-text">
                queue<span className="brand-dot">.</span>
              </span>
              <span className="home-brand-env mono">v2.0</span>
            </div>
          )}

          <div className="home-nav-actions">
            {onBack && (
              <button type="button" className="button auth-back-btn" onClick={onBack}>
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
            <span className="home-pill-dot" aria-hidden="true" />
            <span>DISTRIBUTED JOB PLATFORM</span>
          </div>

          <div className="auth-mode-tabs" role="tablist" aria-label="Authentication mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              className={`auth-mode-tab ${mode === "login" ? "active" : ""}`}
              onClick={() => switchMode("login")}
              disabled={busy}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "register"}
              className={`auth-mode-tab ${mode === "register" ? "active" : ""}`}
              onClick={() => switchMode("register")}
              disabled={busy}
            >
              Create account
            </button>
          </div>

          <div className="auth-header-copy">
            <h1>{mode === "login" ? "Welcome back" : "Create account"}</h1>
            <p>
              {mode === "login"
                ? "Sign in to manage queues, schedules, and live workers."
                : "Set up your workspace to orchestrate jobs at scale."}
            </p>
          </div>

          {notice && (
            <div className="auth-notice" role="status">
              <CheckCircle2 size={15} aria-hidden="true" />
              <span>{notice}</span>
            </div>
          )}

          <form onSubmit={submit} className="form-stack auth-form" noValidate>
            {mode === "register" && (
              <div className="auth-field">
                <label htmlFor="auth-name" className="auth-label">
                  Full name
                </label>
                <input
                  id="auth-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  placeholder="Alex Developer"
                  value={name}
                  onChange={(e) => handleFieldChange("name", e.target.value, setName)}
                  onBlur={(e) => handleFieldBlur("name", e.target.value)}
                  disabled={busy}
                  aria-invalid={Boolean(fieldErrors.name)}
                  aria-describedby={fieldErrors.name ? "auth-name-error" : undefined}
                  className={fieldErrors.name ? "is-invalid" : name.trim() ? "is-filled" : ""}
                  required
                />
                {fieldErrors.name && (
                  <span id="auth-name-error" className="auth-field-error">
                    {fieldErrors.name}
                  </span>
                )}
              </div>
            )}

            <div className="auth-field">
              <label htmlFor="auth-email" className="auth-label">
                Email address
              </label>
              <input
                id="auth-email"
                name="email"
                type="email"
                autoComplete="email"
                inputMode="email"
                placeholder="alex@example.com"
                value={email}
                onChange={(e) => handleFieldChange("email", e.target.value, setEmail)}
                onBlur={(e) => handleFieldBlur("email", e.target.value)}
                disabled={busy}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? "auth-email-error" : undefined}
                className={fieldErrors.email ? "is-invalid" : email.trim() ? "is-filled" : ""}
                required
              />
              {fieldErrors.email && (
                <span id="auth-email-error" className="auth-field-error">
                  {fieldErrors.email}
                </span>
              )}
            </div>

            <div className="auth-field">
              <div className="auth-label-row">
                <label htmlFor="auth-password" className="auth-label">
                  Password
                </label>
                {mode === "register" && (
                  <span className="auth-label-hint mono">Min. 6 chars</span>
                )}
              </div>
              <div className="password-input-wrap">
                <input
                  id="auth-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  minLength={6}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => handleFieldChange("password", e.target.value, setPassword)}
                  onBlur={(e) => handleFieldBlur("password", e.target.value)}
                  disabled={busy}
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={fieldErrors.password ? "auth-password-error" : undefined}
                  className={fieldErrors.password ? "is-invalid" : password ? "is-filled" : ""}
                  required
                />
                <button
                  type="button"
                  className="password-toggle-btn"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  title={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((v) => !v)}
                  disabled={busy}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {fieldErrors.password && (
                <span id="auth-password-error" className="auth-field-error">
                  {fieldErrors.password}
                </span>
              )}
            </div>

            {error && (
              <div
                ref={errorRef}
                tabIndex={-1}
                role="alert"
                className="inline-error auth-api-error"
              >
                <AlertCircle size={15} aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              className="button primary full auth-submit-btn"
              disabled={busy}
            >
              {busy ? (
                <>
                  <LoaderCircle className="spin" size={15} aria-hidden="true" />
                  <span>{mode === "login" ? "Signing in..." : "Creating account..."}</span>
                </>
              ) : (
                <>
                  <span>{mode === "login" ? "Sign in" : "Create account"}</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </>
              )}
            </button>
          </form>

          <div className="auth-divider" aria-hidden="true" />

          <div className="auth-switch">
            <span>{mode === "login" ? "New to Queue?" : "Already have an account?"}</span>{" "}
            <button
              type="button"
              onClick={() => switchMode(mode === "login" ? "register" : "login")}
              disabled={busy}
            >
              {mode === "login" ? "Create account" : "Sign in"}
            </button>
          </div>
        </div>

        <div className="auth-footer">
          <Lock size={12} aria-hidden="true" />
          <span>Secure access · HTTP-only session cookies</span>
        </div>
      </main>
    </div>
  );
}

export default AuthScreen;
