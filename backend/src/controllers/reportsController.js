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
        COALESCE(rm.advance_payment, 0) AS advance_payment,
        rm.advance_payment_mode,
        GREATEST((CURRENT_DATE - rm.check_in_date)::int, 1) AS nights_stayed,
        (rm.rate_per_night * GREATEST((CURRENT_DATE - rm.check_in_date)::int, 1))::numeric AS room_rent,
        GREATEST(
          (rm.rate_per_night * GREATEST((CURRENT_DATE - rm.check_in_date)::int, 1))
          - COALESCE(rm.advance_payment, 0),
          0
        )::numeric AS total_due
      FROM rooms rm
      WHERE 
        rm.status = 'occupied'
        AND (rm.tenant_id = $1 OR rm.tenant_id IS NULL)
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
  try {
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
        AND (m.tenant_id = $1 OR m.tenant_id IS NULL)
      GROUP BY m.id, c.name
      ORDER BY m.stock_quantity ASC
    `, [tid]);


    res.json({ success:true, data:r.rows });
  } catch (err) {
    res.status(500).json({ success:false, error:'Failed to generate inventory report' });
  }
}


// ══════════════════════════════════════════════════════════════
// HOTEL OPERATIONS HISTORY ENDPOINTS
// ══════════════════════════════════════════════════════════════

// ── Room Occupancy History ─────────────────────────────────
async function roomOccupancyHistory(req, res) {
  try {
    const { date_from, date_to, status } = req.query;
    const tid = req.tenantId;
    const from = date_from || new Date().toISOString().slice(0,10);
    const to   = date_to   || from;
    const p = [tid, from, to];
    let extra = '';
    if (status) { p.push(status); extra = ` AND r.status=$${p.length}`; }
    const r = await query(`
      SELECT r.room_number, r.room_type, r.floor, r.status,
             r.guest_name, r.guest_phone,
             r.check_in_date, r.check_out_date,
             r.notes,
             s.name AS assigned_staff_name,
             r.updated_at
      FROM rooms r
      LEFT JOIN staff s ON s.id=r.assigned_staff_id
      WHERE (r.tenant_id=$1 OR r.tenant_id IS NULL)
        AND (
          (r.check_in_date BETWEEN $2 AND $3)
          OR (r.check_out_date BETWEEN $2 AND $3)
          OR (r.status='occupied' AND r.check_in_date<=$3)
        )
        ${extra}
      ORDER BY r.room_number`, p);
    res.json({ success:true, data:r.rows });
  } catch(e) { logger.error('roomOccupancyHistory:', e); res.status(500).json({ success:false, error:'Failed' }); }
}

// ── Room Service Orders History ────────────────────────────
async function roomServiceHistory(req, res) {
  try {
    const { date_from, date_to, status } = req.query;
    const tid = req.tenantId;
    const from = date_from || new Date().toISOString().slice(0,10);
    const to   = date_to   || from;
    const p = [tid, from, to];
    let extra = '';
    if (status) { p.push(status); extra = ` AND o.status=$${p.length}`; }
    const r = await query(`
      SELECT o.id, o.order_number, o.status, o.payment_status,
             o.total_amount, o.notes, o.created_at,
             rm.room_number, rm.guest_name,
             s.name AS assigned_staff_name,
             json_agg(json_build_object(
               'name', oi.item_name,
               'qty',  oi.quantity,
               'price',oi.unit_price,
               'total',oi.subtotal
             ) ORDER BY oi.created_at) AS items
      FROM orders o
      JOIN rooms rm ON rm.id=o.room_id
      LEFT JOIN order_items oi ON oi.order_id=o.id
      LEFT JOIN staff s ON s.id=o.assigned_staff_id
      WHERE (o.tenant_id=$1 OR o.tenant_id IS NULL)
        AND o.order_type='room-service'
        AND o.created_at::date BETWEEN $2 AND $3
        ${extra}
      GROUP BY o.id, rm.room_number, rm.guest_name, s.name
      ORDER BY o.created_at DESC`, p);
    res.json({ success:true, data:r.rows });
  } catch(e) { logger.error('roomServiceHistory:', e); res.status(500).json({ success:false, error:'Failed' }); }
}

// ── Combined Payments History ──────────────────────────────
async function paymentsHistory(req, res) {
  try {
    const { date_from, date_to, payment_mode } = req.query;
    const tid = req.tenantId;
    const from = date_from || new Date().toISOString().slice(0,10);
    const to   = date_to   || from;
    const p = [tid, from, to];
    let extra = '';
    if (payment_mode) { p.push(payment_mode); extra = ` AND p.payment_mode=$${p.length}`; }
    const r = await query(`
      SELECT p.id, p.payment_mode, p.amount, p.transaction_reference, p.paid_at,
             o.order_number, o.order_type, o.payment_status,
             COALESCE(rm.guest_name, o.notes, 'Walk-in') AS guest_name,
             rm.room_number,
             tbl.table_number,
             u.name AS collected_by
      FROM payments p
      JOIN orders o ON o.id=p.order_id
      LEFT JOIN rooms rm ON rm.id=o.room_id
      LEFT JOIN restaurant_tables tbl ON tbl.id=o.table_id
      LEFT JOIN users u ON u.id=p.processed_by
      WHERE (o.tenant_id=$1 OR o.tenant_id IS NULL)
        AND p.paid_at::date BETWEEN $2 AND $3
        ${extra}
      ORDER BY p.paid_at DESC`, p);
    res.json({ success:true, data:r.rows });
  } catch(e) { logger.error('paymentsHistory:', e); res.status(500).json({ success:false, error:'Failed' }); }
}

// ── Daily Revenue Summary ──────────────────────────────────
async function dailyRevenueSummary(req, res) {
  try {
    const { date_from, date_to } = req.query;
    const tid = req.tenantId;
    const from = date_from || new Date(Date.now()-6*86400000).toISOString().slice(0,10);
    const to   = date_to   || new Date().toISOString().slice(0,10);
    const r = await query(`
      SELECT
        o.created_at::date AS date,
        COALESCE(SUM(o.total_amount) FILTER (WHERE o.order_type='room-service'),0)::numeric    AS food_revenue,
        COALESCE(SUM(o.total_amount) FILTER (WHERE o.order_type!='room-service'),0)::numeric   AS other_revenue,
        COALESCE(SUM(p.amount) FILTER (WHERE p.payment_mode='cash'),0)::numeric    AS cash_payments,
        COALESCE(SUM(p.amount) FILTER (WHERE p.payment_mode='card'),0)::numeric    AS card_payments,
        COALESCE(SUM(p.amount) FILTER (WHERE p.payment_mode='upi'),0)::numeric     AS upi_payments,
        COALESCE(SUM(o.total_amount) FILTER (WHERE o.payment_status='pending'),0)::numeric AS pending_payments,
        COALESCE(SUM(o.total_amount),0)::numeric AS total_revenue
      FROM orders o
      LEFT JOIN payments p ON p.order_id=o.id
      WHERE (o.tenant_id=$1 OR o.tenant_id IS NULL)
        AND o.created_at::date BETWEEN $2 AND $3
        AND o.status NOT IN ('cancelled')
      GROUP BY o.created_at::date
      ORDER BY date DESC`, [tid, from, to]);
    res.json({ success:true, data:r.rows, period:{ from, to } });
  } catch(e) { logger.error('dailyRevenueSummary:', e); res.status(500).json({ success:false, error:'Failed' }); }
}

// ── Housekeeping / Cleaning Tasks ─────────────────────────
async function housekeepingHistory(req, res) {
  try {
    const { date_from, date_to, status } = req.query;
    const tid = req.tenantId;
    const from = date_from || new Date().toISOString().slice(0,10);
    const to   = date_to   || from;
    const p = [tid, from, to];
    let extra = '';
    if (status) { p.push(status); extra = ` AND rt.status=$${p.length}`; }

    // First try room_tasks (if table exists), fallback gracefully
    let rows = [];
    try {
      const r = await query(`
        SELECT rt.id, rt.title, rt.task_type, rt.status, rt.priority,
               rt.created_at, rt.started_at, rt.completed_at, rt.description,
               r.room_number,
               s.name AS staff_name
        FROM room_tasks rt
        LEFT JOIN rooms r ON r.id=rt.room_id
        LEFT JOIN staff s ON s.id=rt.assigned_staff_id
        WHERE (rt.tenant_id=$1 OR rt.tenant_id IS NULL)
          AND rt.created_at::date BETWEEN $2 AND $3
          ${extra}
        ORDER BY rt.created_at DESC`, p);
      rows = r.rows;
    } catch { /* room_tasks may not exist yet */ }

    res.json({ success:true, data:rows });
  } catch(e) { logger.error('housekeepingHistory:', e); res.status(500).json({ success:false, error:'Failed' }); }
}

// ── Guest Stay Log ─────────────────────────────────────────
async function guestStayLog(req, res) {
  try {
    const { date_from, date_to } = req.query;
    const tid = req.tenantId;
    const from = date_from || new Date(Date.now()-30*86400000).toISOString().slice(0,10);
    const to   = date_to   || new Date().toISOString().slice(0,10);
    const r = await query(`
      SELECT r.room_number, r.room_type, r.floor,
             r.guest_name, r.guest_phone,
             r.check_in_date, r.check_out_date,
             r.status,
             r.notes,
             CASE 
               WHEN r.check_in_date IS NOT NULL AND r.check_out_date IS NOT NULL 
               THEN (r.check_out_date - r.check_in_date)
               WHEN r.check_in_date IS NOT NULL 
               THEN (CURRENT_DATE - r.check_in_date)
               ELSE NULL
             END AS stay_days,
             (SELECT SUM(o.total_amount) FROM orders o 
              WHERE o.room_id=r.id AND o.payment_status='pending') AS pending_amount,
             r.updated_at
      FROM rooms r
      WHERE (r.tenant_id=$1 OR r.tenant_id IS NULL)
        AND r.guest_name IS NOT NULL
        AND (
          r.check_in_date BETWEEN $2 AND $3
          OR r.check_out_date BETWEEN $2 AND $3
          OR (r.status='occupied' AND r.check_in_date<=$3)
        )
      ORDER BY r.check_in_date DESC NULLS LAST`, [tid, from, to]);
    res.json({ success:true, data:r.rows });
  } catch(e) { logger.error('guestStayLog:', e); res.status(500).json({ success:false, error:'Failed' }); }
}

// ── Maintenance Issues ─────────────────────────────────────
async function maintenanceHistory(req, res) {
  try {
    const { date_from, date_to, status } = req.query;
    const tid = req.tenantId;
    const from = date_from || new Date(Date.now()-30*86400000).toISOString().slice(0,10);
    const to   = date_to   || new Date().toISOString().slice(0,10);
    const p = [tid, from, to];
    let extra = '';
    if (status) { p.push(status); extra = ` AND rt.status=$${p.length}`; }

    let rows = [];
    try {
      const r = await query(`
        SELECT rt.id, rt.title, rt.description, rt.task_type, rt.status, rt.priority,
               rt.created_at, rt.completed_at,
               r.room_number,
               s.name AS staff_name
        FROM room_tasks rt
        LEFT JOIN rooms r ON r.id=rt.room_id
        LEFT JOIN staff s ON s.id=rt.assigned_staff_id
        WHERE (rt.tenant_id=$1 OR rt.tenant_id IS NULL)
          AND rt.task_type='maintenance'
          AND rt.created_at::date BETWEEN $2 AND $3
          ${extra}
        ORDER BY rt.created_at DESC`, p);
      rows = r.rows;
    } catch { /* room_tasks may not exist yet */ }

    res.json({ success:true, data:rows });
  } catch(e) { logger.error('maintenanceHistory:', e); res.status(500).json({ success:false, error:'Failed' }); }
}

module.exports = { dailySalesSummary, itemWiseSales, gstSummary, paymentSummary, roomPendingDues, inventoryReport, roomOccupancyHistory, roomServiceHistory, paymentsHistory, dailyRevenueSummary, housekeepingHistory, guestStayLog, maintenanceHistory };