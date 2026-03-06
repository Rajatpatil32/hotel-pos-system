import { useState, useEffect, useCallback } from 'react';
import { api } from '../../utils/api';
import { INR, Badge, EmptyState, Spinner } from '../../components/shared';
import { useLang } from '../../context/LangContext';

export default function DashboardPage({ features = {}, onNavigate }) {
  const { t, lang } = useLang();
  const [stats,    setStats]    = useState(null);
  const [orders,   setOrders]   = useState([]);
  const [lowStock, setLowStock] = useState([]);
  const [roomDues, setRoomDues] = useState([]);
  const [loading,  setLoading]  = useState(true);

  const showOrders  = features.orders  !== false;
  const showRooms   = features.rooms   !== false;
  const showReports = features.reports !== false;

  const load = useCallback(async () => {
    try {
      const calls = [api.rptDaily()];
      if (showOrders) calls.push(api.orders({ status:'new' }));
      if (showOrders) calls.push(api.lowStock());
      if (showRooms)  calls.push(api.roomDues());

      const results = await Promise.allSettled(calls);
      let i = 0;

      const daily = results[i++];
      if (daily.status === 'fulfilled') setStats(daily.value.data);

      if (showOrders) {
        const active = results[i++];
        if (active.status === 'fulfilled') setOrders(active.value.data?.slice(0,8) || []);
        const low = results[i++];
        if (low.status === 'fulfilled') setLowStock(low.value.data?.slice(0,5) || []);
      }
      if (showRooms) {
        const dues = results[i++];
        if (dues.status === 'fulfilled') setRoomDues(dues.value.data?.slice(0,5) || []);
      }
    } catch (e) {
      console.error('Dashboard error:', e);
    } finally {
      setLoading(false);
    }
  }, [showOrders, showRooms]);

  useEffect(() => {
    load();
    const id = setInterval(load, 15000);
    return () => clearInterval(id);
  }, [load]);

  if (loading) return (
    <div style={{ display:'flex', alignItems:'center', justifyContent:'center',
      height:'100%', gap:12 }}>
      <Spinner size={32} />
      <span style={{ color:'var(--cream4)', fontSize:12 }}>Loading dashboard…</span>
    </div>
  );

  const s = stats?.summary || {};

  return (
    <div className="page-body" style={{ overflowY:'auto' }}>

      {/* Stats Row — only show relevant stats */}
      <div className="stats-grid">
        {showOrders && <>
          <StatCard color="gold"  icon="📦"
            val={s.total_orders||0}
            label={t('todayOrders')}
            sub={`${s.cancelled_orders||0} ${lang==='hi'?'रद्द':'cancelled'}`}
            onClick={() => onNavigate?.('orders')} />
          <StatCard color="green" icon="✅"
            val={s.completed_orders||0}
            label={t('completed')}
            onClick={() => onNavigate?.('orders')} />
          <StatCard color="amber" icon="⏳"
            val={(s.total_orders||0)-(s.completed_orders||0)-(s.cancelled_orders||0)}
            label={t('active')}
            sub={(s.total_orders||0)-(s.completed_orders||0)-(s.cancelled_orders||0)>0 ? (lang==='hi'?'ध्यान चाहिए':'needs attention') : (lang==='hi'?'सब ठीक':'all clear')}
            onClick={() => onNavigate?.('orders')} />
        </>}
        {showReports && <>
          <StatCard color="blue"  icon="💰"
            val={INR(s.collected||0)}
            label={t('revenueCollected')}
            onClick={() => onNavigate?.('reports')} />
          <StatCard color="green" icon="📊"
            val={INR(s.gross_sales||0)}
            label={t('grossSales')}
            onClick={() => onNavigate?.('reports')} />
          <StatCard color="amber" icon="🧾"
            val={INR(s.total_tax||0)}
            label={t('gstCollected')}
            onClick={() => onNavigate?.('reports')} />
        </>}
        {!showOrders && !showReports && (
          <div style={{ gridColumn:'1/-1', textAlign:'center', padding:20, color:'var(--cream4)' }}>
            {lang==='hi' ? 'होटल POS में आपका स्वागत है' : 'Welcome to Hotel POS'}
          </div>
        )}
      </div>

      {/* Main grid — adapts to features */}
      <div style={{
        display:'grid',
        gridTemplateColumns: showOrders && showRooms ? '1fr 1fr 1fr' :
                             showOrders              ? '1fr 1fr' : '1fr',
        gap:14,
      }}>

        {/* Live New Orders */}
        {showOrders && (
          <div className="card" style={{ gridColumn: showRooms ? '1 / 3' : '1 / -1' }}>
            <div className="card-hd" style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
              <span>⚡ {t ? t('newOrders') : 'New Incoming Orders'}</span>
              {orders.length > 0 && (
                <button className="btn btn-sm btn-primary" onClick={() => onNavigate?.('orders')}>
                  {lang==='hi' ? 'सभी देखें →' : 'View All →'}
                </button>
              )}
            </div>
            {orders.length === 0 ? (
              <div style={{ padding:20 }}><EmptyState icon="✅" message="No new orders" /></div>
            ) : (
              <table className="data-table">
                <thead><tr>
                  <th>#</th><th>Customer</th><th>Type</th><th>Amount</th><th>Status</th><th>Time</th>
                </tr></thead>
                <tbody>
                  {orders.map(o => (
                    <tr key={o.id} onClick={() => onNavigate?.('orders')} style={{ cursor:'pointer' }}>
                      <td style={{fontFamily:'monospace',fontSize:11}}>{o.order_number}</td>
                      <td>
                        <div style={{fontWeight:700,fontSize:12}}>
                          {o.guest_name || (o.room_number ? `Room ${o.room_number}` : `Table ${o.table_number || ''}`)}
                        </div>
                        <div style={{fontSize:10,color:'var(--cream4)'}}>{o.created_by_name}</div>
                      </td>
                      <td><Badge status={o.order_type} /></td>
                      <td style={{fontWeight:700,color:'var(--gold-lt)'}}>{INR(o.total_amount)}</td>
                      <td><Badge status={o.status} /></td>
                      <td style={{fontSize:10,color:'var(--cream4)'}}>
                        {new Date(o.created_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Room & Stock side column */}
        {(showRooms || showOrders) && (
          <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
            {showRooms && (
              <div className="card">
                <div className="card-hd">🏨 Room Pending Dues</div>
                <div style={{ padding:'8px 14px' }}>
                  {roomDues.length === 0 ? (
                    <div style={{fontSize:12,color:'var(--cream4)',padding:'8px 0'}}>No pending dues</div>
                  ) : roomDues.map(r => (
                    <div key={r.id || r.room_number}
                      style={{ padding:'8px 0', fontSize:12, borderBottom:'var(--border2)' }}>
                      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start' }}>
                        <div>
                          <span style={{ fontWeight:700 }}>Room {r.room_number}</span>
                          {r.guest_name && <div style={{ fontSize:10, color:'var(--cream4)' }}>{r.guest_name}</div>}
                          {r.nights_stayed > 0 && (
                            <div style={{ fontSize:10, color:'var(--cream4)' }}>
                              {r.nights_stayed} night{r.nights_stayed!==1?'s':''}
                              {parseFloat(r.advance_payment||0)>0 && <span style={{ color:'var(--green)', marginLeft:4 }}>· Adv. {INR(r.advance_payment)}</span>}
                            </div>
                          )}
                        </div>
                        <div style={{ textAlign:'right', flexShrink:0, marginLeft:8 }}>
                          <div style={{ color: parseFloat(r.total_due)>0 ? 'var(--red)' : 'var(--green)', fontWeight:700 }}>
                            {INR(r.total_due)}
                          </div>
                          <div style={{ fontSize:10, color:'var(--cream4)' }}>balance due</div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {showOrders && (
              <div className="card">
                <div className="card-hd">⚠️ Low Stock Items</div>
                <div style={{ padding:'8px 14px' }}>
                  {lowStock.length === 0 ? (
                    <div style={{fontSize:12,color:'var(--cream4)',padding:'8px 0'}}>All stock healthy</div>
                  ) : lowStock.map(i => (
                    <div key={i.id} style={{ display:'flex',justifyContent:'space-between',
                      padding:'5px 0',fontSize:12,borderBottom:'var(--border2)' }}>
                      <span className="truncate" style={{ maxWidth:130 }}>{i.name}</span>
                      <span style={{ color: i.stock_quantity===0?'var(--red)':'var(--amber)', fontWeight:700 }}>
                        {i.stock_quantity} left
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Payment modes (only if reports enabled) */}
      {showReports && stats?.by_payment_mode?.length > 0 && (
        <div className="card" style={{ marginTop:14 }}>
          <div className="card-hd">💳 Today's Payments by Mode</div>
          <table className="data-table">
            <thead><tr><th>Mode</th><th>Transactions</th><th>Total</th></tr></thead>
            <tbody>
              {stats.by_payment_mode.map(p => (
                <tr key={p.payment_mode}>
                  <td><span style={{textTransform:'capitalize'}}>{p.payment_mode.replace('_',' ')}</span></td>
                  <td>{p.transactions}</td>
                  <td style={{fontWeight:700,color:'var(--gold-lt)'}}>{INR(p.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function StatCard({ color, icon, val, label, sub, onClick }) {
  return (
    <div
      className={`stat-card ${color}${onClick ? ' clickable' : ''}`}
      onClick={onClick}
      style={{ cursor: onClick ? 'pointer' : 'default' }}
    >
      <div className="stat-ico">{icon}</div>
      <div className="stat-val">{val}</div>
      <div className="stat-lbl">{label}</div>
      {sub && <div style={{ fontSize:9, color:'var(--cream4)', marginTop:2, letterSpacing:.5 }}>{sub}</div>}
    </div>
  );
}