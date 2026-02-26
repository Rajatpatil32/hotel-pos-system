import { useState, useEffect, useCallback } from 'react';
import { useAuth } from './context/AuthContext';
import { useToast } from './context/ToastContext';
import { Clock }   from './components/shared';
import { api }     from './utils/api';

import LoginPage       from './pages/admin/LoginPage';
import CustomerMenuPage from './pages/customer/CustomerMenuPage';
import DashboardPage   from './pages/admin/DashboardPage';
import OrdersPage      from './pages/admin/OrdersPage';
import MenuPage        from './pages/admin/MenuPage';
import RoomsPage       from './pages/admin/RoomsPage';
import ReportsPage     from './pages/admin/ReportsPage';
import StaffPage       from './pages/admin/StaffPage';
import SuperAdminApp   from './pages/super/SuperAdminApp';

// ── Nav items per role — respects feature flags ─────────────
function buildNav(role, features={}) {
  const all = [
    { key:'dashboard', icon:'⚡', label:'Dashboard', roles:['admin','manager'] },
    { key:'orders',    icon:'📋', label:'Orders',    roles:['admin','manager','cashier'], feat:'orders' },
    { key:'menu',      icon:'🍴', label:'Menu',      roles:['admin','manager'] },
    { key:'rooms',     icon:'🏨', label:'Rooms',     roles:['admin','manager','cashier'], feat:'rooms' },
    { key:'reports',   icon:'📊', label:'Reports',   roles:['admin','manager'], feat:'reports' },
    { key:'staff',     icon:'👥', label:'Staff',     roles:['admin'] },
  ];
  return all.filter(item =>
    item.roles.includes(role) && (!item.feat || features[item.feat] !== false)
  );
}

const PAGE_TITLES = {
  dashboard: '⚡ Dashboard',
  orders:    '📋 Orders',
  menu:      '🍴 Menu Management',
  rooms:     '🏨 Room Management',
  reports:   '📊 Reports & Analytics',
  staff:     '👥 Staff Management',
};

export default function App() {
  const { user, loading, logout } = useAuth();

  // Super-admin route
  if (window.location.pathname.startsWith('/superadmin') ||
      new URLSearchParams(window.location.search).get('mode') === 'superadmin') {
    return <SuperAdminApp/>;
  }

  // Customer QR menu
  const isCustomerMode = window.location.pathname === '/menu' ||
    new URLSearchParams(window.location.search).get('mode') === 'customer';
  if (isCustomerMode) return <CustomerMenuPage/>;

  if (loading) {
    return (
      <div style={{ display:'flex', alignItems:'center', justifyContent:'center',
        height:'100vh', background:'var(--ink)', color:'var(--gold-lt)', fontSize:14 }}>
        Loading…
      </div>
    );
  }

  if (!user) return <LoginPage/>;
  return <Shell user={user} logout={logout}/>;
}

function Shell({ user, logout }) {
  const toast    = useToast();
  const features = user.features || {};
  const navItems = buildNav(user.role, features);
  const [page, setPage]      = useState(navItems[0]?.key || 'orders');
  const [newCount, setCount] = useState(0);

  const pollBadge = useCallback(async () => {
    try { const r = await api.orders({ status:'new' }); setCount(r.data?.length||0); } catch {}
  }, []);

  useEffect(() => {
    if (features.orders !== false) {
      pollBadge();
      const id = setInterval(pollBadge, 8000);
      return () => clearInterval(id);
    }
  }, [pollBadge]);

  function handleLogout() {
    if (window.confirm('Sign out?')) { logout(); toast('Signed out','info'); }
  }

  return (
    <div className="app-shell">
      {/* Topbar */}
      <div className="topbar">
        <div className="topbar-brand">
          <div className="brand-crest">🏨</div>
          <div className="brand-text">
            <div className="brand-name">{user.tenant_name || process.env.REACT_APP_HOTEL_NAME || 'Grand Palace'}</div>
            <div className="brand-sub">Hotel POS</div>
          </div>
        </div>
        <Clock/>
        <div className="topbar-right">
          <div className="topbar-user">
            <div className="user-av">{user.name?.[0]?.toUpperCase()}</div>
            <div>
              <div className="user-nm">{user.name}</div>
              <div className="user-rl">{user.role}</div>
            </div>
          </div>
          <button className="sign-out-btn" onClick={handleLogout}>🚪 Sign Out</button>
        </div>
      </div>

      {/* Body */}
      <div className="main-body">
        {/* Sidebar */}
        <nav className="sidebar">
          <div className="sidebar-section">Navigation</div>
          {navItems.map(item => (
            <div key={item.key}
              className={`nav-item${page===item.key?' active':''}`}
              onClick={()=>setPage(item.key)}>
              <span className="nav-icon">{item.icon}</span>
              <span>{item.label}</span>
              {item.key==='orders' && newCount>0 && (
                <span className="nav-badge">{newCount>99?'99+':newCount}</span>
              )}
            </div>
          ))}
          <div className="sidebar-footer">
            <div style={{ fontSize:10, color:'var(--cream4)', lineHeight:1.8 }}>
              <div>{user.name}</div>
              <div style={{ textTransform:'uppercase', letterSpacing:'1px' }}>{user.role}</div>
              {user.plan && <div style={{ color:'var(--gold-lt)', marginTop:2 }}>{user.plan}</div>}
            </div>
          </div>
        </nav>

        {/* Page area */}
        <div className="page-area">
          <div className="page-hd">
            <div>
              <div className="page-title">{PAGE_TITLES[page]||page}</div>
              <div className="page-sub">
                {page==='dashboard' && 'Live operations overview'}
                {page==='orders'    && 'Manage all orders'}
                {page==='menu'      && 'Items, categories & stock'}
                {page==='rooms'     && 'Check-in, checkout & ledger'}
                {page==='reports'   && 'Sales, GST & analytics'}
                {page==='staff'     && 'User accounts & access'}
              </div>
            </div>
          </div>
          {page==='dashboard' && <DashboardPage/>}
          {page==='orders'    && <OrdersPage/>}
          {page==='menu'      && <MenuPage/>}
          {page==='rooms'     && <RoomsPage/>}
          {page==='reports'   && <ReportsPage/>}
          {page==='staff'     && <StaffPage/>}
        </div>
      </div>

      {/* Mobile bottom nav */}
      <nav className="mobile-nav">
        {navItems.map(item => (
          <div key={item.key}
            className={`mobile-nav-item${page===item.key?' active':''}`}
            onClick={()=>setPage(item.key)}>
            {item.key==='orders' && newCount>0 && (
              <span className="mobile-nav-badge">{newCount>9?'9+':newCount}</span>
            )}
            <span className="nav-icon">{item.icon}</span>
            <span>{item.label.slice(0,6)}</span>
          </div>
        ))}
      </nav>
    </div>
  );
}