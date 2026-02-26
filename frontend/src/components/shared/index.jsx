import { useState, useEffect } from 'react';

export const INR = (n) =>
  '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 });

export function Spinner({ size = 18 }) {
  return (
    <div style={{
      width: size, height: size,
      border: `2px solid rgba(255,255,255,.15)`,
      borderTop: `2px solid var(--gold)`,
      borderRadius: '50%',
      animation: 'spin .6s linear infinite',
      display: 'inline-block',
    }} />
  );
}

export function Modal({ title, subtitle, onClose, children, maxWidth = 480, fullMobile = false }) {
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
