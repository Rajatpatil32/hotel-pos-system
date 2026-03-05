import React from 'react';
import { useState, useEffect, useCallback } from 'react';
import { useAuth }  from './context/AuthContext';
import { useToast } from './context/ToastContext';
import { useLang, LANGUAGES } from './context/LangContext';
import { Clock }    from './components/shared';
import { api }      from './utils/api';

import LoginPage        from './pages/admin/LoginPage';
import CustomerMenuPage from './pages/customer/CustomerMenuPage';
import CustomerRoomPage from './pages/customer/customerroompage';
import DashboardPage    from './pages/admin/DashboardPage';
import OrdersPage       from './pages/admin/OrdersPage';
import MenuPage         from './pages/admin/MenuPage';
import RoomsPage        from './pages/admin/RoomsPage';
import ReportsPage      from './pages/admin/ReportsPage';
import StaffPage        from './pages/admin/StaffPage';
import SuperAdminApp    from './pages/super/SuperAdminApp';
import HotelOpsPage     from './pages/admin/HotelOpsPage';

/* ─── Route detection ───────────────────────────────────── */
function detectMode() {
  const path   = window.location.pathname;
  const params = new URLSearchParams(window.location.search);
  const mode   = params.get('mode');
  if (mode === 'superadmin' || path.startsWith('/superadmin')) return 'superadmin';
  if (path.startsWith('/menu') || mode === 'customer')         return 'customer';
  if (path.startsWith('/qr/'))                                  return 'customer';
  if (path.startsWith('/room/'))                                return 'room';
  return 'hotel';
}

/* ─── Nav items per role + features ─────────────────────── */
function buildNav(role, features = {}) {
  const hasOrders  = features.orders  !== false;
  const hasRooms   = features.rooms   !== false;
  const hasReports = features.reports !== false;
  return [
    { key:'dashboard', icon:'⚡', roles:['admin','manager'],            show:true        },
    { key:'orders',    icon:'📋', roles:['admin','manager','staff'],    show:hasOrders   },
    { key:'menu',      icon:'🍴', roles:['admin','manager'],             show:hasOrders   },
    { key:'rooms',     icon:'🏨', roles:['admin','manager'],             show:hasRooms    },
    { key:'ops',       icon:'📋', roles:['admin','manager'],             show:true        },
    { key:'reports',   icon:'📊', roles:['admin','manager'],             show:hasReports  },
    { key:'staff',     icon:'👥', roles:['admin','manager'],             show:true        },
  ].filter(i => i.roles.includes(role) && i.show);
}

/* ─── Page info (lang-aware) ─────────────────────────────── */
const PAGE_ICONS = { dashboard:'⚡', orders:'📋', menu:'🍴', rooms:'🏨', ops:'📋', reports:'📊', staff:'👥' };
const PAGE_SUB = {
  en: {
    dashboard:'Live operations overview', orders:'Manage all orders & tables',
    menu:'Items, categories & stock',     rooms:'Check-in, checkout & ledger',
    ops:'Hotel operations history & tracking',
    reports:'Sales, GST & analytics',     staff:'User accounts & access',
  },
  hi: {
    dashboard:'लाइव ऑपरेशन ओवरव्यू',       orders:'सभी ऑर्डर और टेबल प्रबंधित करें',
    menu:'आइटम, श्रेणियां और स्टॉक',        rooms:'चेक-इन, चेकआउट और लेजर',
    ops:'होटल संचालन इतिहास और ट्रैकिंग',
    reports:'बिक्री, GST और विश्लेषण',      staff:'उपयोगकर्ता खाते और पहुंच',
  },
};

/* ─── Branded loader (self-contained CSS via <style>) ───── */
function HotelLoader({ message = 'Hotel POS' }) {
  return (
    <div style={{
      position:'fixed', inset:0,
      background:'#0c0a07',
      display:'flex', flexDirection:'column',
      alignItems:'center', justifyContent:'center',
      gap:20, zIndex:9999,
    }}>
      <style>{`
        @keyframes _spin  { to { transform:rotate(360deg); } }
        @keyframes _pulse { 0%,100%{opacity:1;transform:scale(1)} 50%{opacity:.5;transform:scale(.9)} }
        @keyframes _dot   { 0%,80%,100%{transform:scale(.5);opacity:.3} 40%{transform:scale(1);opacity:1} }
        ._ring { animation: _spin 1.2s linear infinite; }
        ._icon { animation: _pulse 2s ease-in-out infinite; }
        ._d1   { animation: _dot 1.4s ease-in-out 0s   infinite; }
        ._d2   { animation: _dot 1.4s ease-in-out .2s  infinite; }
        ._d3   { animation: _dot 1.4s ease-in-out .4s  infinite; }
      `}</style>

      {/* Ring + icon */}
      <div style={{ position:'relative', width:88, height:88 }}>
        <svg className="_ring" width="88" height="88" viewBox="0 0 88 88"
          style={{ position:'absolute', top:0, left:0 }}>
          <circle cx="44" cy="44" r="36" fill="none"
            stroke="rgba(201,147,58,.15)" strokeWidth="5"/>
          <circle cx="44" cy="44" r="36" fill="none"
            stroke="#c9933a" strokeWidth="5"
            strokeLinecap="round" strokeDasharray="70 156"/>
        </svg>
        <div className="_icon" style={{
          position:'absolute', inset:0,
          display:'flex', alignItems:'center', justifyContent:'center',
          fontSize:30,
          filter:'drop-shadow(0 0 14px rgba(201,147,58,.6))',
        }}>🏨</div>
      </div>

      {/* Dots */}
      <div style={{ display:'flex', gap:7 }}>
        {['_d1','_d2','_d3'].map(c => (
          <div key={c} className={c} style={{
            width:7, height:7, borderRadius:'50%', background:'#c9933a',
          }}/>
        ))}
      </div>

      {/* Label */}
      <div style={{
        color:'#6b5c44', fontSize:11, letterSpacing:3,
        textTransform:'uppercase', fontWeight:700,
      }}>{message}</div>
    </div>
  );
}

/* ─── Stale orders banner ────────────────────────────────── */
function StaleOrdersBanner({ user }) {
  const { t } = useLang();
  const [stale,     setStale]     = useState([]);
  const [dismissed, setDismissed] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [saving,    setSaving]    = useState(false);
  const [selected,  setSelected]  = useState({});

  const isAdmin   = ['admin','manager'].includes(user?.role);
  const hasOrders = user?.features?.orders !== false;

  useEffect(() => {
    if (!isAdmin || !hasOrders) return;
    check();
    const id = setInterval(check, 5 * 60_000);
    return () => clearInterval(id);
  }, [isAdmin, hasOrders]);

  async function check() {
    try {
      const r = await api.staleOrders();
      const data = r.data || [];
      setStale(data);
      // Auto-show modal on first load if there are stale orders
      if (data.length > 0) {
        const allSelected = {};
        data.forEach(o => allSelected[o.id] = true);
        setSelected(allSelected);
      }
    } catch {}
  }

  async function completeSelected() {
    const ids = Object.keys(selected).filter(id => selected[id]);
    if (!ids.length) return;
    setSaving(true);
    try {
      await api.bulkComplete({ order_ids: ids });
      setStale(prev => prev.filter(o => !ids.includes(o.id)));
      setSelected({});
      setShowModal(false);
    } catch {} finally { setSaving(false); }
  }

  const selectedCount = Object.values(selected).filter(Boolean).length;

  if (!isAdmin || !hasOrders || dismissed || !stale.length) return null;

  return (
    <>
      {/* Banner */}
      <div style={{
        position:'fixed', top:0, left:0, right:0, zIndex:500,
        background:'linear-gradient(90deg,#b86a00,#c9933a)',
        display:'flex', alignItems:'center', gap:10, padding:'7px 14px',
        boxShadow:'0 3px 16px rgba(0,0,0,.5)',
      }}>
        <span style={{ fontSize:16 }}>⏰</span>
        <div style={{ flex:1, fontSize:12, fontWeight:700, color:'#fff8e6' }}>
          {stale.length} previous-day order{stale.length!==1?'s':''} pending — review before starting today
        </div>
        <button onClick={() => setShowModal(true)}
          style={{ padding:'4px 12px', borderRadius:6, fontSize:11, fontWeight:700,
            background:'rgba(0,0,0,.25)', border:'1px solid rgba(255,255,255,.2)',
            color:'#fff8e6', cursor:'pointer', fontFamily:'inherit' }}>
          📋 Review & Close
        </button>
        <button onClick={() => setDismissed(true)}
          style={{ padding:'2px 7px', background:'none', border:'none',
            color:'rgba(255,255,255,.5)', fontSize:16, cursor:'pointer',
            fontWeight:900, fontFamily:'inherit', lineHeight:1 }}>✕</button>
      </div>

      {/* Modal */}
      {showModal && (
        <div style={{
          position:'fixed', inset:0, background:'rgba(0,0,0,.85)',
          zIndex:9000, display:'flex', alignItems:'center', justifyContent:'center',
          padding:16,
        }}>
          <div style={{
            background:'#1c1812', border:'1px solid rgba(201,147,58,.3)',
            borderRadius:16, width:'100%', maxWidth:640,
            maxHeight:'85vh', display:'flex', flexDirection:'column',
            boxShadow:'0 20px 60px rgba(0,0,0,.7)',
          }}>
            {/* Header */}
            <div style={{ padding:'18px 20px 14px', borderBottom:'1px solid rgba(255,248,230,.07)' }}>
              <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:4 }}>
                <span style={{ fontSize:22 }}>⏰</span>
                <div>
                  <div style={{ fontSize:16, fontWeight:800, color:'#e8b860', fontFamily:"'Playfair Display',serif" }}>
                    Previous Day Orders
                  </div>
                  <div style={{ fontSize:11, color:'#6b5c44' }}>
                    {stale.length} order{stale.length!==1?'s':''} from previous date(s) still open — select which to mark as completed
                  </div>
                </div>
                <button onClick={() => setShowModal(false)}
                  style={{ marginLeft:'auto', background:'none', border:'none',
                    color:'#6b5c44', fontSize:20, cursor:'pointer', fontFamily:'inherit', lineHeight:1 }}>✕</button>
              </div>
              {/* Select all */}
              <label style={{ display:'flex', alignItems:'center', gap:8, fontSize:12, color:'#a89070', cursor:'pointer', marginTop:8 }}>
                <input type="checkbox"
                  checked={selectedCount === stale.length}
                  onChange={e => {
                    const next = {};
                    if (e.target.checked) stale.forEach(o => next[o.id] = true);
                    setSelected(next);
                  }} />
                Select all ({stale.length})
              </label>
            </div>

            {/* Order list */}
            <div style={{ flex:1, overflowY:'auto', padding:'8px 0' }}>
              {stale.map(o => {
                const dateStr = new Date(o.created_at).toLocaleDateString('en-IN',
                  { day:'numeric', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' });
                return (
                  <label key={o.id} style={{
                    display:'flex', alignItems:'center', gap:12, padding:'10px 20px',
                    borderBottom:'1px solid rgba(255,248,230,.04)', cursor:'pointer',
                    background: selected[o.id] ? 'rgba(201,147,58,.07)' : 'transparent',
                  }}>
                    <input type="checkbox" checked={!!selected[o.id]}
                      onChange={e => setSelected(prev => ({ ...prev, [o.id]: e.target.checked }))} />
                    <div style={{ flex:1 }}>
                      <div style={{ display:'flex', gap:8, alignItems:'center', marginBottom:2 }}>
                        <code style={{ fontSize:11, color:'#c9933a' }}>{o.order_number}</code>
                        <span style={{ fontSize:11, fontWeight:700, color:'#e8b860' }}>
                          {o.table_number ? `Table ${o.table_number}` : o.room_number ? `Room ${o.room_number}` : o.order_type}
                        </span>
                        {o.guest_name && <span style={{ fontSize:11, color:'#a89070' }}>{o.guest_name}</span>}
                        <span style={{ marginLeft:'auto', fontSize:10,
                          padding:'2px 8px', borderRadius:99,
                          background:'rgba(224,160,48,.15)', color:'#e0a030',
                          textTransform:'uppercase', fontWeight:700, letterSpacing:.5 }}>
                          {o.status}
                        </span>
                      </div>
                      <div style={{ fontSize:10, color:'#6b5c44' }}>
                        Created: {dateStr}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>

            {/* Footer */}
            <div style={{
              padding:'14px 20px', borderTop:'1px solid rgba(255,248,230,.07)',
              display:'flex', gap:8, justifyContent:'flex-end', alignItems:'center',
            }}>
              <span style={{ fontSize:12, color:'#6b5c44', flex:1 }}>
                {selectedCount} of {stale.length} selected
              </span>
              <button onClick={() => setShowModal(false)}
                style={{ padding:'8px 18px', borderRadius:8, border:'1px solid rgba(255,248,230,.1)',
                  background:'none', color:'#a89070', fontSize:13, cursor:'pointer', fontFamily:'inherit' }}>
                Skip for Now
              </button>
              <button onClick={completeSelected} disabled={saving || selectedCount === 0}
                style={{ padding:'8px 18px', borderRadius:8, border:'none',
                  background: selectedCount === 0 ? 'rgba(201,147,58,.2)' : '#c9933a',
                  color: selectedCount === 0 ? '#6b5c44' : '#1a0900',
                  fontSize:13, fontWeight:800, cursor: selectedCount===0 ? 'not-allowed' : 'pointer',
                  fontFamily:'inherit' }}>
                {saving ? 'Completing…' : `✓ Complete ${selectedCount} Order${selectedCount!==1?'s':''}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/* ─── Plan expiry modal ──────────────────────────────────── */
function PlanExpiryNotice({ user, onDismiss }) {
  const { t } = useLang();
  if (!user?.plan_expires_at) return null;
  const diffD = Math.ceil((new Date(user.plan_expires_at) - Date.now()) / 86_400_000);
  if (diffD > 7) return null;
  const expired = diffD <= 0;
  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.8)',
      zIndex:9998, display:'flex', alignItems:'center', justifyContent:'center' }}>
      <div style={{ background:'#1c1812', border:`2px solid ${expired?'#e05555':'#e0a030'}`,
        borderRadius:16, padding:36, maxWidth:400, width:'90%', textAlign:'center' }}>
        <div style={{ fontSize:44, marginBottom:12 }}>{expired ? '🔒' : '⏰'}</div>
        <div style={{ fontSize:17, fontWeight:800, color:expired?'#e05555':'#e0a030', marginBottom:10 }}>
          {expired ? t('planExpiredTitle') : `Plan Expires in ${diffD} Day${diffD!==1?'s':''}`}
        </div>
        <div style={{ fontSize:13, color:'#a89070', lineHeight:1.7, marginBottom:24 }}>
          {expired ? t('planExpiredMsg') : 'Your subscription is expiring soon. Contact your administrator to renew.'}
        </div>
        <button onClick={onDismiss}
          style={{ padding:'10px 24px', borderRadius:9, border:'none',
            background:expired?'rgba(224,85,85,.15)':'#c9933a',
            color:expired?'#e05555':'#0c0a07', fontWeight:800, fontSize:13,
            cursor:'pointer', fontFamily:'inherit' }}>
          {expired ? t('contactAdmin') : 'Continue Working'}
        </button>
      </div>
    </div>
  );
}

/* ─── Root ───────────────────────────────────────────────── */
export default function App() {
  const mode = detectMode();
  if (mode === 'superadmin') return <SuperAdminApp />;
  if (mode === 'customer')   return <CustomerMenuPage />;
  if (mode === 'room')       return <CustomerRoomPage />;
  return <HotelApp />;
}

function HotelApp() {
  const { user, loading } = useAuth();
  if (loading) return <HotelLoader />;
  if (!user)   return <LoginPage />;
  return <Shell user={user} />;
}

/* ─── Shell ──────────────────────────────────────────────── */
/* ── Multi-language Switcher ──────────────────────────────── */
function LangSwitcher({ lang, setLanguage }) {
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef(null);

  React.useEffect(() => {
    function handleClick(e) { if (!ref.current?.contains(e.target)) setOpen(false); }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  return (
    <div ref={ref} style={{ position:'relative' }}>
      <button
        onClick={() => setOpen(v => !v)}
        title="Switch Language"
        style={{
          background:'rgba(201,147,58,.12)', border:'1px solid rgba(201,147,58,.25)',
          borderRadius:8, padding:'5px 12px', color:'#e8b860', fontSize:11,
          fontWeight:900, cursor:'pointer', fontFamily:'inherit', letterSpacing:.5,
          display:'flex', alignItems:'center', gap:5, transition:'all .15s',
        }}>
        <span>{LANGUAGES[lang]?.flag || '🌐'}</span>
        <span>{LANGUAGES[lang]?.nativeLabel || lang.toUpperCase()}</span>
        <span style={{ fontSize:8, opacity:.6, marginLeft:1 }}>▾</span>
      </button>

      {open && (
        <div style={{
          position:'absolute', top:'calc(100% + 7px)', right:0,
          background:'var(--card2)', border:'1px solid rgba(201,147,58,.22)',
          borderRadius:10, boxShadow:'0 14px 40px rgba(0,0,0,.55)',
          minWidth:155, zIndex:9999, overflow:'hidden',
          animation:'slideUp .15s ease',
        }}>
          {Object.entries(LANGUAGES).map(([code, info]) => (
            <button key={code}
              onClick={() => { setLanguage(code); setOpen(false); }}
              style={{
                display:'flex', alignItems:'center', gap:9, width:'100%',
                padding:'9px 14px', background: lang===code ? 'rgba(201,147,58,.12)' : 'none',
                border:'none', borderBottom:'1px solid rgba(255,248,230,.05)',
                color: lang===code ? 'var(--gold-lt)' : 'var(--cream3)',
                fontSize:13, fontWeight: lang===code ? 800 : 400,
                cursor:'pointer', fontFamily:'inherit', textAlign:'left',
                transition:'background .1s',
              }}
              onMouseEnter={e => e.currentTarget.style.background='rgba(255,255,255,.06)'}
              onMouseLeave={e => e.currentTarget.style.background=lang===code?'rgba(201,147,58,.12)':'none'}>
              <span style={{ fontSize:16 }}>{info.flag}</span>
              <div>
                <div style={{ fontSize:12, fontWeight:700 }}>{info.nativeLabel}</div>
                <div style={{ fontSize:10, color:'var(--cream4)' }}>{info.label}</div>
              </div>
              {lang===code && <span style={{ marginLeft:'auto', color:'var(--green)', fontSize:12 }}>✓</span>}
            </button>
          ))}
          <div style={{ padding:'7px 12px', fontSize:9, color:'var(--cream4)', textAlign:'center', borderTop:'1px solid rgba(255,248,230,.06)' }}>
            More languages coming soon
          </div>
        </div>
      )}
    </div>
  );
}

function Shell({ user }) {
  const toast   = useToast();
  const { logout }            = useAuth();
  const { lang, t, switchLang, setLanguage } = useLang();
  const features = user.features || {};
  const navItems = buildNav(user.role, features);

  const [page,       setPage]       = useState(() => navItems[0]?.key || 'dashboard');
  const [newCount,   setCount]      = useState(0);
  const [expiryDone, setExpiryDone] = useState(false);
  const hasOrders = features.orders !== false;

  /* Ensure page is accessible */
  useEffect(() => {
    if (!navItems.find(n => n.key === page)) setPage(navItems[0]?.key || 'dashboard');
  }, []); // eslint-disable-line

  /* Poll new orders for badge + tab flash */
  const pollBadge = useCallback(async () => {
    if (!hasOrders) return;
    try {
      const r = await api.orders({ status: 'new' });
      const cnt = r.data?.length || 0;
      setCount(prev => {
        if (cnt > prev && cnt > 0) {
          document.title = `🔔 ${cnt} New Order${cnt>1?'s':''}! — Hotel POS`;
          setTimeout(() => { document.title = 'Hotel POS'; }, 4000);
          if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
        } else if (cnt === 0) {
          document.title = 'Hotel POS';
        }
        return cnt;
      });
    } catch {}
  }, [hasOrders]);

  useEffect(() => {
    pollBadge();
    const id = setInterval(pollBadge, 8000);
    return () => clearInterval(id);
  }, [pollBadge]);

  return (
    <div className="app-shell">
      {!expiryDone && <PlanExpiryNotice user={user} onDismiss={() => setExpiryDone(true)} />}
      <StaleOrdersBanner user={user} />

      {/* ── Topbar ── */}
      <div className="topbar">
        <div className="topbar-brand">
          <div className="brand-crest">🏨</div>
          <div className="brand-text">
            <div className="brand-name">{user.tenant_name || 'Hotel POS'}</div>
            <div className="brand-sub">Hotel Management</div>
          </div>
        </div>

        <Clock />

        <div className="topbar-right">
          {/* ── Multi-language dropdown ── */}
          <LangSwitcher lang={lang} setLanguage={setLanguage} />

          {/* ── User info ── */}
          <div className="topbar-user">
            <div className="user-av">{user.name?.[0]?.toUpperCase()}</div>
            <div>
              <div className="user-nm">{user.name}</div>
              <div className="user-rl">
                {user.role}{user.assigned_floor ? ` · Floor ${user.assigned_floor}` : ''}
              </div>
            </div>
          </div>

          <button className="sign-out-btn" onClick={() => { if(window.confirm('Sign out?')) logout(); }}>
            🚪 {t('signOut')}
          </button>
        </div>
      </div>

      {/* ── Body ── */}
      <div className="main-body">
        {/* Sidebar */}
        <nav className="sidebar">
          <div className="sidebar-section">
            {lang === 'hi' ? 'नेविगेशन' : 'Navigation'}
          </div>

          {navItems.map(item => (
            <div key={item.key}
              className={`nav-item${page === item.key ? ' active' : ''}`}
              onClick={() => setPage(item.key)}>
              <span className="nav-icon">{item.icon}</span>
              <span>{t(item.key)}</span>
              {item.key === 'orders' && newCount > 0 && (
                <span className="nav-badge">{newCount > 99 ? '99+' : newCount}</span>
              )}
            </div>
          ))}

          <div className="sidebar-footer">
            <div style={{ fontSize:10, color:'var(--cream4)', lineHeight:1.9 }}>
              <div style={{ fontWeight:700, color:'var(--cream3)' }}>{user.name}</div>
              <div style={{ textTransform:'uppercase', letterSpacing:1 }}>{user.role}</div>
              {user.plan && (
                <div style={{ color:'var(--gold-lt)', marginTop:2, fontSize:9,
                  textTransform:'uppercase', letterSpacing:1 }}>{user.plan}</div>
              )}
            </div>
          </div>
        </nav>

        {/* Page area */}
        <div className="page-area">
          <div className="page-hd">
            <div>
              <div className="page-title">
                {PAGE_ICONS[page]} {t(page)}
              </div>
              <div className="page-sub">
                {PAGE_SUB[lang]?.[page] || PAGE_SUB.en[page] || ''}
              </div>
            </div>
          </div>

          {page === 'dashboard' && <DashboardPage features={features} onNavigate={setPage} />}
          {page === 'orders'    && hasOrders && <OrdersPage />}
          {page === 'menu'      && hasOrders && <MenuPage />}
          {page === 'rooms'     && features.rooms   !== false && <RoomsPage />}
          {page === 'reports'   && features.reports !== false && <ReportsPage />}
          {page === 'staff'     && <StaffPage />}
          {page === 'ops'       && <HotelOpsPage />}
        </div>
      </div>

      {/* ── Mobile bottom nav ── */}
      <nav className="mobile-nav">
        {navItems.map(item => (
          <div key={item.key}
            className={`mobile-nav-item${page === item.key ? ' active' : ''}`}
            onClick={() => setPage(item.key)}>
            {item.key === 'orders' && newCount > 0 && (
              <span className="mobile-nav-badge">{newCount > 9 ? '9+' : newCount}</span>
            )}
            <span className="nav-icon">{item.icon}</span>
            <span>{t(item.key)}</span>
          </div>
        ))}
      </nav>
    </div>
  );
}