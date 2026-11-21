import { useState, useEffect, useCallback, useRef } from 'react';
import { AlertTriangle, Trash2, HelpCircle, ShieldAlert, CheckCircle2, X } from 'lucide-react';

// v1.10.84 — In-app replacement for `window.confirm()` and `window.prompt()`.
// Styled specifically to match the Terracotta / Linen design language:
// 44px gradient squircle badge, card radius 18px, warm blur backdrop,
// and smooth pop entrance.

let dispatchFn = null;

/**
 * Open an in-app confirmation modal.
 *
 * @param {Object} options
 * @param {string} options.title - Bold headline of the modal
 * @param {string} [options.message] - Optional detail below the title
 * @param {string} [options.confirmLabel='Confirm'] - Text on the primary action button
 * @param {string} [options.cancelLabel='Cancel'] - Text on the secondary/dismiss button
 * @param {'danger'|'warning'|'default'} [options.tone='default'] - Colour scheme
 * @param {string} [options.badge] - Optional custom badge chip text
 * @param {any} [options.icon] - Optional custom Lucide icon component
 * @returns {Promise<boolean>} - true if user confirmed, false if cancelled or dismissed
 */
export function confirmAction(options) {
  return new Promise((resolve) => {
    if (typeof dispatchFn !== 'function') {
      // Container not mounted yet — fall back to native so calls made
      // pre-mount don't silently return undefined.
      resolve(window.confirm(options?.message || options?.title || 'Are you sure?'));
      return;
    }
    dispatchFn({ ...options, kind: 'confirm', resolve });
  });
}

/**
 * Open an in-app text-prompt modal.
 *
 * @param {Object} options
 * @param {string} options.title - Bold headline of the modal (what to enter)
 * @param {string} [options.message] - Optional hint below the title
 * @param {string} [options.defaultValue] - Prefilled input value
 * @param {string} [options.placeholder] - Input placeholder text
 * @param {string} [options.confirmLabel='OK'] - Text on the primary button
 * @param {string} [options.cancelLabel='Cancel'] - Text on the dismiss button
 * @param {'text'|'number'} [options.inputType='text'] - HTML input type
 * @returns {Promise<string|null>} - the entered string, or null on cancel
 */
export function promptAction(options) {
  return new Promise((resolve) => {
    if (typeof dispatchFn !== 'function') {
      resolve(window.prompt(options?.message || options?.title || '', options?.defaultValue || ''));
      return;
    }
    dispatchFn({ ...options, kind: 'prompt', resolve });
  });
}

/**
 * Open an in-app informational alert modal.
 *
 * @param {Object|string} options
 * @returns {Promise<void>}
 */
export function alertAction(options) {
  return new Promise((resolve) => {
    if (typeof dispatchFn !== 'function') {
      window.alert(typeof options === 'string' ? options : (options?.message || options?.title || ''));
      resolve();
      return;
    }
    const opt = typeof options === 'string' ? { title: options } : options;
    dispatchFn({ ...opt, kind: 'alert', resolve });
  });
}

function getIconForModal(modal) {
  if (modal.icon) return modal.icon;
  const tone = modal.tone || 'default';
  const title = (modal.title || '').toLowerCase();
  const msg = (modal.message || '').toLowerCase();

  if (tone === 'danger') {
    if (title.includes('revoke') || title.includes('device') || msg.includes('device')) {
      return ShieldAlert;
    }
    if (title.includes('delete') || msg.includes('delete') || title.includes('remove') || msg.includes('remove')) {
      return Trash2;
    }
    return AlertTriangle;
  }
  if (tone === 'warning') {
    return AlertTriangle;
  }
  if (modal.kind === 'prompt') {
    return HelpCircle;
  }
  return CheckCircle2;
}

function getBadgeForModal(modal) {
  if (modal.badge) return modal.badge;
  const tone = modal.tone || 'default';
  const title = (modal.title || '').toLowerCase();
  if (tone === 'danger') {
    if (title.includes('revoke') || title.includes('device')) return 'Device Security';
    if (title.includes('delete')) return 'Delete Action';
    return 'Action Required';
  }
  if (tone === 'warning') return 'Notice';
  if (modal.kind === 'prompt') return 'Input Required';
  return 'Confirmation';
}

function renderModalIcon(modal, props) {
  const IconComponent = getIconForModal(modal);
  return <IconComponent {...props} />;
}

export default function ConfirmModalContainer() {
  const [modal, setModal] = useState(null);
  const [value, setValue] = useState('');
  const inputRef = useRef(null);
  const previousActiveElement = useRef(null);

  const dispatch = useCallback((next) => {
    setModal(next);
    setValue(next?.defaultValue || '');
  }, []);

  useEffect(() => {
    dispatchFn = dispatch;
    return () => { dispatchFn = null; };
  }, [dispatch]);

  // Autofocus the input on prompt, or the action button on confirm/alert.
  useEffect(() => {
    if (!modal) {
      previousActiveElement.current?.focus?.();
      previousActiveElement.current = null;
      return;
    }
    previousActiveElement.current = document.activeElement;
    const t = setTimeout(() => {
      if (modal.kind === 'prompt' && inputRef.current) {
        inputRef.current.focus();
        inputRef.current.select();
      } else {
        const btn = document.querySelector('.confirm-modal-btn-action');
        btn?.focus?.();
      }
    }, 40);
    return () => clearTimeout(t);
  }, [modal]);

  const cancel = useCallback(() => {
    if (!modal) return;
    modal.resolve(modal.kind === 'prompt' ? null : false);
    setModal(null);
  }, [modal]);

  const confirm = useCallback(() => {
    if (!modal) return;
    modal.resolve(modal.kind === 'prompt' ? value : true);
    setModal(null);
  }, [modal, value]);

  // Keyboard: Enter -> confirm, Esc -> cancel.
  useEffect(() => {
    if (!modal) return;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      } else if (e.key === 'Enter' && modal.kind !== 'prompt') {
        e.preventDefault();
        confirm();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal, cancel, confirm]);

  if (!modal) return null;

  const tone = modal.tone || 'default';
  const isDanger = tone === 'danger';
  const isWarning = tone === 'warning';
  const toneClass = isDanger ? 'tone-danger' : isWarning ? 'tone-warning' : 'tone-default';

  const badgeText = getBadgeForModal(modal);

  const primaryLabel = modal.confirmLabel || (modal.kind === 'prompt' ? 'OK' : modal.kind === 'alert' ? 'Got it' : (isDanger ? 'Delete' : 'Confirm'));
  const secondaryLabel = modal.cancelLabel || 'Cancel';
  const isAlertKind = modal.kind === 'alert';

  return (
    <div
      className="confirm-modal-overlay"
      onClick={(e) => { if (e.target === e.currentTarget) cancel(); }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div className="confirm-modal-card" onClick={(e) => e.stopPropagation()}>
        {/* Close Button (X) */}
        <button
          type="button"
          className="confirm-modal-close-btn"
          onClick={cancel}
          aria-label="Close dialog"
        >
          <X size={18} />
        </button>

        {/* Header with 44px Terracotta / Danger Squircle Badge */}
        <div className={`confirm-modal-header ${toneClass}`}>
          <div className={`confirm-modal-badge-icon ${toneClass}`}>
            {renderModalIcon(modal, { size: 22, strokeWidth: 2.2 })}
          </div>
          <div style={{ flex: 1, minWidth: 0, paddingRight: '1.5rem' }}>
            {badgeText && (
              <span className={`confirm-modal-meta-chip ${toneClass}`}>
                {badgeText}
              </span>
            )}
            <h3 id="confirm-modal-title" className="confirm-modal-title">
              {modal.title}
            </h3>
          </div>
        </div>

        {/* Body Message & Prompt Input */}
        <div className="confirm-modal-body">
          {modal.message && (
            <p className="confirm-modal-message">
              {modal.message}
            </p>
          )}

          {modal.kind === 'prompt' && (
            <form onSubmit={(e) => { e.preventDefault(); confirm(); }}>
              <input
                ref={inputRef}
                type={modal.inputType || 'text'}
                className="confirm-modal-input"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder={modal.placeholder || ''}
              />
            </form>
          )}
        </div>

        {/* Footer with Terracotta / Danger Styled Buttons */}
        <div className="confirm-modal-footer">
          {!isAlertKind && (
            <button
              type="button"
              className="confirm-modal-btn-cancel"
              onClick={cancel}
            >
              {secondaryLabel}
            </button>
          )}
          <button
            type="button"
            className={`confirm-modal-btn-action ${toneClass}`}
            onClick={confirm}
          >
            {primaryLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
