import { useState, useEffect, useCallback } from 'react';
import { api } from '../../utils/api';
import { INR, Badge, EmptyState, Spinner } from '../../components/shared';
import { useLang } from '../../context/LangContext';

export default function DashboardPage({ features = {}, onNavigate }) {
  const { t, lang } = useLang();
  const [stats, setStats] = useState(null);
  const [orders, setOrders] = useState([]);
  const [lowStock, setLowStock] = useState([]);
  const [roomDues, setRoomDues] = useState([]);
  const [trend, setTrend] = useState([]);
  const [loading, setLoading] = useState(true);

  const showOrders = features.orders !== false;
  const showRooms = features.rooms !== false;
  const showReports = features.reports !== false;

  const load = useCallback(async () => {
    try {
      const calls = [api.rptDaily(), api.opsDailyRevenue()];
      if (showOrders) calls.push(api.orders({ status: 'new' }));
      if (showOrders) calls.push(api.lowStock());
      if (showRooms) calls.push(api.roomDues());

      const results = await Promise.allSettled(calls);
      let i = 0;

      const daily = results[i++];
      if (daily.status === 'fulfilled') setStats(daily.value.data);

      const trendRes = results[i++];
      if (trendRes.status === 'fulfilled') {
        setTrend([...(trendRes.value.data || [])].reverse());
      }

      if (showOrders) {
        const active = results[i++];
        if (active.status === 'fulfilled') setOrders(active.value.data?.slice(0, 8) || []);
        const low = results[i++];
        if (low.status === 'fulfilled') setLowStock(low.value.data?.slice(0, 5) || []);
      }
      if (showRooms) {
        const dues = results[i++];
        if (dues.status === 'fulfilled') setRoomDues(dues.value.data?.slice(0, 5) || []);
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
    <div className="dash-loading">
      <Spinner size={32} />
      <span>{lang === 'hi' ? 'लोड हो रहा है…' : 'Loading dashboard…'}</span>
    </div>
  );

  const s = stats?.summary || {};
  const dine = s.dine_in_count || 0;
  const roomSvc = s.room_service_count || 0;
  const takeaway = s.takeaway_count || 0;
  const hasSidePanel = showRooms || showOrders;

  return (
    <div className="dash-page">

      {/* ── KPI Stat Cards ─────────────────────────────── */}
      <div className="stats-grid">
        {showOrders && <>
          <StatCard color="gold" icon="📦"
            val={s.total_orders || 0}
            label={t('todayOrders')}
            sub={`${s.cancelled_orders || 0} ${lang === 'hi' ? 'रद्द' : 'cancelled'}`}
            onClick={() => onNavigate?.('orders')} />
          <StatCard color="green" icon="✅"
            val={s.completed_orders || 0}
            label={t('completed')}
            onClick={() => onNavigate?.('orders')} />
          <StatCard color="amber" icon="⏳"
            val={(s.total_orders || 0) - (s.completed_orders || 0) - (s.cancelled_orders || 0)}
            label={t('active')}
            sub={
              (s.total_orders || 0) - (s.completed_orders || 0) - (s.cancelled_orders || 0) > 0
                ? (lang === 'hi' ? 'ध्यान चाहिए' : 'needs attention')
                : (lang === 'hi' ? 'सब ठीक' : 'all clear')
            }
            onClick={() => onNavigate?.('orders')} />
        </>}
        {showReports && <>
          <StatCard color="blue" icon="💰"
            val={INR(s.collected || 0)}
            label={t('revenueCollected')}
            onClick={() => onNavigate?.('reports')} />
          <StatCard color="green" icon="📊"
            val={INR(s.gross_sales || 0)}
            label={t('grossSales')}
            onClick={() => onNavigate?.('reports')} />
          <StatCard color="amber" icon="🧾"
            val={INR(s.total_tax || 0)}
            label={t('gstCollected')}
            onClick={() => onNavigate?.('reports')} />
        </>}
        {!showOrders && !showReports && (
          <div className="dash-welcome">
            {lang === 'hi' ? 'होटल POS में आपका स्वागत है' : 'Welcome to Hotel POS'}
          </div>
        )}
      </div>


      {/* Payment modes summary table */}
      {showReports && stats?.by_payment_mode?.length > 0 && (
        <div className="card dash-payments-table">
          <div className="card-hd">💳 Today's Payments by Mode</div>
          <div className="table-scroll-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Mode</th>
                  <th>Transactions</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {stats.by_payment_mode.map(p => (
                  <tr key={p.payment_mode}>
                    <td><span className="dash-pay-mode">{p.payment_mode.replace(/_/g, ' ')}</span></td>
                    <td>{p.transactions}</td>
                    <td className="dash-td-amount">{INR(p.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      
      {/* ── Live grid: orders table + side panels ──────── */}
      {(showOrders || hasSidePanel) && (
        <div className={`dash-live-grid${hasSidePanel && showOrders ? ' has-side' : ''}`}>

          {/* Live New Orders */}
          {showOrders && (
            <div className="card dash-orders-card">
              <div className="card-hd dash-orders-hd">
                <span>⚡ {t ? t('newOrders') : 'New Incoming Orders'}</span>
                {orders.length > 0 && (
                  <button className="btn btn-sm btn-primary" onClick={() => onNavigate?.('orders')}>
                    {lang === 'hi' ? 'सभी देखें →' : 'View All →'}
                  </button>
                )}
              </div>
              {orders.length === 0 ? (
                <div className="dash-empty-wrap">
                  <EmptyState icon="✅" message="No new orders" />
                </div>
              ) : (
                <div className="table-scroll-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Customer</th>
                        <th>Type</th>
                        <th>Amount</th>
                        <th>Status</th>
                        <th>Time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {orders.map(o => (
                        <tr key={o.id} className="dash-order-row" onClick={() => onNavigate?.('orders')}>
                          <td className="dash-td-mono">{o.order_number}</td>
                          <td>
                            <div className="dash-td-name">
                              {o.guest_name || (o.room_number ? `Room ${o.room_number}` : `Table ${o.table_number || ''}`)}
                            </div>
                            <div className="dash-td-sub">{o.created_by_name}</div>
                          </td>
                          <td><Badge status={o.order_type} /></td>
                          <td className="dash-td-amount">{INR(o.total_amount)}</td>
                          <td><Badge status={o.status} /></td>
                          <td className="dash-td-time">
                            {new Date(o.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Side panel: Room dues + Low stock */}
          {hasSidePanel && (
            <div className="dash-side-col">
              {showRooms && (
                <div className="card dash-side-card">
                  <div className="card-hd">🏨 Room Pending Dues</div>
                  <div className="dash-side-body">
                    {roomDues.length === 0 ? (
                      <div className="dash-side-empty">No pending dues</div>
                    ) : roomDues.map(r => (
                      <div key={r.id || r.room_number} className="dash-due-row">
                        <div className="dash-due-info">
                          <span className="dash-due-room">Room {r.room_number}</span>
                          {r.guest_name && <div className="dash-due-guest">{r.guest_name}</div>}
                          {r.nights_stayed > 0 && (
                            <div className="dash-due-nights">
                              {r.nights_stayed} night{r.nights_stayed !== 1 ? 's' : ''}
                              {parseFloat(r.advance_payment || 0) > 0 && (
                                <span className="dash-due-adv">· Adv. {INR(r.advance_payment)}</span>
                              )}
                            </div>
                          )}
                        </div>
                        <div className="dash-due-amt">
                          <div className={parseFloat(r.total_due) > 0 ? 'dash-due-red' : 'dash-due-green'}>
                            {INR(r.total_due)}
                          </div>
                          <div className="dash-due-label">balance due</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {showOrders && (
                <div className="card dash-side-card">
                  <div className="card-hd">⚠️ Low Stock Items</div>
                  <div className="dash-side-body">
                    {lowStock.length === 0 ? (
                      <div className="dash-side-empty">All stock healthy</div>
                    ) : lowStock.map(i => (
                      <div key={i.id} className="dash-stock-row">
                        <span className="dash-stock-name truncate">{i.name}</span>
                        <span className={i.stock_quantity === 0 ? 'dash-stock-zero' : 'dash-stock-low'}>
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
      )}

      {/* ── Charts Row ─────────────────────────────────── */}
      {showReports && (
        <div className="dash-charts-row">
          <div className="card dash-chart-main">
            <div className="card-hd">📈 7-Day Revenue Trend</div>
            <div className="dash-chart-body">
              <RevenueTrendChart data={trend} />
            </div>
          </div>

          <div className="dash-chart-right">
            {showOrders && (
              <div className="card dash-chart-side">
                <div className="card-hd">🍽️ Order Mix</div>
                <div className="dash-chart-body dash-donut-layout">
                  <DonutChart segments={[
                    { label: 'Dine-in', value: dine, color: '#0057FF' },
                    { label: 'Room Service', value: roomSvc, color: '#7C3AED' },
                    { label: 'Takeaway', value: takeaway, color: '#059669' },
                  ]} />
                  <div className="dash-legend">
                    {[
                      { label: 'Dine-in', value: dine, color: '#0057FF' },
                      { label: 'Room Svc', value: roomSvc, color: '#7C3AED' },
                      { label: 'Takeaway', value: takeaway, color: '#059669' },
                    ].map(it => (
                      <div key={it.label} className="dash-legend-row">
                        <span className="dash-legend-dot" style={{ background: it.color }} />
                        <span className="dash-legend-label">{it.label}</span>
                        <span className="dash-legend-val">{it.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <div className="card dash-chart-side">
              <div className="card-hd">💳 Payment Split</div>
              <div className="dash-chart-body">
                {stats?.by_payment_mode?.length > 0
                  ? <PaymentBars data={stats.by_payment_mode} />
                  : <div className="dash-empty">No payments today</div>
                }
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── StatCard ────────────────────────────────────────────────
function StatCard({ color, icon, val, label, sub, onClick }) {
  return (
    <div className={`stat-card ${color}${onClick ? ' clickable' : ''}`} onClick={onClick}>
      <div className="stat-ico">{icon}</div>
      <div className="stat-val">{val}</div>
      <div className="stat-lbl">{label}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

// ─── RevenueTrendChart ───────────────────────────────────────
function RevenueTrendChart({ data = [] }) {
  const VW = 420, VH = 160;
  const PAD = { top: 20, right: 12, bottom: 36, left: 52 };
  const iW = VW - PAD.left - PAD.right;
  const iH = VH - PAD.top - PAD.bottom;

  if (!data.length) return <div className="dash-chart-empty">No data yet</div>;

  const vals = data.map(d => parseFloat(d.total_revenue || 0));
  const maxVal = Math.max(...vals, 1);
  const slot = iW / data.length;
  const barW = Math.max(Math.floor(slot * 0.55), 6);

  const fmt = v => {
    if (v >= 100000) return `₹${(v / 100000).toFixed(1)}L`;
    if (v >= 1000) return `₹${(v / 1000).toFixed(0)}k`;
    return `₹${Math.round(v)}`;
  };
  const dayLbl = ds => new Date(ds).toLocaleDateString('en-IN', { weekday: 'short' }).slice(0, 3);
  const yTicks = [0, 0.5, 1].map(pct => ({ y: PAD.top + iH - pct * iH, label: fmt(maxVal * pct) }));

  return (
    <svg viewBox={`0 0 ${VW} ${VH}`} style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}>
      {yTicks.map(({ y, label }) => (
        <g key={y}>
          <line x1={PAD.left} x2={PAD.left + iW} y1={y} y2={y}
            stroke="#E2E8FF" strokeWidth={1} strokeDasharray={y === PAD.top + iH ? '0' : '4 4'} />
          <text x={PAD.left - 7} y={y + 4} textAnchor="end"
            fontSize={9} fill="var(--text4)" fontFamily="'DM Sans',sans-serif">{label}</text>
        </g>
      ))}
      {data.map((d, idx) => {
        const v = parseFloat(d.total_revenue || 0);
        const bH = Math.max((v / maxVal) * iH, v > 0 ? 3 : 0);
        const cx = PAD.left + idx * slot + slot / 2;
        const x = cx - barW / 2;
        const y = PAD.top + iH - bH;
        const isToday = idx === data.length - 1;
        return (
          <g key={d.date}>
            <rect x={x} y={PAD.top} width={barW} height={iH} fill="rgba(0,87,255,.04)" rx={4} />
            <rect x={x} y={y} width={barW} height={bH} fill={isToday ? '#0057FF' : '#93AEFF'} rx={4} opacity={isToday ? 1 : 0.75}>
              <title>{dayLbl(d.date)}: {fmt(v)}</title>
            </rect>
            {isToday && v > 0 && (
              <g>
                <rect x={cx - 20} y={y - 18} width={40} height={14} rx={4} fill="#0057FF" />
                <text x={cx} y={y - 7} textAnchor="middle" fontSize={8} fontWeight={700} fill="#fff" fontFamily="'DM Sans',sans-serif">{fmt(v)}</text>
              </g>
            )}
            <text x={cx} y={VH - 6} textAnchor="middle" fontSize={9}
              fill={isToday ? '#0057FF' : 'var(--text4)'} fontWeight={isToday ? 700 : 400}
              fontFamily="'DM Sans',sans-serif">{dayLbl(d.date)}</text>
          </g>
        );
      })}
      <line x1={PAD.left} x2={PAD.left + iW} y1={PAD.top + iH} y2={PAD.top + iH} stroke="#E2E8FF" strokeWidth={1.5} />
    </svg>
  );
}

// ─── DonutChart ──────────────────────────────────────────────
function DonutChart({ segments = [] }) {
  const SIZE = 100, CX = 50, CY = 50, R_OUT = 42, R_IN = 26;
  const total = segments.reduce((s, sg) => s + sg.value, 0);

  if (total === 0) return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} style={{ width: 100, height: 100, flexShrink: 0 }}>
      <circle cx={CX} cy={CY} r={(R_OUT + R_IN) / 2} fill="none" stroke="#E2E8FF" strokeWidth={R_OUT - R_IN} />
      <text x={CX} y={CY + 4} textAnchor="middle" fontSize={9} fill="var(--text4)" fontFamily="'DM Sans',sans-serif">No data</text>
    </svg>
  );

  let angle = -Math.PI / 2;
  const arcs = segments.map(sg => {
    const span = (sg.value / total) * 2 * Math.PI;
    const a0 = angle, a1 = angle + span;
    angle = a1;
    const large = span > Math.PI ? 1 : 0;
    const p = (a, r) => [CX + r * Math.cos(a), CY + r * Math.sin(a)];
    const [x1, y1] = p(a0, R_OUT), [x2, y2] = p(a1, R_OUT);
    const [x3, y3] = p(a1, R_IN), [x4, y4] = p(a0, R_IN);
    return { ...sg, d: `M${x1},${y1} A${R_OUT},${R_OUT} 0 ${large} 1 ${x2},${y2} L${x3},${y3} A${R_IN},${R_IN} 0 ${large} 0 ${x4},${y4}Z` };
  });

  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} style={{ width: 100, height: 100, flexShrink: 0 }}>
      {arcs.map((a, i) => a.value > 0 && <path key={i} d={a.d} fill={a.color}><title>{a.label}: {a.value}</title></path>)}
      <text x={CX} y={CY - 5} textAnchor="middle" fontSize={15} fontWeight={800} fill="var(--text)" fontFamily="'Space Grotesk',sans-serif">{total}</text>
      <text x={CX} y={CY + 8} textAnchor="middle" fontSize={8} fill="var(--text4)" fontFamily="'DM Sans',sans-serif">orders</text>
    </svg>
  );
}

// ─── PaymentBars ─────────────────────────────────────────────
function PaymentBars({ data = [] }) {
  const maxVal = Math.max(...data.map(d => parseFloat(d.total || 0)), 1);
  const COLOR = { cash: '#059669', card: '#0057FF', upi: '#7C3AED', room_charge: '#D97706', other: '#7B8BB5' };

  return (
    <div className="dash-pay-bars">
      {data.map(d => {
        const v = parseFloat(d.total || 0);
        const col = COLOR[d.payment_mode] || COLOR.other;
        return (
          <div key={d.payment_mode} className="dash-pay-row">
            <div className="dash-pay-meta">
              <span className="dash-pay-label">{d.payment_mode.replace(/_/g, ' ')}</span>
              <div className="dash-pay-right">
                <span className="dash-pay-val">{INR(v)}</span>
                <span className="dash-pay-txn">{d.transactions} txn</span>
              </div>
            </div>
            <div className="dash-pay-track">
              <div className="dash-pay-fill" style={{ width: `${(v / maxVal) * 100}%`, background: col }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}