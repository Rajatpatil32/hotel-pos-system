import { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';

const Ctx = createContext(null);
let _id = 0;

// ── Service Worker registration ──────────────────────────────
let _swRegistration = null;

async function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  try {
    _swRegistration = await navigator.serviceWorker.register('/sw.js');
  } catch (err) {
    // Non-fatal: SW may not work in all environments
    console.debug('SW registration skipped:', err.message);
  }
}

// ── Browser Notification helper ──────────────────────────────
async function sendNativeNotification(title, body, tag = 'hotel-pos') {
  if (!('Notification' in window)) return;

  // Request permission if not yet granted
  if (Notification.permission === 'default') {
    const perm = await Notification.requestPermission().catch(() => 'denied');
    if (perm !== 'granted') return;
  }

  if (Notification.permission !== 'granted') return;

  // Try SW notification first (works when tab is not focused)
  if (_swRegistration) {
    try {
      await _swRegistration.showNotification(title, {
        body,
        icon: '/favicon.ico',
        badge: '/favicon.ico',
        vibrate: [150, 75, 150],
        tag,
        renotify: true,
      });
      return;
    } catch {}
  }

  // Fallback to basic Notification API
  try {
    new Notification(title, { body, icon: '/favicon.ico', tag });
  } catch {}
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timeoutsRef = useRef({});

  // Register service worker once on mount
  useEffect(() => {
    registerSW();
    return () => {
      // Clear all pending timeouts on unmount
      Object.values(timeoutsRef.current).forEach(clearTimeout);
    };
  }, []);

  const dismiss = useCallback((id) => {
    setToasts(p => p.filter(t => t.id !== id));
    if (timeoutsRef.current[id]) {
      clearTimeout(timeoutsRef.current[id]);
      delete timeoutsRef.current[id];
    }
  }, []);

  // Main toast function: toast(message, type, { native, duration })
  const toast = useCallback((message, type = 'info', options = {}) => {
    const id = ++_id;
    const duration = options.duration ?? (type === 'error' ? 5000 : 3500);

    setToasts(p => [...p, { id, message, type }]);

    timeoutsRef.current[id] = setTimeout(() => {
      setToasts(p => p.filter(t => t.id !== id));
      delete timeoutsRef.current[id];
    }, duration);

    // Also send browser notification if native: true or if document is hidden
    if (options.native || document.hidden) {
      const titleMap = { success: '✅ Success', error: '❌ Error', warning: '⚠️ Alert', info: 'ℹ️ Hotel POS' };
      sendNativeNotification(
        options.title || titleMap[type] || 'Hotel POS',
        message,
        options.tag || `hotel-pos-${type}`
      );
    }
  }, []);

  // Convenience helpers
  toast.success = (msg, opts) => toast(msg, 'success', opts);
  toast.error   = (msg, opts) => toast(msg, 'error',   { duration: 5000, ...opts });
  toast.warning = (msg, opts) => toast(msg, 'warning', opts);
  toast.info    = (msg, opts) => toast(msg, 'info',    opts);

  // Send a browser/native notification explicitly (used by admin for new orders)
  toast.native = (title, body, tag) => sendNativeNotification(title, body, tag);

  const ICONS = { success: '✓', error: '✕', warning: '⚠', info: 'ℹ' };
  const COLORS = {
    success: { bg: 'rgba(76,175,130,.15)', border: 'rgba(76,175,130,.3)', icon: '#4caf82' },
    error:   { bg: 'rgba(224,85,85,.15)',  border: 'rgba(224,85,85,.3)',  icon: '#e05555' },
    warning: { bg: 'rgba(224,160,48,.15)', border: 'rgba(224,160,48,.3)', icon: '#e0a030' },
    info:    { bg: 'rgba(91,156,246,.12)', border: 'rgba(91,156,246,.3)', icon: '#5b9cf6' },
  };

  return (
    <Ctx.Provider value={toast}>
      {children}
      <div className="toast-stack" role="alert" aria-live="polite">
        {toasts.map(t => {
          const c = COLORS[t.type] || COLORS.info;
          return (
            <div
              key={t.id}
              className={`toast toast-${t.type}`}
              style={{ position: 'relative', cursor: 'pointer' }}
              onClick={() => dismiss(t.id)}
              title="Click to dismiss"
            >
              <span style={{ fontSize: 14, flexShrink: 0, color: c.icon }}>{ICONS[t.type]}</span>
              <span style={{ flex: 1 }}>{t.message}</span>
              <button
                onClick={(e) => { e.stopPropagation(); dismiss(t.id); }}
                style={{
                  background: 'none', border: 'none', color: 'inherit',
                  opacity: .5, fontSize: 14, cursor: 'pointer', padding: '0 2px',
                  fontFamily: 'inherit', lineHeight: 1, flexShrink: 0,
                }}
                aria-label="Dismiss"
              >✕</button>
            </div>
          );
        })}
      </div>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);

// Re-export the native notification helper for direct use
export { sendNativeNotification };