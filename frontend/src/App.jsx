import React, { useState, useEffect, useCallback } from 'react';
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
import StaffPortalPage  from './pages/admin/StaffPortalPage';
import BulkImportPage   from './pages/admin/BulkImportPage';
import SuperAdminApp    from './pages/super/SuperAdminApp';
import HotelOpsPage     from './pages/admin/HotelOpsPage';
import { BRAND, LOGO_TOPBAR, LOGO_LOGIN, LOGO_ICON, applyFavicons } from './utils/brand.jsx';
import SuvidhaAI        from './components/shared/SuvidhaAI.jsx';

/* Apply favicons after all imports */
if (typeof document !== 'undefined') applyFavicons();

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
    { key:'dashboard', icon:'⚡',  roles:['admin','manager'],                        show:true        },
    { key:'orders',    icon:'📋',  roles:['admin','manager','cashier'],              show:hasOrders   },
    { key:'menu',      icon:'🍴',  roles:['admin','manager'],                        show:hasOrders   },
    { key:'rooms',     icon:'🏨',  roles:['admin','manager','cashier'],              show:hasRooms    },
    { key:'ops',       icon:'📊',  roles:['admin','manager'],                        show:true        },
    { key:'reports',   icon:'📈',  roles:['admin','manager'],                        show:hasReports  },
    { key:'staff',     icon:'👥',  roles:['admin','manager'],                        show:true        },
    { key:'import',    icon:'📥',  roles:['admin','manager'],                        show:true        },
  ].filter(i => i.roles.includes(role) && i.show);
}

/* ─── Page info (lang-aware) ─────────────────────────────── */
const PAGE_ICONS = { dashboard:'⚡', orders:'📋', menu:'🍴', rooms:'🏨', ops:'📊', reports:'📈', staff:'👥', import:'📥' };
const PAGE_SUB = {
  en: {
    dashboard:'Live operations — orders, rooms & revenue at a glance',
    orders:   'View, create & manage orders · search by order #, guest or item',
    menu:     'Menu items, categories & stock levels',
    rooms:    'Check-in, checkout, ledger & housekeeping',
    ops:      'Hotel operations history & activity log',
    reports:  'Sales reports, GST summary & analytics',
    staff:    'Staff accounts, login access & task assignments',
    import:   'Bulk import menu items or rooms from CSV, PDF or image',
  },
  hi: {
    dashboard:'लाइव ऑपरेशन — ऑर्डर, कमरे और रेवेन्यू एक नज़र में',
    orders:   'सभी ऑर्डर देखें, बनाएं और प्रबंधित करें',
    menu:     'मेनू आइटम, श्रेणियां और स्टॉक स्तर',
    rooms:    'चेक-इन, चेकआउट, लेजर और हाउसकीपिंग',
    ops:      'होटल संचालन इतिहास और ट्रैकिंग',
    reports:  'बिक्री रिपोर्ट, GST सारांश और विश्लेषण',
    staff:    'स्टाफ खाते, लॉगिन एक्सेस और कार्य',
    import:   'CSV, PDF या इमेज से मेनू या कमरे आयात करें',
  },
};

/* ─── Branded Logo Loader (uses favicon logo) ────────────── */
function HotelLoader({ message = 'Loading…' }) {
  return (
    <div style={{
      position:'fixed', inset:0,
      background:'var(--bg)',
      display:'flex', flexDirection:'column',
      alignItems:'center', justifyContent:'center',
      gap:24, zIndex:9999,
    }}>
      <style>{`
        @keyframes _logoFloat {
          0%,100% { transform:translateY(0) scale(1);   filter:drop-shadow(0 0 18px rgba(0,87,255,.50)); }
          50%      { transform:translateY(-8px) scale(1.04); filter:drop-shadow(0 0 32px rgba(0,87,255,.80)); }
        }
        @keyframes _ringRotate { to { stroke-dashoffset: -502; } }
        @keyframes _dotBounce {
          0%,80%,100% { transform:scale(.45); opacity:.3; }
          40%          { transform:scale(1);   opacity:1;  }
        }
        ._logoFloat  { animation: _logoFloat  2.4s ease-in-out infinite; }
        ._ring       { animation: _ringRotate 1.4s linear infinite; }
        ._d1 { animation: _dotBounce 1.4s ease-in-out 0s   infinite; }
        ._d2 { animation: _dotBounce 1.4s ease-in-out .2s  infinite; }
        ._d3 { animation: _dotBounce 1.4s ease-in-out .4s  infinite; }
      `}</style>

      {/* Spinning ring + floating logo */}
      <div style={{ position:'relative', width:100, height:100, display:'flex', alignItems:'center', justifyContent:'center' }}>
        {/* Outer ring */}
        <svg width="100" height="100" viewBox="0 0 100 100"
          style={{ position:'absolute', top:0, left:0 }}>
          <circle cx="50" cy="50" r="46" fill="none"
            stroke="rgba(0,87,255,.10)" strokeWidth="5"/>
          <circle cx="50" cy="50" r="46" fill="none"
            stroke="#0057FF" strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray="80 210"
            className="_ring"/>
        </svg>
        {/* Logo image floating inside */}
        <img
          src={LOGO_ICON.src}
          alt="SuvidhaSetu"
          width={LOGO_ICON.width}
          height={LOGO_ICON.height}
          className="_logoFloat"
          style={{ objectFit:'contain', display:'block' }}
        />
      </div>

      {/* Bouncing dots */}
      <div style={{ display:'flex', gap:8 }}>
        {['_d1','_d2','_d3'].map(c => (
          <div key={c} className={c} style={{
            width:8, height:8, borderRadius:'50%',
            background:'#0057FF',
          }}/>
        ))}
      </div>

      {/* Label */}
      <div style={{
        color:'var(--text4)', fontSize:11, letterSpacing:3,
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
    } catch (err) {
      console.error('Failed to fetch stale orders:', err);
    }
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
    } catch (err) {
      console.error('Failed to complete stale orders:', err);
    } finally { setSaving(false); }
  }

  const selectedCount = Object.values(selected).filter(Boolean).length;

  if (!isAdmin || !hasOrders || dismissed || !stale.length) return null;

  return (
    <>
      {/* Banner */}
      <div style={{
        position:'fixed', top:0, left:0, right:0, zIndex:500,
        background:'linear-gradient(90deg,#1E3A6E,#0057FF)',
        display:'flex', alignItems:'center', gap:10, padding:'7px 14px',
        boxShadow:'0 3px 16px rgba(10,18,37,.35)',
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
          position:'fixed', inset:0, background:'rgba(10,18,37,.55)',
          zIndex:9000, display:'flex', alignItems:'center', justifyContent:'center',
          padding:16,
        }}>
          <div style={{
            background:'#FFFFFF', border:'1px solid rgba(0,87,255,.25)',
            borderRadius:16, width:'100%', maxWidth:640,
            maxHeight:'85vh', display:'flex', flexDirection:'column',
            boxShadow:'0 20px 60px rgba(0,0,0,.7)',
          }}>
            {/* Header */}
            <div style={{ padding:'18px 20px 14px', borderBottom:'1px solid rgba(0,87,255,.06)' }}>
              <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:4 }}>
                <span style={{ fontSize:22 }}>⏰</span>
                <div>
                  <div style={{ fontSize:16, fontWeight:800, color:'#0057FF', fontFamily:"'Space Grotesk,sans-serif" }}>
                    Previous Day Orders
                  </div>
                  <div style={{ fontSize:11, color:'var(--text4)' }}>
                    {stale.length} order{stale.length!==1?'s':''} from previous date(s) still open — select which to mark as completed
                  </div>
                </div>
                <button onClick={() => setShowModal(false)}
                  style={{ marginLeft:'auto', background:'none', border:'none',
                    color:'var(--text4)', fontSize:20, cursor:'pointer', fontFamily:'inherit', lineHeight:1 }}>✕</button>
              </div>
              {/* Select all */}
              <label style={{ display:'flex', alignItems:'center', gap:8, fontSize:12, color:'#7B8BB5', cursor:'pointer', marginTop:8 }}>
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
                    borderBottom:'1px solid rgba(0,87,255,.03)', cursor:'pointer',
                    background: selected[o.id] ? 'rgba(0,87,255,.05)' : 'transparent',
                  }}>
                    <input type="checkbox" checked={!!selected[o.id]}
                      onChange={e => setSelected(prev => ({ ...prev, [o.id]: e.target.checked }))} />
                    <div style={{ flex:1 }}>
                      <div style={{ display:'flex', gap:8, alignItems:'center', marginBottom:2 }}>
                        <code style={{ fontSize:11, color:'#0057FF' }}>{o.order_number}</code>
                        <span style={{ fontSize:11, fontWeight:700, color:'#0057FF' }}>
                          {o.table_number ? `Table ${o.table_number}` : o.room_number ? `Room ${o.room_number}` : o.order_type}
                        </span>
                        {o.guest_name && <span style={{ fontSize:11, color:'#7B8BB5' }}>{o.guest_name}</span>}
                        <span style={{ marginLeft:'auto', fontSize:10,
                          padding:'2px 8px', borderRadius:99,
                          background:'rgba(224,160,48,.15)', color:'#e0a030',
                          textTransform:'uppercase', fontWeight:700, letterSpacing:.5 }}>
                          {o.status}
                        </span>
                      </div>
                      <div style={{ fontSize:10, color:'var(--text4)' }}>
                        Created: {dateStr}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>

            {/* Footer */}
            <div style={{
              padding:'14px 20px', borderTop:'1px solid rgba(0,87,255,.06)',
              display:'flex', gap:8, justifyContent:'flex-end', alignItems:'center',
            }}>
              <span style={{ fontSize:12, color:'var(--text4)', flex:1 }}>
                {selectedCount} of {stale.length} selected
              </span>
              <button onClick={() => setShowModal(false)}
                style={{ padding:'8px 18px', borderRadius:8, border:'1px solid rgba(0,87,255,.07)',
                  background:'none', color:'#7B8BB5', fontSize:13, cursor:'pointer', fontFamily:'inherit' }}>
                Skip for Now
              </button>
              <button onClick={completeSelected} disabled={saving || selectedCount === 0}
                style={{ padding:'8px 18px', borderRadius:8, border:'none',
                  background: selectedCount === 0 ? 'rgba(0,87,255,.18)' : '#0057FF',
                  color: selectedCount === 0 ? '#B4BFDC' : '#1a0900',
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
    <div style={{ position:'fixed', inset:0, background:'rgba(10,18,37,.50)',
      zIndex:9998, display:'flex', alignItems:'center', justifyContent:'center' }}>
      <div style={{ background:'#FFFFFF', border:`2px solid ${expired?'#DC2626':'#e0a030'}`,
        borderRadius:16, padding:36, maxWidth:400, width:'90%', textAlign:'center' }}>
        <div style={{ fontSize:44, marginBottom:12 }}>{expired ? '🔒' : '⏰'}</div>
        <div style={{ fontSize:17, fontWeight:800, color:expired?'#DC2626':'#e0a030', marginBottom:10 }}>
          {expired ? t('planExpiredTitle') : `Plan Expires in ${diffD} Day${diffD!==1?'s':''}`}
        </div>
        <div style={{ fontSize:13, color:'#7B8BB5', lineHeight:1.7, marginBottom:24 }}>
          {expired ? t('planExpiredMsg') : 'Your subscription is expiring soon. Contact your administrator to renew.'}
        </div>
        <button onClick={onDismiss}
          style={{ padding:'10px 24px', borderRadius:9, border:'none',
            background:expired?'rgba(224,85,85,.15)':'#0057FF',
            color:expired?'#DC2626':'#F0F4FF', fontWeight:800, fontSize:13,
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
  // Staff role gets a dedicated task portal — no access to admin shell
  if (user.role === 'staff') return <StaffPortal user={user} />;
  return <Shell user={user} />;
}

/* ─── Staff Portal wrapper (minimal shell for staff role) ── */
function StaffPortal({ user }) {
  const { logout } = useAuth();
  const [showSignOut, setShowSignOut] = React.useState(false);
  return (
    <div style={{ minHeight:'100vh', background:'var(--bg)' }}>
      {/* Minimal topbar */}
      <div style={{
        position:'sticky', top:0, zIndex:100,
        background:'var(--surface)', borderBottom:'1px solid rgba(0,87,255,.08)',
        padding:'10px 16px', display:'flex', alignItems:'center', gap:10,
        boxShadow:'0 2px 8px rgba(0,0,0,.06)',
      }}>
        <div style={{ flex:1, fontWeight:800, fontSize:14, color:'var(--blue-ult)' }}>
          📋 My Tasks
        </div>
        <div style={{ fontSize:12, color:'var(--text3)' }}>
          {user.name}
        </div>
        <button
          onClick={() => setShowSignOut(true)}
          style={{
            padding:'5px 12px', borderRadius:7, border:'1px solid rgba(220,38,38,.20)',
            background:'rgba(220,38,38,.05)', color:'var(--red)',
            fontSize:11, fontWeight:700, cursor:'pointer', fontFamily:'inherit',
          }}>
          🚪 Sign Out
        </button>
      </div>

      <StaffPortalPage />

      {showSignOut && (
        <div style={{ position:'fixed', inset:0, background:'rgba(10,18,37,.55)',
          zIndex:9999, display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}>
          <div style={{ background:'#FFFFFF', border:'1px solid rgba(224,85,85,.25)',
            borderRadius:16, padding:28, maxWidth:320, width:'100%', textAlign:'center',
            boxShadow:'0 20px 60px rgba(0,0,0,.7)' }}>
            <div style={{ fontSize:36, marginBottom:10 }}>🚪</div>
            <div style={{ fontSize:15, fontWeight:800, color:'var(--text)', marginBottom:6 }}>
              Sign out?
            </div>
            <div style={{ fontSize:12, color:'var(--text3)', marginBottom:20 }}>
              You'll need to log in again to see your tasks.
            </div>
            <div style={{ display:'flex', gap:10, justifyContent:'center' }}>
              <button className="btn btn-ghost" onClick={() => setShowSignOut(false)}>Stay</button>
              <button className="btn btn-danger" onClick={() => { setShowSignOut(false); logout(); }}>Sign Out</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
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
          background:'rgba(0,87,255,.08)', border:'1px solid rgba(0,87,255,.20)',
          borderRadius:8, padding:'5px 12px', color:'#0057FF', fontSize:11,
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
          background:'var(--surface)', border:'1px solid #E2E8FF',
          borderRadius:10, boxShadow:'0 8px 32px rgba(0,14,60,.12)',
          minWidth:155, width:'max-content', maxWidth:'calc(100vw - 20px)', zIndex:9999, overflow:'hidden',
          animation:'slideUp .15s ease',
        }}>
          {Object.entries(LANGUAGES).map(([code, info]) => (
            <button key={code}
              onClick={() => { setLanguage(code); setOpen(false); }}
              style={{
                display:'flex', alignItems:'center', gap:9, width:'100%',
                padding:'9px 14px', background: lang===code ? 'rgba(0,87,255,.08)' : 'none',
                border:'none', borderBottom:'1px solid rgba(0,87,255,.04)',
                color: lang===code ? 'var(--blue-ult)' : 'var(--text2)',
                fontSize:13, fontWeight: lang===code ? 800 : 400,
                cursor:'pointer', fontFamily:'inherit', textAlign:'left',
                transition:'background .1s',
              }}
              onMouseEnter={e => e.currentTarget.style.background='rgba(0,87,255,.04)'}
              onMouseLeave={e => e.currentTarget.style.background=lang===code?'rgba(0,87,255,.08)':'none'}>
              <span style={{ fontSize:16 }}>{info.flag}</span>
              <div>
                <div style={{ fontSize:12, fontWeight:700 }}>{info.nativeLabel}</div>
                <div style={{ fontSize:10, color:'var(--text3)' }}>{info.label}</div>
              </div>
              {lang===code && <span style={{ marginLeft:'auto', color:'var(--green)', fontSize:12 }}>✓</span>}
            </button>
          ))}
          <div style={{ padding:'7px 12px', fontSize:9, color:'var(--text3)', textAlign:'center', borderTop:'1px solid rgba(0,87,255,.05)' }}>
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
  const [showSignOut, setShowSignOut] = useState(false);
  const hasOrders = features.orders !== false;

  /* Ensure page is accessible */
  useEffect(() => {
    if (!navItems.find(n => n.key === page)) setPage(navItems[0]?.key || 'dashboard');
  }, []); // eslint-disable-line

  /* ── Notification bell state ─────────────────────────── */
  const [notifOpen,    setNotifOpen]    = useState(false);
  const [notifItems,   setNotifItems]   = useState([]);
  const [notifCount,   setNotifCount]   = useState(0);
  const [notifTab,     setNotifTab]     = useState(() => features.rooms !== false ? 'requests' : 'orders');
  const [notifOrders,  setNotifOrders]  = useState([]);

  /* ── Unified poller (replaces separate pollBadge + pollNotifications) ── */
  const pollAll = useCallback(async () => {
    // Skip polling when tab is hidden — saves ~50%+ server load
    if (document.visibilityState === 'hidden') return;
    try {
      const results = await Promise.allSettled([
        features.rooms !== false ? api.allRoomRequests({ limit: 30 }) : Promise.resolve({ data: [] }),
        hasOrders ? api.orders({ status: 'new' }) : Promise.resolve({ data: [] }),
      ]);
      const requests = results[0].status === 'fulfilled' ? (results[0].value?.data || []) : [];
      const newOrds  = results[1].status === 'fulfilled' ? (results[1].value?.data || []) : [];

      setNotifItems(requests);
      setNotifOrders(newOrds);
      setNotifCount(requests.filter(x => x.status === 'open').length + newOrds.length);

      // Badge + tab flash for new orders
      const cnt = newOrds.length;
      setCount(prev => {
        if (cnt > prev && cnt > 0) {
          document.title = `🔔 ${cnt} New Order${cnt>1?'s':''}! | SuvidhaSetu`;
          setTimeout(() => { document.title = 'SuvidhaSetu'; }, 6000);
          if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
          toast.native(
            `🔔 ${cnt} New Order${cnt > 1 ? 's' : ''} | SuvidhaSetu`,
            `You have ${cnt} new order${cnt > 1 ? 's' : ''} waiting for action.`,
            'new-orders'
          );
        } else if (cnt === 0) {
          document.title = 'SuvidhaSetu';
        }
        return cnt;
      });
    } catch (err) {
      console.error('Notification poll failed:', err);
    }
  }, [features.rooms, hasOrders, toast]);

  useEffect(() => {
    pollAll();
    const id = setInterval(pollAll, 15000);
    // Poll immediately when tab becomes visible again
    const onVisChange = () => { if (document.visibilityState === 'visible') pollAll(); };
    document.addEventListener('visibilitychange', onVisChange);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVisChange); };
  }, [pollAll]);

  async function handleResolveRequest(reqId) {
    try {
      await api.updateRoomRequest(reqId, { status: 'resolved' });
      pollAll();
    } catch (err) {
      console.error('Failed to resolve request:', err);
    }
  }

  return (
    <div className="app-shell">
      {!expiryDone && <PlanExpiryNotice user={user} onDismiss={() => setExpiryDone(true)} />}
      <StaleOrdersBanner user={user} />

      {/* ── Topbar ── */}
      <div className="topbar">
        <div className="topbar-brand">
          <div className="brand-crest" style={{background:'#fff',borderRadius:8,padding:'3px 8px',display:'flex',alignItems:'center',justifyContent:'center',flexShrink:0}}>
            <img src={LOGO_TOPBAR.src} alt="SuvidhaSetu" width={LOGO_TOPBAR.width} height={LOGO_TOPBAR.height} style={{objectFit:'contain',display:'block'}}/>
          </div>
        </div>

        <Clock />

        <div className="topbar-right">
          {/* ── Notification Bell ── */}
          <div style={{ position:'relative' }}>
            <button
              onClick={() => { setNotifOpen(o => !o); if (!notifOpen) pollAll(); }}
              title="Room Requests & Activity"
              style={{
                position:'relative', background:'var(--surface2)', border:'var(--bdr2)',
                borderRadius:'var(--r-md)', padding:'6px 10px', cursor:'pointer',
                color:'var(--text2)', fontSize:16, display:'flex', alignItems:'center',
                transition:'background .15s',
              }}
              onMouseEnter={e => e.currentTarget.style.background='var(--surface3)'}
              onMouseLeave={e => e.currentTarget.style.background='var(--surface2)'}
            >
              🔔
              {notifCount > 0 && (
                <span style={{
                  position:'absolute', top:-5, right:-5,
                  background:'#DC2626', color:'#fff',
                  borderRadius:'50%', width:18, height:18,
                  display:'flex', alignItems:'center', justifyContent:'center',
                  fontSize:10, fontWeight:900, lineHeight:1,
                }}>
                  {notifCount > 9 ? '9+' : notifCount}
                </span>
              )}
            </button>

            {/* Dropdown panel */}
            {notifOpen && (
              <>
                {/* Backdrop */}
                <div onClick={() => setNotifOpen(false)}
                  style={{ position:'fixed', inset:0, zIndex:199 }} />
                <div style={{
                  position:'absolute', top:'calc(100% + 8px)', right:0,
                  width:'min(360px, calc(100vw - 20px))', maxHeight:'min(500px, calc(100dvh - var(--top) - 80px))',
                  display:'flex', flexDirection:'column',
                  background:'var(--surface)', border:'1px solid var(--bdr-solid)',
                  borderRadius:14, boxShadow:'0 8px 32px rgba(10,18,37,.35)',
                  zIndex:200, overflow:'hidden',
                }}>
                  {/* Header */}
                  <div style={{
                    padding:'12px 16px', borderBottom:'1px solid rgba(0,87,255,.06)',
                    display:'flex', justifyContent:'space-between', alignItems:'center',
                    flexShrink:0,
                  }}>
                    <span style={{ fontWeight:800, fontSize:13, color:'var(--text)' }}>
                      🔔 Notifications
                    </span>
                    <div style={{ display:'flex', gap:6, alignItems:'center' }}>
                      {notifCount > 0 && (
                        <span style={{
                          background:'rgba(220,38,38,.12)', color:'#DC2626',
                          fontSize:10, fontWeight:800, padding:'2px 8px',
                          borderRadius:99,
                        }}>
                          {notifCount} pending
                        </span>
                      )}
                      <button onClick={pollAll}
                        style={{ background:'none', border:'none', cursor:'pointer',
                          color:'var(--text3)', fontSize:13 }}>↻</button>
                      <button onClick={() => setNotifOpen(false)}
                        style={{ background:'none', border:'none', cursor:'pointer',
                          color:'var(--text3)', fontSize:16 }}>×</button>
                    </div>
                  </div>

                  {/* Tabs */}
                  <div style={{ display:'flex', borderBottom:'1px solid rgba(0,87,255,.06)', flexShrink:0 }}>
                    {[
                      { id:'orders',   label:`🍽️ New Orders`,   count: notifOrders.length,  show: hasOrders },
                      { id:'requests', label:`🏨 Room Requests`, count: notifItems.filter(x=>x.status==='open').length, show: features.rooms !== false },
                    ].filter(t => t.show).map(t => (
                      <button key={t.id} onClick={() => setNotifTab(t.id)} style={{
                        flex:1, padding:'8px 4px', border:'none', cursor:'pointer',
                        background: notifTab===t.id ? 'var(--blue-s06)' : 'transparent',
                        borderBottom: notifTab===t.id ? '2px solid var(--blue)' : '2px solid transparent',
                        color: notifTab===t.id ? 'var(--blue)' : 'var(--text3)',
                        fontSize:11, fontWeight:700, fontFamily:'inherit',
                        display:'flex', alignItems:'center', justifyContent:'center', gap:5,
                        transition:'all .15s',
                      }}>
                        {t.label}
                        {t.count > 0 && (
                          <span style={{ background:'var(--red)', color:'#fff', borderRadius:99,
                            fontSize:9, fontWeight:900, padding:'1px 5px' }}>
                            {t.count}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>

                  {/* Content */}
                  <div style={{ flex:1, overflowY:'auto' }}>
                    {/* New Orders tab */}
                    {notifTab === 'orders' && (
                      notifOrders.length === 0 ? (
                        <div style={{ padding:24, textAlign:'center', color:'var(--text3)', fontSize:12 }}>
                          ✅ No new orders
                        </div>
                      ) : (
                        notifOrders.map(o => (
                          <div key={o.id} style={{
                            padding:'10px 16px', borderBottom:'1px solid rgba(0,87,255,.04)',
                            borderLeft:'3px solid var(--amber)',
                          }}>
                            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start' }}>
                              <div>
                                <div style={{ fontWeight:700, fontSize:12, color:'var(--text)', marginBottom:2 }}>
                                  {o.order_number}
                                  {o.table_number && <span style={{ color:'var(--text3)', fontWeight:400 }}> · Table {o.table_number}</span>}
                                </div>
                                <div style={{ fontSize:11, color:'var(--text3)' }}>
                                  {o.guest_name || o.order_type} · {(o.items||[]).length} items · ₹{Number(o.total_amount||0).toFixed(0)}
                                </div>
                              </div>
                              <button onClick={() => { setPage('orders'); setNotifOpen(false); }}
                                style={{ fontSize:10, padding:'3px 8px', borderRadius:6, border:'1px solid rgba(0,87,255,.2)',
                                  background:'var(--blue-s10)', color:'var(--blue)', cursor:'pointer', fontFamily:'inherit', fontWeight:700 }}>
                                View
                              </button>
                            </div>
                          </div>
                        ))
                      )
                    )}

                    {/* Room Requests tab */}
                    {notifTab === 'requests' && (
                      notifItems.length === 0 ? (
                        <div style={{ padding:24, textAlign:'center', color:'var(--text3)', fontSize:12 }}>
                          ✅ No open requests
                        </div>
                      ) : (
                        notifItems.map(req => {
                          const priColor = req.priority==='urgent'?'#DC2626':req.priority==='high'?'#e0a030':req.priority==='normal'?'#3B82F6':'var(--text3)';
                          const stColor  = req.status==='open'?'#e0a030':req.status==='in_progress'?'#3B82F6':'#059669';
                          const stIcon   = req.status==='open'?'⏳':req.status==='in_progress'?'🔄':'✅';
                          return (
                            <div key={req.id} style={{
                              padding:'10px 16px', borderBottom:'1px solid rgba(0,87,255,.04)',
                              borderLeft:`3px solid ${stColor}`,
                            }}>
                              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:4 }}>
                                <div style={{ flex:1, minWidth:0 }}>
                                  <div style={{ fontWeight:700, fontSize:12, color:'var(--text)', marginBottom:1 }}>
                                    🏨 Room {req.room_number}
                                    {req.guest_name && <span style={{ color:'var(--text3)', fontWeight:400 }}> · {req.guest_name}</span>}
                                  </div>
                                  <div style={{ fontSize:11, color:'var(--text2)', marginBottom:2 }}>{req.title}</div>
                                  <div style={{ display:'flex', gap:6, alignItems:'center' }}>
                                    <span style={{ fontSize:10, color:priColor, fontWeight:700,
                                      textTransform:'uppercase', letterSpacing:.5 }}>
                                      {req.priority}
                                    </span>
                                    <span style={{ fontSize:10, color:'var(--text3)' }}>
                                      {new Date(req.created_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}
                                    </span>
                                  </div>
                                </div>
                                <div style={{ display:'flex', flexDirection:'column', gap:4, marginLeft:8, flexShrink:0 }}>
                                  <span style={{
                                    background:`${stColor}22`, color:stColor,
                                    fontSize:9, fontWeight:800, padding:'2px 7px',
                                    borderRadius:99, textAlign:'center',
                                  }}>
                                    {stIcon} {req.status.replace('_',' ')}
                                  </span>
                                  {req.status !== 'resolved' && (
                                    <button
                                      onClick={() => handleResolveRequest(req.id)}
                                      style={{
                                        background:'rgba(5,150,105,.10)', color:'#059669',
                                        border:'1px solid rgba(5,150,105,.25)',
                                        borderRadius:6, padding:'2px 7px',
                                        fontSize:9, fontWeight:800, cursor:'pointer',
                                        fontFamily:'inherit',
                                      }}>
                                      ✓ Done
                                    </button>
                                  )}
                                </div>
                              </div>
                              {req.description && (
                                <div style={{ fontSize:10, color:'var(--text3)', lineHeight:1.4, marginTop:3 }}>
                                  {req.description}
                                </div>
                              )}
                            </div>
                          );
                        })
                      )
                    )}
                  </div>

                  <div style={{ padding:'8px 16px', borderTop:'1px solid rgba(0,87,255,.06)',
                    fontSize:10, color:'var(--text3)', textAlign:'center', flexShrink:0 }}>
                    Auto-refreshes every 15s
                  </div>
                </div>
              </>
            )}
          </div>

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

          <button className="sign-out-btn" onClick={() => setShowSignOut(true)}>
            🚪 <span className="sign-out-label">{t('signOut')}</span>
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
              onClick={() => setPage(item.key)}
              title={PAGE_SUB.en[item.key] || item.key}>
              <span className="nav-icon">{item.icon}</span>
              <span>{t(item.key)}</span>
              {item.key === 'orders' && newCount > 0 && (
                <span className="nav-badge">{newCount > 99 ? '99+' : newCount}</span>
              )}
            </div>
          ))}

          <div className="sidebar-footer">
            <div style={{ fontSize:10, color:'var(--text3)', lineHeight:1.9 }}>
              <div style={{ fontWeight:700, color:'var(--text2)' }}>{user.name}</div>
              <div style={{ textTransform:'uppercase', letterSpacing:1 }}>{user.role}</div>
              {user.plan && (
                <div style={{ color:'var(--blue-ult)', marginTop:2, fontSize:9,
                  textTransform:'uppercase', letterSpacing:1 }}>{user.plan}</div>
              )}
              <div style={{ marginTop:6, fontSize:9, color:'var(--text4)', lineHeight:1.7 }}>
                <div>Ctrl+K · search</div>
              </div>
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
          {page === 'import'    && <BulkImportPage />}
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

      {/* Sign-out confirmation — no window.confirm */}
      {showSignOut && (
        <div style={{ position:'fixed', inset:0, background:'rgba(10,18,37,.55)',
          zIndex:9999, display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}>
          <div style={{ background:'#FFFFFF', border:'1px solid rgba(224,85,85,.25)',
            borderRadius:16, padding:28, maxWidth:340, width:'100%', textAlign:'center',
            boxShadow:'0 20px 60px rgba(0,0,0,.7)' }}>
            <div style={{ fontSize:40, marginBottom:12 }}>🚪</div>
            <div style={{ fontSize:16, fontWeight:800, color:'var(--text)', marginBottom:8 }}>
              Sign out?
            </div>
            <div style={{ fontSize:12, color:'var(--text3)', marginBottom:22 }}>
              You'll need to log in again to access SuvidhaSetu.
            </div>
            <div style={{ display:'flex', gap:10, justifyContent:'center' }}>
              <button className="btn btn-ghost" onClick={() => setShowSignOut(false)}>
                Stay
              </button>
              <button className="btn btn-danger" onClick={() => { setShowSignOut(false); logout(); }}>
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Suvidha AI global chatbot (admin + manager only) ── */}
      <SuvidhaAI />
    </div>
  );
}