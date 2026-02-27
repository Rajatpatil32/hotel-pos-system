const router = require('express').Router();
const auth   = require('../middleware/auth');
const v      = require('../middleware/validate');

const authCtrl    = require('../controllers/authController');
const menuCtrl    = require('../controllers/menuController');
const orderCtrl   = require('../controllers/orderController');
// const qrCtrl      = require('../controllers/qrController');
const commentCtrl = require('../controllers/commentController');
const requestCtrl = require('../controllers/requestController');
const billingCtrl = require('../controllers/billingController');
const roomCtrl    = require('../controllers/roomController');
const rptCtrl     = require('../controllers/reportsController');
const superCtrl   = require('../controllers/superController');

// ═══════════════════════════════════════════════════════════
// PUBLIC ROUTES — No authentication required
// ═══════════════════════════════════════════════════════════

// Hotel user login
router.post('/auth/login', v.loginValidator, authCtrl.login);

// Super-admin login
router.post('/super/login', v.loginValidator, authCtrl.superLogin);

// QR Customer Menu — public by tenant slug
// router.get ('/public/:slug/menu',                          qrCtrl.getPublicMenu);
// router.get ('/public/:slug/table/:qrToken',                qrCtrl.getTableByQR);
// router.post('/public/:slug/table/:qrToken/request-pin',    qrCtrl.requestPin);
// router.post('/public/:slug/table/:qrToken/verify-pin',     qrCtrl.verifyPin);
// router.post('/public/:slug/orders',                        qrCtrl.placePublicOrder);
// router.get ('/public/orders/:id/status',                   qrCtrl.getPublicOrderStatus);

// Public Room QR — customer scans room QR to make service requests
router.get ('/public/room/:qrToken',                       roomCtrl.getRoomByQR);
router.get ('/public/room/:qrToken/requests',              roomCtrl.getPublicRoomRequests);
router.post('/public/room/:qrToken/requests',              roomCtrl.createPublicRoomRequest);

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

// Menu (staff-facing, requires auth)
router.get ('/menu/public',              A, menuCtrl.getMenuPublic);
router.get ('/menu/categories',          A, menuCtrl.getCategories);
router.post('/menu/categories',          A, auth.requireRole('admin','manager'), menuCtrl.createCategory);
router.patch('/menu/categories/:id',     A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), menuCtrl.updateCategory);
router.delete('/menu/categories/:id',    A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), menuCtrl.deleteCategory);
router.get ('/menu/items',               A, menuCtrl.getMenuItems);
router.post('/menu/items',               A, auth.requireRole('admin','manager'), menuCtrl.createMenuItem);
router.patch('/menu/items/:id',          A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), menuCtrl.updateMenuItem);
router.delete('/menu/items/:id',         A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), menuCtrl.deleteMenuItem);
router.patch('/menu/items/:id/stock',    A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), menuCtrl.updateStock);
router.get ('/menu/low-stock',           A, auth.requireRole('admin','manager'), menuCtrl.getLowStockItems);
// Category delete with move-items option
router.post('/menu/categories/:id/move-items', A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), menuCtrl.moveCategoryItems);

// Tables
router.get   ('/tables',                 A, orderCtrl.getTables);
router.post  ('/tables',                 A, auth.requireRole('admin','manager'), orderCtrl.createTable);
router.patch ('/tables/:id',             A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), orderCtrl.updateTable);
router.delete('/tables/:id',             A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), orderCtrl.deleteTable);
router.patch ('/tables/:id/status',      A, ...v.uuidParam('id'), orderCtrl.updateTableStatus);
// Table QR sessions
// router.get   ('/tables/sessions',        A, auth.requireRole('admin','manager'), qrCtrl.listTableSessions);
// router.delete('/tables/sessions/:id',    A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), qrCtrl.closeTableSession);

// Orders
router.post  ('/orders',                 A, v.createOrderValidator, orderCtrl.createOrder);
router.get   ('/orders',                 A, orderCtrl.getOrders);
router.get   ('/orders/:id',             A, ...v.uuidParam('id'), orderCtrl.getOrder);
router.patch ('/orders/:id/status',      A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), v.updateOrderStatusValidator, orderCtrl.updateOrderStatus);

// Billing
router.post('/billing/orders/:id/payment',    A, auth.requireRole('admin','manager','cashier'), ...v.uuidParam('id'), v.paymentValidator, billingCtrl.recordPayment);
router.get ('/billing/orders/:id/invoice',    A, ...v.uuidParam('id'), billingCtrl.getInvoice);
router.get ('/billing/rooms/:room_id/ledger', A, auth.requireRole('admin','manager','cashier'), ...v.uuidParam('room_id'), billingCtrl.getRoomLedger);
router.post('/billing/rooms/:room_id/settle', A, auth.requireRole('admin','manager','cashier'), ...v.uuidParam('room_id'), billingCtrl.settleRoomLedger);

// Rooms — full CRUD
router.get   ('/rooms',                  A, roomCtrl.getRooms);
router.post  ('/rooms',                  A, auth.requireRole('admin','manager'), roomCtrl.createRoom);
router.patch ('/rooms/:id',              A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), roomCtrl.updateRoom);
router.delete('/rooms/:id',             A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), roomCtrl.deleteRoom);
router.get   ('/rooms/dues',             A, auth.requireRole('admin','manager'), roomCtrl.getAllRoomDues);
router.patch ('/rooms/:id/checkin',      A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), v.roomCheckinValidator, roomCtrl.checkIn);
router.patch ('/rooms/:id/checkout',     A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), roomCtrl.checkOut);
router.patch ('/rooms/:id/status',       A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), roomCtrl.updateRoomStatus);

// Reports
router.get('/reports/daily',             A, auth.requireRole('admin','manager'), rptCtrl.dailySalesSummary);
// router.get('/reports/items',             A, auth.requireRole('admin','manager'), rptCtrl.itemSalesReport);
// router.get('/reports/gst',               A, auth.requireRole('admin','manager'), rptCtrl.gstReport);
router.get('/reports/payments',          A, auth.requireRole('admin','manager'), rptCtrl.paymentSummary);
router.get('/reports/room-dues',         A, auth.requireRole('admin','manager'), rptCtrl.roomPendingDues);
router.get('/reports/inventory',         A, auth.requireRole('admin','manager'), rptCtrl.inventoryReport);

// Comments
router.get   ('/comments',               A, commentCtrl.getComments);
router.post  ('/comments',               A, commentCtrl.addComment);
router.delete('/comments/:id',           A, ...v.uuidParam('id'), commentCtrl.deleteComment);

// Room Requests (staff-facing)
router.get   ('/room-requests',          A, requestCtrl.getRequests);
router.post  ('/room-requests',          A, requestCtrl.createRequest);
router.patch ('/room-requests/:id',      A, ...v.uuidParam('id'), requestCtrl.updateRequest);
router.delete('/room-requests/:id',      A, auth.requireRole('admin','manager'), ...v.uuidParam('id'), requestCtrl.deleteRequest);

module.exports = router;