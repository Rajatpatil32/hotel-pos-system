import { useState, useEffect, useCallback, useRef } from 'react';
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
// Supports: /qr/:slug/:token  OR  ?table=T2&room=101 (legacy)
function useQRParams() {
  const params = new URLSearchParams(window.location.search);
  const pathParts = window.location.pathname.split('/').filter(Boolean);

  // /qr/:slug/:token  →  token is the table's qr_token
  const qrToken = (pathParts[0] === 'qr' && pathParts[2]) ? pathParts[2] : null;
  const tableNumber = params.get('table');
  const roomNumber = params.get('room');

  const orderType = roomNumber ? 'room-service'
    : (tableNumber || qrToken) ? 'dine-in'
      : 'takeaway';

  return { tableNumber, roomNumber, qrToken, orderType };
}

// ── Normalise a menu item so all numeric fields are floats ──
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
  preparing: { label: 'Being Prepared', color: '#5b9cf6', icon: '👨‍🍳', pct: 55 },
  ready: { label: 'Ready to Serve', color: '#4caf82', icon: '🔔', pct: 80 },
  delivered: { label: 'On the Way!', color: '#7fffd4', icon: '🛎️', pct: 95 },
  completed: { label: 'Delivered ✓', color: '#4caf82', icon: '✅', pct: 100 },
  cancelled: { label: 'Cancelled', color: '#e05555', icon: '❌', pct: 0 },
};

// ── Helper: resolve hotel slug from URL / env ───────────────
function getSlug() {
  const pathParts = window.location.pathname.split('/').filter(Boolean);
  return process.env.REACT_APP_HOTEL_SLUG
    || (pathParts[0] === 'qr' ? pathParts[1] : null)
    || new URLSearchParams(window.location.search).get('hotel')
    || 'hotel';
}

export default function CustomerMenuPage() {
  const qr = useQRParams();

  // ── Core state ──────────────────────────────────────────────
  const [menu, setMenu] = useState([]);
  const [menuLoaded, setMenuLoaded] = useState(false);
  const [sessionLoaded, setSessionLoaded] = useState(false); // server session loaded?
  const [cart, setCart] = useState([]);
  const [catFilter, setCatFilter] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [placing, setPlacing] = useState(false);
  const [notes, setNotes] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const pollRef = useRef(null);

  // ── Customer details ─────────────────────────────────────────
  const [customer, setCustomer] = useState({ name: '', phone: '' });
  const [phoneError, setPhoneError] = useState('');
  const [detailsOk, setDetailsOk] = useState(false);

  // ── Active order ─────────────────────────────────────────────
  const [order, setOrder] = useState(null);

  // View — set after session loads
  const [view, setView] = useState('loading');

  // ── Load server session on mount ───────────────────────────
  // Fetches active order + customer info from server using the QR token.
  // Works across ANY browser or device scanning the same QR code.
  useEffect(() => {
    if (!qr.qrToken) {
      // No QR token (legacy / takeaway) — go straight to details form
      setSessionLoaded(true);
      setView('details');
      return;
    }
    publicReq('GET', `/public/qr/${qr.qrToken}/session`)
      .then(r => {
        const { order: activeOrder, customer: savedCustomer, entity_type } = r.data || {};
        if (savedCustomer?.name) {
          setCustomer(savedCustomer);
          setDetailsOk(true);
        }
        if (activeOrder?.id) {
          setOrder(activeOrder);
          setView('status');
        } else if (savedCustomer?.name) {
          // For rooms: guest is always known — skip details form
          setView('menu');
        } else if (entity_type === 'room') {
          // Room QR but no guest checked in — still skip to menu
          // (room service could be ordered by staff on behalf of guest)
          setView('menu');
        } else {
          setView('details');
        }
      })
      .catch(() => { setView('details'); })
      .finally(() => { setSessionLoaded(true); });
  }, []);

  // ── Load public menu ────────────────────────────────────────
  useEffect(() => {
    const slug = getSlug();
    publicReq('GET', `/public/${slug}/menu`)
      .then(r => {
        // Normalise all numeric fields to avoid NaN
        const groups = (r.data || []).map(g => ({
          ...g,
          items: (g.items || []).map(normaliseItem),
        }));
        setMenu(groups);
        setMenuLoaded(true);
      })
      .catch(() => {
        publicReq('GET', '/menu/public')
          .then(r => {
            const groups = (r.data || []).map(g => ({
              ...g,
              items: (g.items || []).map(normaliseItem),
            }));
            setMenu(groups);
            setMenuLoaded(true);
          })
          .catch(e => { setError(e.message); setMenuLoaded(true); });
      });
  }, []);

  // ── Live order status polling ───────────────────────────────
  const pollStatus = useCallback(async () => {
    if (!order?.id) return;
    try {
      const r = await publicReq('GET', `/public/orders/${order.id}/status`);
      setOrder(r.data);
      if (['completed', 'cancelled'].includes(r.data.status)) {
        clearInterval(pollRef.current);
      }
    } catch { }
  }, [order?.id]);

  useEffect(() => {
    if (order?.id && view === 'status') {
      pollRef.current = setInterval(pollStatus, 5000);
      return () => clearInterval(pollRef.current);
    }
  }, [order?.id, view, pollStatus]);

  // ── Cart helpers ────────────────────────────────────────────
  function addToCart(item) {

    setCart(prev => {

      const existing = prev.find(c => c.id === item.id)

      if (existing) {

        if (existing.qty >= item.stock_quantity) {
          toast.error(`Only ${item.stock_quantity} available`)
          return prev
        }

        return prev.map(c =>
          c.id === item.id
            ? { ...c, qty: c.qty + 1 }
            : c
        )
      }

      return [...prev, { ...item, qty: 1 }]
    })
  }

  function setQty(id, qty) {

    const item = menu
      .flatMap(g => g.items)
      .find(i => i.id === id)

    if (!item) return

    if (qty > item.stock_quantity) {
      qty = item.stock_quantity
    }

    setCart(prev => {

      if (qty <= 0) {
        return prev.filter(c => c.id !== id)
      }

      const exists = prev.find(c => c.id === id)

      if (!exists) return prev

      return prev.map(c =>
        c.id === id
          ? { ...c, qty }
          : c
      )

    })
  }

  function validatePhone(phone) {

  if (!phone) {
    return "WhatsApp number is required";
  }

  if (!/^[6-9]\d{9}$/.test(phone)) {
    return "Enter valid 10-digit mobile number";
  }

  return "";
}

  const cartCount = cart.reduce((s, i) => s + i.qty, 0);
  // All these are guaranteed floats after normaliseItem
  const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
  const tax = cart.reduce((s, i) => s + (i.price * i.qty * i.gst_percentage / 100), 0);
  const total = subtotal + tax;

  // ── Place order ─────────────────────────────────────────────
  // Key logic: if a table already has an active unpaid order → merge items into it
  // Only create a NEW order when no active order exists on this table
  async function placeOrder() {
    const error = validatePhone(customer.phone)

    if (error) {
      setPhoneError(error)
      toast.error(error)
      return
    }
    if (!cart.length) return;
    setPlacing(true);
    setError('');

    try {
      const slug = getSlug();

      // Build customer notes string
      const customerInfo = [
        customer.name ? `Customer: ${customer.name}` : '',
        customer.phone ? `Phone: ${customer.phone}` : '',
        notes.trim() ? notes.trim() : '',
      ].filter(Boolean).join(' | ');

      const payload = {
        order_type: qr.orderType,
        qr_token: qr.qrToken || undefined,
        table_number: qr.tableNumber || undefined,
        room_number: qr.roomNumber || undefined,
        customer_name: customer.name || undefined,
        customer_phone: customer.phone || undefined,
        notes: customerInfo || undefined,
        items: cart.map(i => ({ menu_item_id: i.id, quantity: i.qty })),
      };

      const r = await publicReq('POST', `/public/${slug}/orders`, payload);
      setOrder(r.data);
      setCart([]);
      setView('status');
    } catch (e) {
      setError(e.message || 'Failed to place order. Please try again.');
    } finally {
      setPlacing(false);
    }
  }

  // ── Cancel order ────────────────────────────────────────────
  async function cancelOrder() {
    if (!order?.id || cancelling) return;
    if (!window.confirm('Cancel this order?')) return;
    setCancelling(true);
    try {
      await publicReq('PATCH', `/public/orders/${order.id}/cancel`, {});
      // Refresh status
      const r = await publicReq('GET', `/public/orders/${order.id}/status`);
      setOrder(r.data);
    } catch (e) {
      setError(e.message || 'Could not cancel. Please ask staff.');
    } finally {
      setCancelling(false);
    }
  }

  // ── Computed menu lists ─────────────────────────────────────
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

  const hotelName = process.env.REACT_APP_HOTEL_NAME || 'Hotel';

  // ── Quantity button style ───────────────────────────────────
  const qtyBtn = (accent) => ({
    width: 30, height: 30, borderRadius: '50%', border: 'none',
    background: accent ? 'var(--gold-glow)' : 'var(--card3)',
    color: accent ? 'var(--gold-lt)' : 'var(--cream)',
    fontSize: 18, cursor: 'pointer', display: 'flex',
    alignItems: 'center', justifyContent: 'center',
    outline: accent ? '1px solid var(--gold-rim)' : '1px solid rgba(255,248,230,.08)',
    fontFamily: 'inherit',
  });

  return (
    <div className="cust-page">

      {/* ── Hero ── */}
      <div className="cust-hero">
        <div className="cust-hero-name">{hotelName}</div>
        <div className="cust-hero-sub">
          {qr.tableNumber && `Table ${qr.tableNumber}`}
          {qr.roomNumber && `Room ${qr.roomNumber}`}
          {!qr.tableNumber && !qr.roomNumber && !qr.qrToken && 'Self-order Menu'}
          {qr.qrToken && !qr.tableNumber && !qr.roomNumber && 'Dine-in Order'}
        </div>
      </div>

      {/* ── Loading (while fetching server session) ── */}
      {view === 'loading' && (
        <div style={{ textAlign: 'center', padding: '60px 20px', color: 'var(--cream4)' }}>
          <div style={{ fontSize: 32, marginBottom: 16, animation: 'spin 1s linear infinite', display: 'inline-block' }}>⏳</div>
          <div style={{ fontSize: 14 }}>Loading…</div>
        </div>
      )}

      {/* ── Tab Nav ── */}
      {view !== 'loading' && (
        <div className="cust-cat-nav" style={{ justifyContent: 'center', gap: 12 }}>
          {[
            detailsOk && { key: 'menu', label: '🍴 Menu' },
            detailsOk && { key: 'cart', label: `🛒 Cart${cartCount > 0 ? ` (${cartCount})` : ''}` },
            order && { key: 'status', label: '📍 Order Status' },
          ].filter(Boolean).map(t => (
            <button key={t.key} onClick={() => setView(t.key)}
              className={`cat-chip${view === t.key ? ' active' : ''}`}>
              {t.label}
            </button>
          ))}
        </div>
      )}

      {/* ════════════════════════════════════════
          STEP 0: Customer Details
      ════════════════════════════════════════ */}
      {view === 'details' && (
        <div style={{ padding: '24px 20px', maxWidth: 420, margin: '0 auto' }}>
          <div style={{
            background: 'linear-gradient(135deg,rgba(201,147,58,.1),rgba(201,147,58,.04))',
            border: '1px solid rgba(201,147,58,.2)', borderRadius: 16, padding: '20px 18px',
            marginBottom: 20,
          }}>
            <div style={{
              fontSize: 22, fontFamily: 'Playfair Display,serif', fontWeight: 700,
              color: 'var(--gold-lt)', marginBottom: 6
            }}>
              Welcome! 👋
            </div>
            <div style={{ fontSize: 13, color: 'var(--cream3)', lineHeight: 1.6 }}>
              Please share your name and phone number so we can update you on WhatsApp when your order is ready.
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <label style={{
                fontSize: 11, color: 'var(--cream4)', display: 'block',
                marginBottom: 4, textTransform: 'uppercase', letterSpacing: '1px'
              }}>
                Your Name *
              </label>
              <input
                className="field-inp"
                value={customer.name}
                onChange={e => setCustomer(c => ({ ...c, name: e.target.value }))}
                placeholder="e.g. Rahul Sharma"
                autoFocus
                maxLength={60}
                style={{ fontSize: 15 }}
              />
            </div>
            <div>
              <label style={{
                fontSize: 11, color: 'var(--cream4)', display: 'block',
                marginBottom: 4, textTransform: 'uppercase', letterSpacing: '1px'
              }}>
                WhatsApp Number *
              </label>
              <input
                className="field-inp"
                type="tel"
                value={customer.phone}
                onChange={(e) => {

                  const value = e.target.value
                    .replace(/\D/g, '')     // remove non digits
                    .slice(0, 10)           // max 10 digits

                  setCustomer(c => ({
                    ...c,
                    phone: value
                  }))

                  const error = validatePhone(value)
                  setPhoneError(error)
                }}
                placeholder="10-digit mobile number"
                maxLength={15}
                style={{ fontSize: 15 }}

              />
              {phoneError && (
                <div
                  style={{
                    color: '#ff4d4f',
                    fontSize: 11,
                    marginTop: 4
                  }}
                >
                  {phoneError}
                </div>
              )}
              <div style={{ fontSize: 10, color: 'var(--cream4)', marginTop: 4 }}>
                📲 We'll send your order updates on WhatsApp
              </div>
            </div>
          </div>

          <button
            onClick={() => {
              if (!customer.name.trim()) { setError('Please enter your name'); return; }
              if (!customer.phone.trim() || customer.phone.replace(/\D/g, '').length < 10) {
                setError('Please enter a valid 10-digit phone number'); return;
              }
              setError('');
              setDetailsOk(true);
              setView('menu');
            }}
            style={{
              width: '100%', marginTop: 20, padding: '15px', borderRadius: 14,
              background: 'linear-gradient(135deg,var(--gold),var(--gold-dk))',
              border: 'none', color: '#0c0a07', fontWeight: 900, fontSize: 16,
              cursor: 'pointer', fontFamily: 'inherit',
            }}>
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
          <div style={{ padding: '10px 16px 0' }}>
            <input className="search-bar" placeholder="Search menu…" value={search}
              onChange={e => setSearch(e.target.value)} />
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
              <div style={{ textAlign: 'center', padding: 40, color: 'var(--cream4)' }}>Loading menu…</div>
            )}

            {menuLoaded && (
              !catFilter && !search ? (
                menu.map(group => (
                  <div key={group.id}>
                    <div className="form-section" style={{ margin: '16px 0 8px', paddingLeft: 0 }}>
                      {group.name}
                    </div>
                    {/* In-stock items */}
                    {group.items.filter(i => i.stock_quantity > 0).map(item => (
                      <MenuItem key={item.id} item={item}
                        qty={cart.find(c => c.id === item.id)?.qty || 0}
                        onAdd={() => addToCart(item)}
                        onSetQty={q => setQty(item.id, q)} />
                    ))}
                    {/* Out-of-stock — shown greyed at bottom of category */}
                    {group.items.filter(i => i.stock_quantity <= 0).map(item => (
                      <div key={item.id} className="cust-item-card" style={{ opacity: .38, cursor: 'not-allowed' }}>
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
                  <div style={{ textAlign: 'center', color: 'var(--cream4)', padding: 32 }}>
                    <div style={{ fontSize: 40, marginBottom: 12 }}>🔍</div>No items found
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
            <div style={{ textAlign: 'center', color: 'var(--cream4)', padding: 48 }}>
              <div style={{ fontSize: 50, marginBottom: 16 }}>🛒</div>
              <div style={{ fontSize: 15 }}>Your cart is empty</div>
              <button className="btn btn-primary" style={{ marginTop: 20 }}
                onClick={() => setView('menu')}>Browse Menu</button>
            </div>
          ) : (
            <>
              {/* Customer info pill */}
              <div style={{
                display: 'flex', alignItems: 'center', gap: 8,
                background: 'rgba(76,175,130,.08)', border: '1px solid rgba(76,175,130,.2)',
                borderRadius: 10, padding: '8px 12px', marginBottom: 14, fontSize: 12
              }}>
                <span>👤</span>
                <span style={{ color: 'var(--cream3)' }}>
                  <strong>{customer.name}</strong>
                  {customer.phone && <span style={{ color: 'var(--cream4)' }}> · 📱 {customer.phone}</span>}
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
                    background: 'var(--card)', border: 'var(--border)',
                    borderRadius: 'var(--r-lg)', padding: 13, marginBottom: 9,
                  }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 14, fontFamily: 'Playfair Display,serif' }}>
                        {item.name}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--cream4)', marginTop: 2 }}>
                        {INR(item.price)} × {item.qty} = <span style={{ color: 'var(--gold-lt)', fontWeight: 700 }}>{INR(item.price * item.qty)}</span>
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
                  fontSize: 11, color: 'var(--cream4)', display: 'block',
                  marginBottom: 5, textTransform: 'uppercase', letterSpacing: '1.5px'
                }}>
                  Special Instructions
                </label>
                <textarea className="field-ta" value={notes} onChange={e => setNotes(e.target.value)}
                  placeholder="Allergies, spice level, etc." rows={2} maxLength={200} />
              </div>

              {/* Bill Summary */}
              <div style={{
                background: 'var(--card)', border: 'var(--border)',
                borderRadius: 'var(--r-lg)', padding: 16, marginBottom: 16
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 6 }}>
                  <span style={{ color: 'var(--cream4)' }}>Subtotal</span><span>{INR(subtotal)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 10 }}>
                  <span style={{ color: 'var(--cream4)' }}>GST</span><span>{INR(tax)}</span>
                </div>
                <div style={{
                  display: 'flex', justifyContent: 'space-between',
                  fontWeight: 900, fontSize: 18, borderTop: 'var(--border)', paddingTop: 10
                }}>
                  <span>Total</span>
                  <span style={{ color: 'var(--gold-lt)' }}>{INR(total)}</span>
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
                  background: 'linear-gradient(135deg,var(--gold),var(--gold-dk))',
                  border: 'none', color: '#0c0a07', fontWeight: 900, fontSize: 16,
                  cursor: placing ? 'wait' : 'pointer',
                  opacity: placing ? .7 : 1,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
                  fontFamily: 'inherit',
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

              <div style={{ textAlign: 'center', fontSize: 11, color: 'var(--cream4)', marginTop: 10 }}>
                Payment at the counter or to your server
              </div>
            </>
          )}
        </div>
      )}

      {/* ════════════════════════════════════════
          STEP 3: Order Status View
      ════════════════════════════════════════ */}
      {view === 'status' && order && (
        <div style={{ padding: 20, maxWidth: 480, margin: '0 auto' }}>

          {/* ── AWAITING PAYMENT SCREEN ── */}
          {order.status === 'awaiting_payment' ? (
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 56, marginBottom: 10 }}>💳</div>
              <div style={{ fontSize: 20, fontWeight: 900, color: '#c06ef0', marginBottom: 8 }}>
                Payment Required
              </div>
              <div style={{ fontSize: 13, color: 'var(--cream3)', lineHeight: 1.7, marginBottom: 20 }}>
                Your order has been received but needs payment before it goes to the kitchen.
                Please show this screen or pay at the counter.
              </div>

              {/* Amount card */}
              <div style={{
                background: 'rgba(192,110,240,.12)', border: '2px solid rgba(192,110,240,.4)',
                borderRadius: 16, padding: '20px 24px', marginBottom: 20,
              }}>
                <div style={{
                  fontSize: 12, color: '#c06ef0', fontWeight: 700,
                  textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6
                }}>Order Total</div>
                <div style={{ fontSize: 38, fontWeight: 900, color: '#c06ef0' }}>
                  ₹{Number(parseFloat(order.total_amount || 0)).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </div>
                <div style={{ fontSize: 12, color: 'var(--cream4)', marginTop: 6 }}>
                  Order #{order.order_number}
                </div>
              </div>

              <div style={{
                background: 'rgba(76,175,130,.08)', border: '1px solid rgba(76,175,130,.2)',
                borderRadius: 10, padding: '12px 16px', marginBottom: 20,
                fontSize: 12, color: 'var(--cream3)', lineHeight: 1.6, textAlign: 'left',
              }}>
                <strong style={{ color: 'var(--green)' }}>What happens next?</strong><br />
                1. Pay at the counter (cash / card / UPI)<br />
                2. Staff will verify and confirm your payment<br />
                3. Your order will immediately go to the kitchen 🍳
              </div>

              <div style={{ fontSize: 11, color: 'var(--cream4)', marginTop: 8 }}>
                This page will automatically update once payment is confirmed.
              </div>
            </div>
          ) : (
            <>
              <OrderStatusCard order={order} />

              {/* Cancel button — only for new/preparing orders */}
              {['new', 'preparing'].includes(order.status) && (
                <div style={{ marginTop: 14, textAlign: 'center' }}>
                  <button
                    onClick={cancelOrder}
                    disabled={cancelling}
                    style={{
                      padding: '9px 20px', borderRadius: 10, fontSize: 13, fontWeight: 700,
                      background: 'rgba(224,85,85,.1)', border: '1px solid rgba(224,85,85,.3)',
                      color: 'var(--red)', cursor: cancelling ? 'wait' : 'pointer',
                      fontFamily: 'inherit',
                    }}>
                    {cancelling ? 'Cancelling…' : '✕ Cancel Order'}
                  </button>
                  <div style={{ fontSize: 10, color: 'var(--cream4)', marginTop: 5 }}>
                    Can only cancel before order is ready
                  </div>
                </div>
              )}
            </>
          )}

          {/* Customer ↔ Staff notes */}
          <div style={{
            marginTop: 20, background: 'var(--card2)', borderRadius: 14,
            border: '1px solid rgba(255,248,230,.07)', padding: 16
          }}>
            <div style={{
              fontSize: 12, fontWeight: 700, color: 'var(--cream3)', marginBottom: 12,
              display: 'flex', alignItems: 'center', gap: 6
            }}>
              <span>💬</span> Notes / Requests
              {custComments.length > 0 && (
                <span style={{
                  background: 'var(--gold-glow)', color: 'var(--gold-lt)',
                  border: '1px solid var(--gold-rim)', borderRadius: 99,
                  padding: '1px 7px', fontSize: 10
                }}>{custComments.length}</span>
              )}
            </div>
            <div style={{
              maxHeight: 200, overflowY: 'auto', display: 'flex',
              flexDirection: 'column', gap: 8, marginBottom: 12
            }}>
              {custComments.length === 0 ? (
                <div style={{ textAlign: 'center', color: 'var(--cream4)', fontSize: 12, padding: '12px 0' }}>
                  Have a special request? Write us a note!
                </div>
              ) : custComments.map(cc => (
                <div key={cc.id} style={{
                  padding: '8px 12px', borderRadius: 10, fontSize: 12,
                  background: cc.is_customer ? 'linear-gradient(135deg,rgba(201,147,58,.18),rgba(201,147,58,.08))' : 'var(--card3)',
                  border: cc.is_customer ? '1px solid var(--gold-rim)' : '1px solid rgba(255,248,230,.07)',
                  alignSelf: cc.is_customer ? 'flex-end' : 'flex-start',
                  maxWidth: '85%',
                }}>
                  <div style={{ fontSize: 9, color: 'var(--cream4)', marginBottom: 3 }}>
                    {cc.is_customer ? `👤 ${customer.name || 'You'}` : '🏨 Staff'} · {new Date(cc.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                  <div style={{ color: 'var(--cream)', lineHeight: 1.5 }}>{cc.body}</div>
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                value={custNote}
                onChange={e => setCustNote(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && sendNote()}
                placeholder="Type a request or note…"
                style={{
                  flex: 1, padding: '8px 12px', borderRadius: 10,
                  background: 'var(--card3)', border: '1px solid rgba(255,248,230,.08)',
                  color: 'var(--cream)', fontSize: 12, fontFamily: 'inherit', outline: 'none',
                }}
              />
              <button onClick={sendNote} disabled={!custNote.trim() || sendingNote}
                style={{
                  padding: '8px 14px', borderRadius: 10, fontSize: 13, fontWeight: 700,
                  background: custNote.trim() ? 'var(--gold)' : 'var(--card4)',
                  color: custNote.trim() ? '#1a0e00' : 'var(--cream4)',
                  border: 'none', cursor: custNote.trim() ? 'pointer' : 'default',
                  transition: 'all .15s', fontFamily: 'inherit',
                }}>
                {sendingNote ? '…' : '▲'}
              </button>
            </div>
          </div>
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
        <div style={{ fontSize: 10, color: 'var(--cream4)', marginTop: 3 }}>GST {item.gst_percentage}%</div>
      </div>
      <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: 12 }}>
        <div className="cust-item-price">{INR(item.price)}</div>
        {qty > 0 ? (
          <div style={{ display: 'flex', gap: 7, alignItems: 'center', marginTop: 8, justifyContent: 'flex-end' }}>
            <button onClick={e => { e.stopPropagation(); onSetQty(qty - 1); }}
              style={{
                width: 28, height: 28, borderRadius: '50%', background: 'var(--card3)',
                border: 'var(--border)', color: 'var(--cream)', cursor: 'pointer', fontSize: 16,
                display: 'flex', alignItems: 'center', justifyContent: 'center'
              }}>−</button>
            <span style={{ fontWeight: 700, fontSize: 14, minWidth: 16, textAlign: 'center' }}>{qty}</span>
            <button onClick={e => { e.stopPropagation(); onSetQty(qty + 1); }}
              style={{
                width: 28, height: 28, borderRadius: '50%', background: 'var(--gold-glow)',
                border: '1px solid var(--gold-rim)', color: 'var(--gold-lt)', cursor: 'pointer', fontSize: 16,
                display: 'flex', alignItems: 'center', justifyContent: 'center'
              }}>+</button>
          </div>
        ) : (
          <div style={{
            marginTop: 8, fontSize: 12, fontWeight: 700,
            color: 'var(--gold-lt)', background: 'var(--gold-glow)',
            border: '1px solid var(--gold-rim)', borderRadius: 'var(--r-full)',
            padding: '3px 10px', display: 'inline-block',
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
        fontSize: 64, marginBottom: 16,
        animation: order.status === 'preparing' ? 'pulse 2s ease infinite' : 'none',
      }}>
        {meta.icon}
      </div>
      <div style={{
        fontSize: 22, fontWeight: 700,
        fontFamily: 'Playfair Display,serif',
        color: meta.color, marginBottom: 6,
      }}>
        {meta.label}
      </div>
      <div style={{ fontSize: 13, color: 'var(--cream4)', marginBottom: 24 }}>
        Order {order.order_number} · {elapsed}m ago
      </div>

      <div style={{ background: 'var(--card3)', borderRadius: 'var(--r-full)', height: 8, marginBottom: 28, overflow: 'hidden' }}>
        <div style={{
          height: '100%', borderRadius: 'var(--r-full)',
          background: `linear-gradient(90deg,var(--gold),${meta.color})`,
          width: `${meta.pct}%`,
          transition: 'width 1s ease',
        }} />
      </div>

      <div style={{ background: 'var(--card)', border: 'var(--border)', borderRadius: 'var(--r-lg)', padding: 16, textAlign: 'left' }}>
        <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '2px', color: 'var(--cream4)', marginBottom: 10 }}>Your Order</div>
        {(order.items || []).map((i, idx) => (
          <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', borderBottom: 'var(--border2)', fontSize: 13 }}>
            <span>{i.item_name} <span style={{ color: 'var(--cream4)' }}>×{i.quantity}</span></span>
            <span style={{ color: 'var(--gold-lt)', fontWeight: 700 }}>
              {INR((parseFloat(i.subtotal) || 0) + (parseFloat(i.tax_amount) || 0))}
            </span>
          </div>
        ))}
        <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 900, fontSize: 15, marginTop: 10 }}>
          <span>Total</span>
          <span style={{ color: 'var(--gold-lt)' }}>{INR(order.total_amount)}</span>
        </div>
      </div>

      {order.status === 'completed' && (
        <div className="alert" style={{
          marginTop: 16, background: 'var(--green-s)',
          border: '1px solid rgba(76,175,130,.2)', color: 'var(--green)', justifyContent: 'center'
        }}>
          ✅ Thank you! Enjoy your meal.
        </div>
      )}
      {order.status === 'cancelled' && (
        <div className="alert alert-warn" style={{ marginTop: 16, justifyContent: 'center' }}>
          This order was cancelled. Please contact staff.
        </div>
      )}
      <div style={{ fontSize: 11, color: 'var(--cream4)', marginTop: 20, lineHeight: 1.8 }}>
        {order.status !== 'completed' && order.status !== 'cancelled' && (
          <>Auto-refreshing every 5s<br /></>
        )}
        Order placed at {new Date(order.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
      </div>
    </div>
  );
}