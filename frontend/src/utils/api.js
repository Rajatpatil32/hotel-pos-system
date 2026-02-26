const BASE = '/api';

const getToken = () => localStorage.getItem('hpos_token');

async function req(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (res.status === 401) {
    localStorage.removeItem('hpos_token');
    window.dispatchEvent(new Event('hpos:unauthorized'));
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.details = data.details;
    throw err;
  }
  return data;
}

const qs = (params) => {
  const p = new URLSearchParams(Object.entries(params).filter(([,v]) => v !== undefined && v !== ''));
  return p.toString() ? '?' + p.toString() : '';
};

export const api = {
  // Auth
  login:      (b) => req('POST', '/auth/login', b),
  me:         ()  => req('GET',  '/auth/me'),
  listUsers:  ()  => req('GET',  '/auth/users'),
  createUser: (b) => req('POST', '/auth/users', b),
  toggleUser: (id)=> req('PATCH',`/auth/users/${id}/toggle`),

  // Menu
  menuPublic:    ()    => req('GET',  '/menu/public'),
  categories:    ()    => req('GET',  '/menu/categories'),
  createCat:     (b)   => req('POST', '/menu/categories', b),
  updateCat:     (id,b)=> req('PATCH',`/menu/categories/${id}`, b),
  menuItems:     (p={})=> req('GET',  `/menu/items${qs(p)}`),
  createItem:    (b)   => req('POST', '/menu/items', b),
  updateItem:    (id,b)=> req('PATCH',`/menu/items/${id}`, b),
  deleteItem:    (id)  => req('DELETE',`/menu/items/${id}`),
  updateStock:   (id,b)=> req('PATCH',`/menu/items/${id}/stock`, b),
  lowStock:      ()    => req('GET',  '/menu/low-stock'),

  // Orders
  createOrder:  (b)   => req('POST', '/orders', b),
  orders:       (p={})=> req('GET',  `/orders${qs(p)}`),
  order:        (id)  => req('GET',  `/orders/${id}`),
  orderStatus:  (id,b)=> req('PATCH',`/orders/${id}/status`, b),

  // Billing
  payment:      (id,b)=> req('POST', `/billing/orders/${id}/payment`, b),
  invoice:      (id)  => req('GET',  `/billing/orders/${id}/invoice`),
  roomLedger:   (rid) => req('GET',  `/billing/rooms/${rid}/ledger`),
  settleRoom:   (rid,b)=>req('POST', `/billing/rooms/${rid}/settle`, b),

  // Tables
  tables:       (p={})=> req('GET',  `/tables${qs(p)}`),
  tableStatus:  (id,b)=> req('PATCH',`/tables/${id}/status`, b),

  // Rooms
  rooms:        (p={})=> req('GET',  `/rooms${qs(p)}`),
  roomDues:     ()    => req('GET',  '/rooms/dues'),
  checkIn:      (id,b)=> req('PATCH',`/rooms/${id}/checkin`, b),
  checkOut:     (id)  => req('PATCH',`/rooms/${id}/checkout`),
  roomStatus:   (id,b)=> req('PATCH',`/rooms/${id}/status`, b),

  // Reports
  rptDaily:     (p={})=> req('GET',  `/reports/daily${qs(p)}`),
  rptItems:     (p={})=> req('GET',  `/reports/items${qs(p)}`),
  rptGst:       (p={})=> req('GET',  `/reports/gst${qs(p)}`),
  rptPayments:  (p={})=> req('GET',  `/reports/payments${qs(p)}`),
  rptRoomDues:  ()    => req('GET',  '/reports/room-dues'),
  rptInventory: ()    => req('GET',  '/reports/inventory'),

  // Comments
  comments:      (p={})=> req('GET',    `/comments${qs(p)}`),
  addComment:    (b)   => req('POST',   '/comments', b),
  deleteComment: (id)  => req('DELETE', `/comments/${id}`),

  // Room Requests
  roomRequests:        (p={}) => req('GET',    `/room-requests${qs(p)}`),
  createRoomRequest:   (b)    => req('POST',   '/room-requests', b),
  updateRoomRequest:   (id,b) => req('PATCH',  `/room-requests/${id}`, b),
  deleteRoomRequest:   (id)   => req('DELETE', `/room-requests/${id}`),
};