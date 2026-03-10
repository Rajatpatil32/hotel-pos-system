import { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../../utils/api';
import { INR, Badge, Modal, Spinner, EmptyState, SkeletonCard } from '../../components/shared';
import { useToast } from '../../context/ToastContext';
import CommentsPanel from '../../components/shared/CommentsPanel';
import { useAuth } from '../../context/AuthContext';
import { useLang } from '../../context/LangContext';

const STATUSES = ['new','preparing','ready','delivered','completed','cancelled','awaiting_payment'];
const STATUS_LABEL = { new:'New', preparing:'Prep', ready:'Ready', delivered:'Deliv', completed:'Done', cancelled:'Cancel' };

// Use local date (not UTC) — avoids wrong date for IST users at early morning hours
const d = new Date();
const TODAY = d.getFullYear() + '-' +
  String(d.getMonth() + 1).padStart(2, '0') + '-' +
  String(d.getDate()).padStart(2, '0');

const qtyBtn = {
  width:32, height:32, borderRadius:6, flexShrink:0,
  background:'var(--card3)', border:'1px solid rgba(255,248,230,.08)',
  color:'var(--cream)', fontSize:16, fontWeight:700, cursor:'pointer',
  display:'flex', alignItems:'center', justifyContent:'center', fontFamily:'inherit',
};

/* ─────────────────────────────────────────
   ORDERS PAGE
───────────────────────────────────────── */
export default function OrdersPage({ createMode = false }) {
  const toast = useToast();
  const { user } = useAuth();
  const [orders,     setOrders]   = useState([]);
  const [loading,    setLoading]  = useState(true);
  const [filter,     setFilter]   = useState({ status:'', order_type:'', date: TODAY });
  const [search,     setSearch]   = useState('');
  const [showCreate, setCreate]   = useState(createMode);
  const [invoice,    setInvoice]  = useState(null);
  const [payOrder,   setPayOrder] = useState(null);
  const [approveOrder, setApproveOrder] = useState(null); // awaiting_payment order
  const [mainTab,    setMainTab]  = useState('orders'); // 'orders' | 'tables'
  const [staffList,  setStaffList] = useState([]);
  const [assignOrder, setAssignOrder] = useState(null); // order to assign staff to
  const [editOrder,   setEditOrder]   = useState(null); // order being edited

  const load = useCallback(async () => {
    try {
      const r = await api.orders(filter);
      setOrders(r.data);
    } catch (e) { toast(e.message, 'error'); }
    finally     { setLoading(false); }
  }, [filter]);

  // Load staff list once on mount (for assign-staff modal)
  useEffect(() => {
    api.listStaff().then(r => setStaffList(r.data || [])).catch(() => {});
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 8000);
    return () => clearInterval(id);
  }, [load]);

  const q = search.toLowerCase().trim();
  const shown = q
    ? orders.filter(o => {
        const hay = [o.order_number, o.guest_name, o.room_number,
          o.table_number, o.order_type, o.status,
          ...(o.items||[]).map(i => i.item_name),
        ].filter(Boolean).join(' ').toLowerCase();
        return hay.includes(q);
      })
    : orders;

  const active  = shown.filter(o => !['completed','cancelled'].includes(o.status));
  const history = shown.filter(o =>  ['completed','cancelled'].includes(o.status));

  return (
    <div className="page-body">

      {/* Top tabs: Orders / Tables */}
      {['admin','manager'].includes(user?.role) && (
        <div style={{ display:'flex', gap:6, marginBottom:14 }}>
          <button className={`btn${mainTab==='orders'?' btn-primary':' btn-ghost'}`}
            onClick={() => setMainTab('orders')}>📋 Orders</button>
          <button className={`btn${mainTab==='tables'?' btn-primary':' btn-ghost'}`}
            onClick={() => setMainTab('tables')}>🪑 Tables</button>
        </div>
      )}

      {/* Tables Management */}
      {mainTab === 'tables' && <TablesManager toast={toast} user={user}/>}

      {/* Orders tab */}
      {mainTab === 'orders' && (<>
      {/* Search */}
      <div style={{ position:'relative', marginBottom:10 }}>
        <span style={{ position:'absolute', left:13, top:'50%', transform:'translateY(-50%)',
          fontSize:14, pointerEvents:'none', zIndex:1 }}>🔍</span>
        <input type="search" className="search-bar"
          style={{ paddingLeft:38, paddingRight: search ? 36 : 16 }}
          placeholder="Search orders, guest, room, items…"
          value={search} onChange={e => setSearch(e.target.value)} />
        {search && (
          <button onClick={() => setSearch('')} style={{
            position:'absolute', right:12, top:'50%', transform:'translateY(-50%)',
            background:'none', border:'none', color:'var(--cream4)',
            fontSize:13, cursor:'pointer', padding:4, lineHeight:1,
          }}>✕</button>
        )}
      </div>

      {/* Filters */}
      <div style={{ display:'flex', gap:8, marginBottom:16, flexWrap:'wrap', alignItems:'center' }}>
        <select className="field-sel" style={{ flex:'1 1 110px', width:'auto', minWidth:0 }}
          value={filter.status} onChange={e => setFilter(f => ({...f, status:e.target.value}))}>
          <option value="">All Status</option>
          {STATUSES.map(s => <option key={s} value={s}>{s[0].toUpperCase()+s.slice(1)}</option>)}
        </select>
        <select className="field-sel" style={{ flex:'1 1 110px', width:'auto', minWidth:0 }}
          value={filter.order_type} onChange={e => setFilter(f => ({...f, order_type:e.target.value}))}>
          <option value="">All Types</option>
          <option value="dine-in">Dine In</option>
          <option value="room-service">Room Service</option>
          <option value="takeaway">Takeaway</option>
        </select>
        <input type="date" className="field-inp"
          style={{ flex:'1 1 130px', width:'auto', minWidth:0 }}
          value={filter.date} onChange={e => setFilter(f => ({...f, date:e.target.value}))} />
        <button className="btn btn-ghost btn-sm" onClick={load} style={{ flexShrink:0 }}>↻</button>
        <button className="btn btn-primary" style={{ flexShrink:0, marginLeft:'auto' }}
          onClick={() => setCreate(true)}>+ New Order</button>
      </div>

      {/* ── Status Summary Pill Bar ── */}
      {!loading && shown.length > 0 && (
        <div style={{ display:'flex', gap:6, marginBottom:12, flexWrap:'wrap' }}>
          {[
            { s:'new',       label:'New',      color:'#e0a030' },
            { s:'awaiting_payment', label:'⏳ Awaiting Pay', color:'#c06ef0' },
            { s:'preparing', label:'Prep',     color:'#5b9cf6' },
            { s:'ready',     label:'Ready',    color:'#4caf82' },
            { s:'delivered', label:'Delivered',color:'#7fffd4' },
          ].map(({ s, label, color }) => {
            const n = shown.filter(o => o.status === s).length;
            if (!n) return null;
            return (
              <button key={s}
                onClick={() => setFilter(f => ({ ...f, status: filter.status === s ? '' : s }))}
                style={{
                  padding:'3px 11px', borderRadius:99, fontSize:11, fontWeight:700,
                  background:color+'20', border:'1px solid '+color+'55', color,
                  cursor:'pointer', fontFamily:'inherit', display:'flex', alignItems:'center', gap:5,
                  outline: filter.status === s ? '2px solid '+color+'88' : 'none',
                  transition:'all .12s',
                }}>
                <span style={{ fontWeight:900, fontSize:13 }}>{n}</span> {label}
              </button>
            );
          })}
        </div>
      )}

      {/* Lists */}
      {loading ? (
        <SkeletonCard count={6} />
      ) : (
        <>
          {active.length > 0 && <>
            <div className="form-section">Active Orders ({active.length})</div>
            <div className="orders-grid">
              {active.map(o => <OrderCard key={o.id} order={o} currentUser={user}
                staffList={staffList}
                onStatus={handleStatusChange} onInvoice={() => handleInvoice(o.id)} onPay={() => setPayOrder(o)}
                onApprove={() => setApproveOrder(o)}
                onAssign={() => setAssignOrder(o)} onEdit={() => setEditOrder(o)} />)}
            </div>
          </>}
          {history.length > 0 && <>
            <div className="form-section" style={{ marginTop:20 }}>History ({history.length})</div>
            <div className="orders-grid">
              {history.map(o => <OrderCard key={o.id} order={o} currentUser={user}
                staffList={staffList}
                onStatus={handleStatusChange} onInvoice={() => handleInvoice(o.id)} onPay={() => setPayOrder(o)}
                onAssign={() => setAssignOrder(o)} onEdit={() => setEditOrder(o)} />)}
            </div>
          </>}
          {shown.length === 0 && <EmptyState icon={search ? '🔍' : '📋'}
            message={search ? `No orders matching "${search}"` : 'No orders found'} />}
        </>
      )}

      {assignOrder && (
        <AssignOrderStaffModal
          order={assignOrder}
          staffList={staffList}
          onClose={() => setAssignOrder(null)}
          onAssign={(staffId) => handleAssignOrderStaff(assignOrder.id, staffId)} />
      )}
      {editOrder && <EditOrderModal order={editOrder}
        onClose={() => setEditOrder(null)}
        onSaved={handleEditOrder} />}
      {showCreate && <CreateOrderModal onClose={() => setCreate(false)}
        features={user?.features || {}}
        onCreated={() => { setCreate(false); load(); toast('Order created!','success'); }} />}
      {invoice  && <InvoiceModal data={invoice} onClose={() => setInvoice(null)} />}
      {payOrder && <PaymentModal order={payOrder} onClose={() => setPayOrder(null)}
        onPaid={() => { setPayOrder(null); load(); toast('Payment recorded!','success'); }} />}
      {approveOrder && <ApprovePaymentModal order={approveOrder} onClose={() => setApproveOrder(null)}
        onApproved={() => { setApproveOrder(null); load(); toast('✅ Payment confirmed — order sent to kitchen!','success'); }} />}
      </>)}
    </div>
  );

  async function handleStatusChange(id, status) {
    try {
      await api.orderStatus(id, {status});
      const label = { new:'New', preparing:'Preparing', ready:'Ready', delivered:'Delivered', completed:'Completed ✓', cancelled:'Cancelled' }[status] || status;
      toast(`Order → ${label}`, status === 'completed' ? 'success' : 'info');
      load();
    } catch (e) {
      // Payment required guard — show clear message
      if (e.message && e.message.includes('payment')) {
        toast('💳 Collect payment first before completing this order', 'error');
      } else {
        toast(e.message,'error');
      }
    }
  }
  async function handleEditOrder(orderId, items, notes) {
    try {
      await api.updateOrderItems(orderId, { items, notes });
      toast('Order updated!', 'success');
      setEditOrder(null);
      load();
    } catch(e) { toast(e.message, 'error'); }
  }
  async function handleInvoice(id) {
    try { const r = await api.invoice(id); setInvoice(r.data); }
    catch (e) { toast(e.message,'error'); }
  }

  async function handleAssignOrderStaff(orderId, staffId) {
    try {
      await api.assignOrderStaff(orderId, { assigned_staff_id: staffId || null });
      toast(staffId ? 'Staff assigned to order' : 'Staff unassigned', 'success');
      setAssignOrder(null);
      load();
    } catch(e) {
      toast(e.message || 'Failed to assign staff', 'error');
    }
  }
}

/* ─────────────────────────────────────────
   ORDER CARD
───────────────────────────────────────── */
function OrderCard({ order: o, onStatus, onInvoice, onPay, onApprove, onAssign, onEdit, currentUser, staffList }) {
  const { lang, t } = useLang();
  const [open,         setOpen]        = useState(true);
  const [showComments, setShowComments] = useState(false);
  const [advancing,    setAdvancing]   = useState(false);
  const elapsed = Math.floor((Date.now() - new Date(o.created_at)) / 60000);
  const tColor  = elapsed < 10 ? 'var(--green)' : elapsed < 20 ? 'var(--amber)' : 'var(--red)';
  const who     = o.guest_name
    || (o.room_number  ? `Room ${o.room_number}`   : '')
    || (o.table_number ? `Table ${o.table_number}` : 'Takeaway');

  return (
    <div className={`order-card ${o.status}`}>
      <div className="order-hd" onClick={() => setOpen(v => !v)} style={{ cursor:'pointer' }}>
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', gap:8 }}>
          <div style={{ minWidth:0, flex:1 }}>
            <div className="order-num">{o.order_number}</div>
            <div className="order-cust">{who}</div>
            <div className="order-meta">
              <Badge status={o.order_type}/>
              <Badge status={o.status}/>
              <Badge status={o.payment_status}/>
            </div>
          </div>
          <div style={{ textAlign:'right', flexShrink:0 }}>
            <div style={{ fontSize:11, fontWeight:700, color:tColor }}>{elapsed}m ago</div>
            <div style={{ fontSize:16, fontWeight:700, color:'var(--gold-lt)' }}>{INR(o.total_amount)}</div>
            <div style={{ fontSize:9, color:'var(--cream4)' }}>
              {new Date(o.created_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}
            </div>
          </div>
        </div>
      </div>

      {open && (
        <div className="order-body">
          <div className="order-items-list">
            {(o.items||[]).map((i,idx) => <span key={idx} className="item-chip">{i.item_name} ×{i.quantity}</span>)}
          </div>
          {o.notes && <div style={{ fontSize:11, color:'var(--cream4)', marginBottom:8 }}>📝 {o.notes}</div>}

          {/* Assigned Staff row */}
          <div style={{
            display:'flex', alignItems:'center', gap:8, marginBottom:8,
            padding:'6px 10px', borderRadius:8,
            background: o.assigned_staff_name ? 'rgba(76,175,130,.08)' : 'var(--card3)',
            border: o.assigned_staff_name ? '1px solid rgba(76,175,130,.18)' : '1px solid rgba(255,248,230,.06)',
          }}>
            <span style={{ fontSize:13, flexShrink:0 }}>{o.assigned_staff_name ? '👷' : '👤'}</span>
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ fontSize:9, color:'var(--cream4)', textTransform:'uppercase', letterSpacing:.8 }}>Staff</div>
              <div style={{ fontSize:11, fontWeight:700,
                color: o.assigned_staff_name ? 'var(--green)' : 'var(--cream4)',
                overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap',
              }}>
                {o.assigned_staff_name || 'Not Assigned'}
              </div>
            </div>
            {['admin','manager'].includes(currentUser?.role) && (
              <button onClick={onAssign} style={{
                padding:'3px 8px', borderRadius:6, fontSize:10, fontWeight:700, flexShrink:0,
                background:'transparent', border:'1px solid rgba(255,248,230,.1)',
                color:'var(--cream4)', cursor:'pointer', fontFamily:'inherit',
                whiteSpace:'nowrap',
              }}>
                {o.assigned_staff_name ? '↺ Change' : '+ Assign'}
              </button>
            )}
          </div>

          <div className="order-totals">
            <span style={{ fontSize:11 }}>Sub {INR(o.subtotal)} + GST {INR(o.tax_amount)}</span>
            <span className="order-grand">{INR(o.total_amount)}</span>
          </div>

          {/* One-click advance */}
          {(() => {
            const flow = ['new','preparing','ready','delivered','completed'];
            const idx = flow.indexOf(o.status);
            const next = idx >= 0 && idx < flow.length - 1 ? flow[idx + 1] : null;
            const nextLabels = lang === 'hi'
              ? { new:'▶ तैयारी शुरू', preparing:'▶ तैयार', ready:'▶ डिलीवर किया', delivered:'▶ पूर्ण करें' }
              : { new:'▶ Start Prep',  preparing:'▶ Mark Ready', ready:'▶ Mark Delivered', delivered:'▶ Complete (Pay First)' };
            if (next) return (
              <button
                disabled={advancing}
                onClick={async () => {
                  setAdvancing(true);
                  await onStatus(o.id, next);
                  setAdvancing(false);
                }}
                style={{
                  width:'100%', padding:'7px', marginBottom:6, borderRadius:8,
                  background:'linear-gradient(90deg,rgba(201,147,58,.25),rgba(201,147,58,.12))',
                  border:'1px solid var(--gold-rim)', color:'var(--gold-lt)',
                  fontSize:12, fontWeight:800, cursor:'pointer', fontFamily:'inherit',
                  opacity: advancing ? .7 : 1,
                }}>
                {advancing ? '⏳ …' : `${nextLabels[o.status] || `→ ${next}`}`}
              </button>
            );
            return null;
          })()}

          {/* Full status row */}
          <div style={{ display:'flex', gap:4, flexWrap:'wrap', marginBottom:8 }}>
            {STATUSES
              .filter(s => !(s === 'cancelled' && o.status === 'completed'))
              .map(s => (
                <button key={s} title={s} style={{ flex:1, minWidth:46 }}
                  className={`status-btn${o.status===s?' active-state':''}`}
                  onClick={() => onStatus(o.id, s)}>
                  {STATUS_LABEL[s]}
                </button>
              ))}
          </div>

          {/* Actions */}
          <div style={{ display:'flex', gap:6 }}>
            {!['completed','cancelled'].includes(o.status) && o.payment_status !== 'paid' && (
              <button className="btn btn-ghost btn-sm" onClick={onEdit}
                style={{ flexShrink:0, justifyContent:'center', color:'var(--amber)' }}>✎ Edit</button>
            )}
            <button className="btn btn-ghost btn-sm" onClick={onInvoice}
              style={{ flex:1, justifyContent:'center' }}>🧾 Invoice</button>
            <button className="btn btn-ghost btn-sm" onClick={() => setShowComments(v => !v)}
              style={{ flex:1, justifyContent:'center' }}>
              💬 Notes{showComments ? ' ▲' : ' ▼'}
            </button>
            {o.payment_status === 'pending' && (
              <button className="btn btn-green btn-sm" onClick={onPay}
                style={{ flex:1, justifyContent:'center' }}>💳 Pay</button>
            )}
            {o.status === 'awaiting_payment' && (
              <button onClick={onApprove} style={{
                flex:1, padding:'6px 10px', borderRadius:'var(--r-md)', cursor:'pointer',
                background:'rgba(192,110,240,.15)', border:'1.5px solid rgba(192,110,240,.5)',
                color:'#c06ef0', fontSize:11, fontWeight:800, fontFamily:'inherit',
                display:'flex', alignItems:'center', justifyContent:'center', gap:5,
                animation:'pulse 1.5s infinite',
              }}>✅ Confirm Payment</button>
            )}
          </div>

          {/* Comments */}
          {showComments && (
            <CommentsPanel entityType="order" entityId={o.id} currentUser={currentUser} />
          )}
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────────────────────
   CREATE ORDER MODAL
───────────────────────────────────────── */
function CreateOrderModal({ onClose, onCreated, features = {} }) {
  const toast = useToast();
  const { t, lang } = useLang();
  const [staleWarn, setStaleWarn] = useState(null); // {orders:[...]} — show warning modal
  const [completingStale, setCompletingStale] = useState(false);
  const [activeTableOrder, setActiveTableOrder] = useState(null);  // existing order on selected table
  const [mergeTargetOrder, setMergeTargetOrder] = useState(null);  // order to merge items into
  const [menuGroups, setMenuGroups] = useState([]);
  const [rooms,      setRooms]      = useState([]);
  const [tables,     setTables]     = useState([]);
  const [cart,       setCart]       = useState([]);
  const [form,       setForm]       = useState({ order_type:'dine-in', table_id:'', room_id:'', notes:'' });
  const [saving,     setSaving]     = useState(false);
  const [loadErr,    setLoadErr]    = useState('');
  const [catFilter,  setCatFilter]  = useState('');
  const [itemSearch, setItemSearch] = useState('');
  const [tab,        setTab]        = useState('menu');
  const [step,       setStep]       = useState('build');
  const searchRef = useRef(null);

  const hasRooms = features.rooms !== false;

  useEffect(() => {
    const calls = [api.menuPublic(), api.tables({status:'available'})];
    if (hasRooms) calls.push(api.rooms({status:'occupied'}));
    Promise.all(calls)
      .then(([m, t, r]) => {
        setMenuGroups(m.data||[]);
        setTables(t.data||[]);
        if (r) setRooms(r.data||[]);
        // If no categories/items exist, show a helpful error
        if (!m.data?.length) {
          setLoadErr('No menu items found. Please add categories and items in Menu Management first.');
        }
      })
      .catch(e => setLoadErr(e.message));
  }, [hasRooms]);

  // If room-service was selected but rooms disabled, switch to dine-in
  useEffect(() => {
    if (!hasRooms && form.order_type === 'room-service') {
      setForm(f => ({...f, order_type:'dine-in', room_id:''}));
    }
  }, [hasRooms, form.order_type]);

  function addToCart(item) {
    if (item.stock_quantity <= 0) { toast('Out of stock — cannot add','error'); return; }
    setCart(prev => {
      const ex = prev.find(c => c.id === item.id);
      if (ex) {
        if (ex.qty >= item.stock_quantity) {
          toast(`Only ${item.stock_quantity} left in stock`, 'warn');
          return prev;
        }
        return prev.map(c => c.id === item.id ? {...c, qty:c.qty+1} : c);
      }
      return [...prev, {...item, qty:1}];
    });
  }
  function changeQty(id, d) {
    setCart(prev => prev.map(c => {
      if (c.id !== id) return c;
      const newQty = c.qty + d;
      if (newQty > c.stock_quantity) { toast(`Only ${c.stock_quantity} left in stock`, 'warn'); return c; }
      return {...c, qty: newQty};
    }).filter(c => c.qty > 0));
  }

  const allItems = menuGroups.flatMap(g => g.items||[]);
  const sq = itemSearch.toLowerCase().trim();
  const filtered = allItems.filter(item => {
    const okCat    = !catFilter  || item.category_id === catFilter;
    const okSearch = !sq         || item.name.toLowerCase().includes(sq) || (item.description||'').toLowerCase().includes(sq);
    return okCat && okSearch;
  });

  const subtotal  = cart.reduce((s,i) => s + i.price*i.qty, 0);
  const tax       = cart.reduce((s,i) => s + i.price*i.qty*i.gst_percentage/100, 0);
  const total     = subtotal + tax;
  const cartCount = cart.reduce((s,i) => s + i.qty, 0);

  async function doPlace() {
    setSaving(true);
    try {
      if (mergeTargetOrder) {
        // Add items to existing order on same table
        await api.addItemsToOrder(mergeTargetOrder.id, {
          items: cart.map(i => ({menu_item_id:i.id, quantity:i.qty})),
          notes: form.notes || undefined,
        });
      } else {
        await api.createOrder({
          order_type: form.order_type,
          table_id:  form.order_type==='dine-in'      ? form.table_id : undefined,
          room_id:   form.order_type==='room-service'  ? form.room_id  : undefined,
          notes:     form.notes,
          items:     cart.map(i => ({menu_item_id:i.id, quantity:i.qty})),
        });
      }
      onCreated();
    } catch(e) { toast(e.message,'error'); }
    finally    { setSaving(false); }
  }

  async function handlePlace() {
    if (!cart.length)                                         { toast(lang==='hi'?'आइटम जोड़ें':'Add items','error');    return; }
    if (form.order_type==='dine-in'      && !form.table_id)  { toast(lang==='hi'?'टेबल चुनें':'Select table','error'); return; }
    if (form.order_type==='room-service' && !form.room_id)   { toast(lang==='hi'?'कमरा चुनें':'Select room','error');  return; }

    // Check for stale orders (> 6 hours old, not completed/cancelled)
    try {
      const r = await api.staleOrders();
      const stale = (r.data || []).filter(o => {
        const hoursAgo = (Date.now() - new Date(o.created_at)) / 3600000;
        return hoursAgo > 6 && !['completed','cancelled'].includes(o.status);
      });
      if (stale.length > 0) {
        setStaleWarn({ orders: stale });
        return; // pause — show warning popup first
      }
    } catch {} // if check fails, proceed normally

    doPlace();
  }

  async function handleMarkStaleCompleted() {
    setCompletingStale(true);
    try {
      await api.bulkComplete({ order_ids: staleWarn.orders.map(o => o.id) });
      toast(lang==='hi' ? 'पुराने ऑर्डर पूर्ण किए गए' : 'Old orders marked completed', 'success');
    } catch(e) { toast(e.message,'error'); }
    finally { setCompletingStale(false); setStaleWarn(null); doPlace(); }
  }

  const isMobile = window.innerWidth <= 768;

  return (
    <>
    {/* ── Stale Orders Warning Popup ── */}
    {staleWarn && (
      <div style={{
        position:'fixed', inset:0, background:'rgba(0,0,0,.82)', zIndex:9999,
        display:'flex', alignItems:'center', justifyContent:'center', padding:'0 16px',
      }}>
        <div style={{
          background:'var(--card2)', border:'2px solid rgba(224,160,48,.45)',
          borderRadius:'var(--r-xl)', padding:'32px 28px', maxWidth:440, width:'100%',
          boxShadow:'0 24px 64px rgba(0,0,0,.7)', animation:'slideUp .25s ease',
        }}>
          {/* Icon */}
          <div style={{ textAlign:'center', fontSize:48, marginBottom:12 }}>⏰</div>

          {/* Title */}
          <div style={{ fontSize:17, fontWeight:800, color:'var(--amber)', textAlign:'center', marginBottom:10 }}>
            {t('staleWarnTitle')}
          </div>

          {/* Body */}
          <div style={{ fontSize:13, color:'var(--cream3)', lineHeight:1.7, textAlign:'center', marginBottom:8 }}>
            {t('staleWarnBody')}
          </div>

          {/* Order list */}
          <div style={{
            background:'var(--card3)', borderRadius:'var(--r-md)',
            padding:'10px 14px', marginBottom:16, maxHeight:160, overflowY:'auto',
          }}>
            {staleWarn.orders.map(o => {
              const hrs = Math.floor((Date.now() - new Date(o.created_at)) / 3600000);
              return (
                <div key={o.id} style={{
                  display:'flex', justifyContent:'space-between', alignItems:'center',
                  padding:'5px 0', borderBottom:'1px solid rgba(255,248,230,.05)',
                  fontSize:12,
                }}>
                  <div>
                    <span style={{ fontFamily:'monospace', color:'var(--cream4)', fontSize:10 }}>{o.order_number}</span>
                    <span style={{ marginLeft:8, color:'var(--cream)' }}>
                      {o.table_number ? (lang==='hi'?`टेबल ${o.table_number}`:`Table ${o.table_number}`)
                       : o.room_number ? (lang==='hi'?`कमरा ${o.room_number}`:`Room ${o.room_number}`)
                       : o.order_type}
                    </span>
                  </div>
                  <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                    <span style={{ color:'var(--red)', fontSize:11, fontWeight:700 }}>
                      {hrs}{lang==='hi'?'घं':'h'} {lang==='hi'?'पुराना':'ago'}
                    </span>
                    <span className={'badge badge-'+o.status} style={{ fontSize:9 }}>{o.status}</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div style={{ fontSize:12, color:'var(--amber)', textAlign:'center', marginBottom:20, fontWeight:700 }}>
            {t('staleWarnQuestion')}
          </div>

          {/* Buttons */}
          <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
            <button
              onClick={handleMarkStaleCompleted}
              disabled={completingStale}
              style={{
                padding:'11px', borderRadius:'var(--r-md)', border:'none', cursor:'pointer',
                background:'linear-gradient(90deg, var(--amber), var(--gold))',
                color:'#1a0e00', fontSize:13, fontWeight:800, fontFamily:'inherit',
                opacity: completingStale ? .7 : 1,
              }}>
              {completingStale ? '⏳ …' : ('✓ ' + t('staleWarnMarkAll'))}
            </button>
            <button
              onClick={() => { setStaleWarn(null); doPlace(); }}
              style={{
                padding:'10px', borderRadius:'var(--r-md)',
                background:'var(--card3)', border:'var(--border2)',
                color:'var(--cream3)', fontSize:12, fontWeight:700,
                cursor:'pointer', fontFamily:'inherit',
              }}>
              → {t('staleWarnSkip')}
            </button>
            <button
              onClick={() => setStaleWarn(null)}
              style={{
                padding:'8px', borderRadius:'var(--r-md)', background:'none', border:'none',
                color:'var(--cream4)', fontSize:11, cursor:'pointer', fontFamily:'inherit',
              }}>
              {t('staleWarnClose')}
            </button>
          </div>
        </div>
      </div>
    )}

    <Modal title={lang==='hi'?'नया ऑर्डर':'New Order'} maxWidth={920} onClose={onClose}>

      {/* ── No menu items guard ── */}
      {loadErr && (
        <div style={{ padding:'24px 0', textAlign:'center' }}>
          <div style={{ fontSize:40, marginBottom:12 }}>🍽️</div>
          <div style={{ color:'var(--amber)', fontWeight:700, fontSize:15, marginBottom:8 }}>
            Menu Not Ready
          </div>
          <div style={{ color:'var(--cream3)', fontSize:13, lineHeight:1.7, marginBottom:20 }}>
            {loadErr}
          </div>
          <button className="btn btn-ghost" onClick={onClose}>Close</button>
        </div>
      )}

      {!loadErr && (<>
      {/* ── Mobile tab bar ── */}
      <div style={{ display:'flex', gap:4, marginBottom:12,
        background:'var(--card3)', borderRadius:'var(--r-md)', padding:3,
      }} className="co-mob-tabs">
        {[{id:'menu',label:'🍴 Menu'},{id:'cart',label:`🛒 Cart${cartCount?' ('+cartCount+')':''}`}].map(t => (
          <button key={t.id} onClick={() => setTab(t.id)} style={{
            flex:1, padding:'8px 6px', borderRadius:'calc(var(--r-md) - 2px)',
            border: tab===t.id ? '1px solid var(--gold-rim)' : 'none',
            background: tab===t.id ? 'var(--gold-glow)' : 'transparent',
            color: tab===t.id ? 'var(--gold-lt)' : 'var(--cream4)',
            fontWeight:700, fontSize:12, cursor:'pointer', fontFamily:'inherit',
          }}>{t.label}</button>
        ))}
      </div>

      {/* ── Two-column layout ── */}
      <div className="co-layout">

        {/* LEFT — Menu */}
        <div className="co-menu-col" style={{ display: isMobile && tab!=='menu' ? 'none' : 'flex', flexDirection:'column' }}>

          {/* Search */}
          <div style={{ position:'relative', marginBottom:10, flexShrink:0 }}>
            <span style={{ position:'absolute', left:11, top:'50%', transform:'translateY(-50%)', fontSize:13, pointerEvents:'none', zIndex:1 }}>🔍</span>
            <input ref={searchRef} type="search" className="search-bar"
              style={{ paddingLeft:32, paddingRight: itemSearch?32:14, height:38, fontSize:13 }}
              placeholder="Search items…" value={itemSearch}
              onChange={e => { setItemSearch(e.target.value); setCatFilter(''); }}
              autoComplete="off" />
            {itemSearch && (
              <button onClick={() => { setItemSearch(''); searchRef.current?.focus(); }} style={{
                position:'absolute', right:10, top:'50%', transform:'translateY(-50%)',
                background:'none', border:'none', color:'var(--cream4)', fontSize:11, cursor:'pointer', padding:4,
              }}>✕</button>
            )}
          </div>

          {/* Category chips */}
          {!itemSearch && (
            <div style={{ display:'flex', gap:6, overflowX:'auto', paddingBottom:8, marginBottom:6, flexShrink:0, scrollbarWidth:'none' }}>
              <button className={`cat-chip${!catFilter?' active':''}`} onClick={() => setCatFilter('')}>All</button>
              {menuGroups.map(g => (
                <button key={g.id} className={`cat-chip${catFilter===g.id?' active':''}`}
                  onClick={() => setCatFilter(g.id)}>{g.name}</button>
              ))}
            </div>
          )}

          {/* Item list — this is the scrollable area */}
          <div style={{ flex:1, overflowY:'auto', WebkitOverflowScrolling:'touch' }}>
            {sq && filtered.length===0 && (
              <div style={{ textAlign:'center', color:'var(--cream4)', padding:24, fontSize:12 }}>No items match "{itemSearch}"</div>
            )}
            {filtered.map(item => {
              const inCart = cart.find(c => c.id===item.id);
              const oos    = item.stock_quantity <= 0;
              return (
                <div key={item.id}
                  onClick={() => !oos && addToCart(item)}
                  style={{
                    display:'flex', alignItems:'center', gap:10, padding:'9px 6px',
                    borderBottom:'var(--border2)', cursor: oos?'not-allowed':'pointer',
                    opacity: oos?.4:1, transition:'background .1s',
                  }}
                  onMouseEnter={e => { if(!oos) e.currentTarget.style.background='var(--card2)'; }}
                  onMouseLeave={e => { e.currentTarget.style.background=''; }}>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontSize:13, fontWeight:700, lineHeight:1.3 }}>{item.name}</div>
                    {item.description && (
                      <div style={{ fontSize:10, color:'var(--cream4)', marginTop:1, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
                        {item.description}
                      </div>
                    )}
                    <div style={{ display:'flex', alignItems:'center', gap:6, marginTop:3 }}>
                      <span style={{ fontSize:13, fontWeight:700, color:'var(--gold-lt)' }}>{INR(item.price)}</span>
                      <span style={{ fontSize:9, color:'var(--cream4)' }}>GST {item.gst_percentage}%</span>
                      {oos
                        ? <span style={{ fontSize:9, color:'var(--red)', background:'var(--red-s)', padding:'1px 5px', borderRadius:99 }}>Out of stock</span>
                        : item.stock_quantity<=5
                          ? <span style={{ fontSize:9, color:'var(--amber)', background:'var(--amber-s)', padding:'1px 5px', borderRadius:99 }}>Only {item.stock_quantity} left</span>
                          : null}
                    </div>
                  </div>
                  {inCart ? (
                    <div style={{ display:'flex', alignItems:'center', gap:3, flexShrink:0 }} onClick={e => e.stopPropagation()}>
                      <button style={qtyBtn} onClick={() => changeQty(item.id,-1)}>−</button>
                      <span style={{ minWidth:22, textAlign:'center', fontWeight:700, fontSize:13, color:'var(--gold-lt)' }}>{inCart.qty}</span>
                      <button style={qtyBtn} onClick={() => changeQty(item.id,+1)}>+</button>
                    </div>
                  ) : (
                    <button disabled={oos}
                      onClick={e => { e.stopPropagation(); if(!oos) addToCart(item); }}
                      style={{ width:30, height:30, borderRadius:'50%', flexShrink:0,
                        background:'var(--gold-glow)', border:'1px solid var(--gold-rim)',
                        color:'var(--gold-lt)', fontSize:20, fontWeight:700,
                        cursor: oos?'not-allowed':'pointer', opacity: oos?.3:1,
                        display:'flex', alignItems:'center', justifyContent:'center' }}>+</button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Vertical divider (desktop only) */}
        <div className="co-divider" />

        {/* RIGHT — Cart */}
        <div className="co-cart-col" style={{ display: isMobile && tab!=='cart' ? 'none' : 'flex', flexDirection:'column', gap:10 }}>

          {/* Order type */}
          <div style={{ display:'flex', gap:5, flexShrink:0 }}>
            {[{k:'dine-in',i:'🪑',l:'Dine In'},{k:'room-service',i:'🛎',l:'Room Svc'},{k:'takeaway',i:'🥡',l:'Takeaway'}]
              .filter(t => t.k !== 'room-service' || hasRooms)
              .map(t => (
              <button key={t.k}
                onClick={() => setForm(f => ({...f, order_type:t.k, table_id:'', room_id:''}))}
                style={{
                  flex:1, display:'flex', flexDirection:'column', alignItems:'center', gap:2,
                  padding:'7px 4px', borderRadius:'var(--r-md)', cursor:'pointer',
                  fontSize:10, fontWeight:700, fontFamily:'inherit',
                  background: form.order_type===t.k ? 'var(--gold-glow)' : 'var(--card3)',
                  border:     form.order_type===t.k ? '1px solid var(--gold-rim)' : 'var(--border2)',
                  color:      form.order_type===t.k ? 'var(--gold-lt)' : 'var(--cream4)',
                }}>
                <span style={{ fontSize:17 }}>{t.i}</span>{t.l}
              </button>
            ))}
          </div>

          {/* Table selector */}
          {form.order_type==='dine-in' && (
            <select className="field-sel" style={{ flexShrink:0 }}
              value={form.table_id}
              onChange={async e => {
                const tid2 = e.target.value;
                setForm(f => ({...f, table_id:tid2}));
                setActiveTableOrder(null);
                if (tid2) {
                  try { const r = await api.activeTableOrder(tid2); if (r.data) setActiveTableOrder(r.data); } catch {}
                }
              }}>
              <option value="">Select table…</option>
              {tables.length===0
                ? <option disabled>No available tables</option>
                : tables.map(t => <option key={t.id} value={t.id}>Table {t.table_number} (cap. {t.capacity}{t.location?` — ${t.location}`:''})</option>)}
            </select>
          )}
          {/* Same-table active order banner */}
          {activeTableOrder && form.order_type==='dine-in' && (
            <div style={{ background:'rgba(201,147,58,.12)', border:'1px solid rgba(201,147,58,.3)',
              borderRadius:10, padding:'10px 12px', fontSize:12, flexShrink:0 }}>
              <div style={{ fontWeight:800, color:'var(--amber)', marginBottom:4 }}>
                ⚠️ Active order #{activeTableOrder.order_number} on this table
              </div>
              <div style={{ color:'var(--cream3)', fontSize:11, marginBottom:8 }}>
                {(activeTableOrder.items||[]).map(i=>`${i.item_name}×${i.quantity}`).join(', ')} — {INR(activeTableOrder.total_amount)}
              </div>
              <div style={{ display:'flex', gap:6 }}>
                <button onClick={() => { setMergeTargetOrder(activeTableOrder); setActiveTableOrder(null); }}
                  style={{ flex:1, padding:'6px', borderRadius:8, background:'var(--gold-glow)',
                    border:'1px solid var(--gold-rim)', color:'var(--gold-lt)', fontSize:11,
                    fontWeight:700, cursor:'pointer', fontFamily:'inherit' }}>
                  ➕ Add to existing bill
                </button>
                <button onClick={() => setActiveTableOrder(null)}
                  style={{ flex:1, padding:'6px', borderRadius:8, background:'var(--card3)',
                    border:'var(--border2)', color:'var(--cream4)', fontSize:11,
                    fontWeight:700, cursor:'pointer', fontFamily:'inherit' }}>
                  🆕 New customer bill
                </button>
              </div>
            </div>
          )}

          {/* Room selector */}
          {form.order_type==='room-service' && (
            <select className="field-sel" style={{ flexShrink:0 }}
              value={form.room_id} onChange={e => setForm(f => ({...f, room_id:e.target.value}))}>
              <option value="">Select room…</option>
              {rooms.length===0
                ? <option disabled>No occupied rooms</option>
                : rooms.map(r => <option key={r.id} value={r.id}>Room {r.room_number} — {r.guest_name}</option>)}
            </select>
          )}

          {/* Cart items — scrollable */}
          <div style={{ flex:1, overflowY:'auto', WebkitOverflowScrolling:'touch', minHeight:80 }}>
            {cart.length===0 ? (
              <div style={{ display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center',
                padding:20, color:'var(--cream4)', fontSize:12, textAlign:'center', gap:6, height:'100%' }}>
                <span style={{ fontSize:28, opacity:.35 }}>🛒</span>
                Tap menu items to add
              </div>
            ) : cart.map(item => (
              <div key={item.id} style={{ display:'flex', alignItems:'center', gap:8, padding:'8px 0', borderBottom:'var(--border2)' }}>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontWeight:700, fontSize:12, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{item.name}</div>
                  <div style={{ fontSize:11, color:'var(--gold-lt)', marginTop:2 }}>
                    {INR(item.price)} × {item.qty} = <strong>{INR(item.price*item.qty)}</strong>
                  </div>
                </div>
                <div style={{ display:'flex', alignItems:'center', gap:3, flexShrink:0 }}>
                  <button style={qtyBtn} onClick={() => changeQty(item.id,-1)}>−</button>
                  <span style={{ minWidth:22, textAlign:'center', fontWeight:700, fontSize:13, color:'var(--gold-lt)' }}>{item.qty}</span>
                  <button style={qtyBtn} onClick={() => changeQty(item.id,+1)}>+</button>
                </div>
              </div>
            ))}
          </div>

          {/* Totals */}
          {cart.length>0 && (
            <div style={{ background:'var(--card3)', borderRadius:'var(--r-md)', padding:'10px 12px', flexShrink:0 }}>
              <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, color:'var(--cream3)', marginBottom:3 }}>
                <span>Subtotal</span><span>{INR(subtotal)}</span>
              </div>
              <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, color:'var(--cream3)', marginBottom:0 }}>
                <span>GST</span><span>{INR(tax)}</span>
              </div>
              <div style={{ display:'flex', justifyContent:'space-between', fontSize:15, fontWeight:700,
                borderTop:'var(--border)', paddingTop:7, marginTop:6, color:'var(--cream)' }}>
                <span>Total</span><span style={{ color:'var(--gold-lt)' }}>{INR(total)}</span>
              </div>
            </div>
          )}

          {/* Notes */}
          <input className="field-inp" placeholder="Notes (optional)" value={form.notes} style={{ flexShrink:0 }}
            onChange={e => setForm(f => ({...f, notes:e.target.value}))} maxLength={200} />

          {/* Review Order → goes to confirm step */}
          <button className="btn btn-primary"
            onClick={() => {
              if (!cart.length)                                         { toast('Add items','error');    return; }
              if (form.order_type==='dine-in'      && !form.table_id)  { toast('Select table','error'); return; }
              if (form.order_type==='room-service' && !form.room_id)   { toast('Select room','error');  return; }
              setStep('confirm');
              setTab('cart'); // on mobile, switch to cart view so confirm is visible
            }}
            disabled={!cart.length}
            style={{ width:'100%', justifyContent:'center', padding:13, fontSize:14, flexShrink:0 }}>
            Review Order →
          </button>

        </div>
      </div>

      {/* ── Confirm step overlay ── */}
      {step === 'confirm' && (
        <div style={{
          position:'absolute', inset:0, zIndex:10,
          background:'var(--card)',
          borderRadius:'inherit',
          padding:'20px 20px 24px',
          display:'flex', flexDirection:'column', gap:14,
          overflowY:'auto',
        }}>
          {/* Header */}
          <div style={{ display:'flex', alignItems:'center', gap:10 }}>
            <button onClick={() => setStep('build')} style={{
              background:'none', border:'none', color:'var(--cream4)',
              fontSize:20, cursor:'pointer', padding:'2px 6px', lineHeight:1,
            }}>←</button>
            <div>
              <div style={{ fontWeight:700, fontSize:16, color:'var(--cream)' }}>Confirm Order</div>
              <div style={{ fontSize:11, color:'var(--cream4)' }}>Review before placing</div>
            </div>
          </div>

          {/* Order type + destination */}
          <div style={{ background:'var(--card3)', borderRadius:'var(--r-md)', padding:'12px 14px' }}>
            <div style={{ display:'flex', alignItems:'center', gap:10 }}>
              <span style={{ fontSize:22 }}>
                {form.order_type==='dine-in' ? '🪑' : form.order_type==='room-service' ? '🛎' : '🥡'}
              </span>
              <div>
                <div style={{ fontWeight:700, fontSize:13, textTransform:'capitalize', color:'var(--cream)' }}>
                  {form.order_type.replace('-',' ')}
                </div>
                <div style={{ fontSize:11, color:'var(--gold-lt)' }}>
                  {mergeTargetOrder
                    ? `Adding to Order #${mergeTargetOrder.order_number}`
                    : form.order_type==='dine-in'
                    ? (tables.find(t => t.id===form.table_id) ? `Table ${tables.find(t => t.id===form.table_id).table_number}` : '—')
                    : form.order_type==='room-service'
                      ? (rooms.find(r => r.id===form.room_id) ? `Room ${rooms.find(r => r.id===form.room_id).room_number} — ${rooms.find(r => r.id===form.room_id).guest_name}` : '—')
                      : 'Walk-in / Takeaway'
                  }
                </div>
              </div>
            </div>
            {form.notes && (
              <div style={{ marginTop:8, fontSize:11, color:'var(--cream4)', borderTop:'var(--border2)', paddingTop:8 }}>
                📝 {form.notes}
              </div>
            )}
          </div>

          {/* Items list */}
          <div>
            <div style={{ fontSize:10, fontWeight:700, color:'var(--cream4)', textTransform:'uppercase', letterSpacing:1, marginBottom:8 }}>
              Items ({cartCount})
            </div>
            <div style={{ display:'flex', flexDirection:'column', gap:0 }}>
              {cart.map((item, idx) => (
                <div key={item.id} style={{
                  display:'flex', justifyContent:'space-between', alignItems:'center',
                  padding:'9px 0',
                  borderBottom: idx < cart.length-1 ? 'var(--border2)' : 'none',
                }}>
                  <div style={{ minWidth:0, flex:1 }}>
                    <div style={{ fontWeight:700, fontSize:13 }}>{item.name}</div>
                    <div style={{ fontSize:11, color:'var(--cream4)', marginTop:1 }}>
                      {INR(item.price)} × {item.qty}
                    </div>
                  </div>
                  <div style={{ fontWeight:700, fontSize:13, color:'var(--gold-lt)', flexShrink:0, marginLeft:12 }}>
                    {INR(item.price * item.qty)}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Totals summary */}
          <div style={{ background:'var(--card3)', borderRadius:'var(--r-md)', padding:'12px 14px' }}>
            <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, color:'var(--cream3)', marginBottom:4 }}>
              <span>Subtotal</span><span>{INR(subtotal)}</span>
            </div>
            <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, color:'var(--cream3)', marginBottom:4 }}>
              <span>GST</span><span>{INR(tax)}</span>
            </div>
            <div style={{
              display:'flex', justifyContent:'space-between',
              fontSize:18, fontWeight:700, color:'var(--cream)',
              borderTop:'var(--border)', paddingTop:10, marginTop:4,
            }}>
              <span>Total</span>
              <span style={{ color:'var(--gold-lt)' }}>{INR(total)}</span>
            </div>
          </div>

          {/* Action buttons */}
          <div style={{ display:'flex', gap:10, marginTop:'auto' }}>
            <button className="btn btn-ghost" onClick={() => setStep('build')}
              style={{ flex:1, justifyContent:'center', minHeight:46 }}>
              ← Edit Cart
            </button>
            <button className={`btn btn-primary${saving?' btn-loading':''}`}
              onClick={handlePlace} disabled={saving}
              style={{ flex:2, justifyContent:'center', minHeight:46, fontSize:15 }}>
              {saving ? '' : `✓ Place Order — ${INR(total)}`}
            </button>
          </div>
        </div>
      )}
      </>)}
    </Modal>
    </>
  );
}

/* ─────────────────────────────────────────
   PAYMENT MODAL
───────────────────────────────────────── */
function PaymentModal({ order, onClose, onPaid }) {
  const toast = useToast();
  const [mode, setMode]   = useState('cash');
  const [ref,  setRef]    = useState('');
  const [saving, setSave] = useState(false);

  async function handlePay() {
    setSave(true);
    try {
      await api.payment(order.id, {payment_mode:mode, amount:order.total_amount, transaction_reference:ref});
      onPaid();
    } catch(e) { toast(e.message,'error'); }
    finally    { setSave(false); }
  }

  return (
    <Modal title="Record Payment" subtitle={`Order ${order.order_number}`} onClose={onClose}>
      <div style={{ background:'var(--card3)', borderRadius:'var(--r-md)', padding:14, marginBottom:16 }}>
        <div style={{ display:'flex', justifyContent:'space-between', marginBottom:4 }}>
          <span style={{ fontSize:12, color:'var(--cream4)' }}>Total Due</span>
          <span style={{ fontWeight:700, fontSize:20, color:'var(--gold-lt)' }}>{INR(order.total_amount)}</span>
        </div>
        <div style={{ fontSize:11, color:'var(--cream4)' }}>
          {order.order_type==='room-service' ? `Room ${order.room_number} — ${order.guest_name}`
            : order.table_number ? `Table ${order.table_number}` : 'Takeaway'}
        </div>
      </div>

      <div className="field">
        <label className="field-label">Payment Mode</label>
        <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:7 }}>
          {[['cash','💵','Cash'],['card','💳','Card'],['upi','📱','UPI'],['room_charge','🏨','Room Charge']]
            .filter(([k]) => k !== 'room_charge' || order.order_type === 'room-service')
            .map(([k,ic,lb]) => (
            <button key={k} onClick={() => setMode(k)} className="btn btn-sm" style={{
              justifyContent:'center', minHeight:44,
              background: mode===k ? 'var(--gold-glow)' : 'var(--card3)',
              border:     mode===k ? '1px solid var(--gold-rim)' : 'var(--border2)',
              color:      mode===k ? 'var(--gold-lt)' : 'var(--cream4)',
            }}>{ic} {lb}</button>
          ))}
        </div>
      </div>

      {mode!=='cash' && (
        <div className="field">
          <label className="field-label">Reference / Transaction ID</label>
          <input className="field-inp" placeholder="Txn ref (optional)" value={ref} onChange={e=>setRef(e.target.value)} />
        </div>
      )}
      {mode==='room_charge' && (
        <div className="alert alert-info">🏨 Charge added to room ledger, settled at checkout.</div>
      )}

      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className={`btn btn-primary${saving?' btn-loading':''}`} onClick={handlePay} disabled={saving}>
          {saving ? '' : `Collect ${INR(order.total_amount)}`}
        </button>
      </div>
    </Modal>
  );
}

/* ─────────────────────────────────────────
   APPROVE QR PAYMENT MODAL
   — For orders placed via QR with payment_mode=before_order
   — Admin verifies customer paid → order goes to kitchen
───────────────────────────────────────── */
function ApprovePaymentModal({ order, onClose, onApproved }) {
  const toast = useToast();
  const [mode,   setMode]   = useState('cash');
  const [ref,    setRef]    = useState('');
  const [saving, setSaving] = useState(false);

  async function handleApprove() {
    setSaving(true);
    try {
      await api.approveQRPayment(order.id, { payment_mode: mode, transaction_reference: ref });
      onApproved();
    } catch(e) {
      toast(e.message || 'Approval failed', 'error');
    } finally {
      setSaving(false);
    }
  }

  const INRfmt = v => `₹${Number(parseFloat(v)||0).toLocaleString('en-IN', { minimumFractionDigits:2 })}`;

  return (
    <Modal title="Confirm Customer Payment" subtitle={`Order #${order.order_number}`} onClose={onClose} maxWidth={420}>
      {/* Info banner */}
      <div style={{
        background:'rgba(192,110,240,.1)', border:'1px solid rgba(192,110,240,.35)',
        borderRadius:10, padding:'12px 14px', marginBottom:16,
        fontSize:12, color:'#c06ef0', lineHeight:1.6,
      }}>
        ⏳ This order is <strong>waiting for payment verification</strong>.
        The customer was asked to pay before their order is sent to the kitchen.
        Verify their payment, select the mode below, then confirm.
      </div>

      {/* Amount */}
      <div style={{
        background:'var(--card3)', borderRadius:'var(--r-md)', padding:'12px 16px',
        marginBottom:16, display:'flex', justifyContent:'space-between', alignItems:'center',
      }}>
        <div>
          <div style={{ fontSize:11, color:'var(--cream4)', marginBottom:2 }}>Amount to collect</div>
          <div style={{ fontSize:24, fontWeight:900, color:'var(--gold-lt)' }}>
            {INRfmt(order.total_amount)}
          </div>
        </div>
        <div style={{ fontSize:11, color:'var(--cream4)', textAlign:'right' }}>
          {order.order_type?.replace('-',' ')}<br/>
          {order.table_number ? `Table ${order.table_number}` : ''}
          {order.room_number  ? `Room ${order.room_number}`  : ''}
        </div>
      </div>

      {/* Payment mode */}
      <div style={{ marginBottom:12 }}>
        <label style={{ fontSize:11, color:'var(--cream4)', display:'block', marginBottom:8,
          textTransform:'uppercase', letterSpacing:.8 }}>Payment Method Received</label>
        <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:7 }}>
          {[['cash','💵','Cash'],['card','💳','Card'],['upi','📱','UPI'],['bank_transfer','🏦','Bank']].map(([k,ic,lb]) => (
            <button key={k} onClick={() => setMode(k)} className="btn btn-sm"
              style={{ justifyContent:'center', minHeight:44,
                background: mode===k ? 'var(--gold-glow)' : 'var(--card3)',
                border:     mode===k ? '1px solid var(--gold-rim)' : 'var(--border2)',
                color:      mode===k ? 'var(--gold-lt)' : 'var(--cream4)',
              }}>{ic} {lb}</button>
          ))}
        </div>
      </div>
      {mode !== 'cash' && (
        <div style={{ marginBottom:14 }}>
          <label style={{ fontSize:11, color:'var(--cream4)', display:'block', marginBottom:6 }}>
            Transaction Reference / UPI ID
          </label>
          <input className="field-inp" placeholder="Txn ID or reference (optional)"
            value={ref} onChange={e => setRef(e.target.value)} />
        </div>
      )}

      <div className="alert alert-info" style={{ marginBottom:14 }}>
        ✅ Confirming will mark the order as paid and send it to the kitchen queue.
      </div>

      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className={`btn btn-primary${saving?' btn-loading':''}`}
          onClick={handleApprove} disabled={saving}>
          {saving ? '' : `✅ Confirm & Send to Kitchen`}
        </button>
      </div>
    </Modal>
  );
}
function InvoiceModal({ data, onClose }) {
  const { hotel, order, totals } = data;
  return (
    <Modal title="" maxWidth={700} onClose={onClose}>
      <div className="no-print" style={{ display:'flex', gap:8, marginBottom:16, justifyContent:'flex-end' }}>
        <button className="btn btn-ghost" onClick={onClose}>Close</button>
        <button className="btn btn-primary" onClick={() => window.print()}>🖨️ Print Invoice</button>
      </div>
      <div className="invoice-box" id="invoice-print">
        <div className="inv-hotel">
          <h1>{hotel.name}</h1><p>{hotel.address}</p>
          <p>{hotel.phone} | GSTIN: {hotel.gst_no}</p>
        </div>
        <div className="inv-divider"/>

        <div style={{ display:'flex', justifyContent:'space-between', marginBottom:12, flexWrap:'wrap', gap:8 }}>
          <div>
            <div style={{ fontSize:10, color:'#888' }}>INVOICE</div>
            <div style={{ fontWeight:700, fontSize:15, color:'#1a1208' }}>{order.order_number}</div>
            <div style={{ fontSize:11, color:'#888' }}>{new Date(order.created_at).toLocaleString()}</div>
          </div>
          <div style={{ textAlign:'right' }}>
            <div style={{ fontSize:10, color:'#888' }}>CUSTOMER</div>
            <div style={{ fontWeight:700, color:'#1a1208' }}>
              {order.guest_name||(order.room_number?`Room ${order.room_number}`:'')||(order.table_number?`Table ${order.table_number}`:'Takeaway')}
            </div>
            <div style={{ fontSize:11, color:'#888', textTransform:'capitalize' }}>{order.order_type}</div>
          </div>
        </div>

        <div style={{ overflowX:'auto' }}>
          <table className="inv-items-table">
            <thead><tr>
              <th>Item</th><th style={{textAlign:'right'}}>Qty</th><th style={{textAlign:'right'}}>Rate</th>
              <th style={{textAlign:'right'}}>GST%</th><th style={{textAlign:'right'}}>Tax</th><th style={{textAlign:'right'}}>Amount</th>
            </tr></thead>
            <tbody>
              {(order.items||[]).map((i,idx) => (
                <tr key={idx}>
                  <td>{i.item_name}</td>
                  <td style={{textAlign:'right'}}>{i.quantity}</td>
                  <td style={{textAlign:'right'}}>{INR(i.unit_price)}</td>
                  <td style={{textAlign:'right'}}>{i.gst_percent}%</td>
                  <td style={{textAlign:'right'}}>{INR(i.tax_amount)}</td>
                  <td style={{textAlign:'right'}}>{INR(i.subtotal+i.tax_amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{ display:'flex', gap:20, marginTop:14, flexWrap:'wrap' }}>
          <div style={{ flex:1, minWidth:160 }}>
            <div style={{ fontSize:10, color:'#888', marginBottom:5, textTransform:'uppercase', letterSpacing:1 }}>GST Summary</div>
            <table className="inv-gst-table">
              <thead><tr><th>Rate</th><th>Taxable</th><th>Tax</th></tr></thead>
              <tbody>
                {Object.entries(totals.gst_breakdown).map(([k,v]) => (
                  <tr key={k}><td>{k}</td><td>{INR(v.taxable)}</td><td>{INR(v.tax)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ minWidth:190 }}>
            <div className="inv-row"><span>Subtotal</span><span>{INR(totals.subtotal)}</span></div>
            <div className="inv-row"><span>Total Tax</span><span>{INR(totals.tax_amount)}</span></div>
            <div className="inv-total-row"><span>TOTAL</span><span>{INR(totals.total_amount)}</span></div>
            {order.payments?.map((p,i) => (
              <div key={i} className="inv-row" style={{ marginTop:4, color:'#4caf82' }}>
                <span>Paid ({p.payment_mode.replace('_',' ')})</span><span>{INR(p.amount)}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="inv-divider" style={{ marginTop:20 }}/>
        <div style={{ textAlign:'center', fontSize:11, color:'#888' }}>Thank you for your patronage</div>
      </div>
    </Modal>
  );
}

/* ── Tables Manager Component ─────────────────────────────── */
function TablesManager({ toast, user }) {
  const [tables,    setTables]    = useState([]);
  const [loading,   setLoading]   = useState(true);
  const [editTable, setEditTable] = useState(null);
  const [showAdd,   setShowAdd]   = useState(false);
  const [qrTable,   setQrTable]   = useState(null); // QR code popup

  const load = useCallback(async () => {
    setLoading(true);
    try { const r = await api.tables(); setTables(r.data); }
    catch (e) { toast(e.message,'error'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const [deleteConfirm, setDeleteConfirm] = useState(null); // table to confirm delete

  async function handleDelete(t) {
    setDeleteConfirm(t);
  }

  async function confirmDeleteTable() {
    if (!deleteConfirm) return;
    try { await api.deleteTable(deleteConfirm.id); toast('Table deleted','info'); load(); }
    catch (e) { toast(e.message,'error'); }
    finally { setDeleteConfirm(null); }
  }

  async function handleStatusChange(t, status) {
    try { await api.tableStatus(t.id, {status}); load(); }
    catch (e) { toast(e.message,'error'); }
  }

  const STATUS_COLOR = {
    available: 'var(--green)', occupied: 'var(--amber)', reserved: 'var(--blue, #5b9cf6)'
  };

  // Group tables by floor
  const floors = [...new Set(tables.map(t => t.floor || 1))].sort((a,b)=>a-b);

  return (
    <div>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:14 }}>
        <div className="form-section" style={{ margin:0 }}>
          Restaurant Tables ({tables.length})
        </div>
        {['admin','manager'].includes(user?.role) && (
          <button className="btn btn-primary" onClick={() => setShowAdd(true)}>+ Add Table</button>
        )}
      </div>

      {loading ? (
        <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28}/></div>
      ) : tables.length === 0 ? (
        <EmptyState icon="🪑" message="No tables yet. Add your first table."/>
      ) : (
        floors.map(floor => (
          <div key={floor} style={{ marginBottom:20 }}>
            <div style={{ fontSize:11, fontWeight:700, color:'var(--cream4)',
              textTransform:'uppercase', letterSpacing:'1px', marginBottom:8 }}>
              {floors.length > 1 ? `Floor ${floor}` : 'All Tables'}
            </div>
            <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(180px,1fr))', gap:10 }}>
              {tables.filter(t => (t.floor||1) === floor).map(t => (
                <div key={t.id} className="card" style={{
                  borderLeft:`3px solid ${STATUS_COLOR[t.status]||'var(--cream4)'}`,
                  padding:14,
                }}>
                  <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:6 }}>
                    <div style={{ fontWeight:800, fontSize:15, color:'var(--cream)' }}>
                      T{t.table_number}
                    </div>
                    <Badge status={t.status}/>
                  </div>
                  <div style={{ fontSize:10, color:'var(--cream4)', marginBottom:10 }}>
                    👥 {t.capacity} seats
                    {t.location ? ` · ${t.location}` : ''}
                  </div>
                  <div style={{ display:'flex', gap:5, flexWrap:'wrap' }}>
                    {['admin','manager'].includes(user?.role) && (<>
                      <select value={t.status} onChange={e=>handleStatusChange(t,e.target.value)}
                        className="field-sel" style={{ flex:1, fontSize:10, padding:'3px 6px', minWidth:0 }}>
                        <option value="available">Available</option>
                        <option value="occupied">Occupied</option>
                        <option value="reserved">Reserved</option>
                      </select>
                      <button className="btn btn-ghost btn-sm" title="QR Code"
                        onClick={() => setQrTable(t)}>QR</button>
                      <button className="btn btn-ghost btn-sm" title="Edit"
                        onClick={() => setEditTable(t)}>✎</button>
                      <button className="btn btn-danger btn-sm" title="Delete"
                        onClick={() => handleDelete(t)}>🗑</button>
                    </>)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))
      )}

      {showAdd && (
        <TableModal onClose={() => setShowAdd(false)}
          onSaved={() => { setShowAdd(false); load(); toast('Table added','success'); }}/>
      )}
      {editTable && (
        <TableModal table={editTable} onClose={() => setEditTable(null)}
          onSaved={() => { setEditTable(null); load(); toast('Table updated','success'); }}/>
      )}
      {qrTable && (
        <QRCodeModal table={qrTable} onClose={() => setQrTable(null)}/>
      )}

      {/* Inline delete confirmation — no window.confirm() */}
      {deleteConfirm && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.85)',
          zIndex:9000, display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}>
          <div style={{ background:'var(--card2)', border:'1px solid rgba(224,85,85,.3)',
            borderRadius:16, padding:28, maxWidth:380, width:'100%', textAlign:'center' }}>
            <div style={{ fontSize:40, marginBottom:12 }}>🗑️</div>
            <div style={{ fontSize:16, fontWeight:800, color:'var(--cream)', marginBottom:8 }}>
              Delete Table {deleteConfirm.table_number}?
            </div>
            <div style={{ fontSize:12, color:'var(--cream4)', marginBottom:22, lineHeight:1.6 }}>
              This action cannot be undone.
            </div>
            <div style={{ display:'flex', gap:10, justifyContent:'center' }}>
              <button className="btn btn-ghost" onClick={() => setDeleteConfirm(null)}>Cancel</button>
              <button className="btn btn-danger" onClick={confirmDeleteTable}>Yes, Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function TableModal({ table, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({
    table_number: table?.table_number || '',
    capacity:     table?.capacity     || 4,
    floor:        table?.floor        || 1,
    location:     table?.location     || '',
  });
  const [loading, setLoad] = useState(false);
  const [errors,  setErrors] = useState({});
  const setF = (k,v) => { setForm(f => ({...f,[k]:v})); setErrors(e => ({...e,[k]:''})); };

  async function handleSave() {
    const e = {};
    if (!form.table_number.trim()) e.table_number = 'Table number required';
    if (form.capacity < 1) e.capacity = 'At least 1 seat required';
    setErrors(e);
    if (Object.keys(e).length) return;
    setLoad(true);
    try {
      if (table) await api.updateTable(table.id, form);
      else        await api.createTable(form);
      onSaved();
    } catch (err) { toast(err.message,'error'); }
    finally { setLoad(false); }
  }

  return (
    <Modal title={table ? 'Edit Table' : 'Add Table'} onClose={onClose} maxWidth={400}>
      <div className="field">
        <label className="field-label">Table Number / Name *</label>
        <input className="field-inp" value={form.table_number}
          onChange={e => setF('table_number', e.target.value)}
          placeholder="e.g. 1, 2, A-1, VIP-1" autoFocus maxLength={20}/>
        {errors.table_number && <div className="field-error">{errors.table_number}</div>}
      </div>
      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 }}>
        <div className="field" style={{ margin:0 }}>
          <label className="field-label">Seats *</label>
          <input className="field-inp" type="number" min={1} max={50} value={form.capacity}
            onChange={e => setF('capacity', parseInt(e.target.value)||4)}/>
          {errors.capacity && <div className="field-error">{errors.capacity}</div>}
        </div>
        <div className="field" style={{ margin:0 }}>
          <label className="field-label">Floor</label>
          <input className="field-inp" type="number" min={1} max={20} value={form.floor}
            onChange={e => setF('floor', parseInt(e.target.value)||1)}/>
        </div>
      </div>
      <div className="field">
        <label className="field-label">Section / Location (optional)</label>
        <input className="field-inp" value={form.location}
          onChange={e => setF('location', e.target.value)}
          placeholder="e.g. Indoor, Terrace, Garden, Bar" maxLength={50}/>
      </div>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className={`btn btn-primary${loading?' btn-loading':''}`}
          onClick={handleSave} disabled={loading}>
          {loading ? '' : (table ? 'Save Changes' : 'Add Table')}
        </button>
      </div>
    </Modal>
  );
}


function QRCodeModal({ table, onClose }) {
  const { user } = useAuth();
  const toast = useToast();
  // Use env slug first (hotel-specific), then user's tenant_slug
  const tenantSlug = process.env.REACT_APP_HOTEL_SLUG
    || user?.tenant_slug
    || 'hotel';
  const fullUrl = table.qr_token
    ? `${window.location.origin}/qr/${tenantSlug}/${table.qr_token}`
    : null;

  function copyUrl() {
    if (!fullUrl) return;
    navigator.clipboard?.writeText(fullUrl)
      .then(() => toast('Link copied to clipboard!', 'success'))
      .catch(() => toast('Could not copy — please copy manually', 'warning'));
  }

  function printQR() {
    if (!fullUrl) return;
    const win = window.open('','_blank','width=420,height=560');
    win.document.write(`<!DOCTYPE html><html><head>
      <title>QR - Table ${table.table_number}</title>
      <style>
        body{font-family:Arial,sans-serif;text-align:center;padding:32px;color:#222}
        h1{font-size:28px;margin:16px 0 4px}
        p{color:#666;font-size:14px;margin:4px 0}
        .url{font-size:10px;word-break:break-all;color:#444;margin:20px auto;padding:10px;
             background:#f5f5f5;border-radius:6px;max-width:320px;border:1px solid #ddd}
        .inst{font-size:12px;color:#888;margin-top:16px;line-height:1.6}
        .box{border:2px dashed #ccc;border-radius:16px;padding:24px;display:inline-block;margin:20px auto}
      </style></head>
      <body>
        <div class="box">
          <div style="font-size:48px">🏨</div>
          <h1>Table ${table.table_number}</h1>
          <p>${table.capacity} seats${table.location ? ' &middot; ' + table.location : ''}</p>
          <p style="margin-top:16px;font-size:15px;font-weight:bold;color:#333">📱 Scan to Order</p>
          <div class="url">${fullUrl}</div>
          <div class="inst">
            1. Scan QR code or visit the link above<br>
            2. Browse the menu<br>
            3. Request PIN with your name<br>
            4. Staff will share your 4-digit PIN<br>
            5. Enter PIN to start ordering
          </div>
        </div>
      </body></html>`);
    win.document.close();
    setTimeout(() => win.print(), 500);
  }

  return (
    <Modal title={`Table ${table.table_number} — QR Code`} onClose={onClose} maxWidth={420}>
      <div style={{ textAlign:'center', padding:'8px 0 16px' }}>
        <div style={{ fontSize:52, marginBottom:12 }}>📱</div>
        <p style={{ color:'var(--cream3)', fontSize:13, lineHeight:1.6, marginBottom:16 }}>
          Customers scan this link to access the menu for{' '}
          <strong style={{ color:'var(--gold-lt)' }}>Table {table.table_number}</strong>.
          They browse, request a PIN, and you share the PIN to let them order.
        </p>
        {fullUrl ? (
          <>
            <div style={{
              background:'rgba(255,255,255,.04)', border:'1px solid rgba(255,255,255,.08)',
              borderRadius:8, padding:10, fontSize:10, color:'var(--cream4)',
              wordBreak:'break-all', marginBottom:14, fontFamily:'monospace', textAlign:'left',
            }}>
              {fullUrl}
            </div>
            <div style={{ display:'flex', gap:8, justifyContent:'center', flexWrap:'wrap' }}>
              <button className="btn btn-ghost" onClick={copyUrl}>📋 Copy Link</button>
              <button className="btn btn-primary" onClick={printQR}>🖨️ Print Card</button>
            </div>
          </>
        ) : (
          <div style={{ background:'rgba(224,85,85,.1)', border:'1px solid rgba(224,85,85,.2)',
            borderRadius:8, padding:12, color:'var(--red)', fontSize:12 }}>
            ⚠️ No QR token found. Run <strong>migration_v4_complete.sql</strong> in Supabase to generate QR tokens for all tables.
          </div>
        )}
      </div>
      <div className="modal-actions" style={{ justifyContent:'center' }}>
        <button className="btn btn-ghost" onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}
/* ─────────────────────────────────────────
   ASSIGN ORDER STAFF MODAL
   Admin/manager picks a staff member to
   assign to a specific order for tracking.
───────────────────────────────────────── */
/* ─────────────────────────────────────────
   EDIT ORDER MODAL
   Lets staff change items on any non-paid,
   non-completed order. Stock is adjusted.
───────────────────────────────────────── */
function EditOrderModal({ order, onClose, onSaved }) {
  const toast = useToast();
  const { lang } = useLang();
  const [menuGroups, setMenuGroups] = useState([]);
  const [cart, setCart] = useState(
    (order.items || []).map(i => ({
      id: i.menu_item_id,
      name: i.item_name,
      price: parseFloat(i.unit_price),
      gst_percentage: parseFloat(i.gst_percent || 0),
      stock_quantity: 999, // will be updated from menu
      qty: i.quantity,
    }))
  );
  const [notes, setNotes] = useState(order.notes || '');
  const [catFilter, setCatFilter] = useState('');
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState('menu');

  useEffect(() => {
    api.menuPublic().then(r => {
      setMenuGroups(r.data || []);
      // Update cart stock_quantity from live menu
      const allItems = (r.data || []).flatMap(g => g.items || []);
      setCart(prev => prev.map(ci => {
        const mi = allItems.find(m => m.id === ci.id);
        if (mi) return { ...ci, stock_quantity: mi.stock_quantity + ci.qty }; // add back qty already in cart
        return ci;
      }));
    }).catch(() => {});
  }, []);

  function addToCart(item) {
    setCart(prev => {
      const ex = prev.find(c => c.id === item.id);
      if (ex) return prev.map(c => c.id === item.id ? { ...c, qty: c.qty + 1 } : c);
      return [...prev, { id: item.id, name: item.name, price: parseFloat(item.price),
        gst_percentage: parseFloat(item.gst_percentage), stock_quantity: item.stock_quantity, qty: 1 }];
    });
  }
  function changeQty(id, delta) {
    setCart(prev => prev.map(c => c.id !== id ? c : { ...c, qty: c.qty + delta }).filter(c => c.qty > 0));
  }

  const allItems = menuGroups.flatMap(g => g.items || []);
  const sq = search.toLowerCase().trim();
  const filtered = allItems.filter(item =>
    (!catFilter || item.category_id === catFilter) &&
    (!sq || item.name.toLowerCase().includes(sq))
  );

  const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
  const tax      = cart.reduce((s, i) => s + i.price * i.qty * i.gst_percentage / 100, 0);
  const total    = subtotal + tax;
  const cartCount = cart.reduce((s, i) => s + i.qty, 0);

  const qtyBtn = {
    width:30, height:30, borderRadius:6, flexShrink:0,
    background:'var(--card3)', border:'1px solid rgba(255,248,230,.08)',
    color:'var(--cream)', fontSize:15, fontWeight:700, cursor:'pointer',
    display:'flex', alignItems:'center', justifyContent:'center', fontFamily:'inherit',
  };

  async function handleSave() {
    if (!cart.length) { toast('Add at least one item', 'error'); return; }
    setSaving(true);
    await onSaved(order.id, cart.map(i => ({ menu_item_id: i.id, quantity: i.qty })), notes);
    setSaving(false);
  }

  return (
    <Modal title={`Edit Order #${order.order_number}`}
      subtitle={`${order.order_type} · ${order.table_number ? `Table ${order.table_number}` : order.room_number ? `Room ${order.room_number}` : 'Takeaway'}`}
      maxWidth={860} onClose={onClose}>
      
      {/* Mobile tabs */}
      <div style={{ display:'flex', gap:4, marginBottom:12,
        background:'var(--card3)', borderRadius:'var(--r-md)', padding:3 }} className="co-mob-tabs">
        {[{id:'menu',label:'🍴 Menu'},{id:'cart',label:`🛒 Cart${cartCount?` (${cartCount})`:''}`}].map(t => (
          <button key={t.id} onClick={() => setTab(t.id)} style={{
            flex:1, padding:'8px 6px', borderRadius:'calc(var(--r-md) - 2px)',
            border: tab===t.id ? '1px solid var(--gold-rim)' : 'none',
            background: tab===t.id ? 'var(--gold-glow)' : 'transparent',
            color: tab===t.id ? 'var(--gold-lt)' : 'var(--cream4)',
            fontWeight:700, fontSize:12, cursor:'pointer', fontFamily:'inherit',
          }}>{t.label}</button>
        ))}
      </div>

      <div className="co-layout">
        {/* LEFT: Menu */}
        <div className="co-menu-col" style={{ display: window.innerWidth <= 768 && tab !== 'menu' ? 'none' : 'flex', flexDirection:'column' }}>
          <div style={{ position:'relative', marginBottom:8, flexShrink:0 }}>
            <span style={{ position:'absolute', left:10, top:'50%', transform:'translateY(-50%)', fontSize:13, pointerEvents:'none' }}>🔍</span>
            <input type="search" className="search-bar" style={{ paddingLeft:30, height:36, fontSize:12 }}
              placeholder="Search items…" value={search} onChange={e => { setSearch(e.target.value); setCatFilter(''); }} />
          </div>
          {!search && (
            <div style={{ display:'flex', gap:5, overflowX:'auto', paddingBottom:6, marginBottom:4, flexShrink:0, scrollbarWidth:'none' }}>
              <button className={`cat-chip${!catFilter?' active':''}`} onClick={() => setCatFilter('')}>All</button>
              {menuGroups.map(g => (
                <button key={g.id} className={`cat-chip${catFilter===g.id?' active':''}`}
                  onClick={() => setCatFilter(g.id)}>{g.name}</button>
              ))}
            </div>
          )}
          <div style={{ flex:1, overflowY:'auto' }}>
            {filtered.map(item => {
              const inCart = cart.find(c => c.id === item.id);
              const oos = item.stock_quantity <= 0;
              return (
                <div key={item.id} onClick={() => !oos && addToCart(item)}
                  style={{ display:'flex', alignItems:'center', gap:8, padding:'8px 4px',
                    borderBottom:'var(--border2)', cursor: oos ? 'not-allowed' : 'pointer',
                    opacity: oos ? .4 : 1 }}
                  onMouseEnter={e => { if (!oos) e.currentTarget.style.background='var(--card2)'; }}
                  onMouseLeave={e => { e.currentTarget.style.background=''; }}>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontSize:12, fontWeight:700 }}>{item.name}</div>
                    <div style={{ display:'flex', gap:6, marginTop:2 }}>
                      <span style={{ fontSize:12, color:'var(--gold-lt)', fontWeight:700 }}>{INR(item.price)}</span>
                      {oos && <span style={{ fontSize:9, color:'var(--red)', background:'var(--red-s)', padding:'1px 5px', borderRadius:99 }}>Out of stock</span>}
                    </div>
                  </div>
                  {inCart ? (
                    <div style={{ display:'flex', alignItems:'center', gap:3, flexShrink:0 }} onClick={e => e.stopPropagation()}>
                      <button style={qtyBtn} onClick={() => changeQty(item.id, -1)}>−</button>
                      <span style={{ minWidth:20, textAlign:'center', fontWeight:700, fontSize:13, color:'var(--gold-lt)' }}>{inCart.qty}</span>
                      <button style={qtyBtn} onClick={() => changeQty(item.id, +1)}>+</button>
                    </div>
                  ) : (
                    <button disabled={oos} onClick={e => { e.stopPropagation(); if (!oos) addToCart(item); }}
                      style={{ width:28, height:28, borderRadius:'50%', flexShrink:0, display:'flex',
                        alignItems:'center', justifyContent:'center',
                        background:'var(--gold-glow)', border:'1px solid var(--gold-rim)',
                        color:'var(--gold-lt)', fontSize:18, cursor: oos?'not-allowed':'pointer', opacity:oos?.3:1 }}>+</button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="co-divider" />

        {/* RIGHT: Cart */}
        <div className="co-cart-col" style={{ display: window.innerWidth <= 768 && tab !== 'cart' ? 'none' : 'flex', flexDirection:'column', gap:10 }}>
          <div style={{ background:'rgba(201,147,58,.08)', border:'1px solid rgba(201,147,58,.2)',
            borderRadius:8, padding:'7px 12px', fontSize:11, color:'var(--gold-lt)', flexShrink:0 }}>
            ✎ Editing order — changes apply immediately to stock
          </div>

          {/* Cart items */}
          <div style={{ flex:1, overflowY:'auto', minHeight:80 }}>
            {cart.length === 0 ? (
              <div style={{ textAlign:'center', color:'var(--cream4)', fontSize:12, padding:24 }}>Cart is empty</div>
            ) : cart.map(item => (
              <div key={item.id} style={{ display:'flex', alignItems:'center', gap:8, padding:'8px 0', borderBottom:'var(--border2)' }}>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontWeight:700, fontSize:12 }}>{item.name}</div>
                  <div style={{ fontSize:11, color:'var(--gold-lt)', marginTop:2 }}>
                    {INR(item.price)} × {item.qty} = <strong>{INR(item.price * item.qty)}</strong>
                  </div>
                </div>
                <div style={{ display:'flex', alignItems:'center', gap:3, flexShrink:0 }}>
                  <button style={qtyBtn} onClick={() => changeQty(item.id, -1)}>−</button>
                  <span style={{ minWidth:20, textAlign:'center', fontWeight:700, fontSize:13, color:'var(--gold-lt)' }}>{item.qty}</span>
                  <button style={qtyBtn} onClick={() => changeQty(item.id, +1)}>+</button>
                </div>
              </div>
            ))}
          </div>

          {cart.length > 0 && (
            <div style={{ background:'var(--card3)', borderRadius:'var(--r-md)', padding:'10px 12px', flexShrink:0 }}>
              <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, color:'var(--cream3)', marginBottom:3 }}>
                <span>Subtotal</span><span>{INR(subtotal)}</span>
              </div>
              <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, color:'var(--cream3)' }}>
                <span>GST</span><span>{INR(tax)}</span>
              </div>
              <div style={{ display:'flex', justifyContent:'space-between', fontSize:15, fontWeight:700,
                borderTop:'var(--border)', paddingTop:7, marginTop:6 }}>
                <span>Total</span><span style={{ color:'var(--gold-lt)' }}>{INR(total)}</span>
              </div>
            </div>
          )}

          <input className="field-inp" placeholder="Notes (optional)" value={notes}
            onChange={e => setNotes(e.target.value)} maxLength={200} style={{ flexShrink:0 }} />

          <div style={{ display:'flex', gap:8, flexShrink:0 }}>
            <button className="btn btn-ghost" onClick={onClose} style={{ flex:1, justifyContent:'center' }}>Cancel</button>
            <button className={`btn btn-primary${saving?' btn-loading':''}`}
              onClick={handleSave} disabled={saving || !cart.length}
              style={{ flex:2, justifyContent:'center', padding:13, fontSize:14 }}>
              {saving ? '' : `✓ Save Changes — ${INR(total)}`}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function AssignOrderStaffModal({ order, staffList, onClose, onAssign }) {
  const [selected, setSelected] = useState(order.assigned_staff_id || '');
  const [saving,   setSaving]   = useState(false);
  const active = (staffList || []).filter(s => s.is_active !== false);

  async function handleSave() {
    setSaving(true);
    await onAssign(selected || null);
    setSaving(false);
  }

  return (
    <Modal title={`Assign Staff — Order #${order.order_number}`}
      subtitle={order.assigned_staff_name ? `Currently: ${order.assigned_staff_name}` : 'No staff assigned'}
      onClose={onClose} maxWidth={400}>

      <div style={{ marginBottom:16 }}>
        {/* Unassign option */}
        <div onClick={() => setSelected('')} style={{
          display:'flex', alignItems:'center', gap:10, padding:'10px 12px',
          borderRadius:10, cursor:'pointer', marginBottom:8,
          background: selected === '' ? 'rgba(201,147,58,.12)' : 'var(--card3)',
          border: selected === '' ? '1px solid rgba(201,147,58,.3)' : '1px solid rgba(255,248,230,.07)',
          transition:'all .1s',
        }}>
          <span style={{ fontSize:18 }}>🚫</span>
          <div style={{ flex:1 }}>
            <div style={{ fontSize:12, fontWeight:700,
              color: selected === '' ? 'var(--gold-lt)' : 'var(--cream3)' }}>Not Assigned</div>
            <div style={{ fontSize:10, color:'var(--cream4)' }}>Remove staff assignment</div>
          </div>
          {selected === '' && <span style={{ color:'var(--gold-lt)' }}>✓</span>}
        </div>

        {/* Staff list */}
        {active.length === 0 ? (
          <div style={{ padding:'16px', textAlign:'center', color:'var(--cream4)', fontSize:12,
            background:'var(--card3)', borderRadius:8 }}>
            No active staff found.<br/>
            <span style={{ fontSize:10 }}>Add staff members in the Staff section first.</span>
          </div>
        ) : (
          active.map(s => (
            <div key={s.id} onClick={() => setSelected(s.id)} style={{
              display:'flex', alignItems:'center', gap:10, padding:'10px 12px',
              borderRadius:10, cursor:'pointer', marginBottom:6,
              background: selected === s.id ? 'rgba(76,175,130,.1)' : 'var(--card3)',
              border: selected === s.id ? '1px solid rgba(76,175,130,.3)' : '1px solid rgba(255,248,230,.07)',
              transition:'all .1s',
            }}>
              <div style={{
                width:34, height:34, borderRadius:'50%', background:'var(--card4)',
                display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0,
                fontSize:14, fontWeight:800, color:'var(--gold-lt)',
              }}>
                {s.name?.[0]?.toUpperCase()}
              </div>
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ fontSize:12, fontWeight:700,
                  color: selected === s.id ? 'var(--green)' : 'var(--cream)' }}>
                  {s.name}
                </div>
                <div style={{ fontSize:10, color:'var(--cream4)', textTransform:'capitalize' }}>
                  {s.role}{s.phone_number ? ` · ${s.phone_number}` : ''}
                </div>
              </div>
              {selected === s.id && <span style={{ color:'var(--green)', fontSize:14, flexShrink:0 }}>✓</span>}
            </div>
          ))
        )}
      </div>

      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button
          className={`btn btn-primary${saving ? ' btn-loading' : ''}`}
          onClick={handleSave}
          disabled={saving}>
          {saving ? '' : 'Assign Staff'}
        </button>
      </div>
    </Modal>
  );
}