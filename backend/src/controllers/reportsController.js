const { query } = require('../config/database');
const { logger } = require('../utils/logger');

// ── Hotel Settings (GSTIN etc.) ───────────────────────────
async function getHotelSettings(req, res) {
  try {
    const tid = req.tenantId;
    let rows = [];
    try {
      // Try tenant-scoped first, fall back to global settings (single-tenant)
      const r = await query(
        `SELECT key, value FROM hotel_settings WHERE tenant_id=$1 OR tenant_id IS NULL ORDER BY tenant_id DESC NULLS LAST`,
        [tid]
      );
      // Deduplicate: tenant-specific wins over global
      const seen = new Set();
      rows = r.rows.filter(row => { if (seen.has(row.key)) return false; seen.add(row.key); return true; });
    } catch { /* table may not exist yet */ }
    const settings = {};
    rows.forEach(r => { settings[r.key] = r.value; });
    // Env fallbacks
    if (!settings.hotel_gst_number) settings.hotel_gst_number = process.env.HOTEL_GST_NUMBER || process.env.HOTEL_GST || '';
    if (!settings.hotel_name)       settings.hotel_name       = process.env.HOTEL_NAME || '';
    res.json({ success:true, data:settings });
  } catch(err) {
    res.status(500).json({ success:false, error:'Failed to load settings' });
  }
}

async function updateHotelSettings(req, res) {
  try {
    const tid = req.tenantId;
    const { hotel_gst_number, hotel_name, qr_payment_mode, default_gst_rate } = req.body;
    const updates = [];
    if (hotel_gst_number !== undefined) updates.push(['hotel_gst_number', hotel_gst_number]);
    if (hotel_name       !== undefined) updates.push(['hotel_name',       hotel_name]);
    if (default_gst_rate !== undefined) updates.push(['default_gst_rate', String(default_gst_rate)]);
    if (qr_payment_mode  !== undefined) {
      if (!['after_order','before_order'].includes(qr_payment_mode))
        return res.status(422).json({ success:false, error:'qr_payment_mode must be after_order or before_order' });
      updates.push(['qr_payment_mode', qr_payment_mode]);
    }
    for (const [key, value] of updates) {
      // Try tenant-scoped upsert first (multi-tenant schema has UNIQUE(key, tenant_id))
      // Fall back to global upsert (single-tenant / Supabase with UNIQUE(key) only)
      try {
        await query(
          `INSERT INTO hotel_settings (key,value,tenant_id,updated_at) VALUES ($1,$2,$3,NOW())
           ON CONFLICT (key,tenant_id) DO UPDATE SET value=EXCLUDED.value, updated_at=NOW()`,
          [key, value, tid]
        );
      } catch {
        try {
          await query(
            `INSERT INTO hotel_settings (key,value,updated_at) VALUES ($1,$2,NOW())
             ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=NOW()`,
            [key, value]
          );
        } catch (innerErr) {
          logger.warn(`hotel_settings upsert failed for key="${key}":`, innerErr.message);
        }
      }
    }
    res.json({ success:true, message:'Settings saved' });
  } catch(err) {
    logger.error('updateHotelSettings:', err);
    res.status(500).json({ success:false, error:'Failed to save settings' });
  }
}

// ── Helper: get GSTIN ──────────────────────────────────────
async function getGSTIN(tenantId) {
  try {
    const r = await query(
      "SELECT value FROM hotel_settings WHERE key='hotel_gst_number' AND (tenant_id=$1 OR tenant_id IS NULL) ORDER BY tenant_id DESC NULLS LAST LIMIT 1",
      [tenantId]
    );
    if (r.rows.length && r.rows[0].value) return r.rows[0].value;
  } catch {}
  return process.env.HOTEL_GST_NUMBER || process.env.HOTEL_GST || 'NOT SET';
}

// ── Daily Sales Summary ────────────────────────────────────
async function dailySalesSummary(req, res) {
  try {
    const tid = req.tenantId;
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
      WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::date = $1
        AND tenant_id = $2`, [date, tid]);

    const byPaymode = await query(`
      SELECT p.payment_mode, COUNT(p.id)::int AS transactions,
             COALESCE(SUM(p.amount),0)::numeric AS total
      FROM payments p
      JOIN orders o ON o.id=p.order_id
      WHERE (p.paid_at AT TIME ZONE 'Asia/Kolkata')::date=$1
        AND o.tenant_id = $2
      GROUP BY p.payment_mode`, [date, tid]);

    res.json({
      success: true,
      data: { date, summary: summary.rows[0], by_payment_mode: byPaymode.rows }
    });
  } catch (err) {
    logger.error('Daily sales error:', err);
    res.status(500).json({ success:false, error:'Failed to generate report' });
  }
}

// ── Item-wise Sales (with date column) ────────────────────
async function itemWiseSales(req, res) {
  try {
    const tid = req.tenantId;
    const { date_from, date_to } = req.query;
    const safeLimit = Math.min(Math.max(1, parseInt(req.query.limit) || 50), 500);
    const from = date_from || new Date().toISOString().slice(0,10);
    const to   = date_to   || from;

    const r = await query(`
      SELECT
        (o.created_at AT TIME ZONE 'Asia/Kolkata')::date AS date,
        oi.item_name,
        o.order_type,
        SUM(oi.quantity)::int           AS qty_sold,
        AVG(oi.unit_price)::numeric     AS avg_price,
        SUM(oi.subtotal)::numeric       AS revenue,
        SUM(oi.tax_amount)::numeric     AS tax_collected
      FROM order_items oi
      JOIN orders o ON o.id=oi.order_id
      WHERE (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1 AND $2
        AND o.status NOT IN ('cancelled')
        AND o.tenant_id = $3
      GROUP BY (o.created_at AT TIME ZONE 'Asia/Kolkata')::date, oi.item_name, o.order_type
      ORDER BY date DESC, revenue DESC
      LIMIT $4`, [from, to, tid, safeLimit]);

    res.json({ success:true, data:r.rows, period:{ from, to } });
  } catch (err) {
    res.status(500).json({ success:false, error:'Failed to generate item report' });
  }
}

// ── GST Summary (by date AND by rate) ─────────────────────
async function gstSummary(req, res) {
  try {
    const tid = req.tenantId;
    const { date_from, date_to } = req.query;
    const from = date_from || new Date().toISOString().slice(0,10);
    const to   = date_to   || from;

    // By rate (for summary totals)
    const byRate = await query(`
      SELECT oi.gst_percent AS gst_rate,
             SUM(oi.subtotal)::numeric              AS taxable_value,
             SUM(oi.tax_amount)::numeric             AS tax_amount,
             SUM(oi.subtotal + oi.tax_amount)::numeric AS total
      FROM order_items oi
      JOIN orders o ON o.id=oi.order_id
      WHERE (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1 AND $2
        AND o.status NOT IN ('cancelled')
        AND o.tenant_id = $3
      GROUP BY oi.gst_percent
      ORDER BY oi.gst_percent`, [from, to, tid]);

    // By date (for date-wise breakdown table)
    const byDate = await query(`
      SELECT
        (o.created_at AT TIME ZONE 'Asia/Kolkata')::date AS date,
        oi.gst_percent                  AS gst_rate,
        SUM(oi.subtotal)::numeric       AS taxable_value,
        SUM(oi.tax_amount)::numeric     AS tax_amount,
        SUM(oi.subtotal+oi.tax_amount)::numeric AS total,
        COUNT(DISTINCT o.id)::int       AS order_count
      FROM order_items oi
      JOIN orders o ON o.id=oi.order_id
      WHERE (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1 AND $2
        AND o.status NOT IN ('cancelled')
        AND o.tenant_id = $3
      GROUP BY (o.created_at AT TIME ZONE 'Asia/Kolkata')::date, oi.gst_percent
      ORDER BY date DESC, oi.gst_percent`, [from, to, tid]);

    const totals = byRate.rows.reduce(
      (acc, row) => ({
        taxable_value: acc.taxable_value + parseFloat(row.taxable_value),
        tax_amount:    acc.tax_amount    + parseFloat(row.tax_amount),
        total:         acc.total         + parseFloat(row.total),
      }),
      { taxable_value:0, tax_amount:0, total:0 }
    );

    const hotel_gst = await getGSTIN(tid);

    res.json({
      success: true,
      data: {
        period: { from, to },
        by_rate: byRate.rows,
        by_date: byDate.rows,
        totals,
        hotel_gst,
      }
    });
  } catch (err) {
    res.status(500).json({ success:false, error:'Failed to generate GST report' });
  }
}

// ── Payment Summary ────────────────────────────────────────
async function paymentSummary(req, res) {
  try {
    const tid = req.tenantId;
    const { date_from, date_to } = req.query;
    const from = date_from || new Date().toISOString().slice(0,10);
    const to   = date_to   || from;

    const r = await query(`
      SELECT
        (p.paid_at AT TIME ZONE 'Asia/Kolkata')::date AS date,
        p.payment_mode,
        COUNT(p.id)::int  AS transactions,
        SUM(p.amount)::numeric AS total_amount,
        MIN(p.amount)::numeric AS min_txn,
        MAX(p.amount)::numeric AS max_txn,
        AVG(p.amount)::numeric AS avg_txn
      FROM payments p
      JOIN orders o ON o.id=p.order_id
      WHERE (p.paid_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1 AND $2
        AND o.tenant_id = $3
      GROUP BY (p.paid_at AT TIME ZONE 'Asia/Kolkata')::date, p.payment_mode
      ORDER BY date DESC, total_amount DESC`, [from, to, tid]);

    const grandTotal = r.rows.reduce((s,row) => s + parseFloat(row.total_amount), 0);
    res.json({ success:true, data:r.rows, grand_total: +grandTotal.toFixed(2), period:{ from, to } });
  } catch (err) {
    res.status(500).json({ success:false, error:'Failed to generate payment report' });
  }
}

// ── Room Pending Dues ──────────────────────────────────────
async function roomPendingDues(req, res) {
  try {
    const tid = req.tenantId;

    const r = await query(`
      SELECT
        rm.room_number, rm.floor, rm.room_type,
        rm.guest_name, rm.guest_phone,
        rm.check_in_date, rm.check_out_date,
        rm.rate_per_night,
        COALESCE(rm.advance_payment, 0)  AS advance_payment,
        rm.advance_payment_mode,
        GREATEST((CURRENT_DATE - rm.check_in_date)::int, 1) AS nights_stayed,
        (rm.rate_per_night * GREATEST((CURRENT_DATE - rm.check_in_date)::int, 1))::numeric AS room_rent,
        GREATEST(
          (rm.rate_per_night * GREATEST((CURRENT_DATE - rm.check_in_date)::int, 1))
          - COALESCE(rm.advance_payment, 0), 0
        )::numeric AS total_due,
        COALESCE((
          SELECT SUM(o.total_amount)
          FROM orders o
          WHERE o.room_id = rm.id
            AND o.payment_status IN ('pending','room_charge')
            AND o.status NOT IN ('cancelled')
        ), 0)::numeric AS food_due
      FROM rooms rm
      WHERE rm.status IN ('occupied','cleaning')
        AND rm.tenant_id = $1
      ORDER BY total_due DESC
    `, [tid]);

    const grandTotal = r.rows.reduce((s,row) => s + parseFloat(row.total_due) + parseFloat(row.food_due), 0);
    res.json({ success:true, data:r.rows, grand_total:+grandTotal.toFixed(2) });
  } catch (err) {
    res.status(500).json({ success:false, error:'Failed to fetch pending dues' });
  }
}

// ── Inventory Report ───────────────────────────────────────
async function inventoryReport(req, res) {
  const tid = req.tenantId;
  try {
    const r = await query(`
      SELECT
        m.name, c.name AS category,
        m.stock_quantity, m.is_available,
        m.gst_percentage,
        COALESCE(
          SUM(oi.quantity)
          FILTER (WHERE (o.created_at AT TIME ZONE 'Asia/Kolkata')::date = CURRENT_DATE AND o.status NOT IN ('cancelled')),
        0)::int AS today_sold
      FROM menu_items m
      JOIN categories c ON c.id = m.category_id
      LEFT JOIN order_items oi ON oi.menu_item_id = m.id
      LEFT JOIN orders o ON o.id = oi.order_id
      WHERE m.is_available = true
        AND m.tenant_id = $1
      GROUP BY m.id, c.name
      ORDER BY m.stock_quantity ASC
    `, [tid]);
    res.json({ success:true, data:r.rows });
  } catch (err) {
    res.status(500).json({ success:false, error:'Failed to generate inventory report' });
  }
}

// ── Room Occupancy History ─────────────────────────────────
async function roomOccupancyHistory(req, res) {
  try {
    const { date_from, date_to, status } = req.query;
    const tid  = req.tenantId;
    const from = date_from || new Date().toISOString().slice(0,10);
    const to   = date_to   || from;

    // ── Part 1: Checked-out stays from permanent log ────────
    // guest_stay_log is written on every checkout/settle so history
    // is NEVER lost when the rooms row is cleared.
    const logRows = await query(`
      SELECT
        gl.room_number, gl.room_type, gl.floor,
        'checked_out'            AS status,
        gl.guest_name, gl.guest_phone,
        gl.check_in_date, gl.check_out_date,
        gl.actual_checkout_at,
        gl.nights_stayed,
        gl.rate_per_night,
        gl.advance_payment, gl.advance_payment_mode,
        gl.balance_paid, gl.payment_mode,
        gl.total_collected,
        gl.checkout_type,
        gl.notes,
        NULL                     AS assigned_staff_name,
        gl.actual_checkout_at    AS updated_at
      FROM guest_stay_log gl
      WHERE gl.tenant_id = $1
        AND (
          gl.check_in_date  BETWEEN $2 AND $3
          OR gl.check_out_date BETWEEN $2 AND $3
          OR (gl.actual_checkout_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $2 AND $3
        )
      ORDER BY gl.actual_checkout_at DESC`, [tid, from, to]);

    // ── Part 2: Currently occupied rooms (not yet checked out) ─
    const liveRows = await query(`
      SELECT
        r.room_number, r.room_type, r.floor,
        r.status,
        r.guest_name, r.guest_phone,
        r.check_in_date, r.check_out_date,
        NULL                     AS actual_checkout_at,
        GREATEST((CURRENT_DATE - r.check_in_date)::int, 1) AS nights_stayed,
        r.rate_per_night,
        COALESCE(r.advance_payment,0) AS advance_payment,
        r.advance_payment_mode,
        0                        AS balance_paid,
        NULL                     AS payment_mode,
        0                        AS total_collected,
        NULL                     AS checkout_type,
        r.notes,
        s.name                   AS assigned_staff_name,
        r.updated_at
      FROM rooms r
      LEFT JOIN staff s ON s.id = r.assigned_staff_id
      WHERE r.tenant_id = $1
        AND r.status = 'occupied'
        AND r.check_in_date IS NOT NULL
        AND (
          r.check_in_date  BETWEEN $2 AND $3
          OR r.check_out_date BETWEEN $2 AND $3
          OR r.check_in_date <= $3
        )
      ORDER BY r.room_number`, [tid, from, to]);

    // Merge: log entries first (most recent checkout first), then live occupied
    const combined = [...logRows.rows, ...liveRows.rows];
    res.json({ success:true, data: combined });
  } catch(e) {
    logger.error('roomOccupancyHistory:', e);
    res.status(500).json({ success:false, error:'Failed to fetch room history' });
  }
}

// ── Room Service Orders History ────────────────────────────
async function roomServiceHistory(req, res) {
  try {
    const { date_from, date_to, status } = req.query;
    const tid  = req.tenantId;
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
               'name', oi.item_name, 'qty', oi.quantity,
               'price', oi.unit_price, 'total', oi.subtotal
             ) ORDER BY oi.created_at) AS items
      FROM orders o
      JOIN rooms rm ON rm.id=o.room_id
      LEFT JOIN order_items oi ON oi.order_id=o.id
      LEFT JOIN staff s ON s.id=o.assigned_staff_id
      WHERE o.tenant_id = $1
        AND o.order_type='room-service'
        AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $2 AND $3
        ${extra}
      GROUP BY o.id, rm.room_number, rm.guest_name, s.name
      ORDER BY o.created_at DESC`, p);
    res.json({ success:true, data:r.rows });
  } catch(e) { logger.error('roomServiceHistory:', e); res.status(500).json({ success:false, error:'Failed' }); }
}

// ── Payments History ───────────────────────────────────────
async function paymentsHistory(req, res) {
  try {
    const { date_from, date_to, payment_mode } = req.query;
    const tid  = req.tenantId;
    const from = date_from || new Date().toISOString().slice(0,10);
    const to   = date_to   || from;
    const p = [tid, from, to];
    let extra = '';
    if (payment_mode) { p.push(payment_mode); extra = ` AND p.payment_mode=$${p.length}`; }
    const r = await query(`
      SELECT p.id, p.payment_mode, p.amount, p.transaction_reference, p.paid_at,
             o.order_number, o.order_type, o.payment_status,
             COALESCE(rm.guest_name, o.notes, 'Walk-in') AS guest_name,
             rm.room_number, tbl.table_number, u.name AS collected_by
      FROM payments p
      JOIN orders o ON o.id=p.order_id
      LEFT JOIN rooms rm ON rm.id=o.room_id
      LEFT JOIN restaurant_tables tbl ON tbl.id=o.table_id
      LEFT JOIN users u ON u.id=p.processed_by
      WHERE o.tenant_id = $1
        AND (p.paid_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $2 AND $3
        ${extra}
      ORDER BY p.paid_at DESC`, p);
    res.json({ success:true, data:r.rows });
  } catch(e) { logger.error('paymentsHistory:', e); res.status(500).json({ success:false, error:'Failed' }); }
}

// ── Daily Revenue Summary ──────────────────────────────────
async function dailyRevenueSummary(req, res) {
  try {
    const { date_from, date_to } = req.query;
    const tid  = req.tenantId;
    const from = date_from || new Date(Date.now()-6*86400000).toISOString().slice(0,10);
    const to   = date_to   || new Date().toISOString().slice(0,10);
    const r = await query(`
      SELECT
        (o.created_at AT TIME ZONE 'Asia/Kolkata')::date AS date,
        -- Use DISTINCT o.id to avoid double-counting when orders have multiple payments
        COUNT(DISTINCT o.id)::int AS order_count,
        COALESCE(SUM(DISTINCT o.total_amount) FILTER (WHERE o.order_type IN ('dine-in','takeaway')),0)::numeric AS dine_revenue,
        COALESCE(SUM(DISTINCT o.total_amount) FILTER (WHERE o.order_type='room-service'),0)::numeric            AS room_service_revenue,
        COALESCE(SUM(DISTINCT o.total_amount),0)::numeric AS total_revenue,
        COALESCE(SUM(p.amount) FILTER (WHERE p.payment_mode='cash'),0)::numeric  AS cash_payments,
        COALESCE(SUM(p.amount) FILTER (WHERE p.payment_mode='card'),0)::numeric  AS card_payments,
        COALESCE(SUM(p.amount) FILTER (WHERE p.payment_mode='upi'),0)::numeric   AS upi_payments,
        COALESCE(SUM(DISTINCT o.total_amount) FILTER (WHERE o.payment_status IN ('pending','awaiting_payment','room_charge')),0)::numeric AS pending_payments
      FROM orders o
      LEFT JOIN payments p ON p.order_id=o.id
      WHERE o.tenant_id = $1
        AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $2 AND $3
        AND o.status NOT IN ('cancelled')
      GROUP BY (o.created_at AT TIME ZONE 'Asia/Kolkata')::date
      ORDER BY date DESC`, [tid, from, to]);
    res.json({ success:true, data:r.rows, period:{ from, to } });
  } catch(e) { logger.error('dailyRevenueSummary:', e); res.status(500).json({ success:false, error:'Failed' }); }
}

// ── Housekeeping ───────────────────────────────────────────
async function housekeepingHistory(req, res) {
  try {
    const { date_from, date_to, status } = req.query;
    const tid  = req.tenantId;
    const from = date_from || new Date().toISOString().slice(0,10);
    const to   = date_to   || from;
    const p = [tid, from, to];
    let extra = '';
    if (status) { p.push(status); extra = ` AND rt.status=$${p.length}`; }
    let rows = [];
    try {
      const r = await query(`
        SELECT rt.id, rt.title, rt.task_type, rt.status, rt.priority,
               rt.created_at, rt.started_at, rt.completed_at, rt.description,
               r.room_number, s.name AS staff_name
        FROM room_tasks rt
        LEFT JOIN rooms r ON r.id=rt.room_id
        LEFT JOIN staff s ON s.id=rt.assigned_staff_id
        WHERE rt.tenant_id = $1
          AND (rt.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $2 AND $3 ${extra}
        ORDER BY rt.created_at DESC`, p);
      rows = r.rows;
    } catch { /* room_tasks may not exist */ }
    res.json({ success:true, data:rows });
  } catch(e) { logger.error('housekeepingHistory:', e); res.status(500).json({ success:false, error:'Failed' }); }
}

// ── Guest Stay Log ─────────────────────────────────────────
async function guestStayLog(req, res) {
  try {
    const { date_from, date_to } = req.query;
    const tid  = req.tenantId;
    const from = date_from || new Date(Date.now()-30*86400000).toISOString().slice(0,10);
    const to   = date_to   || new Date().toISOString().slice(0,10);
    const r = await query(`
      SELECT r.room_number, r.room_type, r.floor,
             r.guest_name, r.guest_phone,
             r.check_in_date, r.check_out_date, r.status, r.notes,
             CASE
               WHEN r.check_in_date IS NOT NULL AND r.check_out_date IS NOT NULL
               THEN (r.check_out_date - r.check_in_date)
               WHEN r.check_in_date IS NOT NULL
               THEN (CURRENT_DATE - r.check_in_date)
               ELSE NULL
             END AS stay_days,
             (SELECT SUM(o.total_amount) FROM orders o
              WHERE o.room_id=r.id AND o.payment_status IN ('pending','room_charge') AND o.status NOT IN ('cancelled')) AS pending_amount,
             r.updated_at
      FROM rooms r
      WHERE r.tenant_id = $1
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

// ── Maintenance ────────────────────────────────────────────
async function maintenanceHistory(req, res) {
  try {
    const { date_from, date_to, status } = req.query;
    const tid  = req.tenantId;
    const from = date_from || new Date(Date.now()-30*86400000).toISOString().slice(0,10);
    const to   = date_to   || new Date().toISOString().slice(0,10);
    const p = [tid, from, to];
    let extra = '';
    if (status) { p.push(status); extra = ` AND rt.status=$${p.length}`; }
    let rows = [];
    try {
      const r = await query(`
        SELECT rt.id, rt.title, rt.description, rt.task_type, rt.status, rt.priority,
               rt.created_at, rt.completed_at, r.room_number, s.name AS staff_name
        FROM room_tasks rt
        LEFT JOIN rooms r ON r.id=rt.room_id
        LEFT JOIN staff s ON s.id=rt.assigned_staff_id
        WHERE rt.tenant_id = $1
          AND rt.task_type='maintenance'
          AND (rt.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $2 AND $3 ${extra}
        ORDER BY rt.created_at DESC`, p);
      rows = r.rows;
    } catch { }
    res.json({ success:true, data:rows });
  } catch(e) { logger.error('maintenanceHistory:', e); res.status(500).json({ success:false, error:'Failed' }); }
}


// ── AI Chat Assistant (rule-based, no API key needed) ──────
async function aiChat(req, res) {
  try {
    let tid = req.tenantId;
    if (!tid) {
      try {
        const r = await query('SELECT tenant_id FROM users WHERE tenant_id IS NOT NULL AND is_active=true LIMIT 1');
        if (r.rows.length) tid = r.rows[0].tenant_id;
      } catch {}
    }

    const { message } = req.body;
    if (!message?.trim())
      return res.status(422).json({ success: false, error: 'message required' });

    const msg = message.toLowerCase().trim();

    const pad = n => String(n).padStart(2, '0');
    const fmt = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
    const fmtDisp = d => new Date(d).toLocaleDateString('en-IN', { day:'2-digit', month:'short', year:'numeric' });
    // Use IST (Asia/Kolkata = UTC+5:30) for date calculations to match DB queries
    const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    const todayStr = fmt(now);

    let dateFrom, dateTo, periodLabel;

    // ── Smart date parser ──────────────────────────────────
    (() => {
      const daysAgo = n => { const d = new Date(now); d.setDate(d.getDate() - n); return fmt(d); };
      const monthsAgo = n => { const d = new Date(now); d.setMonth(d.getMonth() - n); return fmt(d); };

      // "last N days / weeks / months / years"  OR  "past N ..."
      const nMatch = msg.match(/(?:last|past|previous|recent)\s+(\d+)\s*(day|days|week|weeks|month|months|year|years)/);
      if (nMatch) {
        const n = parseInt(nMatch[1]);
        const unit = nMatch[2].replace(/s$/,'');
        if (unit === 'day')   { dateFrom = daysAgo(n-1);       dateTo = todayStr; periodLabel = `Last ${n} Days`; }
        if (unit === 'week')  { dateFrom = daysAgo(n*7-1);     dateTo = todayStr; periodLabel = `Last ${n} Week${n>1?'s':''}`; }
        if (unit === 'month') { dateFrom = monthsAgo(n);       dateTo = todayStr; periodLabel = `Last ${n} Month${n>1?'s':''}`; }
        if (unit === 'year')  { dateFrom = daysAgo(n*365-1);   dateTo = todayStr; periodLabel = `Last ${n} Year${n>1?'s':''}`; }
        return;
      }

      // "last week" (the actual previous calendar week Mon–Sun)
      if (/\blast\s+week\b|\bprevious\s+week\b/.test(msg)) {
        const day = now.getDay() || 7;
        const mon = new Date(now); mon.setDate(now.getDate() - day - 6);
        const sun = new Date(now); sun.setDate(now.getDate() - day);
        dateFrom = fmt(mon); dateTo = fmt(sun); periodLabel = 'Last Week'; return;
      }
      // "this week" / "current week"
      if (/\bthis\s+week\b|\bcurrent\s+week\b/.test(msg) || msg === 'week') {
        const day = now.getDay() || 7;
        const mon = new Date(now); mon.setDate(now.getDate() - day + 1);
        dateFrom = fmt(mon); dateTo = todayStr; periodLabel = 'This Week'; return;
      }
      // "last month" / "previous month"
      if (/\blast\s+month\b|\bprevious\s+month\b/.test(msg)) {
        const lm = new Date(now.getFullYear(), now.getMonth()-1, 1);
        const le = new Date(now.getFullYear(), now.getMonth(), 0);
        dateFrom = fmt(lm); dateTo = fmt(le); periodLabel = 'Last Month'; return;
      }
      // "this month" / "current month"
      if (/\bthis\s+month\b|\bcurrent\s+month\b/.test(msg)) {
        dateFrom = `${now.getFullYear()}-${pad(now.getMonth()+1)}-01`;
        dateTo = todayStr; periodLabel = 'This Month'; return;
      }
      // "last year" / "previous year"
      if (/\blast\s+year\b|\bprevious\s+year\b/.test(msg)) {
        const y = now.getFullYear()-1;
        dateFrom = `${y}-01-01`; dateTo = `${y}-12-31`; periodLabel = `Year ${y}`; return;
      }
      // "this year" / "current year"
      if (/\bthis\s+year\b|\bcurrent\s+year\b/.test(msg)) {
        dateFrom = `${now.getFullYear()}-01-01`; dateTo = todayStr; periodLabel = `Year ${now.getFullYear()}`; return;
      }
      // "last quarter"
      if (/\blast\s+quarter\b|\bprevious\s+quarter\b/.test(msg)) {
        const qm = now.getMonth();
        const qStart = qm < 3 ? new Date(now.getFullYear()-1, 9, 1) : new Date(now.getFullYear(), Math.floor((qm-3)/3)*3, 1);
        const qEnd   = new Date(qStart.getFullYear(), qStart.getMonth()+3, 0);
        dateFrom = fmt(qStart); dateTo = fmt(qEnd); periodLabel = 'Last Quarter'; return;
      }
      // "this quarter"
      if (/\bthis\s+quarter\b|\bcurrent\s+quarter\b/.test(msg)) {
        const qStart = new Date(now.getFullYear(), Math.floor(now.getMonth()/3)*3, 1);
        dateFrom = fmt(qStart); dateTo = todayStr; periodLabel = 'This Quarter'; return;
      }
      // "day before yesterday"
      if (/day\s+before\s+yesterday/.test(msg)) {
        dateFrom = dateTo = daysAgo(2); periodLabel = 'Day Before Yesterday'; return;
      }
      // Named month: "in march", "for january", "march sales", "january 2024"
      const MONTHS = ['january','february','march','april','may','june','july','august','september','october','november','december'];
      const MONTHS_SHORT = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
      for (let mi = 0; mi < MONTHS.length; mi++) {
        // Match full month name or abbreviated (3-letter)
        const re = new RegExp(`\\b${MONTHS[mi]}\\b|\\b${MONTHS_SHORT[mi]}\\b`);
        if (re.test(msg)) {
          const yearMatch = msg.match(/\b(20\d\d)\b/);
          const yr = yearMatch ? parseInt(yearMatch[1]) : now.getFullYear();
          const firstDay = `${yr}-${pad(mi+1)}-01`;
          const lastDay  = fmt(new Date(yr, mi+1, 0));
          dateFrom = firstDay; dateTo = lastDay;
          periodLabel = `${MONTHS[mi].charAt(0).toUpperCase()+MONTHS[mi].slice(1)} ${yr}`; return;
        }
      }
      // Specific date patterns: "5 march", "march 5", "05/03", "05-03-2024", "2024-03-05"
      const dmyMatch = msg.match(/(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?/);
      if (dmyMatch) {
        const day2 = dmyMatch[1].padStart(2,'0');
        const mon2 = dmyMatch[2].padStart(2,'0');
        const yr2  = dmyMatch[3] ? (dmyMatch[3].length===2?'20'+dmyMatch[3]:dmyMatch[3]) : now.getFullYear();
        dateFrom = dateTo = `${yr2}-${mon2}-${day2}`;
        periodLabel = `${day2}/${mon2}/${yr2}`; return;
      }
      // "yesterday"
      if (msg.includes('yesterday')) {
        dateFrom = dateTo = daysAgo(1); periodLabel = 'Yesterday'; return;
      }
      // "today" or fallback
      dateFrom = dateTo = todayStr; periodLabel = 'Today';
    })();

    const inr = v => {
      const n = parseFloat(v) || 0;
      return '\u20b9' + n.toLocaleString('en-IN', { minimumFractionDigits:2, maximumFractionDigits:2 });
    };
    const num  = v => parseInt(v) || 0;
    const numF = v => parseFloat(v) || 0;
    const is   = (...words) => words.some(w => msg.includes(w));
    const lines = [];
    const add  = s => lines.push(s);
    const br   = () => lines.push('');
    const bold = s => `**${s}**`;
    const periodStr = dateFrom === dateTo ? fmtDisp(dateFrom) : `${fmtDisp(dateFrom)} \u2013 ${fmtDisp(dateTo)}`;

    // ── Query param helpers (tenant-aware) ─────────────────
    const qp = (extraParams = []) => {
      if (tid) return { tw: 'tenant_id=$1 AND', tp: [tid, ...extraParams], off: 1 };
      return { tw: '', tp: [...extraParams], off: 0 };
    };
    const qpO = (extraParams = []) => {
      if (tid) return { tw: 'o.tenant_id=$1 AND', tp: [tid, ...extraParams], off: 1 };
      return { tw: '', tp: [...extraParams], off: 0 };
    };

    // ── GREETING ──────────────────────────────────────────
    if (/^(hi+|hello|hey|namaste|good\s*(morning|evening|afternoon|night)|howdy|sup|yo|hola|greetings)[\s!?.,]*$/.test(msg)) {
      return res.json({ success: true, data: { reply:
        "Hello! \ud83d\udc4b I'm your Reports Assistant.\n\nAsk me anything \u2014 I understand natural language:\n\n\u2022 \"today's revenue summary\" / \"overall summary\"\n\u2022 \"top 5 items this week\" / \"worst selling items\"\n\u2022 \"GST breakdown this month\" / \"CGST SGST details\"\n\u2022 \"payment mode breakdown today\"\n\u2022 \"which rooms have pending dues?\"\n\u2022 \"cancelled orders last 7 days\"\n\u2022 \"stock status\" / \"low stock items\"\n\u2022 \"busiest hour today\" / \"peak time\"\n\u2022 \"average order value this week\"\n\u2022 \"category wise sales\" / \"which category sells most\"\n\u2022 \"day wise breakdown last week\"\n\u2022 \"table wise orders today\"\n\u2022 \"staff performance\" / \"waiter orders\"\n\u2022 \"biggest order today\" / \"highest bill\"\n\u2022 \"order type breakdown\" / \"dine-in vs takeaway\"\n\u2022 \"room cleaning tasks\" / \"pending housekeeping\"\n\u2022 \"guest requests\" / \"open complaints\"\n\u2022 \"checkout history\" / \"who stayed last week\"\n\u2022 \"staff list\" / \"team members\"\n\u2022 \"compare today vs yesterday\"\n\u2022 \"show order ORD-0041\"\n\u2022 \"search paneer butter masala\"\n\nYou can mix topics and periods freely!"
      }});
    }

    // ── HELP / CAPABILITIES ──────────────────────────────
    if (/^(help|what can you do|what do you do|how to use|capabilities|features|commands|kya kar sakte|kya puch sakta|kya puch sakti|options|menu|topics|what topics|what questions)[\s!?]*$/.test(msg)
        || /^what\s+(all\s+)?can\s+(i|you|we)\s+(ask|do|tell|show|check|query|get|find|see)/i.test(msg)
        || /^how\s+(?:do\s+i|to)\s+(?:use|ask|talk|interact)/i.test(msg)
        || /^(?:show|list|tell)\s+me\s+(?:what|all|everything)\s+(?:you\s+can|i\s+can)/i.test(msg)) {
      return res.json({ success: true, data: { reply:
        "\ud83d\udcda **What I Can Answer**\n\n" +
        "\ud83d\udcb0 **Revenue & Sales** — total revenue, gross sales, collections, unpaid amounts, earnings\n" +
        "\ud83d\udce6 **Orders** — order counts, dine-in/takeaway/room-service breakdown, active orders, pending orders\n" +
        "\ud83c\udf74 **Items** — top selling, worst selling, specific item search, item revenue, qty sold\n" +
        "\ud83d\udccb **Categories** — category-wise sales, which category sells most\n" +
        "\ud83e\udde7 **GST/Tax** — slab-wise tax, CGST/SGST, taxable value, GSTR-1 info\n" +
        "\ud83d\udcb3 **Payments** — cash/card/UPI/room-charge breakdown, transactions, avg payment\n" +
        "\ud83d\udce6 **Inventory** — stock status, out of stock, low stock, items finishing\n" +
        "\ud83c\udfe8 **Rooms** — occupied rooms, pending dues, guest info, vacant rooms\n" +
        "\ud83e\uddf9 **Room Tasks** — cleaning tasks, maintenance, housekeeping status\n" +
        "\ud83d\udce9 **Guest Requests** — service requests, complaints, open/pending requests\n" +
        "\ud83d\udcd6 **Stay History** — checkout history, past guests, guest log\n" +
        "\u274c **Cancellations** — cancelled orders, lost revenue\n" +
        "\u23f0 **Hourly** — busiest hour, peak time, rush hours, time-wise breakdown\n" +
        "\ud83d\udcc5 **Day-wise** — day by day breakdown for any period\n" +
        "\ud83e\ude91 **Tables** — table-wise order count and revenue\n" +
        "\ud83d\udc65 **Staff** — staff/waiter performance, team members, staff list\n" +
        "\ud83d\udc64 **Customers** — unique guest count, repeat customers\n" +
        "\ud83d\udcca **Averages** — average order value, average items per order\n" +
        "\ud83c\udfc6 **Biggest Orders** — highest bill, most expensive, largest order\n" +
        "\ud83d\udd04 **Compare** — today vs yesterday, this week vs last week, etc.\n" +
        "\ud83d\udd0d **Search** — find specific item sales or lookup specific order by number\n\n" +
        "\ud83d\udcc6 **Time periods**: today, yesterday, this week, last week, this month, last month, last 7 days, last 3 months, January, March 2024, 05/03/2024, this quarter, etc.\n\n" +
        "Just ask in plain English!"
      }});
    }

    // ── THANK YOU ────────────────────────────────────────
    if (/^(thanks?|thank\s*you|thx|ty|dhanyavaad|shukriya|great|awesome|perfect|nice|cool|good|ok|okay|got it|understood|noted|clear|accha|theek hai|bilkul|sure|fine|no\s+thanks?|that.?s\s+all|all\s+good|all\s+done)[\s!?.]*$/i.test(msg)) {
      return res.json({ success: true, data: { reply:
        "You're welcome! \ud83d\ude0a Ask me anything else about your reports anytime."
      }});
    }

    // ── SPECIFIC ORDER LOOKUP ─────────────────────────────
    const orderLookup = msg.match(/\b(?:order|ord)[#\s-]*(\d{3,})\b/i) || msg.match(/\bord-(\d+)\b/i);
    if (orderLookup && !is('how many','count','total','all','list')) {
      const orderNum = `ORD-${orderLookup[1].padStart(4,'0')}`;
      const p = tid ? [orderNum, tid] : [orderNum];
      const tw = tid ? 'AND o.tenant_id=$2' : '';
      const r = await query(
        `SELECT o.*, rm.guest_name, tbl.table_number,
                json_agg(json_build_object('name',oi.item_name,'qty',oi.quantity,'price',oi.unit_price,'subtotal',oi.subtotal,'tax',oi.tax_amount)) AS items
         FROM orders o LEFT JOIN order_items oi ON oi.order_id=o.id
         LEFT JOIN rooms rm ON rm.id=o.room_id
         LEFT JOIN restaurant_tables tbl ON tbl.id=o.table_id
         WHERE o.order_number=$1 ${tw}
         GROUP BY o.id, rm.guest_name, tbl.table_number`, p);
      if (!r.rows.length) {
        return res.json({ success: true, data: { reply: `\u274c Order **${orderNum}** not found. Please check the order number.` }});
      }
      const o = r.rows[0];
      const statusIcons = {new:'\ud83d\udfe1',preparing:'\ud83d\udd35',ready:'\ud83d\udfe2',completed:'\u2705',cancelled:'\u274c',delivered:'\ud83d\udee8',awaiting_payment:'\ud83d\udcb3'};
      add(`\ud83d\udcdd ${bold('Order '+o.order_number)}`);
      br();
      add(`${statusIcons[o.status]||'\u2022'} Status: ${bold(o.status.toUpperCase())}  |  Payment: ${bold(o.payment_status)}`);
      add(`\ud83c\udf7d Type: ${bold(o.order_type)}${o.table_number?' | Table: '+o.table_number:''}${o.room_id?' | Room Order':''}${o.guest_name?' | Guest: '+o.guest_name:''}`);
      add(`\ud83d\udd52 Created: ${new Date(o.created_at).toLocaleString('en-IN')}`);
      if (o.notes) add(`\ud83d\udcdd Notes: ${o.notes}`);
      br();
      add(bold('Items:'));
      const items = o.items.filter(i => i.name);
      items.forEach(i => {
        add(`   \u2022 ${i.name}  x${i.qty}  @${inr(i.price)}  = ${inr(numF(i.subtotal)+numF(i.tax))}`);
      });
      br();
      add(`Subtotal: ${inr(o.subtotal)}  |  Tax: ${inr(o.tax_amount)}  |  ${bold('Total: '+inr(o.total_amount))}`);
      return res.json({ success: true, data: { reply: lines.join('\n') }});
    }

    // ── DETECT ALL INTENTS (multi-intent support) ──────────
    // ── EXPANDED INTENT DETECTION (1000+ phrasings trained) ──
    // Each intent covers every realistic way a hotel staff member might ask

    const wantsSummary = is(
      // Revenue & money
      'summary','overview','report','total','revenue','sales','income','earn',
      'collection','business','turnover','gross','net','profit','money','made',
      'generated','billing','how much','how many','today','daily','snapshot',
      'performance','kpi','dashboard','figures','numbers','stats','status',
      // Hindi/mixed phrasings
      'kitna','kitne','kamai','aaj','kal','kya hua','kya raha','batao',
      // Alternate English
      'overall','all in','full report','day report','what happened','what was',
      'show me','tell me','give me','what is','what are','results','outcome',
      'earnings','receipts','takings','proceeds','intake','yield'
    );

    const wantsItems = is(
      // Standard
      'item','items','sell','sold','selling','top','popular','best seller',
      'worst','food','dish','dishes','menu','product','products','highest',
      'lowest','demand','trending','hot','fast moving','slow moving',
      // More phrasings
      'most ordered','most popular','bestsell','best sell','least ordered',
      'least popular','poor seller','low demand','high demand','top dish',
      'top food','most sold','least sold','top menu','what sells','what sold',
      'item performance','item report','item sales','item revenue','item wise',
      'itemwise','per item','which item','which dish','which food','which product',
      'what are people ordering','what do people order','what is selling',
      'what sells most','what moves','fast seller','slow seller','dead stock menu',
      'moving items','which items sell','ranking','top rank','leaderboard',
      // Hindi
      'kaunsa item','sabse jyada','sabse kam','konsa khana','popular item'
    );

    const wantsGST = is(
      'gst','tax','cgst','sgst','igst','hsn','filing','taxable','slab',
      'tax collected','tax amount','tax report','gst report','gst summary',
      'gst filing','gstr','gstr1','gstr-1','gst slab','tax slab','5%','12%',
      '18%','28%','tax breakdown','tax details','gst breakdown','tax figures',
      'how much tax','how much gst','total tax','total gst','tax liability',
      'output tax','input tax','indirect tax','vat','service tax legacy',
      'gst amount','gst paid','tax paid','gst collected','how much cgst',
      'how much sgst','cgst amount','sgst amount'
    );

    const wantsPayments = is(
      'payment','payments','cash','upi','card','mode','collected','paid',
      'online','offline','transaction','receipt','settlement','payment mode',
      'payment method','payment type','payment breakdown','payment split',
      'payment summary','cash collected','upi collected','card collected',
      'how paid','who paid how','payment report','payment details',
      'cash sales','digital payment','gpay','phonepe','paytm','razorpay',
      'net banking','bank transfer','cheque','demand draft','wallet',
      'advance payment','payment pending','unpaid','outstanding payment',
      'credit','debit card','pos','swipe','payment gateway','qr payment',
      'cash count','cash register','till','cash in hand','cash on hand'
    );

    const wantsInventory = is(
      'stock','inventory','out of stock','low stock','quantity','reorder',
      'running out','finish','shortage','remaining','left','stock status',
      'stock report','stock level','stock count','stock alert','item stock',
      'menu stock','food stock','what is left','what remains','how much left',
      'how much stock','how many left','which items out','out of stock items',
      'items finishing','items running low','restock','need to order',
      'procurement','purchase','stock check','stock audit','physical stock',
      'available items','unavailable items','finished items','khatam',
      'stock khatam','kitna bacha','stock remaining','bacha kya hai',
      'what to reorder','dead stock','slow inventory'
    );

    const wantsRooms = is(
      'room','rooms','due','pending due','guest','checkout','owing','balance',
      'occupied','unpaid','vacant','check-in','checkin','housekeep','cleaning',
      'free room','available room','empty room','occupancy','room status',
      'room report','room summary','room wise','which rooms','room dues',
      'room balance','room bill','room pending','room outstanding','room charges',
      'food due','room food','room service due','room revenue','room income',
      'checked in','checked out','guest list','guest details','guest name',
      'current guest','staying guest','room occupancy','occupancy rate',
      'rooms available','rooms free','rooms occupied','rooms vacant',
      'room maintenance','room cleaning','room overview','room dashboard',
      'room booking','advance booking','room advance','room payment',
      'room tariff','room rate','per night','nightly rate','room cost',
      'checkout pending','pending checkout','room ledger','folio',
      'guest folio','room account','house count','occupancy percentage',
      'hotel occupancy','rooms tonight','how many rooms','total rooms',
      'kaunse rooms','kaunsa kamra','kamra','mehmaan','guest kahan',
      'mehman','kitne room','room kitne','occupancy kitni'
    );

    const wantsCancel = is(
      'cancel','cancelled','cancellation','void','rejected','refused','lost',
      'wasted','returned','cancelled order','cancel order','which cancelled',
      'how many cancelled','cancellation rate','cancel count','cancel revenue',
      'lost revenue','lost sales','lost business','refund','failed order',
      'incomplete order','abandoned order','reject','dropped order',
      'cancel breakdown','cancel summary','order cancelled','why cancelled'
    );

    const wantsOrders = is(
      'order','orders','dine','takeaway','room service','order count',
      'order report','order summary','order breakdown','total orders',
      'how many orders','order status','order types','all orders','list orders',
      'show orders','order details','order history','order log','recent orders',
      'new orders','completed orders','pending orders','delivered orders',
      'today orders','orders today','bill count','bill','bills','invoice count',
      'transaction count','covers','pax','table count'
    );

    const wantsHourly = is(
      'hour','hourly','busiest','rush','peak','slow','time of day','which time',
      'traffic','footfall','peak hour','rush hour','peak time','busy time',
      'slow time','dead hour','quiet hour','best time','worst time','when busy',
      'when slow','time breakdown','hour by hour','per hour','each hour',
      'time slot','time period','morning sales','afternoon sales','evening sales',
      'night sales','lunch time','dinner time','breakfast time','breakfast orders',
      'lunch orders','dinner orders','time analysis','time report',
      'sabse busy','kab zyada order','kitne baje','morning evening split'
    );

    const wantsDineIn    = is('dine in','dine-in','sit in','eat in','restaurant','table order','inside');
    const wantsRoomSvc   = is('room service','room order','in room dining','room dining','room food order');
    const wantsTakeaway  = is('takeaway','take away','take-away','parcel','pickup','pick up','carry out','pack','packing');

    const wantsAvgOrder = is(
      'average order','avg order','average value','avg value','per order',
      'aov','ticket size','average bill','avg bill','average amount',
      'mean order','typical order','order average','average spend',
      'spend per order','revenue per order','average check','avg check',
      'basket size','average basket','how much per order','typical bill'
    );

    const wantsCategory = is(
      'category','categories','categor','category wise','categorywise',
      'which category','food type','section','food section','menu section',
      'category report','category sales','category revenue','category breakdown',
      'category summary','category wise sales','by category','per category',
      'category performance','top category','best category','category ranking',
      'veg category','non veg','beverages category','desserts category',
      'starters category','main course','which section sells most',
      'category analysis','food group','item group'
    );

    const wantsDayWise = is(
      'day wise','daywise','day by day','daily breakdown','each day','per day',
      'date wise','datewise','daily report','daily summary','day report',
      'day breakdown','day analysis','each date','date breakdown',
      'day trend','daily trend','day to day','daily details','daily figures',
      'monday','tuesday','wednesday','thursday','friday','saturday','sunday',
      'weekday','weekend','daily comparison','day comparison'
    );

    const wantsTableWise = is(
      'table wise','tablewise','which table','table number','table breakdown',
      'table report','per table','table sales','table revenue','table orders',
      'table performance','table ranking','top table','busiest table',
      'table analysis','table summary','table details','each table',
      'table count','table turnover','table efficiency'
    );

    const wantsStaff = is(
      'staff','waiter','steward','server','who handled','employee','team',
      'crew','created by','staff performance','waiter performance','staff sales',
      'staff orders','who took','who made','who served','staff report',
      'staff summary','staff wise','staffwise','per staff','each staff',
      'employee report','employee performance','waiter report','server report',
      'steward report','attendant','crew performance','staff ranking',
      'top staff','best staff','most orders by','staff productivity',
      'staff efficiency','staff revenue','staff comparison'
    );

    const wantsCustomers = is(
      'customer','guest count','unique guest','how many guest','how many customer',
      'footfall','visitor','people','walk-in','walkin','pax count',
      'covers served','customers served','guests served','customer count',
      'total guests','total customers','unique customers','repeat customer',
      'loyal customer','returning customer','new customer','first time',
      'customer details','guest details','guest profile','top guest',
      'spending customer','high value guest','vip guest'
    );

    const wantsCompare = is(
      'compare','vs','versus','comparison','against','differ','change from',
      'today vs','yesterday vs','this week vs','last week vs','this month vs',
      'last month vs','compare today','compare yesterday','compare week',
      'compare month','how does','how did','improvement','decline','growth',
      'increase','decrease','better than','worse than','same as',
      'difference between','changed from','trend comparison','period comparison'
    );

    const wantsPending = is(
      'pending order','active order','live order','in progress','ongoing',
      'current order','open order','awaiting','pending orders','live orders',
      'active orders','in kitchen','being prepared','not delivered',
      'outstanding orders','unpaid orders','orders in progress','running orders',
      'current status','what is happening','live status','kitchen orders',
      'queue','order queue','pending count','how many pending','how many active'
    );

    const wantsBiggest = is(
      'biggest order','largest order','highest bill','highest order','max order',
      'most expensive','costliest','biggest bill','largest bill','top bill',
      'maximum order','max bill','highest amount','highest value','best order',
      'premium order','high ticket','large order','giant order','huge order',
      'most valuable order','order record','record order','top 5 orders',
      'biggest sales','largest sale','highest revenue order'
    );

    const wantsOrderType = is(
      'order type','type wise','typewise','type breakdown','order breakdown',
      'order split','type report','order type report','order type breakdown',
      'dine in vs takeaway','dine vs takeaway','dine vs room service',
      'how many dine in','how many takeaway','how many room service',
      'order mix','order distribution','channel breakdown','channel mix',
      'source breakdown','order channel','delivery vs dine','type analysis'
    );

    const wantsRoomTasks = is(
      'room task','room tasks','cleaning task','maintenance task',
      'housekeeping task','task status','pending task','cleaning status',
      'room cleaning','housekeeping','clean rooms','dirty rooms',
      'rooms to clean','maintenance rooms','maintenance status',
      'task report','task summary','staff tasks','assigned tasks',
      'unassigned tasks','in progress task','completed tasks','task count',
      'what tasks','which tasks','pending work','work pending',
      'room work','cleaning work','maintenance work','cleaning pending',
      'housekeeping status','housekeeping report','hk report','hk status',
      'cleaning done','cleaning complete','room ready','room not ready'
    );

    const wantsRoomRequests = is(
      'room request','guest request','service request','complaint',
      'guest complaint','request status','open request','pending request',
      'guest complaint','service complaint','maintenance request',
      'extra towel','extra pillow','room request status','requests pending',
      'open complaints','unresolved','service pending','guest needs',
      'guest asked for','guest wants','special request','amenity request',
      'room amenity','ir request','in room request','bellboy request',
      'concierge','wake up call','laundry','iron request','turndown service'
    );

    const wantsStayHistory = is(
      'stay history','checkout history','guest log','guest history','past guest',
      'previous guest','stay log','checked out','who stayed','checkout record',
      'departure log','arrival log','stay record','guest record','room history',
      'who was in','who stayed in','night audit','overnight stay','short stay',
      'long stay','stay duration','nights stayed','length of stay',
      'checkout summary','departure summary','guest departure','check out log'
    );

    const wantsStaffList = is(
      'staff list','all staff','staff detail','who is working','team member',
      'staff member','list of staff','employee list','team list','crew list',
      'staff directory','staff roster','team roster','show staff','all employees',
      'active staff','current staff','who works here','staff names','our team',
      'team members','hotel staff','restaurant staff','kitchen staff',
      'service staff','floor staff','housekeeping staff','maintenance staff'
    );

    const wantsSpecificItem = (() => {
      const searchPatterns = [
        /(?:how\s+(?:much|many)\s+)?(?:of\s+)?["']([^"']+)["']/,
        /search\s+(?:for\s+)?(.+?)(?:\s+(?:today|this|last|yesterday|in|for|sold|sale|revenue|orders?)|\s*$)/,
        /find\s+(?:item\s+|dish\s+|food\s+)?(.+?)(?:\s+(?:today|this|last|yesterday|in|for|sold|sale)|\s*$)/,
        /lookup\s+(.+?)(?:\s+(?:today|this|last|yesterday|in|for|sold|sale)|\s*$)/,
        /(?:sales?\s+(?:of|for)\s+)(.+?)(?:\s+(?:today|this|last|yesterday|in|for)|\s*$)/,
        /(?:how\s+(?:much|many)\s+)(.+?)(?:\s+(?:sold|ordered|sale|revenue|times|units))/,
        /(?:revenue\s+(?:of|for|from)\s+)(.+?)(?:\s+(?:today|this|last|yesterday|in|for)|\s*$)/,
        /(?:show\s+(?:me\s+)?(?:sales?\s+(?:of|for)\s+))(.+?)(?:\s+(?:today|this|last|yesterday|in|for)|\s*$)/,
        /(?:how\s+is\s+)(.+?)(?:\s+(?:selling|doing|performing|going))/,
        /(?:performance\s+of\s+)(.+?)(?:\s+(?:today|this|last|yesterday)|\s*$)/,
        /(?:quantity\s+(?:of|for)\s+)(.+?)(?:\s+(?:sold|ordered))/,
        /(?:orders?\s+(?:of|for)\s+)(.+?)(?:\s+(?:today|this|last|yesterday)|\s*$)/,
      ];
      for (const pattern of searchPatterns) {
        const m = msg.match(pattern);
        if (m && m[1] && m[1].trim().length >= 3) return m[1].trim();
      }
      return null;
    })();

    // Nothing matched → default to full summary
    const nothingSpecific = !wantsItems && !wantsGST && !wantsPayments && !wantsInventory && !wantsRooms
      && !wantsCancel && !wantsOrders && !wantsHourly && !wantsAvgOrder && !wantsCategory
      && !wantsDayWise && !wantsTableWise && !wantsStaff && !wantsCustomers && !wantsCompare
      && !wantsPending && !wantsBiggest && !wantsOrderType && !wantsSpecificItem
      && !wantsRoomTasks && !wantsRoomRequests && !wantsStayHistory && !wantsStaffList;


    // ── HEADER ─────────────────────────────────────────────
    if (!wantsCompare) {
      add(`\ud83d\udcc5 ${bold(periodLabel)} \u2014 ${periodStr}`);
      br();
    }

    // ── COMPARISON MODE ───────────────────────────────────
    if (wantsCompare) {
      // Determine two periods to compare
      let fromA, toA, fromB, toB, labelA, labelB;
      if (is('today','yesterday') || /today\s*vs\s*yesterday|yesterday\s*vs\s*today/.test(msg)) {
        fromA = toA = todayStr; labelA = 'Today';
        const y = new Date(now); y.setDate(y.getDate()-1);
        fromB = toB = fmt(y); labelB = 'Yesterday';
      } else if (/this\s*week\s*vs\s*last\s*week|last\s*week\s*vs\s*this\s*week/.test(msg)) {
        const day = now.getDay() || 7;
        const thisMon = new Date(now); thisMon.setDate(now.getDate() - day + 1);
        fromA = fmt(thisMon); toA = todayStr; labelA = 'This Week';
        const lastMon = new Date(thisMon); lastMon.setDate(thisMon.getDate()-7);
        const lastSun = new Date(thisMon); lastSun.setDate(thisMon.getDate()-1);
        fromB = fmt(lastMon); toB = fmt(lastSun); labelB = 'Last Week';
      } else if (/this\s*month\s*vs\s*last\s*month|last\s*month\s*vs\s*this\s*month/.test(msg)) {
        fromA = `${now.getFullYear()}-${pad(now.getMonth()+1)}-01`; toA = todayStr; labelA = 'This Month';
        const lm = new Date(now.getFullYear(), now.getMonth()-1, 1);
        const le = new Date(now.getFullYear(), now.getMonth(), 0);
        fromB = fmt(lm); toB = fmt(le); labelB = 'Last Month';
      } else {
        // Default: today vs yesterday
        fromA = toA = todayStr; labelA = 'Today';
        const y = new Date(now); y.setDate(y.getDate()-1);
        fromB = toB = fmt(y); labelB = 'Yesterday';
      }

      const compareSql = (from, to) => {
        const p = tid ? [tid, from, to] : [from, to];
        const tw = tid ? 'tenant_id=$1 AND' : '';
        const d1 = tid ? '$2' : '$1', d2 = tid ? '$3' : '$2';
        return query(
          `SELECT COUNT(*) FILTER (WHERE status NOT IN ('cancelled'))::int AS orders,
                  COALESCE(SUM(total_amount) FILTER (WHERE status NOT IN ('cancelled')),0)::numeric AS gross,
                  COALESCE(SUM(total_amount) FILTER (WHERE payment_status='paid' AND status='completed'),0)::numeric AS collected,
                  COALESCE(SUM(tax_amount) FILTER (WHERE status NOT IN ('cancelled')),0)::numeric AS tax,
                  COUNT(*) FILTER (WHERE status='cancelled')::int AS cancelled
           FROM orders WHERE ${tw} (created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${d1} AND ${d2}`, p);
      };

      const [rA, rB] = await Promise.all([compareSql(fromA, toA), compareSql(fromB, toB)]);
      const a = rA.rows[0], b = rB.rows[0];

      const pctChange = (cur, prev) => {
        const c = numF(cur), p = numF(prev);
        if (p === 0) return c > 0 ? '+100%' : '0%';
        const pct = Math.round((c - p) / p * 100);
        return (pct >= 0 ? '+' : '') + pct + '%';
      };
      const arrow = (cur, prev) => numF(cur) > numF(prev) ? '\u2b06' : numF(cur) < numF(prev) ? '\u2b07' : '\u27a1';

      add(`\ud83d\udd04 ${bold('Comparison: '+labelA+' vs '+labelB)}`);
      br();
      add(`${bold('Metric')}  |  ${bold(labelA)}  |  ${bold(labelB)}  |  ${bold('Change')}`);
      add(`${arrow(a.gross,b.gross)} Gross Sales  |  ${inr(a.gross)}  |  ${inr(b.gross)}  |  ${bold(pctChange(a.gross,b.gross))}`);
      add(`${arrow(a.collected,b.collected)} Collected  |  ${inr(a.collected)}  |  ${inr(b.collected)}  |  ${bold(pctChange(a.collected,b.collected))}`);
      add(`${arrow(a.orders,b.orders)} Orders  |  ${a.orders}  |  ${b.orders}  |  ${bold(pctChange(a.orders,b.orders))}`);
      add(`${arrow(a.tax,b.tax)} GST  |  ${inr(a.tax)}  |  ${inr(b.tax)}  |  ${bold(pctChange(a.tax,b.tax))}`);
      add(`${arrow(b.cancelled,a.cancelled)} Cancelled  |  ${a.cancelled}  |  ${b.cancelled}  |  ${a.cancelled < b.cancelled ? '\u2705 improved' : a.cancelled > b.cancelled ? '\u26a0\ufe0f increased' : 'same'}`);
      br();
      const grossChange = numF(a.gross) - numF(b.gross);
      if (grossChange > 0) add(`\ud83d\udcc8 Revenue is ${bold('UP')} by ${inr(Math.abs(grossChange))}`);
      else if (grossChange < 0) add(`\ud83d\udcc9 Revenue is ${bold('DOWN')} by ${inr(Math.abs(grossChange))}`);
      else add('\u27a1 Revenue is the same');

      while (lines[lines.length-1] === '') lines.pop();
      return res.json({ success: true, data: { reply: lines.join('\n') }});
    }

    // ── SPECIFIC ITEM SEARCH ──────────────────────────────
    if (wantsSpecificItem) {
      const { tw, tp, off } = qpO([dateFrom, dateTo]);
      const d1=`$${off+1}`,d2=`$${off+2}`;
      tp.push(`%${wantsSpecificItem}%`);
      const sP = `$${tp.length}`;
      const r = await query(
        `SELECT oi.item_name,
                SUM(oi.quantity)::int AS qty_sold,
                ROUND(SUM(oi.subtotal+oi.tax_amount)::numeric,2) AS revenue,
                COUNT(DISTINCT o.id)::int AS in_orders,
                ROUND(AVG(oi.unit_price)::numeric,2) AS avg_price
         FROM order_items oi JOIN orders o ON o.id=oi.order_id
         WHERE ${tw} o.status NOT IN ('cancelled')
           AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${d1} AND ${d2}
           AND LOWER(oi.item_name) LIKE ${sP}
         GROUP BY oi.item_name ORDER BY revenue DESC`, tp);

      add(`\ud83d\udd0d ${bold('Search: "'+wantsSpecificItem+'"')}`);
      if (!r.rows.length) { add(`No sales found for "${wantsSpecificItem}" in this period.`); }
      else {
        r.rows.forEach((item, i) => {
          add(`${i+1}. ${bold(item.item_name)}`);
          add(`   Qty sold: ${bold(item.qty_sold)}  |  Revenue: ${bold(inr(item.revenue))}  |  ${item.in_orders} orders  |  Avg price: ${inr(item.avg_price)}`);
        });
        br();
        const totalQty = r.rows.reduce((s,i) => s+num(i.qty_sold), 0);
        const totalRev = r.rows.reduce((s,i) => s+numF(i.revenue), 0);
        add(`\ud83d\udcca Total: ${bold(totalQty+' qty')} sold for ${bold(inr(totalRev))}`);
      }
      while (lines[lines.length-1] === '') lines.pop();
      return res.json({ success: true, data: { reply: lines.join('\n') }});
    }

    // ── SUMMARY / REVENUE ─────────────────────────────────
    if (wantsSummary || nothingSpecific || wantsOrders) {
      const { tw, tp, off } = qp([dateFrom, dateTo]);
      const d1 = `$${off+1}`, d2 = `$${off+2}`;
      const r = await query(
        `SELECT
           COUNT(*) FILTER (WHERE status NOT IN ('cancelled'))::int  AS total_orders,
           COUNT(*) FILTER (WHERE status='completed')::int           AS completed,
           COUNT(*) FILTER (WHERE status='cancelled')::int           AS cancelled,
           COUNT(*) FILTER (WHERE status='new')::int                 AS new_orders,
           COUNT(*) FILTER (WHERE status='preparing')::int           AS preparing,
           COUNT(*) FILTER (WHERE status='ready')::int               AS ready_orders,
           COUNT(*) FILTER (WHERE status='delivered')::int           AS delivered_orders,
           COUNT(*) FILTER (WHERE status='awaiting_payment')::int    AS awaiting_payment,
           COUNT(*) FILTER (WHERE order_type='dine-in')::int         AS dine_in,
           COUNT(*) FILTER (WHERE order_type='room-service')::int    AS room_svc,
           COUNT(*) FILTER (WHERE order_type='takeaway')::int        AS takeaway,
           COALESCE(SUM(total_amount) FILTER (WHERE payment_status='paid' AND status='completed'),0)::numeric  AS collected,
           COALESCE(SUM(total_amount) FILTER (WHERE status NOT IN ('cancelled')),0)::numeric                   AS gross_sales,
           COALESCE(SUM(tax_amount)   FILTER (WHERE status NOT IN ('cancelled')),0)::numeric                   AS total_tax,
           COALESCE(SUM(total_amount) FILTER (WHERE payment_status IN ('pending','awaiting_payment','room_charge') AND status NOT IN ('cancelled','completed')),0)::numeric AS unpaid,
           COALESCE(AVG(total_amount) FILTER (WHERE status NOT IN ('cancelled')),0)::numeric AS avg_order_value
         FROM orders WHERE ${tw} (created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${d1} AND ${d2}`, tp);
      const s = r.rows[0];
      const total = num(s.total_orders);
      const rate  = total > 0 ? Math.round(num(s.completed)/total*100) : 0;

      if (wantsDineIn) {
        add(`\ud83e\ude91 ${bold('Dine-in Orders: '+s.dine_in)}`);
      } else if (wantsRoomSvc) {
        add(`\ud83d\udece ${bold('Room Service Orders: '+s.room_svc)}`);
      } else if (wantsTakeaway) {
        add(`\ud83e\udd61 ${bold('Takeaway Orders: '+s.takeaway)}`);
      } else {
        add(`\ud83d\udcb0 Gross Sales: ${bold(inr(s.gross_sales))}  |  \u2705 Collected: ${bold(inr(s.collected))}`);
        if (parseFloat(s.unpaid) > 0) add(`\u23f3 Unpaid: ${bold(inr(s.unpaid))}`);
        add(`\ud83e\udde7 GST in above: ${inr(s.total_tax)}`);
        add(`\ud83d\udcca Avg Order Value: ${bold(inr(s.avg_order_value))}`);
        br();
        add(`\ud83d\udce6 ${bold(total+' orders')}  |  \u2705 ${s.completed} done  |  \u274c ${s.cancelled} cancelled  |  ${rate}% completion`);
        br();
        add(`\ud83e\ude91 Dine-in: ${s.dine_in}  \ud83d\udece Room Svc: ${s.room_svc}  \ud83e\udd61 Takeaway: ${s.takeaway}`);
        const liveCount = num(s.new_orders)+num(s.preparing)+num(s.ready_orders)+num(s.delivered_orders)+num(s.awaiting_payment);
        if (liveCount > 0) {
          const liveItems = [];
          if (num(s.awaiting_payment) > 0) liveItems.push(`${s.awaiting_payment} awaiting payment`);
          if (num(s.new_orders) > 0) liveItems.push(`${s.new_orders} new`);
          if (num(s.preparing) > 0) liveItems.push(`${s.preparing} preparing`);
          if (num(s.ready_orders) > 0) liveItems.push(`${s.ready_orders} ready`);
          if (num(s.delivered_orders) > 0) liveItems.push(`${s.delivered_orders} delivered`);
          add(`\u26a0\ufe0f Live now: ${liveItems.join(', ')}`);
        }
      }
      br();
    }

    // ── PENDING / ACTIVE ORDERS ───────────────────────────
    if (wantsPending) {
      const p = tid ? [tid] : [];
      const tw = tid ? 'tenant_id=$1 AND' : '';
      const r = await query(
        `SELECT o.order_number, o.order_type, o.status, o.payment_status, o.total_amount,
                rm.guest_name, tbl.table_number, o.created_at, o.notes,
                EXTRACT(EPOCH FROM (NOW()-o.created_at))/60 AS mins_ago
         FROM orders o
         LEFT JOIN rooms rm ON rm.id=o.room_id
         LEFT JOIN restaurant_tables tbl ON tbl.id=o.table_id
         WHERE ${tw.replace('tenant_id','o.tenant_id')} o.status IN ('new','preparing','ready','delivered','awaiting_payment')
         ORDER BY o.created_at ASC`, p);
      add(`\u23f3 ${bold('Active / Pending Orders')}  (${r.rows.length} total)`);
      if (!r.rows.length) { add('No active orders right now! \u2705'); }
      else {
        const statusIcons = {new:'\ud83d\udfe1',preparing:'\ud83d\udd35',ready:'\ud83d\udfe2',delivered:'\ud83d\udee8',awaiting_payment:'\ud83d\udcb3'};
        r.rows.forEach(o => {
          const mins = Math.round(numF(o.mins_ago));
          const timeStr = mins < 60 ? `${mins}m ago` : `${Math.floor(mins/60)}h ${mins%60}m ago`;
          add(`${statusIcons[o.status]||'\u2022'} ${bold(o.order_number)}  ${o.status.toUpperCase()}  |  ${o.order_type}  |  ${inr(o.total_amount)}  |  ${timeStr}${o.guest_name?' | '+o.guest_name:''}${o.table_number?' | T-'+o.table_number:''}`);
        });
        br();
        const totalPending = r.rows.reduce((s,o) => s+numF(o.total_amount), 0);
        add(`Total active value: ${bold(inr(totalPending))}`);
      }
      br();
    }

    // ── AVERAGE ORDER VALUE ──────────────────────────────
    if (wantsAvgOrder && !wantsSummary && !nothingSpecific) {
      const { tw, tp, off } = qp([dateFrom, dateTo]);
      const d1=`$${off+1}`,d2=`$${off+2}`;
      const r = await query(
        `SELECT COUNT(*) FILTER (WHERE status NOT IN ('cancelled'))::int AS orders,
                COALESCE(AVG(total_amount) FILTER (WHERE status NOT IN ('cancelled')),0)::numeric AS avg_val,
                COALESCE(MIN(total_amount) FILTER (WHERE status NOT IN ('cancelled')),0)::numeric AS min_val,
                COALESCE(MAX(total_amount) FILTER (WHERE status NOT IN ('cancelled')),0)::numeric AS max_val,
                COALESCE(AVG(total_amount) FILTER (WHERE order_type='dine-in' AND status NOT IN ('cancelled')),0)::numeric AS avg_dinein,
                COALESCE(AVG(total_amount) FILTER (WHERE order_type='takeaway' AND status NOT IN ('cancelled')),0)::numeric AS avg_takeaway,
                COALESCE(AVG(total_amount) FILTER (WHERE order_type='room-service' AND status NOT IN ('cancelled')),0)::numeric AS avg_roomsvc
         FROM orders WHERE ${tw} (created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${d1} AND ${d2}`, tp);
      const s = r.rows[0];
      add(`\ud83d\udcca ${bold('Average Order Value')}`);
      add(`\ud83c\udfaf Overall AOV: ${bold(inr(s.avg_val))}  (${s.orders} orders)`);
      add(`\ud83d\udcc9 Min: ${inr(s.min_val)}  |  \ud83d\udcc8 Max: ${inr(s.max_val)}`);
      br();
      add(`By order type:`);
      if (numF(s.avg_dinein) > 0) add(`   \ud83e\ude91 Dine-in AVG: ${bold(inr(s.avg_dinein))}`);
      if (numF(s.avg_takeaway) > 0) add(`   \ud83e\udd61 Takeaway AVG: ${bold(inr(s.avg_takeaway))}`);
      if (numF(s.avg_roomsvc) > 0) add(`   \ud83d\udece Room Service AVG: ${bold(inr(s.avg_roomsvc))}`);
      br();
    }

    // ── BIGGEST ORDER ─────────────────────────────────────
    if (wantsBiggest) {
      const { tw, tp, off } = qp([dateFrom, dateTo]);
      const d1=`$${off+1}`,d2=`$${off+2}`;
      const r = await query(
        `SELECT o.order_number, o.order_type, o.total_amount, o.status, o.created_at,
                rm.guest_name, tbl.table_number
         FROM orders o
         LEFT JOIN rooms rm ON rm.id=o.room_id
         LEFT JOIN restaurant_tables tbl ON tbl.id=o.table_id
         WHERE ${tw.replace('tenant_id','o.tenant_id')} o.status NOT IN ('cancelled')
           AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${d1} AND ${d2}
         ORDER BY o.total_amount DESC LIMIT 5`, tp);
      add(`\ud83c\udfc6 ${bold('Biggest Orders')}`);
      if (!r.rows.length) { add('No orders found for this period.'); }
      else {
        r.rows.forEach((o, i) => {
          const medals = ['\ud83e\udd47','\ud83e\udd48','\ud83e\udd49'];
          add(`${medals[i]||' '+(i+1)+'.'} ${bold(o.order_number)}  |  ${bold(inr(o.total_amount))}  |  ${o.order_type}${o.guest_name?' | '+o.guest_name:''}${o.table_number?' | Table '+o.table_number:''}  |  ${fmtDisp(o.created_at)}`);
        });
      }
      br();
    }

    // ── ORDER TYPE BREAKDOWN ──────────────────────────────
    if (wantsOrderType) {
      const { tw, tp, off } = qp([dateFrom, dateTo]);
      const d1=`$${off+1}`,d2=`$${off+2}`;
      const r = await query(
        `SELECT order_type,
                COUNT(*)::int AS orders,
                COALESCE(SUM(total_amount),0)::numeric AS revenue,
                COALESCE(AVG(total_amount),0)::numeric AS avg_val,
                COUNT(*) FILTER (WHERE status='completed')::int AS completed,
                COUNT(*) FILTER (WHERE status='cancelled')::int AS cancelled
         FROM orders WHERE ${tw} (created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${d1} AND ${d2}
         GROUP BY order_type ORDER BY revenue DESC`, tp);
      add(`\ud83d\udcca ${bold('Order Type Breakdown')}`);
      if (!r.rows.length) { add('No orders found for this period.'); }
      else {
        const ICONS = {'dine-in':'\ud83e\ude91','takeaway':'\ud83e\udd61','room-service':'\ud83d\udece'};
        let totalOrders = 0, totalRev = 0;
        r.rows.forEach(row => { totalOrders += num(row.orders); totalRev += numF(row.revenue); });
        r.rows.forEach(row => {
          const pct = totalOrders > 0 ? Math.round(num(row.orders)/totalOrders*100) : 0;
          add(`${ICONS[row.order_type]||'\ud83d\udce6'} ${bold(row.order_type.toUpperCase())}  \u2192  ${bold(row.orders+' orders')} (${pct}%)  |  Revenue: ${bold(inr(row.revenue))}  |  Avg: ${inr(row.avg_val)}  |  \u2705 ${row.completed} done  \u274c ${row.cancelled} cancelled`);
        });
        br();
        add(`Total: ${bold(totalOrders+' orders')}  |  ${bold(inr(totalRev))}`);
      }
      br();
    }

    // ── CATEGORY-WISE SALES ──────────────────────────────
    if (wantsCategory) {
      const { tw, tp, off } = qpO([dateFrom, dateTo]);
      const d1=`$${off+1}`,d2=`$${off+2}`;
      const r = await query(
        `SELECT COALESCE(c.name,'Uncategorized') AS category,
                COUNT(DISTINCT o.id)::int AS orders,
                SUM(oi.quantity)::int AS qty_sold,
                ROUND(SUM(oi.subtotal+oi.tax_amount)::numeric,2) AS revenue
         FROM order_items oi
         JOIN orders o ON o.id=oi.order_id
         LEFT JOIN menu_items mi ON mi.id=oi.menu_item_id
         LEFT JOIN categories c ON c.id=mi.category_id
         WHERE ${tw} o.status NOT IN ('cancelled')
           AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${d1} AND ${d2}
         GROUP BY c.name ORDER BY revenue DESC`, tp);
      add(`\ud83d\udccb ${bold('Category-wise Sales')}`);
      if (!r.rows.length) { add('No sales data for this period.'); }
      else {
        let totalRev = 0;
        r.rows.forEach(row => { totalRev += numF(row.revenue); });
        r.rows.forEach((row, i) => {
          const pct = totalRev > 0 ? Math.round(numF(row.revenue)/totalRev*100) : 0;
          add(`${i+1}. ${bold(row.category)}  \u2192  ${bold(inr(row.revenue))}  (${pct}%)  |  ${row.qty_sold} items  |  ${row.orders} orders`);
        });
        br();
        add(`\ud83c\udfaf Top Category: ${bold(r.rows[0].category)} with ${bold(inr(r.rows[0].revenue))} revenue`);
      }
      br();
    }

    // ── DAY-WISE BREAKDOWN ──────────────────────────────
    if (wantsDayWise) {
      const { tw, tp, off } = qp([dateFrom, dateTo]);
      const d1=`$${off+1}`,d2=`$${off+2}`;
      const r = await query(
        `SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS day,
                COUNT(*) FILTER (WHERE status NOT IN ('cancelled'))::int AS orders,
                COALESCE(SUM(total_amount) FILTER (WHERE status NOT IN ('cancelled')),0)::numeric AS revenue,
                COALESCE(SUM(total_amount) FILTER (WHERE payment_status='paid' AND status='completed'),0)::numeric AS collected,
                COUNT(*) FILTER (WHERE status='cancelled')::int AS cancelled
         FROM orders WHERE ${tw} (created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${d1} AND ${d2}
         GROUP BY day ORDER BY day`, tp);
      add(`\ud83d\udcc5 ${bold('Day-wise Breakdown')}`);
      if (!r.rows.length) { add('No data for this period.'); }
      else {
        const maxRev = Math.max(...r.rows.map(r => numF(r.revenue)));
        let totalOrders = 0, totalRev = 0;
        r.rows.forEach(row => {
          const dayStr = fmtDisp(row.day);
          const dayName = new Date(row.day).toLocaleDateString('en-IN',{weekday:'short'});
          const bar = maxRev > 0 ? '\u2588'.repeat(Math.round(numF(row.revenue)/maxRev*8)) : '';
          add(`${dayName} ${dayStr}  ${bar.padEnd(8)}  ${bold(row.orders+' orders')}  ${bold(inr(row.revenue))}  (collected: ${inr(row.collected)})${row.cancelled>0?' \u274c'+row.cancelled:''}`);
          totalOrders += num(row.orders); totalRev += numF(row.revenue);
        });
        br();
        add(`Total: ${bold(totalOrders+' orders')}  |  Revenue: ${bold(inr(totalRev))}  |  Avg/day: ${bold(inr(totalRev/r.rows.length))}`);
        const best = r.rows.reduce((a,b)=>numF(a.revenue)>numF(b.revenue)?a:b);
        add(`\ud83d\udd25 Best day: ${bold(fmtDisp(best.day))} with ${inr(best.revenue)}`);
      }
      br();
    }

    // ── TABLE-WISE BREAKDOWN ─────────────────────────────
    if (wantsTableWise) {
      const { tw, tp, off } = qp([dateFrom, dateTo]);
      const d1=`$${off+1}`,d2=`$${off+2}`;
      const r = await query(
        `SELECT COALESCE(tbl.table_number::text,'N/A') AS tbl,
                COUNT(*)::int AS orders,
                COALESCE(SUM(o.total_amount),0)::numeric AS revenue,
                COALESCE(AVG(o.total_amount),0)::numeric AS avg_val
         FROM orders o
         LEFT JOIN restaurant_tables tbl ON tbl.id=o.table_id
         WHERE ${tw.replace('tenant_id','o.tenant_id')} o.status NOT IN ('cancelled') AND o.order_type='dine-in'
           AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${d1} AND ${d2}
         GROUP BY tbl.table_number ORDER BY revenue DESC`, tp);
      add(`\ud83e\ude91 ${bold('Table-wise Breakdown')}  (Dine-in only)`);
      if (!r.rows.length) { add('No dine-in orders for this period.'); }
      else {
        r.rows.forEach((row, i) => {
          add(`${i+1}. Table ${bold(row.tbl)}  \u2192  ${bold(row.orders+' orders')}  |  Revenue: ${bold(inr(row.revenue))}  |  Avg: ${inr(row.avg_val)}`);
        });
        br();
        add(`\ud83d\udd25 Busiest table: ${bold('Table '+r.rows[0].tbl)} with ${r.rows[0].orders} orders`);
      }
      br();
    }

    // ── STAFF PERFORMANCE ────────────────────────────────
    if (wantsStaff) {
      const { tw, tp, off } = qp([dateFrom, dateTo]);
      const d1=`$${off+1}`,d2=`$${off+2}`;
      const r = await query(
        `SELECT COALESCE(u.name,'Unknown') AS staff_name,
                COUNT(o.id)::int AS orders,
                COALESCE(SUM(o.total_amount),0)::numeric AS revenue,
                COUNT(o.id) FILTER (WHERE o.status='completed')::int AS completed,
                COUNT(o.id) FILTER (WHERE o.status='cancelled')::int AS cancelled
         FROM orders o LEFT JOIN users u ON u.id=o.created_by
         WHERE ${tw.replace('tenant_id','o.tenant_id')} o.status NOT IN ('cancelled')
           AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${d1} AND ${d2}
           AND o.created_by IS NOT NULL
         GROUP BY u.name ORDER BY orders DESC`, tp);
      add(`\ud83d\udc65 ${bold('Staff Performance')}`);
      if (!r.rows.length) { add('No staff-attributed orders for this period.'); }
      else {
        r.rows.forEach((row, i) => {
          const medals = ['\ud83e\udd47','\ud83e\udd48','\ud83e\udd49'];
          add(`${medals[i]||' '+(i+1)+'.'} ${bold(row.staff_name)}  \u2192  ${bold(row.orders+' orders')}  |  Revenue: ${inr(row.revenue)}  |  \u2705 ${row.completed} completed${row.cancelled>0?' | \u274c '+row.cancelled+' cancelled':''}`);
        });
      }
      br();
    }

    // ── CUSTOMER / GUEST COUNT ───────────────────────────
    if (wantsCustomers && !wantsRooms) {
      const { tw, tp, off } = qp([dateFrom, dateTo]);
      const d1=`$${off+1}`,d2=`$${off+2}`;
      const r = await query(
        `SELECT COUNT(*)::int AS total_orders,
                COUNT(DISTINCT COALESCE(o.created_by, o.id))::int AS unique_guests,
                COUNT(*) FILTER (WHERE o.order_type='dine-in')::int AS dine_in,
                COUNT(*) FILTER (WHERE o.order_type='takeaway')::int AS takeaway,
                COUNT(*) FILTER (WHERE o.order_type='room-service')::int AS room_svc,
                COALESCE(AVG(o.total_amount) FILTER (WHERE o.status NOT IN ('cancelled')),0)::numeric AS avg_spend
         FROM orders o WHERE ${tw.replace('tenant_id','o.tenant_id')} o.status NOT IN ('cancelled')
           AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${d1} AND ${d2}`, tp);
      const s = r.rows[0];
      add(`\ud83d\udc64 ${bold('Customer / Guest Summary')}`);
      add(`Total orders: ${bold(String(s.total_orders))}  |  Unique guests: ${bold(String(s.unique_guests))}`);
      add(`Avg spend per order: ${bold(inr(s.avg_spend))}`);
      br();
      add(`\ud83e\ude91 Dine-in: ${s.dine_in}  \ud83e\udd61 Takeaway: ${s.takeaway}  \ud83d\udece Room Svc: ${s.room_svc}`);

      // Top guests (from room-service orders linked to rooms)
      const rg = await query(
        `SELECT rm.guest_name, COUNT(*)::int AS orders, COALESCE(SUM(o.total_amount),0)::numeric AS total_spent
         FROM orders o
         JOIN rooms rm ON rm.id=o.room_id
         WHERE ${tw.replace('tenant_id','o.tenant_id')} o.status NOT IN ('cancelled')
           AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${d1} AND ${d2}
           AND rm.guest_name IS NOT NULL AND rm.guest_name != ''
         GROUP BY rm.guest_name ORDER BY total_spent DESC LIMIT 5`, tp);
      if (rg.rows.length) {
        br();
        add(bold('Top Guests:'));
        rg.rows.forEach((g, i) => {
          add(`   ${i+1}. ${bold(g.guest_name)}  \u2192  ${g.orders} orders  |  Spent: ${inr(g.total_spent)}`);
        });
      }
      br();
    }

    // ── TOP / WORST ITEMS ─────────────────────────────────
    if (wantsItems) {
      const lm = (msg.match(/(?:top|worst|bottom|last|best)\s*(\d+)/) || [])[1];
      const limit = Math.min(Math.max(1, lm ? parseInt(lm) : 10), 50); // clamp 1–50
      const worst = is('worst','bottom','least','slow','low selling','lowest');
      const { tw, tp, off } = qpO([dateFrom, dateTo]);
      const d1=`$${off+1}`,d2=`$${off+2}`;
      tp.push(limit);
      const lp = `$${tp.length}`;
      const r = await query(
        `SELECT oi.item_name,
                SUM(oi.quantity)::int                             AS qty_sold,
                ROUND(SUM(oi.subtotal+oi.tax_amount)::numeric,2) AS revenue,
                COUNT(DISTINCT o.id)::int                        AS in_orders,
                ROUND(AVG(oi.unit_price)::numeric,2)             AS avg_price
         FROM order_items oi JOIN orders o ON o.id=oi.order_id
         WHERE ${tw} o.status NOT IN ('cancelled')
           AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${d1} AND ${d2}
         GROUP BY oi.item_name ORDER BY revenue ${worst?'ASC':'DESC'} LIMIT ${lp}`, tp);

      add(`\ud83c\udf74 ${bold((worst?'Least':'Top')+' '+limit+' Items')}`);
      if (!r.rows.length) { add('No sales data for this period.'); }
      else {
        const medals = ['\ud83e\udd47','\ud83e\udd48','\ud83e\udd49'];
        r.rows.forEach((item,i) => {
          add(`${worst?'  '+(i+1)+'.':medals[i]||' '+(i+1)+'.'} ${bold(item.item_name)}`);
          add(`   Qty: ${item.qty_sold}  |  Revenue: ${bold(inr(item.revenue))}  |  ${item.in_orders} orders  |  Avg: ${inr(item.avg_price)}`);
        });
        br();
        add(`Total revenue: ${bold(inr(r.rows.reduce((s,i)=>s+parseFloat(i.revenue),0)))}`);
      }
      br();
    }

    // ── PAYMENTS ──────────────────────────────────────────
    if (wantsPayments) {
      const p = tid ? [dateFrom, dateTo, tid] : [dateFrom, dateTo];
      const tw = tid ? 'AND o.tenant_id=$3' : '';
      const r = await query(
        `SELECT p.payment_mode,
                COUNT(p.id)::int                 AS txns,
                ROUND(SUM(p.amount)::numeric,2)  AS total,
                ROUND(AVG(p.amount)::numeric,2)  AS avg_txn,
                ROUND(MIN(p.amount)::numeric,2)  AS min_txn,
                ROUND(MAX(p.amount)::numeric,2)  AS max_txn
         FROM payments p JOIN orders o ON o.id=p.order_id
         WHERE (p.paid_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1 AND $2 ${tw}
         GROUP BY p.payment_mode ORDER BY total DESC`, p);
      const ICONS = {cash:'\ud83d\udcb5',card:'\ud83d\udcb3',upi:'\ud83d\udcf1',room_charge:'\ud83c\udfe8'};
      add(`\ud83d\udcb3 ${bold('Payment Breakdown')}`);
      if (!r.rows.length) { add('No payments recorded for this period.'); }
      else {
        let grand = 0;
        r.rows.forEach(row => {
          const icon = ICONS[row.payment_mode] || '\ud83d\udcb0';
          add(`${icon} ${bold(row.payment_mode.replace(/_/g,' ').toUpperCase())}  \u2192  ${bold(inr(row.total))}  (${row.txns} txns, avg ${inr(row.avg_txn)}, min ${inr(row.min_txn)}, max ${inr(row.max_txn)})`);
          grand += parseFloat(row.total);
        });
        br();
        add(`\u2705 Grand Total Collected: ${bold(inr(grand))}`);
      }
      br();
    }

    // ── GST ───────────────────────────────────────────────
    if (wantsGST) {
      const { tw, tp, off } = qpO([dateFrom, dateTo]);
      const d1=`$${off+1}`,d2=`$${off+2}`;
      const r = await query(
        `SELECT oi.gst_percent::text                              AS rate,
                ROUND(SUM(oi.subtotal)::numeric,2)               AS taxable,
                ROUND(SUM(oi.tax_amount)::numeric,2)             AS tax,
                ROUND(SUM(oi.subtotal+oi.tax_amount)::numeric,2) AS total,
                COUNT(DISTINCT o.id)::int                        AS orders
         FROM order_items oi JOIN orders o ON o.id=oi.order_id
         WHERE ${tw} o.status NOT IN ('cancelled')
           AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${d1} AND ${d2}
         GROUP BY oi.gst_percent ORDER BY oi.gst_percent`, tp);
      add(`\ud83e\udded ${bold('GST Breakdown')}`);
      if (!r.rows.length) { add('No GST data for this period.'); }
      else {
        let tt=0, ttx=0;
        r.rows.forEach(row => {
          add(`${bold(row.rate+'% slab')}  \u2192  Taxable: ${inr(row.taxable)}  |  CGST: ${inr(row.tax/2)}  |  SGST: ${inr(row.tax/2)}  |  Tax: ${bold(inr(row.tax))}  |  ${row.orders} orders`);
          tt += parseFloat(row.tax); ttx += parseFloat(row.taxable);
        });
        br();
        add(`${bold('TOTAL')}  \u2192  Taxable: ${inr(ttx)}  |  Tax: ${bold(inr(tt))}  |  CGST: ${inr(tt/2)}  |  SGST: ${inr(tt/2)}`);
      }
      br();
    }

    // ── CANCELLATIONS ─────────────────────────────────────
    if (wantsCancel) {
      const { tw, tp, off } = qp([dateFrom, dateTo]);
      const d1=`$${off+1}`,d2=`$${off+2}`;
      const r = await query(
        `SELECT COUNT(*)::int                                           AS cancelled,
                COALESCE(SUM(total_amount)::numeric,0)                 AS lost_revenue,
                COUNT(*) FILTER (WHERE order_type='dine-in')::int      AS dine_in,
                COUNT(*) FILTER (WHERE order_type='room-service')::int AS room_svc,
                COUNT(*) FILTER (WHERE order_type='takeaway')::int     AS takeaway
         FROM orders WHERE ${tw} status='cancelled'
           AND (created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${d1} AND ${d2}`, tp);
      const s = r.rows[0];
      add(`\u274c ${bold('Cancellations')}`);
      add(`${bold(s.cancelled+' cancelled orders')}  |  Lost: ${bold(inr(s.lost_revenue))}`);
      add(`\ud83e\ude91 Dine-in: ${s.dine_in}  \ud83d\udece Room Svc: ${s.room_svc}  \ud83e\udd61 Takeaway: ${s.takeaway}`);

      // Show recent cancelled orders if any
      if (num(s.cancelled) > 0) {
        const rc = await query(
          `SELECT o.order_number, o.total_amount, rm.guest_name, o.order_type, o.created_at
           FROM orders o
           LEFT JOIN rooms rm ON rm.id=o.room_id
           WHERE ${tw.replace('tenant_id','o.tenant_id')} o.status='cancelled'
             AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${d1} AND ${d2}
           ORDER BY o.created_at DESC LIMIT 5`, tp);
        if (rc.rows.length) {
          br();
          add(bold('Recent Cancelled:'));
          rc.rows.forEach(o => {
            add(`   \u2022 ${o.order_number}  |  ${inr(o.total_amount)}  |  ${o.order_type}${o.guest_name?' | '+o.guest_name:''}  |  ${fmtDisp(o.created_at)}`);
          });
        }
      }
      br();
    }

    // ── HOURLY BREAKDOWN ──────────────────────────────────
    if (wantsHourly) {
      const { tw, tp, off } = qp([dateFrom, dateTo]);
      const d1=`$${off+1}`,d2=`$${off+2}`;
      const r = await query(
        `SELECT EXTRACT(HOUR FROM created_at)::int         AS hour,
                COUNT(*) FILTER (WHERE status NOT IN ('cancelled'))::int AS orders,
                COALESCE(SUM(total_amount) FILTER (WHERE status NOT IN ('cancelled')),0)::numeric AS revenue
         FROM orders WHERE ${tw} (created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${d1} AND ${d2}
         GROUP BY hour ORDER BY hour`, tp);
      add(`\u23f0 ${bold('Hourly Breakdown')}`);
      if (!r.rows.length) { add('No data for this period.'); }
      else {
        const maxOrders = Math.max(...r.rows.map(r=>r.orders));
        r.rows.forEach(row => {
          const h = row.hour;
          const label = `${String(h).padStart(2,'0')}:00`;
          const bar = maxOrders > 0 ? '\u2588'.repeat(Math.round(row.orders/maxOrders*10)) : '';
          add(`${label}  ${bar.padEnd(10)}  ${bold(row.orders+' orders')}  ${inr(row.revenue)}`);
        });
        const peakHour = r.rows.reduce((a,b)=>a.orders>b.orders?a:b);
        const slowHour = r.rows.reduce((a,b)=>a.orders<b.orders?a:b);
        br();
        add(`\ud83d\udd25 Peak hour: ${bold(String(peakHour.hour).padStart(2,'0')+':00')} with ${peakHour.orders} orders`);
        add(`\ud83d\udc24 Slowest hour: ${bold(String(slowHour.hour).padStart(2,'0')+':00')} with ${slowHour.orders} orders`);
      }
      br();
    }

    // ── INVENTORY ─────────────────────────────────────────
    if (wantsInventory) {
      const p = tid ? [tid] : [];
      const tw = tid ? 'mi.tenant_id=$1 AND' : '';
      const r = await query(
        `SELECT mi.name, mi.stock_quantity, mi.price, c.name AS category
         FROM menu_items mi LEFT JOIN categories c ON c.id=mi.category_id
         WHERE ${tw} mi.is_available=true ORDER BY mi.stock_quantity ASC`, p);
      const out = r.rows.filter(i => i.stock_quantity === 0);
      const low = r.rows.filter(i => i.stock_quantity > 0 && i.stock_quantity <= 5);
      const ok  = r.rows.filter(i => i.stock_quantity > 5);
      add(`\ud83d\udce6 ${bold('Inventory Status')}  (${r.rows.length} active items)`);
      add(`\ud83d\udeab Out of stock: ${bold(String(out.length))}  |  \u26a0\ufe0f Low (\u22645): ${bold(String(low.length))}  |  \u2705 OK: ${bold(String(ok.length))}`);
      if (out.length) { br(); add(bold('\ud83d\udeab Out of Stock:')); out.forEach(i=>add(`   \u2022 ${i.name}${i.category?' ('+i.category+')':''} \u2014 ${inr(i.price)}`)); }
      if (low.length) { br(); add(bold('\u26a0\ufe0f Low Stock (reorder soon):')); low.slice(0,15).forEach(i=>add(`   \u2022 ${i.name} \u2014 ${bold(String(i.stock_quantity))} left${i.category?' ('+i.category+')':''}`)); }
      if (!out.length && !low.length) { br(); add('\u2705 All items are well stocked!'); }
      br();
    }

    // ── ROOM TASKS (Cleaning / Maintenance) ────────────────
    if (wantsRoomTasks) {
      const p = tid ? [tid] : [];
      const tw = tid ? 'rt.tenant_id=$1 AND' : '';
      const r = await query(
        `SELECT rt.title, rt.task_type, rt.priority, rt.status, rt.created_at,
                rm.room_number, COALESCE(s.name, 'Unassigned') AS staff_name,
                rt.started_at, rt.completed_at
         FROM room_tasks rt
         LEFT JOIN rooms rm ON rm.id=rt.room_id
         LEFT JOIN staff s ON s.id=rt.assigned_staff_id
         WHERE ${tw} rt.status IN ('pending','in_progress')
         ORDER BY CASE rt.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 ELSE 3 END, rt.created_at ASC
         LIMIT 20`, p);
      add(`\ud83e\uddf9 ${bold('Active Room Tasks')}`);
      if (!r.rows.length) { add('\u2705 No pending tasks right now!'); }
      else {
        const priorityIcons = {urgent:'\ud83d\udd34',high:'\ud83d\udfe0',normal:'\ud83d\udfe2'};
        r.rows.forEach((t, i) => {
          add(`${i+1}. ${priorityIcons[t.priority]||'\u2022'} ${bold(t.title||t.task_type)}  |  Room ${bold(t.room_number||'?')}  |  ${t.status.toUpperCase()}  |  ${bold(t.staff_name)}`);
        });
        br();
        const pending = r.rows.filter(t => t.status === 'pending').length;
        const inProg = r.rows.filter(t => t.status === 'in_progress').length;
        add(`\u23f3 Pending: ${bold(String(pending))}  |  \ud83d\udd04 In Progress: ${bold(String(inProg))}`);
      }
      br();
    }

    // ── ROOM REQUESTS (Guest Service Requests) ───────────
    if (wantsRoomRequests) {
      const p = tid ? [tid] : [];
      const tw = tid ? 'rr.tenant_id=$1 AND' : '';
      const r = await query(
        `SELECT rr.title, rr.category, rr.priority, rr.status, rr.raised_by,
                rr.created_at, rr.resolved_at, rm.room_number
         FROM room_requests rr
         LEFT JOIN rooms rm ON rm.id=rr.room_id
         WHERE ${tw} rr.status IN ('open','in_progress')
         ORDER BY CASE rr.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 ELSE 3 END, rr.created_at ASC
         LIMIT 20`, p);
      add(`\ud83d\udce9 ${bold('Open Guest Requests')}`);
      if (!r.rows.length) { add('\u2705 No open requests!'); }
      else {
        const priorityIcons = {urgent:'\ud83d\udd34',high:'\ud83d\udfe0',normal:'\ud83d\udfe2'};
        r.rows.forEach((rq, i) => {
          add(`${i+1}. ${priorityIcons[rq.priority]||'\u2022'} ${bold(rq.title)}  |  Room ${bold(rq.room_number||'?')}  |  ${rq.category}  |  ${rq.status.toUpperCase()}  |  By: ${rq.raised_by||'Guest'}`);
        });
        br();
        const open = r.rows.filter(rq => rq.status === 'open').length;
        const inProg = r.rows.filter(rq => rq.status === 'in_progress').length;
        add(`\ud83d\udce8 Open: ${bold(String(open))}  |  \ud83d\udd04 In Progress: ${bold(String(inProg))}`);
      }
      br();
    }

    // ── GUEST STAY HISTORY ────────────────────────────────
    if (wantsStayHistory) {
      const { tw, tp, off } = qp([dateFrom, dateTo]);
      const d1=`$${off+1}`,d2=`$${off+2}`;
      const r = await query(
        `SELECT guest_name, guest_phone, room_number, room_type,
                check_in_date, actual_checkout_at, nights_stayed,
                total_collected, advance_payment, balance_paid, checkout_type
         FROM guest_stay_log WHERE ${tw.replace('tenant_id','tenant_id')} (actual_checkout_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${d1} AND ${d2}
         ORDER BY actual_checkout_at DESC LIMIT 15`, tp);
      add(`\ud83d\udcd6 ${bold('Guest Stay History')}`);
      if (!r.rows.length) { add('No checkouts found in this period.'); }
      else {
        let totalCollected = 0;
        r.rows.forEach((g, i) => {
          totalCollected += numF(g.total_collected);
          add(`${i+1}. ${bold(g.guest_name||'Guest')}  |  Room ${bold(g.room_number)}${g.room_type?' ('+g.room_type+')':''}  |  ${g.nights_stayed||1} night(s)`);
          add(`   Check-in: ${fmtDisp(g.check_in_date)}  |  Checkout: ${fmtDisp(g.actual_checkout_at)}  |  Collected: ${bold(inr(g.total_collected))}`);
        });
        br();
        add(`\ud83d\udcb0 Total collected from ${r.rows.length} checkouts: ${bold(inr(totalCollected))}`);
      }
      br();
    }

    // ── STAFF LIST ────────────────────────────────────────
    if (wantsStaffList && !wantsStaff) {
      const p = tid ? [tid] : [];
      const tw = tid ? 'tenant_id=$1 AND' : '';
      const r = await query(
        `SELECT name, role, phone_number, is_active
         FROM staff WHERE ${tw} is_active=true
         ORDER BY role, name`, p);
      add(`\ud83d\udc65 ${bold('Staff Members')}  (${r.rows.length} active)`);
      if (!r.rows.length) { add('No active staff found.'); }
      else {
        const byRole = {};
        r.rows.forEach(s => {
          const role = s.role || 'general';
          if (!byRole[role]) byRole[role] = [];
          byRole[role].push(s);
        });
        Object.entries(byRole).forEach(([role, members]) => {
          add(`\n${bold(role.charAt(0).toUpperCase()+role.slice(1))}:`);
          members.forEach(m => {
            add(`   \u2022 ${m.name}${m.phone_number?' | \ud83d\udcf1 '+m.phone_number:''}`);
          });
        });
      }
      br();
    }

    // ── ROOM DUES ─────────────────────────────────────────
    if (wantsRooms) {
      const p = tid ? [tid] : [];
      const tw = tid ? 'rm.tenant_id=$1 AND' : '';
      const r = await query(
        `SELECT rm.room_number, rm.guest_name, rm.guest_phone,
                rm.status AS room_status, rm.room_type, rm.check_in_date,
                COALESCE(SUM(o.total_amount) FILTER (WHERE o.payment_status IN ('pending','room_charge')),0)::numeric AS food_due
         FROM rooms rm LEFT JOIN orders o ON o.room_id=rm.id AND o.status NOT IN ('cancelled','completed')
         WHERE ${tw} rm.status IN ('occupied','cleaning')
         GROUP BY rm.room_number, rm.guest_name, rm.guest_phone, rm.status, rm.room_type, rm.check_in_date
         ORDER BY food_due DESC`, p);

      // Also get vacant/maintenance count
      const rv = await query(
        `SELECT COUNT(*) FILTER (WHERE status='vacant')::int AS vacant,
                COUNT(*) FILTER (WHERE status='maintenance')::int AS maintenance,
                COUNT(*) FILTER (WHERE status='occupied')::int AS occupied,
                COUNT(*) FILTER (WHERE status='cleaning')::int AS cleaning,
                COUNT(*)::int AS total
         FROM rooms${tid?' WHERE tenant_id=$1':''}`, p);
      const rs = rv.rows[0];

      const withDues = r.rows.filter(row => parseFloat(row.food_due) > 0);
      const clear    = r.rows.filter(row => parseFloat(row.food_due) === 0);
      add(`\ud83c\udfe8 ${bold('Room Status')}  (${rs.total} total rooms)`);
      add(`\ud83d\udfe2 Vacant: ${bold(String(rs.vacant))}  |  \ud83d\udd34 Occupied: ${bold(String(rs.occupied))}  |  \ud83d\udfe1 Cleaning: ${bold(String(rs.cleaning))}  |  \ud83d\udee0 Maintenance: ${bold(String(rs.maintenance))}`);
      br();
      if (!r.rows.length) { add('No occupied rooms right now.'); }
      else {
        const tot = withDues.reduce((s,row)=>s+parseFloat(row.food_due),0);
        add(`\u23f3 Rooms with dues: ${bold(String(withDues.length))}  |  Total pending: ${bold(inr(tot))}`);
        add(`\u2705 Rooms clear: ${bold(String(clear.length))}`);
        if (withDues.length) {
          br();
          withDues.forEach(row => {
            add(`\ud83d\udeaa ${bold('Room '+row.room_number)} \u2014 ${row.guest_name||'Guest'}${row.guest_phone?'  \ud83d\udcf1 '+row.guest_phone:''}${row.room_type?' | '+row.room_type:''}${row.check_in_date?' | Since '+fmtDisp(row.check_in_date):''}`);
            add(`   Food due: ${bold(inr(row.food_due))}`);
          });
        }
      }
      br();
    }

    // If absolutely nothing produced output (shouldn't happen with nothingSpecific→summary fallback)
    if (lines.filter(l => l !== '').length <= 1) {
      lines.length = 0;
      add(`\ud83e\udd14 I couldn't determine what you're looking for from "${message}".`);
      br();
      add('Try asking things like:');
      add('\u2022 "today\'s revenue summary"');
      add('\u2022 "top 5 selling items this week"');
      add('\u2022 "GST breakdown this month"');
      add('\u2022 "show payment modes"');
      add('\u2022 "rooms with pending dues"');
      add('\u2022 "cancelled orders yesterday"');
      add('\u2022 "stock status" / "low stock"');
      add('\u2022 "busiest hour today"');
      add('\u2022 "average order value"');
      add('\u2022 "category wise sales"');
      add('\u2022 "compare today vs yesterday"');
      add('\u2022 "search paneer butter masala"');
      add('\u2022 "biggest order today"');
      add('\u2022 "order type breakdown"');
      add('\u2022 "room cleaning tasks"');
      add('\u2022 "guest requests"');
      add('\u2022 "checkout history this month"');
      add('\u2022 "staff list"');
      br();
      add('Type **help** to see everything I can answer!');
    }

    // Remove trailing blank lines
    while (lines[lines.length-1] === '') lines.pop();

    return res.json({ success: true, data: { reply: lines.join('\n') } });

  } catch(err) {
    logger.error('aiChat error:', err);
    res.status(500).json({ success: false, error: err.message || 'AI chat failed' });
  }
}

module.exports = {
  getHotelSettings, updateHotelSettings,
  dailySalesSummary, itemWiseSales, gstSummary, paymentSummary,
  roomPendingDues, inventoryReport,
  roomOccupancyHistory, roomServiceHistory, paymentsHistory,
  dailyRevenueSummary, housekeepingHistory, guestStayLog, maintenanceHistory,
  gstr1Export,
  aiChat,
};
// ── GSTR-1 Invoice-level Export ────────────────────────────
// Returns individual invoice rows for B2B/B2C GSTR-1 filing.
// place_of_supply defaults to hotel's state code from GSTIN (first 2 digits).
async function gstr1Export(req, res) {
  try {
    const tid = req.tenantId;
    const { date_from, date_to } = req.query;
    const from = date_from || new Date().toISOString().slice(0, 10);
    const to   = date_to   || from;

    // Get hotel settings
    let hotelGST = '', hotelName = '';
    try {
      const s = await query(
        `SELECT key, value FROM hotel_settings WHERE (tenant_id=$1 OR tenant_id IS NULL) ORDER BY tenant_id DESC NULLS LAST`,
        [tid]
      );
      const seen = new Set();
      const rows = s.rows.filter(r => { if (seen.has(r.key)) return false; seen.add(r.key); return true; });
      const map = Object.fromEntries(rows.map(r => [r.key, r.value]));
      hotelGST  = map.hotel_gst_number || process.env.HOTEL_GST_NUMBER || '';
      hotelName = map.hotel_name       || process.env.HOTEL_NAME || '';
    } catch {}

    // Derive hotel's state code from GSTIN (first 2 chars)
    const hotelStateCode = hotelGST ? hotelGST.substring(0, 2) : '';

    // Fetch all paid/completed invoices with line-item GST detail
    // Orders have no guest_name/customer_gstin/place_of_supply columns.
    // Customer name = users.name (via created_by) or rooms.guest_name for room-service orders.
    const r = await query(`
      SELECT
        o.order_number                                        AS invoice_number,
        (o.created_at AT TIME ZONE 'Asia/Kolkata')::date      AS invoice_date,
        o.order_type,
        COALESCE(rm.guest_name, u.name, 'Walk-in')            AS customer_name,
        $4                                                     AS place_of_supply,
        SUM(oi.subtotal)::numeric                              AS taxable_value,
        SUM(oi.tax_amount)::numeric                            AS total_tax,
        SUM(oi.subtotal + oi.tax_amount)::numeric              AS invoice_total
      FROM orders o
      JOIN order_items oi ON oi.order_id = o.id
      LEFT JOIN users u   ON u.id = o.created_by
      LEFT JOIN rooms rm  ON rm.id = o.room_id
      WHERE (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1 AND $2
        AND o.tenant_id = $3
        AND o.status NOT IN ('cancelled')
        AND o.payment_status IN ('paid', 'room_charge')
      GROUP BY o.id, o.order_number, o.created_at, o.order_type, rm.guest_name, u.name
      ORDER BY o.created_at ASC
    `, [from, to, tid, hotelStateCode]);

    // Determine CGST/SGST vs IGST per invoice based on place_of_supply vs hotel state
    const invoices = r.rows.map(inv => {
      const isInterState = hotelStateCode && inv.place_of_supply !== hotelStateCode;
      const taxable = parseFloat(inv.taxable_value);
      const tax     = parseFloat(inv.total_tax);
      return {
        invoice_number:  inv.invoice_number,
        invoice_date:    new Date(inv.invoice_date).toLocaleDateString('en-IN', { day:'2-digit', month:'2-digit', year:'numeric' }).replace(/\//g, '-'),
        customer_name:   inv.customer_name,
        customer_gstin:  '',   // not stored in orders — leave blank for B2C
        place_of_supply: inv.place_of_supply || hotelStateCode || '',
        taxable_value:   taxable.toFixed(2),
        cgst:            isInterState ? '0.00' : (tax / 2).toFixed(2),
        sgst:            isInterState ? '0.00' : (tax / 2).toFixed(2),
        igst:            isInterState ? tax.toFixed(2) : '0.00',
        total:           parseFloat(inv.invoice_total).toFixed(2),
      };
    });

    // Build return period (MM-YYYY) from date range
    const d = new Date(from);
    const returnPeriod = `${String(d.getMonth() + 1).padStart(2,'0')}-${d.getFullYear()}`;

    res.json({
      success: true,
      data: {
        seller_gstin:   hotelGST,
        seller_name:    hotelName,
        return_period:  returnPeriod,
        invoices,
        period: { from, to },
      }
    });
  } catch (err) {
    logger.error('gstr1Export:', err);
    res.status(500).json({ success: false, error: 'Failed to generate GSTR-1 export' });
  }
}