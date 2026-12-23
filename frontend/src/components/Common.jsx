import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  X,
} from "lucide-react";
import { STATUS_OPTIONS } from "../utils";

export function PageHeading({ eyebrow, title, description, action }) {
  return (
    <div className="page-heading">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}

export function PanelTitle({ title, subtitle, action }) {
  return (
    <div className="panel-title">
      <div>
        <h2>{title}</h2>
        {subtitle && <span>{subtitle}</span>}
      </div>
      {action}
    </div>
  );
}

export function Field({ label, children }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function InlineError({ children }) {
  return (
    <div className="inline-error">
      <AlertCircle size={15} />
      {children}
    </div>
  );
}

export function ErrorPanel({ message, onRetry }) {
  return (
    <div className="error-panel">
      <AlertCircle size={18} />
      <div>
        <strong>Could not load data</strong>
        <p>{message}</p>
      </div>
      {onRetry && (
        <button type="button" className="button secondary small" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function ConfirmModal({
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger = true,
  busy = false,
  onConfirm,
  onCancel,
}) {
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [busy, onCancel]);

  return (
    <div
      className="overlay modal-center"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        className="modal-dialog confirm-modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-modal-title"
        aria-describedby="confirm-modal-desc"
      >
        <div className="modal-header">
          <div className="modal-title-wrap">
            <h2 id="confirm-modal-title">{title}</h2>
          </div>
          <button
            type="button"
            className="icon-button bordered"
            onClick={onCancel}
            disabled={busy}
            aria-label="Close confirmation"
          >
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          <p id="confirm-modal-desc" className="confirm-modal-copy">
            {description}
          </p>
        </div>
        <div className="modal-footer">
          <div className="modal-footer-actions">
            <button
              type="button"
              className="button secondary"
              onClick={onCancel}
              disabled={busy}
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              className={`button ${danger ? "danger" : "primary"}`}
              onClick={onConfirm}
              disabled={busy}
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function StatusDropdown({ value, onChange, options = STATUS_OPTIONS, entity = "jobs" }) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const dropdownRef = useRef(null);
  const optionRefs = useRef([]);
  const selectedConfig =
    options.find((item) => item.value === value) || options[0];

  useEffect(() => {
    if (!open) return undefined;
    const closeOnOutsideClick = (event) => {
      if (!dropdownRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    return () => document.removeEventListener("pointerdown", closeOnOutsideClick);
  }, [open]);

  useEffect(() => {
    if (open) {
      const activeEl = optionRefs.current[activeIndex];
      if (activeEl) {
        activeEl.focus();
        activeEl.scrollIntoView({ block: "nearest" });
      }
    }
  }, [open, activeIndex]);

  const openAtSelection = () => {
    const selectedIndex = options.findIndex((item) => item.value === value);
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  };

  const choose = (optionValue) => {
    onChange(optionValue);
    setOpen(false);
  };

  const clearSelection = (e) => {
    e.stopPropagation();
    onChange("");
    dropdownRef.current?.querySelector(".status-select-trigger")?.focus();
  };

  const handleTriggerKeyDown = (event) => {
    if (
      event.key === "ArrowDown" ||
      event.key === "ArrowUp" ||
      event.key === "Enter" ||
      event.key === " "
    ) {
      event.preventDefault();
      openAtSelection();
    }
  };

  const handleOptionKeyDown = (event, index) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      setActiveIndex((index + direction + options.length) % options.length);
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      setActiveIndex(event.key === "Home" ? 0 : options.length - 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      dropdownRef.current?.querySelector(".status-select-trigger")?.focus();
    }
  };

  return (
    <div className="filter-label status-filter">
      <span>Status</span>
      <div className="status-dropdown" ref={dropdownRef}>
        <button
          type="button"
          className={`status-select-trigger ${value ? "is-active" : ""} ${open ? "is-open" : ""}`}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={`Filter ${entity} by status. Current selection: ${selectedConfig.label}`}
          onClick={() => (open ? setOpen(false) : openAtSelection())}
          onKeyDown={handleTriggerKeyDown}
        >
          <div className="status-trigger-main">
            <span
              className={`status-indicator-dot dot-${(selectedConfig.dot || value || "all").toLowerCase()}`}
              aria-hidden="true"
            />
            <span className="status-trigger-text">{selectedConfig.label}</span>
          </div>

          <div className="status-trigger-right">
            {value && (
              <span
                role="button"
                tabIndex={0}
                className="status-clear-trigger-btn"
                title="Clear status filter"
                aria-label="Clear status filter"
                onClick={clearSelection}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    clearSelection(e);
                  }
                }}
              >
                <X size={12} aria-hidden="true" />
              </span>
            )}
            <ChevronDown size={14} className="status-chevron" aria-hidden="true" />
          </div>
        </button>

        {open && (
          <div className="status-options" role="listbox" aria-label="Job status">
            <div className="status-options-header">
              <span>Filter by status</span>
              {value && (
                <button
                  type="button"
                  className="status-options-reset-link"
                  onClick={() => choose("")}
                >
                  Clear filter
                </button>
              )}
            </div>

            <div className="status-options-body">
              {options.map((item, index) => {
                const isSelected = value === item.value;
                const isAll = item.value === "";
                return (
                  <div key={item.value || "all"}>
                    <button
                      ref={(element) => {
                        optionRefs.current[index] = element;
                      }}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={`status-option ${isSelected ? "selected" : ""}`}
                      onClick={() => choose(item.value)}
                      onKeyDown={(event) => handleOptionKeyDown(event, index)}
                    >
                      <div className="status-option-left">
                        <span
                          className={`status-indicator-dot dot-${(item.dot || item.value || "all").toLowerCase()}`}
                          aria-hidden="true"
                        />
                        <div className="status-option-text-group">
                          <span className="status-option-title">{item.label}</span>
                          <span className="status-option-subtitle">{item.desc}</span>
                        </div>
                      </div>
                      {isSelected && (
                        <Check size={14} className="status-option-check" aria-hidden="true" />
                      )}
                    </button>
                    {isAll && <div className="status-options-separator" />}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function FormSelect({
  value,
  onChange,
  options = [],
  ariaLabel = "Select option",
  dropUp = false,
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const selected = options.find((o) => o.value === value) || options[0];

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (e) => {
      if (!wrapRef.current?.contains(e.target)) setOpen(false);
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        wrapRef.current?.querySelector(".form-select-trigger")?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="form-select-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`form-select-trigger ${open ? "is-open" : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen((v) => !v)}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {selected?.label ?? value}
        </span>
        <ChevronDown size={14} className="status-chevron" />
      </button>

      {open && (
        <div
          className={`status-options form-select-options ${dropUp ? "drop-up" : ""}`}
          role="listbox"
        >
          <div className="status-options-body">
            {options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`status-option ${isSelected ? "selected" : ""}`}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                >
                  <div className="status-option-text-group">
                    <span className="status-option-title">{opt.label}</span>
                    {opt.desc && <span className="status-option-subtitle">{opt.desc}</span>}
                  </div>
                  {isSelected && <Check size={14} className="status-option-check" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
