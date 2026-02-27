const { body, param, validationResult } = require('express-validator');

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
  param(field).isUUID().withMessage(`${field} must be a valid UUID`),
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
  body('category_id').isUUID(),
  body('name').trim().isLength({ min: 1, max: 150 }),
  body('price').isFloat({ min: 0 }),
  body('gst_percentage').optional().isFloat({ min: 0, max: 100 }),
  body('stock_quantity').optional().isInt({ min: 0 }),
  handleValidation,
];

const stockUpdateValidator = [
  body('quantity').isInt({ min: 1 }).withMessage('Quantity must be >= 1'),
  body('change_type').isIn(['addition','adjustment']).withMessage('change_type must be addition or adjustment'),
  handleValidation,
];

const createOrderValidator = [
  body('order_type').isIn(['dine-in','room-service','takeaway']),
  body('table_id')
    .if(body('order_type').equals('dine-in'))
    .isUUID().withMessage('table_id required for dine-in'),
  body('room_id')
    .if(body('order_type').equals('room-service'))
    .isUUID().withMessage('room_id required for room-service'),
  body('items').isArray({ min: 1 }).withMessage('At least one item required'),
  body('items.*.menu_item_id').isUUID(),
  body('items.*.quantity').isInt({ min: 1 }),
  handleValidation,
];

const updateOrderStatusValidator = [
  body('status').isIn(['new','preparing','ready','delivered','completed','cancelled']),
  handleValidation,
];

const paymentValidator = [
  body('payment_mode').isIn(['cash','card','upi','room_charge']),
  body('amount').isFloat({ min: 0.01 }),
  handleValidation,
];

const roomCheckinValidator = [
  body('guest_name').trim().isLength({ min: 1, max: 100 }),
  body('check_in_date').isDate(),
  body('check_out_date').isDate(),
  handleValidation,
];

module.exports = {
  handleValidation, uuidParam,
  loginValidator, createUserValidator,
  menuItemValidator, stockUpdateValidator,
  createOrderValidator, updateOrderStatusValidator,
  paymentValidator, roomCheckinValidator,
};