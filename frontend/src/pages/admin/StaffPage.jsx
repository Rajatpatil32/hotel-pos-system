import { useState, useEffect, useCallback } from 'react';
import { api } from '../../utils/api';
import { Badge, Modal, EmptyState, Spinner, Field } from '../../components/shared';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { useLang } from '../../context/LangContext';

export default function StaffPage() {
  const toast          = useToast();
  const { t }          = useLang();
  const { user: me }   = useAuth();
  const [users,    setUsers]    = useState([]);
  const [loading,  setLoading]  = useState(true);
  const [showAdd,  setShowAdd]  = useState(false);
  const [editUser, setEditUser] = useState(null);

  const load = useCallback(async () => {
    try {
      const r = await api.listUsers();
      setUsers(r.data);
    } catch (e) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function handleToggle(user) {
    if (user.id === me?.id) { toast('Cannot disable your own account', 'error'); return; }
    try {
      await api.toggleUser(user.id);
      toast(`${user.name} ${user.is_active ? 'disabled' : 'enabled'}`, 'info');
      load();
    } catch (e) { toast(e.message, 'error'); }
  }

  const ROLE_COLOR = { admin:'var(--red)', manager:'var(--amber)', cashier:'var(--green)' };

  return (
    <div className="page-body">
      {me?.role === 'admin' && (
        <div style={{ display:'flex', justifyContent:'flex-end', marginBottom:16 }}>
          <button className="btn btn-primary" onClick={() => setShowAdd(true)}>+ {t('addStaff')}</button>
        </div>
      )}

      {loading ? (
        <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28} /></div>
      ) : (
        <div className="card">
          <div className="card-hd">{t('staffAccounts')} ({users.length})</div>
          {users.length === 0 ? (
            <div style={{ padding:20 }}><EmptyState icon="👥" message="No staff found" /></div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('name')}</th>
                  <th>{t('email')}</th>
                  <th>{t('role')}</th>
                  <th>Status</th>
                  <th>Created</th>
                  {me?.role === 'admin' && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {users.map(u => (
                  <tr key={u.id} style={{ opacity: u.is_active ? 1 : .5 }}>
                    <td>
                      <div style={{ fontWeight:700 }}>{u.name}</div>
                      {u.id === me?.id && <div style={{ fontSize:9, color:'var(--gold-lt)' }}>YOU</div>}
                    </td>
                    <td style={{ color:'var(--cream4)', fontSize:12 }}>{u.email}</td>
                    <td>
                      <span style={{
                        padding:'2px 8px', borderRadius:4, fontSize:10, fontWeight:700,
                        background:`${ROLE_COLOR[u.role]}22`, color:ROLE_COLOR[u.role],
                        textTransform:'uppercase',
                      }}>{u.role}</span>
                    </td>
                    <td><Badge status={u.is_active ? 'available' : 'cancelled'} /></td>
                    <td style={{ fontSize:11, color:'var(--cream4)' }}>
                      {new Date(u.created_at).toLocaleDateString('en-IN')}
                    </td>
                    {me?.role === 'admin' && (
                      <td>
                        <div style={{ display:'flex', gap:6 }}>
                          <button className="btn btn-ghost btn-sm"
                            onClick={() => setEditUser(u)}>✎ Edit</button>
                          <button
                            className={`btn btn-sm ${u.is_active ? 'btn-danger' : 'btn-green'}`}
                            onClick={() => handleToggle(u)}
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
          )}
        </div>
      )}

      {showAdd && (
        <StaffModal
          onClose={() => setShowAdd(false)}
          onSaved={() => { setShowAdd(false); load(); toast('Staff account created', 'success'); }} />
      )}
      {editUser && (
        <StaffModal
          user={editUser}
          onClose={() => setEditUser(null)}
          onSaved={() => { setEditUser(null); load(); toast('Staff updated', 'success'); }} />
      )}
    </div>
  );
}

function StaffModal({ user, onClose, onSaved }) {
  const toast = useToast();
  const { t } = useLang();
  const [form,     setForm]    = useState({
    name:     user?.name     || '',
    email:    user?.email    || '',
    password: '',
    role:     user?.role     || 'cashier',
  });
  const [loading,  setLoad]  = useState(false);
  const [showPass, setShow]  = useState(false);
  const [errors,   setErrors] = useState({});

  function setF(k, v) { setForm(f => ({ ...f, [k]: v })); setErrors(e => ({ ...e, [k]: '' })); }

  function validate() {
    const e = {};
    if (!form.name.trim())  e.name  = 'Name is required';
    if (!form.email.trim()) e.email = 'Email is required';
    if (!user && form.password.length < 6) e.password = 'Password must be at least 6 characters';
    if (user && form.password && form.password.length < 6) e.password = 'Password must be at least 6 characters';
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function handleSave() {
    if (!validate()) return;
    setLoad(true);
    try {
      const payload = { name: form.name.trim(), email: form.email.trim(), role: form.role };
      if (form.password) payload.password = form.password;
      if (user) await api.updateUser(user.id, payload);
      else      await api.createUser({ ...payload, password: form.password });
      onSaved();
    } catch (e) { toast(e.message, 'error'); }
    finally { setLoad(false); }
  }

  return (
    <Modal title={user ? 'Edit Staff Account' : 'Add Staff Account'} onClose={onClose} maxWidth={420}>
      <Field label={`${t('name')} *`} error={errors.name}>
        <input className="field-inp" value={form.name} onChange={e => setF('name', e.target.value)}
          placeholder="Full name" autoFocus maxLength={100} />
      </Field>
      <Field label={`${t('email')} *`} error={errors.email}>
        <input className="field-inp" type="email" value={form.email} onChange={e => setF('email', e.target.value)}
          placeholder="staff@hotel.com" maxLength={150} />
      </Field>
      <Field label={user ? `New ${t('password')} (leave blank to keep)` : `${t('password')} * (min 6)`} error={errors.password}>
        <div style={{ position:'relative' }}>
          <input className="field-inp" type={showPass ? 'text' : 'password'}
            value={form.password} onChange={e => setF('password', e.target.value)}
            placeholder={user ? '••••••••' : 'Min 6 characters'}
            style={{ paddingRight:44 }} maxLength={100} />
          <button type="button" onClick={() => setShow(v => !v)}
            style={{ position:'absolute', right:12, top:'50%', transform:'translateY(-50%)',
              background:'none', border:'none', color:'var(--cream4)', fontSize:16, cursor:'pointer' }}>
            {showPass ? '🙈' : '👁️'}
          </button>
        </div>
      </Field>
      <Field label={t('role')}>
        <select className="field-sel" value={form.role} onChange={e => setF('role', e.target.value)}>
          <option value="admin">Admin</option>
          <option value="cashier">Cashier</option>
          <option value="manager">Manager</option>
          <option value="staff">Staff</option>
        </select>
      </Field>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>{t('cancel')}</button>
        <button className={`btn btn-primary${loading ? ' btn-loading' : ''}`}
          onClick={handleSave} disabled={loading}>
          {loading ? '' : (user ? t('save') : 'Create Account')}
        </button>
      </div>
    </Modal>
  );
}