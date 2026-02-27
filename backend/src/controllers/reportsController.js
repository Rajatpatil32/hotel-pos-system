const { query } = require('../config/database');
const { logger } = require('../utils/logger');

async function dailySalesSummary(req, res) {
  try {
    const { date = new Date().toISOString().slice(0,10) } = req.query;

    const summary = await query(`
      SELECT
        COUNT(*)::int                    AS total_orders,
        COUNT(*) FILTER (WHERE status='completed')::int AS completed_orders,
        COUNT(*) FILTER (WHERE status='cancelled')::int AS cancelled_orders,
        COALESCE(SUM(total_amount) FILTER (WHERE status!='cancelled'),0)::numeric AS gross_sales,
        COALESCE(SUM(subtotal)     FILTER (WHERE status!='cancelled'),0)::numeric AS taxable_amount,
        COALESCE(SUM(tax_amount)   FILTER (WHERE status!='cancelled'),0)::numeric AS total_tax,
        COALESCE(SUM(total_amount) FILTER (WHERE payment_status='paid' AND status='completed'),0)::numeric AS collected,
        COUNT(*) FILTER (WHERE order_type='dine-in')::int       AS dine_in_count,
        COUNT(*) FILTER (WHERE order_type='room-service')::int  AS room_service_count,
        COUNT(*) FILTER (WHERE order_type='takeaway')::int      AS takeaway_count
      FROM orders
      WHERE created_at::date = $1`, [date]);

    const byPaymode = await query(`
      SELECT p.payment_mode, COUNT(p.id)::int AS transactions,
             COALESCE(SUM(p.amount),0)::numeric AS total
      FROM payments p
      JOIN orders o ON o.id=p.order_id
      WHERE p.paid_at::date=$1
      GROUP BY p.payment_mode`, [date]);

    res.json({
      success: true,
      data: {
        date,
        summary: summary.rows[0],
        by_payment_mode: byPaymode.rows,
      }
    });
  } catch (err) {
    logger.error('Daily sales error:', err);
    res.status(500).json({ success:false, error:'Failed to generate report' });
  }
}

async function itemWiseSales(req, res) {
  try {
    const { date_from, date_to, limit=20 } = req.query;
    const from = date_from || new Date().toISOString().slice(0,10);
    const to   = date_to   || from;

    const r = await query(`
      SELECT oi.item_name,
             SUM(oi.quantity)::int       AS qty_sold,
             AVG(oi.unit_price)::numeric AS avg_price,
             SUM(oi.subtotal)::numeric   AS revenue,
             SUM(oi.tax_amount)::numeric AS tax_collected
      FROM order_items oi
      JOIN orders o ON o.id=oi.order_id
      WHERE o.created_at::date BETWEEN $1 AND $2
        AND o.status NOT IN ('cancelled')
      GROUP BY oi.item_name
      ORDER BY revenue DESC
      LIMIT $3`, [from, to, limit]);

    res.json({ success:true, data:r.rows, period:{ from, to } });
  } catch (err) {
    res.status(500).json({ success:false, error:'Failed to generate item report' });
  }
}

async function gstSummary(req, res) {
  try {
    const { date_from, date_to } = req.query;
    const from = date_from || new Date().toISOString().slice(0,10);
    const to   = date_to   || from;

    const r = await query(`
      SELECT oi.gst_percent AS gst_rate,
             SUM(oi.subtotal)::numeric   AS taxable_value,
             SUM(oi.tax_amount)::numeric AS tax_amount,
             SUM(oi.subtotal + oi.tax_amount)::numeric AS total
      FROM order_items oi
      JOIN orders o ON o.id=oi.order_id
      WHERE o.created_at::date BETWEEN $1 AND $2
        AND o.status NOT IN ('cancelled')
      GROUP BY oi.gst_percent
      ORDER BY oi.gst_percent`, [from, to]);

    const totals = r.rows.reduce(
      (acc, row) => ({
        taxable_value: acc.taxable_value + parseFloat(row.taxable_value),
        tax_amount:    acc.tax_amount    + parseFloat(row.tax_amount),
        total:         acc.total         + parseFloat(row.total),
      }),
      { taxable_value:0, tax_amount:0, total:0 }
    );

    res.json({
      success: true,
      data: {
        period: { from, to },
        by_rate: r.rows,
        totals,
        hotel_gst: process.env.HOTEL_GST_NUMBER || 'NOT SET',
      }
    });
  } catch (err) {
    res.status(500).json({ success:false, error:'Failed to generate GST report' });
  }
}

async function paymentSummary(req, res) {
  try {
    const { date_from, date_to } = req.query;
    const from = date_from || new Date().toISOString().slice(0,10);
    const to   = date_to   || from;

    const r = await query(`
      SELECT payment_mode,
             COUNT(id)::int           AS transactions,
             SUM(amount)::numeric     AS total_amount,
             MIN(amount)::numeric     AS min_txn,
             MAX(amount)::numeric     AS max_txn,
             AVG(amount)::numeric     AS avg_txn
      FROM payments
      WHERE paid_at::date BETWEEN $1 AND $2
      GROUP BY payment_mode
      ORDER BY total_amount DESC`, [from, to]);

    const grandTotal = r.rows.reduce((s,row) => s + parseFloat(row.total_amount), 0);
    res.json({ success:true, data:r.rows, grand_total: +grandTotal.toFixed(2), period:{ from, to } });
  } catch (err) {
    res.status(500).json({ success:false, error:'Failed to generate payment report' });
  }
}

async function roomPendingDues(req, res) {
  try {
    const tid = req.tenantId;

    const r = await query(`
      SELECT 
        rm.room_number,
        rm.floor,
        rm.room_type,
        rm.guest_name,
        rm.guest_phone,
        rm.check_in_date,
        rm.check_out_date,
        rm.rate_per_night,
        (rm.rate_per_night * 
          GREATEST(
            (CURRENT_DATE - rm.check_in_date), 
            1
          )
        )::numeric AS total_due
      FROM rooms rm
      WHERE 
        rm.status = 'occupied'
        AND rm.tenant_id = $1
      ORDER BY total_due DESC
    `, [tid]);

    const grandTotal = r.rows.reduce(
      (s,row) => s + parseFloat(row.total_due),
      0
    );

    res.json({
      success:true,
      data:r.rows,
      grand_total:+grandTotal.toFixed(2)
    });

  } catch (err) {
    res.status(500).json({
      success:false,
      error:'Failed to fetch pending dues'
    });
  }
}
async function inventoryReport(req, res) {

  const tid = req.tenantId;
  // try {
    const r = await query(`
      SELECT 
        m.name, 
        c.name AS category, 
        m.stock_quantity, 
        m.is_available,
        COALESCE(
          SUM(il.quantity) 
          FILTER (
            WHERE il.change_type='deduction' 
            AND il.created_at::date = CURRENT_DATE
          ),
        0)::int AS today_sold
      FROM menu_items m
      JOIN categories c 
        ON c.id = m.category_id
      LEFT JOIN inventory_log il 
        ON il.menu_item_id = m.id
      WHERE 
        m.is_available = true
        AND m.tenant_id = $1
      GROUP BY m.id, c.name
      ORDER BY m.stock_quantity ASC
    `, [tid]);


    res.json({ success:true, data:r.rows });
  // } catch (err) {
  //   res.status(500).json({ success:false, error:'Failed to generate inventory report' });
  // }
}

module.exports = { dailySalesSummary, itemWiseSales, gstSummary, paymentSummary, roomPendingDues, inventoryReport };
