import { useState, useEffect, useCallback } from 'react';
import { SuperAuthProvider, useSuperAuth } from '../../context/SuperAuthContext';
import { superApi } from '../../utils/superApi';

/* ── Tiny toast ─────────────────────────────────────────── */
function useToast() {
  const [toasts, setToasts] = useState([]);
  const push = (msg, type='info') => {
    const id = Date.now();
    setToasts(p => [...p, { id, msg, type }]);
    setTimeout(() => setToasts(p => p.filter(t => t.id !== id)), 3500);
  };
  return { toasts, toast: push };
}

function Toasts({ toasts }) {
  const colors = { success:'#4caf82', error:'#e05555', info:'#5b9cf6', warn:'#e0a030' };
  return (
    <div style={{ position:'fixed', top:16, right:16, zIndex:9999, display:'flex', flexDirection:'column', gap:8 }}>
      {toasts.map(t => (
        <div key={t.id} style={{
          padding:'10px 16px', borderRadius:10, fontSize:13, fontWeight:600,
          background:'#1a1612', border:`1px solid ${colors[t.type]||colors.info}40`,
          color: colors[t.type]||colors.info, boxShadow:'0 4px 20px rgba(0,0,0,.5)',
          animation:'slideIn .2s ease',
        }}>{t.msg}</div>
      ))}
    </div>
  );
}

/* ── Shared UI primitives ───────────────────────────────── */
const S = {
  card: { background:'rgba(28,24,18,.95)', border:'1px solid rgba(255,248,230,.07)',
    borderRadius:14, padding:20 },
  label: { fontSize:10, fontWeight:700, color:'#6b5c44', textTransform:'uppercase', letterSpacing:1, marginBottom:5, display:'block' },
  input: {
    width:'100%', padding:'9px 12px', borderRadius:9, fontSize:13,
    background:'rgba(36,30,22,1)', border:'1px solid rgba(255,248,230,.08)',
    color:'#f5ede0', fontFamily:'inherit', outline:'none',
  },
  btn: (variant='gold') => ({
    padding:'9px 18px', borderRadius:9, fontSize:12, fontWeight:700,
    fontFamily:'inherit', cursor:'pointer', border:'none', transition:'all .15s',
    ...(variant==='gold' ? { background:'#c9933a', color:'#1a0e00' } :
        variant==='red'  ? { background:'rgba(224,85,85,.15)', color:'#e05555', border:'1px solid rgba(224,85,85,.3)' } :
        variant==='green'? { background:'rgba(76,175,130,.15)', color:'#4caf82', border:'1px solid rgba(76,175,130,.3)' } :
        { background:'rgba(255,248,230,.06)', color:'#a89070', border:'1px solid rgba(255,248,230,.08)' }),
  }),
};

function Inp({ label, ...props }) {
  return (
    <div style={{ marginBottom:14 }}>
      {label && <label style={S.label}>{label}</label>}
      <input style={S.input} {...props}
        onFocus={e=>e.target.style.borderColor='rgba(201,147,58,.5)'}
        onBlur={e=>e.target.style.borderColor='rgba(255,248,230,.08)'}/>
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

function Badge({ color='#6b5c44', bg='rgba(107,92,68,.15)', children }) {
  return (
    <span style={{ background:bg, color, fontSize:9, fontWeight:800, padding:'2px 8px',
      borderRadius:99, textTransform:'uppercase', letterSpacing:.5 }}>{children}</span>
  );
}

function Spinner() {
  return <div style={{ width:22, height:22, borderRadius:'50%', border:'2px solid rgba(201,147,58,.2)',
    borderTopColor:'#c9933a', animation:'spin .8s linear infinite', margin:'0 auto' }}/>;
}

function StatCard({ icon, label, value, sub, color='#e8b860' }) {
  return (
    <div style={{ ...S.card, display:'flex', flexDirection:'column', gap:8 }}>
      <div style={{ fontSize:22 }}>{icon}</div>
      <div style={{ fontSize:28, fontWeight:900, color, fontFamily:'serif' }}>{value}</div>
      <div style={{ fontSize:12, fontWeight:700, color:'#f5ede0' }}>{label}</div>
      {sub && <div style={{ fontSize:10, color:'#6b5c44' }}>{sub}</div>}
    </div>
  );
}

/* ── Plan config ────────────────────────────────────────── */
const PLANS = {
  starter:      { label:'Starter',      color:'#a89070', bg:'rgba(168,144,112,.15)', price:'₹999/mo' },
  professional: { label:'Professional', color:'#5b9cf6', bg:'rgba(91,156,246,.15)',  price:'₹2,499/mo' },
  enterprise:   { label:'Enterprise',   color:'#c9933a', bg:'rgba(201,147,58,.15)',  price:'₹4,999/mo' },
};
const planBadge = p => {
  const pl = PLANS[p] || PLANS.starter;
  return <Badge color={pl.color} bg={pl.bg}>{pl.label}</Badge>;
};

/* ══════════════════════════════════════════════════════════
   PAGES
══════════════════════════════════════════════════════════ */

/* ── Dashboard ──────────────────────────────────────────── */
function DashboardPage({ toast }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    superApi.stats()
      .then(r => setData(r.data))
      .catch(e => toast(e.message, 'error'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div style={{ padding:40, textAlign:'center' }}><Spinner/></div>;
  if (!data)   return null;
  const stats = data;
const { recent_tenants } = data;

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:20 }}>
      {/* KPI row */}
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(160px,1fr))', gap:12 }}>
        <StatCard icon="🏨" label="Total Clients"  value={stats.total_tenants}  sub={`${stats.active_tenants} active`}/>
        <StatCard icon="📋" label="Orders (30d)"   value={stats.orders_30d}     color="#4caf82"/>
        <StatCard icon="💰" label="Revenue (30d)"  value={`₹${(stats.revenue_30d||0).toLocaleString('en-IN')}`} color="#e8b860"/>
        <StatCard icon="💳" label="MRR Collected"  value={`₹${(stats.mrr||0).toLocaleString('en-IN')}`} color="#5b9cf6"/>
        <StatCard icon="🟢" label="Starter"        value={stats.plan_starter}   color="#a89070"/>
        <StatCard icon="⭐" label="Professional"   value={stats.plan_professional} color="#5b9cf6"/>
        <StatCard icon="👑" label="Enterprise"     value={stats.plan_enterprise} color="#c9933a"/>
      </div>

      {/* Recent clients */}
      <div style={S.card}>
        <div style={{ fontSize:12, fontWeight:700, color:'#a89070', marginBottom:14,
          textTransform:'uppercase', letterSpacing:1 }}>Recent Clients</div>
        <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12 }}>
          <thead>
            <tr style={{ borderBottom:'1px solid rgba(255,248,230,.07)' }}>
              {['Hotel','Plan','Status','Orders Today','Joined'].map(h=>(
                <th key={h} style={{ textAlign:'left', padding:'6px 8px', color:'#6b5c44',
                  fontSize:9, fontWeight:700, textTransform:'uppercase', letterSpacing:.5 }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {recent_tenants.map(t => (
              <tr key={t.id} style={{ borderBottom:'1px solid rgba(255,248,230,.04)' }}>
                <td style={{ padding:'8px 8px', color:'#f5ede0', fontWeight:600 }}>{t.name}</td>
                <td style={{ padding:'8px 8px' }}>{planBadge(t.plan)}</td>
                <td style={{ padding:'8px 8px' }}>
                  <Badge color={t.is_active?'#4caf82':'#e05555'}
                    bg={t.is_active?'rgba(76,175,130,.12)':'rgba(224,85,85,.12)'}>
                    {t.is_active?'Active':'Suspended'}
                  </Badge>
                </td>
                <td style={{ padding:'8px 8px', color:'#e8b860', fontWeight:700 }}>{t.orders_today}</td>
                <td style={{ padding:'8px 8px', color:'#6b5c44', fontSize:10 }}>
                  {new Date(t.created_at).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'2-digit'})}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ── Tenants List ───────────────────────────────────────── */
function TenantsPage({ toast, onSelect }) {
  const [tenants, setTenants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search,  setSearch]  = useState('');
  const [showNew, setShowNew] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try { const r = await superApi.tenants(); setTenants(r.data); }
    catch(e) { toast(e.message,'error'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function toggle(t) {
    try {
      await superApi.toggleTenant(t.id);
      toast(`${t.name} ${t.is_active?'suspended':'activated'}`, t.is_active?'warn':'success');
      load();
    } catch(e) { toast(e.message,'error'); }
  }

  const shown = tenants.filter(t =>
    !search || t.name.toLowerCase().includes(search.toLowerCase()) ||
    t.email.toLowerCase().includes(search.toLowerCase()) ||
    t.slug.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:16 }}>
      {/* Toolbar */}
      <div style={{ display:'flex', gap:10, alignItems:'center', flexWrap:'wrap' }}>
        <input style={{ ...S.input, flex:'1 1 200px', maxWidth:320 }}
          placeholder="Search by name, email, slug…"
          value={search} onChange={e=>setSearch(e.target.value)}/>
        <button style={S.btn('gold')} onClick={()=>setShowNew(true)}>+ New Client</button>
      </div>

      {/* New tenant form */}
      {showNew && (
        <NewTenantForm toast={toast} onDone={()=>{setShowNew(false);load();}} onCancel={()=>setShowNew(false)}/>
      )}

      {/* Table */}
      {loading ? <div style={{textAlign:'center',padding:32}}><Spinner/></div> : (
        <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
          {shown.map(t => (
            <div key={t.id} style={{
              ...S.card, display:'flex', alignItems:'center', gap:16, flexWrap:'wrap',
              borderLeft: `3px solid ${t.is_active?'#4caf82':'#e05555'}`,
              cursor:'pointer', transition:'background .15s',
            }}
            onClick={()=>onSelect(t)}
            onMouseEnter={e=>e.currentTarget.style.background='rgba(36,30,22,1)'}
            onMouseLeave={e=>e.currentTarget.style.background='rgba(28,24,18,.95)'}
            >
              {/* Identity */}
              <div style={{ flex:'1 1 180px', minWidth:0 }}>
                <div onClick={()=>onSelect(t)} style={{ fontWeight:800, fontSize:14, color:'#e8b860',
                  marginBottom:2, cursor:'pointer', textDecoration:'underline',
                  textDecorationStyle:'dotted', textDecorationColor:'rgba(232,184,96,.4)' }}>
                  {t.name}
                </div>
                <div style={{ fontSize:10, color:'#6b5c44', fontFamily:'monospace' }}>/{t.slug}</div>
                <div style={{ fontSize:11, color:'#a89070', marginTop:2 }}>{t.email}</div>
              </div>

              {/* Plan + status */}
              <div style={{ display:'flex', flexDirection:'column', gap:5, alignItems:'flex-start', minWidth:110 }}>
                {planBadge(t.plan)}
                <Badge color={t.is_active?'#4caf82':'#e05555'}
                  bg={t.is_active?'rgba(76,175,130,.12)':'rgba(224,85,85,.12)'}>
                  {t.is_active?'Active':'Suspended'}
                </Badge>
              </div>

              {/* Features */}
              <div style={{ display:'flex', gap:5, minWidth:120 }}>
                {[['📋','Orders',t.feature_orders],['🏨','Rooms',t.feature_rooms],['📊','Reports',t.feature_reports]].map(([icon,name,on])=>(
                  <div key={name} title={`${name}: ${on?'ON':'OFF'}`} style={{
                    fontSize:11, padding:'3px 6px', borderRadius:6,
                    background: on?'rgba(76,175,130,.12)':'rgba(255,255,255,.04)',
                    color: on?'#4caf82':'#6b5c44',
                    border:`1px solid ${on?'rgba(76,175,130,.2)':'rgba(255,255,255,.06)'}`,
                  }}>{icon}</div>
                ))}
              </div>

              {/* Stats */}
              <div style={{ display:'flex', gap:18, minWidth:160, fontSize:12 }}>
                <div style={{ textAlign:'center' }}>
                  <div style={{ fontWeight:800, color:'#e8b860' }}>{t.orders_30d}</div>
                  <div style={{ fontSize:9, color:'#6b5c44' }}>Orders/30d</div>
                </div>
                <div style={{ textAlign:'center' }}>
                  <div style={{ fontWeight:800, color:'#4caf82' }}>{t.occupied_rooms||0}</div>
                  <div style={{ fontSize:9, color:'#6b5c44' }}>Occupied</div>
                </div>
                <div style={{ textAlign:'center' }}>
                  <div style={{ fontWeight:800, color:'#a89070' }}>{t.user_count}</div>
                  <div style={{ fontSize:9, color:'#6b5c44' }}>Staff</div>
                </div>
              </div>

              {/* Actions */}
              <div style={{ display:'flex', gap:7 }} onClick={e=>e.stopPropagation()}>
                <button style={{ ...S.btn(t.is_active?'red':'green'), padding:'7px 12px', fontSize:11 }}
                  onClick={()=>toggle(t)}>
                  {t.is_active ? '⏸ Suspend' : '▶ Activate'}
                </button>
              </div>
            </div>
          ))}
          {shown.length===0 && (
            <div style={{ textAlign:'center', padding:40, color:'#6b5c44' }}>No clients found</div>
          )}
        </div>
      )}
    </div>
  );
}

/* ── New Tenant Form ────────────────────────────────────── */
function NewTenantForm({ toast, onDone, onCancel }) {
  const [form, setForm] = useState({
    name:'', slug:'', email:'', phone:'', address:'', gst_no:'',
    plan:'starter', plan_expires_at:'',
    feature_orders:true, feature_rooms:true, feature_reports:true,
    admin_name:'', admin_email:'', admin_password:'',
  });
  const [saving, setSaving] = useState(false);
  const setF = (k,v) => setForm(p=>({...p,[k]:v}));

  // Auto-generate slug from name
  const autoSlug = name => name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');

  async function submit() {
    if (!form.name||!form.slug||!form.email||!form.admin_name||!form.admin_email||!form.admin_password)
      return toast('Fill all required fields','error');
    setSaving(true);
    try {
      await superApi.createTenant(form);
      toast(`${form.name} created successfully!`,'success');
      onDone();
    } catch(e) { toast(e.message,'error'); }
    finally { setSaving(false); }
  }

  const expires30 = () => {
    const d = new Date(); d.setDate(d.getDate()+30);
    return d.toISOString().slice(0,10);
  };

  return (
    <div style={{ ...S.card, border:'1px solid rgba(201,147,58,.3)' }}>
      <div style={{ fontSize:14, fontWeight:800, color:'#e8b860', marginBottom:18 }}>
        🏨 New Client Account
      </div>

      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'0 20px' }}>
        {/* Hotel info */}
        <div>
          <div style={{ fontSize:10, color:'#6b5c44', fontWeight:700, textTransform:'uppercase',
            letterSpacing:1, marginBottom:12, paddingBottom:6, borderBottom:'1px solid rgba(255,248,230,.06)' }}>
            Hotel Details
          </div>
          <Inp label="Hotel Name *" value={form.name} onChange={e=>{
            setF('name',e.target.value); setF('slug',autoSlug(e.target.value));
          }} placeholder="Grand Palace Hotel"/>
          <Inp label="Slug * (URL identifier)" value={form.slug}
            onChange={e=>setF('slug',autoSlug(e.target.value))} placeholder="grand-palace"/>
          <Inp label="Contact Email *" type="email" value={form.email}
            onChange={e=>setF('email',e.target.value)} placeholder="owner@hotel.com"/>
          <Inp label="Phone" value={form.phone} onChange={e=>setF('phone',e.target.value)}/>
          <Inp label="Address" value={form.address} onChange={e=>setF('address',e.target.value)}/>
          <Inp label="GST Number" value={form.gst_no} onChange={e=>setF('gst_no',e.target.value)}/>
        </div>

        {/* Plan & Admin */}
        <div>
          <div style={{ fontSize:10, color:'#6b5c44', fontWeight:700, textTransform:'uppercase',
            letterSpacing:1, marginBottom:12, paddingBottom:6, borderBottom:'1px solid rgba(255,248,230,.06)' }}>
            Plan & Modules
          </div>
          <Sel label="Subscription Plan *" value={form.plan} onChange={e=>setF('plan',e.target.value)}>
            {Object.entries(PLANS).map(([k,p])=>(
              <option key={k} value={k}>{p.label} — {p.price}</option>
            ))}
          </Sel>
          <Inp label="Plan Expires" type="date" value={form.plan_expires_at}
            onChange={e=>setF('plan_expires_at',e.target.value)}/>
          <div style={{ display:'flex', gap:5, marginBottom:14, flexWrap:'wrap' }}>
            {[[1,'1 Month'],[3,'3 Months'],[6,'6 Months'],[12,'1 Year']].map(([months,label])=>(
              <button key={months} style={{ ...S.btn('ghost'), padding:'4px 10px', fontSize:10 }}
                onClick={()=>{
                  const d = new Date(); d.setMonth(d.getMonth()+months);
                  setF('plan_expires_at', d.toISOString().slice(0,10));
                }}>{label}</button>
            ))}
          </div>

          {/* Feature toggles */}
          <div style={{ marginBottom:14 }}>
            <label style={S.label}>Enabled Modules</label>
            <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
              {[['feature_orders','📋 Orders System'],['feature_rooms','🏨 Room Management'],['feature_reports','📊 Reports & Analytics']].map(([k,label])=>(
                <label key={k} style={{ display:'flex', alignItems:'center', gap:10, cursor:'pointer' }}>
                  <div onClick={()=>setF(k,!form[k])} style={{
                    width:36, height:20, borderRadius:10, transition:'all .2s',
                    background: form[k]?'#4caf82':'rgba(255,255,255,.1)',
                    border:`1px solid ${form[k]?'rgba(76,175,130,.4)':'rgba(255,255,255,.1)'}`,
                    position:'relative', cursor:'pointer',
                  }}>
                    <div style={{
                      position:'absolute', top:2, left: form[k]?16:2,
                      width:14, height:14, borderRadius:'50%',
                      background: form[k]?'#fff':'#6b5c44', transition:'left .2s',
                    }}/>
                  </div>
                  <span style={{ fontSize:12, color: form[k]?'#f5ede0':'#6b5c44' }}>{label}</span>
                </label>
              ))}
            </div>
          </div>

          <div style={{ fontSize:10, color:'#6b5c44', fontWeight:700, textTransform:'uppercase',
            letterSpacing:1, marginBottom:12, marginTop:4, paddingBottom:6, paddingTop:10,
            borderTop:'1px solid rgba(255,248,230,.06)', borderBottom:'1px solid rgba(255,248,230,.06)' }}>
            Admin Login Credentials
          </div>
          <Inp label="Admin Name *" value={form.admin_name}
            onChange={e=>setF('admin_name',e.target.value)} placeholder="Hotel Manager"/>
          <Inp label="Admin Email *" type="email" value={form.admin_email}
            onChange={e=>setF('admin_email',e.target.value)} placeholder="admin@hotel.com"/>
          <Inp label="Admin Password *" type="password" value={form.admin_password}
            onChange={e=>setF('admin_password',e.target.value)} placeholder="Min 8 characters"/>
        </div>
      </div>

      <div style={{ display:'flex', gap:10, justifyContent:'flex-end', marginTop:8 }}>
        <button style={S.btn('ghost')} onClick={onCancel}>Cancel</button>
        <button style={{ ...S.btn('gold'), opacity:saving?.5:1 }} onClick={submit} disabled={saving}>
          {saving ? 'Creating…' : '🏨 Create Client Account'}
        </button>
      </div>
    </div>
  );
}

/* ── Tenant Detail ──────────────────────────────────────── */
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
      setData(td.data);
      setEditForm(td.data);
      setUsers(ud.data);
      setBilling(bd.data);
    } catch(e) { toast(e.message,'error'); }
    finally { setLoading(false); }
  }, [tenantId]);

  useEffect(() => { load(); }, [load]);

  async function saveEdit() {
    try {
      await superApi.updateTenant(tenantId, {
        name: editForm.name, email: editForm.email, phone: editForm.phone,
        address: editForm.address, gst_no: editForm.gst_no, plan: editForm.plan,
        plan_expires_at: editForm.plan_expires_at||null,
        feature_rooms: editForm.feature_rooms, feature_orders: editForm.feature_orders,
        feature_reports: editForm.feature_reports,
      });
      toast('Saved','success'); setEditing(false); load();
    } catch(e) { toast(e.message,'error'); }
  }

  async function toggle() {
    try {
      await superApi.toggleTenant(tenantId);
      toast(`${data.is_active?'Suspended':'Activated'}`, data.is_active?'warn':'success');
      load();
    } catch(e) { toast(e.message,'error'); }
  }

  if (loading) return <div style={{textAlign:'center',padding:40}}><Spinner/></div>;
  if (!data)   return null;

  const setEF = (k,v) => setEditForm(p=>({...p,[k]:v}));

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:16 }}>
      {/* Header */}
      <div style={{ display:'flex', alignItems:'center', gap:14, flexWrap:'wrap' }}>
        <button style={{ ...S.btn('ghost'), padding:'7px 12px', fontSize:12 }} onClick={onBack}>← Back</button>
        <div style={{ flex:1 }}>
          <div style={{ fontSize:20, fontWeight:900, color:'#f5ede0', display:'flex', alignItems:'center', gap:10 }}>
            {data.name}
            {planBadge(data.plan)}
            <Badge color={data.is_active?'#4caf82':'#e05555'}
              bg={data.is_active?'rgba(76,175,130,.12)':'rgba(224,85,85,.12)'}>
              {data.is_active?'Active':'Suspended'}
            </Badge>
          </div>
          <div style={{ fontSize:12, color:'#6b5c44', marginTop:3 }}>/{data.slug} · {data.email}</div>
        </div>
        <div style={{ display:'flex', gap:8 }}>
          <button style={S.btn('ghost')} onClick={()=>setEditing(v=>!v)}>
            {editing ? '✕ Cancel' : '✏️ Edit'}
          </button>
          <button style={S.btn(data.is_active?'red':'green')} onClick={toggle}>
            {data.is_active ? '⏸ Suspend' : '▶ Activate'}
          </button>
        </div>
      </div>

      {/* Edit form */}
      {editing && (
        <div style={{ ...S.card, border:'1px solid rgba(201,147,58,.25)' }}>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'0 20px' }}>
            <div>
              <Inp label="Hotel Name" value={editForm.name||''} onChange={e=>setEF('name',e.target.value)}/>
              <Inp label="Email" value={editForm.email||''} onChange={e=>setEF('email',e.target.value)}/>
              <Inp label="Phone" value={editForm.phone||''} onChange={e=>setEF('phone',e.target.value)}/>
              <Inp label="GST No" value={editForm.gst_no||''} onChange={e=>setEF('gst_no',e.target.value)}/>
            </div>
            <div>
              <Sel label="Plan" value={editForm.plan} onChange={e=>setEF('plan',e.target.value)}>
                {Object.entries(PLANS).map(([k,p])=><option key={k} value={k}>{p.label} — {p.price}</option>)}
              </Sel>
              <Inp label="Plan Expires" type="date" value={editForm.plan_expires_at?.slice(0,10)||''}
                onChange={e=>setEF('plan_expires_at',e.target.value)}/>
              <div style={{ display:'flex', gap:5, marginBottom:14, flexWrap:'wrap' }}>
                {[[1,'1M'],[3,'3M'],[6,'6M'],[12,'1Y']].map(([months,label])=>(
                  <button key={months} style={{ ...S.btn('ghost'), padding:'3px 8px', fontSize:10 }}
                    onClick={()=>{
                      const d = new Date(); d.setMonth(d.getMonth()+months);
                      setEF('plan_expires_at', d.toISOString().slice(0,10));
                    }}>{label}</button>
                ))}
              </div>
              <div style={{ marginBottom:14 }}>
                <label style={S.label}>Modules</label>
                {[['feature_orders','📋 Orders'],['feature_rooms','🏨 Rooms'],['feature_reports','📊 Reports']].map(([k,lb])=>(
                  <label key={k} style={{ display:'flex', alignItems:'center', gap:8, marginBottom:8, cursor:'pointer' }}>
                    <div onClick={()=>setEF(k,!editForm[k])} style={{
                      width:32, height:18, borderRadius:9, transition:'all .2s',
                      background: editForm[k]?'#4caf82':'rgba(255,255,255,.1)',
                      position:'relative', cursor:'pointer',
                    }}>
                      <div style={{ position:'absolute', top:2, left:editForm[k]?14:2,
                        width:12, height:12, borderRadius:'50%', background:'#fff', transition:'left .2s' }}/>
                    </div>
                    <span style={{ fontSize:11, color:'#f5ede0' }}>{lb}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          <div style={{ display:'flex', gap:8, justifyContent:'flex-end' }}>
            <button style={S.btn('ghost')} onClick={()=>setEditing(false)}>Cancel</button>
            <button style={S.btn('gold')} onClick={saveEdit}>💾 Save Changes</button>
          </div>
        </div>
      )}

      {/* Stats row */}
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(130px,1fr))', gap:10 }}>
        {[
          ['📋','Total Orders', data.total_orders, '#e8b860'],
          ['📅','Orders (30d)',  data.orders_30d, '#4caf82'],
          ['💰','Revenue',      `₹${(data.total_revenue||0).toLocaleString('en-IN')}`, '#c9933a'],
          ['🏨','Rooms',        data.room_count, '#5b9cf6'],
          ['🛏️','Occupied',     data.occupied_rooms, '#e8b860'],
          ['👥','Staff',        data.user_count, '#a89070'],
          ['🍴','Menu Items',   data.menu_items, '#a89070'],
        ].map(([icon,label,val,color])=>(
          <div key={label} style={{ ...S.card, padding:14 }}>
            <div style={{ fontSize:16 }}>{icon}</div>
            <div style={{ fontSize:20, fontWeight:900, color, fontFamily:'serif' }}>{val}</div>
            <div style={{ fontSize:10, color:'#6b5c44', marginTop:2 }}>{label}</div>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div style={{ display:'flex', gap:6, borderBottom:'1px solid rgba(255,248,230,.07)', paddingBottom:0 }}>
        {[['overview','Overview'],['users','Staff Users'],['billing','Billing History']].map(([k,lb])=>(
          <button key={k} onClick={()=>setTab(k)} style={{
            padding:'8px 16px', fontSize:12, fontWeight:700, fontFamily:'inherit',
            background:'none', border:'none', cursor:'pointer',
            borderBottom: tab===k?'2px solid #c9933a':'2px solid transparent',
            color: tab===k?'#e8b860':'#6b5c44', transition:'color .15s',
          }}>{lb}</button>
        ))}
      </div>

      {/* Tab: Overview */}
      {tab==='overview' && (
        <div style={{ ...S.card }}>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:16, fontSize:12 }}>
            {[
              ['Hotel Name', data.name], ['Slug', '/'+data.slug], ['Email', data.email],
              ['Phone', data.phone||'—'], ['GST', data.gst_no||'—'],
              ['Plan Expires', data.plan_expires_at ? new Date(data.plan_expires_at).toLocaleDateString('en-IN') : '—'],
              ['Joined', new Date(data.created_at).toLocaleDateString('en-IN',{day:'numeric',month:'long',year:'numeric'})],
              ['Last Updated', new Date(data.updated_at).toLocaleDateString('en-IN')],
            ].map(([k,v])=>(
              <div key={k}>
                <div style={S.label}>{k}</div>
                <div style={{ color:'#f5ede0', fontWeight:600 }}>{v}</div>
              </div>
            ))}
            {data.address && <div style={{ gridColumn:'span 2' }}>
              <div style={S.label}>Address</div>
              <div style={{ color:'#f5ede0' }}>{data.address}</div>
            </div>}
          </div>
          {data.suspended_reason && (
            <div style={{ marginTop:14, padding:'10px 14px', borderRadius:8,
              background:'rgba(224,85,85,.1)', border:'1px solid rgba(224,85,85,.2)',
              color:'#e05555', fontSize:12 }}>
              ⚠️ Suspension reason: {data.suspended_reason}
            </div>
          )}
        </div>
      )}

      {/* Tab: Users */}
      {tab==='users' && (
        <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
          <div style={{ display:'flex', justifyContent:'flex-end' }}>
            <button style={S.btn('gold')} onClick={()=>setShowAddUser(v=>!v)}>
              {showAddUser?'✕ Cancel':'+ Add Staff'}
            </button>
          </div>
          {showAddUser && (
            <AddUserForm toast={toast} tenantId={tenantId}
              onDone={()=>{setShowAddUser(false);load();}}/>
          )}
          <div style={S.card}>
            <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12 }}>
              <thead>
                <tr style={{ borderBottom:'1px solid rgba(255,248,230,.07)' }}>
                  {['Name','Email','Role','Status','Actions'].map(h=>(
                    <th key={h} style={{ textAlign:'left', padding:'6px 8px', color:'#6b5c44',
                      fontSize:9, fontWeight:700, textTransform:'uppercase' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {users.map(u=>(
                  <EditableUserRow key={u.id} user={u} tenantId={tenantId} toast={toast} onDone={load}/>
                ))}
                {users.length===0&&<tr><td colSpan={5} style={{padding:24,textAlign:'center',color:'#6b5c44'}}>No staff yet</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab: Billing */}
      {tab==='billing' && (
        <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
          <div style={{ display:'flex', justifyContent:'flex-end' }}>
            <button style={S.btn('gold')} onClick={()=>setShowAddBill(v=>!v)}>
              {showAddBill?'✕ Cancel':'+ Add Payment'}
            </button>
          </div>
          {showAddBill && (
            <AddBillingForm toast={toast} tenantId={tenantId}
              onDone={()=>{setShowAddBill(false);load();}}/>
          )}
          <div style={S.card}>
            <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12 }}>
              <thead>
                <tr style={{ borderBottom:'1px solid rgba(255,248,230,.07)' }}>
                  {['Plan','Period','Amount','Status','Ref','Actions'].map(h=>(
                    <th key={h} style={{ textAlign:'left', padding:'6px 8px', color:'#6b5c44',
                      fontSize:9, fontWeight:700, textTransform:'uppercase' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {billing.map(b=>(
                  <EditableBillingRow key={b.id} record={b} toast={toast} onDone={load}/>
                ))}
                {billing.length===0&&<tr><td colSpan={6} style={{padding:24,textAlign:'center',color:'#6b5c44'}}>No billing records</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function AddUserForm({ toast, tenantId, onDone }) {
  const [form, setForm] = useState({ name:'', email:'', password:'', role:'cashier' });
  const [saving, setSaving] = useState(false);
  const setF = (k,v) => setForm(p=>({...p,[k]:v}));

  async function submit() {
    if (!form.name||!form.email||!form.password) return toast('All fields required','error');
    setSaving(true);
    try {
      await superApi.createTenantUser(tenantId, form);
      toast('Staff added','success'); onDone();
    } catch(e) { toast(e.message,'error'); }
    finally { setSaving(false); }
  }

  return (
    <div style={{ ...S.card, border:'1px solid rgba(201,147,58,.2)' }}>
      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr 1fr auto', gap:10, alignItems:'flex-end' }}>
        <Inp label="Name *" value={form.name} onChange={e=>setF('name',e.target.value)}/>
        <Inp label="Email *" type="email" value={form.email} onChange={e=>setF('email',e.target.value)}/>
        <Inp label="Password *" type="password" value={form.password} onChange={e=>setF('password',e.target.value)}/>
        <Sel label="Role" value={form.role} onChange={e=>setF('role',e.target.value)}>
          <option value="admin">Admin</option>
          <option value="manager">Manager</option>
          <option value="cashier">Cashier</option>
        </Sel>
        <button style={{ ...S.btn('gold'), marginBottom:14 }} onClick={submit} disabled={saving}>
          {saving?'…':'Add'}
        </button>
      </div>
    </div>
  );
}

function AddBillingForm({ toast, tenantId, onDone }) {
  const today = new Date().toISOString().slice(0,10);
  const next30 = new Date(Date.now()+30*86400000).toISOString().slice(0,10);
  const [form, setForm] = useState({ amount:'', plan:'starter', period_from:today, period_to:next30, status:'paid', payment_ref:'', notes:'' });
  const [saving, setSaving] = useState(false);
  const setF = (k,v) => setForm(p=>({...p,[k]:v}));

  async function submit() {
    if (!form.amount) return toast('Amount required','error');
    setSaving(true);
    try {
      await superApi.addBilling({ ...form, tenant_id: tenantId, amount: parseFloat(form.amount) });
      toast('Billing record added','success'); onDone();
    } catch(e) { toast(e.message,'error'); }
    finally { setSaving(false); }
  }

  return (
    <div style={{ ...S.card, border:'1px solid rgba(201,147,58,.2)' }}>
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(140px,1fr))', gap:10, alignItems:'flex-end' }}>
        <Inp label="Amount (₹) *" type="number" value={form.amount} onChange={e=>setF('amount',e.target.value)}/>
        <Sel label="Plan" value={form.plan} onChange={e=>setF('plan',e.target.value)}>
          {Object.keys(PLANS).map(k=><option key={k} value={k}>{PLANS[k].label}</option>)}
        </Sel>
        <Inp label="From" type="date" value={form.period_from} onChange={e=>setF('period_from',e.target.value)}/>
        <Inp label="To" type="date" value={form.period_to} onChange={e=>setF('period_to',e.target.value)}/>
        <Sel label="Status" value={form.status} onChange={e=>setF('status',e.target.value)}>
          <option value="paid">Paid</option><option value="pending">Pending</option><option value="failed">Failed</option>
        </Sel>
        <Inp label="Ref / Txn ID" value={form.payment_ref} onChange={e=>setF('payment_ref',e.target.value)}/>
        <div style={{ display:'flex', alignItems:'flex-end', marginBottom:14 }}>
          <button style={S.btn('gold')} onClick={submit} disabled={saving}>{saving?'…':'+ Add'}</button>
        </div>
      </div>
    </div>
  );
}

/* ── Billing Overview ───────────────────────────────────── */
function BillingPage({ toast }) {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(()=>{
    superApi.billing()
      .then(r=>setRecords(r.data))
      .catch(e=>toast(e.message,'error'))
      .finally(()=>setLoading(false));
  },[]);

  const total = records.filter(r=>r.status==='paid').reduce((a,b)=>a+Number(b.amount),0);

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:16 }}>
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(160px,1fr))', gap:12 }}>
        <StatCard icon="💰" label="Total Collected" value={`₹${total.toLocaleString('en-IN')}`}/>
        <StatCard icon="📄" label="Total Records" value={records.length} color="#5b9cf6"/>
        <StatCard icon="✅" label="Paid" value={records.filter(r=>r.status==='paid').length} color="#4caf82"/>
        <StatCard icon="⏳" label="Pending" value={records.filter(r=>r.status==='pending').length} color="#e0a030"/>
      </div>

      {loading ? <div style={{textAlign:'center',padding:32}}><Spinner/></div> : (
        <div style={S.card}>
          <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12 }}>
            <thead>
              <tr style={{ borderBottom:'1px solid rgba(255,248,230,.07)' }}>
                {['Client','Plan','Period','Amount','Status','Ref','Date'].map(h=>(
                  <th key={h} style={{ textAlign:'left', padding:'7px 8px', color:'#6b5c44',
                    fontSize:9, fontWeight:700, textTransform:'uppercase' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {records.map(b=>(
                <tr key={b.id} style={{ borderBottom:'1px solid rgba(255,248,230,.04)' }}>
                  <td style={{ padding:'8px', color:'#f5ede0', fontWeight:600 }}>{b.tenant_name}</td>
                  <td style={{ padding:'8px' }}>{planBadge(b.plan)}</td>
                  <td style={{ padding:'8px', color:'#a89070', fontSize:10 }}>
                    {new Date(b.period_from).toLocaleDateString('en-IN',{day:'numeric',month:'short'})} →{' '}
                    {new Date(b.period_to).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'2-digit'})}
                  </td>
                  <td style={{ padding:'8px', color:'#e8b860', fontWeight:800 }}>₹{Number(b.amount).toLocaleString('en-IN')}</td>
                  <td style={{ padding:'8px' }}>
                    <Badge color={b.status==='paid'?'#4caf82':b.status==='pending'?'#e0a030':'#e05555'}
                      bg={b.status==='paid'?'rgba(76,175,130,.12)':b.status==='pending'?'rgba(224,160,48,.12)':'rgba(224,85,85,.12)'}>
                      {b.status}
                    </Badge>
                  </td>
                  <td style={{ padding:'8px', color:'#6b5c44', fontFamily:'monospace', fontSize:10 }}>{b.payment_ref||'—'}</td>
                  <td style={{ padding:'8px', color:'#6b5c44', fontSize:10 }}>
                    {new Date(b.created_at).toLocaleDateString('en-IN')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ── Login Page ─────────────────────────────────────────── */
function LoginPage() {
  const { login } = useSuperAuth();
  const { toast, toasts } = useToast();
  const [email, setEmail] = useState('');
  const [pass,  setPass]  = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setLoading(true);
    try { await login(email, pass); }
    catch(err) { toast(err.message || 'Login failed', 'error'); }
    finally { setLoading(false); }
  }

  return (
    <div style={{ minHeight:'100vh', background:'#0c0a07', display:'flex',
      alignItems:'center', justifyContent:'center', fontFamily:'Lato,sans-serif' }}>
      <Toasts toasts={toasts}/>
      <div style={{ width:360 }}>
        {/* Logo */}
        <div style={{ textAlign:'center', marginBottom:32 }}>
          <div style={{ width:56, height:56, borderRadius:16, background:'rgba(201,147,58,.15)',
            border:'2px solid rgba(201,147,58,.3)', display:'flex', alignItems:'center',
            justifyContent:'center', fontSize:28, margin:'0 auto 14px' }}>⚙️</div>
          <div style={{ fontSize:20, fontWeight:900, color:'#e8b860', letterSpacing:.5 }}>
            Super Admin
          </div>
          <div style={{ fontSize:11, color:'#6b5c44', marginTop:4, textTransform:'uppercase', letterSpacing:1.5 }}>
            Hotel POS Platform
          </div>
        </div>

        <form onSubmit={submit} style={{ ...S.card }}>
          <Inp label="Email" type="email" value={email}
            onChange={e=>setEmail(e.target.value)} placeholder="superadmin@hotelpos.app"/>
          <Inp label="Password" type="password" value={pass}
            onChange={e=>setPass(e.target.value)} placeholder="••••••••"/>
          <button type="submit" disabled={loading} style={{
            ...S.btn('gold'), width:'100%', justifyContent:'center',
            padding:'11px', fontSize:13, opacity:loading?.7:1,
          }}>
            {loading ? 'Signing in…' : '⚙️ Sign In to Super Admin'}
          </button>
        </form>

        <div style={{ textAlign:'center', marginTop:20, fontSize:11, color:'#6b5c44' }}>
          Default: superadmin@hotelpos.app / SuperAdmin@123
        </div>
      </div>

      <style>{`@keyframes slideIn{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:none}}`}</style>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   SHELL — navigation + layout
══════════════════════════════════════════════════════════ */
function Shell() {
  const { admin, logout } = useSuperAuth();
  const { toast, toasts } = useToast();
  const [page,   setPage]   = useState('dashboard');
  const [selId,  setSelId]  = useState(null);

  const NAV = [
    { k:'dashboard', icon:'⚡', label:'Dashboard' },
    { k:'tenants',   icon:'🏨', label:'Clients'   },
    { k:'billing',   icon:'💳', label:'Billing'   },
  ];

  function handleSelectTenant(t) { setSelId(t.id); setPage('tenant-detail'); }
  function handleBack()          { setSelId(null);  setPage('tenants'); }

  return (
    <div style={{ height:'100vh', background:'#0c0a07', fontFamily:'Lato,sans-serif',
      display:'flex', flexDirection:'column', overflow:'hidden' }}>
      <Toasts toasts={toasts}/>

      {/* Topbar */}
      <div style={{ height:54, background:'rgba(14,12,9,.98)', borderBottom:'1px solid rgba(201,147,58,.1)',
        display:'flex', alignItems:'center', padding:'0 20px', gap:16, position:'sticky', top:0, zIndex:100 }}>
        <div style={{ display:'flex', alignItems:'center', gap:10, marginRight:8 }}>
          <span style={{ fontSize:20 }}>⚙️</span>
          <div>
            <div style={{ fontSize:13, fontWeight:900, color:'#e8b860', lineHeight:1 }}>Super Admin</div>
            <div style={{ fontSize:8, color:'#6b5c44', textTransform:'uppercase', letterSpacing:1.5 }}>Platform Control</div>
          </div>
        </div>

        {NAV.map(n => (
          <button key={n.k} onClick={()=>{ setPage(n.k); setSelId(null); }}
            style={{ 
              background: page===n.k||((page==='tenant-detail')&&n.k==='tenants')?'rgba(201,147,58,.1)':'none',
              border:'none', fontFamily:'inherit', cursor:'pointer',
              padding:'6px 12px', borderRadius:8, fontSize:12, fontWeight:700, transition:'all .15s',
              color: page===n.k||((page==='tenant-detail')&&n.k==='tenants') ?'#e8b860':'#6b5c44',
            }}>
            {n.icon} {n.label}
          </button>
        ))}

        <div style={{ marginLeft:'auto', display:'flex', alignItems:'center', gap:12 }}>
          <div style={{ textAlign:'right' }}>
            <div style={{ fontSize:11, fontWeight:700, color:'#f5ede0' }}>{admin?.name}</div>
            <div style={{ fontSize:9, color:'#6b5c44', textTransform:'uppercase', letterSpacing:1 }}>Super Admin</div>
          </div>
          <button onClick={logout} style={{ ...S.btn('ghost'), padding:'6px 12px', fontSize:11 }}>
            Sign Out
          </button>
        </div>
      </div>

      {/* Page content */}
      <div style={{ flex:1, padding:24, maxWidth:1300, width:'100%', margin:'0 auto',
        overflowY:'auto', maxHeight:'calc(100vh - 54px)' }}>
        <div style={{ marginBottom:18, display:'flex', alignItems:'center', gap:10 }}>
          <div>
            <div style={{ fontSize:20, fontWeight:900, color:'#f5ede0', fontFamily:'serif' }}>
              {page==='dashboard'     && '⚡ Dashboard'}
              {page==='tenants'       && '🏨 Client Management'}
              {page==='tenant-detail' && '🏨 Client Detail'}
              {page==='billing'       && '💳 Billing Records'}
            </div>
            <div style={{ fontSize:11, color:'#6b5c44', marginTop:2 }}>
              {page==='dashboard'     && 'Platform-wide overview'}
              {page==='tenants'       && 'All hotel clients on the platform'}
              {page==='tenant-detail' && 'Edit settings, manage staff & billing'}
              {page==='billing'       && 'All subscription payments'}
            </div>
          </div>
        </div>

        {page==='dashboard'     && <DashboardPage toast={toast}/>}
        {page==='tenants'       && <TenantsPage   toast={toast} onSelect={handleSelectTenant}/>}
        {page==='tenant-detail' && <TenantDetail  toast={toast} tenantId={selId} onBack={handleBack}/>}
        {page==='billing'       && <BillingPage   toast={toast}/>}
      </div>

      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Lato:wght@400;700;900&display=swap');
        *{box-sizing:border-box;margin:0;padding:0;}
        @keyframes spin{to{transform:rotate(360deg)}}
        @keyframes slideIn{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:none}}
        ::-webkit-scrollbar{width:5px;height:5px;}
        ::-webkit-scrollbar-track{background:transparent;}
        ::-webkit-scrollbar-thumb{background:rgba(201,147,58,.2);border-radius:3px;}
        select option{background:#1a1612;color:#f5ede0;}
      `}</style>
    </div>
  );
}

/* ── Editable billing row ────────────────────────────────── */
function EditableBillingRow({ record: b, toast, onDone }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    amount: b.amount, plan: b.plan,
    period_from: b.period_from?.slice(0,10), period_to: b.period_to?.slice(0,10),
    status: b.status, payment_ref: b.payment_ref||'',
  });
  const [saving, setSaving] = useState(false);
  const setF = (k,v) => setForm(p=>({...p,[k]:v}));
  const inp = { ...S.input, padding:'4px 7px', fontSize:10 };

  async function save() {
    setSaving(true);
    try {
      await superApi.updateBilling(b.id, { ...form, amount: parseFloat(form.amount) });
      toast('Billing record updated','success'); setEditing(false); onDone();
    } catch(e) { toast(e.message,'error'); }
    finally { setSaving(false); }
  }

  const rowSt = { borderBottom:'1px solid rgba(255,248,230,.04)' };
  if (editing) return (
    <tr style={rowSt}>
      <td style={{ padding:'4px 6px' }}>
        <select style={inp} value={form.plan} onChange={e=>setF('plan',e.target.value)}>
          {Object.keys(PLANS).map(k=><option key={k} value={k}>{PLANS[k].label}</option>)}
        </select>
      </td>
      <td style={{ padding:'4px 6px' }}>
        <div style={{ display:'flex', gap:3 }}>
          <input style={{ ...inp, width:90 }} type="date" value={form.period_from} onChange={e=>setF('period_from',e.target.value)}/>
          <input style={{ ...inp, width:90 }} type="date" value={form.period_to} onChange={e=>setF('period_to',e.target.value)}/>
        </div>
      </td>
      <td style={{ padding:'4px 6px' }}>
        <input style={{ ...inp, width:80 }} type="number" value={form.amount} onChange={e=>setF('amount',e.target.value)}/>
      </td>
      <td style={{ padding:'4px 6px' }}>
        <select style={inp} value={form.status} onChange={e=>setF('status',e.target.value)}>
          <option value="paid">Paid</option>
          <option value="pending">Pending</option>
          <option value="failed">Failed</option>
          <option value="refunded">Refunded</option>
        </select>
      </td>
      <td style={{ padding:'4px 6px' }}>
        <input style={{ ...inp, width:100 }} value={form.payment_ref} onChange={e=>setF('payment_ref',e.target.value)} placeholder="Ref"/>
      </td>
      <td style={{ padding:'4px 6px' }}>
        <div style={{ display:'flex', gap:4 }}>
          <button style={{ ...S.btn('gold'), padding:'3px 7px', fontSize:10 }} onClick={save} disabled={saving}>{saving?'…':'✓'}</button>
          <button style={{ ...S.btn('ghost'), padding:'3px 7px', fontSize:10 }} onClick={()=>setEditing(false)}>✕</button>
        </div>
      </td>
    </tr>
  );

  return (
    <tr style={rowSt}>
      <td style={{ padding:'8px' }}>{planBadge(b.plan)}</td>
      <td style={{ padding:'8px', color:'#a89070', fontSize:10 }}>
        {new Date(b.period_from).toLocaleDateString('en-IN',{day:'numeric',month:'short'})} →{' '}
        {new Date(b.period_to).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'2-digit'})}
      </td>
      <td style={{ padding:'8px', color:'#e8b860', fontWeight:800 }}>₹{Number(b.amount).toLocaleString('en-IN')}</td>
      <td style={{ padding:'8px' }}>
        <Badge color={b.status==='paid'?'#4caf82':b.status==='pending'?'#e0a030':'#e05555'}
          bg={b.status==='paid'?'rgba(76,175,130,.12)':b.status==='pending'?'rgba(224,160,48,.12)':'rgba(224,85,85,.12)'}>
          {b.status}
        </Badge>
      </td>
      <td style={{ padding:'8px', color:'#6b5c44', fontSize:10, fontFamily:'monospace' }}>{b.payment_ref||'—'}</td>
      <td style={{ padding:'8px' }}>
        <button style={{ ...S.btn('ghost'), padding:'3px 8px', fontSize:10 }} onClick={()=>setEditing(true)}>✎</button>
      </td>
    </tr>
  );
}

/* ── Editable user row ───────────────────────────────────── */
function EditableUserRow({ user: u, tenantId, toast, onDone }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name:u.name, email:u.email, role:u.role, password:'' });
  const [saving, setSaving] = useState(false);
  const setF = (k,v) => setForm(p=>({...p,[k]:v}));

  async function save() {
    if (!form.name||!form.email) return toast('Name and email required','error');
    if (form.password && form.password.length < 6) return toast('Password must be at least 6 characters','error');
    setSaving(true);
    try {
      const payload = { name:form.name, email:form.email, role:form.role };
      if (form.password) payload.password = form.password;
      await superApi.updateTenantUser(tenantId, u.id, payload);
      toast('User updated','success'); setEditing(false); onDone();
    } catch(e) { toast(e.message,'error'); }
    finally { setSaving(false); }
  }

  const inp = { ...S.input, padding:'5px 8px', fontSize:11 };
  const rowSt = { borderBottom:'1px solid rgba(255,248,230,.04)' };

  if (editing) return (
    <tr style={rowSt}>
      <td style={{ padding:'5px 6px' }}><input style={inp} value={form.name} onChange={e=>setF('name',e.target.value)}/></td>
      <td style={{ padding:'5px 6px' }}><input style={inp} type="email" value={form.email} onChange={e=>setF('email',e.target.value)}/></td>
      <td style={{ padding:'5px 6px' }}>
        <select style={inp} value={form.role} onChange={e=>setF('role',e.target.value)}>
          <option value="admin">Admin</option>
          <option value="manager">Manager</option>
          <option value="cashier">Cashier</option>
        </select>
      </td>
      <td style={{ padding:'5px 6px' }}></td>
      <td style={{ padding:'5px 6px' }}>
        <div style={{ display:'flex', gap:5, alignItems:'center' }}>
          <input style={{ ...inp, width:120 }} type="password" value={form.password}
            onChange={e=>setF('password',e.target.value)} placeholder="New password"/>
          <button style={{ ...S.btn('gold'), padding:'4px 8px', fontSize:10 }} onClick={save} disabled={saving}>{saving?'…':'✓'}</button>
          <button style={{ ...S.btn('ghost'), padding:'4px 8px', fontSize:10 }} onClick={()=>setEditing(false)}>✕</button>
        </div>
      </td>
    </tr>
  );

  return (
    <tr style={rowSt}>
      <td style={{ padding:'8px', color:'#f5ede0', fontWeight:600 }}>{u.name}</td>
      <td style={{ padding:'8px', color:'#a89070' }}>{u.email}</td>
      <td style={{ padding:'8px' }}>
        <Badge color={u.role==='admin'?'#c9933a':u.role==='manager'?'#5b9cf6':'#a89070'}
          bg={u.role==='admin'?'rgba(201,147,58,.15)':u.role==='manager'?'rgba(91,156,246,.15)':'rgba(168,144,112,.15)'}>
          {u.role}
        </Badge>
      </td>
      <td style={{ padding:'8px' }}>
        <Badge color={u.is_active?'#4caf82':'#e05555'} bg={u.is_active?'rgba(76,175,130,.12)':'rgba(224,85,85,.12)'}>
          {u.is_active?'Active':'Disabled'}
        </Badge>
      </td>
      <td style={{ padding:'8px' }}>
        <button style={{ ...S.btn('ghost'), padding:'4px 10px', fontSize:10 }} onClick={()=>setEditing(true)}>✎ Edit</button>
      </td>
    </tr>
  );
}

/* ── Root ───────────────────────────────────────────────── */
export default function SuperAdminApp() {
  return (
    <SuperAuthProvider>
      <SuperAdminRoot/>
    </SuperAuthProvider>
  );
}

function SuperAdminRoot() {
  const { admin, loading } = useSuperAuth();
  if (loading) return (
    <div style={{ minHeight:'100vh', background:'#0c0a07', display:'flex',
      alignItems:'center', justifyContent:'center' }}>
      <Spinner/>
    </div>
  );
  return admin ? <Shell/> : <LoginPage/>;
}