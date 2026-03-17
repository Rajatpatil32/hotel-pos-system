/**
 * CustomerRoomPage — Guest-facing room portal
 * URL: /room/:slug/:qrToken  or  /room/:qrToken (legacy)
 *
 * Flow:
 *  1. First scan  → fill name + email → receive PIN → verify → access services
 *  2. Rescan/refresh → enter original PIN → access services
 *  PIN is valid until room is checked out (staff action clears it).
 *
 * Tabs: 🍽️ Food Order | 🛎️ Requests | 📋 Track
 */
import { useState, useEffect, useCallback, useRef } from 'react';

const BASE = '/api';
async function pub(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

function getQRToken() {
  const parts = window.location.pathname.split('/').filter(Boolean);
  if (parts[0] === 'room') return parts.length >= 3 ? parts[2] : parts[1] || '';
  return new URLSearchParams(window.location.search).get('token') || '';
}

function getSlug() {
  const parts = window.location.pathname.split('/').filter(Boolean);
  if (parts[0] === 'room' && parts.length >= 3) return parts[1];
  return import.meta.env.VITE_HOTEL_SLUG || import.meta.env.REACT_APP_HOTEL_SLUG || 'hotel';
}

// Store session token in URL hash — survives refresh without localStorage
function getSessionToken() {
  const match = window.location.hash.match(/^#s=([a-f0-9-]{36})$/i);
  return match ? match[1] : null;
}
function setSessionTokenInHash(token) {
  if (token) window.location.hash = `#s=${token}`;
}

const INR = (v) => '₹' + (parseFloat(v) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const REQ_CATEGORIES = [
  { k: 'housekeeping', icon: '🧹', label: 'Housekeeping', desc: 'Cleaning, towels, linen' },
  { k: 'maintenance',  icon: '🔧', label: 'Maintenance',  desc: 'AC, plumbing, electrical' },
  { k: 'food',         icon: '🍽️', label: 'Food & Drink',  desc: 'Room service, beverages' },
  { k: 'amenities',    icon: '🛎️', label: 'Amenities',     desc: 'Extra pillows, toiletries' },
  { k: 'complaint',    icon: '⚠️', label: 'Complaint',     desc: 'Issue or feedback' },
  { k: 'general',      icon: '📋', label: 'General',       desc: 'Other requests' },
];
const REQ_PRIORITY = [
  { k: 'normal', label: 'Normal', color: '#a89070' },
  { k: 'high',   label: 'High',   color: '#e0a030' },
  { k: 'urgent', label: 'Urgent', color: '#e05555' },
];
const STATUS_META = {
  open:        { label: 'Pending',     color: '#e0a030', icon: '⏳' },
  in_progress: { label: 'In Progress', color: '#5b9cf6', icon: '🔄' },
  resolved:    { label: 'Resolved',    color: '#4caf82', icon: '✅' },
};
const ORDER_STATUS = {
  awaiting_payment: { label: 'Awaiting Payment', color: '#c06ef0', icon: '💳', pct: 5  },
  new:       { label: 'Order Received', color: '#e0a030', icon: '📥', pct: 20 },
  preparing: { label: 'Being Prepared', color: '#5b9cf6', icon: '👨‍🍳', pct: 55 },
  ready:     { label: 'Ready!',         color: '#4caf82', icon: '🔔', pct: 80 },
  delivered: { label: 'On the Way!',    color: '#00d4c8', icon: '🛎️', pct: 95 },
  completed: { label: 'Delivered ✓',   color: '#4caf82', icon: '✅', pct: 100 },
  cancelled: { label: 'Cancelled',      color: '#e05555', icon: '❌', pct: 0  },
};

function normalise(item) {
  return {
    ...item,
    price: parseFloat(item.price) || 0,
    gst_percentage: parseFloat(item.gst_percentage) || 0,
    stock_quantity: parseInt(item.stock_quantity, 10) || 0,
  };
}

export default function CustomerRoomPage() {
  const qrToken = getQRToken();

  const [view, setView] = useState('loading'); // loading|pin-request|pin-verify|pin-status|main|vacant|error
  const [sessionToken, setSessionToken] = useState(() => getSessionToken());
  const [roomInfo, setRoomInfo] = useState(null);
  const [guestName, setGuestName] = useState('');
  const [activeOrder, setActiveOrder] = useState(null);
  const [tab, setTab] = useState('food');

  // PIN form
  const [pinName,        setPinName]        = useState('');
  const [pinEmail,       setPinEmail]       = useState('');
  const [pinCode,        setPinCode]        = useState('');
  const [pinEmailMasked, setPinEmailMasked] = useState('');
  const [pinSending,     setPinSending]     = useState(false);
  const [pinVerifying,   setPinVerifying]   = useState(false);
  const [pinError,       setPinError]       = useState('');
  const [isResuming,     setIsResuming]     = useState(false);

  // ── On mount: check room status ───────────────────────────
  useEffect(() => {
    if (!qrToken) { setView('error'); return; }
    const token = getSessionToken();
    const param = token ? `?session_token=${encodeURIComponent(token)}` : '';
    pub('GET', `/public/room/${qrToken}/status${param}`)
      .then(r => {
        const d = r.data;
        if (d.status === 'vacant') {
          setView('vacant');
        } else if (d.status === 'session_active') {
          setSessionToken(d.session_token);
          setSessionTokenInHash(d.session_token);
          setGuestName(d.guest_name || '');
          setRoomInfo(d);
          if (d.active_order) setActiveOrder(d.active_order);
          setView('main');
        } else if (d.status === 'pin_required') {
          // Room occupied, session exists but token missing/wrong — ask original PIN
          setIsResuming(true);
          setRoomInfo(d);
          setView('pin-status');
        } else if (d.status === 'available') {
          // Occupied, no session yet — first scan
          setRoomInfo(d);
          setView('pin-request');
        }
      })
      .catch(() => setView('error'));
  }, []);

  // ── Request PIN (first scan) ──────────────────────────────
  async function handleRequestPin() {
    if (!pinName.trim()) { setPinError('Please enter your name'); return; }
    if (!pinEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(pinEmail)) {
      setPinError('Please enter a valid email address'); return;
    }
    setPinError(''); setPinSending(true);
    try {
      const r = await pub('POST', `/public/room/${qrToken}/request-pin`, {
        name: pinName.trim(), email: pinEmail.trim(),
      });
      setPinEmailMasked(r.email_masked);
      if (r._dev_pin) setPinCode(r._dev_pin);
      setIsResuming(!!r.resuming);
      setView('pin-verify');
    } catch(e) {
      setPinError(e.message || 'Failed to send PIN');
    } finally {
      setPinSending(false);
    }
  }

  // ── Verify PIN ────────────────────────────────────────────
  async function handleVerifyPin() {
    if (pinCode.length !== 6) return;
    setPinError(''); setPinVerifying(true);
    try {
      const r = await pub('POST', `/public/room/${qrToken}/verify-pin`, { pin: pinCode });
      const token = r.data.session_token;
      setSessionToken(token);
      setSessionTokenInHash(token);
      setGuestName(r.data.guest_name || pinName || '');
      // Fetch full room info with valid session
      const statusR = await pub('GET', `/public/room/${qrToken}/status?session_token=${encodeURIComponent(token)}`);
      setRoomInfo(statusR.data);
      if (statusR.data?.active_order) setActiveOrder(statusR.data.active_order);
      setView('main');
    } catch(e) {
      setPinError(e.message || 'PIN verification failed');
    } finally {
      setPinVerifying(false);
    }
  }

  // ── Loading ───────────────────────────────────────────────
  if (view === 'loading') return (
    <Page>
      <Center><Spinner /><div style={{ color: '#a89070', fontSize: 13, marginTop: 12 }}>Loading…</div></Center>
    </Page>
  );

  if (view === 'error') return (
    <Page><ErrCard msg="Unable to load room. Please scan the QR code again or contact the front desk." /></Page>
  );

  if (view === 'vacant') return (
    <Page>
      <div style={{ padding: '60px 20px', textAlign: 'center' }}>
        <div style={{ fontSize: 56, marginBottom: 16 }}>🏨</div>
        <div style={{ fontSize: 18, fontWeight: 800, color: '#a89070', marginBottom: 8 }}>Room Not Occupied</div>
        <div style={{ fontSize: 13, color: '#6b5c44', lineHeight: 1.7 }}>
          This room is currently not checked in. Please contact the front desk.
        </div>
      </div>
    </Page>
  );

  // ── PIN Request View (first scan) ─────────────────────────
  if (view === 'pin-request') return (
    <Page>
      <RoomHeader roomInfo={roomInfo} />
      <div style={{ padding: '24px 20px', maxWidth: 420, margin: '0 auto' }}>
        <div style={{ background: 'rgba(0,212,200,.06)', border: '1px solid rgba(0,212,200,.2)', borderRadius: 16, padding: '20px 18px', marginBottom: 22 }}>
          <div style={{ fontSize: 28, marginBottom: 10 }}>🔐</div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#00d4c8', marginBottom: 6 }}>Verify Your Identity</div>
          <div style={{ fontSize: 13, color: '#a89070', lineHeight: 1.7 }}>
            Enter your details and we'll send a PIN to your email to access room services.
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label style={styles.label}>Your Name *</label>
            <input style={styles.input} value={pinName} onChange={e => setPinName(e.target.value)}
              placeholder="e.g. Rahul Sharma" maxLength={60} autoFocus />
          </div>
          <div>
            <label style={styles.label}>Email Address *</label>
            <input style={styles.input} type="email" value={pinEmail} onChange={e => setPinEmail(e.target.value)}
              placeholder="your@email.com" maxLength={200} />
            <div style={{ fontSize: 10, color: '#6b5c44', marginTop: 5 }}>
              📧 Your PIN will be sent here — valid until checkout
            </div>
          </div>
        </div>
        <button disabled={pinSending} onClick={handleRequestPin}
          style={{ ...styles.btnPrimary, marginTop: 22, opacity: pinSending ? 0.7 : 1 }}>
          {pinSending ? 'Sending PIN…' : 'Send PIN to Email →'}
        </button>
        {pinError && <div style={{ ...styles.errBox, marginTop: 12 }}>{pinError}</div>}
      </div>
    </Page>
  );

  // ── PIN Status View (rescan — just enter original PIN) ────
  if (view === 'pin-status') return (
    <Page>
      <RoomHeader roomInfo={roomInfo} />
      <div style={{ padding: '24px 20px', maxWidth: 420, margin: '0 auto', textAlign: 'center' }}>
        <div style={{ fontSize: 56, marginBottom: 16 }}>🔐</div>
        <div style={{ fontSize: 22, fontWeight: 800, color: '#00d4c8', marginBottom: 8 }}>Enter Your PIN</div>
        <div style={{ fontSize: 13, color: '#a89070', marginBottom: 8, lineHeight: 1.7 }}>
          This room is currently occupied. Enter the PIN that was sent to your email to access room services.
        </div>
        <div style={{ fontSize: 11, color: '#6b5c44', marginBottom: 28, background: 'rgba(0,212,200,.06)', border: '1px solid rgba(0,212,200,.12)', borderRadius: 10, padding: '10px 14px' }}>
          🔒 Your PIN stays valid until checkout
        </div>
        <input
          style={{ ...styles.input, fontSize: 28, textAlign: 'center', letterSpacing: 12, padding: 16 }}
          value={pinCode} maxLength={6} autoFocus inputMode="numeric"
          onChange={e => { setPinCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setPinError(''); }}
          placeholder="Enter 6-digit PIN" />
        <button disabled={pinVerifying || pinCode.length !== 6} onClick={handleVerifyPin}
          style={{ ...styles.btnPrimary, marginTop: 18, opacity: (pinVerifying || pinCode.length !== 6) ? 0.5 : 1 }}>
          {pinVerifying ? 'Verifying…' : 'Access Room Services →'}
        </button>
        {pinError && (
          <div style={{ ...styles.errBox, marginTop: 16, textAlign: 'left' }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>❌ {pinError}</div>
            <div style={{ fontSize: 11 }}>Please check your email for the original PIN, or contact the front desk.</div>
          </div>
        )}
      </div>
    </Page>
  );

  // ── PIN Verify View (entered email, now enter PIN code) ───
  if (view === 'pin-verify') return (
    <Page>
      <RoomHeader roomInfo={roomInfo} />
      <div style={{ padding: '24px 20px', maxWidth: 420, margin: '0 auto', textAlign: 'center' }}>
        <div style={{ fontSize: 48, marginBottom: 16 }}>📧</div>
        <div style={{ fontSize: 20, fontWeight: 800, marginBottom: 8 }}>Check Your Email</div>
        <div style={{ fontSize: 13, color: '#a89070', marginBottom: 24 }}>
          We've sent a 6-digit PIN to <strong style={{ color: '#00d4c8' }}>{pinEmailMasked}</strong>
        </div>
        <input
          style={{ ...styles.input, fontSize: 28, textAlign: 'center', letterSpacing: 12, padding: 16 }}
          value={pinCode} maxLength={6} autoFocus inputMode="numeric"
          onChange={e => { setPinCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setPinError(''); }}
          placeholder="Enter 6-digit PIN" />
        <button disabled={pinVerifying || pinCode.length !== 6} onClick={handleVerifyPin}
          style={{ ...styles.btnPrimary, marginTop: 18, opacity: (pinVerifying || pinCode.length !== 6) ? 0.5 : 1 }}>
          {pinVerifying ? 'Verifying…' : 'Verify PIN →'}
        </button>
        <button onClick={() => { setView('pin-request'); setPinCode(''); setPinError(''); }}
          style={{ marginTop: 12, background: 'none', border: 'none', color: '#6b5c44', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' }}>
          Didn't receive? Go back and resend
        </button>
        {pinError && <div style={{ ...styles.errBox, marginTop: 12 }}>{pinError}</div>}
      </div>
    </Page>
  );

  // ── Main Room Portal (authenticated) ─────────────────────
  return (
    <Page>
      <div style={{ textAlign: 'center', padding: '24px 20px 14px', borderBottom: '1px solid rgba(255,248,230,.06)', background: 'rgba(0,212,200,.04)' }}>
        <div style={{ fontSize: 22, marginBottom: 4 }}>🏨</div>
        <div style={{ fontSize: 17, fontWeight: 800, color: '#00d4c8' }}>{roomInfo?.hotel_name || 'Hotel'}</div>
        <div style={{ fontSize: 12, color: '#a89070', marginTop: 3 }}>
          Room {roomInfo?.room_number}
          {roomInfo?.room_type && ` · ${roomInfo.room_type}`}
          {roomInfo?.floor && ` · Floor ${roomInfo.floor}`}
        </div>
        {guestName && <div style={{ fontSize: 12, color: '#00d4c8', marginTop: 4 }}>Welcome, {guestName}! 👋</div>}
      </div>

      <div style={{ display: 'flex', borderBottom: '1px solid rgba(255,248,230,.07)', background: 'rgba(20,17,12,.9)' }}>
        {[
          { k: 'food',     icon: '🍽️', label: 'Order Food' },
          { k: 'requests', icon: '🛎️', label: 'Requests'   },
          { k: 'track',    icon: '📋', label: 'My Track'   },
        ].map(t => (
          <button key={t.k} onClick={() => setTab(t.k)} style={{
            flex: 1, padding: '12px 4px', background: 'none', border: 'none', cursor: 'pointer',
            borderBottom: tab === t.k ? '2px solid #c9933a' : '2px solid transparent',
            color: tab === t.k ? '#00d4c8' : '#6b5c44',
            fontSize: 11, fontWeight: 700, fontFamily: 'inherit',
            display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3,
          }}>
            <span style={{ fontSize: 18 }}>{t.icon}</span>{t.label}
          </button>
        ))}
      </div>

      <div style={{ maxWidth: 500, margin: '0 auto', paddingBottom: 80 }}>
        {tab === 'food'     && <FoodOrderTab     qrToken={qrToken} roomInfo={roomInfo} guestName={guestName} sessionToken={sessionToken} initialOrder={activeOrder} />}
        {tab === 'requests' && <RequestsTab      qrToken={qrToken} roomInfo={roomInfo} guestName={guestName} sessionToken={sessionToken} />}
        {tab === 'track'    && <TrackTab         qrToken={qrToken} sessionToken={sessionToken} />}
      </div>
    </Page>
  );
}

// ── Room Header shown on PIN screens ──────────────────────
function RoomHeader({ roomInfo }) {
  if (!roomInfo) return null;
  return (
    <div style={{ textAlign: 'center', padding: '20px 20px 12px', borderBottom: '1px solid rgba(255,248,230,.06)', background: 'rgba(0,212,200,.04)' }}>
      <div style={{ fontSize: 16, fontWeight: 800, color: '#00d4c8' }}>{roomInfo?.hotel_name || 'Hotel'}</div>
      <div style={{ fontSize: 12, color: '#a89070', marginTop: 2 }}>Room {roomInfo?.room_number || ''}</div>
    </div>
  );
}

// ── Food Order Tab ─────────────────────────────────────────
function FoodOrderTab({ qrToken, roomInfo, guestName, sessionToken, initialOrder }) {
  const slug = getSlug();
  const [menu,       setMenu]       = useState([]);
  const [menuLoaded, setMenuLoaded] = useState(false);
  const [cart,       setCart]       = useState([]);
  const [catFilter,  setCatFilter]  = useState('');
  const [notes,      setNotes]      = useState('');
  const [placing,    setPlacing]    = useState(false);
  const [error,      setError]      = useState('');
  const [order,      setOrder]      = useState(initialOrder || null);
  const [view,       setView]       = useState(initialOrder ? 'status' : 'menu');
  const pollRef = useRef(null);

  useEffect(() => {
    const tokenParam = qrToken ? `?qr_token=${encodeURIComponent(qrToken)}` : '';
    pub('GET', `/public/${slug}/menu${tokenParam}`)
      .then(r => {
        setMenu((r.data || []).map(g => ({ ...g, items: (g.items || []).map(normalise) })));
        setMenuLoaded(true);
      })
      .catch(() => setMenuLoaded(true));
  }, [slug]);

  useEffect(() => {
    if (!order?.id || view !== 'status') return;
    pollRef.current = setInterval(async () => {
      try {
        const r = await pub('GET', `/public/orders/${order.id}/status`);
        setOrder(r.data);
        if (['completed', 'cancelled'].includes(r.data.status)) clearInterval(pollRef.current);
      } catch {}
    }, 5000);
    return () => clearInterval(pollRef.current);
  }, [order?.id, view]);

  function addToCart(item) {
    if (item.stock_quantity <= 0) return;
    setCart(prev => {
      const ex = prev.find(c => c.id === item.id);
      return ex ? prev.map(c => c.id === item.id ? { ...c, qty: c.qty + 1 } : c)
                : [...prev, { ...item, qty: 1 }];
    });
  }
  function setQty(id, qty) {
    if (qty <= 0) setCart(p => p.filter(c => c.id !== id));
    else setCart(p => p.map(c => c.id === id ? { ...c, qty } : c));
  }

  const cartCount = cart.reduce((s, i) => s + (i.qty || 0), 0);
  const subtotal  = cart.reduce((s, i) => s + (parseFloat(i.price) || 0) * (i.qty || 0), 0);
  const tax       = cart.reduce((s, i) => s + ((parseFloat(i.price) || 0) * (i.qty || 0) * (parseFloat(i.gst_percentage) || 0) / 100), 0);
  const total     = subtotal + tax;

  async function placeOrder() {
    if (!cart.length) return;
    setPlacing(true); setError('');
    try {
      const r = await pub('POST', `/public/${slug}/orders`, {
        order_type:    'room-service',
        qr_token:      qrToken,
        session_token: sessionToken || undefined,
        customer_name: guestName || 'Guest',
        notes: [
          guestName    ? `Guest: ${guestName}`                : '',
          roomInfo?.room_number ? `Room: ${roomInfo.room_number}` : '',
          notes.trim(),
        ].filter(Boolean).join(' | ') || undefined,
        items: cart.map(i => ({ menu_item_id: i.id, quantity: i.qty })),
      });
      setOrder(r.data);
      setCart([]);
      setView('status');
    } catch(e) { setError(e.message || 'Failed to place order'); }
    finally { setPlacing(false); }
  }

  // Status view
  if (view === 'status' && order) {
    const meta = ORDER_STATUS[order.status] || ORDER_STATUS.new;
    const safeTotal = parseFloat(order.total_amount) || 0;
    return (
      <div style={{ padding: 20 }}>
        <div style={{ textAlign: 'center', marginBottom: 20 }}>
          <div style={{ fontSize: 56, marginBottom: 12 }}>{meta.icon}</div>
          <div style={{ fontSize: 20, fontWeight: 800, color: meta.color }}>{meta.label}</div>
          <div style={{ fontSize: 12, color: '#a89070', marginTop: 4 }}>Order {order.order_number}</div>
          <div style={{ fontSize: 11, color: '#6b5c44', marginTop: 2 }}>
            🏨 Room {roomInfo?.room_number} · Delivery to room
          </div>
        </div>
        <div style={{ background: 'rgba(36,30,22,.8)', borderRadius: 10, height: 8, overflow: 'hidden', marginBottom: 20 }}>
          <div style={{ height: '100%', borderRadius: 10, background: `linear-gradient(90deg,#c9933a,${meta.color})`, width: `${meta.pct}%`, transition: 'width 1s ease' }} />
        </div>
        <div style={{ background: 'rgba(28,24,18,.95)', border: '1px solid rgba(255,248,230,.07)', borderRadius: 14, padding: 16, marginBottom: 16 }}>
          {(order.items || []).map((i, idx) => (
            <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid rgba(255,248,230,.05)', fontSize: 13, color: '#f5ede0' }}>
              <span>{i.item_name} <span style={{ color: '#6b5c44' }}>×{i.quantity}</span></span>
              <span style={{ color: '#00d4c8', fontWeight: 700 }}>{INR((parseFloat(i.subtotal) || 0) + (parseFloat(i.tax_amount) || 0))}</span>
            </div>
          ))}
          <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 900, fontSize: 15, marginTop: 10, color: '#00d4c8' }}>
            <span>Total</span><span>{INR(safeTotal)}</span>
          </div>
        </div>
        <button onClick={() => { setView('menu'); setOrder(null); }}
          style={{ width: '100%', padding: 12, borderRadius: 10, background: 'rgba(0,212,200,.15)', border: '1px solid rgba(0,212,200,.3)', color: '#00d4c8', fontWeight: 700, fontSize: 13, cursor: 'pointer', fontFamily: 'inherit' }}>
          + Order More Items
        </button>
        <div style={{ textAlign: 'center', fontSize: 10, color: '#6b5c44', marginTop: 12 }}>
          ⟳ Auto-refreshing every 5s · Bill added to your room charge
        </div>
      </div>
    );
  }

  // Cart view
  if (view === 'cart') return (
    <div style={{ padding: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
        <button onClick={() => setView('menu')} style={styles.backBtn}>← Menu</button>
        <span style={{ fontWeight: 700, color: '#f5ede0' }}>Your Cart ({cartCount})</span>
      </div>
      {cart.length === 0 ? (
        <div style={{ textAlign: 'center', padding: 40, color: '#6b5c44' }}>
          Cart is empty
          <br />
          <button onClick={() => setView('menu')} style={{ ...styles.btnPrimary, marginTop: 16 }}>Browse Menu</button>
        </div>
      ) : (
        <>
          {cart.map(item => (
            <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 12, background: 'rgba(28,24,18,.95)', border: '1px solid rgba(255,248,230,.07)', borderRadius: 12, padding: 12, marginBottom: 8 }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, fontSize: 13, color: '#f5ede0' }}>{item.name}</div>
                <div style={{ fontSize: 11, color: '#a89070' }}>{INR(item.price)} × {item.qty} = <strong style={{ color: '#00d4c8' }}>{INR((parseFloat(item.price) || 0) * (item.qty || 0))}</strong></div>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button onClick={() => setQty(item.id, item.qty - 1)} style={styles.qtyBtn}>−</button>
                <span style={{ fontWeight: 700, color: '#f5ede0', minWidth: 18, textAlign: 'center' }}>{item.qty}</span>
                <button onClick={() => setQty(item.id, item.qty + 1)} style={{ ...styles.qtyBtn, color: '#00d4c8', borderColor: 'rgba(0,212,200,.4)' }}>+</button>
              </div>
            </div>
          ))}
          <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2}
            placeholder="Special instructions (spice level, allergies…)"
            style={{ ...styles.input, resize: 'none', marginTop: 8, marginBottom: 12 }} />
          <div style={{ background: 'rgba(28,24,18,.95)', border: '1px solid rgba(255,248,230,.07)', borderRadius: 12, padding: 16, marginBottom: 14 }}>
            <Row label="Subtotal" value={INR(subtotal)} />
            <Row label="GST"      value={INR(tax)} />
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 900, fontSize: 17, borderTop: '1px solid rgba(255,248,230,.07)', paddingTop: 10, color: '#00d4c8' }}>
              <span>Total</span><span>{INR(total)}</span>
            </div>
          </div>
          {/* Delivery info pill */}
          <div style={{ background: 'rgba(0,212,200,.06)', border: '1px solid rgba(0,212,200,.2)', borderRadius: 10, padding: '10px 14px', marginBottom: 14, fontSize: 12, color: '#a89070' }}>
            🏨 Delivering to Room {roomInfo?.room_number} · {guestName || 'Guest'}
          </div>
          {error && <div style={{ ...styles.errBox, marginBottom: 12 }}>{error}</div>}
          <button onClick={placeOrder} disabled={placing} style={{ ...styles.btnPrimary, opacity: placing ? 0.7 : 1 }}>
            {placing ? '⏳ Placing…' : `Place Order — ${INR(total)}`}
          </button>
          <div style={{ textAlign: 'center', fontSize: 10, color: '#6b5c44', marginTop: 8 }}>Charged to your room bill at checkout</div>
        </>
      )}
    </div>
  );

  // Menu view
  return (
    <div>
      {!menuLoaded && <div style={{ textAlign: 'center', padding: 40, color: '#a89070' }}><Spinner /></div>}
      {menuLoaded && menu.length === 0 && <div style={{ textAlign: 'center', padding: 40, color: '#6b5c44' }}>Menu not available</div>}
      {menuLoaded && menu.length > 0 && (
        <>
          <div style={{ display: 'flex', gap: 7, padding: '10px 16px', overflowX: 'auto', borderBottom: '1px solid rgba(255,248,230,.05)' }}>
            <button onClick={() => setCatFilter('')} style={{ ...styles.catPill, ...(catFilter === '' ? styles.catPillActive : {}) }}>All</button>
            {menu.map(g => (
              <button key={g.id} onClick={() => setCatFilter(g.id)} style={{ ...styles.catPill, ...(catFilter === g.id ? styles.catPillActive : {}) }}>{g.name}</button>
            ))}
          </div>
          <div style={{ padding: '12px 16px' }}>
            {(catFilter ? menu.filter(g => g.id === catFilter) : menu).map(group => (
              <div key={group.id}>
                {!catFilter && <div style={{ fontSize: 12, fontWeight: 700, color: '#6b5c44', textTransform: 'uppercase', letterSpacing: 1.5, margin: '14px 0 8px' }}>{group.name}</div>}
                {group.items.filter(i => i.stock_quantity > 0).map(item => {
                  const qty = cart.find(c => c.id === item.id)?.qty || 0;
                  return (
                    <div key={item.id} onClick={() => !qty && addToCart(item)}
                      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'rgba(28,24,18,.95)', border: '1px solid rgba(255,248,230,.07)', borderRadius: 12, padding: '12px 14px', marginBottom: 8, cursor: qty > 0 ? 'default' : 'pointer' }}>
                      <div style={{ flex: 1, minWidth: 0, marginRight: 12 }}>
                        <div style={{ fontWeight: 700, fontSize: 13, color: '#f5ede0' }}>{item.name}</div>
                        {item.description && <div style={{ fontSize: 11, color: '#6b5c44', marginTop: 2 }}>{item.description}</div>}
                      </div>
                      <div style={{ textAlign: 'right', flexShrink: 0 }}>
                        <div style={{ fontWeight: 700, color: '#00d4c8', fontSize: 14 }}>{INR(item.price)}</div>
                        {qty > 0 ? (
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6, justifyContent: 'flex-end' }}>
                            <button onClick={e => { e.stopPropagation(); setQty(item.id, qty - 1); }} style={styles.qtyBtn}>−</button>
                            <span style={{ fontWeight: 700, color: '#f5ede0', minWidth: 16, textAlign: 'center' }}>{qty}</span>
                            <button onClick={e => { e.stopPropagation(); setQty(item.id, qty + 1); }} style={{ ...styles.qtyBtn, color: '#00d4c8', borderColor: 'rgba(0,212,200,.4)' }}>+</button>
                          </div>
                        ) : (
                          <div style={{ marginTop: 6, fontSize: 11, fontWeight: 700, color: '#00d4c8', background: 'rgba(0,212,200,.15)', border: '1px solid rgba(0,212,200,.3)', borderRadius: 99, padding: '3px 10px' }}>+ Add</div>
                        )}
                      </div>
                    </div>
                  );
                })}
                {group.items.filter(i => i.stock_quantity <= 0).map(item => (
                  <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between', background: 'rgba(28,24,18,.5)', border: '1px solid rgba(255,248,230,.04)', borderRadius: 12, padding: '12px 14px', marginBottom: 8, opacity: 0.4, cursor: 'not-allowed' }}>
                    <div style={{ fontSize: 13, color: '#f5ede0' }}>{item.name}</div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ color: '#00d4c8', fontSize: 13 }}>{INR(item.price)}</div>
                      <div style={{ fontSize: 10, color: '#e05555', marginTop: 2 }}>Out of stock</div>
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </>
      )}
      {cartCount > 0 && (
        <button onClick={() => setView('cart')} style={{ position: 'fixed', bottom: 24, right: 20, width: 60, height: 60, borderRadius: '50%', background: '#00d4c8', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 20px rgba(0,212,200,.5)', zIndex: 100 }}>
          <span style={{ fontSize: 24 }}>🛒</span>
          <span style={{ position: 'absolute', top: 4, right: 4, background: '#e05555', color: '#fff', borderRadius: '50%', width: 20, height: 20, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 900 }}>{cartCount}</span>
        </button>
      )}
    </div>
  );
}

// ── Service Requests Tab ───────────────────────────────────
function RequestsTab({ qrToken, roomInfo, guestName, sessionToken }) {
  const [form, setForm]         = useState({ category: 'general', priority: 'normal', title: '', description: '' });
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone]         = useState(false);
  const [err,  setErr]          = useState('');

  async function submit() {
    if (!form.title.trim()) { setErr('Please describe your request.'); return; }
    setErr(''); setSubmitting(true);
    try {
      await pub('POST', `/public/room/${qrToken}/requests`, {
        ...form,
        title:         form.title.trim(),
        customer_name: guestName || 'Guest',
        session_token: sessionToken || undefined,
      });
      setDone(true);
    } catch(e) { setErr(e.message || 'Failed to submit. Try again.'); }
    finally { setSubmitting(false); }
  }

  if (done) return (
    <div style={{ padding: 24, textAlign: 'center' }}>
      <div style={{ fontSize: 48, marginBottom: 12 }}>✅</div>
      <div style={{ fontSize: 18, fontWeight: 800, color: '#4caf82', marginBottom: 8 }}>Request Submitted!</div>
      <div style={{ fontSize: 13, color: '#a89070', lineHeight: 1.7 }}>Our team will attend to you shortly.</div>
      <button onClick={() => { setDone(false); setForm(f => ({ ...f, title: '', description: '' })); }}
        style={{ ...styles.btnPrimary, marginTop: 20 }}>+ Another Request</button>
    </div>
  );

  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <label style={styles.label}>Category</label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {REQ_CATEGORIES.map(c => (
            <button key={c.k} onClick={() => setForm(f => ({ ...f, category: c.k }))}
              style={{ padding: '10px 8px', borderRadius: 10, cursor: 'pointer', fontFamily: 'inherit', background: form.category === c.k ? 'rgba(0,212,200,.2)' : 'rgba(36,30,22,.8)', border: form.category === c.k ? '1px solid rgba(0,212,200,.5)' : '1px solid rgba(255,248,230,.07)', color: form.category === c.k ? '#00d4c8' : '#a89070', textAlign: 'center' }}>
              <div style={{ fontSize: 18 }}>{c.icon}</div>
              <div style={{ fontSize: 11, fontWeight: 700 }}>{c.label}</div>
            </button>
          ))}
        </div>
      </div>
      <div>
        <label style={styles.label}>Priority</label>
        <div style={{ display: 'flex', gap: 8 }}>
          {REQ_PRIORITY.map(p => (
            <button key={p.k} onClick={() => setForm(f => ({ ...f, priority: p.k }))}
              style={{ flex: 1, padding: '8px', borderRadius: 8, fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', border: '1px solid', background: form.priority === p.k ? p.color + '22' : 'transparent', borderColor: form.priority === p.k ? p.color : 'rgba(255,248,230,.07)', color: form.priority === p.k ? p.color : '#6b5c44' }}>
              {p.label}
            </button>
          ))}
        </div>
      </div>
      <div>
        <label style={styles.label}>What do you need? *</label>
        <input style={styles.input} value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} placeholder="e.g. Extra towels, AC not cooling" maxLength={200} />
      </div>
      <div>
        <label style={styles.label}>Details (optional)</label>
        <textarea style={{ ...styles.input, resize: 'vertical', minHeight: 70 }} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} maxLength={600} />
      </div>
      {err && <div style={styles.errBox}>{err}</div>}
      <button onClick={submit} disabled={submitting || !form.title.trim()}
        style={{ ...styles.btnPrimary, opacity: (submitting || !form.title.trim()) ? 0.5 : 1 }}>
        {submitting ? '⏳ Submitting…' : '🛎️ Submit Request'}
      </button>
    </div>
  );
}

// ── Track Tab (service requests + food order history) ──────
function TrackTab({ qrToken, sessionToken }) {
  const [requests, setRequests] = useState([]);
  const [orders,   setOrders]   = useState([]);
  const [loading,  setLoading]  = useState(true);
  const [section,  setSection]  = useState('requests');

  const load = useCallback(async () => {
    setLoading(true);
    const param = sessionToken ? `?session_token=${encodeURIComponent(sessionToken)}` : '';
    const [reqR, ordR] = await Promise.allSettled([
      pub('GET', `/public/room/${qrToken}/requests${param}`),
      pub('GET', `/public/room/${qrToken}/orders${param}`),
    ]);
    if (reqR.status === 'fulfilled') setRequests(reqR.value.data || []);
    if (ordR.status === 'fulfilled') setOrders(ordR.value.data || []);
    setLoading(false);
  }, [qrToken, sessionToken]);

  useEffect(() => { load(); }, [load]);

  return (
    <div style={{ padding: 16 }}>
      {/* Section switcher */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <div style={{ display: 'flex', gap: 8 }}>
          {[
            { k: 'requests', label: '🛎️ Requests' },
            { k: 'orders',   label: '🍽️ Orders'   },
          ].map(s => (
            <button key={s.k} onClick={() => setSection(s.k)}
              style={{ ...styles.backBtn, color: section === s.k ? '#00d4c8' : '#6b5c44', borderColor: section === s.k ? 'rgba(0,212,200,.4)' : 'rgba(255,248,230,.08)' }}>
              {s.label}
            </button>
          ))}
        </div>
        <button onClick={load} style={styles.backBtn}>↻</button>
      </div>

      {loading && <Center><Spinner /></Center>}

      {/* Requests list */}
      {!loading && section === 'requests' && (
        requests.length === 0
          ? <div style={{ textAlign: 'center', padding: 40, color: '#6b5c44' }}>No requests yet.</div>
          : requests.map(req => {
              const cat = REQ_CATEGORIES.find(c => c.k === req.category) || REQ_CATEGORIES[5];
              const st  = STATUS_META[req.status] || STATUS_META.open;
              const pri = REQ_PRIORITY.find(p => p.k === req.priority) || REQ_PRIORITY[0];
              return (
                <div key={req.id} style={{ background: 'rgba(28,24,18,.95)', borderRadius: 12, border: '1px solid rgba(255,248,230,.07)', borderLeft: `3px solid ${st.color}`, padding: 14, marginBottom: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <span style={{ fontSize: 18 }}>{cat.icon}</span>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 13, color: '#f5ede0' }}>{req.title}</div>
                        <div style={{ fontSize: 10, color: '#6b5c44' }}>{cat.label}</div>
                      </div>
                    </div>
                    <span style={{ background: `${st.color}22`, color: st.color, fontSize: 10, fontWeight: 800, padding: '3px 9px', borderRadius: 99 }}>{st.icon} {st.label}</span>
                  </div>
                  {req.description && <div style={{ fontSize: 11, color: '#6b5c44', marginBottom: 6 }}>{req.description}</div>}
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10 }}>
                    <span style={{ color: pri.color, fontWeight: 700 }}>{pri.label} priority</span>
                    <span style={{ color: '#6b5c44' }}>{new Date(req.created_at).toLocaleString('en-IN', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}</span>
                  </div>
                </div>
              );
            })
      )}

      {/* Orders list */}
      {!loading && section === 'orders' && (
        orders.length === 0
          ? <div style={{ textAlign: 'center', padding: 40, color: '#6b5c44' }}>No food orders yet.</div>
          : orders.map(ord => {
              const meta = ORDER_STATUS[ord.status] || ORDER_STATUS.new;
              return (
                <div key={ord.id} style={{ background: 'rgba(28,24,18,.95)', borderRadius: 12, border: '1px solid rgba(255,248,230,.07)', borderLeft: `3px solid ${meta.color}`, padding: 14, marginBottom: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13, color: '#f5ede0' }}>Order #{ord.order_number}</div>
                      <div style={{ fontSize: 10, color: '#6b5c44' }}>{new Date(ord.created_at).toLocaleString('en-IN', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}</div>
                    </div>
                    <span style={{ background: `${meta.color}22`, color: meta.color, fontSize: 10, fontWeight: 800, padding: '3px 9px', borderRadius: 99 }}>{meta.icon} {meta.label}</span>
                  </div>
                  {(ord.items || []).map((i, idx) => (
                    <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#a89070', padding: '3px 0' }}>
                      <span>{i.item_name} ×{i.quantity}</span>
                      <span>{INR((parseFloat(i.subtotal) || 0) + (parseFloat(i.tax_amount) || 0))}</span>
                    </div>
                  ))}
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 900, fontSize: 14, marginTop: 8, paddingTop: 8, borderTop: '1px solid rgba(255,248,230,.06)', color: '#00d4c8' }}>
                    <span>Total</span><span>{INR(parseFloat(ord.total_amount) || 0)}</span>
                  </div>
                </div>
              );
            })
      )}
    </div>
  );
}

// ── Helpers ────────────────────────────────────────────────
function Row({ label, value }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#a89070', marginBottom: 4 }}>
      <span>{label}</span><span>{value}</span>
    </div>
  );
}
function Page({ children }) {
  return <div style={{ minHeight: '100vh', background: 'linear-gradient(135deg,#0d0b08,#1a1410,#0d0b08)', color: '#f5ede0', fontFamily: '-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif', overflowY: 'auto' }}>{children}</div>;
}
function Center({ children }) {
  return <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '60px 20px' }}>{children}</div>;
}
function Spinner() {
  return <div style={{ width: 28, height: 28, borderRadius: '50%', border: '3px solid rgba(0,212,200,.2)', borderTop: '3px solid #c9933a', animation: 'spin .6s linear infinite' }} />;
}
function ErrCard({ msg }) {
  return (
    <div style={{ background: 'rgba(28,24,18,.95)', border: '1px solid rgba(255,248,230,.07)', borderRadius: 16, padding: 24, maxWidth: 400, margin: '40px auto', textAlign: 'center' }}>
      <div style={{ fontSize: 36, marginBottom: 12 }}>❌</div>
      <div style={{ fontSize: 14, color: '#e05555', marginBottom: 8 }}>Unable to Load Room</div>
      <div style={{ fontSize: 12, color: '#a89070', lineHeight: 1.6 }}>{msg}</div>
    </div>
  );
}

const styles = {
  backBtn:       { background: 'rgba(255,248,230,.06)', border: '1px solid rgba(255,248,230,.08)', borderRadius: 8, padding: '6px 12px', color: '#a89070', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' },
  label:         { display: 'block', fontSize: 10, fontWeight: 700, color: '#6b5c44', textTransform: 'uppercase', letterSpacing: .8, marginBottom: 5 },
  input:         { width: '100%', padding: '11px 14px', borderRadius: 10, fontSize: 13, background: 'rgba(36,30,22,1)', border: '1px solid rgba(255,248,230,.08)', color: '#f5ede0', fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box' },
  btnPrimary:    { width: '100%', padding: 14, borderRadius: 12, fontSize: 14, fontWeight: 700, background: '#00d4c8', color: '#1a0e00', border: 'none', cursor: 'pointer', fontFamily: 'inherit' },
  qtyBtn:        { width: 28, height: 28, borderRadius: '50%', background: 'rgba(36,30,22,.8)', border: '1px solid rgba(255,248,230,.08)', color: '#a89070', cursor: 'pointer', fontSize: 16, display: 'flex', alignItems: 'center', justifyContent: 'center' },
  catPill:       { padding: '5px 12px', borderRadius: 99, fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', background: 'rgba(36,30,22,.8)', border: '1px solid rgba(255,248,230,.08)', color: '#a89070', whiteSpace: 'nowrap' },
  catPillActive: { background: 'rgba(0,212,200,.2)', border: '1px solid rgba(0,212,200,.5)', color: '#00d4c8' },
  errBox:        { background: 'rgba(255,94,122,.1)', border: '1px solid rgba(255,94,122,.3)', borderRadius: 10, padding: 12, fontSize: 12, color: '#e05555' },
};