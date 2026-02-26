const router = require('express').Router();
const auth   = require('../middleware/auth');
const v      = require('../middleware/validate');

const authCtrl    = require('../controllers/authController');
const menuCtrl    = require('../controllers/menuController');
const orderCtrl   = require('../controllers/orderController');
const commentCtrl = require('../controllers/commentController');
const requestCtrl = require('../controllers/requestController');
const billingCtrl = require('../controllers/billingController');
const roomCtrl    = require('../controllers/roomController');
const rptCtrl     = require('../controllers/reportsController');
const superCtrl   = require('../controllers/superController');

// ── PUBLIC: Hotel user auth ───────────────────────────────
router.post('/auth/login', v.loginValidator, authCtrl.login);
router.get ('/auth/me',    auth.requireAuth, authCtrl.getMe);

// ── SUPER-ADMIN AUTH ──────────────────────────────────────
router.post('/super/login',  v.loginValidator, authCtrl.superLogin);
router.get ('/super/me',     auth.requireSuperAuth, (req,res) => res.json({ success:true, admin:req.superAdmin }));

// ── SUPER-ADMIN: Platform management ─────────────────────
const SA = auth.requireSuperAuth;
router.get   ('/super/stats',                 SA, superCtrl.platformStats);
router.get   ('/super/tenants',               SA, superCtrl.listTenants);
router.post  ('/super/tenants',               SA, superCtrl.createTenant);
router.get   ('/super/tenants/:id',           SA, ...v.uuidParam('id'), superCtrl.getTenant);
router.patch ('/super/tenants/:id',           SA, ...v.uuidParam('id'), superCtrl.updateTenant);
router.patch ('/super/tenants/:id/toggle',    SA, ...v.uuidParam('id'), superCtrl.toggleTenant);
router.get   ('/super/tenants/:id/users',     SA, ...v.uuidParam('id'), superCtrl.listTenantUsers);
router.post  ('/super/tenants/:id/users',     SA, ...v.uuidParam('id'), superCtrl.createTenantUser);
router.get   ('/super/billing',               SA, superCtrl.listBilling);
router.post  ('/super/billing',               SA, superCtrl.addBillingRecord);

// ── ALL ROUTES BELOW REQUIRE HOTEL USER AUTH ──────────────
// ── Staff management ──────────────────────────────────────
router.get   ('/auth/users',             auth.requireAuth, auth.requireRole('admin','manager'), authCtrl.listUsers);
router.post  ('/auth/users',             auth.requireAuth, auth.requireRole('admin'),  v.createUserValidator, authCtrl.createUser);
router.patch ('/auth/users/:id/toggle',  auth.requireAuth, auth.requireRole('admin'), ...v.uuidParam('id'),   authCtrl.toggleUser);

// ── Menu ─────────────────────────────────────────────────
router.get ('/menu/public',               auth.requireAuth, menuCtrl.getMenuPublic);
router.get ('/menu/categories',           auth.requireAuth, menuCtrl.getCategories);
router.post('/menu/categories',           auth.requireAuth, auth.requireRole('admin','manager'), menuCtrl.createCategory);
router.patch('/menu/categories/:id',      auth.requireAuth, auth.requireRole('admin','manager'), ...v.uuidParam('id'), menuCtrl.updateCategory);
router.get ('/menu/items',                auth.requireAuth, menuCtrl.getMenuItems);
router.post('/menu/items',                auth.requireAuth, auth.requireRole('admin','manager'), menuCtrl.createMenuItem);
router.patch('/menu/items/:id',           auth.requireAuth, auth.requireRole('admin','manager'), ...v.uuidParam('id'), menuCtrl.updateMenuItem);
router.delete('/menu/items/:id',          auth.requireAuth, auth.requireRole('admin','manager'), ...v.uuidParam('id'), menuCtrl.deleteMenuItem);
router.patch('/menu/items/:id/stock',     auth.requireAuth, auth.requireRole('admin','manager'), ...v.uuidParam('id'), menuCtrl.updateStock);
router.get ('/menu/low-stock',            auth.requireAuth, auth.requireRole('admin','manager'), menuCtrl.getLowStockItems);

// ── Tables ───────────────────────────────────────────────
router.get   ('/tables',          auth.requireAuth, orderCtrl.getTables);
router.patch ('/tables/:id/status', auth.requireAuth, auth.requireRole('admin','manager'), ...v.uuidParam('id'), orderCtrl.updateTableStatus);

// ── Orders ───────────────────────────────────────────────
router.post  ('/orders',           auth.requireAuth, v.createOrderValidator, orderCtrl.createOrder);
router.get   ('/orders',           auth.requireAuth, auth.requireRole('admin','manager','cashier'), orderCtrl.getOrders);
router.get   ('/orders/:id',       auth.requireAuth, ...v.uuidParam('id'), orderCtrl.getOrder);
router.patch ('/orders/:id/status',auth.requireAuth, auth.requireRole('admin','manager'), ...v.uuidParam('id'), v.updateOrderStatusValidator, orderCtrl.updateOrderStatus);

// ── Billing ──────────────────────────────────────────────
router.post('/billing/orders/:id/payment',    auth.requireAuth, auth.requireRole('admin','manager','cashier'), ...v.uuidParam('id'), v.paymentValidator, billingCtrl.recordPayment);
router.get ('/billing/orders/:id/invoice',    auth.requireAuth, ...v.uuidParam('id'), billingCtrl.getInvoice);
router.get ('/billing/rooms/:room_id/ledger', auth.requireAuth, auth.requireRole('admin','manager','cashier'), ...v.uuidParam('room_id'), billingCtrl.getRoomLedger);
router.post('/billing/rooms/:room_id/settle', auth.requireAuth, auth.requireRole('admin','manager','cashier'), ...v.uuidParam('room_id'), billingCtrl.settleRoomLedger);

// ── Rooms ────────────────────────────────────────────────
router.get   ('/rooms',               auth.requireAuth, roomCtrl.getRooms);
router.get   ('/rooms/dues',          auth.requireAuth, auth.requireRole('admin','manager'), roomCtrl.getAllRoomDues);
router.patch ('/rooms/:id/checkin',   auth.requireAuth, auth.requireRole('admin','manager'), ...v.uuidParam('id'), v.roomCheckinValidator, roomCtrl.checkIn);
router.patch ('/rooms/:id/checkout',  auth.requireAuth, auth.requireRole('admin','manager'), ...v.uuidParam('id'), roomCtrl.checkOut);
router.patch ('/rooms/:id/status',    auth.requireAuth, auth.requireRole('admin','manager'), ...v.uuidParam('id'), roomCtrl.updateRoomStatus);

// ── Reports ──────────────────────────────────────────────
router.get('/reports/daily',     auth.requireAuth, auth.requireRole('admin','manager'), rptCtrl.dailySalesSummary);
// router.get('/reports/items',     auth.requireAuth, auth.requireRole('admin','manager'), rptCtrl.itemSalesReport);
// router.get('/reports/gst',       auth.requireAuth, auth.requireRole('admin','manager'), rptCtrl.gstReport);
// router.get('/reports/payments',  auth.requireAuth, auth.requireRole('admin','manager'), rptCtrl.paymentSummary);
// router.get('/reports/room-dues', auth.requireAuth, auth.requireRole('admin','manager'), rptCtrl.roomPendingDues);
// router.get('/reports/inventory', auth.requireAuth, auth.requireRole('admin','manager'), rptCtrl.inventoryReport);

// ── Comments ─────────────────────────────────────────────
router.get   ('/comments',       auth.requireAuth, commentCtrl.getComments);
router.post  ('/comments',       auth.requireAuth, commentCtrl.addComment);
router.delete('/comments/:id',   auth.requireAuth, ...v.uuidParam('id'), commentCtrl.deleteComment);

// ── Room Requests ─────────────────────────────────────────
router.get   ('/room-requests',      auth.requireAuth, requestCtrl.getRequests);
router.post  ('/room-requests',      auth.requireAuth, requestCtrl.createRequest);
router.patch ('/room-requests/:id',  auth.requireAuth, ...v.uuidParam('id'), requestCtrl.updateRequest);
router.delete('/room-requests/:id',  auth.requireAuth, auth.requireRole('admin','manager'), ...v.uuidParam('id'), requestCtrl.deleteRequest);

module.exports = router;