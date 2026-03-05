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

// Parse QR params: ?table=T2 or ?room=101&token=xxx
function useQRParams() {
  const params = new URLSearchParams(window.location.search);
  return {
    tableNumber: params.get('table'),
    roomNumber:  params.get('room'),
    orderType:   params.get('table') ? 'dine-in' : params.get('room') ? 'room-service' : 'takeaway',
  };
}

// Status colors/labels
const STATUS_META = {
  new:       { label: 'Order Received',  color: '#e0a030', icon: '📥', pct: 20  },
  preparing: { label: 'Being Prepared',  color: '#5b9cf6', icon: '👨‍🍳', pct: 55  },
  ready:     { label: 'Ready to Serve',  color: '#4caf82', icon: '🔔', pct: 80  },
  delivered: { label: 'On the Way!',     color: '#7fffd4', icon: '🛎️', pct: 95  },
  completed: { label: 'Delivered ✓',     color: '#4caf82', icon: '✅', pct: 100 },
  cancelled: { label: 'Cancelled',       color: '#e05555', icon: '❌', pct: 0   },
};

export default function CustomerMenuPage() {
  const qr = useQRParams();

  const [menu,      setMenu]      = useState([]);
  const [cart,      setCart]      = useState([]);
  const [catFilter, setCatFilter] = useState('');
  const [search,    setSearch]    = useState('');
  const [view,      setView]      = useState('menu'); // 'menu' | 'cart' | 'status'
  const [order,     setOrder]     = useState(null);   // placed order
  const [error,     setError]     = useState('');
  const [placing,   setPlacing]   = useState(false);
  const [notes,     setNotes]     = useState('');
  const pollRef = useRef(null);

  // Load public menu via public slug endpoint
  useEffect(() => {
    // Use env slug (hotel-specific), or extract from URL path /qr/:slug/:token
    const pathParts = window.location.pathname.split('/').filter(Boolean);
    const slug = process.env.REACT_APP_HOTEL_SLUG
      || (pathParts[0] === 'qr' ? pathParts[1] : null)
      || new URLSearchParams(window.location.search).get('hotel')
      || 'hotel';
    publicReq('GET', `/public/${slug}/menu`)
      .then(r => { setMenu(r.data || []); })
      .catch(() => {
        // fallback to authenticated menu endpoint  
        publicReq('GET', '/menu/public')
          .then(r => setMenu(r.data || []))
          .catch(e => setError(e.message));
      });
  }, []);

  // Live order status polling
  const pollStatus = useCallback(async () => {
    if (!order?.id) return;
    try {
      const r = await publicReq('GET', `/public/orders/${order.id}/status`);
      setOrder(r.data);
      // Stop polling when terminal state
      if (['completed', 'cancelled'].includes(r.data.status)) {
        clearInterval(pollRef.current);
      }
    } catch {}
  }, [order?.id]);

  useEffect(() => {
    if (order?.id && view === 'status') {
      pollRef.current = setInterval(pollStatus, 5000);
      return () => clearInterval(pollRef.current);
    }
  }, [order?.id, view, pollStatus]);

  // Cart helpers
  function addToCart(item) {
    if (item.stock_quantity <= 0) return;
    setCart(prev => {
      const ex = prev.find(c => c.id === item.id);
      if (ex) return prev.map(c => c.id === item.id ? { ...c, qty: c.qty + 1 } : c);
      return [...prev, { ...item, qty: 1 }];
    });
  }

  function setQty(id, qty) {
    if (qty <= 0) setCart(prev => prev.filter(c => c.id !== id));
    else setCart(prev => prev.map(c => c.id === id ? { ...c, qty } : c));
  }

  const cartCount = cart.reduce((s, i) => s + i.qty, 0);
  const subtotal  = cart.reduce((s, i) => s + i.price * i.qty, 0);
  const tax       = cart.reduce((s, i) => s + (i.price * i.qty * i.gst_percentage / 100), 0);
  const total     = subtotal + tax;

  async function placeOrder() {
    if (!cart.length) return;
    setPlacing(true);
    setError('');

    // We need the actual UUIDs — fetch rooms/tables to resolve
    try {
      let tableId = undefined;
      let roomId  = undefined;

      if (qr.orderType === 'dine-in' && qr.tableNumber) {
        // We'll pass table_number via notes since public API doesn't expose UUIDs
        // The backend needs a public endpoint — use notes workaround for MVP
      }

      const payload = {
        order_type: qr.orderType,
        notes: [
          qr.tableNumber ? `Table: ${qr.tableNumber}` : '',
          qr.roomNumber  ? `Room: ${qr.roomNumber}`   : '',
          notes          ? `Note: ${notes}`            : '',
        ].filter(Boolean).join(' | '),
        items: cart.map(i => ({ menu_item_id: i.id, quantity: i.qty })),
      };

      // For customer QR orders, use slug-based public endpoint
      const pathParts2 = window.location.pathname.split('/').filter(Boolean);
      const slug = process.env.REACT_APP_HOTEL_SLUG
        || (pathParts2[0] === 'qr' ? pathParts2[1] : null)
        || new URLSearchParams(window.location.search).get('hotel')
        || 'hotel';
      const r = await publicReq('POST', `/public/${slug}/orders`, payload);
      setOrder(r.data);
      setCart([]);
      setView('status');
    } catch (e) {
      setError(e.message || 'Failed to place order');
    } finally {
      setPlacing(false);
    }
  }

  const allItems = menu.flatMap(g => g.items || []);
  const filteredItems = allItems.filter(i => {
    const matchCat = !catFilter || i.category_id === catFilter;
    const matchSearch = !search || i.name.toLowerCase().includes(search.toLowerCase());
    return matchCat && matchSearch && i.stock_quantity > 0;
  });

  // Customer comments on order
  const [custComments, setCustComments] = useState([]);
  const [custNote, setCustNote] = useState('');
  const [sendingNote, setSendingNote] = useState(false);

  const loadOrderComments = useCallback(async () => {
    if (!order?.id) return;
    try {
      const r = await publicReq('GET', `/public/comments?order_id=${order.id}`);
      setCustComments(r.data || []);
    } catch {}
  }, [order?.id]);

  useEffect(() => {
    if (order?.id) loadOrderComments();
  }, [order?.id, loadOrderComments]);

  async function sendNote() {
    if (!custNote.trim() || !order?.id || sendingNote) return;
    setSendingNote(true);
    try {
      await publicReq('POST', '/public/comments', {
        order_id: order.id, body: custNote.trim(), customer_name: 'Customer',
      });
      setCustNote('');
      loadOrderComments();
    } catch {}
    finally { setSendingNote(false); }
  }

  const hotelName = process.env.REACT_APP_HOTEL_NAME || 'Hotel';

  return (
    <div className="cust-page">
      {/* ── Hero ── */}
      <div className="cust-hero">
        <div className="cust-hero-name">{hotelName}</div>
        <div className="cust-hero-sub">
          {qr.tableNumber  && `Table ${qr.tableNumber}`}
          {qr.roomNumber   && `Room ${qr.roomNumber}`}
          {!qr.tableNumber && !qr.roomNumber && 'Self-order Menu'}
        </div>
      </div>

      {/* ── Tab Nav ── */}
      <div className="cust-cat-nav" style={{ justifyContent:'center', gap:12 }}>
        {[
          { key:'menu',   label:'🍴 Menu'   },
          { key:'cart',   label:`🛒 Cart${cartCount > 0 ? ` (${cartCount})` : ''}` },
          order && { key:'status', label:'📍 Order Status' },
        ].filter(Boolean).map(t => (
          <button key={t.key} onClick={() => setView(t.key)}
            className={`cat-chip${view === t.key ? ' active' : ''}`}>
            {t.label}
          </button>
        ))}
      </div>

      {/* ── Menu View ── */}
      {view === 'menu' && (
        <>
          {/* Search */}
          <div style={{ padding:'10px 16px 0' }}>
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

          {/* Items */}
          <div className="cust-items">
            {error && (
              <div className="alert alert-warn">{error}</div>
            )}

            {/* Group by category if no filter/search */}
            {!catFilter && !search ? (
              menu.map(group => (
                <div key={group.id}>
                  <div className="form-section" style={{ margin:'16px 0 8px', paddingLeft:0 }}>{group.name}</div>
                  {group.items.filter(i => i.stock_quantity > 0).map(item => (
                    <MenuItem key={item.id} item={item}
                      qty={cart.find(c => c.id === item.id)?.qty || 0}
                      onAdd={() => addToCart(item)}
                      onSetQty={q => setQty(item.id, q)} />
                  ))}
                  {group.items.filter(i => i.stock_quantity <= 0).map(item => (
                    <div key={item.id} className="cust-item-card" style={{ opacity:.4, cursor:'not-allowed' }}>
                      <div className="cust-item-info">
                        <div className="cust-item-name">{item.name}</div>
                        <div className="cust-item-desc">{item.description}</div>
                      </div>
                      <div style={{ textAlign:'right', flexShrink:0 }}>
                        <div className="cust-item-price">{INR(item.price)}</div>
                        <div style={{ fontSize:10, color:'var(--red)', marginTop:2 }}>Out of stock</div>
                      </div>
                    </div>
                  ))}
                </div>
              ))
            ) : (
              filteredItems.map(item => (
                <MenuItem key={item.id} item={item}
                  qty={cart.find(c => c.id === item.id)?.qty || 0}
                  onAdd={() => addToCart(item)}
                  onSetQty={q => setQty(item.id, q)} />
              ))
            )}

            {filteredItems.length === 0 && !(!catFilter && !search) && (
              <div style={{ textAlign:'center', color:'var(--cream4)', padding:32 }}>
                <div style={{ fontSize:40, marginBottom:12 }}>🔍</div>
                No items found
              </div>
            )}
          </div>
        </>
      )}

      {/* ── Cart View ── */}
      {view === 'cart' && (
        <div style={{ padding:16, maxWidth:520, margin:'0 auto' }}>
          {cart.length === 0 ? (
            <div style={{ textAlign:'center', color:'var(--cream4)', padding:48 }}>
              <div style={{ fontSize:50, marginBottom:16 }}>🛒</div>
              <div style={{ fontSize:15 }}>Your cart is empty</div>
              <button className="btn btn-primary" style={{ marginTop:20 }}
                onClick={() => setView('menu')}>Browse Menu</button>
            </div>
          ) : (
            <>
              <div style={{ marginBottom:16 }}>
                {cart.map(item => (
                  <div key={item.id} style={{
                    display:'flex', alignItems:'center', gap:12,
                    background:'var(--card)', border:'var(--border)',
                    borderRadius:'var(--r-lg)', padding:13, marginBottom:9,
                  }}>
                    <div style={{ flex:1, minWidth:0 }}>
                      <div style={{ fontWeight:700, fontSize:14, fontFamily:'Playfair Display,serif' }}>{item.name}</div>
                      <div style={{ fontSize:12, color:'var(--cream4)', marginTop:2 }}>
                        {INR(item.price)} × {item.qty} = <span style={{ color:'var(--gold-lt)', fontWeight:700 }}>{INR(item.price * item.qty)}</span>
                      </div>
                    </div>
                    <div style={{ display:'flex', gap:8, alignItems:'center', flexShrink:0 }}>
                      <button onClick={() => setQty(item.id, item.qty - 1)}
                        style={{ width:32, height:32, borderRadius:'50%', background:'var(--card3)', border:'var(--border)', color:'var(--cream)', fontSize:18, cursor:'pointer' }}>
                        −
                      </button>
                      <span style={{ fontWeight:700, fontSize:15, minWidth:20, textAlign:'center' }}>{item.qty}</span>
                      <button onClick={() => setQty(item.id, item.qty + 1)}
                        style={{ width:32, height:32, borderRadius:'50%', background:'var(--gold-glow)', border:'1px solid var(--gold-rim)', color:'var(--gold-lt)', fontSize:18, cursor:'pointer' }}>
                        +
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Order Notes */}
              <div style={{ marginBottom:14 }}>
                <label style={{ fontSize:11, color:'var(--cream4)', display:'block', marginBottom:5, textTransform:'uppercase', letterSpacing:'1.5px' }}>
                  Special Instructions
                </label>
                <textarea className="field-ta" value={notes} onChange={e => setNotes(e.target.value)}
                  placeholder="Allergies, spice level, etc." rows={2} maxLength={200} />
              </div>

              {/* Bill Summary */}
              <div style={{ background:'var(--card)', border:'var(--border)', borderRadius:'var(--r-lg)', padding:16, marginBottom:16 }}>
                <div style={{ display:'flex', justifyContent:'space-between', fontSize:13, marginBottom:6 }}>
                  <span style={{ color:'var(--cream4)' }}>Subtotal</span><span>{INR(subtotal)}</span>
                </div>
                <div style={{ display:'flex', justifyContent:'space-between', fontSize:13, marginBottom:10 }}>
                  <span style={{ color:'var(--cream4)' }}>GST</span><span>{INR(tax)}</span>
                </div>
                <div style={{ display:'flex', justifyContent:'space-between', fontWeight:900, fontSize:18, borderTop:'var(--border)', paddingTop:10 }}>
                  <span>Total</span>
                  <span style={{ color:'var(--gold-lt)' }}>{INR(total)}</span>
                </div>
              </div>

              {error && (
                <div className="alert alert-warn" style={{ marginBottom:12 }}>{error}</div>
              )}

              <button
                onClick={placeOrder}
                disabled={placing}
                style={{
                  width:'100%', padding:'16px', borderRadius:'var(--r-lg)',
                  background:'linear-gradient(135deg,var(--gold),var(--gold-dk))',
                  border:'none', color:'#0c0a07', fontWeight:900, fontSize:16,
                  cursor: placing ? 'wait' : 'pointer',
                  opacity: placing ? .7 : 1,
                  display:'flex', alignItems:'center', justifyContent:'center', gap:10,
                }}>
                {placing ? (
                  <>
                    <div style={{ width:18, height:18, border:'2px solid rgba(0,0,0,.3)', borderTop:'2px solid #0c0a07', borderRadius:'50%', animation:'spin .6s linear infinite' }} />
                    Placing Order…
                  </>
                ) : (
                  `Place Order — ${INR(total)}`
                )}
              </button>

              <div style={{ textAlign:'center', fontSize:11, color:'var(--cream4)', marginTop:10 }}>
                Payment at the counter or to your server
              </div>
            </>
          )}
        </div>
      )}

      {/* ── Status View ── */}
      {view === 'status' && order && (
        <div style={{ padding:20, maxWidth:480, margin:'0 auto' }}>
          <OrderStatusCard order={order} />
          {/* Customer ↔ Staff notes */}
          <div style={{ marginTop:20, background:'var(--card2)', borderRadius:14,
            border:'1px solid rgba(255,248,230,.07)', padding:16 }}>
            <div style={{ fontSize:12, fontWeight:700, color:'var(--cream3)', marginBottom:12,
              display:'flex', alignItems:'center', gap:6 }}>
              <span>💬</span> Notes / Requests
              {custComments.length > 0 && (
                <span style={{ background:'var(--gold-glow)', color:'var(--gold-lt)',
                  border:'1px solid var(--gold-rim)', borderRadius:99,
                  padding:'1px 7px', fontSize:10 }}>{custComments.length}</span>
              )}
            </div>
            {/* Comments feed */}
            <div style={{ maxHeight:200, overflowY:'auto', display:'flex',
              flexDirection:'column', gap:8, marginBottom:12 }}>
              {custComments.length === 0 ? (
                <div style={{ textAlign:'center', color:'var(--cream4)', fontSize:12, padding:'12px 0' }}>
                  Have a special request? Write us a note!
                </div>
              ) : custComments.map(cc => (
                <div key={cc.id} style={{
                  padding:'8px 12px', borderRadius:10, fontSize:12,
                  background: cc.is_customer ? 'linear-gradient(135deg,rgba(201,147,58,.18),rgba(201,147,58,.08))' : 'var(--card3)',
                  border: cc.is_customer ? '1px solid var(--gold-rim)' : '1px solid rgba(255,248,230,.07)',
                  alignSelf: cc.is_customer ? 'flex-end' : 'flex-start',
                  maxWidth:'85%',
                }}>
                  <div style={{ fontSize:9, color:'var(--cream4)', marginBottom:3 }}>
                    {cc.is_customer ? '👤 You' : '🏨 Staff'} · {new Date(cc.created_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}
                  </div>
                  <div style={{ color:'var(--cream)', lineHeight:1.5 }}>{cc.body}</div>
                </div>
              ))}
            </div>
            {/* Input */}
            <div style={{ display:'flex', gap:8, alignItems:'center' }}>
              <input
                value={custNote}
                onChange={e => setCustNote(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && sendNote()}
                placeholder="Type a request or note…"
                style={{
                  flex:1, padding:'8px 12px', borderRadius:10,
                  background:'var(--card3)', border:'1px solid rgba(255,248,230,.08)',
                  color:'var(--cream)', fontSize:12, fontFamily:'inherit', outline:'none',
                }}
              />
              <button onClick={sendNote} disabled={!custNote.trim() || sendingNote}
                style={{
                  padding:'8px 14px', borderRadius:10, fontSize:13, fontWeight:700,
                  background: custNote.trim() ? 'var(--gold)' : 'var(--card4)',
                  color: custNote.trim() ? '#1a0e00' : 'var(--cream4)',
                  border:'none', cursor: custNote.trim() ? 'pointer' : 'default',
                  transition:'all .15s', fontFamily:'inherit',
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
        {item.description && (
          <div className="cust-item-desc">{item.description}</div>
        )}
        <div style={{ fontSize:10, color:'var(--cream4)', marginTop:3 }}>GST {item.gst_percentage}%</div>
      </div>
      <div style={{ textAlign:'right', flexShrink:0, marginLeft:12 }}>
        <div className="cust-item-price">{INR(item.price)}</div>
        {qty > 0 ? (
          <div style={{ display:'flex', gap:7, alignItems:'center', marginTop:8, justifyContent:'flex-end' }}>
            <button onClick={e => { e.stopPropagation(); onSetQty(qty - 1); }}
              style={{ width:28, height:28, borderRadius:'50%', background:'var(--card3)', border:'var(--border)', color:'var(--cream)', cursor:'pointer', fontSize:16 }}>
              −
            </button>
            <span style={{ fontWeight:700, fontSize:14, minWidth:16, textAlign:'center' }}>{qty}</span>
            <button onClick={e => { e.stopPropagation(); onSetQty(qty + 1); }}
              style={{ width:28, height:28, borderRadius:'50%', background:'var(--gold-glow)', border:'1px solid var(--gold-rim)', color:'var(--gold-lt)', cursor:'pointer', fontSize:16 }}>
              +
            </button>
          </div>
        ) : (
          <div style={{
            marginTop:8, fontSize:12, fontWeight:700,
            color:'var(--gold-lt)', background:'var(--gold-glow)',
            border:'1px solid var(--gold-rim)', borderRadius:'var(--r-full)',
            padding:'3px 10px', display:'inline-block',
          }}>
            + Add
          </div>
        )}
      </div>
    </div>
  );
}

// ── Order Status Card ──────────────────────────────────────
function OrderStatusCard({ order }) {
  const meta    = STATUS_META[order.status] || STATUS_META.new;
  const elapsed = Math.floor((Date.now() - new Date(order.created_at)) / 60000);

  return (
    <div style={{ textAlign:'center' }}>
      {/* Status icon + animation */}
      <div style={{
        fontSize:64, marginBottom:16,
        animation: order.status === 'preparing' ? 'pulse 2s ease infinite' : 'none',
      }}>
        {meta.icon}
      </div>

      <div style={{
        fontSize:22, fontWeight:700,
        fontFamily:'Playfair Display,serif',
        color: meta.color, marginBottom:6,
      }}>
        {meta.label}
      </div>

      <div style={{ fontSize:13, color:'var(--cream4)', marginBottom:24 }}>
        Order {order.order_number} · {elapsed}m ago
      </div>

      {/* Progress bar */}
      <div style={{ background:'var(--card3)', borderRadius:'var(--r-full)', height:8, marginBottom:28, overflow:'hidden' }}>
        <div style={{
          height:'100%', borderRadius:'var(--r-full)',
          background:`linear-gradient(90deg,var(--gold),${meta.color})`,
          width:`${meta.pct}%`,
          transition:'width 1s ease',
        }} />
      </div>

      {/* Order summary */}
      <div style={{ background:'var(--card)', border:'var(--border)', borderRadius:'var(--r-lg)', padding:16, textAlign:'left' }}>
        <div style={{ fontSize:10, textTransform:'uppercase', letterSpacing:'2px', color:'var(--cream4)', marginBottom:10 }}>Your Order</div>
        {(order.items || []).map((i, idx) => (
          <div key={idx} style={{ display:'flex', justifyContent:'space-between', padding:'5px 0', borderBottom:'var(--border2)', fontSize:13 }}>
            <span>{i.item_name} <span style={{ color:'var(--cream4)' }}>×{i.quantity}</span></span>
            <span style={{ color:'var(--gold-lt)', fontWeight:700 }}>{INR(i.subtotal + i.tax_amount)}</span>
          </div>
        ))}
        <div style={{ display:'flex', justifyContent:'space-between', fontWeight:900, fontSize:15, marginTop:10 }}>
          <span>Total</span>
          <span style={{ color:'var(--gold-lt)' }}>{INR(order.total_amount)}</span>
        </div>
      </div>

      {order.status === 'completed' && (
        <div className="alert" style={{ marginTop:16, background:'var(--green-s)', border:'1px solid rgba(76,175,130,.2)', color:'var(--green)', justifyContent:'center' }}>
          ✅ Thank you! Enjoy your meal.
        </div>
      )}

      {order.status === 'cancelled' && (
        <div className="alert alert-warn" style={{ marginTop:16, justifyContent:'center' }}>
          This order was cancelled. Please contact staff.
        </div>
      )}

      <div style={{ fontSize:11, color:'var(--cream4)', marginTop:20, lineHeight:1.8 }}>
        {order.status !== 'completed' && order.status !== 'cancelled' && (
          <>Auto-refreshing every 5s<br /></>
        )}
        Order placed at {new Date(order.created_at).toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' })}
      </div>
    </div>
  );
}