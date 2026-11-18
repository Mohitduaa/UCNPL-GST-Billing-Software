import React, { useState, useEffect, useCallback } from 'react';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react';
import { lastProblemWithin, openReport } from '../utils/problemLog';
import { knownProblemFor } from '../utils/errorReport';

// v1.10.84 — Upgraded Toast notifications to professional luxury design language.
// Replaced generic pastel alert boxes and thick left border with crisp floating
// cards, 32px squircle status badges, and ink typography matching the Terracotta theme.

const TOAST_CONFIG = {
  success: {
    icon: CheckCircle2,
    badgeBg: 'rgba(63, 125, 84, 0.12)',
    badgeColor: 'var(--success, #3f7d54)',
  },
  error: {
    icon: AlertCircle,
    badgeBg: 'rgba(179, 69, 58, 0.12)',
    badgeColor: 'var(--danger, #b3453a)',
  },
  warning: {
    icon: AlertTriangle,
    badgeBg: 'rgba(217, 119, 6, 0.12)',
    badgeColor: '#b45309',
  },
  info: {
    icon: Info,
    badgeBg: 'rgba(var(--primary-rgb, 201, 100, 66), 0.12)',
    badgeColor: 'var(--primary, #c96442)',
  }
};

let toastId = 0;
let addToastFn = null;

// v1.10.83 - `actions` is an optional list of { label, onClick } or
// { label, href }. An error toast shown right after a problem was logged (a
// failed save, a crash) gets "Report" - and "How to fix" when it is a known
// problem - by itself, so no caller has to change. Toasts with buttons stay
// up longer: nobody can click a button that vanished after 3.5 seconds.
export function toast(message, type = 'info', duration = 3500, actions = null) {
  if (!addToastFn) return;
  let acts = actions;
  if (!acts && type === 'error') {
    const p = lastProblemWithin(5000);
    if (p) {
      const known = knownProblemFor(p);
      acts = [
        ...(known ? [{ label: 'How to fix', href: known.url }] : []),
        { label: 'Report', onClick: () => openReport(p) },
      ];
    }
  }
  addToastFn({ id: ++toastId, message, type, duration: acts?.length ? Math.max(duration, 10000) : duration, actions: acts });
}

export default function ToastContainer() {
  const [toasts, setToasts] = useState([]);

  const addToast = useCallback((t) => {
    // v1.9.15 — collapse duplicate consecutive toasts. Clicking the same
    // preset three times used to stack three identical "Applied X" cards.
    // Now: if an identical-message toast is already visible, refresh its
    // timer instead of pushing a duplicate. Cap total on-screen at 4.
    setToasts(prev => {
      const dupe = prev.find(x => x.message === t.message && x.type === t.type);
      if (dupe) return prev.map(x => x === dupe ? { ...x, id: t.id } : x);
      const next = [...prev, t];
      return next.length > 4 ? next.slice(-4) : next;
    });
    setTimeout(() => {
      setToasts(prev => prev.filter(x => x.id !== t.id));
    }, t.duration);
  }, []);

  useEffect(() => {
    addToastFn = addToast;
    return () => { addToastFn = null; };
  }, [addToast]);

  const dismiss = (id) => {
    setToasts(prev => prev.filter(x => x.id !== id));
  };

  return (
    <div className="toast-container">
      {toasts.map(t => {
        const cfg = TOAST_CONFIG[t.type] || TOAST_CONFIG.info;
        const Icon = cfg.icon;
        return (
          <div
            key={t.id}
            className={`toast-item toast-item-${t.type || 'info'}`}
            role="status"
            aria-live="polite"
          >
            <div
              className="toast-badge"
              style={{
                background: cfg.badgeBg,
                color: cfg.badgeColor,
              }}
            >
              <Icon size={17} strokeWidth={2.4} />
            </div>
            <div className="toast-content">
              <span className="toast-message">{t.message}</span>
              {t.actions && t.actions.length > 0 && (
                <div className="toast-actions">
                  {t.actions.map((a) => (a.href
                    ? <a key={a.label} className="toast-action" href={a.href} target="_blank" rel="noopener noreferrer">{a.label}</a>
                    : <button key={a.label} type="button" className="toast-action" onClick={a.onClick}>{a.label}</button>))}
                </div>
              )}
            </div>
            <button
              className="toast-close"
              onClick={() => dismiss(t.id)}
              aria-label="Dismiss notification"
            >
              <X size={15} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
