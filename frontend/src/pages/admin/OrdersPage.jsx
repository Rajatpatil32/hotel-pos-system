// import { useQRCode } from '../../hooks/useQRCode';
import { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../../utils/api';
import { INR, Badge, Modal, Spinner, EmptyState, SkeletonCard } from '../../components/shared';
import { useToast } from '../../context/ToastContext';
import CommentsPanel from '../../components/shared/CommentsPanel';
import { useAuth } from '../../context/AuthContext';
import { useLang } from '../../context/LangContext';
import { useMediaQuery, BREAKPOINTS } from '../../hooks/useMediaQuery';

const STATUSES = ['new','preparing','ready','delivered','completed','cancelled','awaiting_payment'];
const STATUS_LABEL = { new:'New', preparing:'Prep', ready:'Ready', delivered:'Deliv', completed:'Done', cancelled:'Cancel', awaiting_payment: 'Payment Waiting' };

// Use local date (not UTC) — avoids wrong date for IST users at early morning hours
// Computed as a function so it picks up the correct date even after midnight
function getToday() {
  const d = new Date();
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0');
}
const TODAY = getToday();

const qtyBtn = {
  width:32, height:32, borderRadius:6, flexShrink:0,
  background:'var(--surface2)', border:'1px solid rgba(0,87,255,.06)',
  color:'var(--text)', fontSize:16, fontWeight:700, cursor:'pointer',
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
  const searchRef = useRef(null);
  const [showCreate, setCreate]   = useState(createMode);
  const [invoice,    setInvoice]  = useState(null);
  const [payOrder,   setPayOrder] = useState(null);
  const [approveOrder, setApproveOrder] = useState(null);
  const [mainTab,    setMainTab]  = useState('orders');
  const [staffList,  setStaffList] = useState([]);
  const [assignOrder, setAssignOrder] = useState(null);
  const [editOrder,   setEditOrder]   = useState(null);

  const load = useCallback(async () => {
    try {
      const r = await api.orders(filter);
      setOrders(r.data || []);
    } catch (e) { toast(e.message, 'error'); }
    finally     { setLoading(false); }
  }, [filter]);

  // Load staff list once on mount
  useEffect(() => {
    api.listStaff().then(r => setStaffList(r.data || [])).catch(() => {});
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 8000);
    return () => clearInterval(id);
  }, [load]);

  // Keyboard shortcut: Ctrl+K or / focuses order search
  useEffect(() => {
    function onKey(e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') { e.preventDefault(); searchRef.current?.focus(); }
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        e.preventDefault(); searchRef.current?.focus();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const q = search.toLowerCase().trim();
  const shown = q
    ? orders.filter(o => {
        const hay = [o.order_number, o.guest_name,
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
        <input ref={searchRef} type="search" className="search-bar"
          style={{ paddingLeft:38, paddingRight: search ? 36 : 16 }}
          placeholder="Search orders, order#, guest, items… (Ctrl+K or /)"
          value={search} onChange={e => setSearch(e.target.value)} />
        {search && (
          <button onClick={() => setSearch('')} style={{
            position:'absolute', right:12, top:'50%', transform:'translateY(-50%)',
            background:'none', border:'none', color:'var(--text3)',
            fontSize:13, cursor:'pointer', padding:4, lineHeight:1,
          }}>✕</button>
        )}
      </div>

      {/* Filters */}
      <div style={{ display:'flex', gap:8, marginBottom:10, flexWrap:'wrap', alignItems:'center' }}>
        <select className="field-sel" style={{ flex:'1 1 110px', width:'auto', minWidth:0 }}
          value={filter.status} onChange={e => setFilter(f => ({...f, status:e.target.value}))}>
          <option value="">All Status</option>
          {STATUSES.map(s => <option key={s} value={s}>{s[0].toUpperCase()+s.slice(1)}</option>)}
        </select>
        <select className="field-sel" style={{ flex:'1 1 110px', width:'auto', minWidth:0 }}
          value={filter.order_type} onChange={e => setFilter(f => ({...f, order_type:e.target.value}))}>
          <option value="">All Types</option>
          <option value="dine-in">Dine In</option>
          <option value="takeaway">Takeaway</option>
          <option value="room-service">🏨 Room Service</option>
        </select>
        <input type="date" className="field-inp"
          style={{ flex:'1 1 130px', width:'auto', minWidth:0 }}
          value={filter.date} onChange={e => setFilter(f => ({...f, date:e.target.value}))} />
        {/* Quick date shortcuts */}
        <div style={{ display:'flex', gap:4 }}>
          {[
            { label:'Today',     date: TODAY },
            { label:'Yesterday', date: (() => { const d = new Date(); d.setDate(d.getDate()-1); return d.toISOString().slice(0,10); })() },
          ].map(q => (
            <button key={q.label}
              onClick={() => setFilter(f => ({...f, date: q.date}))}
              style={{
                padding:'4px 9px', borderRadius:7, fontSize:11, fontWeight:700,
                cursor:'pointer', fontFamily:'inherit', border:'none',
                background: filter.date === q.date ? '#0057FF' : 'var(--surface2)',
                color:      filter.date === q.date ? '#fff'    : 'var(--text3)',
                transition:'all .12s',
              }}>
              {q.label}
            </button>
          ))}
        </div>
        {/* Clear filters */}
        {(filter.status || filter.order_type || filter.date !== TODAY || search) && (
          <button className="btn btn-ghost btn-sm"
            onClick={() => { setFilter({ status:'', order_type:'', date: TODAY }); setSearch(''); }}
            style={{ color:'var(--red)', border:'1px solid rgba(220,38,38,.20)' }}>
            ✕ Clear filters
          </button>
        )}
        <button className="btn btn-ghost btn-sm" onClick={load} style={{ flexShrink:0 }}>↻</button>
        <button className="btn btn-primary" style={{ flexShrink:0, marginLeft:'auto' }}
          onClick={() => setCreate(true)}>+ New Order</button>
      </div>

      {/* Search result count */}
      {(search || filter.status || filter.order_type) && !loading && (
        <div style={{ fontSize:11, color:'var(--text3)', marginBottom:8 }}>
          {shown.length === 0
            ? <>No orders match your filters. <button onClick={() => { setFilter({ status:'', order_type:'', date: TODAY }); setSearch(''); }} style={{ background:'none', border:'none', color:'var(--blue)', cursor:'pointer', fontFamily:'inherit', fontSize:11, fontWeight:700, padding:0 }}>Clear all</button></>
            : `${shown.length} order${shown.length!==1?'s':''} found`}
        </div>
      )}

      {/* ── Status Summary Pill Bar ── */}
      {!loading && shown.length > 0 && (
        <div style={{ display:'flex', gap:6, marginBottom:12, flexWrap:'wrap' }}>
          {[
            { s:'new',       label:'New',      color:'#e0a030' },
            { s:'awaiting_payment', label:'⏳ Awaiting Pay', color:'#c06ef0' },
            { s:'preparing', label:'Prep',     color:'#3B82F6' },
            { s:'ready',     label:'Ready',    color:'#059669' },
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
  const who = o.order_type === 'room-service'
    ? (o.room_number ? `🏨 Room ${o.room_number}` : '🏨 Room Service')
    : o.guest_name || (o.table_number ? `Table ${o.table_number}` : 'Takeaway');

  // For room-service show guest name as subtitle if available
  const guestSub = o.order_type === 'room-service' && o.guest_name ? o.guest_name : null;

  return (
    <div className={`order-card ${o.status}`}>
      <div className="order-hd" onClick={() => setOpen(v => !v)} style={{ cursor:'pointer' }}>
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', gap:8 }}>
          <div style={{ minWidth:0, flex:1 }}>
            <div className="order-num">{o.order_number}</div>
            <div className="order-cust">{who}</div>
            {guestSub && <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 1 }}>👤 {guestSub}</div>}
            <div className="order-meta">
              <Badge status={o.order_type}/>
              <Badge status={o.status}/>
              <Badge status={o.payment_status}/>
            </div>
          </div>
          <div style={{ textAlign:'right', flexShrink:0 }}>
            <div style={{ fontSize:11, fontWeight:700, color:tColor }}>{elapsed}m ago</div>
            <div style={{ fontSize:16, fontWeight:700, color:'var(--blue-ult)' }}>{INR(o.total_amount)}</div>
            <div style={{ fontSize:9, color:'var(--text3)' }}>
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
          {o.notes && <div style={{ fontSize:11, color:'var(--text3)', marginBottom:8 }}>📝 {o.notes}</div>}

          {/* Assigned Staff row */}
          <div style={{
            display:'flex', alignItems:'center', gap:8, marginBottom:8,
            padding:'6px 10px', borderRadius:8,
            background: o.assigned_staff_name ? 'rgba(5,150,105,.06)' : 'var(--surface2)',
            border: o.assigned_staff_name ? '1px solid rgba(5,150,105,.12)' : '1px solid rgba(0,87,255,.05)',
          }}>
            <span style={{ fontSize:13, flexShrink:0 }}>{o.assigned_staff_name ? '👷' : '👤'}</span>
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ fontSize:9, color:'var(--text3)', textTransform:'uppercase', letterSpacing:.8 }}>Staff</div>
              <div style={{ fontSize:11, fontWeight:700,
                color: o.assigned_staff_name ? 'var(--green)' : 'var(--text3)',
                overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap',
              }}>
                {o.assigned_staff_name || 'Not Assigned'}
              </div>
            </div>
            {['admin','manager'].includes(currentUser?.role) && (
              <button onClick={onAssign} style={{
                padding:'3px 8px', borderRadius:6, fontSize:10, fontWeight:700, flexShrink:0,
                background:'transparent', border:'1px solid rgba(0,87,255,.07)',
                color:'var(--text3)', cursor:'pointer', fontFamily:'inherit',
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
                  background:'linear-gradient(90deg,rgba(0,87,255,.20),rgba(0,87,255,.08))',
                  border:'1px solid rgba(0,87,255,.30)', color:'var(--blue-ult)',
                  fontSize:12, fontWeight:800, cursor:'pointer', fontFamily:'inherit',
                  opacity: advancing ? .7 : 1,
                }}>
                {advancing ? '⏳ …' : `${nextLabels[o.status] || `→ ${next}`}`}
              </button>
            );
            return null;
          })()}

          {/* Full status row */}
          <div style={{ display:'flex', gap:5, flexWrap:'wrap', marginBottom:8 }}>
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
            {o.payment_status === 'pending' && o.order_type !== 'room-service' && (
              <button className="btn btn-green btn-sm" onClick={onPay}
                style={{ flex:1, justifyContent:'center' }}>💳 Pay</button>
            )}
            {o.order_type === 'room-service' && o.payment_status === 'room_charge' && (
              <button onClick={onInvoice} style={{
                flex:1, padding:'6px 10px', borderRadius:'var(--r-md)', fontSize:11,
                fontWeight:700, color:'var(--amber)', background:'rgba(217,119,6,.08)',
                border:'1px solid rgba(217,119,6,.20)', textAlign:'center',
                cursor:'pointer', fontFamily:'inherit',
              }}>
                🏨 Added to Room Bill
              </button>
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
  const [tables,     setTables]     = useState([]);
  const [cart,       setCart]       = useState([]);
  const [form,       setForm]       = useState({ order_type:'dine-in', table_id:'', notes:'' });
  const [saving,     setSaving]     = useState(false);
  const [loadErr,    setLoadErr]    = useState('');
  const [catFilter,  setCatFilter]  = useState('');
  const [itemSearch, setItemSearch] = useState('');
  const [tab,        setTab]        = useState('menu');
  const [step,       setStep]       = useState('build');
  const searchRef = useRef(null);

  useEffect(() => {
    Promise.all([api.menuPublic(), api.tables({status:'available'})])
      .then(([m, t]) => {
        setMenuGroups(m.data||[]);
        setTables(t.data||[]);
        if (!m.data?.length) {
          setLoadErr('No menu items found. Please add categories and items in Menu Management first.');
        }
      })
      .catch(e => setLoadErr(e.message));
  }, []);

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
          table_id:  form.order_type==='dine-in' ? form.table_id : undefined,
          notes:     form.notes,
          items:     cart.map(i => ({menu_item_id:i.id, quantity:i.qty})),
        });
      }
      onCreated();
    } catch(e) { toast(e.message,'error'); }
    finally    { setSaving(false); }
  }

  async function handlePlace() {
    if (!cart.length)                                        { toast(lang==='hi'?'आइटम जोड़ें':'Add items','error');    return; }
    if (form.order_type==='dine-in' && !form.table_id)       { toast(lang==='hi'?'टेबल चुनें':'Select table','error'); return; }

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

  const isMobile = useMediaQuery(BREAKPOINTS.mobile);

  return (
    <>
    {/* ── Stale Orders Warning Popup ── */}
    {staleWarn && (
      <div style={{
        position:'fixed', inset:0, background:'rgba(0,0,0,.82)', zIndex:9999,
        display:'flex', alignItems:'center', justifyContent:'center', padding:'0 16px',
      }}>
        <div style={{
          background:'var(--surface)', border:'2px solid rgba(224,160,48,.45)',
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
          <div style={{ fontSize:13, color:'var(--text2)', lineHeight:1.7, textAlign:'center', marginBottom:8 }}>
            {t('staleWarnBody')}
          </div>

          {/* Order list */}
          <div style={{
            background:'var(--surface2)', borderRadius:'var(--r-md)',
            padding:'10px 14px', marginBottom:16, maxHeight:160, overflowY:'auto',
          }}>
            {staleWarn.orders.map(o => {
              const hrs = Math.floor((Date.now() - new Date(o.created_at)) / 3600000);
              return (
                <div key={o.id} style={{
                  display:'flex', justifyContent:'space-between', alignItems:'center',
                  padding:'5px 0', borderBottom:'1px solid rgba(0,87,255,.04)',
                  fontSize:12,
                }}>
                  <div>
                    <span style={{ fontFamily:'monospace', color:'var(--text3)', fontSize:10 }}>{o.order_number}</span>
                    <span style={{ marginLeft:8, color:'var(--text)' }}>
                      {o.table_number ? (lang==='hi'?`टेबल ${o.table_number}`:`Table ${o.table_number}`)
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
                background:'linear-gradient(90deg, var(--amber), var(--blue))',
                color:'#1a0e00', fontSize:13, fontWeight:800, fontFamily:'inherit',
                opacity: completingStale ? .7 : 1,
              }}>
              {completingStale ? '⏳ …' : ('✓ ' + t('staleWarnMarkAll'))}
            </button>
            <button
              onClick={() => { setStaleWarn(null); doPlace(); }}
              style={{
                padding:'10px', borderRadius:'var(--r-md)',
                background:'var(--surface2)', border:'var(--bdr2)',
                color:'var(--text2)', fontSize:12, fontWeight:700,
                cursor:'pointer', fontFamily:'inherit',
              }}>
              → {t('staleWarnSkip')}
            </button>
            <button
              onClick={() => setStaleWarn(null)}
              style={{
                padding:'8px', borderRadius:'var(--r-md)', background:'none', border:'none',
                color:'var(--text3)', fontSize:11, cursor:'pointer', fontFamily:'inherit',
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
          <div style={{ color:'var(--text2)', fontSize:13, lineHeight:1.7, marginBottom:20 }}>
            {loadErr}
          </div>
          <button className="btn btn-ghost" onClick={onClose}>Close</button>
        </div>
      )}

      {!loadErr && (<div style={{ display:'flex', flexDirection:'column', flex:1, minHeight:0 }}>
      {/* ── Mobile tab bar ── */}
      <div style={{ display:'flex', gap:4, marginBottom:12,
        background:'var(--surface2)', borderRadius:'var(--r-md)', padding:3,
      }} className="co-mob-tabs">
        {[{id:'menu',label:'🍴 Menu'},{id:'cart',label:`🛒 Cart${cartCount?' ('+cartCount+')':''}`}].map(t => (
          <button key={t.id} onClick={() => setTab(t.id)} style={{
            flex:1, padding:'8px 6px', borderRadius:'calc(var(--r-md) - 2px)',
            border: tab===t.id ? '1px solid rgba(0,87,255,.30)' : 'none',
            background: tab===t.id ? 'rgba(0,87,255,.12)' : 'transparent',
            color: tab===t.id ? 'var(--blue-ult)' : 'var(--text3)',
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
                background:'none', border:'none', color:'var(--text3)', fontSize:11, cursor:'pointer', padding:4,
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
              <div style={{ textAlign:'center', color:'var(--text3)', padding:24, fontSize:12 }}>No items match "{itemSearch}"</div>
            )}
            {filtered.map(item => {
              const inCart = cart.find(c => c.id===item.id);
              const oos    = item.stock_quantity <= 0;
              return (
                <div key={item.id}
                  onClick={() => !oos && addToCart(item)}
                  style={{
                    display:'flex', alignItems:'center', gap:10, padding:'9px 6px',
                    borderBottom:'var(--bdr2)', cursor: oos?'not-allowed':'pointer',
                    opacity: oos?.4:1, transition:'background .1s',
                  }}
                  onMouseEnter={e => { if(!oos) e.currentTarget.style.background='var(--surface)'; }}
                  onMouseLeave={e => { e.currentTarget.style.background=''; }}>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontSize:13, fontWeight:700, lineHeight:1.3 }}>{item.name}</div>
                    {item.description && (
                      <div style={{ fontSize:10, color:'var(--text3)', marginTop:1, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
                        {item.description}
                      </div>
                    )}
                    <div style={{ display:'flex', alignItems:'center', gap:6, marginTop:3 }}>
                      <span style={{ fontSize:13, fontWeight:700, color:'var(--blue-ult)' }}>{INR(item.price)}</span>
                      <span style={{ fontSize:9, color:'var(--text3)' }}>GST {item.gst_percentage}%</span>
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
                      <span style={{ minWidth:22, textAlign:'center', fontWeight:700, fontSize:13, color:'var(--blue-ult)' }}>{inCart.qty}</span>
                      <button style={qtyBtn} onClick={() => changeQty(item.id,+1)}>+</button>
                    </div>
                  ) : (
                    <button disabled={oos}
                      onClick={e => { e.stopPropagation(); if(!oos) addToCart(item); }}
                      style={{ width:30, height:30, borderRadius:'50%', flexShrink:0,
                        background:'rgba(0,87,255,.12)', border:'1px solid rgba(0,87,255,.30)',
                        color:'var(--blue-ult)', fontSize:20, fontWeight:700,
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
            {[{k:'dine-in',i:'🪑',l:'Dine In'},{k:'takeaway',i:'🥡',l:'Takeaway'}]
              .map(t => (
              <button key={t.k}
                onClick={() => {
                  setForm(f => ({...f, order_type:t.k, table_id:''}));
                  setActiveTableOrder(null);
                  setMergeTargetOrder(null);
                }}
                style={{
                  flex:1, display:'flex', flexDirection:'column', alignItems:'center', gap:2,
                  padding:'7px 4px', borderRadius:'var(--r-md)', cursor:'pointer',
                  fontSize:10, fontWeight:700, fontFamily:'inherit',
                  background: form.order_type===t.k ? 'rgba(0,87,255,.12)' : 'var(--surface2)',
                  border:     form.order_type===t.k ? '1px solid rgba(0,87,255,.30)' : 'var(--bdr2)',
                  color:      form.order_type===t.k ? 'var(--blue-ult)' : 'var(--text3)',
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
            <div style={{ background:'rgba(0,87,255,.08)', border:'1px solid rgba(0,87,255,.25)',
              borderRadius:10, padding:'10px 12px', fontSize:12, flexShrink:0 }}>
              <div style={{ fontWeight:800, color:'var(--amber)', marginBottom:4 }}>
                ⚠️ Active order #{activeTableOrder.order_number} on this table
              </div>
              <div style={{ color:'var(--text2)', fontSize:11, marginBottom:8 }}>
                {(activeTableOrder.items||[]).map(i=>`${i.item_name}×${i.quantity}`).join(', ')} — {INR(activeTableOrder.total_amount)}
              </div>
              <div style={{ display:'flex', gap:6 }}>
                <button onClick={() => { setMergeTargetOrder(activeTableOrder); setActiveTableOrder(null); }}
                  style={{ flex:1, padding:'6px', borderRadius:8, background:'rgba(0,87,255,.12)',
                    border:'1px solid rgba(0,87,255,.30)', color:'var(--blue-ult)', fontSize:11,
                    fontWeight:700, cursor:'pointer', fontFamily:'inherit' }}>
                  ➕ Add to existing bill
                </button>
                <button onClick={() => setActiveTableOrder(null)}
                  style={{ flex:1, padding:'6px', borderRadius:8, background:'var(--surface2)',
                    border:'var(--bdr2)', color:'var(--text3)', fontSize:11,
                    fontWeight:700, cursor:'pointer', fontFamily:'inherit' }}>
                  🆕 New customer bill
                </button>
              </div>
            </div>
          )}

          {/* Cart items — scrollable */}
          <div style={{ flex:1, overflowY:'auto', WebkitOverflowScrolling:'touch', minHeight:80 }}>
            {cart.length===0 ? (
              <div style={{ display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center',
                padding:20, color:'var(--text3)', fontSize:12, textAlign:'center', gap:6, height:'100%' }}>
                <span style={{ fontSize:28, opacity:.35 }}>🛒</span>
                Tap menu items to add
              </div>
            ) : cart.map(item => (
              <div key={item.id} style={{ display:'flex', alignItems:'center', gap:8, padding:'8px 0', borderBottom:'var(--bdr2)' }}>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontWeight:700, fontSize:12, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{item.name}</div>
                  <div style={{ fontSize:11, color:'var(--blue-ult)', marginTop:2 }}>
                    {INR(item.price)} × {item.qty} = <strong>{INR(item.price*item.qty)}</strong>
                  </div>
                </div>
                <div style={{ display:'flex', alignItems:'center', gap:3, flexShrink:0 }}>
                  <button style={qtyBtn} onClick={() => changeQty(item.id,-1)}>−</button>
                  <span style={{ minWidth:22, textAlign:'center', fontWeight:700, fontSize:13, color:'var(--blue-ult)' }}>{item.qty}</span>
                  <button style={qtyBtn} onClick={() => changeQty(item.id,+1)}>+</button>
                </div>
              </div>
            ))}
          </div>

          {/* Totals */}
          {cart.length>0 && (
            <div style={{ background:'var(--surface2)', borderRadius:'var(--r-md)', padding:'10px 12px', flexShrink:0 }}>
              <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, color:'var(--text2)', marginBottom:3 }}>
                <span>Subtotal</span><span>{INR(subtotal)}</span>
              </div>
              <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, color:'var(--text2)', marginBottom:0 }}>
                <span>GST</span><span>{INR(tax)}</span>
              </div>
              <div style={{ display:'flex', justifyContent:'space-between', fontSize:15, fontWeight:700,
                borderTop:'var(--bdr-solid)', paddingTop:7, marginTop:6, color:'var(--text)' }}>
                <span>Total</span><span style={{ color:'var(--blue-ult)' }}>{INR(total)}</span>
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
          background:'var(--surface)',
          borderRadius:'inherit',
          padding:'20px 20px 24px',
          display:'flex', flexDirection:'column', gap:14,
          overflowY:'auto',
        }}>
          {/* Header */}
          <div style={{ display:'flex', alignItems:'center', gap:10 }}>
            <button onClick={() => setStep('build')} style={{
              background:'none', border:'none', color:'var(--text3)',
              fontSize:20, cursor:'pointer', padding:'2px 6px', lineHeight:1,
            }}>←</button>
            <div>
              <div style={{ fontWeight:700, fontSize:16, color:'var(--text)' }}>Confirm Order</div>
              <div style={{ fontSize:11, color:'var(--text3)' }}>Review before placing</div>
            </div>
          </div>

          {/* Order type + destination */}
          <div style={{ background:'var(--surface2)', borderRadius:'var(--r-md)', padding:'12px 14px' }}>
            <div style={{ display:'flex', alignItems:'center', gap:10 }}>
              <span style={{ fontSize:22 }}>
                {form.order_type==='dine-in' ? '🪑' : '🥡'}
              </span>
              <div>
                <div style={{ fontWeight:700, fontSize:13, textTransform:'capitalize', color:'var(--text)' }}>
                  {form.order_type.replace('-',' ')}
                </div>
                <div style={{ fontSize:11, color:'var(--blue-ult)' }}>
                  {mergeTargetOrder
                    ? `Adding to Order #${mergeTargetOrder.order_number}`
                    : form.order_type==='dine-in'
                    ? (tables.find(t => t.id===form.table_id) ? `Table ${tables.find(t => t.id===form.table_id).table_number}` : '—')
                    : 'Walk-in / Takeaway'
                  }
                </div>
              </div>
            </div>
            {form.notes && (
              <div style={{ marginTop:8, fontSize:11, color:'var(--text3)', borderTop:'var(--bdr2)', paddingTop:8 }}>
                📝 {form.notes}
              </div>
            )}
          </div>

          {/* Items list */}
          <div>
            <div style={{ fontSize:10, fontWeight:700, color:'var(--text3)', textTransform:'uppercase', letterSpacing:1, marginBottom:8 }}>
              Items ({cartCount})
            </div>
            <div style={{ display:'flex', flexDirection:'column', gap:0 }}>
              {cart.map((item, idx) => (
                <div key={item.id} style={{
                  display:'flex', justifyContent:'space-between', alignItems:'center',
                  padding:'9px 0',
                  borderBottom: idx < cart.length-1 ? 'var(--bdr2)' : 'none',
                }}>
                  <div style={{ minWidth:0, flex:1 }}>
                    <div style={{ fontWeight:700, fontSize:13 }}>{item.name}</div>
                    <div style={{ fontSize:11, color:'var(--text3)', marginTop:1 }}>
                      {INR(item.price)} × {item.qty}
                    </div>
                  </div>
                  <div style={{ fontWeight:700, fontSize:13, color:'var(--blue-ult)', flexShrink:0, marginLeft:12 }}>
                    {INR(item.price * item.qty)}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Totals summary */}
          <div style={{ background:'var(--surface2)', borderRadius:'var(--r-md)', padding:'12px 14px' }}>
            <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, color:'var(--text2)', marginBottom:4 }}>
              <span>Subtotal</span><span>{INR(subtotal)}</span>
            </div>
            <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, color:'var(--text2)', marginBottom:4 }}>
              <span>GST</span><span>{INR(tax)}</span>
            </div>
            <div style={{
              display:'flex', justifyContent:'space-between',
              fontSize:18, fontWeight:700, color:'var(--text)',
              borderTop:'var(--bdr-solid)', paddingTop:10, marginTop:4,
            }}>
              <span>Total</span>
              <span style={{ color:'var(--blue-ult)' }}>{INR(total)}</span>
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
      </div>)}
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
      <div style={{ background:'var(--surface2)', borderRadius:'var(--r-md)', padding:14, marginBottom:16 }}>
        <div style={{ display:'flex', justifyContent:'space-between', marginBottom:4 }}>
          <span style={{ fontSize:12, color:'var(--text3)' }}>Total Due</span>
          <span style={{ fontWeight:700, fontSize:20, color:'var(--blue-ult)' }}>{INR(order.total_amount)}</span>
        </div>
        <div style={{ fontSize:11, color:'var(--text3)' }}>
          {order.table_number ? `Table ${order.table_number}` : 'Takeaway'}
        </div>
      </div>

      <div className="field">
        <label className="field-label">Payment Mode</label>
        <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:7 }}>
          {[['cash','💵','Cash'],['card','💳','Card'],['upi','📱','UPI']]
            .map(([k,ic,lb]) => (
            <button key={k} onClick={() => setMode(k)} className="btn btn-sm" style={{
              justifyContent:'center', minHeight:44,
              background: mode===k ? 'rgba(0,87,255,.12)' : 'var(--surface2)',
              border:     mode===k ? '1px solid rgba(0,87,255,.30)' : 'var(--bdr2)',
              color:      mode===k ? 'var(--blue-ult)' : 'var(--text3)',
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
        background:'var(--surface2)', borderRadius:'var(--r-md)', padding:'12px 16px',
        marginBottom:16, display:'flex', justifyContent:'space-between', alignItems:'center',
      }}>
        <div>
          <div style={{ fontSize:11, color:'var(--text3)', marginBottom:2 }}>Amount to collect</div>
          <div style={{ fontSize:24, fontWeight:900, color:'var(--blue-ult)' }}>
            {INRfmt(order.total_amount)}
          </div>
        </div>
        <div style={{ fontSize:11, color:'var(--text3)', textAlign:'right' }}>
          {order.order_type?.replace('-',' ')}<br/>
          {order.table_number ? `Table ${order.table_number}` : ''}
        </div>
      </div>

      {/* Payment mode */}
      <div style={{ marginBottom:12 }}>
        <label style={{ fontSize:11, color:'var(--text3)', display:'block', marginBottom:8,
          textTransform:'uppercase', letterSpacing:.8 }}>Payment Method Received</label>
        <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:7 }}>
          {[['cash','💵','Cash'],['card','💳','Card'],['upi','📱','UPI'],['bank_transfer','🏦','Bank']].map(([k,ic,lb]) => (
            <button key={k} onClick={() => setMode(k)} className="btn btn-sm"
              style={{ justifyContent:'center', minHeight:44,
                background: mode===k ? 'rgba(0,87,255,.12)' : 'var(--surface2)',
                border:     mode===k ? '1px solid rgba(0,87,255,.30)' : 'var(--bdr2)',
                color:      mode===k ? 'var(--blue-ult)' : 'var(--text3)',
              }}>{ic} {lb}</button>
          ))}
        </div>
      </div>
      {mode !== 'cash' && (
        <div style={{ marginBottom:14 }}>
          <label style={{ fontSize:11, color:'var(--text3)', display:'block', marginBottom:6 }}>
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
  const { hotel, order, totals, generated_at } = data;

  // Determine customer label
  const customerLabel = order.guest_name
    ? `${order.guest_name}${order.room_number ? ` · Room ${order.room_number}` : ''}`
    : order.table_number
    ? `Table ${order.table_number}`
    : 'Walk-in / Takeaway';

  // Phone for customer (room guests have phone)
  const customerPhone = order.guest_phone || '';

  // Derive CGST/SGST (intra-state, split equally) vs IGST from breakdown
  // For hotels, all local orders use CGST+SGST. IGST only for inter-state.
  const gstRows = Object.entries(totals.gst_breakdown || {}).map(([rateKey, v]) => {
    const rate  = parseFloat(v.rate);
    const cgst  = parseFloat((v.tax / 2).toFixed(2));
    const sgst  = cgst;
    return { rateKey, taxable: v.taxable, cgst, sgst, total: v.tax };
  });

  // Total paid so far
  const totalPaid = (order.payments || []).reduce((s, p) => s + parseFloat(p.amount || 0), 0);
  const balance   = parseFloat(order.total_amount) - totalPaid;

  return (
    <Modal title="" maxWidth={740} onClose={onClose}>
      {/* Action bar — hidden on print */}
      <div className="no-print" style={{ display:'flex', gap:8, marginBottom:16, justifyContent:'flex-end', alignItems:'center' }}>
        <span style={{ fontSize:11, color:'var(--text3)', flex:1 }}>
          Generated: {new Date(generated_at).toLocaleString()}
        </span>
        <button className="btn btn-ghost" onClick={onClose}>Close</button>
        <button className="btn btn-primary" onClick={() => window.print()}>🖨️ Print / Save PDF</button>
      </div>

      {/* ── Invoice body ── */}
      <div className="invoice-box" id="invoice-print" style={{ fontFamily: 'Arial, sans-serif', fontSize: 12, color: '#1a1208', lineHeight: 1.5 }}>

        {/* Header */}
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:14 }}>
          <div>
            <div style={{ fontSize:20, fontWeight:800, color:'#1a1208', marginBottom:2 }}>{hotel.name}</div>
            {hotel.address && <div style={{ fontSize:11, color:'#555' }}>{hotel.address}</div>}
            {hotel.phone   && <div style={{ fontSize:11, color:'#555' }}>📞 {hotel.phone}</div>}
            {hotel.gst_no  && <div style={{ fontSize:11, color:'#555' }}>GSTIN: <strong style={{ fontFamily:'monospace', letterSpacing:'1px' }}>{hotel.gst_no}</strong></div>}
          </div>
          <div style={{ textAlign:'right' }}>
            <div style={{ fontSize:18, fontWeight:900, color:'#0057FF', letterSpacing:1 }}>TAX INVOICE</div>
            <div style={{ fontSize:13, fontWeight:700 }}>{order.order_number}</div>
            <div style={{ fontSize:11, color:'#666' }}>{new Date(order.created_at).toLocaleString()}</div>
          </div>
        </div>

        <div className="inv-divider" style={{ borderTop:'2px solid #1a1208', marginBottom:12 }}/>

        {/* Bill to + order info */}
        <div style={{ display:'flex', justifyContent:'space-between', marginBottom:14, flexWrap:'wrap', gap:8 }}>
          <div style={{ flex:1, minWidth:180 }}>
            <div style={{ fontSize:10, color:'#888', textTransform:'uppercase', letterSpacing:1, marginBottom:3 }}>Bill To</div>
            <div style={{ fontWeight:700 }}>{customerLabel}</div>
            {customerPhone && <div style={{ fontSize:11, color:'#555' }}>📱 {customerPhone}</div>}
          </div>
          <div style={{ minWidth:180, textAlign:'right' }}>
            <div style={{ fontSize:10, color:'#888', textTransform:'uppercase', letterSpacing:1, marginBottom:3 }}>Order Details</div>
            <div style={{ textTransform:'capitalize', fontWeight:600 }}>{order.order_type.replace('-',' ')}</div>
            {order.served_by && <div style={{ fontSize:11, color:'#555' }}>Served by: {order.served_by}</div>}
            <div style={{ fontSize:11, color: order.payment_status === 'paid' ? '#059669' : '#DC2626', fontWeight:700 }}>
              {order.payment_status === 'paid' ? '✅ PAID' :
               order.payment_status === 'room_charge' ? '🏨 ROOM CHARGE' :
               order.payment_status === 'pending' ? '⏳ UNPAID' : order.payment_status.replace('_',' ').toUpperCase()}
            </div>
          </div>
        </div>

        {/* Items table */}
        <div style={{ overflowX:'auto', marginBottom:14 }}>
          <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12 }}>
            <thead>
              <tr style={{ background:'#f0f4ff', borderBottom:'1px solid #ccc' }}>
                <th style={{ textAlign:'left',   padding:'5px 6px', fontWeight:700 }}>Item</th>
                <th style={{ textAlign:'center', padding:'5px 6px', fontWeight:700, width:40 }}>Qty</th>
                <th style={{ textAlign:'right',  padding:'5px 6px', fontWeight:700, width:75 }}>Rate (₹)</th>
                <th style={{ textAlign:'right',  padding:'5px 6px', fontWeight:700, width:55 }}>GST %</th>
                <th style={{ textAlign:'right',  padding:'5px 6px', fontWeight:700, width:75 }}>Tax (₹)</th>
                <th style={{ textAlign:'right',  padding:'5px 6px', fontWeight:700, width:85 }}>Amount (₹)</th>
              </tr>
            </thead>
            <tbody>
              {(order.items || []).map((item, idx) => (
                <tr key={idx} style={{ borderBottom:'1px solid #eee' }}>
                  <td style={{ padding:'5px 6px' }}>{item.item_name}</td>
                  <td style={{ padding:'5px 6px', textAlign:'center' }}>{item.quantity}</td>
                  <td style={{ padding:'5px 6px', textAlign:'right' }}>{parseFloat(item.unit_price).toFixed(2)}</td>
                  <td style={{ padding:'5px 6px', textAlign:'right' }}>{parseFloat(item.gst_percent || 0).toFixed(1)}%</td>
                  <td style={{ padding:'5px 6px', textAlign:'right' }}>{parseFloat(item.tax_amount || 0).toFixed(2)}</td>
                  <td style={{ padding:'5px 6px', textAlign:'right', fontWeight:600 }}>
                    {(parseFloat(item.subtotal || 0) + parseFloat(item.tax_amount || 0)).toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* GST summary + Totals side by side */}
        <div style={{ display:'flex', gap:20, flexWrap:'wrap', marginBottom:14 }}>

          {/* CGST/SGST breakdown */}
          {gstRows.length > 0 && (
            <div style={{ flex:1, minWidth:220 }}>
              <div style={{ fontSize:10, color:'#888', textTransform:'uppercase', letterSpacing:1, marginBottom:5 }}>GST Breakdown</div>
              <table style={{ width:'100%', borderCollapse:'collapse', fontSize:11 }}>
                <thead>
                  <tr style={{ background:'#f9f9f9', borderBottom:'1px solid #ddd' }}>
                    <th style={{ textAlign:'left',  padding:'3px 5px' }}>Rate</th>
                    <th style={{ textAlign:'right', padding:'3px 5px' }}>Taxable</th>
                    <th style={{ textAlign:'right', padding:'3px 5px' }}>CGST</th>
                    <th style={{ textAlign:'right', padding:'3px 5px' }}>SGST</th>
                    <th style={{ textAlign:'right', padding:'3px 5px' }}>Total Tax</th>
                  </tr>
                </thead>
                <tbody>
                  {gstRows.map(g => (
                    <tr key={g.rateKey} style={{ borderBottom:'1px solid #eee' }}>
                      <td style={{ padding:'3px 5px' }}>{g.rateKey}</td>
                      <td style={{ padding:'3px 5px', textAlign:'right' }}>{parseFloat(g.taxable).toFixed(2)}</td>
                      <td style={{ padding:'3px 5px', textAlign:'right' }}>{g.cgst.toFixed(2)}</td>
                      <td style={{ padding:'3px 5px', textAlign:'right' }}>{g.sgst.toFixed(2)}</td>
                      <td style={{ padding:'3px 5px', textAlign:'right', fontWeight:600 }}>{parseFloat(g.total).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Totals */}
          <div style={{ minWidth:210, marginLeft:'auto' }}>
            {[
              ['Subtotal (before tax)', totals.subtotal],
              ['Total GST', totals.tax_amount],
            ].map(([label, val]) => (
              <div key={label} style={{ display:'flex', justifyContent:'space-between', padding:'3px 0', fontSize:12 }}>
                <span style={{ color:'#555' }}>{label}</span>
                <span>₹{parseFloat(val).toFixed(2)}</span>
              </div>
            ))}
            <div style={{ display:'flex', justifyContent:'space-between', padding:'6px 0', fontWeight:900, fontSize:15, borderTop:'2px solid #1a1208', marginTop:4 }}>
              <span>GRAND TOTAL</span>
              <span>₹{parseFloat(order.total_amount).toFixed(2)}</span>
            </div>
            {/* Payment records */}
            {(order.payments || []).map((p, i) => (
              <div key={i} style={{ display:'flex', justifyContent:'space-between', padding:'2px 0', fontSize:11, color:'#059669' }}>
                <span>Paid via {p.payment_mode.replace('_',' ')} {p.paid_at ? `(${new Date(p.paid_at).toLocaleDateString()})` : ''}</span>
                <span>−₹{parseFloat(p.amount).toFixed(2)}</span>
              </div>
            ))}
            {totalPaid > 0 && balance > 0.01 && (
              <div style={{ display:'flex', justifyContent:'space-between', padding:'3px 0', fontWeight:700, fontSize:12, color:'#DC2626' }}>
                <span>Balance Due</span>
                <span>₹{balance.toFixed(2)}</span>
              </div>
            )}
            {totalPaid > 0 && balance <= 0.01 && (
              <div style={{ display:'flex', justifyContent:'space-between', padding:'3px 0', fontWeight:700, fontSize:12, color:'#059669' }}>
                <span>Fully Paid ✅</span>
                <span></span>
              </div>
            )}
          </div>
        </div>

        <div style={{ borderTop:'1px solid #ccc', marginTop:16, paddingTop:8, display:'flex', justifyContent:'space-between', fontSize:10, color:'#888' }}>
          <span>{hotel.name} · {hotel.gst_no ? `GSTIN: ${hotel.gst_no}` : 'Tax Invoice'}</span>
          <span>Thank you for your visit!</span>
        </div>
      </div>
    </Modal>
  );
}

/* ── jsPDF loader (shared by both bulk export functions) ─── */
let _jsPDFLoaded = false;
let _jsPDFPromise = null;
function loadJsPDF() {
  if (_jsPDFLoaded) return Promise.resolve();
  if (_jsPDFPromise) return _jsPDFPromise;
  _jsPDFPromise = new Promise((resolve, reject) => {
    if (window.jspdf) { _jsPDFLoaded = true; resolve(); return; }
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
    s.onload  = () => { _jsPDFLoaded = true; resolve(); };
    s.onerror = () => reject(new Error('Failed to load jsPDF'));
    document.head.appendChild(s);
  });
  return _jsPDFPromise;
}

/* ── Bulk QR PDF export — Tables ─────────────────────────── */
// Renders each table QR card onto a canvas using drawQRCard(),
// converts to PNG data URL, and places one card per PDF page.
// PDF is then saved as "{hotelName}-Table-QR-Codes.pdf".
async function handleBulkQRExport(tables, user, setBusy, toast) {
  if (!tables.length) return;
  setBusy(true);
  try {
    await loadQRScript();
    await loadJsPDF();

    const { jsPDF } = window.jspdf;
    // A4 portrait in mm: 210 × 297
    // QR card canvas: 600 × 820px → scale to fit A4 with 10mm margin
    const PAGE_W  = 210, PAGE_H  = 297;
    const MARGIN  = 10;
    const CARD_W  = PAGE_W - MARGIN * 2;   // 190mm
    const CARD_H  = Math.round(CARD_W * 820 / 600); // maintain aspect ratio
    const OFFSET_Y = (PAGE_H - CARD_H) / 2; // centre vertically

    const pdf      = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const hotelName = user?.tenant_name || 'Hotel';
    const slug      = user?.encrypted_slug || user?.tenant_slug || 'hotel';

    for (let i = 0; i < tables.length; i++) {
      const t   = tables[i];
      const url = `${window.location.origin}/qr/${slug}/${t.qr_token}`;
      if (!t.qr_token) continue;

      // Off-screen canvas
      const canvas = document.createElement('canvas');
      await drawQRCard({
        url,
        tableNumber  : t.table_number,
        tableCapacity: t.capacity,
        tableLocation: t.location,
        hotelName,
        canvasEl     : canvas,
      });

      const imgData = canvas.toDataURL('image/png');
      if (i > 0) pdf.addPage();
      pdf.addImage(imgData, 'PNG', MARGIN, OFFSET_Y, CARD_W, CARD_H);
    }

    pdf.save(`${hotelName.replace(/\s+/g,'-')}-Table-QR-Codes.pdf`);
    toast(`PDF exported — ${tables.length} table QR codes`, 'success');
  } catch (err) {
    toast('PDF export failed: ' + err.message, 'error');
  } finally {
    setBusy(false);
  }
}

/* ── Tables Manager Component ─────────────────────────────── */
function TablesManager({ toast, user }) {
  const [tables,    setTables]    = useState([]);
  const [loading,   setLoading]   = useState(true);
  const [editTable, setEditTable] = useState(null);
  const [showAdd,   setShowAdd]   = useState(false);
  const [qrTable,   setQrTable]   = useState(null); // QR code popup
  const [bulkQRBusy, setBulkQRBusy] = useState(false); // bulk PDF export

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
    available: 'var(--green)', occupied: 'var(--amber)', reserved: 'var(--blue, #3B82F6)'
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
          <div style={{ display:'flex', gap:8 }}>
            <button className="btn btn-ghost" disabled={bulkQRBusy || tables.length === 0}
              onClick={() => handleBulkQRExport(tables, user, setBulkQRBusy, toast)}>
              {bulkQRBusy ? '⏳ Generating…' : '⬇ Export All QRs (PDF)'}
            </button>
            <button className="btn btn-primary" onClick={() => setShowAdd(true)}>+ Add Table</button>
          </div>
        )}
      </div>

      {loading ? (
        <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28}/></div>
      ) : tables.length === 0 ? (
        <EmptyState icon="🪑" message="No tables yet. Add your first table."/>
      ) : (
        floors.map(floor => (
          <div key={floor} style={{ marginBottom:20 }}>
            <div style={{ fontSize:11, fontWeight:700, color:'var(--text3)',
              textTransform:'uppercase', letterSpacing:'1px', marginBottom:8 }}>
              {floors.length > 1 ? `Floor ${floor}` : 'All Tables'}
            </div>
            <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(180px,1fr))', gap:10 }}>
              {tables.filter(t => (t.floor||1) === floor).map(t => (
                <div key={t.id} className="card" style={{
                  borderLeft:`3px solid ${STATUS_COLOR[t.status]||'var(--text3)'}`,
                  padding:14,
                }}>
                  <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:6 }}>
                    <div style={{ fontWeight:800, fontSize:15, color:'var(--text)' }}>
                      T{t.table_number}
                    </div>
                    <Badge status={t.status}/>
                  </div>
                  <div style={{ fontSize:10, color:'var(--text3)', marginBottom:10 }}>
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
        <div style={{ position:'fixed', inset:0, background:'rgba(10,18,37,.55)',
          zIndex:9000, display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}>
          <div style={{ background:'var(--surface)', border:'1px solid rgba(220,38,38,.22)',
            borderRadius:16, padding:28, maxWidth:380, width:'100%', textAlign:'center' }}>
            <div style={{ fontSize:40, marginBottom:12 }}>🗑️</div>
            <div style={{ fontSize:16, fontWeight:800, color:'var(--text)', marginBottom:8 }}>
              Delete Table {deleteConfirm.table_number}?
            </div>
            <div style={{ fontSize:12, color:'var(--text3)', marginBottom:22, lineHeight:1.6 }}>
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



/* ─────────────────────────────────────────
   QR CODE MODAL — Production-Grade
   Generates a real scannable QR code entirely in the browser.
   • No backend required — uses qrcode.js via CDN
   • Branded card: hotel name (top) + QR + SuvidhaSetu ad (bottom)
   • Download PNG, Download SVG, Print Card
   • Uses tenant theme primary color for QR foreground
   Props: { table, onClose }
───────────────────────────────────────── */

// ── Load qrcode.js from CDN once ─────────────────────────────
let _qrLoaded = false;
let _qrLoadPromise = null;
function loadQRScript() {
  if (_qrLoaded) return Promise.resolve();
  if (_qrLoadPromise) return _qrLoadPromise;
  _qrLoadPromise = new Promise((resolve, reject) => {
    if (window.QRCode) { _qrLoaded = true; resolve(); return; }
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
    s.onload = () => { _qrLoaded = true; resolve(); };
    s.onerror = () => reject(new Error('Failed to load QR library'));
    document.head.appendChild(s);
  });
  return _qrLoadPromise;
}

// ── SuvidhaSetu brand constants (from brand.jsx) ─────────────
const SS_BRAND = {
  name: 'SuvidhaSetu',
  tagline: 'Hotel Management Platform',
  sub: 'सुविधा · सेतु · सफलता',
  phone: '+91-8370060350',
  email: 'biz@suvidhaSetu.in',
  color: '#0057FF',
};

// ── Get the tenant primary color from live CSS ────────────────
function getTenantPrimary() {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--blue').trim();
  return v || '#0057FF';
}

// ── Draw the full branded QR card onto a canvas ───────────────
async function drawQRCard({ url, tableNumber, tableCapacity, tableLocation, hotelName, canvasEl }) {
  await loadQRScript();

  const W = 600, H = 820;
  const primaryColor = getTenantPrimary();

  const ctx = canvasEl.getContext('2d');
  canvasEl.width  = W;
  canvasEl.height = H;

  // ── Background ──────────────────────────────────────────────
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  // ── Top accent bar ──────────────────────────────────────────
  ctx.fillStyle = primaryColor;
  ctx.fillRect(0, 0, W, 8);

  // ── Hotel name ──────────────────────────────────────────────
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 28px "DM Sans", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(hotelName || 'Welcome', W / 2, 60);

  // ── Divider ─────────────────────────────────────────────────
  ctx.strokeStyle = '#E2E8FF';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(40, 74); ctx.lineTo(W - 40, 74);
  ctx.stroke();

  // ── Table label ─────────────────────────────────────────────
  ctx.fillStyle = primaryColor;
  ctx.font = 'bold 46px "DM Sans", Arial, sans-serif';
  ctx.fillText(`Table ${tableNumber}`, W / 2, 130);

  // ── Capacity / Location ─────────────────────────────────────
  const meta = [
    tableCapacity ? `👥 ${tableCapacity} seats` : '',
    tableLocation ? `📍 ${tableLocation}` : '',
  ].filter(Boolean).join('   ');
  if (meta) {
    ctx.fillStyle = '#64748B';
    ctx.font = '18px "DM Sans", Arial, sans-serif';
    ctx.fillText(meta, W / 2, 162);
  }

  // ── QR code (drawn into an offscreen div, then onto canvas) ──
  const qrSize = 320;
  const qrX    = (W - qrSize) / 2;
  const qrY    = 185;

  // Generate QR into a hidden div
  const tmp = document.createElement('div');
  tmp.style.cssText = 'position:absolute;left:-9999px;top:-9999px;width:'+qrSize+'px;height:'+qrSize+'px;';
  document.body.appendChild(tmp);

  await new Promise((resolve, reject) => {
    try {
      /* global QRCode */
      new window.QRCode(tmp, {
        text            : url,
        width           : qrSize,
        height          : qrSize,
        colorDark       : primaryColor,
        colorLight      : '#FFFFFF',
        correctLevel    : window.QRCode.CorrectLevel.H,
      });
      // QRCode renders synchronously for most cases
      setTimeout(resolve, 80);
    } catch(e) { reject(e); }
  });

  // Draw QR image from the generated canvas/img in tmp
  const qrImg = tmp.querySelector('img') || tmp.querySelector('canvas');
  const pad = 12;
  if (qrImg) {
    // Add white rounded rect background behind QR
    ctx.fillStyle = '#FFFFFF';
    ctx.shadowColor = 'rgba(0,87,255,0.12)';
    ctx.shadowBlur = 24;
    roundRect(ctx, qrX - pad, qrY - pad, qrSize + pad*2, qrSize + pad*2, 16);
    ctx.fill();
    ctx.shadowBlur = 0;

    if (qrImg.tagName === 'CANVAS') {
      ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);
    } else {
      await new Promise(res => {
        const i = new Image();
        i.onload = () => { ctx.drawImage(i, qrX, qrY, qrSize, qrSize); res(); };
        i.src = qrImg.src;
      });
    }
  }
  document.body.removeChild(tmp);

  // ── "Scan to Order" label ────────────────────────────────────
  const labelY = qrY + qrSize + pad + 36;
  ctx.fillStyle = primaryColor;
  ctx.font = 'bold 22px "DM Sans", Arial, sans-serif';
  ctx.fillText('📱 Scan to Order & Request Service', W / 2, labelY);

  // ── Instructions ─────────────────────────────────────────────
  ctx.fillStyle = '#64748B';
  ctx.font = '15px "DM Sans", Arial, sans-serif';
  const steps = ['1. Scan the QR code above', '2. Browse the menu & place your order', '3. Track your order in real-time'];
  steps.forEach((step, i) => {
    ctx.fillText(step, W / 2, labelY + 32 + i * 24);
  });

  // ── Divider ─────────────────────────────────────────────────
  const divY = labelY + 120;
  ctx.strokeStyle = '#E2E8FF';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(40, divY); ctx.lineTo(W - 40, divY);
  ctx.stroke();

  // ── SuvidhaSetu ad / footer ─────────────────────────────────
  const adY = divY + 20;

  // Powered by pill
  ctx.fillStyle = 'rgba(0,87,255,0.07)';
  roundRect(ctx, 40, adY, W - 80, 80, 10);
  ctx.fill();

  ctx.fillStyle = '#64748B';
  ctx.font = '12px "DM Sans", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Powered by', W / 2, adY + 22);

  ctx.fillStyle = SS_BRAND.color;
  ctx.font = 'bold 22px "DM Sans", Arial, sans-serif';
  ctx.fillText(SS_BRAND.name, W / 2, adY + 48);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '13px "DM Sans", Arial, sans-serif';
  ctx.fillText(SS_BRAND.tagline, W / 2, adY + 68);

  // Contact line
  ctx.fillStyle = '#94A3B8';
  ctx.font = '12px "DM Sans", Arial, sans-serif';
  ctx.fillText(`${SS_BRAND.phone}  ·  ${SS_BRAND.email}`, W / 2, adY + 92);

  // ── Bottom accent bar ────────────────────────────────────────
  ctx.fillStyle = primaryColor;
  ctx.fillRect(0, H - 6, W, 6);

  return canvasEl;
}

// ── Utility: rounded rect path ────────────────────────────────
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

// ── The Modal Component ───────────────────────────────────────
function QRCodeModal({ table, onClose }) {
  const { user } = useAuth();
  const toast    = useToast();

  const [status,    setStatus]    = useState('loading'); // loading | ready | error
  const [errorMsg,  setErrorMsg]  = useState('');
  const canvasRef = useRef(null);

  const tenantSlug = user?.encrypted_slug || user?.tenant_slug || 'hotel';
  const hotelName  = user?.tenant_name || 'Hotel';
  const fullUrl = (table.qr_token && tenantSlug)
    ? `${window.location.origin}/qr/${tenantSlug}/${table.qr_token}`
    : null;

  // Draw the QR card once the canvas is mounted
  useEffect(() => {
    if (!canvasRef.current || !fullUrl) {
      setStatus(fullUrl ? 'loading' : 'error');
      if (!fullUrl) setErrorMsg('No QR token found. Run migration_v4_complete.sql to generate tokens.');
      return;
    }
    setStatus('loading');
    drawQRCard({
      url           : fullUrl,
      tableNumber   : table.table_number,
      tableCapacity : table.capacity,
      tableLocation : table.location,
      hotelName,
      canvasEl      : canvasRef.current,
    })
      .then(() => setStatus('ready'))
      .catch(e => { setStatus('error'); setErrorMsg(e.message || 'QR generation failed'); });
  }, [fullUrl, hotelName, table.table_number, table.capacity, table.location]);

  // ── Download PNG ─────────────────────────────────────────────
  function downloadPNG() {
    if (!canvasRef.current) return;
    const a = document.createElement('a');
    a.href     = canvasRef.current.toDataURL('image/png');
    a.download = `QR-Table-${table.table_number}.png`;
    a.click();
  }

  // ── Copy link ─────────────────────────────────────────────────
  function copyUrl() {
    if (!fullUrl) return;
    navigator.clipboard?.writeText(fullUrl)
      .then(() => toast('Link copied!', 'success'))
      .catch(() => toast('Copy failed', 'warning'));
  }

  // ── Print ─────────────────────────────────────────────────────
  function printQR() {
    if (!canvasRef.current || status !== 'ready') return;
    const dataUrl = canvasRef.current.toDataURL('image/png');
    const win = window.open('', '_blank', 'width=660,height=900');
    win.document.write(`<!DOCTYPE html><html><head>
      <title>QR - Table ${table.table_number}</title>
      <style>
        body { margin:0; padding:24px; background:#fff; display:flex;
               justify-content:center; font-family:Arial,sans-serif; }
        img  { max-width:600px; width:100%; border-radius:12px;
               box-shadow:0 4px 24px rgba(0,0,0,.10); }
        @media print { body { padding:0; } img { box-shadow:none; } }
      </style></head>
      <body><img src="${dataUrl}" /></body></html>`);
    win.document.close();
    setTimeout(() => win.print(), 500);
  }

  return (
    <Modal title={`Table ${table.table_number} — QR Code`} onClose={onClose} maxWidth={460}>
      <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:14, padding:'8px 0 16px' }}>

        {/* ── Canvas preview ─────────────────────────────────── */}
        <div style={{
          width:'100%', maxWidth:360,
          aspectRatio:'600/820',
          borderRadius:12,
          overflow:'hidden',
          border:'1px solid rgba(0,87,255,.12)',
          background:'var(--surface2)',
          display:'flex', alignItems:'center', justifyContent:'center',
          position:'relative',
        }}>
          {/* Canvas always rendered — hidden during loading */}
          <canvas
            ref={canvasRef}
            style={{
              width:'100%', height:'100%',
              display: status === 'loading' ? 'none' : 'block',
              objectFit:'contain',
            }}
          />
          {status === 'loading' && <Spinner />}
          {status === 'error' && (
            <div style={{ fontSize:12, color:'var(--red)', padding:16, textAlign:'center', lineHeight:1.5 }}>
              ⚠️ {errorMsg}
            </div>
          )}
        </div>

        {/* ── URL ────────────────────────────────────────────── */}
        {fullUrl && (
          <div style={{
            width:'100%', maxWidth:360,
            background:'rgba(255,255,255,.04)',
            border:'1px solid rgba(255,255,255,.08)',
            borderRadius:8, padding:'8px 10px',
            fontSize:10, color:'var(--text3)',
            wordBreak:'break-all', fontFamily:'monospace', textAlign:'left',
          }}>
            {fullUrl}
          </div>
        )}

        {/* ── Actions ────────────────────────────────────────── */}
        <div style={{ display:'flex', gap:8, flexWrap:'wrap', justifyContent:'center' }}>
          <button className="btn btn-ghost" onClick={copyUrl}>
            📋 Copy Link
          </button>
          <button className="btn btn-ghost" onClick={downloadPNG} disabled={status !== 'ready'}>
            ⬇ Download PNG
          </button>
          <button className="btn btn-primary" onClick={printQR} disabled={status !== 'ready'}>
            🖨️ Print Card
          </button>
        </div>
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
  const isMobile = useMediaQuery(BREAKPOINTS.mobile);
  const [tab, setTab] = useState('menu');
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

  const editQtyBtn = {
    width:30, height:30, borderRadius:6, flexShrink:0,
    background:'var(--surface2)', border:'1px solid rgba(0,87,255,.06)',
    color:'var(--text)', fontSize:15, fontWeight:700, cursor:'pointer',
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
      subtitle={`${order.order_type} · ${order.table_number ? `Table ${order.table_number}` : 'Takeaway'}`}
      maxWidth={860} onClose={onClose}>
      <div style={{ display:'flex', flexDirection:'column', flex:1, minHeight:0 }}>
      {/* Mobile tabs */}
      <div style={{ display:'flex', gap:4, marginBottom:12,
        background:'var(--surface2)', borderRadius:'var(--r-md)', padding:3 }} className="co-mob-tabs">
        {[{id:'menu',label:'🍴 Menu'},{id:'cart',label:`🛒 Cart${cartCount?` (${cartCount})`:''}`}].map(t => (
          <button key={t.id} onClick={() => setTab(t.id)} style={{
            flex:1, padding:'8px 6px', borderRadius:'calc(var(--r-md) - 2px)',
            border: tab===t.id ? '1px solid rgba(0,87,255,.30)' : 'none',
            background: tab===t.id ? 'rgba(0,87,255,.12)' : 'transparent',
            color: tab===t.id ? 'var(--blue-ult)' : 'var(--text3)',
            fontWeight:700, fontSize:12, cursor:'pointer', fontFamily:'inherit',
          }}>{t.label}</button>
        ))}
      </div>

      <div className="co-layout">
        {/* LEFT: Menu */}
        <div className="co-menu-col" style={{ display: isMobile && tab !== 'menu' ? 'none' : 'flex', flexDirection:'column' }}>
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
                    borderBottom:'var(--bdr2)', cursor: oos ? 'not-allowed' : 'pointer',
                    opacity: oos ? .4 : 1 }}
                  onMouseEnter={e => { if (!oos) e.currentTarget.style.background='var(--surface)'; }}
                  onMouseLeave={e => { e.currentTarget.style.background=''; }}>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontSize:12, fontWeight:700 }}>{item.name}</div>
                    <div style={{ display:'flex', gap:6, marginTop:2 }}>
                      <span style={{ fontSize:12, color:'var(--blue-ult)', fontWeight:700 }}>{INR(item.price)}</span>
                      {oos && <span style={{ fontSize:9, color:'var(--red)', background:'var(--red-s)', padding:'1px 5px', borderRadius:99 }}>Out of stock</span>}
                    </div>
                  </div>
                  {inCart ? (
                    <div style={{ display:'flex', alignItems:'center', gap:3, flexShrink:0 }} onClick={e => e.stopPropagation()}>
                      <button style={editQtyBtn} onClick={() => changeQty(item.id, -1)}>−</button>
                      <span style={{ minWidth:20, textAlign:'center', fontWeight:700, fontSize:13, color:'var(--blue-ult)' }}>{inCart.qty}</span>
                      <button style={editQtyBtn} onClick={() => changeQty(item.id, +1)}>+</button>
                    </div>
                  ) : (
                    <button disabled={oos} onClick={e => { e.stopPropagation(); if (!oos) addToCart(item); }}
                      style={{ width:28, height:28, borderRadius:'50%', flexShrink:0, display:'flex',
                        alignItems:'center', justifyContent:'center',
                        background:'rgba(0,87,255,.12)', border:'1px solid rgba(0,87,255,.30)',
                        color:'var(--blue-ult)', fontSize:18, cursor: oos?'not-allowed':'pointer', opacity:oos?.3:1 }}>+</button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="co-divider" />

        {/* RIGHT: Cart */}
        <div className="co-cart-col" style={{ display: isMobile && tab !== 'cart' ? 'none' : 'flex', flexDirection:'column', gap:10 }}>
          <div style={{ background:'rgba(0,87,255,.06)', border:'1px solid rgba(0,87,255,.18)',
            borderRadius:8, padding:'7px 12px', fontSize:11, color:'var(--blue-ult)', flexShrink:0 }}>
            ✎ Editing order — changes apply immediately to stock
          </div>

          {/* Cart items */}
          <div style={{ flex:1, overflowY:'auto', minHeight:80 }}>
            {cart.length === 0 ? (
              <div style={{ textAlign:'center', color:'var(--text3)', fontSize:12, padding:24 }}>Cart is empty</div>
            ) : cart.map(item => (
              <div key={item.id} style={{ display:'flex', alignItems:'center', gap:8, padding:'8px 0', borderBottom:'var(--bdr2)' }}>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontWeight:700, fontSize:12 }}>{item.name}</div>
                  <div style={{ fontSize:11, color:'var(--blue-ult)', marginTop:2 }}>
                    {INR(item.price)} × {item.qty} = <strong>{INR(item.price * item.qty)}</strong>
                  </div>
                </div>
                <div style={{ display:'flex', alignItems:'center', gap:3, flexShrink:0 }}>
                  <button style={editQtyBtn} onClick={() => changeQty(item.id, -1)}>−</button>
                  <span style={{ minWidth:20, textAlign:'center', fontWeight:700, fontSize:13, color:'var(--blue-ult)' }}>{item.qty}</span>
                  <button style={editQtyBtn} onClick={() => changeQty(item.id, +1)}>+</button>
                </div>
              </div>
            ))}
          </div>

          {cart.length > 0 && (
            <div style={{ background:'var(--surface2)', borderRadius:'var(--r-md)', padding:'10px 12px', flexShrink:0 }}>
              <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, color:'var(--text2)', marginBottom:3 }}>
                <span>Subtotal</span><span>{INR(subtotal)}</span>
              </div>
              <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, color:'var(--text2)' }}>
                <span>GST</span><span>{INR(tax)}</span>
              </div>
              <div style={{ display:'flex', justifyContent:'space-between', fontSize:15, fontWeight:700,
                borderTop:'var(--bdr-solid)', paddingTop:7, marginTop:6 }}>
                <span>Total</span><span style={{ color:'var(--blue-ult)' }}>{INR(total)}</span>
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
          background: selected === '' ? 'rgba(0,87,255,.08)' : 'var(--surface2)',
          border: selected === '' ? '1px solid rgba(0,87,255,.25)' : '1px solid rgba(0,87,255,.06)',
          transition:'all .1s',
        }}>
          <span style={{ fontSize:18 }}>🚫</span>
          <div style={{ flex:1 }}>
            <div style={{ fontSize:12, fontWeight:700,
              color: selected === '' ? 'var(--blue-ult)' : 'var(--text2)' }}>Not Assigned</div>
            <div style={{ fontSize:10, color:'var(--text3)' }}>Remove staff assignment</div>
          </div>
          {selected === '' && <span style={{ color:'var(--blue-ult)' }}>✓</span>}
        </div>

        {/* Staff list */}
        {active.length === 0 ? (
          <div style={{ padding:'16px', textAlign:'center', color:'var(--text3)', fontSize:12,
            background:'var(--surface2)', borderRadius:8 }}>
            No active staff found.<br/>
            <span style={{ fontSize:10 }}>Add staff members in the Staff section first.</span>
          </div>
        ) : (
          active.map(s => (
            <div key={s.id} onClick={() => setSelected(s.id)} style={{
              display:'flex', alignItems:'center', gap:10, padding:'10px 12px',
              borderRadius:10, cursor:'pointer', marginBottom:6,
              background: selected === s.id ? 'rgba(5,150,105,.08)' : 'var(--surface2)',
              border: selected === s.id ? '1px solid rgba(5,150,105,.24)' : '1px solid rgba(0,87,255,.06)',
              transition:'all .1s',
            }}>
              <div style={{
                width:34, height:34, borderRadius:'50%', background:'var(--surface3)',
                display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0,
                fontSize:14, fontWeight:800, color:'var(--blue-ult)',
              }}>
                {s.name?.[0]?.toUpperCase()}
              </div>
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ fontSize:12, fontWeight:700,
                  color: selected === s.id ? 'var(--green)' : 'var(--text)' }}>
                  {s.name}
                </div>
                <div style={{ fontSize:10, color:'var(--text3)', textTransform:'capitalize' }}>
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