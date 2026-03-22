const BASE = import.meta.env.VITE_API_URL + '/api';
const KEY  = 'hpos_super_token';

const getToken = () => localStorage.getItem(KEY);

async function req(method, path, body) {
  const headers = { 'Content-Type':'application/json' };
  const token = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(BASE + path, {
    method, headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) {
    localStorage.removeItem(KEY);
    window.dispatchEvent(new Event('super:unauthorized'));
  }
  const data = await res.json().catch(()=>({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}
const qs = p => { const u = new URLSearchParams(Object.entries(p).filter(([,v])=>v)); return u.toString()?'?'+u.toString():''; };

export const superApi = {
  login:   (b)   => req('POST','/super/login', b),
  me:      ()    => req('GET', '/super/me'),
  stats:   ()    => req('GET', '/super/stats'),

  tenants:         ()    => req('GET',  '/super/tenants'),
  getTenant:       (id)  => req('GET',  `/super/tenants/${id}`),
  createTenant:    (b)   => req('POST', '/super/tenants', b),
  updateTenant:    (id,b)=> req('PATCH',`/super/tenants/${id}`, b),
  toggleTenant:    (id)  => req('PATCH',`/super/tenants/${id}/toggle`),
  tenantUsers:     (id)  => req('GET',  `/super/tenants/${id}/users`),
  createTenantUser:(id,b)=> req('POST', `/super/tenants/${id}/users`, b),

  billing:          (p={})    => req('GET',   `/super/billing${qs(p)}`),
  allBilling:       (p={})    => req('GET',   `/super/billing${qs(p)}`),
  addBilling:       (b)       => req('POST',  '/super/billing', b),
  updateBilling:    (id,b)    => req('PATCH', `/super/billing/${id}`, b),
  updateTenantUser: (tid,uid,b) => req('PATCH', `/super/tenants/${tid}/users/${uid}`, b),
  aiChat:           (message) => req('POST', '/super/ai-chat', { message }),
};