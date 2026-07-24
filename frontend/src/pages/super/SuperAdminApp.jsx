import { useState, useEffect, useCallback, useRef } from 'react';
import { SuperAuthProvider, useSuperAuth } from '../../context/SuperAuthContext';
import { superApi } from '../../utils/superApi';

/* ══════════════════════════════════════════════════════════
   DESIGN TOKENS — Cobalt Blue / White
   Matches: Stripe, Linear, Notion, Salesforce
══════════════════════════════════════════════════════════ */
const C = {
  navy:    '#0A1225', navy2: '#0F1C38', navy3: '#14234A',
  blue:    '#0057FF', blueLt:'#3B82F6', blueDk:'#003FBF', blueUlt:'#5B9BFF',
  blueS:   'rgba(0,87,255,.10)', blueS06:'rgba(0,87,255,.06)',
  bg:      '#F0F4FF', bg2:'#E8EEFF', surface:'#FFFFFF', surface2:'#F8FAFF',
  border:  '#E2E8FF', border2:'rgba(0,87,255,.08)',
  text:    '#0A1225', text2:'#1E3A6E', text3:'#4A5A82', text4:'#7B8BB5', text5:'#B4BFDC',
  green:   '#059669', greenS:'rgba(5,150,105,.10)',
  red:     '#DC2626', redS:'rgba(220,38,38,.10)',
  amber:   '#D97706', amberS:'rgba(217,119,6,.10)',
  violet:  '#7C3AED', violetS:'rgba(124,58,237,.10)',
  shSm:    '0 2px 8px rgba(0,14,60,.08)',
  shMd:    '0 6px 24px rgba(0,14,60,.10)',
  shLg:    '0 16px 48px rgba(0,14,60,.13)',
  shXl:    '0 32px 80px rgba(0,14,60,.16)',
  shBlue:  '0 4px 20px rgba(0,87,255,.25)',
  shBlueLg:'0 8px 36px rgba(0,87,255,.32)',
};

const S = {
  card: {
    background: C.surface,
    border: `1px solid ${C.border}`,
    borderRadius: 14,
    padding: 20,
    boxShadow: C.shSm,
  },
  label: {
    fontSize: 10, fontWeight: 700, color: C.text4,
    textTransform: 'uppercase', letterSpacing: 1.2, marginBottom: 5, display: 'block',
  },
  input: {
    width: '100%', padding: '9px 12px', borderRadius: 8, fontSize: 13,
    background: C.surface, border: `1.5px solid ${C.border}`,
    color: C.text, fontFamily: 'inherit', outline: 'none',
    transition: 'border-color .15s, box-shadow .15s',
  },
  btn: (v = 'primary') => ({
    padding: '9px 18px', borderRadius: 8, fontSize: 12, fontWeight: 700,
    fontFamily: 'inherit', cursor: 'pointer', border: 'none', transition: 'all .15s',
    display: 'inline-flex', alignItems: 'center', gap: 6,
    ...(v === 'primary' ? { background: C.blue, color: '#fff', boxShadow: C.shBlue } :
        v === 'gold'    ? { background: C.blue, color: '#fff', boxShadow: C.shBlue } :
        v === 'red'     ? { background: C.redS, color: C.red, border: `1px solid rgba(220,38,38,.2)` } :
        v === 'green'   ? { background: C.greenS, color: C.green, border: `1px solid rgba(5,150,105,.2)` } :
                          { background: C.surface2, color: C.text3, border: `1px solid ${C.border}` }),
  }),
};

/* ── Toast ──────────────────────────────────────────────── */
function useToast() {
  const [toasts, setToasts] = useState([]);
  const push = (msg, type = 'info') => {
    const id = Date.now();
    setToasts(p => [...p, { id, msg, type }]);
    setTimeout(() => setToasts(p => p.filter(t => t.id !== id)), 3500);
  };
  return { toasts, toast: push };
}
function Toasts({ toasts }) {
  const colors = {
    success: { bg: '#F0FDF8', border: 'rgba(5,150,105,.25)',  color: '#059669' },
    error:   { bg: '#FFF4F4', border: 'rgba(220,38,38,.25)',  color: '#DC2626' },
    info:    { bg: '#EEF4FF', border: 'rgba(0,87,255,.22)',   color: '#0057FF' },
    warn:    { bg: '#FFFBEB', border: 'rgba(217,119,6,.25)',  color: '#D97706' },
  };
  return (
    <div style={{ position:'fixed', top:16, right:16, zIndex:9999, display:'flex', flexDirection:'column', gap:8, maxWidth:340 }}>
      {toasts.map(t => {
        const c = colors[t.type] || colors.info;
        return (
          <div key={t.id} style={{
            padding:'11px 16px', borderRadius:10, fontSize:13, fontWeight:600,
            background:c.bg, border:`1px solid ${c.border}`, color:c.color,
            boxShadow:C.shMd, animation:'saIn .2s ease',
          }}>{t.msg}</div>
        );
      })}
    </div>
  );
}

/* ── Shared primitives ──────────────────────────────────── */
function Spinner({ size=22 }) {
  return <div style={{ width:size, height:size, borderRadius:'50%', border:`2px solid ${C.blueS}`, borderTopColor:C.blue, animation:'saSpin .8s linear infinite', display:'inline-block' }}/>;
}
function Badge({ children, color=C.text4, bg=C.surface2 }) {
  return <span style={{ background:bg, color, fontSize:9, fontWeight:800, padding:'2px 8px', borderRadius:99, textTransform:'uppercase', letterSpacing:.6, border:`1px solid ${color}22` }}>{children}</span>;
}
function Inp({ label, style:sx, ...props }) {
  return (
    <div style={{ marginBottom:14 }}>
      {label && <label style={S.label}>{label}</label>}
      <input style={{ ...S.input, ...sx }} {...props}
        onFocus={e => { e.target.style.borderColor = C.blue; e.target.style.boxShadow = `0 0 0 3px ${C.blueS}`; }}
        onBlur={e  => { e.target.style.borderColor = C.border; e.target.style.boxShadow = 'none'; }}/>
    </div>
  );
}
function Sel({ label, children, ...props }) {
  return (
    <div style={{ marginBottom:14 }}>
      {label && <label style={S.label}>{label}</label>}
      <select style={{ ...S.input, appearance:'none' }} {...props}>{children}</select>
    </div>
  );
}
function StatCard({ icon, label, value, sub, color=C.blue }) {
  return (
    <div style={{ ...S.card, position:'relative', overflow:'hidden', paddingTop:22 }}>
      <div style={{ position:'absolute', top:0, left:0, right:0, height:3, background:color, borderRadius:'14px 14px 0 0' }}/>
      <div style={{ fontSize:22, marginBottom:8 }}>{icon}</div>
      <div style={{ fontSize:26, fontWeight:700, color:C.text, fontFamily:'Space Grotesk,sans-serif', lineHeight:1 }}>{value}</div>
      <div style={{ fontSize:11, fontWeight:600, color:C.text4, marginTop:5, textTransform:'uppercase', letterSpacing:.8 }}>{label}</div>
      {sub && <div style={{ fontSize:10, color:C.text5, marginTop:2 }}>{sub}</div>}
    </div>
  );
}

/* ── Plan config ── */
const PLANS = {
  starter:      { label:'Starter',      color:C.text4,  bg:'rgba(123,139,181,.12)', price:'₹999/mo' },
  professional: { label:'Professional', color:C.blue,   bg:C.blueS,                price:'₹2,499/mo' },
  enterprise:   { label:'Enterprise',   color:C.violet, bg:C.violetS,              price:'₹4,999/mo' },
};
const planBadge = p => {
  const pl = PLANS[p] || PLANS.starter;
  return <Badge color={pl.color} bg={pl.bg}>{pl.label}</Badge>;
};

/* ══════════════════════════════════════════════════════════
   PAGE: DASHBOARD
══════════════════════════════════════════════════════════ */
function DashboardPage({ toast }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    superApi.stats().then(r => setData(r.data)).catch(e => toast(e.message,'error')).finally(() => setLoading(false));
  }, []);
  if (loading) return <div style={{ padding:40, textAlign:'center' }}><Spinner/></div>;
  if (!data)   return null;
  const { recent_tenants } = data;
  const rowStyle = { borderBottom:`1px solid ${C.border}` };
  const cellStyle = { padding:'10px 14px', color:C.text2, fontSize:13 };
  return (
    <div style={{ display:'flex', flexDirection:'column', gap:20 }}>
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(148px,1fr))', gap:12 }}>
        <StatCard icon="🏨" label="Total Clients"  value={data.total_tenants}  sub={`${data.active_tenants} active`} color={C.blue}/>
        <StatCard icon="📋" label="Orders 30d"     value={data.orders_30d}     color={C.green}/>
        <StatCard icon="💰" label="Revenue 30d"    value={`₹${(data.revenue_30d||0).toLocaleString('en-IN')}`} color={C.amber}/>
        <StatCard icon="💳" label="MRR"            value={`₹${(data.mrr||0).toLocaleString('en-IN')}`} color={C.violet}/>
        <StatCard icon="📦" label="Starter"        value={data.plan_starter}   color={C.text4}/>
        <StatCard icon="⭐" label="Professional"   value={data.plan_professional} color={C.blue}/>
        <StatCard icon="👑" label="Enterprise"     value={data.plan_enterprise} color={C.violet}/>
      </div>
      <div style={{ ...S.card, padding:0, overflow:'hidden' }}>
        <div style={{ padding:'12px 16px', background:C.surface2, borderBottom:`1px solid ${C.border}`, fontSize:10, fontWeight:700, color:C.text4, textTransform:'uppercase', letterSpacing:1.5 }}>Recent Clients</div>
        <table style={{ width:'100%', borderCollapse:'collapse' }}>
          <thead>
            <tr style={{ background:C.surface2 }}>
              {['Hotel','Plan','Status','Orders Today','Joined'].map(h => (
                <th key={h} style={{ textAlign:'left', padding:'9px 14px', color:C.text4, fontSize:10, fontWeight:700, textTransform:'uppercase', letterSpacing:.8, borderBottom:`1px solid ${C.border}` }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(recent_tenants||[]).map(t => (
              <tr key={t.id} style={rowStyle}>
                <td style={{ ...cellStyle, fontWeight:600, color:C.text }}>{t.hotel_name||t.name}</td>
                <td style={cellStyle}>{planBadge(t.plan)}</td>
                <td style={cellStyle}><Badge color={t.is_active?C.green:C.red} bg={t.is_active?C.greenS:C.redS}>{t.is_active?'Active':'Inactive'}</Badge></td>
                <td style={{ ...cellStyle, color:C.text3 }}>{t.orders_today||0}</td>
                <td style={{ ...cellStyle, color:C.text4, fontSize:11 }}>{t.created_at ? new Date(t.created_at).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'2-digit'}) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   PAGE: TENANTS
══════════════════════════════════════════════════════════ */
function TenantsPage({ toast, onSelect }) {
  const [tenants, setTenants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch]   = useState('');
  const [showNew, setShowNew] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try { const r = await superApi.tenants(); setTenants(r.data); }
    catch(e) { toast(e.message,'error'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function toggle(e, t) {
    e.stopPropagation();
    try {
      await superApi.toggleTenant(t.id);
      toast(`${t.name||t.hotel_name} ${t.is_active?'suspended':'activated'}`, t.is_active?'warn':'success');
      load();
    } catch(e) { toast(e.message,'error'); }
  }

  const shown = tenants.filter(t => {
    const q = search.toLowerCase();
    return !q || (t.name||t.hotel_name||'').toLowerCase().includes(q) || (t.email||t.admin_email||'').toLowerCase().includes(q) || (t.slug||'').toLowerCase().includes(q);
  });

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:16 }}>
      <div style={{ display:'flex', gap:10, alignItems:'center', flexWrap:'wrap' }}>
        <input style={{ ...S.input, flex:'1 1 200px', maxWidth:320 }}
          placeholder="Search clients…"
          value={search} onChange={e=>setSearch(e.target.value)}
          onFocus={e => { e.target.style.borderColor=C.blue; e.target.style.boxShadow=`0 0 0 3px ${C.blueS}`; }}
          onBlur={e  => { e.target.style.borderColor=C.border; e.target.style.boxShadow='none'; }}/>
        <button style={S.btn('primary')} onClick={()=>setShowNew(v=>!v)}>
          {showNew ? '✕ Cancel' : '+ New Client'}
        </button>
      </div>

      {showNew && <NewTenantForm toast={toast} onDone={()=>{setShowNew(false);load();}} onCancel={()=>setShowNew(false)}/>}

      {loading ? <div style={{ textAlign:'center', padding:32 }}><Spinner/></div> : (
        <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
          {shown.map(t => {
            const name = t.hotel_name || t.name;
            const email = t.admin_email || t.email;
            return (
              <div key={t.id}
                onClick={() => onSelect(t)}
                style={{ ...S.card, display:'flex', alignItems:'center', gap:16, flexWrap:'wrap', cursor:'pointer', borderLeft:`3px solid ${t.is_active?C.green:C.red}`, transition:'box-shadow .15s' }}
                onMouseEnter={e => e.currentTarget.style.boxShadow = C.shMd}
                onMouseLeave={e => e.currentTarget.style.boxShadow = C.shSm}>
                <div style={{ flex:'1 1 180px', minWidth:0 }}>
                  <div style={{ fontWeight:700, fontSize:14, color:C.blue, marginBottom:2 }}>{name}</div>
                  <div style={{ fontSize:11, color:C.text4 }}>{email}</div>
                </div>
                <div style={{ display:'flex', flexDirection:'column', gap:5, minWidth:110 }}>
                  {planBadge(t.plan)}
                  <Badge color={t.is_active?C.green:C.red} bg={t.is_active?C.greenS:C.redS}>{t.is_active?'Active':'Suspended'}</Badge>
                </div>
                <div style={{ display:'flex', gap:16, fontSize:12, minWidth:140 }}>
                  {[['Orders',t.orders_30d||0,C.blue],['Staff',t.user_count||0,C.text3]].map(([l,v,c]) => (
                    <div key={l} style={{ textAlign:'center' }}>
                      <div style={{ fontWeight:700, color:c, fontSize:16, fontFamily:'Space Grotesk,sans-serif' }}>{v}</div>
                      <div style={{ fontSize:9, color:C.text5, textTransform:'uppercase', letterSpacing:.5 }}>{l}</div>
                    </div>
                  ))}
                </div>
                <div style={{ display:'flex', gap:7 }} onClick={e => e.stopPropagation()}>
                  <button style={{ ...S.btn(t.is_active?'red':'green'), padding:'7px 14px', fontSize:11 }}
                    onClick={e => toggle(e, t)}>
                    {t.is_active ? '⏸ Suspend' : '▶ Activate'}
                  </button>
                  <button style={{ ...S.btn('ghost'), padding:'7px 14px', fontSize:11 }}
                    onClick={e => { e.stopPropagation(); onSelect(t); }}>
                    Manage →
                  </button>
                </div>
              </div>
            );
          })}
          {shown.length === 0 && <div style={{ textAlign:'center', padding:40, color:C.text4 }}>No clients found</div>}
        </div>
      )}
    </div>
  );
}

/* ── New Tenant Form ──────────────────────────────────── */
function NewTenantForm({ toast, onDone, onCancel }) {
  const [form, setForm] = useState({
    name:'', slug:'', email:'', phone:'', address:'', gst_no:'',
    plan:'starter', plan_expires_at:'',
    feature_orders:true, feature_rooms:true, feature_reports:true,
    admin_name:'', admin_email:'', admin_password:'',
  });
  const [saving, setSaving] = useState(false);
  const setF = (k,v) => setForm(p=>({...p,[k]:v}));
  const autoSlug = name => name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');

  async function submit() {
    if (!form.name||!form.slug||!form.email||!form.admin_name||!form.admin_email||!form.admin_password)
      return toast('Fill all required fields','error');
    setSaving(true);
    try { await superApi.createTenant(form); toast(`${form.name} created!`,'success'); onDone(); }
    catch(e) { toast(e.message,'error'); }
    finally { setSaving(false); }
  }

  const SectionHead = ({ children }) => (
    <div style={{ fontSize:10, color:C.blue, fontWeight:700, textTransform:'uppercase', letterSpacing:1.5, marginBottom:12, paddingBottom:8, borderBottom:`1px solid ${C.border}` }}>{children}</div>
  );

  return (
    <div style={{ ...S.card, borderColor:C.blue, borderWidth:1.5 }}>
      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'0 28px' }}>
        <div>
          <SectionHead>Hotel Details</SectionHead>
          <Inp label="Hotel Name *" value={form.name} onChange={e=>{ setF('name',e.target.value); setF('slug',autoSlug(e.target.value)); }} placeholder="Grand Palace Hotel"/>
          <Inp label="Slug * (URL identifier)" value={form.slug} onChange={e=>setF('slug',autoSlug(e.target.value))} placeholder="grand-palace"/>
          <Inp label="Contact Email *" type="email" value={form.email} onChange={e=>setF('email',e.target.value)}/>
          <Inp label="Phone" value={form.phone} onChange={e=>setF('phone',e.target.value)}/>
          <Inp label="Address" value={form.address} onChange={e=>setF('address',e.target.value)}/>
          <Inp label="GST Number" value={form.gst_no} onChange={e=>setF('gst_no',e.target.value)}/>
        </div>
        <div>
          <SectionHead>Plan & Admin</SectionHead>
          <Sel label="Subscription Plan *" value={form.plan} onChange={e=>setF('plan',e.target.value)}>
            {Object.entries(PLANS).map(([k,p]) => <option key={k} value={k}>{p.label} — {p.price}</option>)}
          </Sel>
          <Inp label="Plan Expires" type="date" value={form.plan_expires_at} onChange={e=>setF('plan_expires_at',e.target.value)}/>
          <div style={{ display:'flex', gap:5, marginBottom:14, flexWrap:'wrap' }}>
            {[[1,'1 Month'],[3,'3 Months'],[6,'6 Months'],[12,'1 Year']].map(([months,label]) => (
              <button key={months} style={{ ...S.btn('ghost'), padding:'4px 10px', fontSize:10 }}
                onClick={() => { const d=new Date(); d.setMonth(d.getMonth()+months); setF('plan_expires_at',d.toISOString().slice(0,10)); }}>{label}</button>
            ))}
          </div>
          <div style={{ marginBottom:14 }}>
            <label style={S.label}>Enabled Modules</label>
            {[['feature_orders','📋 Orders'],['feature_rooms','🏨 Rooms'],['feature_reports','📊 Reports']].map(([k,lbl]) => (
              <label key={k} style={{ display:'flex', alignItems:'center', gap:10, cursor:'pointer', marginBottom:8 }}>
                <div onClick={() => setF(k, !form[k])} style={{ width:36, height:20, borderRadius:10, transition:'all .2s', background:form[k]?C.green:'#D4DBEF', position:'relative', cursor:'pointer' }}>
                  <div style={{ position:'absolute', top:2, left:form[k]?18:2, width:16, height:16, borderRadius:'50%', background:'#fff', transition:'left .2s', boxShadow:'0 1px 3px rgba(0,0,0,.15)' }}/>
                </div>
                <span style={{ fontSize:12, color:C.text3 }}>{lbl}</span>
              </label>
            ))}
          </div>
          <div style={{ borderTop:`1px solid ${C.border}`, paddingTop:14, marginTop:4 }}>
            <div style={{ fontSize:10, color:C.blue, fontWeight:700, textTransform:'uppercase', letterSpacing:1.5, marginBottom:12 }}>Admin Login</div>
            <Inp label="Admin Name *" value={form.admin_name} onChange={e=>setF('admin_name',e.target.value)}/>
            <Inp label="Admin Email *" type="email" value={form.admin_email} onChange={e=>setF('admin_email',e.target.value)}/>
            <Inp label="Admin Password *" type="password" value={form.admin_password} onChange={e=>setF('admin_password',e.target.value)} placeholder="Min 8 characters"/>
          </div>
        </div>
      </div>
      <div style={{ display:'flex', gap:10, justifyContent:'flex-end', marginTop:12, paddingTop:12, borderTop:`1px solid ${C.border}` }}>
        <button style={S.btn('ghost')} onClick={onCancel}>Cancel</button>
        <button style={{ ...S.btn('primary'), opacity:saving?.5:1 }} onClick={submit} disabled={saving}>
          {saving ? 'Creating…' : '🏨 Create Client Account'}
        </button>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   TENANT DETAIL — with Theme Manager tab
══════════════════════════════════════════════════════════ */
function TenantDetail({ tenantId, toast, onBack }) {
  const [data,    setData]    = useState(null);
  const [users,   setUsers]   = useState([]);
  const [billing, setBilling] = useState([]);
  const [tab,     setTab]     = useState('overview');
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [showAddUser, setShowAddUser] = useState(false);
  const [showAddBill, setShowAddBill] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [td, ud, bd] = await Promise.all([
        superApi.getTenant(tenantId),
        superApi.tenantUsers(tenantId),
        superApi.billing({ tenant_id: tenantId }),
      ]);
      setData(td.data); setEditForm(td.data);
      setUsers(ud.data); setBilling(bd.data);
    } catch(e) { toast(e.message,'error'); }
    finally { setLoading(false); }
  }, [tenantId]);
  useEffect(() => { load(); }, [load]);

  async function saveEdit() {
    try {
      await superApi.updateTenant(tenantId, {
        name:editForm.name, email:editForm.email, phone:editForm.phone,
        address:editForm.address, gst_no:editForm.gst_no, plan:editForm.plan,
        plan_expires_at:editForm.plan_expires_at||null,
        feature_rooms:editForm.feature_rooms, feature_orders:editForm.feature_orders, feature_reports:editForm.feature_reports,
      });
      toast('Saved','success'); setEditing(false); load();
    } catch(e) { toast(e.message,'error'); }
  }

  async function toggle() {
    try { await superApi.toggleTenant(tenantId); toast(data.is_active?'Suspended':'Activated', data.is_active?'warn':'success'); load(); }
    catch(e) { toast(e.message,'error'); }
  }

  if (loading) return <div style={{ textAlign:'center', padding:40 }}><Spinner/></div>;
  if (!data)   return null;

  const setEF = (k,v) => setEditForm(p=>({...p,[k]:v}));
  const name = data.hotel_name || data.name;

  const TABS = [
    { k:'overview', label:'Overview' },
    { k:'users',    label:'Staff Users' },
    { k:'billing',  label:'Billing' },
    { k:'theme',    label:'🎨 Branding' },   // ← new
  ];

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:16 }}>
      {/* Header */}
      <div style={{ display:'flex', alignItems:'center', gap:14, flexWrap:'wrap' }}>
        <button style={{ ...S.btn('ghost'), padding:'7px 12px', fontSize:12 }} onClick={onBack}>← Back</button>
        <div style={{ flex:1 }}>
          <div style={{ fontSize:20, fontWeight:700, color:C.text, fontFamily:'Space Grotesk,sans-serif', display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
            {name} {planBadge(data.plan)}
            <Badge color={data.is_active?C.green:C.red} bg={data.is_active?C.greenS:C.redS}>{data.is_active?'Active':'Suspended'}</Badge>
          </div>
          <div style={{ fontSize:12, color:C.text4, marginTop:3 }}>/{data.slug} · {data.email||data.admin_email}</div>
        </div>
        <div style={{ display:'flex', gap:8 }}>
          <button style={S.btn('ghost')} onClick={() => setEditing(v=>!v)}>{editing?'✕ Cancel':'✏️ Edit'}</button>
          <button style={S.btn(data.is_active?'red':'green')} onClick={toggle}>{data.is_active?'⏸ Suspend':'▶ Activate'}</button>
        </div>
      </div>

      {/* Edit form */}
      {editing && (
        <div style={{ ...S.card, borderColor:C.blue }}>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'0 20px' }}>
            <div>
              <Inp label="Hotel Name" value={editForm.name||''} onChange={e=>setEF('name',e.target.value)}/>
              <Inp label="Email" value={editForm.email||''} onChange={e=>setEF('email',e.target.value)}/>
              <Inp label="Phone" value={editForm.phone||''} onChange={e=>setEF('phone',e.target.value)}/>
              <Inp label="GST No" value={editForm.gst_no||''} onChange={e=>setEF('gst_no',e.target.value)}/>
            </div>
            <div>
              <Sel label="Plan" value={editForm.plan} onChange={e=>setEF('plan',e.target.value)}>
                {Object.entries(PLANS).map(([k,p]) => <option key={k} value={k}>{p.label} — {p.price}</option>)}
              </Sel>
              <Inp label="Plan Expires" type="date" value={editForm.plan_expires_at?.slice(0,10)||''} onChange={e=>setEF('plan_expires_at',e.target.value)}/>
              <div style={{ display:'flex', gap:5, marginBottom:14, flexWrap:'wrap' }}>
                {[[1,'1M'],[3,'3M'],[6,'6M'],[12,'1Y']].map(([months,label]) => (
                  <button key={months} style={{ ...S.btn('ghost'), padding:'3px 8px', fontSize:10 }}
                    onClick={() => { const d=new Date(); d.setMonth(d.getMonth()+months); setEF('plan_expires_at',d.toISOString().slice(0,10)); }}>{label}</button>
                ))}
              </div>
              <div style={{ marginBottom:14 }}>
                <label style={S.label}>Modules</label>
                {[['feature_orders','📋 Orders'],['feature_rooms','🏨 Rooms'],['feature_reports','📊 Reports']].map(([k,lb]) => (
                  <label key={k} style={{ display:'flex', alignItems:'center', gap:8, marginBottom:8, cursor:'pointer' }}>
                    <div onClick={() => setEF(k,!editForm[k])} style={{ width:34, height:18, borderRadius:9, transition:'all .2s', background:editForm[k]?C.green:'#D4DBEF', position:'relative', cursor:'pointer' }}>
                      <div style={{ position:'absolute', top:2, left:editForm[k]?16:2, width:14, height:14, borderRadius:'50%', background:'#fff', transition:'left .2s' }}/>
                    </div>
                    <span style={{ fontSize:12, color:C.text3 }}>{lb}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          <div style={{ display:'flex', gap:8, justifyContent:'flex-end' }}>
            <button style={S.btn('ghost')} onClick={()=>setEditing(false)}>Cancel</button>
            <button style={S.btn('primary')} onClick={saveEdit}>💾 Save Changes</button>
          </div>
        </div>
      )}

      {/* Stats */}
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(120px,1fr))', gap:10 }}>
        {[
          ['📋','Total Orders', data.total_orders,   C.blue],
          ['📅','Orders 30d',   data.orders_30d,     C.green],
          ['💰','Revenue',      `₹${(data.total_revenue||0).toLocaleString('en-IN')}`, C.amber],
          ['🏨','Rooms',        data.room_count,     C.violet],
          ['🛏️','Occupied',    data.occupied_rooms,  C.amber],
          ['👥','Staff',        data.user_count,     C.text3],
          ['🍴','Menu Items',   data.menu_items,     C.text3],
        ].map(([icon,label,val,color]) => (
          <div key={label} style={{ ...S.card, padding:14 }}>
            <div style={{ fontSize:16, marginBottom:6 }}>{icon}</div>
            <div style={{ fontSize:20, fontWeight:700, color, fontFamily:'Space Grotesk,sans-serif', lineHeight:1 }}>{val}</div>
            <div style={{ fontSize:10, color:C.text4, marginTop:4, textTransform:'uppercase', letterSpacing:.5 }}>{label}</div>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div style={{ display:'flex', gap:2, borderBottom:`1px solid ${C.border}` }}>
        {TABS.map(({ k, label }) => (
          <button key={k} onClick={() => setTab(k)} style={{
            padding:'9px 18px', fontSize:12, fontWeight:700, fontFamily:'inherit',
            background:'none', border:'none', cursor:'pointer',
            borderBottom: tab===k ? `2px solid ${C.blue}` : '2px solid transparent',
            color: tab===k ? C.blue : C.text4,
            transition:'color .15s', marginBottom:'-1px',
          }}>{label}</button>
        ))}
      </div>

      {/* Overview */}
      {tab==='overview' && (
        <div style={S.card}>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:16, fontSize:12 }}>
            {[
              ['Hotel Name', data.hotel_name||data.name],
              ['Slug', '/'+data.slug],
              ['Email', data.email||data.admin_email],
              ['Phone', data.phone||'—'],
              ['GST', data.gst_no||'—'],
              ['Plan Expires', data.plan_expires_at ? new Date(data.plan_expires_at).toLocaleDateString('en-IN') : '—'],
              ['Joined', new Date(data.created_at).toLocaleDateString('en-IN',{day:'numeric',month:'long',year:'numeric'})],
              ['Last Updated', new Date(data.updated_at).toLocaleDateString('en-IN')],
            ].map(([k,v]) => (
              <div key={k}>
                <div style={S.label}>{k}</div>
                <div style={{ color:C.text, fontWeight:600 }}>{v}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Users */}
      {tab==='users' && (
        <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
          <div style={{ display:'flex', justifyContent:'flex-end' }}>
            <button style={S.btn('primary')} onClick={() => setShowAddUser(v=>!v)}>{showAddUser?'✕ Cancel':'+ Add Staff'}</button>
          </div>
          {showAddUser && <AddUserForm toast={toast} tenantId={tenantId} onDone={()=>{setShowAddUser(false);load();}}/>}
          <div style={{ ...S.card, padding:0, overflow:'hidden' }}>
            <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12 }}>
              <thead>
                <tr style={{ background:C.surface2 }}>
                  {['Name','Email','Role','Status','Actions'].map(h => (
                    <th key={h} style={{ textAlign:'left', padding:'9px 14px', color:C.text4, fontSize:10, fontWeight:700, textTransform:'uppercase', letterSpacing:.8, borderBottom:`1px solid ${C.border}` }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {users.map(u => <EditableUserRow key={u.id} user={u} tenantId={tenantId} toast={toast} onDone={load}/>)}
                {users.length===0 && <tr><td colSpan={5} style={{ padding:28, textAlign:'center', color:C.text4 }}>No staff yet</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Billing */}
      {tab==='billing' && (
        <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
          <div style={{ display:'flex', justifyContent:'flex-end' }}>
            <button style={S.btn('primary')} onClick={()=>setShowAddBill(v=>!v)}>{showAddBill?'✕ Cancel':'+ Add Payment'}</button>
          </div>
          {showAddBill && <AddBillingForm toast={toast} tenantId={tenantId} onDone={()=>{setShowAddBill(false);load();}}/>}
          <div style={{ ...S.card, padding:0, overflow:'hidden' }}>
            <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12 }}>
              <thead>
                <tr style={{ background:C.surface2 }}>
                  {['Plan','Period','Amount','Status','Ref','Actions'].map(h => (
                    <th key={h} style={{ textAlign:'left', padding:'9px 14px', color:C.text4, fontSize:10, fontWeight:700, textTransform:'uppercase', letterSpacing:.8, borderBottom:`1px solid ${C.border}` }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {billing.map(b => <EditableBillingRow key={b.id} record={b} toast={toast} onDone={load}/>)}
                {billing.length===0 && <tr><td colSpan={6} style={{ padding:28, textAlign:'center', color:C.text4 }}>No billing records</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 🎨 THEME MANAGER */}
      {tab==='theme' && <ThemeManager tenantId={tenantId} tenantName={name} data={data} toast={toast} onSaved={load}/>}
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   🎨 THEME MANAGER — full per-client brand control
══════════════════════════════════════════════════════════ */
const PRESETS = [
  {
    id:'cobalt', name:'Cobalt Pro', emoji:'🔵', tag:'Stripe / Linear style',
    primary:'#0057FF', primaryLt:'#3B82F6', primaryDk:'#003FBF',
    navBg:'#0A1225', accent:'#059669', pageBg:'#F0F4FF', surface:'#FFFFFF',
    topBar:'#0A1225', topBarText:'#FFFFFF',
  },
  {
    id:'slate', name:'Slate Dark', emoji:'🌑', tag:'Notion / Vercel style',
    primary:'#6366F1', primaryLt:'#818CF8', primaryDk:'#4F46E5',
    navBg:'#111827', accent:'#10B981', pageBg:'#0F172A', surface:'#1E293B',
    topBar:'#0F172A', topBarText:'#F1F5F9',
  },
  {
    id:'emerald', name:'Emerald', emoji:'💚', tag:'Shopify / Spotify style',
    primary:'#059669', primaryLt:'#10B981', primaryDk:'#047857',
    navBg:'#064E3B', accent:'#3B82F6', pageBg:'#ECFDF5', surface:'#FFFFFF',
    topBar:'#059669', topBarText:'#FFFFFF',
  },
  {
    id:'violet', name:'Violet Pulse', emoji:'💜', tag:'Stripe Radar / Figma style',
    primary:'#7C3AED', primaryLt:'#8B5CF6', primaryDk:'#6D28D9',
    navBg:'#1E1B4B', accent:'#EC4899', pageBg:'#F5F3FF', surface:'#FFFFFF',
    topBar:'#7C3AED', topBarText:'#FFFFFF',
  },
  {
    id:'solar', name:'Solar Orange', emoji:'🟠', tag:'Amazon / Cloudflare style',
    primary:'#D97706', primaryLt:'#F59E0B', primaryDk:'#B45309',
    navBg:'#1C1100', accent:'#0057FF', pageBg:'#FFFBEB', surface:'#FFFFFF',
    topBar:'#D97706', topBarText:'#FFFFFF',
  },
  {
    id:'rose', name:'Rose & Gold', emoji:'🌹', tag:'Boutique hospitality',
    primary:'#E11D48', primaryLt:'#FB7185', primaryDk:'#BE123C',
    navBg:'#1C0A0F', accent:'#D97706', pageBg:'#FFF1F2', surface:'#FFFFFF',
    topBar:'#E11D48', topBarText:'#FFFFFF',
  },
];

function ThemeManager({ tenantId, tenantName, data, toast, onSaved }) {
  const existingTheme = data?.theme || {};
  const [activePreset, setActivePreset] = useState(existingTheme.presetId || 'cobalt');
  const [subTab, setSubTab] = useState('presets');
  const [saving, setSaving] = useState(false);
  const [livePreview, setLivePreview] = useState(true);

  const defaultTheme = PRESETS[0];
  const [theme, setTheme] = useState({
    presetId:    existingTheme.presetId    || 'cobalt',
    primary:     existingTheme.primary     || defaultTheme.primary,
    primaryLt:   existingTheme.primaryLt   || defaultTheme.primaryLt,
    primaryDk:   existingTheme.primaryDk   || defaultTheme.primaryDk,
    accent:      existingTheme.accent      || defaultTheme.accent,
    navBg:       existingTheme.navBg       || defaultTheme.navBg,
    pageBg:      existingTheme.pageBg      || defaultTheme.pageBg,
    surface:     existingTheme.surface     || defaultTheme.surface,
    topBar:      existingTheme.topBar      || defaultTheme.topBar,
    topBarText:  existingTheme.topBarText  || defaultTheme.topBarText,
    brandName:   existingTheme.brandName   || tenantName || 'Hotel POS',
    brandEmoji:  existingTheme.brandEmoji  || '🏨',
    fontDisplay: existingTheme.fontDisplay || 'Space Grotesk',
    fontBody:    existingTheme.fontBody    || 'DM Sans',
    borderRadius:existingTheme.borderRadius|| '12',
    density:     existingTheme.density     || 'comfortable',
  });

  const setT = (k,v) => setTheme(p => ({...p, [k]:v}));

  function applyPreset(p) {
    setActivePreset(p.id);
    setTheme(prev => ({
      ...prev,
      presetId:   p.id,
      primary:    p.primary,
      primaryLt:  p.primaryLt,
      primaryDk:  p.primaryDk,
      accent:     p.accent,
      navBg:      p.navBg,
      pageBg:     p.pageBg,
      surface:    p.surface,
      topBar:     p.topBar,
      topBarText: p.topBarText,
    }));
  }

  async function save() {
    setSaving(true);
    try {
      await superApi.updateTenant(tenantId, { theme });
      toast(`Theme saved for ${tenantName}!`, 'success');
      onSaved?.();
    } catch(e) { toast(e.message, 'error'); }
    finally { setSaving(false); }
  }

  const ColorRow = ({ label, desc, k }) => (
    <div style={{ display:'flex', alignItems:'center', gap:12, padding:'10px 0', borderBottom:`1px solid ${C.border}` }}>
      <input type="color" value={theme[k]||'#000000'} onChange={e=>setT(k,e.target.value)}
        style={{ width:40, height:40, borderRadius:8, border:`1px solid ${C.border}`, cursor:'pointer', padding:2, background:C.surface, flexShrink:0 }}/>
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ fontSize:12, fontWeight:700, color:C.text, marginBottom:2 }}>{label}</div>
        <div style={{ fontSize:10, color:C.text4 }}>{desc}</div>
      </div>
      <input type="text" value={theme[k]||''} onChange={e=>setT(k,e.target.value)}
        style={{ ...S.input, width:96, padding:'6px 10px', fontSize:11, fontFamily:'monospace', flexShrink:0 }}
        onFocus={e=>{e.target.style.borderColor=C.blue;}} onBlur={e=>{e.target.style.borderColor=C.border;}}/>
    </div>
  );

  const FONTS = ['Space Grotesk','DM Sans','Inter','Poppins','Nunito','Raleway','Work Sans','Outfit','Manrope','Plus Jakarta Sans'];

  const cssOutput = `:root {
  --theme-primary:     ${theme.primary};
  --theme-primary-lt:  ${theme.primaryLt};
  --theme-primary-dk:  ${theme.primaryDk};
  --theme-accent:      ${theme.accent};
  --theme-nav-bg:      ${theme.navBg};
  --theme-page-bg:     ${theme.pageBg};
  --theme-surface:     ${theme.surface};
  --theme-topbar:      ${theme.topBar};
  --theme-topbar-text: ${theme.topBarText};
  --theme-brand:       '${theme.brandName}';
  --theme-radius:      ${theme.borderRadius}px;
  --theme-font-display:'${theme.fontDisplay}';
  --theme-font-body:   '${theme.fontBody}';
}`;

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:16 }}>

      {/* Header bar */}
      <div style={{ ...S.card, display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:12 }}>
        <div>
          <div style={{ fontSize:15, fontWeight:700, color:C.text, fontFamily:'Space Grotesk,sans-serif' }}>🎨 Brand & Theme Manager</div>
          <div style={{ fontSize:11, color:C.text4, marginTop:2 }}>Customize the visual identity for <strong>{tenantName}</strong></div>
        </div>
        <div style={{ display:'flex', gap:8, alignItems:'center' }}>
          <label style={{ display:'flex', alignItems:'center', gap:6, cursor:'pointer', fontSize:12, color:C.text3, fontWeight:600 }}>
            <div onClick={()=>setLivePreview(v=>!v)}
              style={{ width:36, height:20, borderRadius:10, background:livePreview?C.blue:'#D4DBEF', position:'relative', cursor:'pointer', transition:'background .2s' }}>
              <div style={{ position:'absolute', top:2, left:livePreview?18:2, width:16, height:16, borderRadius:'50%', background:'#fff', transition:'left .2s' }}/>
            </div>
            Live Preview
          </label>
          <button style={{ ...S.btn('ghost'), fontSize:11 }} onClick={()=>navigator.clipboard?.writeText(cssOutput).then(()=>toast('CSS copied!','success'))}>
            📋 Copy CSS
          </button>
          <button style={{ ...S.btn('primary'), opacity:saving?.5:1 }} onClick={save} disabled={saving}>
            {saving ? 'Saving…' : '💾 Save Theme'}
          </button>
        </div>
      </div>

      <div style={{ display:'grid', gridTemplateColumns:livePreview?'1fr 340px':'1fr', gap:16, alignItems:'start' }}>
        {/* Editor */}
        <div style={{ display:'flex', flexDirection:'column', gap:14 }}>

          {/* Sub-tabs */}
          <div style={{ display:'flex', gap:2, background:C.surface2, borderRadius:10, padding:4, border:`1px solid ${C.border}` }}>
            {[{k:'presets',icon:'✨',label:'Presets'},{k:'colors',icon:'🎨',label:'Colors'},{k:'brand',icon:'🏷️',label:'Brand'},{k:'fonts',icon:'Aa',label:'Typography'},{k:'layout',icon:'⊞',label:'Layout'}].map(t => (
              <button key={t.k} onClick={()=>setSubTab(t.k)}
                style={{ flex:1, padding:'8px 8px', borderRadius:8, fontSize:11, fontWeight:700, border:'none', fontFamily:'inherit', cursor:'pointer', transition:'all .15s', display:'flex', alignItems:'center', justifyContent:'center', gap:4,
                  background:subTab===t.k?C.surface:'transparent',
                  color:subTab===t.k?C.blue:C.text4,
                  boxShadow:subTab===t.k?C.shSm:'none',
                }}>{t.icon} {t.label}</button>
            ))}
          </div>

          {/* PRESETS */}
          {subTab==='presets' && (
            <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(200px,1fr))', gap:10 }}>
              {PRESETS.map(p => (
                <div key={p.id} onClick={()=>applyPreset(p)}
                  style={{ ...S.card, cursor:'pointer', padding:14, transition:'all .15s',
                    border:`2px solid ${activePreset===p.id?p.primary:C.border}`,
                    boxShadow:activePreset===p.id?`0 4px 20px ${p.primary}40`:C.shSm,
                    transform:activePreset===p.id?'translateY(-1px)':'none',
                  }}>
                  {/* Mini topbar preview */}
                  <div style={{ borderRadius:6, overflow:'hidden', marginBottom:10, height:44, display:'flex' }}>
                    <div style={{ width:44, background:p.navBg, display:'flex', alignItems:'center', justifyContent:'center', fontSize:14 }}>{p.emoji}</div>
                    <div style={{ flex:1, background:p.topBar, display:'flex', alignItems:'center', padding:'0 10px', gap:6 }}>
                      <div style={{ width:36, height:5, borderRadius:3, background:'rgba(255,255,255,.4)' }}/>
                      <div style={{ width:20, height:5, borderRadius:3, background:'rgba(255,255,255,.25)' }}/>
                    </div>
                  </div>
                  {/* Mini content */}
                  <div style={{ display:'flex', gap:4, marginBottom:8 }}>
                    <div style={{ flex:1, height:18, borderRadius:4, background:p.primary, opacity:.9 }}/>
                    <div style={{ flex:1, height:18, borderRadius:4, background:p.accent, opacity:.7 }}/>
                    <div style={{ flex:1, height:18, borderRadius:4, background:p.primaryLt, opacity:.5 }}/>
                  </div>
                  <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between' }}>
                    <div>
                      <div style={{ fontSize:12, fontWeight:700, color:C.text, marginBottom:1 }}>{p.name}</div>
                      <div style={{ fontSize:9, color:C.text4 }}>{p.tag}</div>
                    </div>
                    {activePreset===p.id && <div style={{ color:p.primary, fontSize:18, fontWeight:800 }}>✓</div>}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* COLORS */}
          {subTab==='colors' && (
            <div style={S.card}>
              <div style={{ fontSize:12, fontWeight:700, color:C.text, marginBottom:4 }}>Custom Colour Palette</div>
              <div style={{ fontSize:11, color:C.text4, marginBottom:16 }}>Fine-tune individual colours after choosing a preset</div>
              <ColorRow k="primary"    label="Primary Brand"       desc="Main buttons, links, active states"/>
              <ColorRow k="primaryLt"  label="Primary Light"       desc="Hover highlights, secondary actions"/>
              <ColorRow k="primaryDk"  label="Primary Dark"        desc="Pressed states, active depth"/>
              <ColorRow k="accent"     label="Accent / Success"    desc="Success states, positive highlights"/>
              <ColorRow k="navBg"      label="Sidebar Background"  desc="Navigation panel fill"/>
              <ColorRow k="topBar"     label="Topbar Background"   desc="Header bar colour"/>
              <ColorRow k="topBarText" label="Topbar Text"         desc="Header text and icons"/>
              <ColorRow k="pageBg"     label="Page Background"     desc="Main content area fill"/>
              <ColorRow k="surface"    label="Card Surface"        desc="Cards, panels, modals fill"/>
            </div>
          )}

          {/* BRAND */}
          {subTab==='brand' && (
            <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
              <div style={S.card}>
                <div style={{ fontSize:12, fontWeight:700, color:C.text, marginBottom:16 }}>Brand Identity</div>
                <div style={{ display:'grid', gridTemplateColumns:'1fr 100px', gap:12, marginBottom:16 }}>
                  <Inp label="Brand / Hotel Name" value={theme.brandName} onChange={e=>setT('brandName',e.target.value)}/>
                  <div>
                    <label style={S.label}>Icon Emoji</label>
                    <input value={theme.brandEmoji} onChange={e=>setT('brandEmoji',e.target.value)}
                      style={{ ...S.input, fontSize:22, textAlign:'center', padding:'6px' }}/>
                  </div>
                </div>

                {/* Topbar preview */}
                <div style={{ marginBottom:14 }}>
                  <label style={S.label}>Topbar Preview</label>
                  <div style={{ background:theme.topBar, borderRadius:10, padding:'10px 16px', display:'flex', alignItems:'center', gap:12 }}>
                    <div style={{ width:30, height:30, background:theme.primary, borderRadius:8, display:'flex', alignItems:'center', justifyContent:'center', fontSize:15 }}>{theme.brandEmoji}</div>
                    <span style={{ color:theme.topBarText, fontSize:14, fontWeight:700, fontFamily:theme.fontDisplay+',sans-serif' }}>{theme.brandName}</span>
                    <div style={{ marginLeft:'auto', display:'flex', gap:8 }}>
                      <div style={{ width:56, height:22, borderRadius:11, background:'rgba(255,255,255,.18)' }}/>
                      <div style={{ width:28, height:28, borderRadius:'50%', background:'rgba(255,255,255,.18)' }}/>
                    </div>
                  </div>
                </div>

                {/* Sidebar preview */}
                <div>
                  <label style={S.label}>Sidebar Preview</label>
                  <div style={{ background:theme.navBg, borderRadius:10, padding:12, display:'flex', flexDirection:'column', gap:4 }}>
                    {['📊 Dashboard','📋 Orders','🏨 Rooms','📈 Reports'].map((item,i) => (
                      <div key={item} style={{ padding:'8px 12px', borderRadius:7,
                        background:i===0?theme.primary:'transparent',
                        color:i===0?'#FFFFFF':'rgba(255,255,255,.5)',
                        fontSize:12, fontWeight:i===0?700:400,
                        display:'flex', alignItems:'center', gap:8,
                      }}>{item}</div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* FONTS */}
          {subTab==='fonts' && (
            <div style={S.card}>
              <div style={{ fontSize:12, fontWeight:700, color:C.text, marginBottom:16 }}>Typography</div>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:20 }}>
                {[['fontDisplay','Display / Heading Font','Used for titles, numbers, and key UI labels'],
                  ['fontBody','Body / UI Font','Used for all body text, labels, and paragraphs']].map(([k,label,desc]) => (
                  <div key={k}>
                    <label style={S.label}>{label}</label>
                    <div style={{ fontSize:10, color:C.text4, marginBottom:8 }}>{desc}</div>
                    <select value={theme[k]} onChange={e=>setT(k,e.target.value)}
                      style={{ ...S.input, fontFamily:theme[k]+',sans-serif' }}>
                      {FONTS.map(f => <option key={f} value={f} style={{ fontFamily:f+',sans-serif' }}>{f}</option>)}
                    </select>
                    <div style={{ marginTop:10, padding:14, background:C.surface2, borderRadius:8, border:`1px solid ${C.border}`, fontFamily:theme[k]+',sans-serif' }}>
                      {k==='fontDisplay'
                        ? <div style={{ fontSize:20, fontWeight:700, color:C.text }}>Grand Palace Hotel</div>
                        : <div style={{ fontSize:13, color:C.text3, lineHeight:1.6 }}>Orders, rooms, billing and staff — all in one place. Fast and reliable.</div>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* LAYOUT */}
          {subTab==='layout' && (
            <div style={S.card}>
              <div style={{ fontSize:12, fontWeight:700, color:C.text, marginBottom:16 }}>Layout & Density</div>
              <div style={{ marginBottom:20 }}>
                <label style={S.label}>Border Radius — {theme.borderRadius}px</label>
                <input type="range" min="0" max="24" value={theme.borderRadius} onChange={e=>setT('borderRadius',e.target.value)}
                  style={{ width:'100%', accentColor:C.blue }}/>
                <div style={{ display:'flex', justifyContent:'space-between', fontSize:10, color:C.text4, marginTop:4 }}>
                  <span>Sharp (0px)</span><span>Rounded (24px)</span>
                </div>
                <div style={{ display:'flex', gap:10, marginTop:12 }}>
                  {[0,8,12,16,24].map(r => (
                    <div key={r} onClick={()=>setT('borderRadius',String(r))}
                      style={{ flex:1, height:40, borderRadius:r, background:Number(theme.borderRadius)===r?C.primary:C.surface3,
                        border:`2px solid ${Number(theme.borderRadius)===r?C.blue:C.border}`, cursor:'pointer', transition:'all .15s' }}/>
                  ))}
                </div>
              </div>
              <div>
                <label style={S.label}>UI Density</label>
                <div style={{ display:'flex', gap:8 }}>
                  {['compact','comfortable','spacious'].map(d => (
                    <button key={d} onClick={()=>setT('density',d)}
                      style={{ flex:1, padding:'10px', borderRadius:8, border:`2px solid ${theme.density===d?C.blue:C.border}`,
                        background:theme.density===d?C.blueS:C.surface, color:theme.density===d?C.blue:C.text3,
                        fontWeight:700, fontSize:11, cursor:'pointer', fontFamily:'inherit', transition:'all .15s', textTransform:'capitalize' }}>
                      {d}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* CSS export */}
          <div style={{ background:'#0D1117', border:'1px solid #30363D', borderRadius:12, overflow:'hidden' }}>
            <div style={{ padding:'10px 16px', background:'#161B22', borderBottom:'1px solid #30363D', display:'flex', alignItems:'center', justifyContent:'space-between' }}>
              <span style={{ fontSize:11, fontWeight:700, color:'#58A6FF' }}>Generated CSS Variables</span>
              <button onClick={()=>navigator.clipboard?.writeText(cssOutput).then(()=>toast('Copied!','success'))}
                style={{ ...S.btn('ghost'), padding:'3px 10px', fontSize:10, background:'rgba(88,166,255,.1)', color:'#58A6FF', border:'1px solid rgba(88,166,255,.2)' }}>
                Copy
              </button>
            </div>
            <pre style={{ padding:16, fontSize:11, color:'#E6EDF3', lineHeight:1.7, whiteSpace:'pre-wrap', fontFamily:'monospace', margin:0 }}>{cssOutput}</pre>
          </div>
        </div>

        {/* Live Preview pane */}
        {livePreview && (
          <div style={{ position:'sticky', top:0, border:`1px solid ${C.border}`, borderRadius:14, overflow:'hidden', boxShadow:C.shMd, background:C.surface2 }}>
            <div style={{ padding:'10px 14px', background:C.surface, borderBottom:`1px solid ${C.border}`, fontSize:10, fontWeight:700, color:C.text4, textTransform:'uppercase', letterSpacing:1.5 }}>
              Live Preview
            </div>
            {/* Mini App */}
            <div style={{ fontFamily:theme.fontBody+',sans-serif', fontSize:12 }}>
              {/* Topbar */}
              <div style={{ background:theme.topBar, padding:'8px 12px', display:'flex', alignItems:'center', gap:8 }}>
                <div style={{ width:24, height:24, background:theme.primary, borderRadius:6, display:'flex', alignItems:'center', justifyContent:'center', fontSize:11, flexShrink:0 }}>{theme.brandEmoji}</div>
                <span style={{ color:theme.topBarText, fontSize:11, fontWeight:700, fontFamily:theme.fontDisplay+',sans-serif' }}>{theme.brandName}</span>
                <div style={{ marginLeft:'auto', width:44, height:18, borderRadius:9, background:'rgba(255,255,255,.18)' }}/>
              </div>
              {/* Body */}
              <div style={{ display:'flex', minHeight:320 }}>
                {/* Sidebar */}
                <div style={{ width:80, background:theme.navBg, padding:8, display:'flex', flexDirection:'column', gap:3 }}>
                  {[['📊','Dash'],['📋','Orders'],['🏨','Rooms'],['📈','Reports']].map(([icon,label],i) => (
                    <div key={label} style={{ padding:'7px 4px', borderRadius:Number(theme.borderRadius)*.5, background:i===0?theme.primary:'transparent', display:'flex', flexDirection:'column', alignItems:'center', gap:2 }}>
                      <span style={{ fontSize:13 }}>{icon}</span>
                      <span style={{ fontSize:7, color:i===0?'#fff':'rgba(255,255,255,.45)', fontWeight:i===0?700:400 }}>{label}</span>
                    </div>
                  ))}
                </div>
                {/* Content */}
                <div style={{ flex:1, background:theme.pageBg, padding:10 }}>
                  <div style={{ fontSize:11, fontWeight:700, color:theme.primary, fontFamily:theme.fontDisplay+',sans-serif', marginBottom:10 }}>Dashboard</div>
                  <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:6, marginBottom:10 }}>
                    {[['42',theme.primary,'Orders'],['₹12.4K',theme.accent,'Revenue'],['18',theme.primaryDk,'Rooms'],['8',theme.accent,'Staff']].map(([v,c,l]) => (
                      <div key={l} style={{ background:theme.surface, border:`1px solid #E2E8FF`, borderRadius:Number(theme.borderRadius)*.6, padding:'8px 10px', borderTop:`2px solid ${c}` }}>
                        <div style={{ fontSize:14, fontWeight:700, color:'#0A1225', fontFamily:theme.fontDisplay+',sans-serif' }}>{v}</div>
                        <div style={{ fontSize:8, color:'#7B8BB5', textTransform:'uppercase', letterSpacing:.5 }}>{l}</div>
                      </div>
                    ))}
                  </div>
                  <div style={{ background:theme.surface, border:`1px solid #E2E8FF`, borderRadius:Number(theme.borderRadius)*.6, padding:10 }}>
                    <div style={{ fontSize:8, fontWeight:700, color:'#7B8BB5', textTransform:'uppercase', letterSpacing:.8, marginBottom:8 }}>Recent Orders</div>
                    {['Table 4 · Butter Chicken','Room 101 · Breakfast'].map((o,i) => (
                      <div key={o} style={{ padding:'5px 0', borderBottom:i<1?`1px solid #E2E8FF`:'none', fontSize:9, color:'#4A5A82', display:'flex', justifyContent:'space-between' }}>
                        <span>{o}</span>
                        <span style={{ color:theme.primary, fontWeight:700 }}>₹{[480,320][i]}</span>
                      </div>
                    ))}
                  </div>
                  <div style={{ marginTop:10, background:theme.primary, borderRadius:Number(theme.borderRadius)*.6, padding:'7px 14px', color:'#fff', fontSize:10, fontWeight:700, display:'inline-block', boxShadow:`0 3px 12px ${theme.primary}50` }}>
                    New Order +
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Add User / Billing ─────────────────────────────────── */
function AddUserForm({ toast, tenantId, onDone }) {
  const [form, setForm] = useState({ name:'', email:'', password:'', role:'cashier' });
  const [saving, setSaving] = useState(false);
  const setF = (k,v) => setForm(p=>({...p,[k]:v}));
  async function submit() {
    if (!form.name||!form.email||!form.password) return toast('All fields required','error');
    setSaving(true);
    try { await superApi.createTenantUser(tenantId,form); toast('Staff added','success'); onDone(); }
    catch(e) { toast(e.message,'error'); }
    finally { setSaving(false); }
  }
  return (
    <div style={{ ...S.card, borderColor:C.blue }}>
      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr 1fr auto', gap:10, alignItems:'flex-end' }}>
        <Inp label="Name *" value={form.name} onChange={e=>setF('name',e.target.value)}/>
        <Inp label="Email *" type="email" value={form.email} onChange={e=>setF('email',e.target.value)}/>
        <Inp label="Password *" type="password" value={form.password} onChange={e=>setF('password',e.target.value)}/>
        <Sel label="Role" value={form.role} onChange={e=>setF('role',e.target.value)}>
          <option value="admin">Admin</option>
          <option value="manager">Manager</option>
          <option value="cashier">Cashier</option>
        </Sel>
        <button style={{ ...S.btn('primary'), marginBottom:14 }} onClick={submit} disabled={saving}>{saving?'…':'Add'}</button>
      </div>
    </div>
  );
}

function AddBillingForm({ toast, tenantId, onDone }) {
  const today = new Date().toISOString().slice(0,10);
  const next30 = new Date(Date.now()+30*86400000).toISOString().slice(0,10);
  const [form, setForm] = useState({ amount:'', plan:'starter', period_from:today, period_to:next30, status:'paid', payment_ref:'' });
  const [saving, setSaving] = useState(false);
  const setF = (k,v) => setForm(p=>({...p,[k]:v}));
  async function submit() {
    if (!form.amount) return toast('Amount required','error');
    setSaving(true);
    try { await superApi.addBilling({...form,tenant_id:tenantId,amount:parseFloat(form.amount)}); toast('Billing added','success'); onDone(); }
    catch(e) { toast(e.message,'error'); }
    finally { setSaving(false); }
  }
  return (
    <div style={{ ...S.card, borderColor:C.blue }}>
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(130px,1fr))', gap:10, alignItems:'flex-end' }}>
        <Inp label="Amount (₹) *" type="number" value={form.amount} onChange={e=>setF('amount',e.target.value)}/>
        <Sel label="Plan" value={form.plan} onChange={e=>setF('plan',e.target.value)}>
          {Object.keys(PLANS).map(k=><option key={k} value={k}>{PLANS[k].label}</option>)}
        </Sel>
        <Inp label="From" type="date" value={form.period_from} onChange={e=>setF('period_from',e.target.value)}/>
        <Inp label="To" type="date" value={form.period_to} onChange={e=>setF('period_to',e.target.value)}/>
        <Sel label="Status" value={form.status} onChange={e=>setF('status',e.target.value)}>
          <option value="paid">Paid</option><option value="pending">Pending</option><option value="failed">Failed</option>
        </Sel>
        <Inp label="Ref / Txn" value={form.payment_ref} onChange={e=>setF('payment_ref',e.target.value)}/>
        <div style={{ display:'flex', alignItems:'flex-end', marginBottom:14 }}>
          <button style={S.btn('primary')} onClick={submit} disabled={saving}>{saving?'…':'+ Add'}</button>
        </div>
      </div>
    </div>
  );
}

/* ── Billing Overview Page ──────────────────────────────── */
function BillingPage({ toast }) {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    superApi.allBilling?.().then(r=>setRecords(r.data||[])).catch(e=>toast(e.message,'error')).finally(()=>setLoading(false));
  }, []);
  return (
    <div>
      {loading ? <div style={{ padding:40, textAlign:'center' }}><Spinner/></div> : (
        <div style={{ ...S.card, padding:0, overflow:'hidden' }}>
          <table style={{ width:'100%', borderCollapse:'collapse', fontSize:13 }}>
            <thead>
              <tr style={{ background:C.surface2 }}>
                {['Hotel','Plan','Period','Amount','Status','Ref','Actions'].map(h=>(
                  <th key={h} style={{ textAlign:'left', padding:'9px 14px', color:C.text4, fontSize:10, fontWeight:700, textTransform:'uppercase', letterSpacing:.8, borderBottom:`1px solid ${C.border}` }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {records.map(b=><EditableBillingRow key={b.id} record={b} toast={toast} onDone={()=>{}}/>)}
              {records.length===0&&<tr><td colSpan={7} style={{padding:32,textAlign:'center',color:C.text4}}>No billing records</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ── Editable rows ──────────────────────────────────────── */
function EditableBillingRow({ record:b, toast, onDone }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ amount:b.amount, plan:b.plan, period_from:b.period_from?.slice(0,10), period_to:b.period_to?.slice(0,10), status:b.status, payment_ref:b.payment_ref||'' });
  const [saving, setSaving] = useState(false);
  const setF=(k,v)=>setForm(p=>({...p,[k]:v}));
  const inp={ ...S.input, padding:'5px 8px', fontSize:11 };
  async function save(){ setSaving(true); try{ await superApi.updateBilling(b.id,{...form,amount:parseFloat(form.amount)}); toast('Updated','success'); setEditing(false); onDone(); }catch(e){toast(e.message,'error');}finally{setSaving(false);} }
  const cell={ padding:'10px 14px', borderBottom:`1px solid ${C.border}` };
  if(editing) return (
    <tr>
      <td style={cell}><select style={inp} value={form.plan} onChange={e=>setF('plan',e.target.value)}>{Object.keys(PLANS).map(k=><option key={k} value={k}>{PLANS[k].label}</option>)}</select></td>
      <td style={cell}><div style={{display:'flex',gap:3}}><input style={{...inp,width:88}} type="date" value={form.period_from} onChange={e=>setF('period_from',e.target.value)}/><input style={{...inp,width:88}} type="date" value={form.period_to} onChange={e=>setF('period_to',e.target.value)}/></div></td>
      <td style={cell}><input style={{...inp,width:80}} type="number" value={form.amount} onChange={e=>setF('amount',e.target.value)}/></td>
      <td style={cell}><select style={inp} value={form.status} onChange={e=>setF('status',e.target.value)}><option value="paid">Paid</option><option value="pending">Pending</option><option value="failed">Failed</option><option value="refunded">Refunded</option></select></td>
      <td style={cell}><input style={{...inp,width:100}} value={form.payment_ref} onChange={e=>setF('payment_ref',e.target.value)} placeholder="Ref"/></td>
      <td style={cell}><div style={{display:'flex',gap:4}}><button style={{...S.btn('primary'),padding:'4px 8px',fontSize:10}} onClick={save} disabled={saving}>{saving?'…':'✓'}</button><button style={{...S.btn('ghost'),padding:'4px 8px',fontSize:10}} onClick={()=>setEditing(false)}>✕</button></div></td>
    </tr>
  );
  return (
    <tr>
      <td style={cell}>{planBadge(b.plan)}</td>
      <td style={{...cell,color:C.text4,fontSize:11}}>{new Date(b.period_from).toLocaleDateString('en-IN',{day:'numeric',month:'short'})} → {new Date(b.period_to).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'2-digit'})}</td>
      <td style={{...cell,color:C.blue,fontWeight:700}}>₹{Number(b.amount).toLocaleString('en-IN')}</td>
      <td style={cell}><Badge color={b.status==='paid'?C.green:b.status==='pending'?C.amber:C.red} bg={b.status==='paid'?C.greenS:b.status==='pending'?C.amberS:C.redS}>{b.status}</Badge></td>
      <td style={{...cell,color:C.text4,fontSize:11,fontFamily:'monospace'}}>{b.payment_ref||'—'}</td>
      <td style={cell}><button style={{...S.btn('ghost'),padding:'4px 10px',fontSize:11}} onClick={()=>setEditing(true)}>✎</button></td>
    </tr>
  );
}

function EditableUserRow({ user:u, tenantId, toast, onDone }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name:u.name, email:u.email, role:u.role, password:'' });
  const [saving, setSaving] = useState(false);
  const setF=(k,v)=>setForm(p=>({...p,[k]:v}));
  const inp={ ...S.input, padding:'5px 8px', fontSize:11 };
  async function save(){
    if(!form.name||!form.email) return toast('Name and email required','error');
    setSaving(true);
    try{ const p={name:form.name,email:form.email,role:form.role}; if(form.password) p.password=form.password; await superApi.updateTenantUser(tenantId,u.id,p); toast('Updated','success'); setEditing(false); onDone(); }
    catch(e){toast(e.message,'error');}finally{setSaving(false);}
  }
  const cell={ padding:'10px 14px', borderBottom:`1px solid ${C.border}` };
  if(editing) return (
    <tr>
      <td style={cell}><input style={inp} value={form.name} onChange={e=>setF('name',e.target.value)}/></td>
      <td style={cell}><input style={inp} type="email" value={form.email} onChange={e=>setF('email',e.target.value)}/></td>
      <td style={cell}><select style={inp} value={form.role} onChange={e=>setF('role',e.target.value)}><option value="admin">Admin</option><option value="manager">Manager</option><option value="cashier">Cashier</option></select></td>
      <td style={cell}/>
      <td style={cell}><div style={{display:'flex',gap:5,alignItems:'center'}}><input style={{...inp,width:120}} type="password" value={form.password} onChange={e=>setF('password',e.target.value)} placeholder="New password"/><button style={{...S.btn('primary'),padding:'4px 8px',fontSize:10}} onClick={save} disabled={saving}>{saving?'…':'✓'}</button><button style={{...S.btn('ghost'),padding:'4px 8px',fontSize:10}} onClick={()=>setEditing(false)}>✕</button></div></td>
    </tr>
  );
  return (
    <tr>
      <td style={{...cell,fontWeight:600,color:C.text}}>{u.name}</td>
      <td style={{...cell,color:C.text4}}>{u.email}</td>
      <td style={cell}><Badge color={u.role==='admin'?C.blue:u.role==='manager'?C.violet:C.text4} bg={u.role==='admin'?C.blueS:u.role==='manager'?C.violetS:'rgba(123,139,181,.1)'}>{u.role}</Badge></td>
      <td style={cell}><Badge color={u.is_active?C.green:C.red} bg={u.is_active?C.greenS:C.redS}>{u.is_active?'Active':'Disabled'}</Badge></td>
      <td style={cell}><button style={{...S.btn('ghost'),padding:'4px 10px',fontSize:11}} onClick={()=>setEditing(true)}>✎ Edit</button></td>
    </tr>
  );
}

/* ══════════════════════════════════════════════════════════
   LOGIN — Super Admin
══════════════════════════════════════════════════════════ */
function LoginPage() {
  const { login } = useSuperAuth();
  const [email, setEmail] = useState('');
  const [pass, setPass]   = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState('');

  async function submit(e) {
    e.preventDefault();
    setLoading(true); setError('');
    try { await login(email, pass); }
    catch(err) { setError(err.message||'Login failed'); }
    finally { setLoading(false); }
  }

  const inp = (extra={}) => ({
    ...S.input, background:'rgba(255,255,255,.07)', border:'1.5px solid rgba(255,255,255,.12)', color:'#fff',
    '::placeholder':{ color:'rgba(255,255,255,.3)' }, ...extra,
  });

  return (
    <div style={{ minHeight:'100vh', background:C.navy, display:'flex', alignItems:'center', justifyContent:'center', padding:20, fontFamily:'DM Sans,sans-serif',
      backgroundImage:'radial-gradient(ellipse 60% 50% at 25% 30%, rgba(0,87,255,.22) 0%, transparent 60%), radial-gradient(circle, rgba(255,255,255,.04) 1px, transparent 1px)',
      backgroundSize:'100% 100%, 28px 28px',
    }}>
      <div style={{ width:'100%', maxWidth:380, animation:'saIn .5s ease' }}>
        <div style={{ textAlign:'center', marginBottom:36 }}>
          <div style={{ width:56, height:56, background:C.blue, borderRadius:16, display:'flex', alignItems:'center', justifyContent:'center', fontSize:26, margin:'0 auto 18px', boxShadow:C.shBlueLg }}>⚙️</div>
          <div style={{ fontSize:24, fontWeight:700, color:'#fff', fontFamily:'Space Grotesk,sans-serif' }}>Super Admin</div>
          <div style={{ fontSize:12, color:'rgba(255,255,255,.4)', marginTop:4 }}>Platform Control Center</div>
        </div>
        <div style={{ background:'rgba(255,255,255,.05)', border:'1px solid rgba(255,255,255,.09)', borderRadius:16, padding:28 }}>
          <form onSubmit={submit}>
            <div style={{ marginBottom:14 }}>
              <label style={{ display:'block', fontSize:10, fontWeight:700, color:'rgba(255,255,255,.4)', textTransform:'uppercase', letterSpacing:1.5, marginBottom:6 }}>Email</label>
              <input value={email} onChange={e=>setEmail(e.target.value)} type="email" placeholder="super@suvidhaSetu.in" style={inp()}
                onFocus={e=>e.target.style.borderColor=C.blue} onBlur={e=>e.target.style.borderColor='rgba(255,255,255,.12)'}/>
            </div>
            <div style={{ marginBottom:20 }}>
              <label style={{ display:'block', fontSize:10, fontWeight:700, color:'rgba(255,255,255,.4)', textTransform:'uppercase', letterSpacing:1.5, marginBottom:6 }}>Password</label>
              <input value={pass} onChange={e=>setPass(e.target.value)} type="password" placeholder="••••••••" style={inp()}
                onFocus={e=>e.target.style.borderColor=C.blue} onBlur={e=>e.target.style.borderColor='rgba(255,255,255,.12)'}/>
            </div>
            {error && (
              <div style={{ background:'rgba(220,38,38,.12)', border:'1px solid rgba(220,38,38,.25)', borderRadius:8, padding:'8px 12px', marginBottom:14, color:'#FCA5A5', fontSize:12 }}>⚠️ {error}</div>
            )}
            <button type="submit" disabled={loading}
              style={{ width:'100%', padding:12, background:C.blue, color:'#fff', border:'none', borderRadius:9, fontSize:14, fontWeight:700, cursor:'pointer', fontFamily:'inherit', boxShadow:C.shBlueLg, opacity:loading?.6:1, transition:'opacity .15s' }}>
              {loading ? 'Signing in…' : 'Sign In →'}
            </button>
          </form>

          {/* Quick Demo button */}
          <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px dashed rgba(255,255,255,.15)', textAlign: 'center' }}>
            <button type="button"
              onClick={async () => {
                setEmail('super@hotel.com');
                setPass('SuperAdmin@123');
                setError('');
                setLoading(true);
                try {
                  await login('super@hotel.com', 'SuperAdmin@123');
                } catch(err) {
                  setError(err.message || 'Login failed');
                } finally { setLoading(false); }
              }}
              style={{
                width: '100%', padding: '9px 12px', background: 'rgba(0,87,255,.20)',
                border: '1px solid rgba(0,87,255,.40)', borderRadius: 8,
                color: '#5B9BFF', fontSize: 12, fontWeight: 700, cursor: 'pointer',
                fontFamily: 'inherit', transition: 'all 0.2s ease'
              }}
              onMouseOver={e=>e.currentTarget.style.background='rgba(0,87,255,.35)'}
              onMouseOut={e=>e.currentTarget.style.background='rgba(0,87,255,.20)'}
            >
              ⚡ 1-Click Super Admin Demo Login
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}


/* ══════════════════════════════════════════════════════════
   SUPER ADMIN AI PAGE
══════════════════════════════════════════════════════════ */
const SUPER_AI_CHIPS = [
  'Platform summary today','How many active hotels?',
  'Top 10 hotels by revenue this month','Plans expiring in 30 days',
  'Total orders across all hotels today','Billing overview',
  'New signups this month','Which plan do most hotels use?',
  'Suspended accounts','Revenue all hotels this week',
  'Total users across platform','Tenant growth trend',
];

const SUPER_WELCOME = `Hello! 👋 I'm your **Platform AI Assistant**.\n\nAsk me anything in plain English:\n\n• *"How many hotels are active?"*\n• *"Top 5 hotels by revenue this month"*\n• *"Plans expiring soon"*\n• *"Total orders today across all hotels"*\n• *"Billing overview"*\n\nType **help** to see everything I can do!`;

function renderSuperAIMsg(content) {
  return content.split('\n').map((line, i) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g).map((p, j) =>
      p.startsWith('**') && p.endsWith('**')
        ? <strong key={j} style={{ color:C.blueUlt }}>{p.slice(2,-2)}</strong>
        : p.replace(/\*([^*]+)\*/g,'$1')
    );
    if (line.startsWith('• ')||line.startsWith('* ')||line.startsWith('- ')) {
      return <div key={i} style={{ display:'flex',gap:8,marginBottom:3 }}><span style={{ color:C.blueUlt,flexShrink:0 }}>•</span><span>{parts.map((p,j)=>typeof p==='string'?p.replace(/^[•*\-]\s*/,''):p)}</span></div>;
    }
    if (line==='') return <div key={i} style={{ height:5 }}/>;
    return <div key={i} style={{ marginBottom:2 }}>{parts}</div>;
  });
}

function SuperAIPage() {
  const [messages,setMessages] = useState([{ role:'assistant', content:SUPER_WELCOME, ts:new Date() }]);
  const [input,   setInput]    = useState('');
  const [loading, setLoading]  = useState(false);
  const bottomRef = useRef(null);
  const inputRef  = useRef(null);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior:'smooth' }); }, [messages]);

  async function send(text) {
    const q = (text||input).trim();
    if (!q||loading) return;
    setInput('');
    setMessages(p => [...p, { role:'user', content:q, ts:new Date() }]);
    setLoading(true);
    try {
      const r = await superApi.aiChat(q);
      setMessages(p => [...p, { role:'assistant', content:r.data?.reply||'No response.', ts:new Date() }]);
    } catch(e) {
      setMessages(p => [...p, { role:'assistant', content:`❌ Error: ${e.message}`, ts:new Date() }]);
    } finally {
      setLoading(false);
      setTimeout(()=>inputRef.current?.focus(),100);
    }
  }

  const fmtTime = d => d.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});

  return (
    <div style={{ display:'flex', flexDirection:'column', height:'calc(100vh - 150px)', maxWidth:820, margin:'0 auto' }}>
      {/* Quick chips */}
      <div style={{ display:'flex', gap:6, flexWrap:'wrap', marginBottom:12 }}>
        {SUPER_AI_CHIPS.map(c => (
          <button key={c} onClick={()=>send(c)} style={{
            padding:'4px 11px', borderRadius:99, fontSize:11, fontWeight:600,
            background:'rgba(0,87,255,.08)', color:C.blue,
            border:'1px solid rgba(0,87,255,.18)', cursor:'pointer',
            fontFamily:'inherit', whiteSpace:'nowrap',
          }}>
            {c}
          </button>
        ))}
      </div>

      {/* Messages */}
      <div style={{ flex:1, overflowY:'auto', borderRadius:14, border:`1px solid ${C.border}`, background:C.surface, padding:'16px 18px', display:'flex', flexDirection:'column', gap:14 }}>
        {messages.map((m,i) => (
          <div key={i} style={{ display:'flex', flexDirection:'column', alignItems:m.role==='user'?'flex-end':'flex-start' }}>
            <div style={{ display:'flex', alignItems:'center', gap:6, marginBottom:4, flexDirection:m.role==='user'?'row-reverse':'row' }}>
              <div style={{ width:26, height:26, borderRadius:'50%', flexShrink:0, background:m.role==='user'?C.blue:'rgba(0,87,255,.10)', display:'flex', alignItems:'center', justifyContent:'center', fontSize:12, color:m.role==='user'?'#fff':C.blue, fontWeight:700 }}>
                {m.role==='user'?'SA':'🤖'}
              </div>
              <span style={{ fontSize:9, color:C.text4 }}>{fmtTime(m.ts)}</span>
            </div>
            <div style={{ maxWidth:'88%', padding:'10px 14px', borderRadius:m.role==='user'?'14px 14px 4px 14px':'14px 14px 14px 4px', background:m.role==='user'?C.blue:C.surface2, color:m.role==='user'?'#fff':C.text, fontSize:12, lineHeight:1.65, border:m.role==='user'?'none':`1px solid ${C.border}`, boxShadow:C.shSm }}>
              {m.role==='assistant' ? renderSuperAIMsg(m.content) : m.content}
            </div>
          </div>
        ))}
        {loading && (
          <div style={{ display:'flex', alignItems:'center', gap:8 }}>
            <div style={{ width:26, height:26, borderRadius:'50%', background:'rgba(0,87,255,.10)', display:'flex', alignItems:'center', justifyContent:'center', fontSize:12 }}>🤖</div>
            <div style={{ padding:'10px 14px', borderRadius:'14px 14px 14px 4px', background:C.surface2, border:`1px solid ${C.border}`, display:'flex', gap:5 }}>
              {[0,1,2].map(d=><div key={d} style={{ width:7,height:7,borderRadius:'50%',background:C.blueUlt,animation:'saIn .6s ease infinite alternate',animationDelay:`${d*0.2}s` }}/>)}
            </div>
          </div>
        )}
        <div ref={bottomRef}/>
      </div>

      {/* Input */}
      <div style={{ display:'flex', gap:8, marginTop:10 }}>
        <input ref={inputRef} value={input} onChange={e=>setInput(e.target.value)}
          onKeyDown={e=>e.key==='Enter'&&!e.shiftKey&&send()}
          placeholder='"top hotels by revenue", "expiring plans", "billing overview", "how many hotels"…'
          style={{ flex:1, padding:'11px 16px', borderRadius:10, fontSize:13, background:C.surface, border:`1.5px solid ${C.border}`, color:C.text, fontFamily:'DM Sans,sans-serif', outline:'none' }}
          disabled={loading}
        />
        <button onClick={()=>send()} disabled={loading||!input.trim()} style={{ ...S.btn('primary'), padding:'11px 20px', borderRadius:10, fontSize:13, opacity:loading||!input.trim()?.55:1 }}>
          {loading?'…':'↑ Send'}
        </button>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   SHELL
══════════════════════════════════════════════════════════ */
function Shell() {
  const { admin, logout } = useSuperAuth();
  const { toast, toasts } = useToast();
  const [page,  setPage]  = useState('dashboard');
  const [selId, setSelId] = useState(null);
  const [selTenant, setSelTenant] = useState(null);

  const NAV = [
    { k:'dashboard', icon:'⚡', label:'Dashboard' },
    { k:'tenants',   icon:'🏨', label:'Clients' },
    { k:'billing',   icon:'💳', label:'Billing' },
    { k:'ai',        icon:'🤖', label:'AI Assistant' },
  ];

  function handleSelect(t) { setSelId(t.id); setSelTenant(t); setPage('tenant-detail'); }
  function handleBack()    { setSelId(null); setSelTenant(null); setPage('tenants'); }

  const isActive = k => page===k || (page==='tenant-detail' && k==='tenants');

  const PAGE_LABEL = {
    dashboard:      ['⚡ Dashboard',         'Platform-wide overview'],
    tenants:        ['🏨 Client Management', 'All hotel clients'],
    'tenant-detail':['🏨 Client Detail',     `Manage ${selTenant?.hotel_name||selTenant?.name||''}`],
    billing:        ['💳 Billing',           'All subscription records'],
    ai:             ['🤖 AI Assistant',      'Ask anything about your platform in plain English'],
  };

  return (
    <div style={{ minHeight:'100vh', background:C.bg, fontFamily:'DM Sans,sans-serif', display:'flex', flexDirection:'column', overflow:'hidden' }}>
      <Toasts toasts={toasts}/>

      {/* Topbar */}
      <div style={{ height:56, background:C.navy, display:'flex', alignItems:'center', padding:'0 24px', gap:0, flexShrink:0, boxShadow:'0 1px 0 rgba(255,255,255,.04), 0 2px 12px rgba(0,14,60,.2)' }}>
        {/* Logo */}
        <div style={{ display:'flex', alignItems:'center', gap:10, marginRight:36 }}>
          <div style={{ width:32, height:32, background:C.blue, borderRadius:9, display:'flex', alignItems:'center', justifyContent:'center', fontSize:16, boxShadow:C.shBlue }}>⚙️</div>
          <div>
            <div style={{ fontSize:13, fontWeight:700, color:'#fff', fontFamily:'Space Grotesk,sans-serif', lineHeight:1 }}>Super Admin</div>
            <div style={{ fontSize:8, color:'rgba(255,255,255,.35)', textTransform:'uppercase', letterSpacing:2, marginTop:1 }}>Platform Control</div>
          </div>
        </div>

        {/* Nav */}
        {NAV.map(n => (
          <button key={n.k} onClick={() => { setPage(n.k); setSelId(null); }}
            style={{ padding:'8px 14px', borderRadius:8, fontSize:12, fontWeight:600, border:'none', fontFamily:'inherit', cursor:'pointer', transition:'all .15s', marginRight:2,
              background: isActive(n.k) ? 'rgba(255,255,255,.10)' : 'transparent',
              color:      isActive(n.k) ? '#fff' : 'rgba(255,255,255,.45)',
            }}>
            {n.icon} {n.label}
          </button>
        ))}

        {/* Right */}
        <div style={{ marginLeft:'auto', display:'flex', alignItems:'center', gap:12 }}>
          <div>
            <div style={{ fontSize:12, fontWeight:600, color:'#fff' }}>{admin?.name}</div>
            <div style={{ fontSize:9, color:'rgba(255,255,255,.35)', textTransform:'uppercase', letterSpacing:1 }}>Super Admin</div>
          </div>
          <button onClick={logout} style={{ padding:'7px 14px', borderRadius:8, fontSize:11, fontWeight:600, border:'1px solid rgba(255,255,255,.12)', background:'rgba(255,255,255,.07)', color:'rgba(255,255,255,.65)', fontFamily:'inherit', cursor:'pointer', transition:'all .15s' }}>
            Sign Out
          </button>
        </div>
      </div>

      {/* Content */}
      <div style={{ flex:1, overflowY:'auto', padding:'28px 32px', maxWidth:1440, width:'100%', margin:'0 auto' }}>
        {/* Page header */}
        <div style={{ marginBottom:20 }}>
          {page==='tenant-detail' && (
            <button onClick={handleBack} style={{ ...S.btn('ghost'), padding:'5px 12px', fontSize:11, marginBottom:10 }}>← Back to Clients</button>
          )}
          <div style={{ fontSize:22, fontWeight:700, color:C.text, fontFamily:'Space Grotesk,sans-serif' }}>{(PAGE_LABEL[page]||['—',''])[0]}</div>
          <div style={{ fontSize:12, color:C.text4, marginTop:2 }}>{(PAGE_LABEL[page]||['',''])[1]}</div>
        </div>

        {page==='dashboard'     && <DashboardPage toast={toast}/>}
        {page==='tenants'       && <TenantsPage   toast={toast} onSelect={handleSelect}/>}
        {page==='tenant-detail' && <TenantDetail  toast={toast} tenantId={selId} onBack={handleBack}/>}
        {page==='billing'       && <BillingPage   toast={toast}/>}
        {page==='ai'            && <SuperAIPage   toast={toast}/>}
      </div>

      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&family=DM+Sans:wght@400;500;600;700&display=swap');
        *{box-sizing:border-box;margin:0;padding:0;}
        @keyframes saSpin{to{transform:rotate(360deg)}}
        @keyframes saIn{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
        ::-webkit-scrollbar{width:5px;height:5px;}
        ::-webkit-scrollbar-track{background:transparent;}
        ::-webkit-scrollbar-thumb{background:#D4DBEF;border-radius:3px;}
        ::-webkit-scrollbar-thumb:hover{background:#B4BFDC;}
        select option{background:#fff;color:#0A1225;}
        input[type=range]{appearance:none;height:4px;background:#E2E8FF;border-radius:2px;outline:none;}
        input[type=range]::-webkit-slider-thumb{appearance:none;width:18px;height:18px;border-radius:50%;background:#0057FF;cursor:pointer;box-shadow:0 2px 8px rgba(0,87,255,.35);}
      `}</style>
    </div>
  );
}

/* ── Root ───────────────────────────────────────────────── */
export default function SuperAdminApp() {
  return <SuperAuthProvider><SuperAdminRoot/></SuperAuthProvider>;
}
function SuperAdminRoot() {
  const { admin, loading } = useSuperAuth();
  if (loading) return (
    <div style={{ minHeight:'100vh', background:'#0A1225', display:'flex', alignItems:'center', justifyContent:'center' }}>
      <Spinner size={32}/>
    </div>
  );
  return admin ? <Shell/> : <LoginPage/>;
}