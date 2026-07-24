const { body, param, query: qv, validationResult } = require('express-validator');

function handleValidation(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(422).json({
      success: false,
      error:   'Validation failed',
      details: errors.array().map(e => ({ field: e.path, message: e.msg })),
    });
  }
  next();
}

const uuidParam = (field = 'id') => [
  param(field).matches(/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/).withMessage(`${field} must be a valid UUID`),
  handleValidation,
];

const loginValidator = [
  body('email').isEmail().normalizeEmail().withMessage('Valid email required'),
  body('password').isLength({ min: 6 }).withMessage('Password min 6 chars'),
  handleValidation,
];

const createUserValidator = [
  body('name').trim().notEmpty().withMessage('Name required').isLength({ max: 100 }),
  body('email').isEmail().normalizeEmail(),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
  body('role').optional().isIn(['admin','manager','cashier','staff']),
  handleValidation,
];

const menuItemValidator = [
  body('category_id').isUUID().withMessage('category_id must be a valid UUID'),
  body('name').trim().isLength({ min: 1, max: 150 }).withMessage('Name required (max 150 chars)'),
  body('price').isFloat({ min: 0 }).withMessage('Price must be >= 0'),
  body('gst_percentage').optional().isFloat({ min: 0, max: 100 }).withMessage('GST must be 0–100'),
  body('stock_quantity').optional().isInt({ min: 0 }).withMessage('Stock must be >= 0'),
  handleValidation,
];

const stockUpdateValidator = [
  body('quantity').isInt({ min: 1 }).withMessage('Quantity must be >= 1'),
  body('change_type').isIn(['addition','adjustment']).withMessage('change_type must be addition or adjustment'),
  handleValidation,
];

const createOrderValidator = [
  body('order_type').isIn(['dine-in','room-service','takeaway']).withMessage('Invalid order_type'),
  body('table_id')
    .if(body('order_type').equals('dine-in'))
    .isUUID().withMessage('table_id required for dine-in'),
  body('room_id')
    .if(body('order_type').equals('room-service'))
    .isUUID().withMessage('room_id required for room-service'),
  body('items').isArray({ min: 1 }).withMessage('At least one item required'),
  body('items.*.menu_item_id').isUUID().withMessage('Each item must have a valid menu_item_id'),
  body('items.*.quantity').isInt({ min: 1 }).withMessage('Each item quantity must be >= 1'),
  handleValidation,
];

const updateOrderStatusValidator = [
  body('status').isIn(['new','preparing','ready','delivered','completed','cancelled', 'awaiting_payment']).withMessage('Invalid status'),
  handleValidation,
];

const paymentValidator = [
  body('payment_mode').isIn(['cash','card','upi','room_charge','online','wallet']).withMessage('Invalid payment_mode'),
  body('transaction_reference').optional().isLength({ max: 200 }).withMessage('Reference too long (max 200 chars)'),
  // amount is intentionally NOT accepted from the frontend — calculated server-side
  handleValidation,
];

const roomCheckinValidator = [
  body('guest_name').trim().isLength({ min: 1, max: 100 }).withMessage('Guest name required'),
  body('check_in_date').isDate().withMessage('Valid check_in_date required'),
  body('check_out_date').isDate().withMessage('Valid check_out_date required'),
  body('advance_payment').optional().isFloat({ min: 0 }).withMessage('Advance payment must be >= 0'),
  handleValidation,
];

const createRoomValidator = [
  body('room_number').trim().notEmpty().withMessage('Room number required').isLength({ max: 20 }),
  body('floor').optional().isInt({ min: 0, max: 200 }).withMessage('Floor must be 0–200'),
  body('rate_per_night').optional().isFloat({ min: 0 }).withMessage('Rate must be >= 0'),
  body('room_type').optional().isIn(['standard','deluxe','suite','executive','villa']).withMessage('Invalid room_type'),
  handleValidation,
];

const createStaffValidator = [
  body('name').trim().notEmpty().withMessage('Name is required').isLength({ max: 100 }),
  body('role').trim().notEmpty().withMessage('Role is required').isLength({ max: 50 }),
  body('phone_number').optional().isMobilePhone().withMessage('Invalid phone number'),
  handleValidation,
];

const roomRequestValidator = [
  body('title').trim().isLength({ min: 1, max: 200 }).withMessage('Title required (max 200 chars)'),
  body('category').optional().isIn(['housekeeping','maintenance','food','general','other','amenities','complaint']),
  body('priority').optional().isIn(['normal','high','urgent','low']),
  handleValidation,
];

module.exports = {
  handleValidation, uuidParam,
  loginValidator, createUserValidator,
  menuItemValidator, stockUpdateValidator,
  createOrderValidator, updateOrderStatusValidator,
  paymentValidator, roomCheckinValidator,
  createRoomValidator, createStaffValidator,
  roomRequestValidator,
};