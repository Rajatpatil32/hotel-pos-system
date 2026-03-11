const bcrypt = require('bcryptjs');
const { query, withTransaction } = require('../config/database');
const { logger } = require('../utils/logger');

// ── Platform Stats (Dashboard) ─────────────────────────────
async function platformStats(req, res) {
  try {
    const [tenants, plans, orders30, rev30, recent] = await Promise.all([
      query(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE is_active=true)::int AS active FROM tenants`),
      query(`SELECT plan, COUNT(*)::int AS cnt FROM tenants GROUP BY plan`),
      query(`SELECT COUNT(*)::int AS cnt FROM orders WHERE created_at > NOW()-INTERVAL '30 days'`),
      query(`SELECT COALESCE(SUM(o.total_amount),0)::numeric AS rev FROM orders o WHERE o.created_at > NOW()-INTERVAL '30 days' AND o.payment_status='paid'`),
      query(`
        SELECT t.id, t.name, t.slug, t.plan, t.is_active, t.created_at,
          (SELECT COUNT(*)::int FROM orders WHERE tenant_id=t.id AND (created_at AT TIME ZONE 'Asia/Kolkata')::date=CURRENT_DATE) AS orders_today
        FROM tenants t ORDER BY t.created_at DESC LIMIT 10`),
    ]);

    const planMap = {};
    plans.rows.forEach(r => { planMap[r.plan] = r.cnt; });

    // Monthly Recurring Revenue estimate
    const mrr = await query(`
      SELECT COALESCE(
  SUM(
    amount / GREATEST(
      (period_to::date - period_from::date) / 30.0,
      1
    )
  ),
0)::numeric AS mrr
FROM billing_records
WHERE status = 'paid'
AND period_to >= CURRENT_DATE`);

    res.json({ success:true, data:{
      total_tenants:   tenants.rows[0].total,
      active_tenants:  tenants.rows[0].active,
      plans:           planMap,
      orders_30d:      orders30.rows[0].cnt,
      revenue_30d:     +parseFloat(rev30.rows[0].rev).toFixed(2),
      mrr:             +parseFloat(mrr.rows[0].mrr).toFixed(2),
      recent_tenants:  recent.rows,
    }});
  } catch (err) {
    logger.error('Platform stats:', err);
    res.status(500).json({ success:false, error:'Failed to load stats' });
  }
}

// ── List Tenants ───────────────────────────────────────────
async function listTenants(req, res) {
  try {
    const r = await query(`
      SELECT t.*,
        (SELECT COUNT(*)::int FROM users     WHERE tenant_id=t.id AND is_active=true) AS user_count,
        (SELECT COUNT(*)::int FROM orders    WHERE tenant_id=t.id) AS total_orders,
        (SELECT COUNT(*)::int FROM orders    WHERE tenant_id=t.id AND created_at > NOW()-INTERVAL '30 days') AS orders_30d,
        (SELECT COUNT(*)::int FROM rooms     WHERE tenant_id=t.id AND status='occupied') AS occupied_rooms,
        (SELECT MAX(created_at)FROM orders   WHERE tenant_id=t.id) AS last_order_at
      FROM tenants t ORDER BY t.created_at DESC`);
    res.json({ success:true, data:r.rows });
  } catch (err) {
    res.status(500).json({ success:false, error:'Failed to load tenants' });
  }
}

// ── Get Single Tenant ──────────────────────────────────────
async function getTenant(req, res) {
  try {
    const { id } = req.params;
    const r = await query(`
      SELECT t.*,
        (SELECT COUNT(*)::int FROM users      WHERE tenant_id=t.id AND is_active=true) AS user_count,
        (SELECT COUNT(*)::int FROM orders     WHERE tenant_id=t.id) AS total_orders,
        (SELECT COUNT(*)::int FROM orders     WHERE tenant_id=t.id AND created_at > NOW()-INTERVAL '30 days') AS orders_30d,
        (SELECT COALESCE(SUM(total_amount),0) FROM orders WHERE tenant_id=t.id AND payment_status='paid' AND status='completed')::numeric AS total_revenue,
        (SELECT COUNT(*)::int FROM rooms      WHERE tenant_id=t.id) AS room_count,
        (SELECT COUNT(*)::int FROM rooms      WHERE tenant_id=t.id AND status='occupied') AS occupied_rooms,
        (SELECT COUNT(*)::int FROM menu_items WHERE tenant_id=t.id AND is_available=true) AS menu_items
      FROM tenants t WHERE t.id=$1`, [id]);
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Tenant not found' });
    res.json({ success:true, data:r.rows[0] });
  } catch (err) {
    res.status(500).json({ success:false, error:'Failed to load tenant' });
  }
}

// ── Create Tenant + first admin user ──────────────────────
async function createTenant(req, res) {
  try {
    const {
      name, slug, email, phone='', address='', gst_no='',
      plan='starter', plan_expires_at=null,
      feature_rooms=true, feature_orders=true, feature_reports=true,
      admin_name, admin_email, admin_password,
    } = req.body;

    if (!name?.trim()) return res.status(422).json({ success:false, error:'Hotel name required' });
    if (!slug?.trim()) return res.status(422).json({ success:false, error:'Slug required' });
    if (!admin_name?.trim()) return res.status(422).json({ success:false, error:'Admin name required' });
    if (!admin_email?.trim()) return res.status(422).json({ success:false, error:'Admin email required' });
    if (!admin_password || admin_password.length < 6)
      return res.status(422).json({ success:false, error:'Admin password must be at least 6 characters' });

    const cleanSlug = slug.toLowerCase().replace(/[^a-z0-9-]/g,'');
    const existing = await query('SELECT id FROM tenants WHERE slug=$1', [cleanSlug]);
    if (existing.rows.length) return res.status(409).json({ success:false, error:'Slug already taken' });

    const hash = await bcrypt.hash(admin_password, 10);
    let tenantId;
    await withTransaction(async (client) => {
      const tr = await client.query(
        `INSERT INTO tenants (name,slug,email,phone,address,gst_no,plan,plan_expires_at,
           feature_rooms,feature_orders,feature_reports)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
        [name.trim(),cleanSlug,email.toLowerCase(),phone,address,gst_no,plan,plan_expires_at,
         feature_rooms,feature_orders,feature_reports]
      );
      tenantId = tr.rows[0].id;
      await client.query(
        `INSERT INTO users (name,email,password,role,tenant_id,is_active)
         VALUES ($1,$2,$3,'admin',$4,true)`,
        [admin_name.trim(), admin_email.toLowerCase(), hash, tenantId]
      );
    });
    const t = await query('SELECT * FROM tenants WHERE id=$1',[tenantId]);
    res.status(201).json({ success:true, data:t.rows[0] });
  } catch (err) {
    if (err.code==='23505') return res.status(409).json({ success:false, error:'Email or slug already taken' });
    logger.error('Create tenant:', err);
    res.status(500).json({ success:false, error:err.message||'Failed to create tenant' });
  }
}

// ── Update Tenant ──────────────────────────────────────────
async function updateTenant(req, res) {
  try {
    const { id } = req.params;
    const {
      name, email, phone, address, gst_no, plan, plan_expires_at,
      feature_rooms, feature_orders, feature_reports,
      theme,
    } = req.body;

    const sets = ['updated_at=NOW()'];
    const p    = [id];
    const push = (expr, val) => { p.push(val); sets.push(`${expr}=$${p.length}`); };

    if (name        !== undefined) push('name', name);
    if (email       !== undefined) push('email', email.toLowerCase());
    if (phone       !== undefined) push('phone', phone);
    if (address     !== undefined) push('address', address);
    if (gst_no      !== undefined) push('gst_no', gst_no);
    if (plan        !== undefined) push('plan', plan);
    if (plan_expires_at !== undefined) push('plan_expires_at', plan_expires_at);
    if (feature_rooms   !== undefined) push('feature_rooms', feature_rooms);
    if (feature_orders  !== undefined) push('feature_orders', feature_orders);
    if (feature_reports !== undefined) push('feature_reports', feature_reports);
    if (theme           !== undefined) push('theme', JSON.stringify(theme));

    const r = await query(
      `UPDATE tenants SET ${sets.join(',')} WHERE id=$1 RETURNING *`, p
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Tenant not found' });
    res.json({ success:true, data:r.rows[0] });
  } catch (err) {
    logger.error('Update tenant:', err);
    res.status(500).json({ success:false, error:'Failed to update tenant' });
  }
}

// ── Toggle Tenant active/suspended ────────────────────────
async function toggleTenant(req, res) {
  try {
    const { id } = req.params;
    const { suspended_reason='' } = req.body;
    const curr = await query('SELECT is_active FROM tenants WHERE id=$1', [id]);
    if (!curr.rows.length) return res.status(404).json({ success:false, error:'Tenant not found' });
    const newActive = !curr.rows[0].is_active;
    const r = await query(
      'UPDATE tenants SET is_active=$1, suspended_reason=$2, updated_at=NOW() WHERE id=$3 RETURNING *',
      [newActive, newActive ? null : suspended_reason, id]
    );
    res.json({ success:true, data:r.rows[0] });
  } catch (err) {
    res.status(500).json({ success:false, error:'Failed to toggle tenant' });
  }
}

// ── List Tenant Users ──────────────────────────────────────
async function listTenantUsers(req, res) {
  try {
    const r = await query(
      'SELECT id,name,email,role,is_active,assigned_floor,created_at FROM users WHERE tenant_id=$1 ORDER BY role,name',
      [req.params.id]
    );
    res.json({ success:true, data:r.rows });
  } catch (err) {
    res.status(500).json({ success:false, error:'Failed to load users' });
  }
}

// ── Create Tenant User ─────────────────────────────────────
async function createTenantUser(req, res) {
  try {
    const { name, email, role='cashier', password } = req.body;
    if (!name?.trim())  return res.status(422).json({ success:false, error:'Name required' });
    if (!email?.trim()) return res.status(422).json({ success:false, error:'Email required' });
    if (!password || password.length < 6) return res.status(422).json({ success:false, error:'Password must be at least 6 characters' });

    const hash = await bcrypt.hash(password, 10);
    const r = await query(
      'INSERT INTO users (name,email,password,role,tenant_id,is_active) VALUES ($1,$2,$3,$4,$5,true) RETURNING id,name,email,role,is_active',
      [name.trim(), email.toLowerCase(), hash, role, req.params.id]
    );
    res.status(201).json({ success:true, data:r.rows[0] });
  } catch (err) {
    if (err.code==='23505') return res.status(409).json({ success:false, error:'Email already in use' });
    res.status(500).json({ success:false, error:'Failed to create user' });
  }
}

// ── Update Tenant User ─────────────────────────────────────
async function updateTenantUser(req, res) {
  try {
    const { name, email, role, password, is_active } = req.body;
    const sets = ['updated_at=NOW()'];
    const p    = [req.params.uid, req.params.id];

    if (name      !== undefined) { p.push(name.trim());         sets.push(`name=$${p.length}`); }
    if (email     !== undefined) { p.push(email.toLowerCase()); sets.push(`email=$${p.length}`); }
    if (role      !== undefined) { p.push(role);                sets.push(`role=$${p.length}`); }
    if (is_active !== undefined) { p.push(is_active);           sets.push(`is_active=$${p.length}`); }
    if (password) {
      const hash = await bcrypt.hash(password, 10);
      p.push(hash); sets.push(`password=$${p.length}`);
    }

    if (sets.length === 1) return res.status(400).json({ success:false, error:'Nothing to update' });
    const r = await query(
      `UPDATE users SET ${sets.join(',')} WHERE id=$1 AND tenant_id=$2 RETURNING id,name,email,role,is_active,created_at`,
      p
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'User not found' });
    res.json({ success:true, data:r.rows[0] });
  } catch (err) {
    if (err.code==='23505') return res.status(409).json({ success:false, error:'Email already taken' });
    res.status(500).json({ success:false, error:'Failed to update user' });
  }
}

// ── Billing Records ────────────────────────────────────────
async function listBilling(req, res) {
  try {
    const { tenant_id } = req.query;
    let sql = `SELECT b.*, t.name AS tenant_name FROM billing_records b JOIN tenants t ON t.id=b.tenant_id`;
    const p = [];
    if (tenant_id) { p.push(tenant_id); sql += ` WHERE b.tenant_id=$1`; }
    sql += ' ORDER BY b.created_at DESC';
    const r = await query(sql, p);
    res.json({ success:true, data:r.rows });
  } catch (err) {
    res.status(500).json({ success:false, error:'Failed to load billing' });
  }
}

async function addBillingRecord(req, res) {
  try {
    const { tenant_id, amount, plan, period_from, period_to, status='paid', payment_ref='', notes='' } = req.body;
    if (!tenant_id || !amount || !plan || !period_from || !period_to)
      return res.status(422).json({ success:false, error:'tenant_id, amount, plan, period_from, period_to required' });

    const r = await query(
      `INSERT INTO billing_records (tenant_id,amount,plan,period_from,period_to,status,payment_ref,notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [tenant_id, amount, plan, period_from, period_to, status, payment_ref, notes]
    );
    // Optionally update tenant plan expiry
    if (status === 'paid') {
      await query('UPDATE tenants SET plan=$1, plan_expires_at=$2, updated_at=NOW() WHERE id=$3',
        [plan, period_to, tenant_id]);
    }
    res.status(201).json({ success:true, data:r.rows[0] });
  } catch (err) {
    res.status(500).json({ success:false, error:'Failed to add billing record' });
  }
}

async function updateBillingRecord(req, res) {
  try {
    const { amount, plan, period_from, period_to, status, payment_ref, notes } = req.body;
    const r = await query(
      `UPDATE billing_records SET
         amount=COALESCE($1,amount), plan=COALESCE($2,plan),
         period_from=COALESCE($3,period_from), period_to=COALESCE($4,period_to),
         status=COALESCE($5,status), payment_ref=COALESCE($6,payment_ref),
         notes=COALESCE($7,notes)
       WHERE id=$8 RETURNING *`,
      [amount, plan, period_from, period_to, status, payment_ref, notes, req.params.id]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Record not found' });
    res.json({ success:true, data:r.rows[0] });
  } catch (err) {
    res.status(500).json({ success:false, error:'Failed to update billing record' });
  }
}

module.exports = {
  platformStats,
  listTenants, getTenant, createTenant, updateTenant, toggleTenant,
  listTenantUsers, createTenantUser, updateTenantUser,
  listBilling, addBillingRecord, updateBillingRecord,
};