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

// Detect route — works with CRA's hash-less routing
function detectMode() {
  const path   = window.location.pathname;
  const params = new URLSearchParams(window.location.search);
  const mode   = params.get('mode');
  if (mode === 'superadmin' || path.startsWith('/superadmin')) return 'superadmin';
  if (path.startsWith('/menu') || mode === 'customer')         return 'customer';
  // QR links: /qr/slug/tableQrToken
  if (path.startsWith('/qr/'))                                  return 'customer';
  // Room QR: /room/:qrToken (guest service request portal)
  if (path.startsWith('/room/'))                                return 'room';
  return 'hotel';
}

function buildNav(role, features = {}) {
  const all = [
    { key:'dashboard', icon:'⚡', label:'Dashboard', roles:['admin','manager'] },
    { key:'orders',    icon:'📋', label:'Orders',    roles:['admin','manager','cashier','staff'], feat:'orders' },
    { key:'menu',      icon:'🍴', label:'Menu',      roles:['admin','manager'] },
    { key:'rooms',     icon:'🏨', label:'Rooms',     roles:['admin','manager','cashier'], feat:'rooms' },
    { key:'reports',   icon:'📊', label:'Reports',   roles:['admin','manager'], feat:'reports' },
    { key:'staff',     icon:'👥', label:'Staff',     roles:['admin'] },
  ];
  return all.filter(i => i.roles.includes(role) && (!i.feat || features[i.feat] !== false));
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

// ── Plan Expiry Modal ─────────────────────────────────────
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
      height:'100vh', background:'var(--ink)', color:'var(--gold-lt)', fontSize:14 }}>
      Loading…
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
  const [page, setPage]             = useState(navItems[0]?.key || 'orders');
  const [newCount, setCount]        = useState(0);
  const [expiryDone, setExpiryDone] = useState(false);

  const pollBadge = useCallback(async () => {
    if (features.orders === false) return;
    try { const r = await api.orders({ status:'new' }); setCount(r.data?.length || 0); } catch {}
  }, [features.orders]);

  useEffect(() => {
    pollBadge();
    const id = setInterval(pollBadge, 8000);
    return () => clearInterval(id);
  }, [pollBadge]);

  function handleLogout() {
    if (window.confirm('Sign out?')) logout();
  }

  return (
    <div className="app-shell">
      {!expiryDone && <PlanExpiryNotice user={user} onDismiss={() => setExpiryDone(true)} />}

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
          <button onClick={() => switchLang(lang === 'en' ? 'hi' : 'en')}
            title="Switch Language / भाषा बदलें"
            style={{
              background:'rgba(201,147,58,.12)', border:'1px solid rgba(201,147,58,.2)',
              borderRadius:8, padding:'4px 10px', color:'var(--gold-lt)', fontSize:11,
              fontWeight:700, cursor:'pointer', fontFamily:'inherit', letterSpacing:.5,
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
          {page === 'orders'    && <OrdersPage />}
          {page === 'menu'      && <MenuPage />}
          {page === 'rooms'     && <RoomsPage />}
          {page === 'reports'   && <ReportsPage />}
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