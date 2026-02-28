import { useState, useEffect, useCallback } from 'react';
import { useAuth } from './context/AuthContext';
import { useToast } from './context/ToastContext';
import { useLang } from './context/LangContext';
import { Clock } from './components/shared';
import { api }  from './utils/api';

import LoginPage       from './pages/admin/LoginPage';
import CustomerMenuPage  from './pages/customer/CustomerMenuPage';
import CustomerRoomPage  from './pages/customer/customerroompage';
import DashboardPage   from './pages/admin/DashboardPage';
import OrdersPage      from './pages/admin/OrdersPage';
import MenuPage        from './pages/admin/MenuPage';
import RoomsPage       from './pages/admin/RoomsPage';
import ReportsPage     from './pages/admin/ReportsPage';
import StaffPage       from './pages/admin/StaffPage';
import SuperAdminApp   from './pages/super/SuperAdminApp';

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

function buildNav(role, features = {}) {
  const hasOrders  = features.orders  !== false;
  const hasRooms   = features.rooms   !== false;
  const hasReports = features.reports !== false;

  const all = [
    { key:'dashboard', icon:'⚡', label:'Dashboard', roles:['admin','manager'] },
    { key:'orders',    icon:'📋', label:'Orders',    roles:['admin','manager','cashier','staff'], show: hasOrders },
    { key:'menu',      icon:'🍴', label:'Menu',      roles:['admin','manager'],                  show: hasOrders },
    { key:'rooms',     icon:'🏨', label:'Rooms',     roles:['admin','manager','cashier'],         show: hasRooms  },
    { key:'reports',   icon:'📊', label:'Reports',   roles:['admin','manager'],                  show: hasReports },
    { key:'staff',     icon:'👥', label:'Staff',     roles:['admin'] },
  ];
  return all.filter(i => i.roles.includes(role) && i.show !== false);
}

const PAGE_TITLES = {
  dashboard:'⚡ Dashboard', orders:'📋 Orders', menu:'🍴 Menu Management',
  rooms:'🏨 Room Management', reports:'📊 Reports & Analytics', staff:'👥 Staff Management',
};
const PAGE_SUBS = {
  dashboard:'Live operations overview', orders:'Manage all orders',
  menu:'Items, categories & stock',     rooms:'Check-in, checkout & ledger',
  reports:'Sales, GST & analytics',     staff:'User accounts & access',
};

/* ── Stale Orders Notification Banner ───────────────────── */
function StaleOrdersBanner({ user, onGoToOrders }) {
  const { t } = useLang();
  const [stale, setStale] = useState([]);
  const [dismissed, setDismissed] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [showDetail, setShowDetail] = useState(false);

  const isAdmin = ['admin','manager'].includes(user?.role);
  const hasOrders = user?.features?.orders !== false;

  useEffect(() => {
    if (!isAdmin || !hasOrders) return;
    // Check for stale orders every 5 minutes
    checkStale();
    const id = setInterval(checkStale, 5 * 60 * 1000);
    return () => clearInterval(id);
  }, [isAdmin, hasOrders]);

  async function checkStale() {
    try {
      const r = await api.staleOrders();
      setStale(r.data || []);
      if ((r.data?.length || 0) > 0) setDismissed(false);
    } catch {}
  }

  async function completeAll() {
    setCompleting(true);
    try {
      await api.bulkComplete({ order_ids: stale.map(o => o.id) });
      setStale([]);
      setDismissed(true);
    } catch(e) {}
    finally { setCompleting(false); }
  }

  if (!isAdmin || !hasOrders || dismissed || stale.length === 0) return null;

  return (
    <div style={{
      position:'fixed', top:0, left:0, right:0, zIndex:200,
      background:'linear-gradient(90deg, rgba(224,160,48,.95), rgba(201,147,58,.90))',
      borderBottom:'1px solid rgba(255,248,230,.2)',
      display:'flex', alignItems:'center', gap:12, padding:'8px 16px',
      boxShadow:'0 4px 20px rgba(0,0,0,.4)',
      animation:'slideDown .3s ease',
    }}>
      <span style={{ fontSize:18, flexShrink:0 }}>⏰</span>
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ fontSize:12, fontWeight:800, color:'#1a0e00' }}>
          {t('staleOrdersTitle')}
        </div>
        <div style={{ fontSize:11, color:'rgba(26,14,0,.7)' }}>
          <strong>{stale.length}</strong> {t('staleOrdersMsg')}
        </div>
      </div>
      <div style={{ display:'flex', gap:6, flexShrink:0 }}>
        <button onClick={() => setShowDetail(v => !v)}
          style={{ padding:'5px 12px', borderRadius:8, fontSize:11, fontWeight:700,
            background:'rgba(26,14,0,.15)', border:'1px solid rgba(26,14,0,.2)',
            color:'#1a0e00', cursor:'pointer', fontFamily:'inherit' }}>
          👁 {t('reviewOrders')} ({stale.length})
        </button>
        <button onClick={completeAll} disabled={completing}
          style={{ padding:'5px 12px', borderRadius:8, fontSize:11, fontWeight:700,
            background:'#1a0e00', border:'none', color:'#e8b860',
            cursor:'pointer', fontFamily:'inherit', opacity: completing ? .7 : 1 }}>
          {completing ? '⏳' : '✓'} {t('markCompleted')}
        </button>
        <button onClick={() => setDismissed(true)}
          style={{ padding:'4px 8px', borderRadius:6, fontSize:13,
            background:'none', border:'none', color:'rgba(26,14,0,.5)',
            cursor:'pointer', fontWeight:900 }}>✕</button>
      </div>

      {/* Detail dropdown */}
      {showDetail && (
        <div style={{
          position:'absolute', top:'100%', left:0, right:0,
          background:'rgba(20,16,10,.97)', borderBottom:'1px solid rgba(201,147,58,.3)',
          maxHeight:240, overflowY:'auto', zIndex:201,
        }}>
          <div style={{ padding:'10px 16px', fontSize:11, color:'var(--cream4)',
            borderBottom:'1px solid rgba(255,248,230,.06)' }}>
            These orders need your attention — they are from previous days and still open:
          </div>
          {stale.map(o => (
            <div key={o.id} style={{ display:'flex', alignItems:'center', gap:12,
              padding:'8px 16px', borderBottom:'1px solid rgba(255,248,230,.04)',
              fontSize:12 }}>
              <span style={{ fontFamily:'monospace', color:'var(--cream4)', fontSize:10 }}>
                {o.order_number}
              </span>
              <span style={{ fontWeight:700, color:'var(--amber)' }}>
                {o.table_number ? `Table ${o.table_number}` :
                 o.room_number  ? `Room ${o.room_number}` : o.order_type}
              </span>
              {o.guest_name && (
                <span style={{ color:'var(--cream3)' }}>{o.guest_name}</span>
              )}
              <span style={{ color:'var(--cream4)', fontSize:10 }}>
                {new Date(o.created_at).toLocaleDateString('en-IN',{day:'numeric',month:'short'})}
              </span>
              <span className={`badge badge-${o.status}`} style={{ marginLeft:'auto' }}>{o.status}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── Plan Expiry Modal ─────────────────────────────────────── */
function PlanExpiryNotice({ user, onDismiss }) {
  const { t } = useLang();
  if (!user?.plan_expires_at) return null;
  const exp   = new Date(user.plan_expires_at);
  const diffD = Math.ceil((exp - Date.now()) / 86400000);
  if (diffD > 7) return null;
  const expired = diffD <= 0;
  return (
    <div style={{
      position:'fixed', inset:0, background:'rgba(0,0,0,.75)',
      zIndex:9999, display:'flex', alignItems:'center', justifyContent:'center',
    }}>
      <div style={{
        background:'var(--card2)', border:`2px solid ${expired?'var(--red)':'var(--amber)'}`,
        borderRadius:'var(--r-xl)', padding:36, maxWidth:400, width:'90%', textAlign:'center',
        boxShadow:'var(--sh-lg)',
      }}>
        <div style={{ fontSize:48, marginBottom:12 }}>{expired ? '🔒' : '⏰'}</div>
        <div style={{ fontSize:18, fontWeight:800, color:expired?'var(--red)':'var(--amber)', marginBottom:10 }}>
          {expired ? t('planExpiredTitle') : `Plan Expires in ${diffD} Day${diffD!==1?'s':''}`}
        </div>
        <div style={{ fontSize:13, color:'var(--cream3)', lineHeight:1.7, marginBottom:24 }}>
          {expired ? t('planExpiredMsg') : 'Your subscription is expiring soon. Contact your administrator to renew.'}
        </div>
        {!expired
          ? <button className="btn btn-primary" onClick={onDismiss}>Continue Working</button>
          : <button className="btn btn-ghost"   onClick={onDismiss}>{t('contactAdmin')}</button>
        }
      </div>
    </div>
  );
}

export default function App() {
  const mode = detectMode();
  if (mode === 'superadmin') return <SuperAdminApp />;
  if (mode === 'customer')   return <CustomerMenuPage />;
  if (mode === 'room')       return <CustomerRoomPage />;
  return <HotelApp />;
}

function HotelApp() {
  const { user, loading } = useAuth();

  if (loading) return (
    <div style={{ display:'flex', alignItems:'center', justifyContent:'center',
      height:'100vh', background:'var(--ink)', flexDirection:'column', gap:20 }}>
      {/* Animated hotel loader */}
      <div style={{ position:'relative', width:80, height:80 }}>
        <svg width="80" height="80" viewBox="0 0 80 80">
          <circle cx="40" cy="40" r="28" fill="none" stroke="rgba(201,147,58,0.15)" strokeWidth="4"/>
          <circle cx="40" cy="40" r="28" fill="none" stroke="#c9933a" strokeWidth="4"
            strokeLinecap="round" strokeDasharray="55 120"
            style={{ animation:'spin 1.1s linear infinite', transformOrigin:'40px 40px' }}/>
        </svg>
        <div style={{ position:'absolute', inset:0, display:'flex', alignItems:'center',
          justifyContent:'center', fontSize:24 }}>🏨</div>
      </div>
      <div style={{ color:'var(--cream4)', fontSize:12, letterSpacing:2, textTransform:'uppercase' }}>
        Hotel POS
      </div>
    </div>
  );

  if (!user) return <LoginPage />;
  return <Shell user={user} />;
}

function Shell({ user }) {
  const toast    = useToast();
  const { logout } = useAuth();
  const { lang, t, switchLang } = useLang();
  const features = user.features || {};
  const navItems = buildNav(user.role, features);

  // Default to first available nav item
  const [page, setPage]             = useState(() => navItems[0]?.key || 'dashboard');
  const [newCount, setCount]        = useState(0);
  const [expiryDone, setExpiryDone] = useState(false);
  const [hasStale, setHasStale]     = useState(false);

  const hasOrders = features.orders !== false;

  const pollBadge = useCallback(async () => {
    if (!hasOrders) return;
    try {
      const r = await api.orders({ status:'new' });
      setCount(r.data?.length || 0);
    } catch {}
  }, [hasOrders]);

  useEffect(() => {
    pollBadge();
    const id = setInterval(pollBadge, 8000);
    return () => clearInterval(id);
  }, [pollBadge]);

  function handleLogout() {
    if (window.confirm('Sign out?')) logout();
  }

  // Ensure page is valid for this user's features
  useEffect(() => {
    if (!navItems.find(n => n.key === page)) {
      setPage(navItems[0]?.key || 'dashboard');
    }
  }, [navItems, page]);

  return (
    <div className="app-shell" style={{ paddingTop: hasStale ? 42 : 0 }}>
      {!expiryDone && <PlanExpiryNotice user={user} onDismiss={() => setExpiryDone(true)} />}
      <StaleOrdersBanner user={user} onGoToOrders={() => setPage('orders')} />

      {/* Topbar */}
      <div className="topbar">
        <div className="topbar-brand">
          <div className="brand-crest">🏨</div>
          <div className="brand-text">
            <div className="brand-name">{user.tenant_name || 'Hotel POS'}</div>
            <div className="brand-sub">Hotel POS</div>
          </div>
        </div>
        <Clock />
        <div className="topbar-right">
          {/* Language toggle */}
          <button onClick={() => switchLang()}
            title="Switch Language / भाषा बदलें"
            style={{
              background:'rgba(201,147,58,.12)', border:'1px solid rgba(201,147,58,.2)',
              borderRadius:8, padding:'4px 12px', color:'var(--gold-lt)', fontSize:11,
              fontWeight:800, cursor:'pointer', fontFamily:'inherit', letterSpacing:.5,
              transition:'all .15s',
            }}>
            {lang === 'en' ? 'हिं' : 'EN'}
          </button>
          <div className="topbar-user">
            <div className="user-av">{user.name?.[0]?.toUpperCase()}</div>
            <div>
              <div className="user-nm">{user.name}</div>
              <div className="user-rl">{user.role}{user.assigned_floor ? ` · Floor ${user.assigned_floor}` : ''}</div>
            </div>
          </div>
          <button className="sign-out-btn" onClick={handleLogout}>🚪 {t('signOut')}</button>
        </div>
      </div>

      {/* Body */}
      <div className="main-body">
        <nav className="sidebar">
          <div className="sidebar-section">Navigation</div>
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
            <div style={{ fontSize:10, color:'var(--cream4)', lineHeight:1.8 }}>
              <div>{user.name}</div>
              <div style={{ textTransform:'uppercase', letterSpacing:'1px' }}>{user.role}</div>
              {user.plan && <div style={{ color:'var(--gold-lt)', marginTop:2, fontSize:9 }}>{user.plan}</div>}
            </div>
          </div>
        </nav>

        <div className="page-area">
          <div className="page-hd">
            <div>
              <div className="page-title">{PAGE_TITLES[page] || page}</div>
              <div className="page-sub">{PAGE_SUBS[page] || ''}</div>
            </div>
          </div>
          {page === 'dashboard' && <DashboardPage features={features} />}
          {page === 'orders'    && hasOrders && <OrdersPage />}
          {page === 'menu'      && hasOrders && <MenuPage />}
          {page === 'rooms'     && features.rooms !== false && <RoomsPage />}
          {page === 'reports'   && features.reports !== false && <ReportsPage />}
          {page === 'staff'     && <StaffPage />}
        </div>
      </div>

      {/* Mobile bottom nav */}
      <nav className="mobile-nav">
        {navItems.map(item => (
          <div key={item.key}
            className={`mobile-nav-item${page === item.key ? ' active' : ''}`}
            onClick={() => setPage(item.key)}>
            {item.key === 'orders' && newCount > 0 && (
              <span className="mobile-nav-badge">{newCount > 9 ? '9+' : newCount}</span>
            )}
            <span className="nav-icon">{item.icon}</span>
            <span>{t(item.key).slice(0, 6)}</span>
          </div>
        ))}
      </nav>
    </div>
  );
}