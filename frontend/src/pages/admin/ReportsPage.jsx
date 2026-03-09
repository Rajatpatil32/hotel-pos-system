import { useState, useEffect, useCallback } from 'react';
import { api } from '../../utils/api';
import { INR, EmptyState, Spinner } from '../../components/shared';
import { useToast } from '../../context/ToastContext';

const today = () => new Date().toISOString().slice(0, 10);
const fmtDate = (d) => d ? new Date(d).toLocaleDateString('en-IN', { day:'2-digit', month:'short', year:'numeric' }) : '—';

function downloadCSV(rows, filename) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const csv = [
    headers.join(','),
    ...rows.map(row => headers.map(h => {
      const val = row[h] ?? '';
      const str = String(val).replace(/"/g, '""');
      return str.includes(',') || str.includes('\n') || str.includes('"') ? `"${str}"` : str;
    }).join(',')),
  ].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url);
}

export default function ReportsPage() {
  const [tab, setTab] = useState('daily');

  const tabs = [
    { key:'daily',     label:'📅 Daily'     },
    { key:'items',     label:'🍴 Items'      },
    { key:'gst',       label:'🧾 GST'        },
    { key:'payments',  label:'💳 Payments'   },
    { key:'inventory', label:'📦 Inventory'  },
    { key:'roomdues',  label:'🏨 Room Dues'  },
    { key:'settings',  label:'⚙️ Settings'   },
  ];

  return (
    <div className="page-body">
      <div style={{ display:'flex', gap:6, marginBottom:18, flexWrap:'wrap' }}>
        {tabs.map(t => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`btn btn-sm${tab === t.key ? ' btn-primary' : ' btn-ghost'}`}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'daily'    && <DailyReport />}
      {tab === 'items'    && <ItemReport />}
      {tab === 'gst'      && <GSTReport />}
      {tab === 'payments' && <PaymentsReport />}
      {tab === 'inventory'&& <InventoryReport />}
      {tab === 'roomdues' && <RoomDuesReport />}
      {tab === 'settings' && <SettingsPanel />}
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

// ── Hotel Settings (GSTIN, name, QR payment mode) ──────────
function SettingsPanel() {
  const toast = useToast();
  const [form,    setForm]    = useState({ hotel_gst_number:'', hotel_name:'', qr_payment_mode:'after_order' });
  const [loading, setLoading] = useState(true);
  const [saving,  setSaving]  = useState(false);

  useEffect(() => {
    api.rptSettings()
      .then(r => setForm({
        hotel_gst_number: r.data.hotel_gst_number || '',
        hotel_name:       r.data.hotel_name       || '',
        qr_payment_mode:  r.data.qr_payment_mode  || 'after_order',
      }))
      .catch(e => toast(e.message,'error'))
      .finally(() => setLoading(false));
  }, [toast]);

  async function save() {
    setSaving(true);
    try {
      await api.updateSettings(form);
      toast('Settings saved!', 'success');
    } catch(e) { toast(e.message,'error'); }
    finally { setSaving(false); }
  }

  if (loading) return <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28} /></div>;

  const qrModes = [
    {
      k: 'after_order',
      icon: '🍽️',
      label: 'Order First, Pay Later',
      desc: 'Customer scans QR → orders → pays at checkout. Default hotel flow.',
    },
    {
      k: 'before_order',
      icon: '💳',
      label: 'Pay Before Order is Placed',
      desc: 'Order is held in Awaiting Payment. Admin verifies payment → order goes to kitchen.',
    },
  ];

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:18, maxWidth:520 }}>

      {/* Hotel info card */}
      <div className="card">
        <div className="card-hd">🏨 Hotel Info</div>
        <div style={{ padding:'16px 18px', display:'flex', flexDirection:'column', gap:14 }}>
          <div>
            <label style={{ fontSize:11, color:'var(--cream4)', display:'block', marginBottom:5,
              textTransform:'uppercase', letterSpacing:'1px' }}>Hotel Name</label>
            <input className="field-inp" value={form.hotel_name}
              onChange={e => setForm(f => ({...f, hotel_name:e.target.value}))}
              placeholder="e.g. Grand Palace Hotel" />
          </div>
          <div>
            <label style={{ fontSize:11, color:'var(--cream4)', display:'block', marginBottom:5,
              textTransform:'uppercase', letterSpacing:'1px' }}>GSTIN (GST Registration Number)</label>
            <input className="field-inp" value={form.hotel_gst_number}
              onChange={e => setForm(f => ({...f, hotel_gst_number:e.target.value.toUpperCase()}))}
              placeholder="e.g. 27AABCU9603R1ZX" maxLength={15} style={{ fontFamily:'monospace', letterSpacing:'2px' }} />
            <div style={{ fontSize:10, color:'var(--cream4)', marginTop:4 }}>
              This appears on GST reports and invoices
            </div>
          </div>
        </div>
      </div>

      {/* QR Payment Mode card */}
      <div className="card">
        <div className="card-hd">📱 QR Ordering — Payment Mode</div>
        <div style={{ padding:'14px 18px' }}>
          <div style={{ fontSize:12, color:'var(--cream4)', marginBottom:14, lineHeight:1.6 }}>
            Controls what happens when a customer scans a table or room QR code and places an order.
          </div>
          <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
            {qrModes.map(m => (
              <div key={m.k} onClick={() => setForm(f => ({...f, qr_payment_mode: m.k}))}
                style={{
                  display:'flex', gap:12, alignItems:'flex-start',
                  padding:'13px 14px', borderRadius:10, cursor:'pointer',
                  background: form.qr_payment_mode===m.k ? 'rgba(201,147,58,.12)' : 'var(--card3)',
                  border: form.qr_payment_mode===m.k ? '1.5px solid rgba(201,147,58,.4)' : '1px solid rgba(255,248,230,.07)',
                  transition:'all .15s',
                }}>
                <div style={{
                  width:36, height:36, borderRadius:10, flexShrink:0, fontSize:18,
                  display:'flex', alignItems:'center', justifyContent:'center',
                  background: form.qr_payment_mode===m.k ? 'rgba(201,147,58,.18)' : 'rgba(255,248,230,.05)',
                }}>{m.icon}</div>
                <div style={{ flex:1 }}>
                  <div style={{ fontSize:13, fontWeight:700,
                    color: form.qr_payment_mode===m.k ? 'var(--gold-lt)' : 'var(--cream)',
                    marginBottom:3 }}>{m.label}</div>
                  <div style={{ fontSize:11, color:'var(--cream4)', lineHeight:1.5 }}>{m.desc}</div>
                </div>
                <div style={{ flexShrink:0, marginTop:2 }}>
                  <div style={{
                    width:18, height:18, borderRadius:'50%',
                    border: form.qr_payment_mode===m.k ? '2px solid var(--gold-lt)' : '2px solid rgba(255,248,230,.2)',
                    background: form.qr_payment_mode===m.k ? 'var(--gold-lt)' : 'transparent',
                    display:'flex', alignItems:'center', justifyContent:'center',
                  }}>
                    {form.qr_payment_mode===m.k && (
                      <div style={{ width:7, height:7, borderRadius:'50%', background:'var(--card)' }}/>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {form.qr_payment_mode === 'before_order' && (
            <div style={{ marginTop:14, padding:'10px 13px', borderRadius:9,
              background:'rgba(91,156,246,.08)', border:'1px solid rgba(91,156,246,.2)',
              fontSize:11, color:'#5b9cf6', lineHeight:1.6 }}>
              ℹ️ <strong>How it works:</strong> Customer scans QR → adds items → submits order →
              sees payment instructions screen. Admin/cashier goes to Orders page → finds the
              order marked <strong>"Awaiting Payment"</strong> → verifies payment →
              clicks <strong>"Confirm Payment"</strong> → order appears in kitchen queue.
            </div>
          )}
        </div>
      </div>

      <button className="btn btn-primary" onClick={save} disabled={saving} style={{ alignSelf:'flex-start' }}>
        {saving ? 'Saving…' : '💾 Save Settings'}
      </button>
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
      <DateRange single from={date} to={date} onChange={(f) => setDate(f)} />
      {loading ? <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28} /></div> : data && (
        <>
          <div className="stats-grid" style={{ gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))' }}>
            <StatCard color="gold"  icon="📦" val={s.total_orders||0}      label="Total Orders"  />
            <StatCard color="green" icon="✅" val={s.completed_orders||0}  label="Completed"     />
            <StatCard color="amber" icon="❌" val={s.cancelled_orders||0}  label="Cancelled"     />
            <StatCard color="blue"  icon="💰" val={INR(s.collected||0)}    label="Collected"     />
            <StatCard color="green" icon="📊" val={INR(s.gross_sales||0)}  label="Gross Sales"   />
            <StatCard color="amber" icon="🧾" val={INR(s.total_tax||0)}    label="GST Collected" />
          </div>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:14, marginTop:4 }}>
            <div className="card">
              <div className="card-hd">Order Type Breakdown</div>
              <div style={{ padding:'10px 14px' }}>
                {[
                  { label:'Dine-in',      val:s.dine_in_count,     icon:'🪑' },
                  { label:'Room Service', val:s.room_service_count, icon:'🛎' },
                  { label:'Takeaway',     val:s.takeaway_count,     icon:'🥡' },
                ].map(r => (
                  <div key={r.label} style={{ display:'flex', justifyContent:'space-between',
                    padding:'7px 0', borderBottom:'var(--border2)', fontSize:13 }}>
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
                        <td style={{ textTransform:'capitalize' }}>{p.payment_mode.replace('_',' ')}</td>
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

// ── Item-wise Sales (with date column) ────────────────────
function ItemReport() {
  const toast = useToast();
  const [from, setFrom] = useState(today());
  const [to,   setTo]   = useState(today());
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.rptItems({ date_from: from, date_to: to, limit: 200 });
      setData(r.data);
    } catch (e) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  }, [from, to, toast]);

  useEffect(() => { load(); }, [load]);

  const totalRev = data.reduce((s, i) => s + parseFloat(i.revenue||0), 0);

  return (
    <>
      <DateRange from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />
      {loading ? <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28} /></div> : (
        <div className="card">
          <div className="card-hd" style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
            <span>Item-wise Sales — {data.length} rows</span>
            <div style={{ display:'flex', gap:8, alignItems:'center' }}>
              <span style={{ color:'var(--cream)', fontFamily:'inherit', fontSize:11 }}>Total: {INR(totalRev)}</span>
              <button className="btn btn-sm btn-ghost" onClick={() => downloadCSV(data, `Items_${from}_${to}.csv`)}>📥 CSV</button>
            </div>
          </div>
          {data.length === 0 ? (
            <div style={{ padding:20 }}><EmptyState icon="🍴" message="No sales in this period" /></div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th><th>Item</th><th>Type</th>
                  <th>Qty</th><th>Avg Price</th><th>Revenue</th><th>Tax</th>
                </tr>
              </thead>
              <tbody>
                {data.map((i, idx) => (
                  <tr key={idx}>
                    <td style={{ fontSize:11, color:'var(--cream4)', whiteSpace:'nowrap' }}>{fmtDate(i.date)}</td>
                    <td style={{ fontWeight:700 }}>{i.item_name}</td>
                    <td style={{ fontSize:11 }}>{
                      i.order_type === 'dine-in' ? '🪑' :
                      i.order_type === 'room-service' ? '🛎' : '🥡'
                    } {i.order_type}</td>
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

// ── GST Summary (by rate + by date) ───────────────────────
function GSTReport() {
  const toast = useToast();
  const [from,    setFrom]    = useState(today());
  const [to,      setTo]      = useState(today());
  const [data,    setData]    = useState(null);
  const [loading, setLoading] = useState(true);
  const [view,    setView]    = useState('by_rate'); // 'by_rate' | 'by_date'

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.rptGst({ date_from: from, date_to: to });
      setData(r.data);
    } catch (e) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  }, [from, to, toast]);

  useEffect(() => { load(); }, [load]);

  function exportCSV() {
    if (!data) return;
    if (view === 'by_rate') {
      const rows = data.by_rate.map(r => ({
        'GST Rate (%)': r.gst_rate,
        'Taxable Value': Number(r.taxable_value).toFixed(2),
        'CGST': Number(r.tax_amount/2).toFixed(2),
        'SGST': Number(r.tax_amount/2).toFixed(2),
        'Total Tax': Number(r.tax_amount).toFixed(2),
        'Grand Total': Number(r.total).toFixed(2),
      }));
      rows.push({
        'GST Rate (%)':'TOTAL',
        'Taxable Value':Number(data.totals.taxable_value).toFixed(2),
        'CGST':Number(data.totals.tax_amount/2).toFixed(2),
        'SGST':Number(data.totals.tax_amount/2).toFixed(2),
        'Total Tax':Number(data.totals.tax_amount).toFixed(2),
        'Grand Total':Number(data.totals.total).toFixed(2),
      });
      downloadCSV(rows, `GST_by_rate_${from}_${to}.csv`);
    } else {
      const rows = (data.by_date||[]).map(r => ({
        'Date': r.date,
        'GST Rate (%)': r.gst_rate,
        'Orders': r.order_count,
        'Taxable Value': Number(r.taxable_value).toFixed(2),
        'CGST': Number(r.tax_amount/2).toFixed(2),
        'SGST': Number(r.tax_amount/2).toFixed(2),
        'Total Tax': Number(r.tax_amount).toFixed(2),
        'Grand Total': Number(r.total).toFixed(2),
      }));
      downloadCSV(rows, `GST_by_date_${from}_${to}.csv`);
    }
  }

  return (
    <>
      <DateRange from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />
      {loading ? <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28} /></div> : data && (
        <>
          {/* Header bar */}
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center',
            marginBottom:12, flexWrap:'wrap', gap:8 }}>
            <div style={{ fontSize:11, color:'var(--cream4)' }}>
              GSTIN: <strong style={{ color:'var(--gold-lt)', fontFamily:'monospace', letterSpacing:'1px' }}>
                {data.hotel_gst || <span style={{ color:'var(--red)' }}>NOT SET — go to ⚙️ Settings</span>}
              </strong>
              <span style={{ marginLeft:12 }}>Period: {fmtDate(from)} – {fmtDate(to)}</span>
            </div>
            <div style={{ display:'flex', gap:6 }}>
              <button className={`btn btn-sm${view==='by_rate'?' btn-primary':' btn-ghost'}`}
                onClick={() => setView('by_rate')}>By Rate</button>
              <button className={`btn btn-sm${view==='by_date'?' btn-primary':' btn-ghost'}`}
                onClick={() => setView('by_date')}>By Date</button>
              <button className="btn btn-sm btn-ghost" onClick={exportCSV}>📥 CSV</button>
            </div>
          </div>

          {/* By Rate View */}
          {view === 'by_rate' && (
            <div className="card">
              <div className="card-hd">GST Slab-wise Summary</div>
              {data.by_rate.length === 0 ? (
                <div style={{ padding:20 }}><EmptyState icon="🧾" message="No GST data for this period" /></div>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>GST Rate</th><th>Taxable Value</th>
                      <th>CGST (÷2)</th><th>SGST (÷2)</th>
                      <th>Total Tax</th><th>Grand Total</th>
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
              )}
            </div>
          )}

          {/* By Date View */}
          {view === 'by_date' && (
            <div className="card">
              <div className="card-hd">Date-wise GST Breakdown</div>
              {(!data.by_date || data.by_date.length === 0) ? (
                <div style={{ padding:20 }}><EmptyState icon="🧾" message="No GST data for this period" /></div>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Date</th><th>Rate</th><th>Orders</th>
                      <th>Taxable</th><th>CGST</th><th>SGST</th><th>Total Tax</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.by_date.map((r, idx) => (
                      <tr key={idx}>
                        <td style={{ fontSize:11, whiteSpace:'nowrap', color:'var(--cream4)' }}>{fmtDate(r.date)}</td>
                        <td style={{ fontWeight:700 }}>{r.gst_rate}%</td>
                        <td style={{ textAlign:'center' }}>{r.order_count}</td>
                        <td>{INR(r.taxable_value)}</td>
                        <td>{INR(r.tax_amount / 2)}</td>
                        <td>{INR(r.tax_amount / 2)}</td>
                        <td style={{ fontWeight:700, color:'var(--amber)' }}>{INR(r.tax_amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          <div style={{ marginTop:10, fontSize:11, color:'var(--cream4)', lineHeight:1.8 }}>
            * CGST & SGST are each 50% of total GST (intra-state transactions).
          </div>
        </>
      )}
    </>
  );
}

// ── Payments Report (with date column) ────────────────────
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
      setData(r.data); setTotal(r.grand_total);
    } catch (e) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  }, [from, to, toast]);

  useEffect(() => { load(); }, [load]);

  const ICONS = { cash:'💵', card:'💳', upi:'📱', room_charge:'🏨' };

  return (
    <>
      <DateRange from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />
      {loading ? <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28} /></div> : (
        <div className="card">
          <div className="card-hd" style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
            <span>Payment Collection</span>
            <div style={{ display:'flex', gap:8, alignItems:'center' }}>
              <span style={{ fontSize:11, color:'var(--cream)' }}>Total: {INR(total)}</span>
              <button className="btn btn-sm btn-ghost" onClick={() => downloadCSV(data, `Payments_${from}_${to}.csv`)}>📥 CSV</button>
            </div>
          </div>
          {data.length === 0 ? (
            <div style={{ padding:20 }}><EmptyState icon="💳" message="No payments in this period" /></div>
          ) : (
            <table className="data-table">
              <thead>
                <tr><th>Date</th><th>Mode</th><th>Txns</th><th>Min</th><th>Max</th><th>Avg</th><th>Total</th></tr>
              </thead>
              <tbody>
                {data.map((p, idx) => (
                  <tr key={idx}>
                    <td style={{ fontSize:11, color:'var(--cream4)', whiteSpace:'nowrap' }}>{fmtDate(p.date)}</td>
                    <td>
                      <span style={{ marginRight:5 }}>{ICONS[p.payment_mode]||'💰'}</span>
                      <span style={{ textTransform:'capitalize', fontWeight:700 }}>{p.payment_mode.replace('_',' ')}</span>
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

  const outOfStock = data.filter(i => i.stock_quantity === 0);
  const lowStock   = data.filter(i => i.stock_quantity > 0 && i.stock_quantity <= 5);
  const healthy    = data.filter(i => i.stock_quantity > 5);

  return (
    <>
      <div className="stats-grid" style={{ gridTemplateColumns:'repeat(3,1fr)', marginBottom:14 }}>
        <StatCard color="red"   icon="🚫" val={outOfStock.length} label="Out of Stock"  />
        <StatCard color="amber" icon="⚠️" val={lowStock.length}   label="Low Stock (≤5)"/>
        <StatCard color="green" icon="✅" val={healthy.length}    label="Healthy Stock" />
      </div>
      {loading ? <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28} /></div> : (
        <div className="card">
          <div className="card-hd" style={{ display:'flex', justifyContent:'space-between' }}>
            <span>Full Inventory Status</span>
            <button className="btn btn-sm btn-ghost" onClick={() => downloadCSV(data, `Inventory_${today()}.csv`)}>📥 CSV</button>
          </div>
          <table className="data-table">
            <thead><tr><th>Item</th><th>Category</th><th>GST %</th><th>Stock</th><th>Sold Today</th><th>Status</th></tr></thead>
            <tbody>
              {data.map(i => (
                <tr key={i.name}>
                  <td style={{ fontWeight:700 }}>{i.name}</td>
                  <td style={{ color:'var(--cream4)' }}>{i.category}</td>
                  <td style={{ textAlign:'center' }}>{i.gst_percentage}%</td>
                  <td>
                    <span style={{
                      fontWeight:700,
                      color: i.stock_quantity === 0 ? 'var(--red)' : i.stock_quantity <= 5 ? 'var(--amber)' : 'var(--green)',
                    }}>{i.stock_quantity}</span>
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
          🏨 Total pending dues (room + food): <strong>{INR(total)}</strong>
        </div>
      )}
      {loading ? <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28} /></div> : (
        <div className="card">
          <div className="card-hd" style={{ display:'flex', justifyContent:'space-between' }}>
            <span>Pending Room Dues</span>
            <button className="btn btn-sm btn-ghost" onClick={() => downloadCSV(data, `RoomDues_${today()}.csv`)}>📥 CSV</button>
          </div>
          {data.length === 0 ? (
            <div style={{ padding:20 }}><EmptyState icon="✅" message="No pending dues — all rooms clear" /></div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Room</th><th>Guest</th><th>Phone</th>
                  <th>Check-in</th><th>Check-out</th>
                  <th>Nights</th><th>Rate/Night</th><th>Room Rent</th>
                  <th>Advance</th><th>Food Due</th><th>Balance Due</th>
                </tr>
              </thead>
              <tbody>
                {data.map(r => (
                  <tr key={r.room_number}>
                    <td style={{ fontWeight:700, fontFamily:'Playfair Display,serif', fontSize:15 }}>{r.room_number}</td>
                    <td style={{ fontWeight:600 }}>{r.guest_name}</td>
                    <td style={{ color:'var(--cream4)', fontSize:11 }}>{r.guest_phone||'—'}</td>
                    <td style={{ fontSize:11, color:'var(--cream4)' }}>{fmtDate(r.check_in_date)}</td>
                    <td style={{ fontSize:11, color:'var(--cream4)' }}>{r.check_out_date ? fmtDate(r.check_out_date) : '—'}</td>
                    <td style={{ textAlign:'center' }}>{r.nights_stayed||1}</td>
                    <td style={{ color:'var(--cream3)' }}>{INR(r.rate_per_night||0)}</td>
                    <td style={{ color:'var(--cream3)' }}>{INR(r.room_rent||0)}</td>
                    <td style={{ color: parseFloat(r.advance_payment||0)>0 ? 'var(--green)' : 'var(--cream4)',
                      fontWeight: parseFloat(r.advance_payment||0)>0 ? 700 : 400 }}>
                      {parseFloat(r.advance_payment||0)>0
                        ? `${INR(r.advance_payment)} (${r.advance_payment_mode||'cash'})` : '—'}
                    </td>
                    <td style={{ color: parseFloat(r.food_due||0)>0 ? 'var(--amber)' : 'var(--cream4)' }}>
                      {parseFloat(r.food_due||0)>0 ? INR(r.food_due) : '—'}
                    </td>
                    <td style={{ fontWeight:900,
                      color: parseFloat(r.total_due)>0 ? 'var(--red)' : 'var(--green)', fontSize:14 }}>
                      {INR(parseFloat(r.total_due||0) + parseFloat(r.food_due||0))}
                    </td>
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

function StatCard({ color, icon, val, label }) {
  return (
    <div className={`stat-card ${color}`}>
      <div className="stat-ico">{icon}</div>
      <div className="stat-val">{val}</div>
      <div className="stat-lbl">{label}</div>
    </div>
  );
}