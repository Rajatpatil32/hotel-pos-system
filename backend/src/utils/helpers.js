const { query } = require('../config/database');

/**
 * Generate a sequential, readable order number.
 * Format: ORD-YYYYMMDD-NNNN  e.g. ORD-20240315-0042
 */
async function generateOrderNumber() {
  const date = new Date().toISOString().slice(0,10).replace(/-/g,'');
  const res  = await query(`SELECT COUNT(*) FROM orders WHERE created_at::date = CURRENT_DATE`);
  const seq  = String(parseInt(res.rows[0].count) + 1).padStart(4,'0');
  return `ORD-${date}-${seq}`;
}

/**
 * Calculate totals and per-rate GST breakdown.
 * @param {Array} items - [{ unit_price, quantity, gst_percentage }]
 * @returns {{ subtotal, tax_amount, total_amount, gst_breakdown }}
 */
function calculateTotals(items) {
  let subtotal   = 0;
  let tax_amount = 0;
  const gst_breakdown = {};

  for (const item of items) {
    const lineTotal = parseFloat(item.unit_price) * item.quantity;
    const rate      = parseFloat(item.gst_percentage);
    const lineTax   = parseFloat(((lineTotal * rate) / 100).toFixed(2));

    subtotal   += lineTotal;
    tax_amount += lineTax;

    const key = `${rate}%`;
    if (!gst_breakdown[key]) gst_breakdown[key] = { rate, taxable: 0, tax: 0 };
    gst_breakdown[key].taxable += lineTotal;
    gst_breakdown[key].tax     += lineTax;
  }

  return {
    subtotal:     +subtotal.toFixed(2),
    tax_amount:   +tax_amount.toFixed(2),
    total_amount: +(subtotal + tax_amount).toFixed(2),
    gst_breakdown,
  };
}

/**
 * Format INR currency.
 */
function formatINR(amount) {
  return `₹${parseFloat(amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
}

/**
 * Safely parse a positive integer from string/number.
 */
function parsePositiveInt(val, fallback = 0) {
  const n = parseInt(val, 10);
  return isNaN(n) || n < 0 ? fallback : n;
}

module.exports = { generateOrderNumber, calculateTotals, formatINR, parsePositiveInt };
