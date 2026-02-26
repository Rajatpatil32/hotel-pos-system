const bcrypt = require('bcryptjs');
const { query } = require('../config/database');
const { logger } = require('../utils/logger');

// ── Tenants ────────────────────────────────────────────────
async function listTenants(req, res) {
  try {
    const r = await query(`
      SELECT t.*,
        (SELECT COUNT(*)::int FROM users WHERE tenant_id=t.id) AS user_count,
        (SELECT COUNT(*)::int FROM orders WHERE tenant_id=t.id) AS total_orders,
        (SELECT COUNT(*)::int FROM orders WHERE tenant_id=t.id
          AND created_at > NOW()-INTERVAL '30 days') AS orders_30d,
        (SELECT COUNT(*)::int FROM rooms WHERE tenant_id=t.id AND status='occupied') AS occupied_rooms,
        (SELECT MAX(created_at) FROM orders WHERE tenant_id=t.id) AS last_order_at
      FROM tenants t ORDER BY t.created_at DESC`);
    res.json({ success:true, data:r.rows });
  } catch(e) { logger.error('listTenants:',e); res.status(500).json({ success:false, error:'Failed' }); }
}

async function getTenant(req, res) {
  try {
    const r = await query(`
      SELECT t.*,
        (SELECT COUNT(*)::int FROM users WHERE tenant_id=t.id) AS user_count,
        (SELECT COUNT(*)::int FROM orders WHERE tenant_id=t.id) AS total_orders,
        (SELECT COALESCE(SUM(total_amount),0)::float FROM orders WHERE tenant_id=t.id AND status='completed') AS total_revenue,
        (SELECT COUNT(*)::int FROM orders WHERE tenant_id=t.id AND created_at > NOW()-INTERVAL '30 days') AS orders_30d,
        (SELECT COUNT(*)::int FROM rooms WHERE tenant_id=t.id) AS room_count,
        (SELECT COUNT(*)::int FROM rooms WHERE tenant_id=t.id AND status='occupied') AS occupied_rooms,
        (SELECT COUNT(*)::int FROM menu_items WHERE tenant_id=t.id AND is_available=true) AS menu_items
      FROM tenants t WHERE t.id=$1`, [req.params.id]);
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Tenant not found' });
    res.json({ success:true, data:r.rows[0] });
  } catch(e) { res.status(500).json({ success:false, error:'Failed' }); }
}

async function createTenant(req, res) {
  try {
    const { name, slug, email, phone, address, gst_no, plan='starter',
            feature_rooms=true, feature_orders=true, feature_reports=true,
            plan_expires_at,
            // First admin user
            admin_name, admin_email, admin_password } = req.body;

    if (!name || !slug || !email || !admin_name || !admin_email || !admin_password)
      return res.status(400).json({ success:false, error:'name, slug, email, admin_name, admin_email, admin_password required' });

    // Check slug uniqueness
    const exists = await query('SELECT id FROM tenants WHERE slug=$1', [slug]);
    if (exists.rows.length) return res.status(409).json({ success:false, error:'Slug already taken' });

    // Create tenant
    const t = await query(
      `INSERT INTO tenants (name,slug,email,phone,address,gst_no,plan,feature_rooms,feature_orders,feature_reports,plan_expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [name.trim(),slug.toLowerCase().trim(),email,phone||null,address||null,gst_no||null,
       plan,feature_rooms,feature_orders,feature_reports,plan_expires_at||null]
    );
    const tenant = t.rows[0];

    // Create first admin user for this tenant
    const hash = await bcrypt.hash(admin_password, 10);
    await query(
      `INSERT INTO users (name,email,password,role,tenant_id) VALUES ($1,$2,$3,'admin',$4)`,
      [admin_name.trim(), admin_email.toLowerCase(), hash, tenant.id]
    );

    logger.info(`New tenant created: ${name} (${slug}) by superadmin ${req.superAdmin.email}`);
    res.status(201).json({ success:true, data:tenant });
  } catch(e) {
    logger.error('createTenant:',e);
    if (e.code==='23505') return res.status(409).json({ success:false, error:'Email or slug already exists' });
    res.status(500).json({ success:false, error:'Failed to create tenant' });
  }
}

async function updateTenant(req, res) {
  try {
    const { name,email,phone,address,gst_no,plan,plan_expires_at,
            feature_rooms,feature_orders,feature_reports,is_active,suspended_reason } = req.body;
    const r = await query(
      `UPDATE tenants SET
        name=COALESCE($1,name), email=COALESCE($2,email), phone=COALESCE($3,phone),
        address=COALESCE($4,address), gst_no=COALESCE($5,gst_no),
        plan=COALESCE($6,plan), plan_expires_at=COALESCE($7,plan_expires_at),
        feature_rooms=COALESCE($8,feature_rooms), feature_orders=COALESCE($9,feature_orders),
        feature_reports=COALESCE($10,feature_reports), is_active=COALESCE($11,is_active),
        suspended_reason=COALESCE($12,suspended_reason), updated_at=NOW()
       WHERE id=$13 RETURNING *`,
      [name,email,phone,address,gst_no,plan,plan_expires_at,
       feature_rooms,feature_orders,feature_reports,is_active,suspended_reason,req.params.id]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Tenant not found' });
    res.json({ success:true, data:r.rows[0] });
  } catch(e) { res.status(500).json({ success:false, error:'Failed to update tenant' }); }
}

async function toggleTenant(req, res) {
  try {
    const r = await query(
      `UPDATE tenants SET is_active=NOT is_active, updated_at=NOW() WHERE id=$1
       RETURNING id,name,is_active`, [req.params.id]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Not found' });
    const t = r.rows[0];
    logger.info(`Tenant ${t.name} ${t.is_active?'activated':'suspended'} by superadmin`);
    res.json({ success:true, data:t });
  } catch(e) { res.status(500).json({ success:false, error:'Failed' }); }
}

// ── Billing Records ────────────────────────────────────────
async function listBilling(req, res) {
  try {
    const { tenant_id } = req.query;
    let sql = `SELECT b.*, t.name AS tenant_name FROM billing_records b
               JOIN tenants t ON t.id=b.tenant_id WHERE 1=1`;
    const p = [];
    if (tenant_id) { p.push(tenant_id); sql += ` AND b.tenant_id=$${p.length}`; }
    sql += ` ORDER BY b.created_at DESC LIMIT 200`;
    const r = await query(sql, p);
    res.json({ success:true, data:r.rows });
  } catch(e) { res.status(500).json({ success:false, error:'Failed to fetch billing' }); }
}

async function addBillingRecord(req, res) {
  try {
    const { tenant_id,amount,plan,period_from,period_to,status='paid',payment_ref,notes } = req.body;
    const r = await query(
      `INSERT INTO billing_records (tenant_id,amount,plan,period_from,period_to,status,payment_ref,notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [tenant_id,amount,plan,period_from,period_to,status,payment_ref||null,notes||null]
    );
    // Also update tenant plan expiry
    if (period_to) await query('UPDATE tenants SET plan_expires_at=$1 WHERE id=$2', [period_to, tenant_id]);
    res.status(201).json({ success:true, data:r.rows[0] });
  } catch(e) { res.status(500).json({ success:false, error:'Failed to add billing record' }); }
}

// ── Platform Stats ─────────────────────────────────────────
async function platformStats(req, res) {
  try {
    const stats = await query(`
      SELECT
        (SELECT COUNT(*)::int FROM tenants)                             AS total_tenants,
        (SELECT COUNT(*)::int FROM tenants WHERE is_active=true)        AS active_tenants,
        (SELECT COUNT(*)::int FROM tenants WHERE plan='starter')        AS plan_starter,
        (SELECT COUNT(*)::int FROM tenants WHERE plan='professional')   AS plan_professional,
        (SELECT COUNT(*)::int FROM tenants WHERE plan='enterprise')     AS plan_enterprise,
        (SELECT COUNT(*)::int FROM orders WHERE created_at > NOW()-INTERVAL '30 days') AS orders_30d,
        (SELECT COALESCE(SUM(total_amount),0)::float FROM orders WHERE status='completed'
          AND created_at > NOW()-INTERVAL '30 days')                   AS revenue_30d,
        (SELECT COALESCE(SUM(amount),0)::float FROM billing_records WHERE status='paid'
          AND created_at > NOW()-INTERVAL '30 days')                   AS mrr
    `);
    const recent = await query(`
      SELECT t.id, t.name, t.plan, t.is_active, t.created_at,
        COUNT(o.id)::int AS orders_today
      FROM tenants t
      LEFT JOIN orders o ON o.tenant_id=t.id AND o.created_at::date=CURRENT_DATE
      GROUP BY t.id ORDER BY t.created_at DESC LIMIT 10`);
    res.json({ success:true, data:{ stats:stats.rows[0], recent_tenants:recent.rows } });
  } catch(e) { logger.error('platformStats:',e); res.status(500).json({ success:false, error:'Failed' }); }
}

// ── Tenant Users Management ────────────────────────────────
async function listTenantUsers(req, res) {
  try {
    const r = await query(
      'SELECT id,name,email,role,is_active,created_at FROM users WHERE tenant_id=$1 ORDER BY role,name',
      [req.params.id]
    );
    res.json({ success:true, data:r.rows });
  } catch(e) { res.status(500).json({ success:false, error:'Failed' }); }
}

async function createTenantUser(req, res) {
  try {
    const { name,email,password,role } = req.body;
    const hash = await bcrypt.hash(password, 10);
    const r = await query(
      `INSERT INTO users (name,email,password,role,tenant_id) VALUES ($1,$2,$3,$4,$5) RETURNING id,name,email,role`,
      [name.trim(),email.toLowerCase(),hash,role,req.params.id]
    );
    res.status(201).json({ success:true, data:r.rows[0] });
  } catch(e) {
    if (e.code==='23505') return res.status(409).json({ success:false, error:'Email already exists' });
    res.status(500).json({ success:false, error:'Failed to create user' });
  }
}

module.exports = {
  listTenants, getTenant, createTenant, updateTenant, toggleTenant,
  listBilling, addBillingRecord, platformStats,
  listTenantUsers, createTenantUser,
};