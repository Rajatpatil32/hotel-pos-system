import { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../../utils/api';
import { INR, EmptyState, Spinner } from '../../components/shared';
import { useToast } from '../../context/ToastContext';

const today = () => {
  const d = new Date();
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0');
};

const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

function downloadCSV(rows, filename) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const csv = [
    headers.join(','),
    ...rows.map(row =>
      headers.map(h => {
        const val = row[h] ?? '';
        const str = String(val).replace(/"/g, '""');
        return str.includes(',') || str.includes('\n') || str.includes('"') ? `"${str}"` : str;
      }).join(',')
    ),
  ].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

// GSTR-1 exact format:
// Seller GSTIN,<value>
// Seller Name,<value>
// Return Period,<value>
// (empty row)
// Invoice Number,Invoice Date,Customer Name,Customer GSTIN,Place Of Supply,Taxable Value,CGST,SGST,IGST,Total
// <data rows...>
function downloadGSTR1CSV(data, filename) {
  const { seller_gstin, seller_name, return_period, invoices } = data;
  const lines = [
    `Seller GSTIN,${seller_gstin}`,
    `Seller Name,${seller_name}`,
    `Return Period,${return_period}`,
    '',
    'Invoice Number,Invoice Date,Customer Name,Customer GSTIN,Place Of Supply,Taxable Value,CGST,SGST,IGST,Total',
    ...invoices.map(inv =>
      [
        inv.invoice_number, inv.invoice_date, inv.customer_name,
        inv.customer_gstin, inv.place_of_supply, inv.taxable_value,
        inv.cgst, inv.sgst, inv.igst, inv.total,
      ].map(v => {
        const s = String(v ?? '').replace(/"/g, '""');
        return s.includes(',') || s.includes('\n') || s.includes('"') ? `"${s}"` : s;
      }).join(',')
    ),
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

function getPreset(preset) {
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const fmt = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  switch (preset) {
    case 'today':     { const t = fmt(now); return [t, t]; }
    case 'yesterday': { const y = new Date(now); y.setDate(y.getDate()-1); const s = fmt(y); return [s, s]; }
    case 'week':      { const s = new Date(now); s.setDate(s.getDate()-6); return [fmt(s), fmt(now)]; }
    case 'month':     { return [`${now.getFullYear()}-${pad(now.getMonth()+1)}-01`, fmt(now)]; }
    case 'lastmonth': {
      const lm = new Date(now.getFullYear(), now.getMonth()-1, 1);
      const le = new Date(now.getFullYear(), now.getMonth(), 0);
      return [fmt(lm), fmt(le)];
    }
    default: return [fmt(now), fmt(now)];
  }
}

export default function ReportsPage() {
  const [tab, setTab] = useState('daily');
  const tabs = [
    { key:'daily',     label:'📅 Daily'    },
    { key:'items',     label:'🍴 Items'     },
    { key:'gst',       label:'🧾 GST'       },
    { key:'payments',  label:'💳 Payments'  },
    { key:'inventory', label:'📦 Inventory' },
    { key:'roomdues',  label:'🏨 Room Dues' },
    { key:'settings',  label:'⚙️ Settings'  },
    { key:'ai',        label:'🤖 AI Assistant' },
  ];
  return (
    <div className="page-body">
      <div style={{ display:'flex', gap:6, marginBottom:18, flexWrap:'wrap' }}>
        {tabs.map(t => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`btn btn-sm${tab===t.key?' btn-primary':' btn-ghost'}`}
            style={t.key==='ai' ? {
              background: tab==='ai' ? 'linear-gradient(135deg,#7C3AED,#0057FF)' : 'rgba(124,58,237,.08)',
              border: tab==='ai' ? 'none' : '1px solid rgba(124,58,237,.25)',
              color: tab==='ai' ? '#fff' : '#7C3AED'
            } : {}}>
            {t.label}
          </button>
        ))}
      </div>
      {tab==='daily'     && <DailyReport />}
      {tab==='items'     && <ItemReport />}
      {tab==='gst'       && <GSTReport />}
      {tab==='payments'  && <PaymentsReport />}
      {tab==='inventory' && <InventoryReport />}
      {tab==='roomdues'  && <RoomDuesReport />}
      {tab==='settings'  && <SettingsPanel />}
      {tab==='ai'        && <AIReportAssistant />}
    </div>
  );
}

function DateRange({ from, to, onChange, single=false }) {
  const presets = single
    ? [{ k:'today',l:'Today' },{ k:'yesterday',l:'Yesterday' }]
    : [{ k:'today',l:'Today' },{ k:'yesterday',l:'Yesterday' },{ k:'week',l:'Last 7 Days' },{ k:'month',l:'This Month' },{ k:'lastmonth',l:'Last Month' }];
  return (
    <div style={{ marginBottom:16 }}>
      <div style={{ display:'flex', gap:5, flexWrap:'wrap', marginBottom:8 }}>
        {presets.map(p => (
          <button key={p.k} className="btn btn-sm btn-ghost"
            style={{ fontSize:11, padding:'4px 10px' }}
            onClick={() => { const [f,t]=getPreset(p.k); onChange(f,t); }}>
            {p.l}
          </button>
        ))}
      </div>
      <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
        <div style={{ display:'flex', gap:6, alignItems:'center' }}>
          <label style={{ fontSize:11, color:'var(--text3)' }}>{single?'Date':'From'}</label>
          <input type="date" className="field-inp" style={{ width:'auto' }} value={from}
            onChange={e => onChange(e.target.value, single?e.target.value:to)} />
        </div>
        {!single && (
          <div style={{ display:'flex', gap:6, alignItems:'center' }}>
            <label style={{ fontSize:11, color:'var(--text3)' }}>To</label>
            <input type="date" className="field-inp" style={{ width:'auto' }} value={to} min={from}
              onChange={e => onChange(from, e.target.value)} />
          </div>
        )}
      </div>
    </div>
  );
}

function StatCard({ color, icon, val, label, sub }) {
  return (
    <div className={`stat-card ${color}`}>
      <div className="stat-ico">{icon}</div>
      <div className="stat-val">{val}</div>
      <div className="stat-lbl">{label}</div>
      {sub && <div style={{ fontSize:10, color:'var(--text3)', marginTop:2 }}>{sub}</div>}
    </div>
  );
}

/* ─────────────────── SETTINGS ─────────────────────────── */
function SettingsPanel() {
  const toast = useToast();
  const [form, setForm] = useState({ hotel_gst_number:'', hotel_name:'', qr_payment_mode:'after_order', default_gst_rate:'18' });
  const [loading, setLoading] = useState(true);
  const [saving,  setSaving]  = useState(false);

  useEffect(() => {
    api.rptSettings()
      .then(r => setForm({
        hotel_gst_number: r.data.hotel_gst_number || '',
        hotel_name:       r.data.hotel_name       || '',
        qr_payment_mode:  r.data.qr_payment_mode  || 'after_order',
        default_gst_rate: r.data.default_gst_rate || '18',
      }))
      .catch(e => toast(e.message,'error'))
      .finally(() => setLoading(false));
  }, [toast]);

  async function save() {
    setSaving(true);
    try { await api.updateSettings(form); toast('Settings saved!','success'); }
    catch(e) { toast(e.message,'error'); }
    finally { setSaving(false); }
  }

  if (loading) return <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28}/></div>;

  const gstValid = !form.hotel_gst_number || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(form.hotel_gst_number);
  const GST_RATES = ['0','5','12','18','28'];
  const qrModes = [
    { k:'after_order',  icon:'🍽️', label:'Order First, Pay Later',        desc:'Customer orders → pays at checkout. Default flow.' },
    { k:'before_order', icon:'💳', label:'Pay Before Order is Placed', desc:'Order held as Awaiting Payment until admin verifies payment.' },
  ];

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:18, maxWidth:520 }}>
      <div className="card">
        <div className="card-hd">🏨 Hotel Info</div>
        <div style={{ padding:'16px 18px', display:'flex', flexDirection:'column', gap:14 }}>
          <div>
            <label style={{ fontSize:11, color:'var(--text3)', display:'block', marginBottom:5, textTransform:'uppercase', letterSpacing:'1px' }}>Hotel Name</label>
            <input className="field-inp" value={form.hotel_name}
              onChange={e => setForm(f=>({...f,hotel_name:e.target.value}))} placeholder="e.g. Grand Palace Hotel"/>
          </div>
          <div>
            <label style={{ fontSize:11, color:'var(--text3)', display:'block', marginBottom:5, textTransform:'uppercase', letterSpacing:'1px' }}>GSTIN</label>
            <input className="field-inp" value={form.hotel_gst_number}
              onChange={e => setForm(f=>({...f,hotel_gst_number:e.target.value.toUpperCase()}))}
              placeholder="e.g. 27AABCU9603R1ZX" maxLength={15}
              style={{ fontFamily:'monospace', letterSpacing:'2px', borderColor:!gstValid?'var(--red)':undefined }}/>
            {!gstValid && <div style={{ fontSize:10, color:'var(--red)', marginTop:4 }}>⚠️ Invalid format. 15 chars, e.g. 27AABCU9603R1ZX. First 2 digits = state code.</div>}
            <div style={{ fontSize:10, color:'var(--text3)', marginTop:4 }}>Used on GST reports and GSTR-1 export.</div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-hd">🧾 Default GST Rate for New Menu Items</div>
        <div style={{ padding:'14px 18px' }}>
          <div style={{ fontSize:12, color:'var(--text3)', marginBottom:12, lineHeight:1.6 }}>
            Pre-selected rate when adding a new menu item. Override per item anytime.
          </div>
          <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
            {GST_RATES.map(rate => (
              <button key={rate} onClick={() => setForm(f=>({...f,default_gst_rate:rate}))}
                style={{
                  padding:'8px 18px', borderRadius:8, fontSize:13, fontWeight:700, cursor:'pointer', fontFamily:'inherit', transition:'all .12s',
                  background: form.default_gst_rate===rate ? 'rgba(0,87,255,.12)' : 'var(--surface2)',
                  border: form.default_gst_rate===rate ? '1.5px solid rgba(0,87,255,.30)' : '1px solid rgba(0,87,255,.07)',
                  color: form.default_gst_rate===rate ? 'var(--blue-ult)' : 'var(--text2)',
                }}>
                {rate}%
              </button>
            ))}
          </div>
          <div style={{ marginTop:10, fontSize:11, color:'var(--text3)' }}>
            Selected: <strong style={{ color:'var(--blue-ult)' }}>{form.default_gst_rate}%</strong>
            {form.default_gst_rate==='18' && ' — Standard restaurant rate'}
            {form.default_gst_rate==='5'  && ' — AC restaurant / takeaway'}
            {form.default_gst_rate==='12' && ' — Non-AC restaurant'}
            {form.default_gst_rate==='0'  && ' — Exempt items'}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-hd">📱 QR Ordering — Payment Mode</div>
        <div style={{ padding:'14px 18px' }}>
          <div style={{ fontSize:12, color:'var(--text3)', marginBottom:14, lineHeight:1.6 }}>
            Controls what happens when a customer scans a table QR code.
          </div>
          <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
            {qrModes.map(m => (
              <div key={m.k} onClick={() => setForm(f=>({...f,qr_payment_mode:m.k}))}
                style={{
                  display:'flex', gap:12, alignItems:'flex-start', padding:'13px 14px', borderRadius:10, cursor:'pointer',
                  background: form.qr_payment_mode===m.k ? 'rgba(0,87,255,.08)' : 'var(--surface2)',
                  border: form.qr_payment_mode===m.k ? '1.5px solid rgba(0,87,255,.35)' : '1px solid rgba(0,87,255,.06)',
                  transition:'all .15s',
                }}>
                <div style={{ width:36, height:36, borderRadius:10, flexShrink:0, fontSize:18, display:'flex', alignItems:'center', justifyContent:'center', background: form.qr_payment_mode===m.k?'rgba(0,87,255,.12)':'rgba(0,87,255,.04)' }}>{m.icon}</div>
                <div style={{ flex:1 }}>
                  <div style={{ fontSize:13, fontWeight:700, color:form.qr_payment_mode===m.k?'var(--blue-ult)':'var(--text)', marginBottom:3 }}>{m.label}</div>
                  <div style={{ fontSize:11, color:'var(--text3)', lineHeight:1.5 }}>{m.desc}</div>
                </div>
                <div style={{ flexShrink:0, marginTop:2 }}>
                  <div style={{ width:18, height:18, borderRadius:'50%', border: form.qr_payment_mode===m.k?'2px solid var(--blue-ult)':'2px solid rgba(255,248,230,.2)', background:form.qr_payment_mode===m.k?'var(--blue-ult)':'transparent', display:'flex', alignItems:'center', justifyContent:'center' }}>
                    {form.qr_payment_mode===m.k && <div style={{ width:7, height:7, borderRadius:'50%', background:'var(--surface)' }}/>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <button className="btn btn-primary" onClick={save} disabled={saving||!gstValid} style={{ alignSelf:'flex-start' }}>
        {saving?'Saving…':'💾 Save Settings'}
      </button>
    </div>
  );
}

/* ─────────────────── DAILY ─────────────────────────────── */
function DailyReport() {
  const toast = useToast();
  const [date, setDate] = useState(today());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    try { const r = await api.rptDaily({ date }); setData(r.data); }
    catch(e) { toast(e.message,'error'); }
    finally { setLoading(false); }
  }, [date, toast]);
  useEffect(() => { load(); }, [load]);
  const s = data?.summary || {};
  const rate = s.total_orders>0 ? Math.round((s.completed_orders/s.total_orders)*100) : 0;
  return (
    <>
      <DateRange single from={date} to={date} onChange={(f)=>setDate(f)}/>
      {loading ? <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28}/></div> : data && (
        <>
          <div className="stats-grid" style={{ gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))' }}>
            <StatCard color="gold"  icon="📦" val={s.total_orders||0}     label="Total Orders"  sub={`${rate}% completed`}/>
            <StatCard color="green" icon="✅" val={s.completed_orders||0} label="Completed"/>
            <StatCard color="amber" icon="❌" val={s.cancelled_orders||0} label="Cancelled"/>
            <StatCard color="blue"  icon="💰" val={INR(s.collected||0)}   label="Collected"/>
            <StatCard color="green" icon="📊" val={INR(s.gross_sales||0)} label="Gross Sales"/>
            <StatCard color="amber" icon="🧾" val={INR(s.total_tax||0)}   label="GST Collected"/>
          </div>
          {s.total_orders===0 && (
            <div style={{ textAlign:'center', padding:'32px 0', color:'var(--text3)' }}>
              <div style={{ fontSize:36, marginBottom:8 }}>📭</div>
              <div style={{ fontSize:14 }}>No orders on {fmtDate(date)}</div>
            </div>
          )}
          {s.total_orders>0 && (
            <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(180px,1fr))', gap:14, marginTop:4 }}>
              <div className="card">
                <div className="card-hd">Order Type Breakdown</div>
                <div style={{ padding:'10px 14px' }}>
                  {[{ label:'Dine-in',val:s.dine_in_count,icon:'🪑' },{ label:'Room Service',val:s.room_service_count,icon:'🛎' },{ label:'Takeaway',val:s.takeaway_count,icon:'🥡' }].map(r => (
                    <div key={r.label} style={{ display:'flex', justifyContent:'space-between', padding:'7px 0', borderBottom:'var(--bdr2)', fontSize:13 }}>
                      <span>{r.icon} {r.label}</span>
                      <span style={{ fontWeight:700 }}>{r.val||0} orders</span>
                    </div>
                  ))}
                </div>
              </div>
              {data.by_payment_mode?.length>0 && (
                <div className="card">
                  <div className="card-hd">By Payment Mode</div>
                  <table className="data-table">
                    <thead><tr><th>Mode</th><th>Txns</th><th>Total</th></tr></thead>
                    <tbody>
                      {data.by_payment_mode.map(p => (
                        <tr key={p.payment_mode}>
                          <td style={{ textTransform:'capitalize' }}>{p.payment_mode.replace('_',' ')}</td>
                          <td>{p.transactions}</td>
                          <td style={{ fontWeight:700, color:'var(--blue-ult)' }}>{INR(p.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </>
  );
}

/* ─────────────────── ITEMS ─────────────────────────────── */
function ItemReport() {
  const toast = useToast();
  const [from, setFrom] = useState(today());
  const [to,   setTo]   = useState(today());
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sort, setSort] = useState({ col:'revenue', dir:'desc' });
  const [search, setSearch] = useState('');
  const load = useCallback(async () => {
    setLoading(true);
    try { const r = await api.rptItems({ date_from:from, date_to:to, limit:500 }); setData(r.data); }
    catch(e) { toast(e.message,'error'); }
    finally { setLoading(false); }
  }, [from, to, toast]);
  useEffect(() => { load(); }, [load]);
  const totalRev = data.reduce((s,i)=>s+parseFloat(i.revenue||0),0);
  const totalTax = data.reduce((s,i)=>s+parseFloat(i.tax_collected||0),0);
  const totalQty = data.reduce((s,i)=>s+parseInt(i.qty_sold||0),0);
  const sorted = [...data]
    .filter(i => !search || i.item_name?.toLowerCase().includes(search.toLowerCase()))
    .sort((a,b) => { const av=parseFloat(a[sort.col]||0),bv=parseFloat(b[sort.col]||0); return sort.dir==='desc'?bv-av:av-bv; });
  const Th = ({ col, children }) => (
    <th onClick={() => setSort(s=>({col,dir:s.col===col&&s.dir==='desc'?'asc':'desc'}))}
      style={{ cursor:'pointer', userSelect:'none', whiteSpace:'nowrap' }}>
      {children}{sort.col===col?(sort.dir==='desc'?' ↓':' ↑'):''}
    </th>
  );
  return (
    <>
      <DateRange from={from} to={to} onChange={(f,t)=>{ setFrom(f); setTo(t); }}/>
      {loading ? <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28}/></div> : (
        <>
          {data.length>0 && (
            <div style={{ display:'flex', gap:10, flexWrap:'wrap', marginBottom:12 }}>
              {[{ label:'Unique items',val:data.length,c:'var(--cyan)' },{ label:'Total qty',val:totalQty,c:'var(--green)' },{ label:'Revenue',val:INR(totalRev),c:'var(--blue-ult)' },{ label:'Tax',val:INR(totalTax),c:'var(--amber)' }].map(p=>(
                <div key={p.label} style={{ padding:'6px 14px', borderRadius:99, fontSize:11, fontWeight:700, background:'var(--surface2)', border:'1px solid rgba(0,87,255,.06)', color:p.c }}>
                  {p.label}: <strong>{p.val}</strong>
                </div>
              ))}
            </div>
          )}
          <div className="card">
            <div className="card-hd" style={{ display:'flex', justifyContent:'space-between', alignItems:'center', flexWrap:'wrap', gap:8 }}>
              <span>Item-wise Sales — {sorted.length} of {data.length} rows</span>
              <div style={{ display:'flex', gap:8, alignItems:'center' }}>
                <input className="search-bar" placeholder="Search item…" value={search}
                  onChange={e=>setSearch(e.target.value)} style={{ width:140, height:32, fontSize:12, padding:'0 10px' }}/>
                <button className="btn btn-sm btn-ghost" onClick={()=>downloadCSV(data,`Items_${from}_${to}.csv`)}>📥 CSV</button>
              </div>
            </div>
            {sorted.length===0
              ? <div style={{ padding:20 }}><EmptyState icon="🍴" message="No sales in this period"/></div>
              : <div style={{ overflowX:'auto' }}><table className="data-table"><thead><tr>
                  <th>#</th><th>Item</th><th>Type</th>
                  <Th col="qty_sold">Qty</Th><Th col="avg_price">Avg Price</Th>
                  <Th col="revenue">Revenue</Th><Th col="tax_collected">Tax</Th>
                </tr></thead><tbody>
                  {sorted.map((i,idx)=>(
                    <tr key={idx}>
                      <td style={{ fontSize:10, color:'var(--text3)' }}>{idx+1}</td>
                      <td style={{ fontWeight:700 }}>{i.item_name}</td>
                      <td style={{ fontSize:11 }}>{i.order_type==='dine-in'?'🪑':i.order_type==='room-service'?'🛎':'🥡'} {i.order_type}</td>
                      <td style={{ fontWeight:700 }}>{i.qty_sold}</td>
                      <td>{INR(i.avg_price)}</td>
                      <td style={{ fontWeight:700, color:'var(--blue-ult)' }}>{INR(i.revenue)}</td>
                      <td style={{ color:'var(--text3)' }}>{INR(i.tax_collected)}</td>
                    </tr>
                  ))}
                </tbody></table></div>
            }
          </div>
        </>
      )}
    </>
  );
}

/* ─────────────────── GST ───────────────────────────────── */
function GSTReport() {
  const toast = useToast();
  const [from,setFrom] = useState(()=>{ const [f]=getPreset('month'); return f; });
  const [to,setTo]     = useState(today());
  const [data,setData] = useState(null);
  const [loading,setLoading] = useState(true);
  const [view,setView] = useState('by_rate');
  const [gstr1Loading,setGstr1Loading] = useState(false);
  const [gstr1Preview,setGstr1Preview] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { const r = await api.rptGst({ date_from:from, date_to:to }); setData(r.data); }
    catch(e) { toast(e.message,'error'); }
    finally { setLoading(false); }
  }, [from, to, toast]);
  useEffect(() => { load(); }, [load]);

  function exportSummaryCSV() {
    if (!data) return;
    if (view==='by_rate') {
      const rows = data.by_rate.map(r => ({ 'GST Rate (%)':r.gst_rate, 'Taxable Value':Number(r.taxable_value).toFixed(2), 'CGST':Number(r.tax_amount/2).toFixed(2), 'SGST':Number(r.tax_amount/2).toFixed(2), 'Total Tax':Number(r.tax_amount).toFixed(2), 'Grand Total':Number(r.total).toFixed(2) }));
      rows.push({ 'GST Rate (%)':'TOTAL', 'Taxable Value':Number(data.totals.taxable_value).toFixed(2), 'CGST':Number(data.totals.tax_amount/2).toFixed(2), 'SGST':Number(data.totals.tax_amount/2).toFixed(2), 'Total Tax':Number(data.totals.tax_amount).toFixed(2), 'Grand Total':Number(data.totals.total).toFixed(2) });
      downloadCSV(rows, `GST_Summary_${from}_${to}.csv`);
    } else {
      const rows = (data.by_date||[]).map(r => ({ 'Date':r.date, 'GST Rate (%)':r.gst_rate, 'Orders':r.order_count, 'Taxable Value':Number(r.taxable_value).toFixed(2), 'CGST':Number(r.tax_amount/2).toFixed(2), 'SGST':Number(r.tax_amount/2).toFixed(2), 'Total Tax':Number(r.tax_amount).toFixed(2), 'Grand Total':Number(r.total).toFixed(2) }));
      downloadCSV(rows, `GST_DateWise_${from}_${to}.csv`);
    }
  }

  async function exportGSTR1() {
    setGstr1Loading(true);
    try {
      const r = await api.rptGstr1({ date_from:from, date_to:to });
      if (!r.data.invoices.length) { toast('No paid invoices found for this period','warning'); return; }
      setGstr1Preview(r.data);
    } catch(e) { toast(e.message||'Failed','error'); }
    finally { setGstr1Loading(false); }
  }

  return (
    <>
      <DateRange from={from} to={to} onChange={(f,t)=>{ setFrom(f); setTo(t); }}/>
      {loading ? <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28}/></div> : data && (
        <>
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:12, flexWrap:'wrap', gap:10 }}>
            <div style={{ fontSize:12, color:'var(--text3)', lineHeight:1.9 }}>
              <div>GSTIN: {data.hotel_gst
                ? <strong style={{ color:'var(--blue-ult)', fontFamily:'monospace', letterSpacing:'1px' }}>{data.hotel_gst}</strong>
                : <span style={{ color:'var(--red)', fontWeight:700 }}>⚠️ NOT SET — go to ⚙️ Settings</span>}
              </div>
              <div>Period: <strong style={{ color:'var(--text2)' }}>{fmtDate(from)} – {fmtDate(to)}</strong></div>
            </div>
            <div style={{ display:'flex', gap:6, flexWrap:'wrap', alignItems:'center' }}>
              <button className={`btn btn-sm${view==='by_rate'?' btn-primary':' btn-ghost'}`} onClick={()=>setView('by_rate')}>By Rate</button>
              <button className={`btn btn-sm${view==='by_date'?' btn-primary':' btn-ghost'}`} onClick={()=>setView('by_date')}>By Date</button>
              <div style={{ width:1, height:20, background:'rgba(0,87,255,.07)', margin:'0 2px' }}/>
              <button className="btn btn-sm btn-ghost" onClick={exportSummaryCSV} title="Summary CSV">📥 Summary CSV</button>
              <button className="btn btn-sm btn-primary" onClick={exportGSTR1} disabled={gstr1Loading} title="GSTR-1 invoice-level CSV">
                {gstr1Loading?'⏳…':'🧾 GSTR-1 CSV'}
              </button>
            </div>
          </div>

          {view==='by_rate' && (
            <div className="card">
              <div className="card-hd">GST Slab-wise Summary</div>
              {data.by_rate.length===0
                ? <div style={{ padding:20 }}><EmptyState icon="🧾" message="No GST data for this period"/></div>
                : <div style={{ overflowX:'auto' }}><table className="data-table"><thead><tr>
                    <th>GST Rate</th><th>Taxable Value</th><th>CGST (÷2)</th><th>SGST (÷2)</th><th>Total Tax</th><th>Grand Total</th>
                  </tr></thead><tbody>
                    {data.by_rate.map(r=>(
                      <tr key={r.gst_rate}>
                        <td><span style={{ fontWeight:700, background:'var(--surface2)', padding:'2px 8px', borderRadius:99, fontSize:11 }}>{r.gst_rate}%</span></td>
                        <td>{INR(r.taxable_value)}</td>
                        <td>{INR(r.tax_amount/2)}</td>
                        <td>{INR(r.tax_amount/2)}</td>
                        <td style={{ fontWeight:700, color:'var(--amber)' }}>{INR(r.tax_amount)}</td>
                        <td style={{ fontWeight:700, color:'var(--blue-ult)' }}>{INR(r.total)}</td>
                      </tr>
                    ))}
                    <tr style={{ background:'rgba(0,87,255,.05)', fontWeight:900, borderTop:'2px solid rgba(0,87,255,.18)' }}>
                      <td style={{ color:'var(--blue-ult)' }}>TOTAL</td>
                      <td>{INR(data.totals.taxable_value)}</td>
                      <td>{INR(data.totals.tax_amount/2)}</td>
                      <td>{INR(data.totals.tax_amount/2)}</td>
                      <td style={{ color:'var(--amber)' }}>{INR(data.totals.tax_amount)}</td>
                      <td style={{ color:'var(--blue-ult)' }}>{INR(data.totals.total)}</td>
                    </tr>
                  </tbody></table></div>
              }
            </div>
          )}

          {view==='by_date' && (
            <div className="card">
              <div className="card-hd">Date-wise GST Breakdown</div>
              {(!data.by_date||data.by_date.length===0)
                ? <div style={{ padding:20 }}><EmptyState icon="🧾" message="No GST data for this period"/></div>
                : <div style={{ overflowX:'auto' }}><table className="data-table"><thead><tr>
                    <th>Date</th><th>Rate</th><th>Orders</th><th>Taxable</th><th>CGST</th><th>SGST</th><th>Total Tax</th>
                  </tr></thead><tbody>
                    {data.by_date.map((r,idx)=>(
                      <tr key={idx}>
                        <td style={{ fontSize:11, whiteSpace:'nowrap', color:'var(--text3)' }}>{fmtDate(r.date)}</td>
                        <td><span style={{ fontWeight:700, background:'var(--surface2)', padding:'2px 8px', borderRadius:99, fontSize:11 }}>{r.gst_rate}%</span></td>
                        <td style={{ textAlign:'center' }}>{r.order_count}</td>
                        <td>{INR(r.taxable_value)}</td>
                        <td>{INR(r.tax_amount/2)}</td>
                        <td>{INR(r.tax_amount/2)}</td>
                        <td style={{ fontWeight:700, color:'var(--amber)' }}>{INR(r.tax_amount)}</td>
                      </tr>
                    ))}
                  </tbody></table></div>
              }
            </div>
          )}

          <div style={{ marginTop:10, fontSize:11, color:'var(--text3)', lineHeight:1.8 }}>
            * CGST & SGST are 50% each (intra-state). IGST applies to inter-state.
            <br/>* GSTR-1 CSV has invoice-level detail for GST filing. Click the <strong>🧾 GSTR-1 CSV</strong> button above.
          </div>
        </>
      )}
      {gstr1Preview && (
        <GSTR1PreviewModal data={gstr1Preview} from={from} to={to} onClose={()=>setGstr1Preview(null)}/>
      )}
    </>
  );
}

/* ─────────────────── GSTR-1 PREVIEW MODAL ─────────────── */
function GSTR1PreviewModal({ data, from, to, onClose }) {
  const { seller_gstin, seller_name, return_period, invoices } = data;
  const noGST = !seller_gstin || seller_gstin==='NOT SET';
  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.88)', zIndex:9000, display:'flex', alignItems:'flex-start', justifyContent:'center', padding:'24px 16px', overflowY:'auto' }}>
      <div style={{ background:'var(--surface)', border:'1px solid rgba(0,87,255,.20)', borderRadius:16, width:'100%', maxWidth:780, boxShadow:'0 24px 64px rgba(0,0,0,.7)' }}>
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'18px 22px', borderBottom:'1px solid rgba(0,87,255,.06)' }}>
          <div>
            <div style={{ fontSize:16, fontWeight:800, color:'var(--text)' }}>🧾 GSTR-1 Export Preview</div>
            <div style={{ fontSize:11, color:'var(--text3)', marginTop:2 }}>{invoices.length} invoices · {fmtDate(from)} to {fmtDate(to)}</div>
          </div>
          <button onClick={onClose} style={{ background:'none', border:'none', color:'var(--text3)', fontSize:22, cursor:'pointer', lineHeight:1 }}>✕</button>
        </div>

        <div style={{ padding:'14px 22px', background:'rgba(0,87,255,.04)', borderBottom:'1px solid rgba(0,87,255,.06)' }}>
          {noGST && (
            <div style={{ marginBottom:10, padding:'8px 12px', borderRadius:8, background:'rgba(220,38,38,.08)', border:'1px solid rgba(220,38,38,.18)', fontSize:12, color:'var(--red)' }}>
              ⚠️ GSTIN not set — CSV will have blank Seller GSTIN. Fix in ⚙️ Settings before filing.
            </div>
          )}
          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(140px,1fr))', gap:12, fontSize:12 }}>
            {[{ label:'Seller GSTIN',val:seller_gstin||'—' },{ label:'Seller Name',val:seller_name||'—' },{ label:'Return Period',val:return_period }].map(f=>(
              <div key={f.label}>
                <div style={{ fontSize:10, color:'var(--text3)', textTransform:'uppercase', letterSpacing:'1px', marginBottom:3 }}>{f.label}</div>
                <div style={{ fontWeight:700, color:'var(--blue-ult)', fontFamily:'monospace' }}>{f.val}</div>
              </div>
            ))}
          </div>
        </div>

        <div style={{ padding:'12px 22px', borderBottom:'1px solid rgba(0,87,255,.06)' }}>
          <div style={{ fontSize:10, color:'var(--text3)', marginBottom:6, textTransform:'uppercase', letterSpacing:'1px' }}>CSV Format (first 5 rows)</div>
          <pre style={{ fontSize:10, color:'var(--text2)', background:'var(--surface2)', padding:'10px 12px', borderRadius:8, overflowX:'auto', lineHeight:1.7, margin:0 }}>{`Seller GSTIN,${seller_gstin}
Seller Name,${seller_name}
Return Period,${return_period}

Invoice Number,Invoice Date,Customer Name,Customer GSTIN,Place Of Supply,Taxable Value,CGST,SGST,IGST,Total`}</pre>
        </div>

        <div style={{ padding:'12px 22px', maxHeight:300, overflowY:'auto' }}>
          <div style={{ fontSize:10, color:'var(--text3)', marginBottom:6, textTransform:'uppercase', letterSpacing:'1px' }}>Invoice Data ({invoices.length} rows)</div>
          <div style={{ overflowX:'auto' }}>
            <table className="data-table" style={{ fontSize:11 }}>
              <thead><tr><th>Invoice No.</th><th>Date</th><th>Customer</th><th>GSTIN</th><th>POS</th><th>Taxable</th><th>CGST</th><th>SGST</th><th>IGST</th><th>Total</th></tr></thead>
              <tbody>
                {invoices.map((inv,idx)=>(
                  <tr key={idx}>
                    <td style={{ fontFamily:'monospace', fontSize:10 }}>{inv.invoice_number}</td>
                    <td style={{ whiteSpace:'nowrap', color:'var(--text3)' }}>{inv.invoice_date}</td>
                    <td>{inv.customer_name}</td>
                    <td style={{ fontFamily:'monospace', fontSize:10, color:'var(--text3)' }}>{inv.customer_gstin||'—'}</td>
                    <td style={{ textAlign:'center' }}>{inv.place_of_supply}</td>
                    <td>{inv.taxable_value}</td>
                    <td style={{ color:parseFloat(inv.cgst)>0?'var(--green)':'var(--text3)' }}>{inv.cgst}</td>
                    <td style={{ color:parseFloat(inv.sgst)>0?'var(--green)':'var(--text3)' }}>{inv.sgst}</td>
                    <td style={{ color:parseFloat(inv.igst)>0?'var(--amber)':'var(--text3)' }}>{inv.igst}</td>
                    <td style={{ fontWeight:700, color:'var(--blue-ult)' }}>{inv.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div style={{ display:'flex', gap:10, padding:'14px 22px', borderTop:'1px solid rgba(0,87,255,.06)', justifyContent:'flex-end', flexWrap:'wrap' }}>
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={()=>downloadGSTR1CSV(data,`GSTR1_${return_period}_${from}_${to}.csv`)}>
            📥 Download GSTR-1 CSV
          </button>
        </div>
      </div>
    </div>
  );
}

/* ─────────────────── PAYMENTS ──────────────────────────── */
function PaymentsReport() {
  const toast = useToast();
  const [from,setFrom] = useState(today());
  const [to,setTo]     = useState(today());
  const [data,setData] = useState([]);
  const [total,setTotal] = useState(0);
  const [loading,setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    try { const r = await api.rptPayments({ date_from:from, date_to:to }); setData(r.data); setTotal(r.grand_total); }
    catch(e) { toast(e.message,'error'); }
    finally { setLoading(false); }
  }, [from, to, toast]);
  useEffect(() => { load(); }, [load]);
  const ICONS = { cash:'💵', card:'💳', upi:'📱', room_charge:'🏨' };
  const byMode = data.reduce((acc,p)=>{ acc[p.payment_mode]=(acc[p.payment_mode]||0)+parseFloat(p.total_amount||0); return acc; },{});
  return (
    <>
      <DateRange from={from} to={to} onChange={(f,t)=>{ setFrom(f); setTo(t); }}/>
      {loading ? <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28}/></div> : (
        <>
          {Object.keys(byMode).length>0 && (
            <div style={{ display:'flex', gap:8, flexWrap:'wrap', marginBottom:12 }}>
              <div style={{ padding:'6px 14px', borderRadius:99, fontSize:11, fontWeight:700, background:'rgba(0,87,255,.08)', border:'1px solid rgba(0,87,255,.18)', color:'var(--blue-ult)' }}>
                Total: <strong>{INR(total)}</strong>
              </div>
              {Object.entries(byMode).map(([mode,amt])=>(
                <div key={mode} style={{ padding:'6px 14px', borderRadius:99, fontSize:11, fontWeight:700, background:'var(--surface2)', border:'1px solid rgba(0,87,255,.06)', color:'var(--text2)' }}>
                  {ICONS[mode]||'💰'} {mode.replace('_',' ')}: <strong>{INR(amt)}</strong>
                </div>
              ))}
            </div>
          )}
          <div className="card">
            <div className="card-hd" style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
              <span>Payment Collection</span>
              <button className="btn btn-sm btn-ghost" onClick={()=>downloadCSV(data,`Payments_${from}_${to}.csv`)}>📥 CSV</button>
            </div>
            {data.length===0
              ? <div style={{ padding:20 }}><EmptyState icon="💳" message="No payments in this period"/></div>
              : <div style={{ overflowX:'auto' }}><table className="data-table"><thead>
                  <tr><th>Date</th><th>Mode</th><th>Txns</th><th>Min</th><th>Max</th><th>Avg</th><th>Total</th></tr>
                </thead><tbody>
                  {data.map((p,idx)=>(
                    <tr key={idx}>
                      <td style={{ fontSize:11, color:'var(--text3)', whiteSpace:'nowrap' }}>{fmtDate(p.date)}</td>
                      <td><span style={{ marginRight:5 }}>{ICONS[p.payment_mode]||'💰'}</span><span style={{ textTransform:'capitalize', fontWeight:700 }}>{p.payment_mode.replace('_',' ')}</span></td>
                      <td>{p.transactions}</td>
                      <td style={{ color:'var(--text3)' }}>{INR(p.min_txn)}</td>
                      <td style={{ color:'var(--text3)' }}>{INR(p.max_txn)}</td>
                      <td style={{ color:'var(--text3)' }}>{INR(p.avg_txn)}</td>
                      <td style={{ fontWeight:700, color:'var(--blue-ult)' }}>{INR(p.total_amount)}</td>
                    </tr>
                  ))}
                </tbody></table></div>
            }
          </div>
        </>
      )}
    </>
  );
}

/* ─────────────────── INVENTORY ─────────────────────────── */
function InventoryReport() {
  const toast = useToast();
  const [data,setData]       = useState([]);
  const [loading,setLoading] = useState(true);
  const [filter,setFilter]   = useState('all');
  const [search,setSearch]   = useState('');
  useEffect(() => {
    api.rptInventory().then(r=>setData(r.data)).catch(e=>toast(e.message,'error')).finally(()=>setLoading(false));
  }, [toast]);
  const counts = { out:data.filter(i=>i.stock_quantity===0).length, low:data.filter(i=>i.stock_quantity>0&&i.stock_quantity<=5).length, ok:data.filter(i=>i.stock_quantity>5).length };
  const shown = data
    .filter(i=>{ if(filter==='out')return i.stock_quantity===0; if(filter==='low')return i.stock_quantity>0&&i.stock_quantity<=5; if(filter==='ok')return i.stock_quantity>5; return true; })
    .filter(i=>!search||i.name?.toLowerCase().includes(search.toLowerCase())||i.category?.toLowerCase().includes(search.toLowerCase()));
  return (
    <>
      <div style={{ display:'flex', gap:8, flexWrap:'wrap', marginBottom:14 }}>
        {[{ k:'all',l:'All Items',n:data.length,c:'var(--text2)' },{ k:'out',l:'🚫 Out of Stock',n:counts.out,c:'var(--red)' },{ k:'low',l:'⚠️ Low Stock',n:counts.low,c:'var(--amber)' },{ k:'ok',l:'✅ Healthy',n:counts.ok,c:'var(--green)' }].map(s=>(
          <button key={s.k} onClick={()=>setFilter(s.k)}
            style={{ padding:'6px 14px', borderRadius:99, fontSize:12, fontWeight:700, cursor:'pointer', fontFamily:'inherit', transition:'all .12s', background:filter===s.k?'var(--surface)':'var(--surface2)', border:filter===s.k?`1.5px solid ${s.c}`:'1px solid rgba(0,87,255,.06)', color:filter===s.k?s.c:'var(--text3)' }}>
            {s.l} <span style={{ opacity:.7 }}>({s.n})</span>
          </button>
        ))}
      </div>
      {loading ? <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28}/></div> : (
        <div className="card">
          <div className="card-hd" style={{ display:'flex', justifyContent:'space-between', alignItems:'center', flexWrap:'wrap', gap:8 }}>
            <span>Inventory — {shown.length} items</span>
            <div style={{ display:'flex', gap:8 }}>
              <input className="search-bar" placeholder="Search…" value={search} onChange={e=>setSearch(e.target.value)} style={{ width:150, height:32, fontSize:12, padding:'0 10px' }}/>
              <button className="btn btn-sm btn-ghost" onClick={()=>downloadCSV(data,`Inventory_${today()}.csv`)}>📥 CSV</button>
            </div>
          </div>
          {shown.length===0
            ? <div style={{ padding:20 }}><EmptyState icon="📦" message="No items match"/></div>
            : <div style={{ overflowX:'auto' }}><table className="data-table"><thead><tr><th>Item</th><th>Category</th><th>GST %</th><th>Stock</th><th>Sold Today</th><th>Status</th></tr></thead><tbody>
                {shown.map(i=>{
                  const isOut=i.stock_quantity===0, isLow=i.stock_quantity>0&&i.stock_quantity<=5;
                  return (
                    <tr key={i.name}>
                      <td style={{ fontWeight:700 }}>{i.name}</td>
                      <td style={{ color:'var(--text3)' }}>{i.category}</td>
                      <td style={{ textAlign:'center' }}>{i.gst_percentage}%</td>
                      <td><span style={{ fontWeight:800, color:isOut?'var(--red)':isLow?'var(--amber)':'var(--green)' }}>{i.stock_quantity}</span></td>
                      <td style={{ color:'var(--text3)' }}>{i.today_sold||0}</td>
                      <td><span className={`mi-stock ${isOut?'out':isLow?'low':'ok'}`}>{isOut?'Out of Stock':isLow?'Low':'OK'}</span></td>
                    </tr>
                  );
                })}
              </tbody></table></div>
          }
        </div>
      )}
    </>
  );
}

/* ─────────────────── ROOM DUES ─────────────────────────── */
function RoomDuesReport() {
  const toast = useToast();
  const [data,setData]       = useState([]);
  const [total,setTotal]     = useState(0);
  const [loading,setLoading] = useState(true);
  useEffect(() => {
    api.rptRoomDues().then(r=>{ setData(r.data); setTotal(r.grand_total); }).catch(e=>toast(e.message,'error')).finally(()=>setLoading(false));
  }, [toast]);
  const totalFood = data.reduce((s,r)=>s+parseFloat(r.food_due||0),0);
  return (
    <>
      {!loading && total>0 && (
        <div style={{ display:'flex', gap:10, flexWrap:'wrap', marginBottom:14 }}>
          <div style={{ padding:'8px 16px', borderRadius:99, fontSize:12, fontWeight:700, background:'rgba(220,38,38,.08)', border:'1px solid rgba(220,38,38,.18)', color:'var(--red)' }}>🏨 {data.length} room{data.length!==1?'s':''} with dues</div>
          <div style={{ padding:'8px 16px', borderRadius:99, fontSize:12, fontWeight:700, background:'rgba(224,160,48,.1)', border:'1px solid rgba(224,160,48,.2)', color:'var(--amber)' }}>🍴 Food dues: <strong>{INR(totalFood)}</strong></div>
          <div style={{ padding:'8px 16px', borderRadius:99, fontSize:12, fontWeight:700, background:'rgba(0,87,255,.08)', border:'1px solid rgba(0,87,255,.20)', color:'var(--blue-ult)' }}>Total: <strong>{INR(total)}</strong></div>
        </div>
      )}
      {loading ? <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28}/></div> : (
        <div className="card">
          <div className="card-hd" style={{ display:'flex', justifyContent:'space-between' }}>
            <span>Pending Room Dues</span>
            <button className="btn btn-sm btn-ghost" onClick={()=>downloadCSV(data,`RoomDues_${today()}.csv`)}>📥 CSV</button>
          </div>
          {data.length===0
            ? <div style={{ padding:20 }}><EmptyState icon="✅" message="No pending dues — all rooms clear"/></div>
            : <div style={{ overflowX:'auto' }}><table className="data-table"><thead><tr>
                <th>Room</th><th>Guest</th><th>Phone</th><th>Check-in</th><th>Check-out</th>
                <th>Nights</th><th>Rate/Night</th><th>Room Rent</th><th>Advance</th><th>Food Due</th><th>Balance Due</th>
              </tr></thead><tbody>
                {data.map(r=>{
                  const bal=parseFloat(r.total_due||0)+parseFloat(r.food_due||0);
                  return (
                    <tr key={r.room_number}>
                      <td style={{ fontWeight:700, fontFamily:'Space Grotesk,sans-serif', fontSize:15 }}>{r.room_number}</td>
                      <td style={{ fontWeight:600 }}>{r.guest_name}</td>
                      <td style={{ color:'var(--text3)', fontSize:11 }}>{r.guest_phone||'—'}</td>
                      <td style={{ fontSize:11, color:'var(--text3)', whiteSpace:'nowrap' }}>{fmtDate(r.check_in_date)}</td>
                      <td style={{ fontSize:11, color:'var(--text3)', whiteSpace:'nowrap' }}>{r.check_out_date?fmtDate(r.check_out_date):'—'}</td>
                      <td style={{ textAlign:'center' }}>{r.nights_stayed||1}</td>
                      <td style={{ color:'var(--text2)' }}>{INR(r.rate_per_night||0)}</td>
                      <td style={{ color:'var(--text2)' }}>{INR(r.room_rent||0)}</td>
                      <td style={{ color:parseFloat(r.advance_payment||0)>0?'var(--green)':'var(--text3)', fontWeight:parseFloat(r.advance_payment||0)>0?700:400 }}>
                        {parseFloat(r.advance_payment||0)>0?`${INR(r.advance_payment)} (${r.advance_payment_mode||'cash'})`:'—'}
                      </td>
                      <td style={{ color:parseFloat(r.food_due||0)>0?'var(--amber)':'var(--text3)' }}>{parseFloat(r.food_due||0)>0?INR(r.food_due):'—'}</td>
                      <td style={{ fontWeight:900, fontSize:14, color:bal>0?'var(--red)':'var(--green)' }}>{INR(bal)}</td>
                    </tr>
                  );
                })}
              </tbody></table></div>
          }
        </div>
      )}
    </>
  );
}

/* ─────────────────── AI REPORT ASSISTANT ───────────────── */

/* ─────────────────── AI REPORT ASSISTANT ───────────────── */
function AIReportAssistant() {
  const toast = useToast();
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      content: "Hi! I'm your Reports AI Assistant 👋\n\nAsk me anything about your hotel's data:\n\n• *\"What was our revenue today?\"*\n• *\"Show top 5 selling items this month\"*\n• *\"Which rooms have pending dues?\"*\n• *\"GST breakdown this month\"*\n• *\"Payment mode breakdown today\"*\n• *\"Which items are low on stock?\"*\n• *\"Average order value this week\"*\n• *\"Category wise sales\"*\n• *\"Compare today vs yesterday\"*\n• *\"Staff performance today\"*\n• *\"Search paneer butter masala\"*\n• *\"Show order ORD-0041\"*\n\nType **help** to see everything I can answer!",
      ts: new Date(),
    }
  ]);
  const [input, setInput]   = useState('');
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef(null);
  const inputRef  = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const CHIPS = [
    "Today's revenue summary",
    "Top 5 selling items this month",
    "Rooms with pending dues",
    "GST collected this month",
    "Cancelled orders this week",
    "Low stock items",
    "Payment mode breakdown today",
    "Average order value this week",
    "Category wise sales today",
    "Day wise breakdown last week",
    "Table wise orders today",
    "Staff performance today",
    "Compare today vs yesterday",
    "Busiest hour today",
    "Active pending orders",
    "Biggest order today",
    "Order type breakdown",
    "Room cleaning tasks",
    "Guest requests",
    "Checkout history this month",
    "Staff list",
  ];

  async function send() {
    const text = input.trim();
    if (!text || loading) return;

    const userMsg = { role: 'user', content: text, ts: new Date() };
    setMessages(prev => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      // Single backend call — server queries DB and returns formatted answer
      const r = await api.rptAiChat({
        message: text,
        history: messages.slice(-8).map(m => ({ role: m.role, content: m.content })),
      });
      setMessages(prev => [...prev, {
        role: 'assistant',
        content: r.data.reply,
        ts: new Date(),
      }]);
    } catch(e) {
      toast(e.message || 'Request failed', 'error');
      setMessages(prev => [...prev, {
        role: 'assistant',
        content: `⚠️ ${e.message || 'Something went wrong. Please try again.'}`,
        ts: new Date(),
      }]);
    } finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  }

  function renderMessage(content) {
    return content.split('\n').map((line, i) => {
      const parts = line.split(/(\*\*[^*]+\*\*)/g).map((p, j) =>
        p.startsWith('**') && p.endsWith('**')
          ? <strong key={j} style={{ color:'var(--blue-ult)' }}>{p.slice(2,-2)}</strong>
          : p
      );
      if (line.startsWith('• ') || line.startsWith('* ') || line.startsWith('- ')) {
        return (
          <div key={i} style={{ display:'flex', gap:8, marginBottom:3 }}>
            <span style={{ color:'var(--blue-ult)', flexShrink:0 }}>•</span>
            <span>{parts}</span>
          </div>
        );
      }
      if (line === '') return <div key={i} style={{ height:6 }} />;
      return <div key={i} style={{ marginBottom:2 }}>{parts}</div>;
    });
  }

  return (
    <div style={{ display:'flex', flexDirection:'column', height:'calc(100vh - 180px)', minHeight:500, maxWidth:780, margin:'0 auto' }}>

      {/* Header */}
      <div style={{
        background:'linear-gradient(135deg,rgba(124,58,237,.12),rgba(0,87,255,.08))',
        border:'1px solid rgba(124,58,237,.22)', borderRadius:14,
        padding:'14px 18px', marginBottom:14,
        display:'flex', alignItems:'center', gap:14,
      }}>
        <div style={{
          width:44, height:44, borderRadius:12, flexShrink:0,
          background:'linear-gradient(135deg,#7C3AED,#0057FF)',
          display:'flex', alignItems:'center', justifyContent:'center', fontSize:22,
        }}>🤖</div>
        <div>
          <div style={{ fontSize:15, fontWeight:800, fontFamily:'Space Grotesk,sans-serif', color:'var(--text)' }}>
            AI Reports Assistant
          </div>
          <div style={{ fontSize:11, color:'var(--text3)', marginTop:2 }}>
            Ask anything in plain English — I'll fetch live data and answer instantly
          </div>
        </div>
        <button
          onClick={() => setMessages([{
            role:'assistant',
            content:"Chat cleared! What would you like to know? 📊",
            ts: new Date(),
          }])}
          style={{
            marginLeft:'auto', padding:'6px 12px', borderRadius:8, fontSize:11, fontWeight:700,
            background:'rgba(124,58,237,.08)', border:'1px solid rgba(124,58,237,.20)',
            color:'#7C3AED', cursor:'pointer', fontFamily:'inherit',
          }}>
          🗑 Clear
        </button>
      </div>

      {/* Messages */}
      <div style={{
        flex:1, overflowY:'auto', display:'flex', flexDirection:'column',
        gap:12, padding:'4px 2px', marginBottom:12,
      }}>
        {messages.map((msg, idx) => (
          <div key={idx} style={{
            display:'flex', gap:10,
            flexDirection: msg.role==='user' ? 'row-reverse' : 'row',
            alignItems:'flex-end',
          }}>
            <div style={{
              width:32, height:32, borderRadius:10, flexShrink:0,
              background: msg.role==='user'
                ? 'linear-gradient(135deg,var(--blue),var(--blue-dk))'
                : 'linear-gradient(135deg,#7C3AED,#4F46E5)',
              display:'flex', alignItems:'center', justifyContent:'center', fontSize:15,
            }}>
              {msg.role==='user' ? '👤' : '🤖'}
            </div>
            <div style={{
              maxWidth:'75%',
              background: msg.role==='user'
                ? 'linear-gradient(135deg,var(--blue),var(--blue-dk))'
                : 'var(--surface)',
              border: msg.role==='user' ? 'none' : '1px solid rgba(0,87,255,.08)',
              borderRadius: msg.role==='user' ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
              padding:'12px 14px',
              color: msg.role==='user' ? '#fff' : 'var(--text)',
              fontSize:13, lineHeight:1.65,
              boxShadow: msg.role==='user' ? '0 4px 16px rgba(0,87,255,.25)' : '0 2px 8px rgba(0,0,0,.08)',
            }}>
              {msg.role==='assistant' ? renderMessage(msg.content) : msg.content}
              <div style={{
                fontSize:9, marginTop:6, opacity:.5, textAlign:'right',
                color: msg.role==='user' ? 'rgba(255,255,255,.7)' : 'var(--text3)',
              }}>
                {msg.ts.toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' })}
              </div>
            </div>
          </div>
        ))}

        {loading && (
          <div style={{ display:'flex', gap:10, alignItems:'flex-end' }}>
            <div style={{
              width:32, height:32, borderRadius:10, flexShrink:0,
              background:'linear-gradient(135deg,#7C3AED,#4F46E5)',
              display:'flex', alignItems:'center', justifyContent:'center', fontSize:15,
            }}>🤖</div>
            <div style={{
              background:'var(--surface)', border:'1px solid rgba(0,87,255,.08)',
              borderRadius:'14px 14px 14px 4px', padding:'14px 18px',
              display:'flex', gap:5, alignItems:'center',
            }}>
              {[0,1,2].map(i => (
                <div key={i} style={{
                  width:7, height:7, borderRadius:'50%', background:'#7C3AED', opacity:.7,
                  animation:`aibot-bounce 1.2s ease ${i*0.2}s infinite`,
                }}/>
              ))}
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Quick chips — only show at start */}
      {messages.length <= 2 && (
        <div style={{ display:'flex', gap:6, flexWrap:'wrap', marginBottom:10 }}>
          {CHIPS.map(chip => (
            <button key={chip}
              onClick={() => { setInput(chip); setTimeout(() => inputRef.current?.focus(), 50); }}
              style={{
                padding:'5px 12px', borderRadius:99, fontSize:11, fontWeight:600,
                background:'var(--surface2)', border:'1px solid rgba(124,58,237,.18)',
                color:'#7C3AED', cursor:'pointer', fontFamily:'inherit', transition:'all .12s',
              }}
              onMouseEnter={e => e.currentTarget.style.background='rgba(124,58,237,.10)'}
              onMouseLeave={e => e.currentTarget.style.background='var(--surface2)'}>
              {chip}
            </button>
          ))}
        </div>
      )}

      {/* Input */}
      <div style={{
        display:'flex', gap:8, alignItems:'flex-end',
        background:'var(--surface)', border:'1px solid rgba(124,58,237,.25)',
        borderRadius:14, padding:'10px 12px', transition:'box-shadow .2s',
      }}
        onFocusCapture={e => e.currentTarget.style.boxShadow='0 0 0 3px rgba(124,58,237,.12)'}
        onBlurCapture={e => e.currentTarget.style.boxShadow='none'}
      >
        <textarea
          ref={inputRef}
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => { if (e.key==='Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
          placeholder="Ask anything about your reports… (Enter to send)"
          rows={1}
          style={{
            flex:1, background:'transparent', border:'none', outline:'none',
            color:'var(--text)', fontSize:13, fontFamily:'inherit',
            resize:'none', lineHeight:1.5, maxHeight:100, overflowY:'auto',
          }}
          onInput={e => {
            e.target.style.height='auto';
            e.target.style.height = Math.min(e.target.scrollHeight, 100)+'px';
          }}
        />
        <button onClick={send} disabled={loading || !input.trim()}
          style={{
            width:38, height:38, borderRadius:10, border:'none', flexShrink:0,
            background: loading || !input.trim() ? 'rgba(124,58,237,.15)' : 'linear-gradient(135deg,#7C3AED,#0057FF)',
            color: loading || !input.trim() ? '#7C3AED' : '#fff',
            cursor: loading || !input.trim() ? 'not-allowed' : 'pointer',
            display:'flex', alignItems:'center', justifyContent:'center',
            fontSize:16, transition:'all .15s',
          }}>
          {loading ? '⏳' : '▲'}
        </button>
      </div>
      <div style={{ fontSize:10, color:'var(--text3)', textAlign:'center', marginTop:5 }}>
        Live data from your POS · Enter to send · Shift+Enter for new line
      </div>

      <style>{`
        @keyframes aibot-bounce {
          0%,80%,100% { transform:translateY(0); }
          40% { transform:translateY(-6px); }
        }
      `}</style>
    </div>
  );
}