import { useState, useEffect } from 'react';

export const INR = (n) =>
  '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 });

/* ── Animated Spinner (SVG-based, hotel themed) ── */
export function Spinner({ size = 32 }) {
  return (
    <div style={{ display:'inline-flex', alignItems:'center', justifyContent:'center',
      width:size, height:size, position:'relative' }}>
      {/* Track */}
      <svg width={size} height={size} viewBox="0 0 80 80" style={{ position:'absolute' }}>
        <circle cx="40" cy="40" r="28" fill="none"
          stroke="rgba(201,147,58,0.15)" strokeWidth="4"/>
      </svg>
      {/* Animated arc */}
      <svg width={size} height={size} viewBox="0 0 80 80"
        style={{ position:'absolute', animation:'spin 1.1s linear infinite' }}>
        <circle cx="40" cy="40" r="28" fill="none"
          stroke="#c9933a" strokeWidth="4" strokeLinecap="round"
          strokeDasharray="55 120" strokeDashoffset="0"/>
      </svg>
      {/* Center dot */}
      <div style={{ width:size*0.12, height:size*0.12, borderRadius:'50%',
        background:'var(--gold)', animation:'pulse 1.1s ease-in-out infinite' }}/>
    </div>
  );
}

/* ── Full-page loader ── */
export function PageLoader({ message = 'Loading…' }) {
  return (
    <div style={{ display:'flex', flexDirection:'column', alignItems:'center',
      justifyContent:'center', height:'100%', minHeight:200, gap:16 }}>
      <Spinner size={48} />
      <span style={{ color:'var(--cream4)', fontSize:12, letterSpacing:1,
        textTransform:'uppercase', animation:'pulse 1.5s ease-in-out infinite' }}>
        {message}
      </span>
    </div>
  );
}

/* ── Button Loader (inline spinner for button loading state) ── */
export function BtnSpinner() {
  return (
    <div style={{ display:'inline-block', width:14, height:14, borderRadius:'50%',
      border:'2px solid rgba(255,255,255,.3)', borderTopColor:'currentColor',
      animation:'spin .7s linear infinite', verticalAlign:'middle', marginRight:6 }}/>
  );
}

export function Modal({ title, subtitle, onClose, children, maxWidth = 480, fullMobile = false }) {
  // Prevent body scroll when modal open
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, []);

  return (
    <div className="modal-ov" onClick={e => e.target === e.currentTarget && onClose?.()}>
      <div className={`modal-box${fullMobile ? ' modal-box-full' : ''}`} style={{ maxWidth }}>
        {title && <div className="modal-title">{title}</div>}
        {subtitle && <div className="modal-sub">{subtitle}</div>}
        {children}
      </div>
    </div>
  );
}

export function ConfirmModal({ title, message, onConfirm, onCancel, danger = false }) {
  return (
    <Modal title={title} onClose={onCancel}>
      <p style={{ fontSize: 13, color: 'var(--cream3)', lineHeight: 1.7 }}>{message}</p>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onCancel}>Cancel</button>
        <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm}>Confirm</button>
      </div>
    </Modal>
  );
}

export function Badge({ status }) {
  const map = {
    new:'new', pending:'pending', preparing:'preparing', ready:'ready',
    delivered:'delivered', completed:'completed', cancelled:'cancelled',
    paid:'paid', room_charge:'room_charge',
    occupied:'occupied', vacant:'vacant', maintenance:'maintenance',
    available:'available',
    'dine-in':'dine-in', 'room-service':'room-service', takeaway:'takeaway',
  };
  return <span className={`badge badge-${map[status] || 'pending'}`}>{status?.replace(/_/g,' ')}</span>;
}

export function Field({ label, children, error }) {
  return (
    <div className="field">
      {label && <label className="field-label">{label}</label>}
      {children}
      {error && <div className="field-error">{error}</div>}
    </div>
  );
}

export function useForm(initial) {
  const [values, setValues] = useState(initial);
  const set = (key, val) => setValues(v => ({ ...v, [key]: val }));
  const reset = () => setValues(initial);
  const onChange = (key) => (e) => set(key, e.target.value);
  return { values, set, reset, onChange };
}

export function Clock() {
  const [time, setTime] = useState(
    () => new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'})
  );
  useEffect(() => {
    const id = setInterval(() =>
      setTime(new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'})),
    1000);
    return () => clearInterval(id);
  }, []);
  return <span className="topbar-clock">{time}</span>;
}

export function EmptyState({ icon = '📋', message = 'No data yet' }) {
  return (
    <div className="empty">
      <div className="empty-ico">{icon}</div>
      <div className="empty-txt">{message}</div>
    </div>
  );
}