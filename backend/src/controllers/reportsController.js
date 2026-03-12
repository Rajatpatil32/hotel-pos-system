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
      // Try tenant-scoped upsert; fall back to global (single-tenant no tenant_id column)
      try {
        await query(
          `INSERT INTO hotel_settings (key,value,tenant_id,updated_at) VALUES ($1,$2,$3,NOW())
           ON CONFLICT (key) DO UPDATE SET value=$2, updated_at=NOW()`,
          [key, value, tid]
        );
      } catch {
        await query(
          `INSERT INTO hotel_settings (key,value,updated_at) VALUES ($1,$2,NOW())
           ON CONFLICT (key) DO UPDATE SET value=$2, updated_at=NOW()`,
          [key, value]
        );
      }
    }
    res.json({ success:true, message:'Settings saved' });
  } catch(err) {
    logger.error('updateHotelSettings:', err);
    res.status(500).json({ success:false, error:'Failed to save settings' });
  }
}

// ── Helper: get GSTIN ──────────────────────────────────────
async function getGSTIN() {
  try {
    const r = await query("SELECT value FROM hotel_settings WHERE key='hotel_gst_number'");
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
      WHERE created_at::date = $1
        AND tenant_id = $2`, [date, tid]);

    const byPaymode = await query(`
      SELECT p.payment_mode, COUNT(p.id)::int AS transactions,
             COALESCE(SUM(p.amount),0)::numeric AS total
      FROM payments p
      JOIN orders o ON o.id=p.order_id
      WHERE p.paid_at::date=$1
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
    const { date_from, date_to, limit=50 } = req.query;
    const from = date_from || new Date().toISOString().slice(0,10);
    const to   = date_to   || from;

    const r = await query(`
      SELECT
        o.created_at::date              AS date,
        oi.item_name,
        o.order_type,
        SUM(oi.quantity)::int           AS qty_sold,
        AVG(oi.unit_price)::numeric     AS avg_price,
        SUM(oi.subtotal)::numeric       AS revenue,
        SUM(oi.tax_amount)::numeric     AS tax_collected
      FROM order_items oi
      JOIN orders o ON o.id=oi.order_id
      WHERE o.created_at::date BETWEEN $1 AND $2
        AND o.status NOT IN ('cancelled')
        AND o.tenant_id = $3
      GROUP BY o.created_at::date, oi.item_name, o.order_type
      ORDER BY date DESC, revenue DESC
      LIMIT $4`, [from, to, tid, limit]);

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
      WHERE o.created_at::date BETWEEN $1 AND $2
        AND o.status NOT IN ('cancelled')
        AND o.tenant_id = $3
      GROUP BY oi.gst_percent
      ORDER BY oi.gst_percent`, [from, to, tid]);

    // By date (for date-wise breakdown table)
    const byDate = await query(`
      SELECT
        o.created_at::date              AS date,
        oi.gst_percent                  AS gst_rate,
        SUM(oi.subtotal)::numeric       AS taxable_value,
        SUM(oi.tax_amount)::numeric     AS tax_amount,
        SUM(oi.subtotal+oi.tax_amount)::numeric AS total,
        COUNT(DISTINCT o.id)::int       AS order_count
      FROM order_items oi
      JOIN orders o ON o.id=oi.order_id
      WHERE o.created_at::date BETWEEN $1 AND $2
        AND o.status NOT IN ('cancelled')
        AND o.tenant_id = $3
      GROUP BY o.created_at::date, oi.gst_percent
      ORDER BY date DESC, oi.gst_percent`, [from, to, tid]);

    const totals = byRate.rows.reduce(
      (acc, row) => ({
        taxable_value: acc.taxable_value + parseFloat(row.taxable_value),
        tax_amount:    acc.tax_amount    + parseFloat(row.tax_amount),
        total:         acc.total         + parseFloat(row.total),
      }),
      { taxable_value:0, tax_amount:0, total:0 }
    );

    const hotel_gst = await getGSTIN();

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
        p.paid_at::date   AS date,
        p.payment_mode,
        COUNT(p.id)::int  AS transactions,
        SUM(p.amount)::numeric AS total_amount,
        MIN(p.amount)::numeric AS min_txn,
        MAX(p.amount)::numeric AS max_txn,
        AVG(p.amount)::numeric AS avg_txn
      FROM payments p
      JOIN orders o ON o.id=p.order_id
      WHERE p.paid_at::date BETWEEN $1 AND $2
        AND o.tenant_id = $3
      GROUP BY p.paid_at::date, p.payment_mode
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
            AND o.payment_status = 'pending'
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
          FILTER (WHERE o.created_at::date = CURRENT_DATE AND o.status NOT IN ('cancelled')),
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
          OR gl.actual_checkout_at::date BETWEEN $2 AND $3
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
        AND o.created_at::date BETWEEN $2 AND $3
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
    const tid  = req.tenantId;
    const from = date_from || new Date(Date.now()-6*86400000).toISOString().slice(0,10);
    const to   = date_to   || new Date().toISOString().slice(0,10);
    const r = await query(`
      SELECT
        o.created_at::date AS date,
        -- FIX: food = dine-in + room-service + takeaway; split by type
        COALESCE(SUM(o.total_amount) FILTER (WHERE o.order_type IN ('dine-in','takeaway')),0)::numeric AS dine_revenue,
        COALESCE(SUM(o.total_amount) FILTER (WHERE o.order_type='room-service'),0)::numeric            AS room_service_revenue,
        COALESCE(SUM(o.total_amount),0)::numeric AS total_revenue,
        COALESCE(SUM(p.amount) FILTER (WHERE p.payment_mode='cash'),0)::numeric  AS cash_payments,
        COALESCE(SUM(p.amount) FILTER (WHERE p.payment_mode='card'),0)::numeric  AS card_payments,
        COALESCE(SUM(p.amount) FILTER (WHERE p.payment_mode='upi'),0)::numeric   AS upi_payments,
        COALESCE(SUM(o.total_amount) FILTER (WHERE o.payment_status='pending'),0)::numeric AS pending_payments
      FROM orders o
      LEFT JOIN payments p ON p.order_id=o.id
      WHERE o.tenant_id = $1
        AND o.created_at::date BETWEEN $2 AND $3
        AND o.status NOT IN ('cancelled')
      GROUP BY o.created_at::date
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
          AND rt.created_at::date BETWEEN $2 AND $3 ${extra}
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
              WHERE o.room_id=r.id AND o.payment_status='pending') AS pending_amount,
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
          AND rt.created_at::date BETWEEN $2 AND $3 ${extra}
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
    const now = new Date();
    const todayStr = fmt(now);

    let dateFrom, dateTo, periodLabel;

    // ── Smart date parser ──────────────────────────────────
    // Handles: "last 3 days", "past 2 weeks", "last 6 months",
    //          "last month", "this month", "this week", "yesterday",
    //          "today", specific months ("in march", "in january"),
    //          specific dates ("on 5th march", "12/03"), year queries
    (() => {
      const daysAgo = n => { const d = new Date(now); d.setDate(d.getDate() - n); return fmt(d); };
      const monthsAgo = n => { const d = new Date(now); d.setMonth(d.getMonth() - n); return fmt(d); };

      // "last N days / weeks / months / years"  OR  "past N ..."
      const nMatch = msg.match(/(?:last|past)\s+(\d+)\s*(day|days|week|weeks|month|months|year|years)/);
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
      if (/\blast\s+week\b/.test(msg)) {
        const day = now.getDay() || 7;
        const mon = new Date(now); mon.setDate(now.getDate() - day - 6);
        const sun = new Date(now); sun.setDate(now.getDate() - day);
        dateFrom = fmt(mon); dateTo = fmt(sun); periodLabel = 'Last Week'; return;
      }
      // "this week"
      if (/\bthis\s+week\b/.test(msg) || msg === 'week') {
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
      // "this month"
      if (/\bthis\s+month\b/.test(msg)) {
        dateFrom = `${now.getFullYear()}-${pad(now.getMonth()+1)}-01`;
        dateTo = todayStr; periodLabel = 'This Month'; return;
      }
      // "last year"
      if (/\blast\s+year\b/.test(msg)) {
        const y = now.getFullYear()-1;
        dateFrom = `${y}-01-01`; dateTo = `${y}-12-31`; periodLabel = `Year ${y}`; return;
      }
      // "this year"
      if (/\bthis\s+year\b/.test(msg)) {
        dateFrom = `${now.getFullYear()}-01-01`; dateTo = todayStr; periodLabel = `Year ${now.getFullYear()}`; return;
      }
      // Named month: "in march", "for january", "march sales", "january 2024"
      const MONTHS = ['january','february','march','april','may','june','july','august','september','october','november','december'];
      for (let mi = 0; mi < MONTHS.length; mi++) {
        if (msg.includes(MONTHS[mi])) {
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
    const is   = (...words) => words.some(w => msg.includes(w));
    const lines = [];
    const add  = s => lines.push(s);
    const br   = () => lines.push('');
    const bold = s => `**${s}**`;
    const periodStr = dateFrom === dateTo ? fmtDisp(dateFrom) : `${fmtDisp(dateFrom)} \u2013 ${fmtDisp(dateTo)}`;

    // ── Query param helpers (tenant-aware) ─────────────────
    // Returns { where, params } where $1..$N are filled
    const qp = (extraParams = []) => {
      if (tid) return { tw: 'tenant_id=$1 AND', tp: [tid, ...extraParams], off: 1 };
      return { tw: '', tp: [...extraParams], off: 0 };
    };
    const qpO = (extraParams = []) => { // orders aliased as o
      if (tid) return { tw: 'o.tenant_id=$1 AND', tp: [tid, ...extraParams], off: 1 };
      return { tw: '', tp: [...extraParams], off: 0 };
    };

    // ── GREETING ──────────────────────────────────────────
    if (/^(hi+|hello|hey|namaste|good\s*(morning|evening|afternoon)|howdy|sup)[\s!?.,]*$/.test(msg)) {
      return res.json({ success: true, data: { reply:
        "Hello! \ud83d\udc4b I'm your Reports Assistant.\n\nAsk me anything \u2014 I understand natural language:\n\n\u2022 \"show last 3 days payment\"\n\u2022 \"top 5 items this week\"\n\u2022 \"how much did we collect in january\"\n\u2022 \"gst for last month\"\n\u2022 \"which rooms have dues\"\n\u2022 \"cancelled orders last 7 days\"\n\u2022 \"stock status\"\n\u2022 \"overall summary today\"\n\nYou can mix topics and periods freely!"
      }});
    }

    // ── DETECT ALL INTENTS (multi-intent support) ──────────
    const wantsSummary   = is('summary','overview','report','how much','how many','total','revenue','sales','income','earn','collection','business') || msg.length < 20;
    const wantsItems     = is('item','sell','sold','top','popular','best seller','worst','food','dish','menu','product','selling');
    const wantsGST       = is('gst','tax','cgst','sgst','hsn','filing');
    const wantsPayments  = is('payment','cash','upi','card','mode','collected','paid','online','offline');
    const wantsInventory = is('stock','inventory','available','out of stock','low stock','quantity','reorder','running out','finish');
    const wantsRooms     = is('room','due','pending','guest','checkout','owing','balance','occupied','unpaid');
    const wantsCancel    = is('cancel','cancelled','void','rejected','refused','lost');
    const wantsOrders    = is('order','orders','dine','takeaway','room service','table');
    const wantsHourly    = is('hour','hourly','busiest','rush','peak','slow','time of day','which time');
    const wantsDineIn    = is('dine','dine-in','table','sit');
    const wantsRoomSvc   = is('room service','room order');
    const wantsTakeaway  = is('takeaway','take away','parcel','pickup');

    // Nothing matched → default to full summary
    const nothingSpecific = !wantsItems && !wantsGST && !wantsPayments && !wantsInventory && !wantsRooms && !wantsCancel && !wantsOrders && !wantsHourly;

    // ── HEADER ─────────────────────────────────────────────
    add(`\ud83d\udcc5 ${bold(periodLabel)} \u2014 ${periodStr}`);
    br();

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
           COUNT(*) FILTER (WHERE order_type='dine-in')::int         AS dine_in,
           COUNT(*) FILTER (WHERE order_type='room-service')::int    AS room_svc,
           COUNT(*) FILTER (WHERE order_type='takeaway')::int        AS takeaway,
           COALESCE(SUM(total_amount) FILTER (WHERE payment_status='paid' AND status='completed'),0)::numeric  AS collected,
           COALESCE(SUM(total_amount) FILTER (WHERE status NOT IN ('cancelled')),0)::numeric                   AS gross_sales,
           COALESCE(SUM(tax_amount)   FILTER (WHERE status NOT IN ('cancelled')),0)::numeric                   AS total_tax,
           COALESCE(SUM(total_amount) FILTER (WHERE payment_status='pending' AND status NOT IN ('cancelled','completed')),0)::numeric AS unpaid
         FROM orders WHERE ${tw} created_at::date BETWEEN ${d1} AND ${d2}`, tp);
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
        br();
        add(`\ud83d\udce6 ${bold(total+' orders')}  |  \u2705 ${s.completed} done  |  \u274c ${s.cancelled} cancelled  |  ${rate}% rate`);
        br();
        add(`\ud83e\ude91 Dine-in: ${s.dine_in}  \ud83d\udece Room Svc: ${s.room_svc}  \ud83e\udd61 Takeaway: ${s.takeaway}`);
        if (num(s.new_orders)+num(s.preparing) > 0) add(`\u26a0\ufe0f Live now: ${s.new_orders} new, ${s.preparing} preparing`);
      }
      br();
    }

    // ── TOP / WORST ITEMS ─────────────────────────────────
    if (wantsItems) {
      const lm = (msg.match(/(?:top|worst|bottom|last)\s*(\d+)/) || [])[1];
      const limit = lm ? parseInt(lm) : 10;
      const worst = is('worst','bottom','least','slow','low selling');
      const { tw, tp, off } = qpO([dateFrom, dateTo]);
      const d1=`$${off+1}`,d2=`$${off+2}`;
      tp.push(limit);
      const lp = `$${tp.length}`;
      const r = await query(
        `SELECT oi.item_name,
                SUM(oi.quantity)::int                             AS qty_sold,
                ROUND(SUM(oi.subtotal+oi.tax_amount)::numeric,2) AS revenue,
                COUNT(DISTINCT o.id)::int                        AS in_orders
         FROM order_items oi JOIN orders o ON o.id=oi.order_id
         WHERE ${tw} o.status NOT IN ('cancelled')
           AND o.created_at::date BETWEEN ${d1} AND ${d2}
         GROUP BY oi.item_name ORDER BY revenue ${worst?'ASC':'DESC'} LIMIT ${lp}`, tp);

      add(`\ud83c\udf74 ${bold((worst?'Least':'Top')+' '+limit+' Items')}`);
      if (!r.rows.length) { add('No sales data for this period.'); }
      else {
        const medals = ['\ud83e\udd47','\ud83e\udd48','\ud83e\udd49'];
        r.rows.forEach((item,i) => {
          add(`${worst?'  '+(i+1)+'.':medals[i]||' '+(i+1)+'.'} ${bold(item.item_name)}`);
          add(`   Qty: ${item.qty_sold}  |  Revenue: ${bold(inr(item.revenue))}  |  ${item.in_orders} orders`);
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
         WHERE p.paid_at::date BETWEEN $1 AND $2 ${tw}
         GROUP BY p.payment_mode ORDER BY total DESC`, p);
      const ICONS = {cash:'\ud83d\udcb5',card:'\ud83d\udcb3',upi:'\ud83d\udcf1',room_charge:'\ud83c\udfe8'};
      add(`\ud83d\udcb3 ${bold('Payment Breakdown')}`);
      if (!r.rows.length) { add('No payments recorded for this period.'); }
      else {
        let grand = 0;
        r.rows.forEach(row => {
          const icon = ICONS[row.payment_mode] || '\ud83d\udcb0';
          add(`${icon} ${bold(row.payment_mode.replace(/_/g,' ').toUpperCase())}  \u2192  ${bold(inr(row.total))}  (${row.txns} txns, avg ${inr(row.avg_txn)})`);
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
           AND o.created_at::date BETWEEN ${d1} AND ${d2}
         GROUP BY oi.gst_percent ORDER BY oi.gst_percent`, tp);
      add(`\ud83e\udded ${bold('GST Breakdown')}`);
      if (!r.rows.length) { add('No GST data for this period.'); }
      else {
        let tt=0, ttx=0;
        r.rows.forEach(row => {
          add(`${bold(row.rate+'% slab')}  \u2192  Taxable: ${inr(row.taxable)}  |  CGST: ${inr(row.tax/2)}  |  SGST: ${inr(row.tax/2)}  |  Tax: ${bold(inr(row.tax))}`);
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
           AND created_at::date BETWEEN ${d1} AND ${d2}`, tp);
      const s = r.rows[0];
      add(`\u274c ${bold('Cancellations')}`);
      add(`${bold(s.cancelled+' cancelled orders')}  |  Lost: ${bold(inr(s.lost_revenue))}`);
      add(`\ud83e\ude91 Dine-in: ${s.dine_in}  \ud83d\udece Room Svc: ${s.room_svc}  \ud83e\udd61 Takeaway: ${s.takeaway}`);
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
         FROM orders WHERE ${tw} created_at::date BETWEEN ${d1} AND ${d2}
         GROUP BY hour ORDER BY hour`, tp);
      add(`\u23f0 ${bold('Hourly Breakdown')}`);
      if (!r.rows.length) { add('No data for this period.'); }
      else {
        const maxOrders = Math.max(...r.rows.map(r=>r.orders));
        r.rows.forEach(row => {
          const h = row.hour;
          const label = `${String(h).padStart(2,'0')}:00`;
          const bar = '\u2588'.repeat(Math.round(row.orders/maxOrders*10));
          add(`${label}  ${bar.padEnd(10)}  ${bold(row.orders+' orders')}  ${inr(row.revenue)}`);
        });
        const peakHour = r.rows.reduce((a,b)=>a.orders>b.orders?a:b);
        br();
        add(`\ud83d\udd25 Peak hour: ${bold(String(peakHour.hour).padStart(2,'0')+':00')} with ${peakHour.orders} orders`);
      }
      br();
    }

    // ── INVENTORY ─────────────────────────────────────────
    if (wantsInventory) {
      const p = tid ? [tid] : [];
      const tw = tid ? 'mi.tenant_id=$1 AND' : '';
      const r = await query(
        `SELECT mi.name, mi.stock_quantity, c.name AS category
         FROM menu_items mi LEFT JOIN categories c ON c.id=mi.category_id
         WHERE ${tw} mi.is_available=true ORDER BY mi.stock_quantity ASC`, p);
      const out = r.rows.filter(i => i.stock_quantity === 0);
      const low = r.rows.filter(i => i.stock_quantity > 0 && i.stock_quantity <= 5);
      const ok  = r.rows.filter(i => i.stock_quantity > 5);
      add(`\ud83d\udce6 ${bold('Inventory Status')}`);
      add(`\ud83d\udeab Out of stock: ${bold(out.length)}  |  \u26a0\ufe0f Low (\u22645): ${bold(low.length)}  |  \u2705 OK: ${bold(ok.length)}`);
      if (out.length) { br(); add(bold('\ud83d\udeab Out of Stock:')); out.forEach(i=>add(`   \u2022 ${i.name}${i.category?' ('+i.category+')':''}`)); }
      if (low.length) { br(); add(bold('\u26a0\ufe0f Low Stock:')); low.slice(0,15).forEach(i=>add(`   \u2022 ${i.name} \u2014 ${bold(i.stock_quantity)} left`)); }
      if (!out.length && !low.length) { br(); add('\u2705 All items are well stocked!'); }
      br();
    }

    // ── ROOM DUES ─────────────────────────────────────────
    if (wantsRooms) {
      const p = tid ? [tid] : [];
      const tw = tid ? 'rm.tenant_id=$1 AND' : '';
      const r = await query(
        `SELECT rm.room_number, rm.guest_name, rm.guest_phone,
                rm.status AS room_status,
                COALESCE(SUM(o.total_amount) FILTER (WHERE o.payment_status='pending'),0)::numeric AS food_due
         FROM rooms rm LEFT JOIN orders o ON o.room_id=rm.id AND o.status NOT IN ('cancelled','completed')
         WHERE ${tw} rm.status IN ('occupied','cleaning')
         GROUP BY rm.room_number, rm.guest_name, rm.guest_phone, rm.status
         ORDER BY food_due DESC`, p);
      const withDues = r.rows.filter(row => parseFloat(row.food_due) > 0);
      const clear    = r.rows.filter(row => parseFloat(row.food_due) === 0);
      add(`\ud83c\udfe8 ${bold('Room Status')}  (${r.rows.length} occupied)`);
      if (!r.rows.length) { add('No occupied rooms right now.'); }
      else {
        const tot = withDues.reduce((s,row)=>s+parseFloat(row.food_due),0);
        add(`\u23f3 Rooms with dues: ${bold(withDues.length)}  |  Total pending: ${bold(inr(tot))}`);
        add(`\u2705 Rooms clear: ${bold(clear.length)}`);
        if (withDues.length) {
          br();
          withDues.forEach(row => {
            add(`\ud83d\udeaa ${bold('Room '+row.room_number)} \u2014 ${row.guest_name||'Guest'}${row.guest_phone?'  \ud83d\udcf1 '+row.guest_phone:''}`);
            add(`   Food due: ${bold(inr(row.food_due))}`);
          });
        }
      }
      br();
    }

    // Remove trailing blank line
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
      WHERE o.created_at::date BETWEEN $1 AND $2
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