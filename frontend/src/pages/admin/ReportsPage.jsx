import { useState, useEffect, useCallback } from 'react';
import { api } from '../../utils/api';
import { INR, EmptyState, Spinner } from '../../components/shared';
import { useToast } from '../../context/ToastContext';

const today = () => new Date().toISOString().slice(0, 10);

// ── CSV Export Utility ─────────────────────────────────────
function downloadCSV(rows, filename) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const csv = [
    headers.join(','),
    ...rows.map(row => headers.map(h => {
      const val = row[h] ?? '';
      // Escape commas and quotes
      const str = String(val).replace(/"/g, '""');
      return str.includes(',') || str.includes('\n') || str.includes('"') ? `"${str}"` : str;
    }).join(',')),
  ].join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url; a.download = filename;
  a.click(); URL.revokeObjectURL(url);
}

export default function ReportsPage() {
  const [tab, setTab]     = useState('daily');

  const tabs = [
    { key:'daily',     label:'📅 Daily Sales' },
    { key:'items',     label:'🍴 Item-wise'   },
    { key:'gst',       label:'🧾 GST Summary' },
    { key:'payments',  label:'💳 Payments'    },
    { key:'inventory', label:'📦 Inventory'   },
    { key:'roomdues',  label:'🏨 Room Dues'   },
  ];

  return (
    <div className="page-body">
      <div style={{ display:'flex', gap:7, marginBottom:18, flexWrap:'wrap', overflowX:'auto' }}>
        {tabs.map(t => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`btn btn-sm${tab === t.key ? ' btn-primary' : ' btn-ghost'}`}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'daily'     && <DailyReport />}
      {tab === 'items'     && <ItemReport />}
      {tab === 'gst'       && <GSTReport />}
      {tab === 'payments'  && <PaymentsReport />}
      {tab === 'inventory' && <InventoryReport />}
      {tab === 'roomdues'  && <RoomDuesReport />}
    </div>
  );
}

// ── Date Range Picker ──────────────────────────────────────
function DateRange({ from, to, onChange, single = false }) {
  return (
    <div style={{ display:'flex', gap:8, alignItems:'center', marginBottom:16, flexWrap:'wrap' }}>
      <div style={{ display:'flex', gap:6, alignItems:'center' }}>
        <label style={{ fontSize:11, color:'var(--cream4)' }}>{single ? 'Date' : 'From'}</label>
        <input type="date" className="field-inp" style={{ width:'auto' }} value={from}
          onChange={e => onChange(e.target.value, single ? e.target.value : to)} />
      </div>
      {!single && (
        <div style={{ display:'flex', gap:6, alignItems:'center' }}>
          <label style={{ fontSize:11, color:'var(--cream4)' }}>To</label>
          <input type="date" className="field-inp" style={{ width:'auto' }} value={to}
            onChange={e => onChange(from, e.target.value)} />
        </div>
      )}
    </div>
  );
}

// ── Daily Sales ────────────────────────────────────────────
function DailyReport() {
  const toast = useToast();
  const [date,    setDate]    = useState(today());
  const [data,    setData]    = useState(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.rptDaily({ date });
      setData(r.data);
    } catch (e) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  }, [date, toast]);

  useEffect(() => { load(); }, [load]);

  const s = data?.summary || {};

  return (
    <>
      <DateRange single from={date} to={date} onChange={(f, _t) => setDate(f)} />

      {loading ? (
        <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28} /></div>
      ) : data && (
        <>
          <div className="stats-grid" style={{ gridTemplateColumns:'repeat(auto-fit,minmax(160px,1fr))' }}>
            <StatCard color="gold"  icon="📦" val={s.total_orders||0}     label="Total Orders" />
            <StatCard color="green" icon="✅" val={s.completed_orders||0} label="Completed"    />
            <StatCard color="amber" icon="❌" val={s.cancelled_orders||0} label="Cancelled"    />
            <StatCard color="blue"  icon="💰" val={INR(s.collected||0)}   label="Collected"    />
            <StatCard color="green" icon="📊" val={INR(s.gross_sales||0)} label="Gross Sales"  />
            <StatCard color="amber" icon="🧾" val={INR(s.total_tax||0)}   label="GST Collected"/>
          </div>

          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:14, marginTop:4 }}>
            <div className="card">
              <div className="card-hd">Order Type Breakdown</div>
              <div style={{ padding:'10px 14px' }}>
                {[
                  { label:'Dine-in',      val:s.dine_in_count,      icon:'🪑' },
                  { label:'Room Service', val:s.room_service_count,  icon:'🛎' },
                  { label:'Takeaway',     val:s.takeaway_count,      icon:'🥡' },
                ].map(r => (
                  <div key={r.label} style={{ display:'flex', justifyContent:'space-between', padding:'7px 0', borderBottom:'var(--border2)', fontSize:13 }}>
                    <span>{r.icon} {r.label}</span>
                    <span style={{ fontWeight:700 }}>{r.val || 0} orders</span>
                  </div>
                ))}
              </div>
            </div>

            {data.by_payment_mode?.length > 0 && (
              <div className="card">
                <div className="card-hd">By Payment Mode</div>
                <table className="data-table">
                  <thead><tr><th>Mode</th><th>Txns</th><th>Total</th></tr></thead>
                  <tbody>
                    {data.by_payment_mode.map(p => (
                      <tr key={p.payment_mode}>
                        <td style={{ textTransform:'capitalize' }}>{p.payment_mode.replace('_', ' ')}</td>
                        <td>{p.transactions}</td>
                        <td style={{ fontWeight:700, color:'var(--gold-lt)' }}>{INR(p.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}

// ── Item-wise Sales ────────────────────────────────────────
function ItemReport() {
  const toast = useToast();
  const [from, setFrom] = useState(today());
  const [to,   setTo]   = useState(today());
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.rptItems({ date_from: from, date_to: to, limit: 50 });
      setData(r.data);
    } catch (e) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  }, [from, to, toast]);

  useEffect(() => { load(); }, [load]);

  const totalRev = data.reduce((s, i) => s + parseFloat(i.revenue), 0);

  return (
    <>
      <DateRange from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />
      {loading ? (
        <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28} /></div>
      ) : (
        <div className="card">
          <div className="card-hd">
            Item-wise Sales — {data.length} items
            <span style={{ float:'right', color:'var(--cream)', fontFamily:'inherit', fontSize:11 }}>
              Total Revenue: {INR(totalRev)}
            </span>
          </div>
          {data.length === 0 ? (
            <div style={{ padding:20 }}><EmptyState icon="🍴" message="No sales in this period" /></div>
          ) : (
            <table className="data-table">
              <thead><tr><th>#</th><th>Item</th><th>Qty Sold</th><th>Avg Price</th><th>Revenue</th><th>Tax</th></tr></thead>
              <tbody>
                {data.map((i, idx) => (
                  <tr key={i.item_name}>
                    <td style={{ color:'var(--cream4)', fontSize:11 }}>{idx + 1}</td>
                    <td style={{ fontWeight:700 }}>{i.item_name}</td>
                    <td>{i.qty_sold}</td>
                    <td>{INR(i.avg_price)}</td>
                    <td style={{ fontWeight:700, color:'var(--gold-lt)' }}>{INR(i.revenue)}</td>
                    <td style={{ color:'var(--cream4)' }}>{INR(i.tax_collected)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </>
  );
}

// ── GST Summary ────────────────────────────────────────────
function GSTReport() {
  const toast = useToast();
  const [from, setFrom] = useState(today());
  const [to,   setTo]   = useState(today());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.rptGst({ date_from: from, date_to: to });
      setData(r.data);
    } catch (e) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  }, [from, to, toast]);

  useEffect(() => { load(); }, [load]);

  return (
    <>
      <DateRange from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />
      {loading ? (
        <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28} /></div>
      ) : data && (
        <>
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:12, flexWrap:'wrap', gap:8 }}>
            <div style={{ fontSize:11, color:'var(--cream4)' }}>
              GSTIN: <strong style={{ color:'var(--gold-lt)' }}>{data.hotel_gst}</strong>
              <span style={{ marginLeft:12, color:'var(--cream4)' }}>Period: {from} to {to}</span>
            </div>
            <button className="btn btn-sm btn-ghost" onClick={() => {
              const exportRows = data.by_rate.map(r => ({
                'GST Rate (%)': r.gst_rate,
                'Taxable Value (₹)': Number(r.taxable_value).toFixed(2),
                'CGST (₹)': Number(r.tax_amount/2).toFixed(2),
                'SGST (₹)': Number(r.tax_amount/2).toFixed(2),
                'Total Tax (₹)': Number(r.tax_amount).toFixed(2),
                'Grand Total (₹)': Number(r.total).toFixed(2),
              }));
              exportRows.push({
                'GST Rate (%)': 'TOTAL',
                'Taxable Value (₹)': Number(data.totals.taxable_value).toFixed(2),
                'CGST (₹)': Number(data.totals.tax_amount/2).toFixed(2),
                'SGST (₹)': Number(data.totals.tax_amount/2).toFixed(2),
                'Total Tax (₹)': Number(data.totals.tax_amount).toFixed(2),
                'Grand Total (₹)': Number(data.totals.total).toFixed(2),
              });
              downloadCSV(exportRows, `GST_Report_${from}_to_${to}.csv`);
            }}>
              📥 Export CSV
            </button>
          </div>
          <div className="card">
            <div className="card-hd">GST Slab-wise Summary</div>
            <table className="data-table">
              <thead>
                <tr>
                  <th>GST Rate</th>
                  <th>Taxable Value</th>
                  <th>CGST ({`÷2`})</th>
                  <th>SGST ({`÷2`})</th>
                  <th>Total Tax</th>
                  <th>Grand Total</th>
                </tr>
              </thead>
              <tbody>
                {data.by_rate.map(r => (
                  <tr key={r.gst_rate}>
                    <td style={{ fontWeight:700 }}>{r.gst_rate}%</td>
                    <td>{INR(r.taxable_value)}</td>
                    <td>{INR(r.tax_amount / 2)}</td>
                    <td>{INR(r.tax_amount / 2)}</td>
                    <td style={{ fontWeight:700, color:'var(--amber)' }}>{INR(r.tax_amount)}</td>
                    <td style={{ fontWeight:700, color:'var(--gold-lt)' }}>{INR(r.total)}</td>
                  </tr>
                ))}
                <tr style={{ background:'var(--card2)', fontWeight:900 }}>
                  <td>TOTAL</td>
                  <td>{INR(data.totals.taxable_value)}</td>
                  <td>{INR(data.totals.tax_amount / 2)}</td>
                  <td>{INR(data.totals.tax_amount / 2)}</td>
                  <td style={{ color:'var(--amber)' }}>{INR(data.totals.tax_amount)}</td>
                  <td style={{ color:'var(--gold-lt)' }}>{INR(data.totals.total)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div style={{ marginTop:12, fontSize:11, color:'var(--cream4)', lineHeight:1.8 }}>
            * CGST & SGST are each 50% of total GST as per Indian GST rules for intra-state transactions.
          </div>
        </>
      )}
    </>
  );
}

// ── Payments Report ────────────────────────────────────────
function PaymentsReport() {
  const toast = useToast();
  const [from, setFrom] = useState(today());
  const [to,   setTo]   = useState(today());
  const [data, setData] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.rptPayments({ date_from: from, date_to: to });
      setData(r.data);
      setTotal(r.grand_total);
    } catch (e) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  }, [from, to, toast]);

  useEffect(() => { load(); }, [load]);

  const ICONS = { cash:'💵', card:'💳', upi:'📱', room_charge:'🏨' };

  return (
    <>
      <DateRange from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />
      {loading ? (
        <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28} /></div>
      ) : (
        <div className="card">
          <div className="card-hd">
            Payment Collection Summary
            <span style={{ float:'right', color:'var(--cream)', fontFamily:'inherit', fontSize:11 }}>
              Grand Total: {INR(total)}
            </span>
          </div>
          {data.length === 0 ? (
            <div style={{ padding:20 }}><EmptyState icon="💳" message="No payments in this period" /></div>
          ) : (
            <table className="data-table">
              <thead><tr><th>Mode</th><th>Transactions</th><th>Min</th><th>Max</th><th>Avg</th><th>Total</th></tr></thead>
              <tbody>
                {data.map(p => (
                  <tr key={p.payment_mode}>
                    <td>
                      <span style={{ marginRight:6 }}>{ICONS[p.payment_mode] || '💰'}</span>
                      <span style={{ textTransform:'capitalize', fontWeight:700 }}>{p.payment_mode.replace('_', ' ')}</span>
                    </td>
                    <td>{p.transactions}</td>
                    <td style={{ color:'var(--cream4)' }}>{INR(p.min_txn)}</td>
                    <td style={{ color:'var(--cream4)' }}>{INR(p.max_txn)}</td>
                    <td style={{ color:'var(--cream4)' }}>{INR(p.avg_txn)}</td>
                    <td style={{ fontWeight:700, color:'var(--gold-lt)' }}>{INR(p.total_amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </>
  );
}

// ── Inventory Report ───────────────────────────────────────
function InventoryReport() {
  const toast = useToast();
  const [data, setData]     = useState([]);
  const [loading, setLoading] = useState(true);

 useEffect(() => {
  api.rptInventory()
    .then(r => setData(r.data))
    .catch(e => toast(e.message, 'error'))
    .finally(() => setLoading(false));
}, [toast]);

  const outOfStock  = data.filter(i => i.stock_quantity === 0);
  const lowStock    = data.filter(i => i.stock_quantity > 0 && i.stock_quantity <= 5);
  const healthy     = data.filter(i => i.stock_quantity > 5);

  return (
    <>
      <div className="stats-grid" style={{ gridTemplateColumns:'repeat(3,1fr)', marginBottom:14 }}>
        <StatCard color="red"   icon="🚫" val={outOfStock.length}  label="Out of Stock" />
        <StatCard color="amber" icon="⚠️" val={lowStock.length}    label="Low Stock (≤5)" />
        <StatCard color="green" icon="✅" val={healthy.length}     label="Healthy Stock" />
      </div>
      {loading ? (
        <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28} /></div>
      ) : (
        <div className="card">
          <div className="card-hd">Full Inventory Status</div>
          <table className="data-table">
            <thead><tr><th>Item</th><th>Category</th><th>Stock</th><th>Sold Today</th><th>Status</th></tr></thead>
            <tbody>
              {data.map(i => (
                <tr key={i.name}>
                  <td style={{ fontWeight:700 }}>{i.name}</td>
                  <td style={{ color:'var(--cream4)' }}>{i.category}</td>
                  <td>
                    <span style={{
                      fontWeight:700,
                      color: i.stock_quantity === 0 ? 'var(--red)' : i.stock_quantity <= 5 ? 'var(--amber)' : 'var(--green)',
                    }}>
                      {i.stock_quantity}
                    </span>
                  </td>
                  <td style={{ color:'var(--cream4)' }}>{i.today_sold || 0}</td>
                  <td>
                    <span className={`mi-stock ${i.stock_quantity === 0 ? 'out' : i.stock_quantity <= 5 ? 'low' : 'ok'}`}>
                      {i.stock_quantity === 0 ? 'Out of Stock' : i.stock_quantity <= 5 ? 'Low' : 'OK'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// ── Room Dues ──────────────────────────────────────────────
function RoomDuesReport() {
  const toast = useToast();
  const [data, setData]     = useState([]);
  const [total, setTotal]   = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.rptRoomDues()
      .then(r => { setData(r.data); setTotal(r.grand_total); })
      .catch(e => toast(e.message, 'error'))
      .finally(() => setLoading(false));
  }, [toast]);

  return (
    <>
      {!loading && total > 0 && (
        <div className="alert alert-warn" style={{ marginBottom:14 }}>
          🏨 Total pending room dues: <strong>{INR(total)}</strong>
        </div>
      )}
      {loading ? (
        <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28} /></div>
      ) : (
        <div className="card">
          <div className="card-hd">Pending Room Dues</div>
          {data.length === 0 ? (
            <div style={{ padding:20 }}><EmptyState icon="✅" message="No pending dues — all rooms clear" /></div>
          ) : (
            <table className="data-table">
              <thead><tr><th>Room</th><th>Guest</th><th>Phone</th><th>Check-out</th><th>Nights</th><th>Room Rent</th><th>Advance Paid</th><th>Balance Due</th></tr></thead>
              <tbody>
                {data.map(r => (
                  <tr key={r.room_number}>
                    <td style={{ fontWeight:700, fontFamily:'Playfair Display,serif', fontSize:15 }}>{r.room_number}</td>
                    <td>{r.guest_name}</td>
                    <td style={{ color:'var(--cream4)', fontSize:11 }}>{r.guest_phone}</td>
                    <td style={{ color:'var(--cream4)', fontSize:11 }}>
                      {r.check_out_date ? new Date(r.check_out_date).toLocaleDateString() : '—'}
                    </td>
                    <td style={{ textAlign:'center' }}>{r.nights_stayed || 1}</td>
                    <td style={{ color:'var(--cream3)' }}>{INR(r.room_rent || r.total_due)}</td>
                    <td style={{ color: parseFloat(r.advance_payment||0)>0 ? 'var(--green)' : 'var(--cream4)', fontWeight: parseFloat(r.advance_payment||0)>0 ? 700 : 400 }}>
                      {parseFloat(r.advance_payment||0) > 0 ? `${INR(r.advance_payment)} (${r.advance_payment_mode||'cash'})` : '—'}
                    </td>
                    <td style={{ fontWeight:900, color: parseFloat(r.total_due)>0 ? 'var(--red)' : 'var(--green)', fontSize:14 }}>{INR(r.total_due)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </>
  );
}

// ── Shared Stat Card ───────────────────────────────────────
function StatCard({ color, icon, val, label }) {
  return (
    <div className={`stat-card ${color}`}>
      <div className="stat-ico">{icon}</div>
      <div className="stat-val">{val}</div>
      <div className="stat-lbl">{label}</div>
    </div>
  );
}