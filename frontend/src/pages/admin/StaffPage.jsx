import { useState, useEffect, useCallback } from 'react';
import { api } from '../../utils/api';
import { Badge, Modal, EmptyState, Spinner, Field } from '../../components/shared';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { useLang } from '../../context/LangContext';

const STAFF_ROLES = [
  { k:'housekeeping', label:'Housekeeping', icon:'🧹' },
  { k:'kitchen',      label:'Kitchen',      icon:'🍳' },
  { k:'maintenance',  label:'Maintenance',  icon:'🔧' },
  { k:'reception',    label:'Reception',    icon:'🛎️' },
  { k:'security',     label:'Security',     icon:'🔒' },
  { k:'manager',      label:'Manager',      icon:'📋' },
  { k:'other',        label:'Other',        icon:'👤' },
];

/* ── StaffPage ──────────────────────────────────────────────
   Two tabs:
   1. "Operational Staff" — staff table (housekeeping, kitchen, etc.)
      This is used for assign-staff on orders/rooms.
   2. "System Accounts"   — users table (login accounts)
────────────────────────────────────────────────────────── */
export default function StaffPage() {
  const toast        = useToast();
  const { t }        = useLang();
  const { user: me } = useAuth();
  const [tab,        setTab]       = useState('staff'); // 'staff' | 'accounts'

  // Operational staff state
  const [staffList,  setStaffList] = useState([]);
  const [staffLoad,  setStaffLoad] = useState(true);
  const [assignments, setAssignments] = useState({ orders:{}, rooms:{} }); // staffId → active assignments
  const [showAdd,    setShowAdd]   = useState(false);
  const [editStaff,  setEditStaff] = useState(null);
  const [confirmDel, setConfirmDel]= useState(null);
  const [grantLogin, setGrantLogin]= useState(null); // staff record to grant login to

  // System accounts state
  const [users,      setUsers]     = useState([]);
  const [usersLoad,  setUsersLoad] = useState(true);
  const [showAddUser,setShowAddUser]= useState(false);
  const [editUser,   setEditUser]  = useState(null);

  const isAdmin = me?.role === 'admin';
  const isManager = me?.role === 'manager';
  const canManage = isAdmin || isManager;

  // ── Load staff ─────────────────────────────────────────
  const loadStaff = useCallback(async () => {
    setStaffLoad(true);
    try {
      const [staffRes, ordersRes, roomsRes] = await Promise.all([
        api.listStaff(),
        api.orders({ limit: 200 }),
        api.rooms(),
      ]);
      setStaffList(staffRes.data || []);

      // Build assignment map: staffId → { orders:[], rooms:[] }
      const map = { orders:{}, rooms:{} };
      for (const o of (ordersRes.data || [])) {
        if (o.assigned_staff_id && !['completed','cancelled'].includes(o.status)) {
          if (!map.orders[o.assigned_staff_id]) map.orders[o.assigned_staff_id] = [];
          map.orders[o.assigned_staff_id].push(o);
        }
      }
      for (const r of (roomsRes.data || [])) {
        if (r.assigned_staff_id) {
          if (!map.rooms[r.assigned_staff_id]) map.rooms[r.assigned_staff_id] = [];
          map.rooms[r.assigned_staff_id].push(r);
        }
      }
      setAssignments(map);
    } catch(e) { toast(e.message, 'error'); }
    finally { setStaffLoad(false); }
  }, []);

  // ── Load system users ──────────────────────────────────
  const loadUsers = useCallback(async () => {
    setUsersLoad(true);
    try {
      const r = await api.listUsers();
      setUsers(r.data || []);
    } catch(e) { toast(e.message, 'error'); }
    finally { setUsersLoad(false); }
  }, []);

  useEffect(() => { loadStaff(); loadUsers(); }, [loadStaff, loadUsers]);

  async function handleToggleUser(user) {
    if (user.id === me?.id) { toast('Cannot disable your own account', 'error'); return; }
    try {
      await api.toggleUser(user.id);
      toast(`${user.name} ${user.is_active ? 'disabled' : 'enabled'}`, 'info');
      loadUsers();
    } catch(e) { toast(e.message, 'error'); }
  }

  async function handleDeleteStaff(s) {
    try {
      await api.deleteStaff(s.id);
      toast(`${s.name} removed`, 'info');
      setConfirmDel(null);
      loadStaff();
    } catch(e) {
      toast(e.message, 'error');
      setConfirmDel(null);
    }
  }

  const ROLE_COLOR = { admin:'var(--red)', manager:'var(--amber)', cashier:'var(--green)' };

  const activeStaff   = staffList.filter(s => s.is_active);
  const inactiveStaff = staffList.filter(s => !s.is_active);

  return (
    <div className="page-body">

      {/* ── Tab switcher ── */}
      <div style={{ display:'flex', gap:6, marginBottom:18 }}>
        <button className={`btn${tab==='staff'?' btn-primary':' btn-ghost'}`}
          onClick={() => setTab('staff')}>
          👷 Operational Staff {staffList.length > 0 && `(${staffList.length})`}
        </button>
        {canManage && (
          <button className={`btn${tab==='accounts'?' btn-primary':' btn-ghost'}`}
            onClick={() => setTab('accounts')}>
            🔐 System Accounts {users.length > 0 && `(${users.length})`}
          </button>
        )}
      </div>

      {/* ═══════════════════════════════════════════
          TAB 1: OPERATIONAL STAFF
          Used for order/room assignment tracking
      ═══════════════════════════════════════════ */}
      {tab === 'staff' && (
        <>
          {canManage && (
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:16 }}>
              <div style={{ fontSize:12, color:'var(--text3)' }}>
                Staff assigned to orders and rooms.{' '}
                <span style={{ color:'var(--blue-ult)', fontWeight:600 }}>
                  Use 🔐 Grant Login to give a staff member portal access.
                </span>
              </div>
              <button className="btn btn-primary" onClick={() => setShowAdd(true)}>
                + Add Staff
              </button>
            </div>
          )}

          {staffLoad ? (
            <div style={{ display:'flex', justifyContent:'center', padding:32 }}>
              <Spinner size={28}/>
            </div>
          ) : staffList.length === 0 ? (
            <div style={{ textAlign:'center', padding:'40px 20px' }}>
              <div style={{ fontSize:40, marginBottom:12 }}>👷</div>
              <div style={{ fontSize:14, fontWeight:700, color:'var(--text)', marginBottom:6 }}>
                No operational staff yet
              </div>
              <div style={{ fontSize:12, color:'var(--text3)', marginBottom:20 }}>
                Add housekeeping, kitchen, and maintenance staff here.<br/>
                They can be assigned to orders and rooms for tracking.
              </div>
              {canManage && (
                <button className="btn btn-primary" onClick={() => setShowAdd(true)}>
                  + Add First Staff Member
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Active Staff */}
              <div className="form-section" style={{ display:'flex', alignItems:'center', gap:8, marginBottom:10 }}>
                Active Staff
                <span style={{ fontSize:10, fontWeight:800, padding:'2px 8px', borderRadius:99,
                  background:'rgba(5,150,105,.09)', color:'var(--green)',
                  border:'1px solid rgba(5,150,105,.16)' }}>{activeStaff.length}</span>
              </div>

              <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(280px,1fr))', gap:10, marginBottom:20 }}>
                {activeStaff.map(s => (
                  <StaffCard key={s.id} staff={s} canManage={canManage} isAdmin={isAdmin}
                    activeOrders={assignments.orders[s.id] || []}
                    activeRooms={assignments.rooms[s.id] || []}
                    onEdit={() => setEditStaff(s)}
                    onDelete={() => setConfirmDel(s)}
                    onGrantLogin={() => setGrantLogin(s)}
                    onRevokeLogin={async () => {
                      try {
                        await api.revokeStaffLogin(s.id);
                        toast(`Login access revoked for ${s.name}`, 'info');
                        loadStaff();
                      } catch(e) { toast(e.message, 'error'); }
                    }}
                    onToggle={async () => {
                      try {
                        await api.updateStaff(s.id, { is_active: false });
                        toast(`${s.name} deactivated`, 'info');
                        loadStaff();
                      } catch(e) { toast(e.message, 'error'); }
                    }} />
                ))}
              </div>

              {/* Inactive Staff */}
              {inactiveStaff.length > 0 && (
                <>
                  <div className="form-section" style={{ display:'flex', alignItems:'center', gap:8, marginBottom:10, opacity:.7 }}>
                    Inactive Staff
                    <span style={{ fontSize:10, fontWeight:800, padding:'2px 8px', borderRadius:99,
                      background:'var(--surface2)', color:'var(--text3)' }}>{inactiveStaff.length}</span>
                  </div>
                  <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(280px,1fr))', gap:10, opacity:.65 }}>
                    {inactiveStaff.map(s => (
                      <StaffCard key={s.id} staff={s} canManage={canManage} isAdmin={isAdmin}
                    activeOrders={assignments.orders[s.id] || []}
                    activeRooms={assignments.rooms[s.id] || []}
                        onEdit={() => setEditStaff(s)}
                        onDelete={() => setConfirmDel(s)}
                        onGrantLogin={() => setGrantLogin(s)}
                        onRevokeLogin={async () => {
                          try {
                            await api.revokeStaffLogin(s.id);
                            toast(`Login access revoked for ${s.name}`, 'info');
                            loadStaff();
                          } catch(e) { toast(e.message, 'error'); }
                        }}
                        onToggle={async () => {
                          try {
                            await api.updateStaff(s.id, { is_active: true });
                            toast(`${s.name} reactivated`, 'success');
                            loadStaff();
                          } catch(e) { toast(e.message, 'error'); }
                        }} />
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}

      {/* ═══════════════════════════════════════════
          TAB 2: SYSTEM ACCOUNTS
          Login accounts for the POS dashboard
      ═══════════════════════════════════════════ */}
      {tab === 'accounts' && canManage && (
        <>
          {isAdmin && (
            <div style={{ display:'flex', justifyContent:'flex-end', marginBottom:16 }}>
              <button className="btn btn-primary" onClick={() => setShowAddUser(true)}>
                + {t('addStaff')}
              </button>
            </div>
          )}

          {usersLoad ? (
            <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28}/></div>
          ) : (
            <div className="card">
              <div className="card-hd">{t('staffAccounts')} ({users.length})</div>
              {users.length === 0 ? (
                <div style={{ padding:20 }}><EmptyState icon="👥" message="No accounts found" /></div>
              ) : (
                <div style={{ overflowX:'auto', WebkitOverflowScrolling:'touch' }}>
                  <table className="data-table" style={{ minWidth: 560 }}>
                    <thead>
                      <tr>
                        <th>{t('name')}</th>
                        <th>{t('email')}</th>
                        <th>{t('role')}</th>
                        <th>Status</th>
                        <th>Created</th>
                        {isAdmin && <th>Actions</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {users.map(u => (
                        <tr key={u.id} style={{ opacity: u.is_active ? 1 : .5 }}>
                          <td>
                            <div style={{ fontWeight:700 }}>{u.name}</div>
                            {u.id === me?.id && <div style={{ fontSize:9, color:'var(--blue-ult)' }}>YOU</div>}
                          </td>
                          <td style={{ color:'var(--text3)', fontSize:12 }}>{u.email}</td>
                          <td>
                            <span style={{
                              padding:'2px 8px', borderRadius:4, fontSize:10, fontWeight:700,
                              background:`${ROLE_COLOR[u.role]||'var(--text3)'}22`,
                              color: ROLE_COLOR[u.role] || 'var(--text3)',
                              textTransform:'uppercase',
                            }}>{u.role}</span>
                          </td>
                          <td><Badge status={u.is_active ? 'available' : 'cancelled'}/></td>
                          <td style={{ fontSize:11, color:'var(--text3)' }}>
                            {new Date(u.created_at).toLocaleDateString('en-IN')}
                          </td>
                          {isAdmin && (
                            <td>
                              <div style={{ display:'flex', gap:6 }}>
                                <button className="btn btn-ghost btn-sm"
                                  onClick={() => setEditUser(u)}>✎ Edit</button>
                                <button
                                  className={`btn btn-sm ${u.is_active ? 'btn-danger' : 'btn-ghost'}`}
                                  onClick={() => handleToggleUser(u)}
                                  disabled={u.id === me?.id}
                                  style={{ opacity: u.id === me?.id ? .4 : 1 }}>
                                  {u.is_active ? 'Disable' : 'Enable'}
                                </button>
                              </div>
                            </td>
                          )}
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

      {/* ── Modals ── */}
      {showAdd && (
        <OperationalStaffModal
          onClose={() => setShowAdd(false)}
          onSaved={() => { setShowAdd(false); loadStaff(); toast('Staff added', 'success'); }} />
      )}
      {editStaff && (
        <OperationalStaffModal
          staff={editStaff}
          onClose={() => setEditStaff(null)}
          onSaved={() => { setEditStaff(null); loadStaff(); toast('Staff updated', 'success'); }} />
      )}
      {confirmDel && (
        <ConfirmDeleteStaffModal
          staff={confirmDel}
          onCancel={() => setConfirmDel(null)}
          onConfirm={() => handleDeleteStaff(confirmDel)} />
      )}
      {grantLogin && (
        <GrantLoginModal
          staff={grantLogin}
          onClose={() => setGrantLogin(null)}
          onSaved={() => { setGrantLogin(null); loadStaff(); toast(`Login created for ${grantLogin.name}`, 'success'); }} />
      )}
      {showAddUser && (
        <SystemAccountModal
          onClose={() => setShowAddUser(false)}
          onSaved={() => { setShowAddUser(false); loadUsers(); toast('Account created', 'success'); }} />
      )}
      {editUser && (
        <SystemAccountModal
          user={editUser}
          onClose={() => setEditUser(null)}
          onSaved={() => { setEditUser(null); loadUsers(); toast('Account updated', 'success'); }} />
      )}
    </div>
  );
}

/* ── Staff Card ─────────────────────────────────────────── */
function StaffCard({ staff: s, canManage, isAdmin, onEdit, onDelete, onToggle, onGrantLogin, onRevokeLogin, activeOrders=[], activeRooms=[] }) {
  const roleInfo = STAFF_ROLES.find(r => r.k === s.role) || { icon:'👤', label: s.role };
  const hasLogin = !!s.user_id;

  return (
    <div style={{
      background:'var(--surface)', border:'1px solid rgba(0,87,255,.06)',
      borderRadius:12, padding:'14px', display:'flex', flexDirection:'column', gap:10,
    }}>
      {/* Header */}
      <div style={{ display:'flex', alignItems:'center', gap:10 }}>
        <div style={{
          width:38, height:38, borderRadius:'50%', background:'rgba(0,87,255,.12)',
          border:'1px solid rgba(0,87,255,.30)', display:'flex', alignItems:'center',
          justifyContent:'center', fontSize:18, flexShrink:0,
        }}>
          {roleInfo.icon}
        </div>
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ fontWeight:700, fontSize:13, color:'var(--text)',
            overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
            {s.name}
          </div>
          <div style={{ fontSize:10, color:'var(--text3)', textTransform:'capitalize' }}>
            {roleInfo.label}
          </div>
        </div>
        <div style={{ display:'flex', flexDirection:'column', alignItems:'flex-end', gap:4 }}>
          <div style={{
            fontSize:9, fontWeight:800, padding:'2px 7px', borderRadius:99,
            textTransform:'uppercase', letterSpacing:.5,
            background: s.is_active ? 'rgba(5,150,105,.09)' : 'rgba(0,87,255,.05)',
            color: s.is_active ? 'var(--green)' : 'var(--text3)',
            border: s.is_active ? '1px solid rgba(5,150,105,.16)' : '1px solid transparent',
          }}>
            {s.is_active ? 'Active' : 'Inactive'}
          </div>
          {/* Login status badge */}
          <div style={{
            fontSize:9, fontWeight:700, padding:'2px 7px', borderRadius:99,
            textTransform:'uppercase', letterSpacing:.4,
            background: hasLogin ? 'rgba(59,130,246,.10)' : 'rgba(0,0,0,.04)',
            color: hasLogin ? '#3B82F6' : 'var(--text3)',
            border: hasLogin ? '1px solid rgba(59,130,246,.20)' : '1px solid transparent',
          }}>
            {hasLogin ? '🔐 Login On' : '🔒 No Login'}
          </div>
        </div>
      </div>

      {/* Login email if linked */}
      {hasLogin && s.user_email && (
        <div style={{
          fontSize:11, color:'var(--blue-ult)', display:'flex', alignItems:'center', gap:5,
          background:'rgba(59,130,246,.06)', borderRadius:6, padding:'4px 8px',
        }}>
          ✉️ {s.user_email}
        </div>
      )}

      {/* Contact */}
      {s.phone_number && (
        <div style={{ fontSize:11, color:'var(--text3)', display:'flex', alignItems:'center', gap:5 }}>
          📞 {s.phone_number}
          {s.whatsapp_number && s.whatsapp_number !== s.phone_number && (
            <span style={{ color:'#25D366', fontSize:10 }}>· WA: {s.whatsapp_number}</span>
          )}
          {s.whatsapp_number && <span style={{ color:'#25D366', fontSize:9 }}>📱</span>}
        </div>
      )}

      {/* Live Assignments */}
      {(activeOrders.length > 0 || activeRooms.length > 0) && (
        <div style={{
          background:"rgba(0,87,255,.03)", borderRadius:8, padding:"8px 10px",
          fontSize:11, color:"var(--text2)", display:"flex", flexDirection:"column", gap:4,
          border:"1px solid rgba(0,87,255,.06)",
        }}>
          <div style={{ fontWeight:700, fontSize:9, textTransform:"uppercase",
            letterSpacing:.5, color:"var(--blue)", marginBottom:2 }}>Currently Assigned</div>
          {activeOrders.map(o => (
            <div key={o.id} style={{ display:"flex", alignItems:"center", gap:5 }}>
              <span>Order #{o.order_number}</span>
              <span style={{ marginLeft:"auto", fontWeight:700, fontSize:9, padding:"1px 6px",
                borderRadius:99, background:"rgba(0,87,255,.10)", color:"var(--blue)",
                textTransform:"capitalize" }}>{o.status}</span>
            </div>
          ))}
          {activeRooms.map(r => (
            <div key={r.id} style={{ display:"flex", alignItems:"center", gap:5 }}>
              <span>Room {r.room_number}{r.guest_name ? " - " + r.guest_name : ""}</span>
              <span style={{ marginLeft:"auto", fontWeight:700, fontSize:9, padding:"1px 6px",
                borderRadius:99, background:"rgba(8,145,178,.12)", color:"#3B82F6",
                textTransform:"capitalize" }}>{r.status}</span>
            </div>
          ))}
        </div>
      )}
      {activeOrders.length === 0 && activeRooms.length === 0 && s.is_active && (
        <div style={{ fontSize:10, color:"var(--text3)", textAlign:"center", padding:"4px 0" }}>
          No active assignments
        </div>
      )}

      {/* Actions */}
      {canManage && (
        <div style={{ display:'flex', flexDirection:'column', gap:6, marginTop:'auto' }}>
          {/* Top row: edit / toggle / delete */}
          <div style={{ display:'flex', gap:6 }}>
            <button className="btn btn-ghost btn-sm" onClick={onEdit}
              style={{ flex:1, justifyContent:'center' }}>✎ Edit</button>
            <button className="btn btn-ghost btn-sm" onClick={onToggle}
              style={{ flex:1, justifyContent:'center',
                color: s.is_active ? 'var(--amber)' : 'var(--green)' }}>
              {s.is_active ? '⏸ Deactivate' : '▶ Activate'}
            </button>
            <button className="btn btn-danger btn-sm" onClick={onDelete}
              style={{ flexShrink:0 }}>🗑</button>
          </div>
          {/* Login row */}
          {!hasLogin ? (
            <button
              className="btn btn-ghost btn-sm"
              onClick={onGrantLogin}
              style={{ justifyContent:'center', color:'var(--blue-ult)',
                border:'1px solid rgba(59,130,246,.25)', background:'rgba(59,130,246,.06)' }}>
              🔐 Grant Login Access
            </button>
          ) : (
            isAdmin && (
              <button
                className="btn btn-ghost btn-sm"
                onClick={onRevokeLogin}
                style={{ justifyContent:'center', color:'var(--red)',
                  border:'1px solid rgba(220,38,38,.20)', background:'rgba(220,38,38,.04)' }}>
                🔒 Revoke Login Access
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}

/* ── Operational Staff Modal (Add/Edit) ─────────────────── */
function OperationalStaffModal({ staff, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({
    name:             staff?.name             || '',
    role:             staff?.role             || 'housekeeping',
    phone_number:     staff?.phone_number     || '',
    whatsapp_number:  staff?.whatsapp_number  || '',
    is_active:        staff?.is_active !== undefined ? staff.is_active : true,
  });
  const [loading, setLoading] = useState(false);
  const setF = (k, v) => setForm(f => ({ ...f, [k]: v }));

  async function handleSave() {
    if (!form.name.trim()) { toast('Name is required', 'error'); return; }
    if (!form.role)        { toast('Role is required', 'error'); return; }
    setLoading(true);
    try {
      const payload = {
        name:            form.name.trim(),
        role:            form.role,
        phone_number:    form.phone_number.trim() || null,
        whatsapp_number: form.whatsapp_number.trim() || form.phone_number.trim() || null,
        is_active:       form.is_active,
      };
      if (staff) await api.updateStaff(staff.id, payload);
      else       await api.createStaff(payload);
      onSaved();
    } catch(e) { toast(e.message || 'Failed to save', 'error'); }
    finally { setLoading(false); }
  }

  return (
    <Modal title={staff ? `Edit: ${staff.name}` : 'Add Staff Member'} onClose={onClose} maxWidth={420}>
      <Field label="Full Name *">
        <input className="field-inp" value={form.name} autoFocus
          onChange={e => setF('name', e.target.value)}
          placeholder="e.g. Ramesh Kumar" maxLength={100}/>
      </Field>

      <Field label="Role *">
        <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:6 }} className="staff-role-grid">
          {STAFF_ROLES.map(r => (
            <button key={r.k} onClick={() => setF('role', r.k)} style={{
              padding:'8px 10px', borderRadius:8, fontSize:11, fontWeight:600,
              cursor:'pointer', fontFamily:'inherit', textAlign:'left',
              display:'flex', alignItems:'center', gap:6,
              background: form.role===r.k ? 'rgba(0,87,255,.12)' : 'var(--surface2)',
              border:     form.role===r.k ? '1px solid rgba(0,87,255,.30)' : 'var(--bdr2)',
              color:      form.role===r.k ? 'var(--blue-ult)' : 'var(--text3)',
            }}>
              {r.icon} {r.label}
            </button>
          ))}
        </div>
      </Field>

      <div className="field-grid">
        <Field label="Phone Number">
          <input className="field-inp" value={form.phone_number} type="tel"
            onChange={e => setF('phone_number', e.target.value)}
            placeholder="+91 98765 43210" maxLength={20}/>
        </Field>
        <Field label="WhatsApp Number">
          <input className="field-inp" value={form.whatsapp_number} type="tel"
            onChange={e => setF('whatsapp_number', e.target.value)}
            placeholder="Same as phone if blank" maxLength={20}/>
        </Field>
      </div>

      {staff && (
        <div style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 12px',
          background:'var(--surface2)', borderRadius:8, marginBottom:8 }}>
          <span style={{ fontSize:12, color:'var(--text3)', flex:1 }}>Active</span>
          <button onClick={() => setF('is_active', !form.is_active)} style={{
            padding:'4px 12px', borderRadius:99, fontSize:11, fontWeight:700,
            cursor:'pointer', fontFamily:'inherit',
            background: form.is_active ? 'rgba(5,150,105,.09)' : 'var(--surface2)',
            border: form.is_active ? '1px solid rgba(5,150,105,.24)' : 'var(--bdr2)',
            color: form.is_active ? 'var(--green)' : 'var(--text3)',
          }}>
            {form.is_active ? '✓ Active' : 'Inactive'}
          </button>
        </div>
      )}

      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className={`btn btn-primary${loading?' btn-loading':''}`}
          onClick={handleSave} disabled={loading}>
          {loading ? '' : (staff ? 'Save Changes' : 'Add Staff')}
        </button>
      </div>
    </Modal>
  );
}

/* ── Confirm Delete Staff Modal ─────────────────────────── */
function ConfirmDeleteStaffModal({ staff, onCancel, onConfirm }) {
  const [loading, setLoading] = useState(false);
  async function go() { setLoading(true); await onConfirm(); setLoading(false); }
  return (
    <Modal title="Remove Staff" onClose={onCancel} maxWidth={360}>
      <div style={{ textAlign:'center', padding:'8px 0 20px' }}>
        <div style={{ fontSize:36, marginBottom:10 }}>🗑️</div>
        <div style={{ fontSize:13, fontWeight:700, color:'var(--text)', marginBottom:6 }}>
          Remove {staff.name}?
        </div>
        <div style={{ fontSize:11, color:'var(--text3)', lineHeight:1.6 }}>
          This will remove them from all future assignments.<br/>
          Past order and room records are not affected.
        </div>
      </div>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onCancel}>Cancel</button>
        <button className={`btn btn-danger${loading?' btn-loading':''}`}
          onClick={go} disabled={loading}>
          {loading ? '' : 'Remove'}
        </button>
      </div>
    </Modal>
  );
}

/* ── Grant Login Modal ───────────────────────────────────── */
function GrantLoginModal({ staff, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({ email: '', password: '' });
  const [loading,  setLoading]  = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [errors,   setErrors]   = useState({});
  const setF = (k, v) => { setForm(f => ({ ...f, [k]: v })); setErrors(e => ({ ...e, [k]: '' })); };

  function validate() {
    const e = {};
    if (!form.email.trim())       e.email    = 'Email is required';
    if (form.password.length < 6) e.password = 'Min 6 characters';
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function handleSave() {
    if (!validate()) return;
    setLoading(true);
    try {
      await api.createStaffLogin(staff.id, {
        email:    form.email.trim(),
        password: form.password,
      });
      onSaved();
    } catch(e) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  }

  return (
    <Modal title={`🔐 Grant Login — ${staff.name}`} onClose={onClose} maxWidth={420}>
      {/* Info box */}
      <div style={{
        background:'rgba(59,130,246,.07)', border:'1px solid rgba(59,130,246,.18)',
        borderRadius:10, padding:'12px 14px', marginBottom:16,
        fontSize:12, color:'var(--text2)', lineHeight:1.6,
      }}>
        <div style={{ fontWeight:700, color:'var(--blue-ult)', marginBottom:4 }}>
          What this does:
        </div>
        <ul style={{ margin:0, paddingLeft:16 }}>
          <li>Creates a login account for <strong>{staff.name}</strong></li>
          <li>They can log in with this email &amp; password</li>
          <li>They will only see tasks assigned to them</li>
          <li>They cannot access orders, rooms, or reports</li>
        </ul>
      </div>

      <Field label="Login Email *" error={errors.email}>
        <input className="field-inp" type="email" autoFocus
          value={form.email} onChange={e => setF('email', e.target.value)}
          placeholder={`e.g. ${staff.name.toLowerCase().split(' ')[0]}@hotel.com`}
          maxLength={150} />
      </Field>

      <Field label="Password * (min 6 chars)" error={errors.password}>
        <div style={{ position:'relative' }}>
          <input className="field-inp" type={showPass ? 'text' : 'password'}
            value={form.password} onChange={e => setF('password', e.target.value)}
            placeholder="Min 6 characters" style={{ paddingRight:44 }} maxLength={100} />
          <button type="button" onClick={() => setShowPass(v => !v)} style={{
            position:'absolute', right:12, top:'50%', transform:'translateY(-50%)',
            background:'none', border:'none', color:'var(--text3)', fontSize:16, cursor:'pointer',
          }}>{showPass ? '🙈' : '👁️'}</button>
        </div>
      </Field>

      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className={`btn btn-primary${loading ? ' btn-loading' : ''}`}
          onClick={handleSave} disabled={loading}>
          {loading ? '' : '🔐 Create Login'}
        </button>
      </div>
    </Modal>
  );
}

/* ── System Account Modal ────────────────────────────────── */
function SystemAccountModal({ user, onClose, onSaved }) {
  const toast = useToast();
  const { t } = useLang();
  const [form, setForm] = useState({
    name:     user?.name     || '',
    email:    user?.email    || '',
    password: '',
    role:     user?.role     || 'cashier',
  });
  const [loading,  setLoading]  = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [errors,   setErrors]   = useState({});
  const setF = (k, v) => { setForm(f => ({ ...f, [k]: v })); setErrors(e => ({ ...e, [k]: '' })); };

  function validate() {
    const e = {};
    if (!form.name.trim())  e.name  = 'Name is required';
    if (!form.email.trim()) e.email = 'Email is required';
    if (!user && form.password.length < 6)  e.password = 'Min 6 characters';
    if (user && form.password && form.password.length < 6) e.password = 'Min 6 characters';
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function handleSave() {
    if (!validate()) return;
    setLoading(true);
    try {
      const payload = { name:form.name.trim(), email:form.email.trim(), role:form.role };
      if (form.password) payload.password = form.password;
      if (user) await api.updateUser(user.id, payload);
      else      await api.createUser({ ...payload, password:form.password });
      onSaved();
    } catch(e) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  }

  return (
    <Modal title={user ? 'Edit Account' : 'Add System Account'} onClose={onClose} maxWidth={420}>
      <Field label={`${t('name')} *`} error={errors.name}>
        <input className="field-inp" value={form.name} onChange={e=>setF('name',e.target.value)}
          placeholder="Full name" autoFocus maxLength={100}/>
      </Field>
      <Field label={`${t('email')} *`} error={errors.email}>
        <input className="field-inp" type="email" value={form.email} onChange={e=>setF('email',e.target.value)}
          placeholder="staff@hotel.com" maxLength={150}/>
      </Field>
      <Field label={user?`New ${t('password')} (blank = no change)`:`${t('password')} * (min 6)`} error={errors.password}>
        <div style={{ position:'relative' }}>
          <input className="field-inp" type={showPass?'text':'password'}
            value={form.password} onChange={e=>setF('password',e.target.value)}
            placeholder={user?'••••••••':'Min 6 characters'}
            style={{ paddingRight:44 }} maxLength={100}/>
          <button type="button" onClick={()=>setShowPass(v=>!v)} style={{
            position:'absolute', right:12, top:'50%', transform:'translateY(-50%)',
            background:'none', border:'none', color:'var(--text3)', fontSize:16, cursor:'pointer',
          }}>{showPass?'🙈':'👁️'}</button>
        </div>
      </Field>
      <Field label={t('role')}>
        <select className="field-sel" value={form.role} onChange={e=>setF('role',e.target.value)}>
          <option value="cashier">Cashier</option>
          <option value="manager">Manager</option>
          <option value="admin">Admin</option>
        </select>
      </Field>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>{t('cancel')}</button>
        <button className={`btn btn-primary${loading?' btn-loading':''}`}
          onClick={handleSave} disabled={loading}>
          {loading ? '' : (user ? t('save') : 'Create Account')}
        </button>
      </div>
    </Modal>
  );
}