const BASE = import.meta.env.VITE_API_URL + '/api';
const getToken = () => localStorage.getItem('hpos_token');

// ── Centralized HTTP error → user-friendly message ────────
function friendlyError(status, serverMessage) {
  if (status === 400) return serverMessage || 'Invalid request. Please check your input.';
  if (status === 401) return 'Session expired. Please login again.';
  if (status === 403) return serverMessage || "You don't have permission to do this.";
  if (status === 404) return 'Requested data not found.';
  if (status === 409) return serverMessage || 'This record already exists.';
  if (status === 422) return serverMessage || 'Validation failed. Please check your input.';
  if (status >= 500)  return 'Something went wrong. Please try again later.';
  return serverMessage || `Error (${status})`;
}

// ── GIF loader overlay manager ────────────────────────────
let _loadCount = 0;
let _overlayEl = null;

function _showLoader() {
  _loadCount++;
  if (_loadCount === 1) {
    if (!_overlayEl) {
      _overlayEl = document.createElement('div');
      _overlayEl.className = 'api-loading-overlay';
      const img = document.createElement('img');
      img.src = '/loader.gif';
      img.alt = '';
      _overlayEl.appendChild(img);
    }
    document.body.appendChild(_overlayEl);
  }
}

function _hideLoader() {
  _loadCount = Math.max(0, _loadCount - 1);
  if (_loadCount === 0 && _overlayEl && _overlayEl.parentNode) {
    _overlayEl.parentNode.removeChild(_overlayEl);
  }
}

// Mutations (POST/PATCH/DELETE) show the GIF overlay.
// GET requests use skeleton loaders instead — no overlay for reads.
const MUTATION_METHODS = new Set(['POST','PATCH','PUT','DELETE']);

async function req(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const isMutation = MUTATION_METHODS.has(method.toUpperCase());
  if (isMutation) _showLoader();

  let res;
  try {
    res = await fetch(BASE + path, {
      method, headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    if (isMutation) _hideLoader();
    throw new Error('Network error. Please check your connection.');
  } finally {
    // Always hide on mutations
    if (isMutation) _hideLoader();
  }

  if (res.status === 401) {
    localStorage.removeItem('hpos_token');
    window.dispatchEvent(new Event('hpos:unauthorized'));
  }

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const raw = data.error || data.message || '';
    const msg = friendlyError(res.status, raw);
    const err = new Error(msg);
    err.status  = res.status;
    err.details = data.details || [];
    err.raw     = raw;
    err.code    = data.code   || null;   // forward backend error code (e.g. UNPAID_ORDERS)
    throw err;
  }

  return data;
}

// Public (no auth) request — for QR customer flow
async function pub(method, path, body) {
  let res;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Network error. Please check your connection.');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const raw = data.error || data.message || '';
    const err = new Error(friendlyError(res.status, raw));
    err.status = res.status;
    throw err;
  }
  return data;
}

const qs = (p) => {
  const u = new URLSearchParams(Object.entries(p).filter(([, v]) => v !== undefined && v !== ''));
  return u.toString() ? '?' + u.toString() : '';
};

export const api = {
  // Auth
  login:        (b)    => req('POST', '/auth/login', b),
  me:           ()     => req('GET',  '/auth/me'),
  listUsers:    ()     => req('GET',  '/auth/users'),
  createUser:   (b)    => req('POST', '/auth/users', b),
  updateUser:   (id,b) => req('PATCH',`/auth/users/${id}`, b),
  toggleUser:   (id)   => req('PATCH',`/auth/users/${id}/toggle`),

  // Menu
  menuPublic:      ()      => req('GET', '/menu/public'),
  categories:      ()      => req('GET', '/menu/categories'),
  createCat:       (b)     => req('POST', '/menu/categories', b),
  updateCat:       (id,b)  => req('PATCH',`/menu/categories/${id}`, b),
  deleteCat:       (id)    => req('DELETE',`/menu/categories/${id}`),
  moveCatItems:    (id,b)  => req('POST',  `/menu/categories/${id}/move-items`, b),
  menuItems:       (p={})  => req('GET', `/menu/items${qs(p)}`),
  createItem:      (b)     => req('POST', '/menu/items', b),
  bulkDeleteItems: (ids)   => req('POST', '/menu/items/bulk-delete', { ids }),
  updateItem:      (id,b)  => req('PATCH',`/menu/items/${id}`, b),
  deleteItem:      (id)    => req('DELETE',`/menu/items/${id}`),
  updateStock:     (id,b)  => req('PATCH',`/menu/items/${id}/stock`, b),
  lowStock:        ()      => req('GET', '/menu/low-stock'),

  // Tables
  tables:          (p={}) => req('GET',   `/tables${qs(p)}`),
  createTable:     (b)    => req('POST',  '/tables', b),
  updateTable:     (id,b) => req('PATCH', `/tables/${id}`, b),
  deleteTable:     (id)   => req('DELETE',`/tables/${id}`),
  tableStatus:     (id,b) => req('PATCH', `/tables/${id}/status`, b),

  // Orders
  createOrder:       (b)    => req('POST', '/orders', b),
  orders:            (p={}) => req('GET',  `/orders${qs(p)}`),
  order:             (id)   => req('GET',  `/orders/${id}`),
  orderStatus:       (id,b) => req('PATCH',`/orders/${id}/status`, b),
  updateOrderItems:  (id,b) => req('PATCH',`/orders/${id}/items`, b),
  addItemsToOrder:   (id,b) => req('POST', `/orders/${id}/add-items`, b),
  activeTableOrder:  (tableId) => req('GET', `/tables/${tableId}/active-order`),

  // Billing
  payment:      (id,b) => req('POST', `/billing/orders/${id}/payment`, b),
  invoice:      (id)   => req('GET',  `/billing/orders/${id}/invoice`),
  roomLedger:   (rid)  => req('GET',  `/billing/rooms/${rid}/ledger`),
  settleRoom:   (rid,b)=> req('POST', `/billing/rooms/${rid}/settle`, b),
  approveQRPayment: (orderId, b) => req('POST', `/billing/orders/${orderId}/approve-payment`, b),

  // Rooms — full CRUD
  rooms:        (p={}) => req('GET',    `/rooms${qs(p)}`),
  createRoom:   (b)    => req('POST',   '/rooms', b),
  bulkDeleteRooms: (ids) => req('POST',  '/rooms/bulk-delete', { ids }),
  updateRoom:   (id,b) => req('PATCH',  `/rooms/${id}`, b),
  deleteRoom:   (id)   => req('DELETE', `/rooms/${id}`),
  roomDues:     ()     => req('GET',    '/rooms/dues'),
  checkIn:      (id,b) => req('PATCH',  `/rooms/${id}/checkin`, b),
  updateGuest:  (id,b) => req('PATCH',  `/rooms/${id}/guest`, b),
  checkOut:     (id)   => req('PATCH',  `/rooms/${id}/checkout`),
  roomStatus:   (id,b) => req('PATCH',  `/rooms/${id}/status`, b),

  // Staff management
  listStaff:   ()     => req('GET',  '/staff'),
  getStaff:    (id)   => req('GET',  `/staff/${id}`),
  createStaff: (b)    => req('POST', '/staff', b),
  updateStaff: (id,b) => req('PATCH',`/staff/${id}`, b),
  deleteStaff: (id)   => req('DELETE',`/staff/${id}`),
  createStaffLogin: (id,b) => req('POST',  `/staff/${id}/create-login`, b),
  revokeStaffLogin: (id)   => req('DELETE',`/staff/${id}/revoke-login`),

  // Staff assignment
  assignOrderStaff: (id,b) => req('PATCH',`/orders/${id}/assign-staff`, b),
  assignRoomStaff:  (id,b) => req('PATCH',`/rooms/${id}/assign-staff`, b),

  // Room tasks
  roomTasks:        (p={})  => req('GET', `/room-tasks${qs(p)}`),
  createRoomTask:   (b)     => req('POST', '/room-tasks', b),
  updateRoomTask:   (id,b)  => req('PATCH', `/room-tasks/${id}`, b),
  deleteRoomTask:   (id)    => req('DELETE', `/room-tasks/${id}`),

  // Stale orders management
  staleOrders:  ()     => req('GET',  '/orders/stale'),
  bulkComplete: (b)    => req('POST', '/orders/bulk-complete', b),

  // Reports
  rptDaily:     (p={}) => req('GET',`/reports/daily${qs(p)}`),
  rptItems:     (p={}) => req('GET',`/reports/items${qs(p)}`),
  rptGst:       (p={}) => req('GET',`/reports/gst${qs(p)}`),
  rptGstr1:     (p={}) => req('GET',`/reports/gstr1${qs(p)}`),
  rptPayments:  (p={}) => req('GET',`/reports/payments${qs(p)}`),
  rptSettings:    ()    => req('GET', '/reports/settings'),
  updateSettings:  (b)   => req('PUT', '/reports/settings', b),
  rptRoomDues:  ()     => req('GET','/reports/room-dues'),
  rptInventory: ()     => req('GET','/reports/inventory'),
  rptAiChat:    (b)    => req('POST','/reports/ai-chat', b),

  // Comments
  comments:        (p={}) => req('GET',   `/comments${qs(p)}`),
  addComment:      (b)    => req('POST',  '/comments', b),
  deleteComment:   (id)   => req('DELETE',`/comments/${id}`),

  // Hotel Ops History (view-only)
  opsRoomOccupancy:  (p={}) => req('GET', `/ops/room-occupancy${qs(p)}`),
  opsRoomService:    (p={}) => req('GET', `/ops/room-service${qs(p)}`),
  opsPayments:       (p={}) => req('GET', `/ops/payments${qs(p)}`),
  opsDailyRevenue:   (p={}) => req('GET', `/ops/daily-revenue${qs(p)}`),
  opsHousekeeping:   (p={}) => req('GET', `/ops/housekeeping${qs(p)}`),
  opsGuestStayLog:   (p={}) => req('GET', `/ops/guest-stay-log${qs(p)}`),
  opsMaintenance:    (p={}) => req('GET', `/ops/maintenance${qs(p)}`),

  // Room Requests
  roomRequests:      (p={}) => req('GET',   `/room-requests${qs(p)}`),
  allRoomRequests:   (p={}) => req('GET',   `/room-requests/all${qs(p)}`),
  createRoomRequest: (b)    => req('POST',  '/room-requests', b),
  updateRoomRequest: (id,b) => req('PATCH', `/room-requests/${id}`, b),
  deleteRoomRequest: (id)   => req('DELETE',`/room-requests/${id}`),
};

// Public API (no auth token) — for QR customer flow
export const publicApi = {
  // Table QR ordering
  menu:        (slug='default')      => pub('GET', `/public/${slug}/menu`),
  table:       (slug, qrToken)      => pub('GET', `/public/${slug}/table/${qrToken}`),
  requestPin:  (slug, qrToken, b)   => pub('POST',`/public/${slug}/table/${qrToken}/request-pin`, b),
  verifyPin:   (slug, qrToken, b)   => pub('POST',`/public/${slug}/table/${qrToken}/verify-pin`, b),
  placeOrder:  (slug, b)            => pub('POST',`/public/${slug}/orders`, b),
  orderStatus: (orderId)            => pub('GET', `/public/orders/${orderId}/status`),
  // Customer comments on their order (no auth)
  orderComments:    (orderId)       => pub('GET', `/public/comments?order_id=${orderId}`),
  addOrderComment:  (b)             => pub('POST','/public/comments', b),
  // Room QR requests — no auth needed, customer scans room QR
  roomByQR:         (qrToken)       => pub('GET', `/public/room/${qrToken}`),
  roomRequests:     (qrToken)       => pub('GET', `/public/room/${qrToken}/requests`),
  createRoomRequest:(qrToken, b)    => pub('POST',`/public/room/${qrToken}/requests`, b),
};