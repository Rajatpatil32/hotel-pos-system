import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { INR } from '../../components/shared';

const BASE = '/api';

async function publicReq(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Error ${res.status}`);
    err.details = data.details;
    throw err;
  }
  return data;
}

// ── Parse QR URL params ─────────────────────────────────────
function useQRParams() {
  const params = new URLSearchParams(window.location.search);
  const pathParts = window.location.pathname.split('/').filter(Boolean);

  const qrToken = (pathParts[0] === 'qr' && pathParts[2]) ? pathParts[2] : null;
  const tableNumber = params.get('table');
  const roomNumber = params.get('room');

  const orderType = roomNumber ? 'room-service'
    : (tableNumber || qrToken) ? 'dine-in'
      : 'takeaway';

  return { tableNumber, roomNumber, qrToken, orderType };
}

function normaliseItem(item) {
  return {
    ...item,
    price: parseFloat(item.price) || 0,
    gst_percentage: parseFloat(item.gst_percentage) || 0,
    stock_quantity: parseInt(item.stock_quantity, 10) || 0,
  };
}

const STATUS_META = {
  awaiting_payment: { label: 'Awaiting Payment', color: '#c06ef0', icon: '💳', pct: 5 },
  new: { label: 'Order Received', color: '#e0a030', icon: '📥', pct: 20 },
  preparing: { label: 'Being Prepared', color: '#3B82F6', icon: '👨‍🍳', pct: 55 },
  ready: { label: 'Ready to Serve', color: '#059669', icon: '🔔', pct: 80 },
  delivered: { label: 'On the Way!', color: '#7fffd4', icon: '🛎️', pct: 95 },
  completed: { label: 'Delivered ✓', color: '#059669', icon: '✅', pct: 100 },
  cancelled: { label: 'Cancelled', color: '#DC2626', icon: '❌', pct: 0 },
};

function getSlug() {
  const pathParts = window.location.pathname.split('/').filter(Boolean);
  // 1. URL path: /qr/{slug}/{token}
  if (pathParts[0] === 'qr' && pathParts[1]) return pathParts[1];
  // 2. Query param: ?hotel=slug
  const qp = new URLSearchParams(window.location.search).get('hotel');
  if (qp) return qp;
  // 3. Env fallback (single-tenant deploys)
  return import.meta.env.VITE_HOTEL_SLUG || import.meta.env.REACT_APP_HOTEL_SLUG || 'hotel';
}

// ── URL hash session token (no localStorage/sessionStorage) ──
function getSessionToken() {
  const hash = window.location.hash;
  if (!hash) return null;
  const match = hash.match(/^#s=([a-f0-9-]{36})$/i);
  return match ? match[1] : null;
}

function setSessionTokenInHash(token) {
  if (token) window.location.hash = `#s=${token}`;
}

// ── In-page toast notification (no alert(), no external toast dep) ──
function useToast() {
  const [toasts, setToasts] = useState([]);

  const showToast = useCallback((message, type = 'info') => {
    const id = Date.now() + Math.random();
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 3500);
  }, []);

  const ToastContainer = () => (
    <div style={{
      position: 'fixed', bottom: 90, left: '50%', transform: 'translateX(-50%)',
      zIndex: 9999, display: 'flex', flexDirection: 'column', gap: 8,
      pointerEvents: 'none', width: 'min(90vw, 360px)',
    }}>
      {toasts.map(t => (
        <div key={t.id} style={{
          padding: '10px 16px', borderRadius: 12, fontSize: 13, fontWeight: 600,
          display: 'flex', alignItems: 'center', gap: 8,
          background: t.type === 'error' ? 'rgba(220,38,38,.95)' :
                      t.type === 'success' ? 'rgba(5,150,105,.95)' : 'rgba(10,18,37,.95)',
          border: t.type === 'error' ? '1px solid rgba(255,100,100,.4)' :
                  t.type === 'success' ? '1px solid rgba(5,150,105,.35)' : '1px solid rgba(0,87,255,.25)',
          color: '#fff', boxShadow: '0 4px 20px rgba(10,18,37,.35)',
          animation: 'slideUp .2s ease',
        }}>
          <span>{t.type === 'error' ? '⚠️' : t.type === 'success' ? '✅' : 'ℹ️'}</span>
          <span>{t.message}</span>
        </div>
      ))}
    </div>
  );

  return { showToast, ToastContainer };
}

export default function CustomerMenuPage() {
  const qr = useQRParams();
  const { showToast, ToastContainer } = useToast();

  const [menu, setMenu] = useState([]);
  const [menuLoaded, setMenuLoaded] = useState(false);
  const [sessionLoaded, setSessionLoaded] = useState(false);
  const [cart, setCart] = useState([]);
  const [catFilter, setCatFilter] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [placing, setPlacing] = useState(false);
  const [notes, setNotes] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const pollRef = useRef(null);
  const prevStatusRef = useRef(null);

  const [customer, setCustomer] = useState({ name: '', phone: '' });
  const [phoneError, setPhoneError] = useState('');
  const [detailsOk, setDetailsOk] = useState(false);
  const [order, setOrder] = useState(null);
  const [view, setView] = useState('loading');
  const [nextView, setNextView] = useState('details');

  // ── PIN session state ────────────────────────────────────
  const [sessionToken, setSessionToken] = useState(() => getSessionToken());
  const [pinEmail, setPinEmail] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [pinSending, setPinSending] = useState(false);
  const [pinVerifying, setPinVerifying] = useState(false);
  const [pinEmailMasked, setPinEmailMasked] = useState('');
  const [tableLocked, setTableLocked] = useState(false);
  const [lockMessage, setLockMessage] = useState('');

  // ── Browser push notification helper ───────────────────────
  function requestNotificationPermission() {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
  }

  function sendBrowserNotification(title, body) {
    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification(title, { body, icon: '/favicon.ico' });
      } catch {}
    }
  }

  // ── Load server session on mount ───────────────────────────
  useEffect(() => {
    requestNotificationPermission();

    if (!qr.qrToken) {
      setSessionLoaded(true);
      setNextView('details');
      setView('welcome');
      return;
    }

    const slug = getSlug();
    const token = getSessionToken();
    const sessionParam = token ? `?session_token=${encodeURIComponent(token)}` : '';

    // Try new PIN-based table status endpoint first
    publicReq('GET', `/public/${slug}/table/${qr.qrToken}${sessionParam}`)
      .then(r => {
        const data = r.data;

        if (data.status === 'locked') {
          setTableLocked(true);
          setLockMessage(data.message || 'This table is already booked.');
          setSessionLoaded(true);
          setView('locked');
        } else if (data.status === 'pin_required') {
          // Table is occupied — guest rescanned or refreshed without their session token.
          // They must enter the original PIN they received by email.
          setNextView('pin-status');
          setView('welcome');
        } else if (data.status === 'session_active') {
          setSessionToken(data.session_token);
          setSessionTokenInHash(data.session_token);
          setCustomer({ name: data.customer?.name || 'Guest', phone: '' });
          setDetailsOk(true);
          if (data.order) {
            setOrder(data.order);
            prevStatusRef.current = data.order.status;
            setNextView('status');
          } else {
            setNextView('menu');
          }
          setView('welcome');
        } else if (data.status === 'available') {
          setNextView('pin-request');
          setView('welcome');
        } else {
          setNextView('details');
          setView('welcome');
        }
      })
      .catch(() => {
        // Fallback to old getQRSession for backward compatibility (non-table QRs, rooms, etc.)
        publicReq('GET', `/public/qr/${qr.qrToken}/session`)
          .then(r => {
            const { order: activeOrder, customer: savedCustomer, entity_type } = r.data || {};
            if (savedCustomer?.name) {
              setCustomer(savedCustomer);
              setDetailsOk(true);
            }
            if (activeOrder?.id) {
              setDetailsOk(true);
              if (savedCustomer?.name) {
                setCustomer(savedCustomer);
              } else {
                setCustomer(c => c.name ? c : { name: 'Guest', phone: '' });
              }
              setOrder(activeOrder);
              prevStatusRef.current = activeOrder.status;
              setNextView('status');
              setView('welcome');
            } else if (savedCustomer?.name) {
              setNextView('menu');
              setView('welcome');
            } else if (entity_type === 'room') {
              setNextView('menu');
              setView('welcome');
            } else {
              setNextView('details');
              setView('welcome');
            }
          })
          .catch(() => { setNextView('details'); setView('welcome'); });
      })
      .finally(() => { setSessionLoaded(true); });
  }, []);

  // ── Load public menu ────────────────────────────────────────
  useEffect(() => {
    const slug = getSlug();
    const tokenParam = qr.qrToken ? `?qr_token=${encodeURIComponent(qr.qrToken)}` : '';
    publicReq('GET', `/public/${slug}/menu${tokenParam}`)
      .then(r => {
        const groups = (r.data || []).map(g => ({
          ...g,
          items: (g.items || []).map(normaliseItem),
        }));
        setMenu(groups);
        setMenuLoaded(true);
      })
      .catch(e => { setError(e.message); setMenuLoaded(true); });
  }, []);

  // ── Live order status polling with smart notifications ──────
  const pollStatus = useCallback(async () => {
    if (!order?.id) return;
    try {
      const r = await publicReq('GET', `/public/orders/${order.id}/status`);
      const newOrder = r.data;

      // Detect status change and notify
      if (prevStatusRef.current && newOrder.status !== prevStatusRef.current) {
        const meta = STATUS_META[newOrder.status];
        if (meta) {
          showToast(`Order ${meta.icon} ${meta.label}`, 'info');
          sendBrowserNotification(
            `Order Update — ${meta.icon} ${meta.label}`,
            `Your order #${newOrder.order_number} is now: ${meta.label}`
          );
        }
        prevStatusRef.current = newOrder.status;
      }

      setOrder(newOrder);
      if (['completed', 'cancelled'].includes(newOrder.status)) {
        clearInterval(pollRef.current);
      }
    } catch { }
  }, [order?.id, showToast]);

  useEffect(() => {
    if (order?.id && view === 'status') {
      pollRef.current = setInterval(pollStatus, 5000);
      return () => clearInterval(pollRef.current);
    }
  }, [order?.id, view, pollStatus]);

  // ── Cart helpers ────────────────────────────────────────────
  function addToCart(item) {
    setCart(prev => {
      const existing = prev.find(c => c.id === item.id);
      if (existing) {
        if (existing.qty >= item.stock_quantity) {
          showToast(`Only ${item.stock_quantity} available`, 'error');
          return prev;
        }
        return prev.map(c => c.id === item.id ? { ...c, qty: c.qty + 1 } : c);
      }
      return [...prev, { ...item, qty: 1 }];
    });
  }

  function setQty(id, qty) {
    const item = menu.flatMap(g => g.items).find(i => i.id === id);
    if (!item) return;
    if (qty > item.stock_quantity) {
      qty = item.stock_quantity;
      showToast(`Only ${item.stock_quantity} available`, 'error');
    }
    setCart(prev => {
      if (qty <= 0) return prev.filter(c => c.id !== id);
      const exists = prev.find(c => c.id === id);
      if (!exists) return prev;
      return prev.map(c => c.id === id ? { ...c, qty } : c);
    });
  }

  function validatePhone(phone) {
    if (!phone) return 'Phone number is required';
    if (!/^[6-9]\d{9}$/.test(phone)) return 'Enter valid 10-digit mobile number';
    return '';
  }

  const cartCount = cart.reduce((s, i) => s + i.qty, 0);
  const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
  const tax = cart.reduce((s, i) => s + (i.price * i.qty * i.gst_percentage / 100), 0);
  const total = subtotal + tax;

  // ── Place order ─────────────────────────────────────────────
  async function placeOrder() {
    const phoneErr = validatePhone(customer.phone);
    if (phoneErr) {
      setPhoneError(phoneErr);
      showToast(phoneErr, 'error');
      return;
    }
    if (!cart.length) return;
    setPlacing(true);
    setError('');

    try {
      const slug = getSlug();
      const payload = {
        order_type: qr.orderType,
        qr_token: qr.qrToken || undefined,
        table_number: qr.tableNumber || undefined,
        room_number: qr.roomNumber || undefined,
        session_token: sessionToken || undefined,
        customer_name: customer.name || undefined,
        customer_phone: customer.phone || undefined,
        notes: [
          customer.name ? `Customer: ${customer.name}` : '',
          customer.phone ? `Phone: ${customer.phone}` : '',
          notes.trim() ? notes.trim() : '',
        ].filter(Boolean).join(' | ') || undefined,
        items: cart.map(i => ({ menu_item_id: i.id, quantity: i.qty })),
      };

      const r = await publicReq('POST', `/public/${slug}/orders`, payload);
      setOrder(r.data);
      prevStatusRef.current = r.data.status;
      setCart([]);
      setNotes('');
      setView('status');
      showToast('Order placed successfully! 🎉', 'success');
      sendBrowserNotification('Order Placed! 🎉', `Your order #${r.data.order_number} has been received.`);
    } catch (e) {
      setError(e.message || 'Failed to place order. Please try again.');
      showToast(e.message || 'Failed to place order', 'error');
    } finally {
      setPlacing(false);
    }
  }

  // ── PIN request handler ─────────────────────────────────────
  async function handleRequestPin() {
    if (!customer.name.trim()) { setError('Please enter your name'); return; }
    if (!pinEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(pinEmail)) {
      setError('Please enter a valid email address'); return;
    }
    setError('');
    setPinSending(true);
    try {
      const slug = getSlug();
      const r = await publicReq('POST', `/public/${slug}/table/${qr.qrToken}/request-pin`, {
        name: customer.name.trim(),
        email: pinEmail.trim(),
        phone: customer.phone || undefined,
      });
      setPinEmailMasked(r.email_masked);
      if (r._dev_pin) setPinCode(r._dev_pin);
      setView('pin-verify');
      showToast('PIN sent to your email!', 'success');
    } catch (e) {
      setError(e.message || 'Failed to send PIN');
      if (e.message?.includes('already booked')) {
        setTableLocked(true);
        setLockMessage(e.message);
        setView('locked');
      }
    } finally {
      setPinSending(false);
    }
  }

  // ── PIN verify handler ──────────────────────────────────────
  async function handleVerifyPin() {
    if (pinCode.length !== 6) return;
    setError('');
    setPinVerifying(true);
    try {
      const slug = getSlug();
      const r = await publicReq('POST', `/public/${slug}/table/${qr.qrToken}/verify-pin`, {
        pin: pinCode,
      });
      const token = r.data.session_token;
      setSessionToken(token);
      setSessionTokenInHash(token);
      setCustomer(c => ({ ...c, name: r.data.customer_name || c.name }));
      setDetailsOk(true);

      if (r.data.resuming) {
        // Returning guest — fetch their active order then show status
        try {
          const statusR = await publicReq('GET', `/public/${slug}/table/${qr.qrToken}?session_token=${encodeURIComponent(token)}`);
          // statusR.data is the response wrapper, statusR.data.data has the actual table data
          const tableData = statusR.data;
          if (tableData?.order) {
            setOrder(tableData.order);
            prevStatusRef.current = tableData.order.status;
          }
        } catch {}
        setView('status');
        showToast('Welcome back! Here is your order status.', 'success');
      } else {
        setView('menu');
        showToast('Session started! Browse the menu.', 'success');
      }
    } catch (e) {
      setError(e.message || 'PIN verification failed');
    } finally {
      setPinVerifying(false);
    }
  }

  // ── Cancel order ────────────────────────────────────────────
  async function cancelOrder() {
    if (!order?.id || cancelling) return;
    setCancelling(true);
    try {
      await publicReq('PATCH', `/public/orders/${order.id}/cancel`, {});
      const r = await publicReq('GET', `/public/orders/${order.id}/status`);
      setOrder(r.data);
      showToast('Order cancelled', 'info');
    } catch (e) {
      showToast(e.message || 'Could not cancel. Please ask staff.', 'error');
    } finally {
      setCancelling(false);
    }
  }

  const allItems = menu.flatMap(g => g.items || []);
  const filteredItems = allItems.filter(i => {
    const matchCat = !catFilter || i.category_id === catFilter;
    const matchSearch = !search || i.name.toLowerCase().includes(search.toLowerCase());
    return matchCat && matchSearch && i.stock_quantity > 0;
  });

  // ── Customer comments ───────────────────────────────────────
  const [custComments, setCustComments] = useState([]);
  const [custNote, setCustNote] = useState('');
  const [sendingNote, setSendingNote] = useState(false);

  const loadOrderComments = useCallback(async () => {
    if (!order?.id) return;
    try {
      const r = await publicReq('GET', `/public/comments?order_id=${order.id}`);
      setCustComments(r.data || []);
    } catch { }
  }, [order?.id]);

  useEffect(() => {
    if (order?.id) loadOrderComments();
  }, [order?.id, loadOrderComments]);

  async function sendNote() {
    if (!custNote.trim() || !order?.id || sendingNote) return;
    setSendingNote(true);
    try {
      await publicReq('POST', '/public/comments', {
        order_id: order.id, body: custNote.trim(),
        customer_name: customer.name || 'Customer',
      });
      setCustNote('');
      loadOrderComments();
    } catch { } finally { setSendingNote(false); }
  }

  // ── AI Food Suggestions ─────────────────────────────────
  const [suggestPrefs, setSuggestPrefs] = useState('');
  const [suggestBudget, setSuggestBudget] = useState('');
  const [suggestDietary, setSuggestDietary] = useState('');
  const [suggestions, setSuggestions] = useState(null);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [suggestError, setSuggestError] = useState('');

  async function fetchSuggestions() {
    if (!suggestPrefs.trim()) { setSuggestError('Tell us what you feel like eating!'); return; }
    setSuggestLoading(true);
    setSuggestError('');
    setSuggestions(null);
    try {
      const slug = getSlug();
      const r = await publicReq('POST', `/public/${slug}/suggest`, {
        preferences: suggestPrefs.trim(),
        budget: suggestBudget.trim() || undefined,
        dietary: suggestDietary.trim() || undefined,
      });
      setSuggestions(r.data);
    } catch (e) {
      setSuggestError(e.message || 'Could not get suggestions. Please try again.');
    } finally {
      setSuggestLoading(false);
    }
  }

  function addSuggestionToCart(item) {
    const menuItem = menu.flatMap(g => g.items).find(i =>
      i.id === item.id || i.name.toLowerCase() === item.name.toLowerCase()
    );
    if (!menuItem) { showToast('Item not found in menu', 'error'); return; }
    addToCart(menuItem);
    showToast(`${menuItem.name} added to cart! 🛒`, 'success');
  }

  const hotelName = import.meta.env.VITE_HOTEL_NAME || import.meta.env.REACT_APP_HOTEL_NAME || 'Hotel';

  const qtyBtn = (accent) => ({
    width: 30, height: 30, borderRadius: '50%', border: 'none',
    background: accent ? 'rgba(0,87,255,.12)' : 'var(--surface2)',
    color: accent ? 'var(--blue-ult)' : 'var(--text)',
    fontSize: 18, cursor: 'pointer', display: 'flex',
    alignItems: 'center', justifyContent: 'center',
    outline: accent ? '1px solid rgba(0,87,255,.30)' : '1px solid rgba(0,87,255,.06)',
    fontFamily: 'inherit', transition: 'all .12s',
  });

  return (
    <div className="cust-page">
      <ToastContainer />

      {/* ── Hero ── */}
      <div className="cust-hero">
        <div className="cust-hero-name">{hotelName}</div>
        <div className="cust-hero-sub">
          {qr.tableNumber && `🪑 Table ${qr.tableNumber}`}
          {qr.roomNumber && `🏨 Room ${qr.roomNumber}`}
          {!qr.tableNumber && !qr.roomNumber && !qr.qrToken && '🍴 Self-order Menu'}
          {qr.qrToken && !qr.tableNumber && !qr.roomNumber && '🍽️ Dine-in Order'}
        </div>
      </div>

      {/* ── Loading ── */}
      {view === 'loading' && (
        <div style={{ textAlign: 'center', padding: '80px 20px', color: 'var(--text3)' }}>
          <div style={{
            width: 52, height: 52, border: '3px solid rgba(0,87,255,.18)',
            borderTop: '3px solid var(--blue)', borderRadius: '50%',
            animation: 'spin 1s linear infinite', margin: '0 auto 20px',
          }} />
          <div style={{ fontSize: 13 }}>Loading your experience…</div>
        </div>
      )}

      {/* ── 3D Welcome Card ── */}
      {view === 'welcome' && (
        <WelcomeCard
          hotelName={hotelName}
          tableNumber={qr.tableNumber}
          roomNumber={qr.roomNumber}
          onProceed={() => setView(nextView)}
        />
      )}

      {/* ── Tab Nav ── */}
      {view !== 'loading' && view !== 'welcome' && view !== 'pin-request' && view !== 'pin-verify' && view !== 'pin-status' && view !== 'locked' && (
        <div className="cust-cat-nav" style={{ justifyContent: 'center', gap: 10 }}>
          {[
            detailsOk && { key: 'menu', label: '🍴 Menu' },
            detailsOk && { key: 'suggest', label: '✨ Suggest' },
            detailsOk && { key: 'cart', label: `🛒 Cart${cartCount > 0 ? ` (${cartCount})` : ''}` },
            order && { key: 'status', label: '📍 Order Status' },
          ].filter(Boolean).map(t => (
            <button key={t.key} onClick={() => setView(t.key)}
              className={`cat-chip${view === t.key ? ' active' : ''}`}
              style={{ position: 'relative' }}>
              {t.label}
              {t.key === 'cart' && cartCount > 0 && (
                <span style={{
                  position: 'absolute', top: -6, right: -6,
                  background: 'var(--red)', color: '#fff', borderRadius: '50%',
                  width: 18, height: 18, display: 'flex', alignItems: 'center',
                  justifyContent: 'center', fontSize: 9, fontWeight: 900,
                }}>{cartCount > 9 ? '9+' : cartCount}</span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* ════════════════════════════════════════
          TABLE LOCKED VIEW
      ════════════════════════════════════════ */}
      {view === 'locked' && (
        <div style={{ padding: '60px 20px', textAlign: 'center', maxWidth: 420, margin: '0 auto' }}>
          <div style={{ fontSize: 64, marginBottom: 16 }}>🔒</div>
          <div style={{
            fontSize: 22, fontFamily: 'Space Grotesk,sans-serif', fontWeight: 800,
            color: '#DC2626', marginBottom: 12
          }}>Table In Use</div>
          <div style={{ fontSize: 14, color: 'var(--text2)', lineHeight: 1.7 }}>
            {lockMessage || 'This table is already booked.'}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 20 }}>
            Please ask the staff for assistance or try scanning again later.
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════
          PIN REQUEST VIEW
      ════════════════════════════════════════ */}
      {view === 'pin-request' && (
        <div style={{ padding: '24px 20px', maxWidth: 420, margin: '0 auto' }}>
          <div style={{
            background: 'linear-gradient(135deg,rgba(0,87,255,.08),rgba(0,87,255,.04))',
            border: '1px solid rgba(0,87,255,.18)', borderRadius: 18, padding: '22px 20px',
            marginBottom: 22,
          }}>
            <div style={{
              fontSize: 24, fontFamily: 'Space Grotesk,sans-serif', fontWeight: 700,
              color: 'var(--blue-ult)', marginBottom: 8
            }}>Verify Your Identity</div>
            <div style={{ fontSize: 13, color: 'var(--text2)', lineHeight: 1.7 }}>
              Enter your details and we'll send a PIN to your email to start your session.
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label style={{
                fontSize: 11, color: 'var(--text3)', display: 'block',
                marginBottom: 5, textTransform: 'uppercase', letterSpacing: '1.5px', fontWeight: 700
              }}>Your Name *</label>
              <input className="field-inp" value={customer.name}
                onChange={e => setCustomer(c => ({ ...c, name: e.target.value }))}
                placeholder="e.g. Rahul Sharma" autoFocus maxLength={60}
                style={{ fontSize: 15, padding: '12px 14px' }} />
            </div>
            <div>
              <label style={{
                fontSize: 11, color: 'var(--text3)', display: 'block',
                marginBottom: 5, textTransform: 'uppercase', letterSpacing: '1.5px', fontWeight: 700
              }}>Email Address *</label>
              <input className="field-inp" type="email" value={pinEmail}
                onChange={e => setPinEmail(e.target.value)}
                placeholder="your@email.com" maxLength={200}
                style={{ fontSize: 15, padding: '12px 14px' }} />
            </div>
            <div>
              <label style={{
                fontSize: 11, color: 'var(--text3)', display: 'block',
                marginBottom: 5, textTransform: 'uppercase', letterSpacing: '1.5px', fontWeight: 700
              }}>WhatsApp Number</label>
              <input className="field-inp" type="tel" value={customer.phone}
                onChange={e => {
                  const value = e.target.value.replace(/\D/g, '').slice(0, 10);
                  setCustomer(c => ({ ...c, phone: value }));
                }}
                placeholder="10-digit mobile (optional)" maxLength={10}
                style={{ fontSize: 15, padding: '12px 14px' }} />
            </div>
          </div>

          <button disabled={pinSending} onClick={handleRequestPin}
            style={{
              width: '100%', marginTop: 22, padding: '15px', borderRadius: 14,
              background: 'linear-gradient(135deg,var(--blue),var(--blue-dk))',
              border: 'none', color: '#0c0a07', fontWeight: 900, fontSize: 16,
              cursor: pinSending ? 'wait' : 'pointer', opacity: pinSending ? 0.7 : 1,
            }}>
            {pinSending ? 'Sending PIN...' : 'Send PIN to Email'}
          </button>
          {error && <div className="alert alert-warn" style={{ marginTop: 10 }}>{error}</div>}
        </div>
      )}

      {/* ════════════════════════════════════════
          PIN VERIFY VIEW
      ════════════════════════════════════════ */}
      {view === 'pin-verify' && (
        <div style={{ padding: '24px 20px', maxWidth: 420, margin: '0 auto', textAlign: 'center' }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>📧</div>
          <div style={{
            fontSize: 20, fontFamily: 'Space Grotesk,sans-serif', fontWeight: 700, marginBottom: 8
          }}>Check Your Email</div>
          <div style={{ fontSize: 13, color: 'var(--text2)', marginBottom: 24 }}>
            We've sent a 6-digit PIN to <strong>{pinEmailMasked}</strong>
          </div>

          <input className="field-inp" value={pinCode} maxLength={6}
            onChange={e => setPinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="Enter 6-digit PIN"
            style={{ fontSize: 28, textAlign: 'center', letterSpacing: 12, padding: '16px' }}
            autoFocus inputMode="numeric" />

          <button disabled={pinVerifying || pinCode.length !== 6} onClick={handleVerifyPin}
            style={{
              width: '100%', marginTop: 22, padding: '15px', borderRadius: 14,
              background: pinCode.length === 6
                ? 'linear-gradient(135deg,var(--blue),var(--blue-dk))'
                : 'rgba(0,87,255,.15)',
              border: 'none', fontWeight: 900, fontSize: 16,
              cursor: pinCode.length === 6 ? 'pointer' : 'not-allowed',
            }}>
            {pinVerifying ? 'Verifying...' : 'Verify PIN'}
          </button>

          <button onClick={() => { setView('pin-request'); setPinCode(''); setError(''); }}
            style={{ marginTop: 12, background: 'none', border: 'none',
              color: 'var(--text3)', fontSize: 12, cursor: 'pointer' }}>
            Didn't receive? Go back and send again
          </button>
          {error && <div className="alert alert-warn" style={{ marginTop: 10 }}>{error}</div>}
        </div>
      )}

      {/* ════════════════════════════════════════
          PIN STATUS VIEW
          Shown when guest rescans / refreshes
          after placing an order. Table is locked
          until marked available — they must enter
          their original PIN to view order status.
      ════════════════════════════════════════ */}
      {view === 'pin-status' && (
        <div style={{ padding: '24px 20px', maxWidth: 420, margin: '0 auto', textAlign: 'center' }}>
          <div style={{ fontSize: 56, marginBottom: 16 }}>🔐</div>
          <div style={{
            fontSize: 22, fontFamily: 'Space Grotesk,sans-serif', fontWeight: 700, marginBottom: 8,
          }}>Enter Your PIN</div>
          <div style={{ fontSize: 13, color: 'var(--text2)', marginBottom: 8, lineHeight: 1.7 }}>
            This table is currently occupied. Enter the 6-digit PIN that was sent to your email when you first ordered.
          </div>
          <div style={{
            fontSize: 11, color: 'var(--text3)', marginBottom: 28,
            background: 'rgba(0,87,255,.05)', border: '1px solid rgba(0,87,255,.12)',
            borderRadius: 10, padding: '10px 14px',
          }}>
            🔒 Your PIN stays valid until this table is marked available again
          </div>

          <input className="field-inp" value={pinCode} maxLength={6}
            onChange={e => { setPinCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }}
            placeholder="Enter 6-digit PIN"
            style={{ fontSize: 28, textAlign: 'center', letterSpacing: 12, padding: '16px' }}
            autoFocus inputMode="numeric" />

          <button disabled={pinVerifying || pinCode.length !== 6} onClick={handleVerifyPin}
            style={{
              width: '100%', marginTop: 18, padding: '15px', borderRadius: 14,
              background: pinCode.length === 6
                ? 'linear-gradient(135deg,var(--blue),var(--blue-dk))'
                : 'rgba(0,87,255,.15)',
              border: 'none', color: pinCode.length === 6 ? '#0c0a07' : 'var(--text3)',
              fontWeight: 900, fontSize: 16, fontFamily: 'inherit',
              cursor: pinCode.length === 6 ? 'pointer' : 'not-allowed',
            }}>
            {pinVerifying ? 'Verifying...' : 'View My Order →'}
          </button>

          {error && (
            <div style={{
              marginTop: 16, background: 'rgba(220,38,38,.06)',
              border: '1px solid rgba(220,38,38,.22)', borderRadius: 12,
              padding: '14px 16px',
            }}>
              <div style={{ fontSize: 13, color: '#DC2626', fontWeight: 700, marginBottom: 4 }}>
                ❌ Incorrect PIN
              </div>
              <div style={{ fontSize: 12, color: 'var(--text2)', lineHeight: 1.6 }}>
                Please check your email for the original PIN, or ask a staff member for assistance.
              </div>
            </div>
          )}
        </div>
      )}

      {/* ════════════════════════════════════════
          STEP 0: Customer Details
      ════════════════════════════════════════ */}
      {view === 'details' && (
        <div style={{ padding: '24px 20px', maxWidth: 420, margin: '0 auto' }}>
          <div style={{
            background: 'linear-gradient(135deg,rgba(0,87,255,.08),rgba(0,87,255,.04))',
            border: '1px solid rgba(0,87,255,.18)', borderRadius: 18, padding: '22px 20px',
            marginBottom: 22,
          }}>
            <div style={{
              fontSize: 24, fontFamily: 'Space Grotesk,sans-serif', fontWeight: 700,
              color: 'var(--blue-ult)', marginBottom: 8
            }}>Welcome! 👋</div>
            <div style={{ fontSize: 13, color: 'var(--text2)', lineHeight: 1.7 }}>
              Please share your details so we can keep you updated on your order.
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label style={{
                fontSize: 11, color: 'var(--text3)', display: 'block',
                marginBottom: 5, textTransform: 'uppercase', letterSpacing: '1.5px', fontWeight: 700
              }}>Your Name *</label>
              <input
                className="field-inp"
                value={customer.name}
                onChange={e => setCustomer(c => ({ ...c, name: e.target.value }))}
                placeholder="e.g. Rahul Sharma"
                autoFocus
                maxLength={60}
                style={{ fontSize: 15, padding: '12px 14px' }}
              />
            </div>
            <div>
              <label style={{
                fontSize: 11, color: 'var(--text3)', display: 'block',
                marginBottom: 5, textTransform: 'uppercase', letterSpacing: '1.5px', fontWeight: 700
              }}>WhatsApp Number *</label>
              <input
                className="field-inp"
                type="tel"
                value={customer.phone}
                onChange={(e) => {
                  const value = e.target.value.replace(/\D/g, '').slice(0, 10);
                  setCustomer(c => ({ ...c, phone: value }));
                  setPhoneError(validatePhone(value));
                }}
                placeholder="10-digit mobile number"
                maxLength={10}
                style={{ fontSize: 15, padding: '12px 14px' }}
              />
              {phoneError && (
                <div style={{ color: '#ff6b6b', fontSize: 11, marginTop: 5, display: 'flex', alignItems: 'center', gap: 4 }}>
                  <span>⚠</span> {phoneError}
                </div>
              )}
              <div style={{ fontSize: 10, color: 'var(--text3)', marginTop: 5 }}>
                📲 Order updates will be sent to this number
              </div>
            </div>
          </div>

          <button
            onClick={() => {
              if (!customer.name.trim()) { setError('Please enter your name'); return; }
              const phoneErr = validatePhone(customer.phone);
              if (phoneErr) { setPhoneError(phoneErr); return; }
              setError('');
              setDetailsOk(true);
              setView('menu');
            }}
            style={{
              width: '100%', marginTop: 22, padding: '15px', borderRadius: 14,
              background: 'linear-gradient(135deg,var(--blue),var(--blue-dk))',
              border: 'none', color: '#0c0a07', fontWeight: 900, fontSize: 16,
              cursor: 'pointer', fontFamily: 'inherit', letterSpacing: '.3px',
              transition: 'transform .1s, box-shadow .1s',
            }}
            onMouseDown={e => e.currentTarget.style.transform = 'scale(.98)'}
            onMouseUp={e => e.currentTarget.style.transform = 'scale(1)'}
          >
            Continue to Menu →
          </button>
          {error && <div className="alert alert-warn" style={{ marginTop: 10 }}>{error}</div>}
        </div>
      )}

      {/* ════════════════════════════════════════
          STEP 1: Menu View
      ════════════════════════════════════════ */}
      {view === 'menu' && (
        <>
          {/* Search */}
          <div style={{ padding: '10px 16px 0', position: 'relative' }}>
            <span style={{
              position: 'absolute', left: 28, top: '50%', transform: 'translateY(-20%)',
              fontSize: 14, color: 'var(--text3)', pointerEvents: 'none',
            }}>🔍</span>
            <input className="search-bar" placeholder="Search menu…" value={search}
              onChange={e => setSearch(e.target.value)}
              style={{ paddingLeft: 38 }} />
          </div>

          {/* Category pills */}
          {!search && (
            <div className="cust-cat-nav">
              <button className={`cat-chip${!catFilter ? ' active' : ''}`}
                onClick={() => setCatFilter('')}>All</button>
              {menu.map(g => (
                <button key={g.id}
                  className={`cat-chip${catFilter === g.id ? ' active' : ''}`}
                  onClick={() => setCatFilter(g.id)}>
                  {g.name}
                </button>
              ))}
            </div>
          )}

          <div className="cust-items">
            {error && <div className="alert alert-warn">{error}</div>}
            {!menuLoaded && (
              <div style={{ textAlign: 'center', padding: 48, color: 'var(--text3)' }}>
                <div style={{
                  width: 36, height: 36, border: '3px solid rgba(0,87,255,.18)',
                  borderTop: '3px solid var(--blue)', borderRadius: '50%',
                  animation: 'spin 1s linear infinite', margin: '0 auto 16px',
                }} />
                <div>Loading menu…</div>
              </div>
            )}

            {menuLoaded && (
              !catFilter && !search ? (
                menu.map(group => (
                  <div key={group.id}>
                    <div className="form-section" style={{ margin: '16px 0 8px', paddingLeft: 0 }}>
                      {group.name}
                    </div>
                    {group.items.filter(i => i.stock_quantity > 0).map(item => (
                      <MenuItem key={item.id} item={item}
                        qty={cart.find(c => c.id === item.id)?.qty || 0}
                        onAdd={() => addToCart(item)}
                        onSetQty={q => setQty(item.id, q)} />
                    ))}
                    {group.items.filter(i => i.stock_quantity <= 0).map(item => (
                      <div key={item.id} className="cust-item-card" style={{ opacity: .35, cursor: 'not-allowed' }}>
                        <div className="cust-item-info">
                          <div className="cust-item-name">{item.name}</div>
                          {item.description && <div className="cust-item-desc">{item.description}</div>}
                        </div>
                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                          <div className="cust-item-price">{INR(item.price)}</div>
                          <div style={{ fontSize: 10, color: 'var(--red)', marginTop: 2, fontWeight: 700 }}>
                            Out of stock
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ))
              ) : (
                filteredItems.length === 0 ? (
                  <div style={{ textAlign: 'center', color: 'var(--text3)', padding: 40 }}>
                    <div style={{ fontSize: 40, marginBottom: 12 }}>🔍</div>
                    <div>No items found</div>
                  </div>
                ) : filteredItems.map(item => (
                  <MenuItem key={item.id} item={item}
                    qty={cart.find(c => c.id === item.id)?.qty || 0}
                    onAdd={() => addToCart(item)}
                    onSetQty={q => setQty(item.id, q)} />
                ))
              )
            )}
          </div>
        </>
      )}

      {/* ════════════════════════════════════════
          STEP 2: Cart View
      ════════════════════════════════════════ */}
      {view === 'cart' && (
        <div style={{ padding: 16, maxWidth: 520, margin: '0 auto' }}>
          {cart.length === 0 ? (
            <div style={{ textAlign: 'center', color: 'var(--text3)', padding: 56 }}>
              <div style={{ fontSize: 56, marginBottom: 20 }}>🛒</div>
              <div style={{ fontSize: 16, marginBottom: 8 }}>Your cart is empty</div>
              <div style={{ fontSize: 12, marginBottom: 24, color: 'var(--text3)' }}>
                Browse our menu and add items to get started
              </div>
              <button className="btn btn-primary" style={{ padding: '12px 28px' }}
                onClick={() => setView('menu')}>Browse Menu</button>
            </div>
          ) : (
            <>
              {/* Customer info pill */}
              <div style={{
                display: 'flex', alignItems: 'center', gap: 8,
                background: 'rgba(5,150,105,.06)', border: '1px solid rgba(5,150,105,.16)',
                borderRadius: 10, padding: '8px 12px', marginBottom: 14, fontSize: 12
              }}>
                <span>👤</span>
                <span style={{ color: 'var(--text2)' }}>
                  <strong>{customer.name}</strong>
                  {customer.phone && <span style={{ color: 'var(--text3)' }}> · 📱 {customer.phone}</span>}
                </span>
                <button onClick={() => setView('details')}
                  style={{
                    marginLeft: 'auto', fontSize: 11, color: 'var(--amber)',
                    background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit'
                  }}>
                  Edit
                </button>
              </div>

              <div style={{ marginBottom: 16 }}>
                {cart.map(item => (
                  <div key={item.id} style={{
                    display: 'flex', alignItems: 'center', gap: 12,
                    background: 'var(--surface)', border: 'var(--bdr-solid)',
                    borderRadius: 'var(--r-lg)', padding: 14, marginBottom: 9,
                  }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 14, fontFamily: 'Space Grotesk,sans-serif' }}>
                        {item.name}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 2 }}>
                        {INR(item.price)} × {item.qty} = <span style={{ color: 'var(--blue-ult)', fontWeight: 700 }}>{INR(item.price * item.qty)}</span>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
                      <button onClick={() => setQty(item.id, item.qty - 1)} style={qtyBtn(false)}>−</button>
                      <span style={{ fontWeight: 700, fontSize: 15, minWidth: 20, textAlign: 'center' }}>{item.qty}</span>
                      <button onClick={() => setQty(item.id, item.qty + 1)} style={qtyBtn(true)}>+</button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Order Notes */}
              <div style={{ marginBottom: 14 }}>
                <label style={{
                  fontSize: 11, color: 'var(--text3)', display: 'block',
                  marginBottom: 5, textTransform: 'uppercase', letterSpacing: '1.5px', fontWeight: 700
                }}>
                  Special Instructions
                </label>
                <textarea className="field-ta" value={notes} onChange={e => setNotes(e.target.value)}
                  placeholder="Allergies, spice level, extra sauce…" rows={2} maxLength={200} />
              </div>

              {/* Bill Summary */}
              <div style={{
                background: 'var(--surface)', border: 'var(--bdr-solid)',
                borderRadius: 'var(--r-lg)', padding: 16, marginBottom: 16
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 7 }}>
                  <span style={{ color: 'var(--text3)' }}>Subtotal</span><span>{INR(subtotal)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 11 }}>
                  <span style={{ color: 'var(--text3)' }}>GST</span><span>{INR(tax)}</span>
                </div>
                <div style={{
                  display: 'flex', justifyContent: 'space-between',
                  fontWeight: 900, fontSize: 19, borderTop: 'var(--bdr-solid)', paddingTop: 11
                }}>
                  <span>Total</span>
                  <span style={{ color: 'var(--blue-ult)' }}>{INR(total)}</span>
                </div>
              </div>

              {error && (
                <div className="alert alert-warn" style={{ marginBottom: 12 }}>{error}</div>
              )}

              <button
                onClick={placeOrder}
                disabled={placing}
                style={{
                  width: '100%', padding: '16px', borderRadius: 'var(--r-lg)',
                  background: placing ? 'rgba(0,87,255,.35)' : 'linear-gradient(135deg,var(--blue),var(--blue-dk))',
                  border: 'none', color: '#0c0a07', fontWeight: 900, fontSize: 16,
                  cursor: placing ? 'wait' : 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
                  fontFamily: 'inherit', transition: 'all .15s',
                }}>
                {placing ? (
                  <>
                    <div style={{
                      width: 18, height: 18, border: '2px solid rgba(0,0,0,.3)',
                      borderTop: '2px solid #0c0a07', borderRadius: '50%',
                      animation: 'spin .6s linear infinite'
                    }} />
                    Placing Order…
                  </>
                ) : `Place Order — ${INR(total)}`}
              </button>

              <div style={{ textAlign: 'center', fontSize: 11, color: 'var(--text3)', marginTop: 10 }}>
                Payment at the counter or to your server
              </div>
            </>
          )}
        </div>
      )}

      {/* ════════════════════════════════════════
          STEP 3: Order Status View
      ════════════════════════════════════════ */}
      {view === 'status' && (
        <div style={{ padding: 20, maxWidth: 480, margin: '0 auto' }}>

          {/* No active order — completed or not yet placed */}
          {!order && (
            <div style={{ textAlign: 'center', padding: '60px 20px' }}>
              <div style={{ fontSize: 56, marginBottom: 16 }}>✅</div>
              <div style={{ fontSize: 20, fontWeight: 700, marginBottom: 8 }}>No Active Order</div>
              <div style={{ fontSize: 13, color: 'var(--text2)', lineHeight: 1.7, marginBottom: 24 }}>
                Your previous order has been completed. Feel free to place a new order!
              </div>
              <button className="btn btn-primary" style={{ padding: '12px 28px' }}
                onClick={() => setView('menu')}>Browse Menu</button>
            </div>
          )}

          {/* Awaiting payment */}
          {order && order.status === 'awaiting_payment' && (
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 64, marginBottom: 12, animation: 'pulse 2s ease infinite' }}>💳</div>
              <div style={{ fontSize: 22, fontWeight: 900, color: '#c06ef0', marginBottom: 10 }}>
                Payment Required
              </div>
              <div style={{ fontSize: 13, color: 'var(--text2)', lineHeight: 1.8, marginBottom: 22 }}>
                Your order has been received but needs payment before it goes to the kitchen.
                Please show this screen or pay at the counter.
              </div>
              <div style={{
                background: 'rgba(192,110,240,.12)', border: '2px solid rgba(192,110,240,.4)',
                borderRadius: 18, padding: '22px 24px', marginBottom: 20,
              }}>
                <div style={{ fontSize: 12, color: '#c06ef0', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1.5, marginBottom: 8 }}>Order Total</div>
                <div style={{ fontSize: 42, fontWeight: 900, color: '#c06ef0' }}>
                  ₹{Number(parseFloat(order.total_amount || 0)).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 6 }}>Order #{order.order_number}</div>
              </div>
              <div style={{
                background: 'rgba(5,150,105,.06)', border: '1px solid rgba(5,150,105,.16)',
                borderRadius: 12, padding: '14px 18px', marginBottom: 20,
                fontSize: 12, color: 'var(--text2)', lineHeight: 1.8, textAlign: 'left',
              }}>
                <strong style={{ color: 'var(--green)' }}>What happens next?</strong><br />
                1. Pay at the counter (cash / card / UPI)<br />
                2. Staff will verify and confirm your payment<br />
                3. Your order will immediately go to the kitchen 🍳
              </div>
              <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 10, animation: 'pulse 2s ease infinite' }}>
                ⟳ Auto-refreshing… page will update when payment is confirmed
              </div>
            </div>
          )}

          {/* Normal order status */}
          {order && order.status !== 'awaiting_payment' && (
            <>
              <OrderStatusCard order={order} />
              {['new', 'preparing'].includes(order.status) && (
                <div style={{ marginTop: 14, textAlign: 'center' }}>
                  <button onClick={cancelOrder} disabled={cancelling}
                    style={{
                      padding: '9px 22px', borderRadius: 10, fontSize: 13, fontWeight: 700,
                      background: 'rgba(220,38,38,.08)', border: '1px solid rgba(220,38,38,.22)',
                      color: 'var(--red)', cursor: cancelling ? 'wait' : 'pointer',
                      fontFamily: 'inherit', transition: 'all .15s',
                    }}>
                    {cancelling ? 'Cancelling…' : '✕ Cancel Order'}
                  </button>
                  <div style={{ fontSize: 10, color: 'var(--text3)', marginTop: 5 }}>
                    Can only cancel before order is ready
                  </div>
                </div>
              )}
            </>
          )}

          {/* Customer ↔ Staff notes — only show when there's an active order */}
          {order && (
            <div style={{ marginTop: 22, background: 'var(--surface)', borderRadius: 14, border: '1px solid rgba(0,87,255,.06)', padding: 16 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text2)', marginBottom: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
                <span>💬</span> Notes / Requests
                {custComments.length > 0 && (
                  <span style={{ background: 'rgba(0,87,255,.12)', color: 'var(--blue-ult)', border: '1px solid rgba(0,87,255,.30)', borderRadius: 99, padding: '1px 7px', fontSize: 10 }}>
                    {custComments.length}
                  </span>
                )}
              </div>
              <div style={{ maxHeight: 200, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
                {custComments.length === 0 ? (
                  <div style={{ textAlign: 'center', color: 'var(--text3)', fontSize: 12, padding: '14px 0' }}>
                    Have a special request? Write us a note!
                  </div>
                ) : custComments.map(cc => (
                  <div key={cc.id} style={{
                    padding: '8px 12px', borderRadius: 10, fontSize: 12,
                    background: cc.is_customer ? 'linear-gradient(135deg,rgba(0,87,255,.12),rgba(0,87,255,.06))' : 'var(--surface2)',
                    border: cc.is_customer ? '1px solid rgba(0,87,255,.30)' : '1px solid rgba(0,87,255,.06)',
                    alignSelf: cc.is_customer ? 'flex-end' : 'flex-start', maxWidth: '85%',
                  }}>
                    <div style={{ fontSize: 9, color: 'var(--text3)', marginBottom: 3 }}>
                      {cc.is_customer ? `👤 ${customer.name || 'You'}` : '🏨 Staff'} · {new Date(cc.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </div>
                    <div style={{ color: 'var(--text)', lineHeight: 1.5 }}>{cc.body}</div>
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input value={custNote} onChange={e => setCustNote(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && sendNote()}
                  placeholder="Type a request or note…"
                  style={{ flex: 1, padding: '9px 12px', borderRadius: 10, background: 'var(--surface2)', border: '1px solid rgba(0,87,255,.06)', color: 'var(--text)', fontSize: 12, fontFamily: 'inherit', outline: 'none' }} />
                <button onClick={sendNote} disabled={!custNote.trim() || sendingNote}
                  style={{
                    padding: '9px 14px', borderRadius: 10, fontSize: 13, fontWeight: 700,
                    background: custNote.trim() ? 'var(--blue)' : 'var(--surface3)',
                    color: custNote.trim() ? '#1a0e00' : 'var(--text3)',
                    border: 'none', cursor: custNote.trim() ? 'pointer' : 'default',
                    transition: 'all .15s', fontFamily: 'inherit',
                  }}>
                  {sendingNote ? '…' : '▲'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ════════════════════════════════════════
          AI FOOD SUGGESTIONS VIEW
      ════════════════════════════════════════ */}
      {view === 'suggest' && (
        <div style={{ padding: '16px 20px', maxWidth: 480, margin: '0 auto' }}>

          {/* Intro card */}
          {!suggestions && (
            <div style={{
              background: 'linear-gradient(135deg,rgba(124,58,237,.10),rgba(0,87,255,.08))',
              border: '1px solid rgba(124,58,237,.22)', borderRadius: 18,
              padding: '20px 18px', marginBottom: 20,
            }}>
              <div style={{ fontSize: 28, marginBottom: 8 }}>✨</div>
              <div style={{
                fontSize: 18, fontFamily: 'Space Grotesk,sans-serif', fontWeight: 700,
                color: 'var(--text)', marginBottom: 6,
              }}>Not sure what to order?</div>
              <div style={{ fontSize: 13, color: 'var(--text3)', lineHeight: 1.7 }}>
                Tell us what you're in the mood for and our AI will suggest the perfect dishes from our menu.
              </div>
            </div>
          )}

          {/* Input form */}
          {!suggestions && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label style={{
                  fontSize: 11, color: 'var(--text3)', display: 'block',
                  marginBottom: 5, textTransform: 'uppercase', letterSpacing: '1.5px', fontWeight: 700
                }}>What are you in the mood for? *</label>
                <textarea
                  className="field-ta"
                  value={suggestPrefs}
                  onChange={e => setSuggestPrefs(e.target.value)}
                  placeholder="e.g. Something spicy and filling, I love street food flavours…"
                  rows={3}
                  maxLength={300}
                  style={{ fontSize: 14, resize: 'none' }}
                  autoFocus
                />
                <div style={{ fontSize: 10, color: 'var(--text3)', marginTop: 3 }}>
                  {suggestPrefs.length}/300 · Be as specific as you like!
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{
                    fontSize: 11, color: 'var(--text3)', display: 'block',
                    marginBottom: 5, textTransform: 'uppercase', letterSpacing: '1.5px', fontWeight: 700
                  }}>Budget (₹)</label>
                  <input
                    className="field-inp"
                    type="number"
                    value={suggestBudget}
                    onChange={e => setSuggestBudget(e.target.value)}
                    placeholder="e.g. 500"
                    min={0}
                    style={{ fontSize: 14 }}
                  />
                </div>
                <div>
                  <label style={{
                    fontSize: 11, color: 'var(--text3)', display: 'block',
                    marginBottom: 5, textTransform: 'uppercase', letterSpacing: '1.5px', fontWeight: 700
                  }}>Dietary Needs</label>
                  <input
                    className="field-inp"
                    value={suggestDietary}
                    onChange={e => setSuggestDietary(e.target.value)}
                    placeholder="Veg, Jain, No onion…"
                    maxLength={80}
                    style={{ fontSize: 14 }}
                  />
                </div>
              </div>

              {suggestError && (
                <div style={{
                  color: 'var(--red)', fontSize: 12, background: 'var(--red-s)',
                  border: '1px solid rgba(220,38,38,.18)', borderRadius: 10, padding: '9px 13px'
                }}>⚠ {suggestError}</div>
              )}

              <button
                onClick={fetchSuggestions}
                disabled={suggestLoading || !suggestPrefs.trim()}
                style={{
                  width: '100%', padding: '15px', borderRadius: 14,
                  background: suggestLoading || !suggestPrefs.trim()
                    ? 'rgba(124,58,237,.25)'
                    : 'linear-gradient(135deg,#7C3AED,#0057FF)',
                  border: 'none', color: '#fff', fontWeight: 800, fontSize: 15,
                  cursor: suggestLoading || !suggestPrefs.trim() ? 'not-allowed' : 'pointer',
                  fontFamily: 'inherit', display: 'flex', alignItems: 'center',
                  justifyContent: 'center', gap: 10, transition: 'all .15s',
                }}
              >
                {suggestLoading ? (
                  <>
                    <div style={{
                      width: 18, height: 18, border: '2px solid rgba(255,255,255,.3)',
                      borderTop: '2px solid #fff', borderRadius: '50%',
                      animation: 'spin .7s linear infinite',
                    }} />
                    Finding perfect dishes for you…
                  </>
                ) : '✨ Get Personalised Suggestions'}
              </button>
            </div>
          )}

          {/* Results */}
          {suggestions && (
            <div>
              {/* Greeting */}
              {suggestions.greeting && (
                <div style={{
                  background: 'linear-gradient(135deg,rgba(124,58,237,.10),rgba(0,87,255,.07))',
                  border: '1px solid rgba(124,58,237,.20)', borderRadius: 14,
                  padding: '14px 16px', marginBottom: 18, fontSize: 13,
                  color: 'var(--text2)', lineHeight: 1.6,
                  display: 'flex', gap: 10, alignItems: 'flex-start',
                }}>
                  <span style={{ fontSize: 20, flexShrink: 0 }}>🤖</span>
                  <span>{suggestions.greeting}</span>
                </div>
              )}

              {/* Suggestion cards */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 18 }}>
                {suggestions.suggestions.map((s, idx) => (
                  <div key={idx} style={{
                    background: 'var(--surface)', border: s.is_surprise
                      ? '1px solid rgba(124,58,237,.30)' : 'var(--bdr-solid)',
                    borderRadius: 14, padding: '14px 16px',
                    display: 'flex', alignItems: 'flex-start', gap: 12,
                    position: 'relative', overflow: 'hidden',
                  }}>
                    {s.is_surprise && (
                      <div style={{
                        position: 'absolute', top: 0, left: 0, right: 0, height: 2,
                        background: 'linear-gradient(90deg,#7C3AED,#0057FF)',
                      }} />
                    )}
                    <div style={{ fontSize: 22, flexShrink: 0, marginTop: 2 }}>
                      {s.is_surprise ? '🌟' : ['🍽️','😋','🥘','🍜','🧆'][idx % 5]}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 3 }}>
                        <span style={{
                          fontSize: 14, fontWeight: 700,
                          fontFamily: 'Space Grotesk,sans-serif', color: 'var(--text)',
                        }}>{s.name}</span>
                        {s.is_surprise && (
                          <span style={{
                            fontSize: 9, fontWeight: 700, textTransform: 'uppercase',
                            letterSpacing: 1, color: '#7C3AED', background: 'rgba(124,58,237,.10)',
                            border: '1px solid rgba(124,58,237,.25)', borderRadius: 99,
                            padding: '2px 7px',
                          }}>Try Something New</span>
                        )}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text3)', lineHeight: 1.6, marginBottom: 8 }}>
                        {s.reason}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--blue-ult)' }}>
                          ₹{s.price ? Number(s.price).toFixed(0) : '—'}
                        </span>
                        <button
                          onClick={() => addSuggestionToCart(s)}
                          style={{
                            padding: '6px 16px', borderRadius: 99, fontSize: 12, fontWeight: 700,
                            background: 'rgba(0,87,255,.10)', border: '1px solid rgba(0,87,255,.25)',
                            color: 'var(--blue-ult)', cursor: 'pointer', fontFamily: 'inherit',
                            transition: 'all .13s',
                          }}
                          onMouseEnter={e => { e.currentTarget.style.background = 'var(--blue)'; e.currentTarget.style.color = '#fff'; }}
                          onMouseLeave={e => { e.currentTarget.style.background = 'rgba(0,87,255,.10)'; e.currentTarget.style.color = 'var(--blue-ult)'; }}
                        >
                          + Add to Cart
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Action buttons */}
              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  onClick={() => { setSuggestions(null); setSuggestPrefs(''); setSuggestBudget(''); setSuggestDietary(''); setSuggestError(''); }}
                  style={{
                    flex: 1, padding: '12px', borderRadius: 12, fontSize: 13, fontWeight: 700,
                    background: 'var(--surface2)', border: 'var(--bdr-solid)',
                    color: 'var(--text3)', cursor: 'pointer', fontFamily: 'inherit',
                  }}
                >← Try Again</button>
                <button
                  onClick={() => setView('cart')}
                  style={{
                    flex: 2, padding: '12px', borderRadius: 12, fontSize: 13, fontWeight: 700,
                    background: cartCount > 0
                      ? 'linear-gradient(135deg,var(--blue),var(--blue-dk))'
                      : 'var(--surface2)',
                    border: cartCount > 0 ? 'none' : 'var(--bdr-solid)',
                    color: cartCount > 0 ? '#fff' : 'var(--text3)',
                    cursor: 'pointer', fontFamily: 'inherit',
                  }}
                >
                  {cartCount > 0 ? `🛒 View Cart (${cartCount})` : 'Browse Menu'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Cart FAB (only on menu view) ── */}
      {view === 'menu' && cartCount > 0 && (
        <button className="cart-fab" onClick={() => setView('cart')}>
          🛒
          <span className="cart-fab-badge">{cartCount > 9 ? '9+' : cartCount}</span>
        </button>
      )}
    </div>
  );
}

// ── Menu Item Card ─────────────────────────────────────────
function MenuItem({ item, qty, onAdd, onSetQty }) {
  return (
    <div className="cust-item-card" style={{ cursor: qty > 0 ? 'default' : 'pointer' }}
      onClick={() => qty === 0 && onAdd()}>
      <div className="cust-item-info">
        <div className="cust-item-name">{item.name}</div>
        {item.description && <div className="cust-item-desc">{item.description}</div>}
        <div style={{ fontSize: 10, color: 'var(--text3)', marginTop: 3 }}>GST {item.gst_percentage}%</div>
      </div>
      <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: 12 }}>
        <div className="cust-item-price">{INR(item.price)}</div>
        {qty > 0 ? (
          <div style={{ display: 'flex', gap: 7, alignItems: 'center', marginTop: 8, justifyContent: 'flex-end' }}>
            <button onClick={e => { e.stopPropagation(); onSetQty(qty - 1); }}
              style={{
                width: 30, height: 30, borderRadius: '50%', background: 'var(--surface2)',
                border: 'var(--bdr-solid)', color: 'var(--text)', cursor: 'pointer', fontSize: 17,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                transition: 'background .1s',
              }}>−</button>
            <span style={{ fontWeight: 700, fontSize: 14, minWidth: 18, textAlign: 'center' }}>{qty}</span>
            <button onClick={e => { e.stopPropagation(); onSetQty(qty + 1); }}
              style={{
                width: 30, height: 30, borderRadius: '50%', background: 'rgba(0,87,255,.12)',
                border: '1px solid rgba(0,87,255,.30)', color: 'var(--blue-ult)', cursor: 'pointer', fontSize: 17,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                transition: 'background .1s',
              }}>+</button>
          </div>
        ) : (
          <div style={{
            marginTop: 8, fontSize: 12, fontWeight: 700,
            color: 'var(--blue-ult)', background: 'rgba(0,87,255,.12)',
            border: '1px solid rgba(0,87,255,.30)', borderRadius: 'var(--r-full)',
            padding: '4px 12px', display: 'inline-block',
          }}>+ Add</div>
        )}
      </div>
    </div>
  );
}

// ── Order Status Card ──────────────────────────────────────
function OrderStatusCard({ order }) {
  const meta = STATUS_META[order.status] || STATUS_META.new;
  const elapsed = Math.floor((Date.now() - new Date(order.created_at)) / 60000);

  return (
    <div style={{ textAlign: 'center' }}>
      <div style={{
        fontSize: 68, marginBottom: 18,
        animation: order.status === 'preparing' ? 'pulse 2s ease infinite' : 'none',
        filter: 'drop-shadow(0 0 16px rgba(0,87,255,.25))',
      }}>
        {meta.icon}
      </div>
      <div style={{
        fontSize: 24, fontWeight: 700,
        fontFamily: 'Space Grotesk,sans-serif',
        color: meta.color, marginBottom: 6,
      }}>
        {meta.label}
      </div>
      <div style={{ fontSize: 13, color: 'var(--text3)', marginBottom: 24 }}>
        Order {order.order_number} · {elapsed < 1 ? 'just now' : `${elapsed}m ago`}
      </div>

      {/* Progress bar */}
      <div style={{ background: 'var(--surface2)', borderRadius: 'var(--r-full)', height: 8, marginBottom: 28, overflow: 'hidden' }}>
        <div style={{
          height: '100%', borderRadius: 'var(--r-full)',
          background: `linear-gradient(90deg,var(--blue),${meta.color})`,
          width: `${meta.pct}%`,
          transition: 'width 1.5s ease',
          boxShadow: `0 0 8px ${meta.color}60`,
        }} />
      </div>

      <div style={{
        background: 'var(--surface)', border: 'var(--bdr-solid)',
        borderRadius: 'var(--r-lg)', padding: 16, textAlign: 'left'
      }}>
        <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '2px', color: 'var(--text3)', marginBottom: 10 }}>
          Your Order
        </div>
        {(order.items || []).map((i, idx) => (
          <div key={idx} style={{
            display: 'flex', justifyContent: 'space-between', padding: '6px 0',
            borderBottom: 'var(--bdr2)', fontSize: 13
          }}>
            <span>{i.item_name} <span style={{ color: 'var(--text3)' }}>×{i.quantity}</span></span>
            <span style={{ color: 'var(--blue-ult)', fontWeight: 700 }}>
              {INR((parseFloat(i.subtotal) || 0) + (parseFloat(i.tax_amount) || 0))}
            </span>
          </div>
        ))}
        <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 900, fontSize: 16, marginTop: 10 }}>
          <span>Total</span>
          <span style={{ color: 'var(--blue-ult)' }}>{INR(order.total_amount)}</span>
        </div>
      </div>

      {order.status === 'completed' && (
        <div className="alert" style={{
          marginTop: 16, background: 'var(--green-s)',
          border: '1px solid rgba(5,150,105,.16)', color: 'var(--green)', justifyContent: 'center'
        }}>
          ✅ Thank you! Enjoy your meal.
        </div>
      )}
      {order.status === 'cancelled' && (
        <div className="alert alert-warn" style={{ marginTop: 16, justifyContent: 'center' }}>
          This order was cancelled. Please contact staff.
        </div>
      )}
      <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 20, lineHeight: 1.9 }}>
        {order.status !== 'completed' && order.status !== 'cancelled' && (
          <>⟳ Auto-refreshing every 5s<br /></>
        )}
        Order placed at {new Date(order.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
      </div>
    </div>
  );
}

// ── 3D Welcome Card ────────────────────────────────────────
function WelcomeCard({ hotelName, tableNumber, roomNumber, onProceed }) {
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const [exiting, setExiting] = useState(false);
  const [progress, setProgress] = useState(0);
  const cardRef = useRef(null);
  const timerRef = useRef(null);
  const startRef = useRef(Date.now());

  const DURATION = 6000;

  useEffect(() => {
    startRef.current = Date.now();
    function tick() {
      const elapsed = Date.now() - startRef.current;
      const pct = Math.min(elapsed / DURATION, 1);
      setProgress(pct);
      if (pct < 1) {
        timerRef.current = requestAnimationFrame(tick);
      } else {
        handleProceed();
      }
    }
    timerRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(timerRef.current);
  }, []);

  function handleProceed() {
    if (exiting) return;
    setExiting(true);
    cancelAnimationFrame(timerRef.current);
    setTimeout(() => onProceed(), 600);
  }

  function handleMove(e) {
    if (!cardRef.current || exiting) return;
    const rect = cardRef.current.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    const normX = ((clientX - rect.left) / rect.width - 0.5) * 2;
    const normY = ((clientY - rect.top) / rect.height - 0.5) * 2;
    setTilt({ x: normY * -12, y: normX * 12 });
  }

  function handleLeave() {
    setTilt({ x: 0, y: 0 });
  }

  const particles = useMemo(() =>
    Array.from({ length: 15 }, (_, i) => ({
      id: i,
      left: `${5 + (i * 6.3) % 90}%`,
      size: 2 + (i % 4),
      duration: 5 + (i % 5) * 1.2,
      delay: (i * 0.7) % 5,
      color: i % 3 === 0 ? '#c9933a' : '#00d4c8',
      opacity: 0.3 + (i % 5) * 0.12,
    })),
  []);

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 100,
      background: 'linear-gradient(135deg, #0d0b08, #1a1410, #0d0b08)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      flexDirection: 'column', overflow: 'hidden',
      animation: exiting ? 'wcOverlayOut 0.6s ease forwards' : 'wcOverlayIn 0.4s ease',
    }}>
      <style>{`
        @keyframes wcOverlayIn { from { opacity: 0 } to { opacity: 1 } }
        @keyframes wcOverlayOut { from { opacity: 1 } to { opacity: 0 } }
        @keyframes wcCardIn {
          0%   { opacity: 0; transform: rotateX(15deg) scale(0.85) translateY(30px); }
          100% { opacity: 1; transform: rotateX(0) scale(1) translateY(0); }
        }
        @keyframes wcCardOut {
          0%   { opacity: 1; transform: scale(1) rotateY(0); }
          100% { opacity: 0; transform: scale(0.85) rotateY(90deg); }
        }
        @keyframes wcFloat {
          0%   { transform: translateY(0) translateX(0); opacity: 0; }
          10%  { opacity: var(--wc-p-opacity, 0.5); }
          90%  { opacity: var(--wc-p-opacity, 0.5); }
          100% { transform: translateY(-100vh) translateX(20px); opacity: 0; }
        }
        @keyframes wcGlow {
          0%, 100% { box-shadow: 0 0 40px rgba(0,212,200,0.12), 0 0 80px rgba(201,147,58,0.06); }
          50%      { box-shadow: 0 0 60px rgba(0,212,200,0.22), 0 0 100px rgba(201,147,58,0.12); }
        }
        @keyframes wcShine {
          0%   { left: -80%; }
          100% { left: 180%; }
        }
      `}</style>

      {/* Floating particles */}
      {particles.map(p => (
        <div key={p.id} style={{
          position: 'absolute', left: p.left, bottom: '-5%',
          width: p.size, height: p.size, borderRadius: '50%',
          background: p.color,
          boxShadow: `0 0 ${p.size * 2}px ${p.color}`,
          opacity: 0, '--wc-p-opacity': p.opacity,
          animation: `wcFloat ${p.duration}s ease-in-out ${p.delay}s infinite`,
          pointerEvents: 'none',
        }} />
      ))}

      {/* Perspective container */}
      <div
        ref={cardRef}
        style={{ perspective: '1000px', width: '90%', maxWidth: 380 }}
        onMouseMove={handleMove}
        onTouchMove={handleMove}
        onMouseLeave={handleLeave}
      >
        {/* 3D Card */}
        <div style={{
          transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)`,
          transition: 'transform 0.15s ease-out',
          transformStyle: 'preserve-3d',
          animation: exiting
            ? 'wcCardOut 0.5s ease forwards'
            : 'wcCardIn 0.7s cubic-bezier(0.16,1,0.3,1) forwards, wcGlow 3s ease-in-out 0.7s infinite',
          background: 'linear-gradient(145deg, rgba(28,24,18,0.97), rgba(18,15,10,0.99))',
          border: '1px solid rgba(201,147,58,0.25)',
          borderRadius: 22, padding: '36px 28px 28px',
          position: 'relative', overflow: 'hidden', textAlign: 'center',
        }}>
          {/* Gold shimmer sweep */}
          <div style={{
            position: 'absolute', top: 0, left: '-80%',
            width: '50%', height: '100%',
            background: 'linear-gradient(90deg, transparent, rgba(201,147,58,0.07), transparent)',
            transform: 'skewX(-20deg)',
            animation: 'wcShine 4s ease-in-out 1s infinite',
            pointerEvents: 'none',
          }} />

          {/* Top gold line */}
          <div style={{
            position: 'absolute', top: 0, left: '15%', right: '15%', height: 2,
            background: 'linear-gradient(90deg, transparent, #c9933a, transparent)',
            borderRadius: 2,
          }} />

          {/* Hotel icon */}
          <div style={{
            fontSize: 42, marginBottom: 12,
            filter: 'drop-shadow(0 0 18px rgba(0,212,200,0.4))',
          }}>
            🏨
          </div>

          {/* Hotel name */}
          <div style={{
            fontFamily: "'Space Grotesk', sans-serif",
            fontSize: 'clamp(22px, 6vw, 32px)',
            fontWeight: 700, color: '#f5ede0',
            marginBottom: 6, letterSpacing: '0.5px',
          }}>
            {hotelName}
          </div>

          {/* Divider */}
          <div style={{
            width: 60, height: 1, margin: '14px auto',
            background: 'linear-gradient(90deg, transparent, #c9933a, transparent)',
          }} />

          {/* Table/Room badge */}
          <div style={{
            display: 'inline-flex', alignItems: 'center', gap: 6,
            background: 'rgba(0,212,200,0.08)',
            border: '1px solid rgba(0,212,200,0.22)',
            borderRadius: 99, padding: '6px 16px',
            fontSize: 13, fontWeight: 600, color: '#00d4c8',
            marginBottom: 18,
          }}>
            {tableNumber && <>Table {tableNumber}</>}
            {roomNumber && <>Room {roomNumber}</>}
            {!tableNumber && !roomNumber && <>Welcome</>}
          </div>

          {/* Tagline */}
          <div style={{
            fontSize: 13, color: '#a89070',
            lineHeight: 1.7, marginBottom: 28,
          }}>
            Your dining experience awaits
          </div>

          {/* CTA Button */}
          <button
            onClick={handleProceed}
            style={{
              width: '100%', padding: '15px 24px',
              borderRadius: 14, border: 'none',
              background: 'linear-gradient(135deg, #00d4c8, #00b8ae)',
              color: '#0d0b08', fontWeight: 800, fontSize: 16,
              fontFamily: 'inherit', cursor: 'pointer',
              letterSpacing: '0.3px',
              boxShadow: '0 4px 20px rgba(0,212,200,0.3)',
              transition: 'transform 0.1s, box-shadow 0.1s',
            }}
            onMouseDown={e => e.currentTarget.style.transform = 'scale(0.97)'}
            onMouseUp={e => e.currentTarget.style.transform = 'scale(1)'}
          >
            View Menu
          </button>

          {/* Progress bar */}
          <div style={{
            marginTop: 20, height: 3, borderRadius: 3,
            background: 'rgba(255,248,230,0.06)', overflow: 'hidden',
          }}>
            <div style={{
              height: '100%', borderRadius: 3,
              background: 'linear-gradient(90deg, #c9933a, #00d4c8)',
              width: `${progress * 100}%`,
              transition: 'width 0.1s linear',
              boxShadow: '0 0 6px rgba(0,212,200,0.4)',
            }} />
          </div>

          {/* Skip */}
          <button
            onClick={handleProceed}
            style={{
              marginTop: 12, background: 'none', border: 'none',
              color: '#6b5c44', fontSize: 11, fontWeight: 600,
              cursor: 'pointer', fontFamily: 'inherit',
              letterSpacing: '0.5px',
            }}
          >
            Skip
          </button>
        </div>
      </div>
    </div>
  );
}