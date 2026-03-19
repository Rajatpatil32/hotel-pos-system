const router = require('express').Router();
const auth   = require('../middleware/auth');
const v      = require('../middleware/validate');

const authCtrl    = require('../controllers/authController');
const menuCtrl    = require('../controllers/menuController');
const orderCtrl   = require('../controllers/orderController');
const qrCtrl      = require('../controllers/qrController');
const commentCtrl = require('../controllers/commentController');
const requestCtrl = require('../controllers/requestController');
const billingCtrl = require('../controllers/billingController');
const roomCtrl    = require('../controllers/roomController');
const rptCtrl     = require('../controllers/reportsController');
const superCtrl    = require('../controllers/superController');
const superAiCtrl  = require('../controllers/superAiController');
const staffCtrl    = require('../controllers/staffController');
const waCtrl       = require('../controllers/whatsappController');

// ═══════════════════════════════════════════════════════════
// PUBLIC ROUTES — No authentication required
// ═══════════════════════════════════════════════════════════

// Auth
router.post('/auth/login', v.loginValidator, authCtrl.login);
router.post('/super/login', v.loginValidator, authCtrl.superLogin);

// QR: Public customer menu & ordering (no auth)
router.get ('/public/:slug/menu',                qrCtrl.getPublicMenu);
router.post('/public/:slug/orders',              qrCtrl.placePublicOrder);
router.get ('/public/:slug/settings',            qrCtrl.getPublicSettings);
router.post('/public/:slug/suggest',             qrCtrl.getAISuggestions);
router.get ('/public/orders/:id/status',         qrCtrl.getPublicOrderStatus);
router.patch('/public/orders/:id/cancel',          qrCtrl.cancelPublicOrder);
router.get  ('/public/qr/:token/session',           qrCtrl.getQRSession);

// Table PIN session (no auth — customer QR flow)
router.get ('/public/:slug/table/:qrToken',              qrCtrl.getTableStatus);
router.post('/public/:slug/table/:qrToken/request-pin',  qrCtrl.requestPin);
router.post('/public/:slug/table/:qrToken/verify-pin',   qrCtrl.verifyPin);

// Customer comments on their order (no auth — by order ID)
router.get ('/public/comments',                  qrCtrl.getPublicComments);
router.post('/public/comments',                  qrCtrl.addPublicComment);

// Public Room QR — customer scans room QR to make service requests
router.get ('/public/room/:qrToken',                   roomCtrl.getRoomByQR);
router.get ('/public/room/:qrToken/requests',          roomCtrl.getPublicRoomRequests);
router.post('/public/room/:qrToken/requests',          roomCtrl.createPublicRoomRequest);
router.get ('/public/room/:qrToken/orders',            roomCtrl.getPublicRoomOrders);
// Room PIN session (no auth — same pattern as table PIN)
router.get ('/public/room/:qrToken/status',            roomCtrl.getRoomStatus);
router.post('/public/room/:qrToken/request-pin',       roomCtrl.requestRoomPin);
router.post('/public/room/:qrToken/verify-pin',        roomCtrl.verifyRoomPin);

// WhatsApp webhook (public — Meta calls this)
router.get ('/webhook/whatsapp',  waCtrl.verifyWebhook);
router.post('/webhook/whatsapp',  waCtrl.receiveWebhook);

// ═══════════════════════════════════════════════════════════
// SUPER-ADMIN ROUTES
// ═══════════════════════════════════════════════════════════
const SA = auth.requireSuperAuth;
router.get ('/super/me',                       SA, (req,res) => res.json({ success:true, admin:req.superAdmin }));
router.get ('/super/stats',                    SA, superCtrl.platformStats);
router.get ('/super/tenants',                  SA, superCtrl.listTenants);
router.post('/super/tenants',                  SA, superCtrl.createTenant);
router.get ('/super/tenants/:id',              SA, ...v.uuidParam('id'), superCtrl.getTenant);
router.patch('/super/tenants/:id',             SA, ...v.uuidParam('id'), superCtrl.updateTenant);
router.patch('/super/tenants/:id/toggle',      SA, ...v.uuidParam('id'), superCtrl.toggleTenant);
router.get ('/super/tenants/:id/users',        SA, ...v.uuidParam('id'), superCtrl.listTenantUsers);
router.post('/super/tenants/:id/users',        SA, ...v.uuidParam('id'), superCtrl.createTenantUser);
router.patch('/super/tenants/:id/users/:uid',  SA, ...v.uuidParam('id'), ...v.uuidParam('uid'), superCtrl.updateTenantUser);
router.get ('/super/billing',                  SA, superCtrl.listBilling);
router.post('/super/billing',                  SA, superCtrl.addBillingRecord);
router.patch('/super/billing/:id',             SA, ...v.uuidParam('id'), superCtrl.updateBillingRecord);
router.post('/super/ai-chat',                  SA, superAiCtrl.superAiChat);

// ═══════════════════════════════════════════════════════════
// HOTEL USER ROUTES — require tenant-scoped JWT
// ═══════════════════════════════════════════════════════════
const A = auth.requireAuth;

// Auth
router.get ('/auth/me',                  A, authCtrl.getMe);
router.get ('/auth/users',               A, auth.requireRole('admin','manager'), authCtrl.listUsers);
router.post('/auth/users',               A, auth.requireRole('admin'), v.createUserValidator, authCtrl.createUser);
router.patch('/auth/users/:id',          A, auth.requireRole('admin'), ...v.uuidParam('id'), authCtrl.updateUser);
router.patch('/auth/users/:id/toggle',   A, auth.requireRole('admin'), ...v.uuidParam('id'), authCtrl.toggleUser);

// Menu
router.get ('/menu/public',              A, menuCtrl.getMenuPublic);
router.get ('/menu/categories',          A, menuCtrl.getCategories);
router.post('/menu/categories',          A, auth.requireRole('admin','manager'), menuCtrl.createCategory);
router.patch('/menu/categories/:id',     A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), menuCtrl.updateCategory);
router.delete('/menu/categories/:id',    A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), menuCtrl.deleteCategory);
router.post('/menu/categories/:id/move-items', A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), menuCtrl.moveCategoryItems);
router.get ('/menu/items',               A, menuCtrl.getMenuItems);
router.post('/menu/items',               A, auth.requireRole('admin','manager'), menuCtrl.createMenuItem);
router.post('/menu/items/bulk-delete',   A, auth.requireRole('admin','manager'), menuCtrl.bulkDeleteMenuItems);
router.patch('/menu/items/:id',          A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), menuCtrl.updateMenuItem);
router.delete('/menu/items/:id',         A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), menuCtrl.deleteMenuItem);
router.patch('/menu/items/:id/stock',    A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), menuCtrl.updateStock);
router.get ('/menu/low-stock',           A, auth.requireRole('admin','manager'), menuCtrl.getLowStockItems);

// Tables
router.get   ('/tables',                 A, orderCtrl.getTables);
router.post  ('/tables',                 A, auth.requireRole('admin','manager'), orderCtrl.createTable);
router.patch ('/tables/:id',             A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), orderCtrl.updateTable);
router.delete('/tables/:id',             A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), orderCtrl.deleteTable);
router.patch ('/tables/:id/status',      A, ...v.uuidParam('id'), orderCtrl.updateTableStatus);

// Orders
router.post  ('/orders',                 A, v.createOrderValidator, orderCtrl.createOrder);
router.get   ('/orders',                 A, orderCtrl.getOrders);
// Stale orders — MUST be before /:id so 'stale' is not matched as a UUID
router.get   ('/orders/stale',           A, auth.requireRole('admin','manager'), qrCtrl.getStaleOrders);
router.post  ('/orders/bulk-complete',   A, auth.requireRole('admin','manager'), qrCtrl.bulkCompleteStaleOrders);
router.get   ('/orders/:id',             A, ...v.uuidParam('id'), orderCtrl.getOrder);
router.patch ('/orders/:id/status',      A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), v.updateOrderStatusValidator, orderCtrl.updateOrderStatus);
router.patch ('/orders/:id/items',       A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), orderCtrl.updateOrderItems);
router.post  ('/orders/:id/add-items',   A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), orderCtrl.addItemsToOrder);
router.get   ('/tables/:table_id/active-order', A, ...v.uuidParam('table_id'), orderCtrl.getActiveOrderForTable);
// Billing
router.post('/billing/orders/:id/payment',    A, auth.requireRole('admin','manager','cashier'), ...v.uuidParam('id'), v.paymentValidator, billingCtrl.recordPayment);
router.post('/billing/orders/:id/approve-payment', A, auth.requireRole('admin','manager','cashier'), ...v.uuidParam('id'), billingCtrl.approveQRPayment);
router.get ('/billing/orders/:id/invoice',    A, ...v.uuidParam('id'), billingCtrl.getInvoice);
router.get ('/billing/rooms/:room_id/ledger', A, auth.requireRole('admin','manager','cashier'), ...v.uuidParam('room_id'), billingCtrl.getRoomLedger);
router.post('/billing/rooms/:room_id/settle', A, auth.requireRole('admin','manager','cashier'), ...v.uuidParam('room_id'), billingCtrl.settleRoomLedger);

// Rooms — full CRUD
router.get   ('/rooms',                  A, roomCtrl.getRooms);
router.post  ('/rooms',                  A, auth.requireRole('admin','manager'), v.createRoomValidator, roomCtrl.createRoom);
// Static room routes MUST come before /:id to avoid UUID matching
router.get   ('/rooms/dues',             A, auth.requireRole('admin','manager'), roomCtrl.getAllRoomDues);
router.post  ('/rooms/bulk-delete',      A, auth.requireRole('admin','manager'), roomCtrl.bulkDeleteRooms);
// Parameterized routes after static ones
router.patch ('/rooms/:id',              A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), roomCtrl.updateRoom);
router.delete('/rooms/:id',             A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), roomCtrl.deleteRoom);
router.patch ('/rooms/:id/checkin',      A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), v.roomCheckinValidator, roomCtrl.checkIn);
router.patch ('/rooms/:id/guest',        A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), roomCtrl.updateGuestInfo);
router.patch ('/rooms/:id/checkout',     A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), roomCtrl.checkOut);
router.patch ('/rooms/:id/status',       A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), roomCtrl.updateRoomStatus);

// Reports
router.get('/reports/daily',             A, auth.requireRole('admin','manager'), rptCtrl.dailySalesSummary);
router.get('/reports/items',             A, auth.requireRole('admin','manager'), rptCtrl.itemWiseSales);
router.get('/reports/gst',               A, auth.requireRole('admin','manager'), rptCtrl.gstSummary);
router.get('/reports/gstr1',             A, auth.requireRole('admin','manager'), rptCtrl.gstr1Export);
router.get('/reports/payments',          A, auth.requireRole('admin','manager'), rptCtrl.paymentSummary);
router.get('/reports/room-dues',         A, auth.requireRole('admin','manager'), rptCtrl.roomPendingDues);
router.get('/reports/inventory',         A, auth.requireRole('admin','manager'), rptCtrl.inventoryReport);
router.get('/reports/settings',          A, auth.requireRole('admin','manager'), rptCtrl.getHotelSettings);
router.put('/reports/settings',          A, auth.requireRole('admin','manager'), rptCtrl.updateHotelSettings);
 router.post('/reports/ai-chat',           A, auth.requireRole('admin','manager'), rptCtrl.aiChat);

// Hotel Operations History (view-only)
const A_ROLE = [A, auth.requireRole('admin','manager')];
router.get('/ops/room-occupancy',   ...A_ROLE, rptCtrl.roomOccupancyHistory);
router.get('/ops/room-service',     ...A_ROLE, rptCtrl.roomServiceHistory);
router.get('/ops/payments',         ...A_ROLE, rptCtrl.paymentsHistory);
router.get('/ops/daily-revenue',    ...A_ROLE, rptCtrl.dailyRevenueSummary);
router.get('/ops/housekeeping',     ...A_ROLE, rptCtrl.housekeepingHistory);
router.get('/ops/guest-stay-log',   ...A_ROLE, rptCtrl.guestStayLog);
router.get('/ops/maintenance',      ...A_ROLE, rptCtrl.maintenanceHistory);

// Comments
router.get   ('/comments',               A, commentCtrl.getComments);
router.post  ('/comments',               A, commentCtrl.addComment);
router.delete('/comments/:id',           A, ...v.uuidParam('id'), commentCtrl.deleteComment);

// Room Requests
router.get   ('/room-requests',          A, requestCtrl.getRequests);
router.get   ('/room-requests/all',      A, requestCtrl.getAllRequests);
router.post  ('/room-requests',          A, v.roomRequestValidator, requestCtrl.createRequest);
router.patch ('/room-requests/:id',      A, ...v.uuidParam('id'), requestCtrl.updateRequest);
router.delete('/room-requests/:id',      A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), requestCtrl.deleteRequest);

// Staff management
router.get   ('/staff',                  A, auth.requireRole('admin','manager'), staffCtrl.listStaff);
router.post  ('/staff',                  A, auth.requireRole('admin','manager'), v.createStaffValidator, staffCtrl.createStaff);
router.get   ('/staff/:id',              A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), staffCtrl.getStaff);
router.patch ('/staff/:id',              A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), staffCtrl.updateStaff);
router.delete('/staff/:id',              A, auth.requireRole('admin'),           ...v.uuidParam('id'), staffCtrl.deleteStaff);

// Grant / revoke login access for operational staff
router.post  ('/staff/:id/create-login', A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), staffCtrl.createStaffLogin);
router.delete('/staff/:id/revoke-login', A, auth.requireRole('admin'),           ...v.uuidParam('id'), staffCtrl.revokeStaffLogin);

// Assign staff to orders/rooms
router.patch ('/orders/:id/assign-staff',A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), staffCtrl.assignOrderStaff);
router.patch ('/rooms/:id/assign-staff', A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), staffCtrl.assignRoomStaff);

// Room tasks — staff can list and update status on their own tasks
router.get   ('/room-tasks',             A, staffCtrl.listRoomTasks);
router.post  ('/room-tasks',             A, auth.requireRole('admin','manager'), staffCtrl.createRoomTask);
router.patch ('/room-tasks/:id',         A, ...v.uuidParam('id'), staffCtrl.updateRoomTask);
router.delete('/room-tasks/:id',         A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), staffCtrl.deleteRoomTask);

module.exports = router;