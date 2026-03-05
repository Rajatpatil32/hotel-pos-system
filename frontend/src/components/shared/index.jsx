import { useState, useEffect } from 'react';

/* ─── Formatters ────────────────────────────────────────── */
export const INR = (n) =>
  '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 });

/* ─── SPINNER ────────────────────────────────────────────── 
   Self-contained: injects its own @keyframes via <style>.
   Works even if global.css hasn't loaded yet.
────────────────────────────────────────────────────────── */
const SPIN_STYLE = `@keyframes _sharedSpin{to{transform:rotate(360deg)}}`;
let spinStyleInjected = false;
function ensureSpinStyle() {
  if (spinStyleInjected) return;
  const s = document.createElement('style');
  s.textContent = SPIN_STYLE;
  document.head.appendChild(s);
  spinStyleInjected = true;
}

export function Spinner({ size = 32, color = '#c9933a' }) {
  useEffect(() => { ensureSpinStyle(); }, []);
  const r  = Math.round(size * 0.4);
  const cx = size / 2;
  const circ = 2 * Math.PI * r;
  return (
    <div style={{ display:'inline-flex', alignItems:'center', justifyContent:'center',
      width:size, height:size, flexShrink:0, position:'relative' }}>
      {/* Track */}
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}
        style={{ position:'absolute', top:0, left:0 }}>
        <circle cx={cx} cy={cx} r={r} fill="none"
          stroke="rgba(201,147,58,0.15)" strokeWidth={Math.max(2, size*0.08)} />
      </svg>
      {/* Spinning arc — animate the SVG wrapper, not the circle */}
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}
        style={{ position:'absolute', top:0, left:0,
          animation:'_sharedSpin 1.1s linear infinite' }}>
        <circle cx={cx} cy={cx} r={r} fill="none"
          stroke={color} strokeWidth={Math.max(2, size*0.08)}
          strokeLinecap="round"
          strokeDasharray={`${circ * 0.28} ${circ * 0.72}`} />
      </svg>
    </div>
  );
}

/* ─── PAGE LOADER ────────────────────────────────────────── */
export function PageLoader({ message = 'Loading…' }) {
  return (
    <div style={{ display:'flex', flexDirection:'column', alignItems:'center',
      justifyContent:'center', minHeight:200, gap:14, padding:32 }}>
      <Spinner size={40} />
      <span style={{ color:'var(--cream4)', fontSize:11, letterSpacing:2,
        textTransform:'uppercase', fontWeight:700 }}>{message}</span>
    </div>
  );
}

/* ─── MODAL ──────────────────────────────────────────────── */
export function Modal({ title, subtitle, onClose, children, maxWidth = 480 }) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const esc = (e) => e.key === 'Escape' && onClose?.();
    document.addEventListener('keydown', esc);
    return () => { document.body.style.overflow = prev; document.removeEventListener('keydown', esc); };
  }, [onClose]);

  return (
    <div className="modal-ov" onClick={e => e.target === e.currentTarget && onClose?.()}>
      <div className="modal-box" style={{ maxWidth }} role="dialog" aria-modal="true">
        {(title || onClose) && (
          <div className="modal-header">
            <div>
              {title    && <div className="modal-title">{title}</div>}
              {subtitle && <div className="modal-sub">{subtitle}</div>}
            </div>
            {onClose && (
              <button className="modal-close" onClick={onClose} aria-label="Close">✕</button>
            )}
          </div>
        )}
        <div className="modal-content">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmModal({ title, message, onConfirm, onCancel, danger = false, confirmLabel = 'Confirm' }) {
  return (
    <Modal title={title} onClose={onCancel} maxWidth={380}>
      <p style={{ fontSize:13, color:'var(--cream3)', lineHeight:1.7 }}>{message}</p>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onCancel}>Cancel</button>
        <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

/* ─── BADGE ──────────────────────────────────────────────── */
export function Badge({ status }) {
  const cls = ({
    new:'new', pending:'pending', preparing:'preparing', ready:'ready',
    delivered:'delivered', completed:'completed', cancelled:'cancelled',
    paid:'paid', room_charge:'room-charge', unpaid:'pending',
    occupied:'occupied', vacant:'vacant', maintenance:'maintenance',
    available:'available',
    'dine-in':'dine-in', 'room-service':'room-service', takeaway:'takeaway',
  })[status] || 'pending';
  return (
    <span className={`badge badge-${cls}`}>
      {(status || '').replace(/_/g, ' ')}
    </span>
  );
}

/* ─── FIELD ──────────────────────────────────────────────── */
export function Field({ label, children, error, required }) {
  return (
    <div className="field">
      {label && (
        <label className="field-label">
          {label}{required && <span style={{ color:'var(--red)', marginLeft:2 }}>*</span>}
        </label>
      )}
      {children}
      {error && <div style={{ fontSize:10, color:'var(--red)', marginTop:3 }}>⚠ {error}</div>}
    </div>
  );
}

/* ─── FORM HOOK ──────────────────────────────────────────── */
export function useForm(initial) {
  const [values, setValues] = useState(initial);
  const set      = (key, val) => setValues(v => ({ ...v, [key]: val }));
  const reset    = ()         => setValues(initial);
  const onChange = (key) => (e) => set(key, e.target.value);
  const onCheck  = (key) => (e) => set(key, e.target.checked);
  return { values, set, reset, onChange, onCheck };
}

/* ─── CLOCK ──────────────────────────────────────────────── */
export function Clock() {
  const [time, setTime] = useState(() =>
    new Date().toLocaleTimeString('en-IN', { hour:'2-digit', minute:'2-digit', second:'2-digit' })
  );
  useEffect(() => {
    const id = setInterval(() =>
      setTime(new Date().toLocaleTimeString('en-IN', { hour:'2-digit', minute:'2-digit', second:'2-digit' })),
    1000);
    return () => clearInterval(id);
  }, []);
  return <span className="topbar-clock">{time}</span>;
}

/* ─── EMPTY STATE ────────────────────────────────────────── */
export function EmptyState({ icon = '📋', message = 'No data', action, onAction }) {
  return (
    <div className="empty">
      <div className="empty-ico">{icon}</div>
      <div className="empty-txt">{message}</div>
      {action && onAction && (
        <button className="btn btn-ghost btn-sm" onClick={onAction}
          style={{ marginTop:10 }}>{action}</button>
      )}
    </div>
  );
}

/* ─── STAT CARD ──────────────────────────────────────────── */
export function StatCard({ color = 'gold', icon, val, label, sub, onClick }) {
  return (
    <div className={`stat-card ${color}${onClick ? ' clickable' : ''}`}
      onClick={onClick} style={{ cursor: onClick ? 'pointer' : 'default' }}>
      <div className="stat-ico">{icon}</div>
      <div className="stat-val">{val}</div>
      <div className="stat-lbl">{label}</div>
      {sub && (
        <div style={{ fontSize:9, color:'var(--cream4)', marginTop:2, letterSpacing:.4 }}>{sub}</div>
      )}
    </div>
  );
}

/* ─── TOGGLE ─────────────────────────────────────────────── */
export function Toggle({ checked, onChange, label, disabled }) {
  return (
    <label style={{ display:'inline-flex', alignItems:'center', gap:9, cursor:'pointer',
      opacity: disabled ? .5 : 1 }}>
      <div
        role="switch" aria-checked={checked} tabIndex={0}
        onClick={() => !disabled && onChange(!checked)}
        onKeyDown={e => e.key === ' ' && !disabled && onChange(!checked)}
        style={{
          width:38, height:22, borderRadius:11, position:'relative', transition:'all .2s',
          background: checked ? 'var(--green)' : 'rgba(255,255,255,.1)',
          border: `1px solid ${checked ? 'rgba(76,175,130,.4)' : 'rgba(255,255,255,.1)'}`,
          cursor: disabled ? 'default' : 'pointer', flexShrink:0,
        }}>
        <div style={{
          position:'absolute', top:3, left: checked ? 19 : 3,
          width:14, height:14, borderRadius:'50%', background:'#fff',
          transition:'left .2s', boxShadow:'0 1px 4px rgba(0,0,0,.3)',
        }} />
      </div>
      {label && <span style={{ fontSize:12, color:'var(--cream)' }}>{label}</span>}
    </label>
  );
}

/* ─── PRIORITY BADGE ─────────────────────────────────────── */
export function PriorityBadge({ priority }) {
  const m = ({
    low:    { color:'var(--cream4)', bg:'rgba(107,92,68,.15)',   label:'Low'     },
    normal: { color:'var(--cream3)', bg:'rgba(168,144,112,.12)', label:'Normal'  },
    high:   { color:'var(--amber)', bg:'rgba(224,160,48,.12)',   label:'High'    },
    urgent: { color:'var(--red)',   bg:'rgba(224,85,85,.12)',    label:'🚨 Urgent'},
  })[priority] || { color:'var(--cream4)', bg:'transparent', label: priority };
  return (
    <span style={{ display:'inline-block', padding:'1px 7px', borderRadius:99,
      fontSize:9, fontWeight:800, textTransform:'uppercase', letterSpacing:.5,
      color:m.color, background:m.bg }}>{m.label}</span>
  );
}

/* ── Skeleton Components ─────────────────────────────────── */
export function SkeletonCard({ count = 6 }) {
  return (
    <div className="skel-grid">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="skel skel-card" style={{ height: 170, borderRadius: 14 }} />
      ))}
    </div>
  );
}

export function SkeletonTable({ rows = 8, cols = 5 }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {/* Header */}
      <div style={{ display: 'flex', gap: 8, padding: '10px 12px', marginBottom: 4 }}>
        {Array.from({ length: cols }).map((_, i) => (
          <div key={i} className="skel" style={{ height: 11, flex: 1, borderRadius: 4 }} />
        ))}
      </div>
      {/* Rows */}
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} style={{ display: 'flex', gap: 8, padding: '9px 12px',
          background: i % 2 === 0 ? 'transparent' : 'rgba(255,248,230,.02)',
          borderRadius: 6 }}>
          {Array.from({ length: cols }).map((_, j) => (
            <div key={j} className="skel" style={{
              height: 13, flex: 1, borderRadius: 4,
              width: `${55 + ((i+j)*17) % 40}%`,
              maxWidth: '100%',
            }} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function SkeletonRow({ cols = 4 }) {
  return (
    <div style={{ display: 'flex', gap: 10, padding: '10px 12px',
      borderBottom: '1px solid rgba(255,248,230,.04)' }}>
      {Array.from({ length: cols }).map((_, i) => (
        <div key={i} className="skel" style={{ height: 14, flex: 1, borderRadius: 4 }} />
      ))}
    </div>
  );
}