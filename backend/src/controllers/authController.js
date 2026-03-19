const bcrypt = require('bcryptjs');
const { query } = require('../config/database');
const { signToken, signSuperToken } = require('../middleware/auth');
const { logger } = require('../utils/logger');
const { encryptSlug } = require('../utils/crypto');
const cache = require('../utils/cache');

async function login(req, res) {
  try {
    const { email, password } = req.body;
    if (!email || !password)
      return res.status(400).json({ success:false, error:'Email and password required' });
    // Try multi-tenant join first; fall back to single-tenant (Supabase)
    let user;
    try {
      const r = await query(
        `SELECT u.id,u.name,u.email,u.password,u.role,u.is_active,u.tenant_id,u.assigned_floor,
                t.name AS tenant_name, t.slug AS tenant_slug, t.is_active AS tenant_active, t.plan,
                t.plan_expires_at, t.feature_rooms, t.feature_orders, t.feature_reports, t.theme
         FROM users u
         JOIN tenants t ON t.id = u.tenant_id
         WHERE LOWER(u.email) = LOWER($1)`, [email]
      );
      user = r.rows[0];
    } catch {
      // No tenants table (Supabase single-tenant)
      const r = await query(
        `SELECT id,name,email,password,role,is_active,tenant_id,assigned_floor,
                'Hotel' AS tenant_name, 'hotel' AS tenant_slug,
                true AS tenant_active, 'basic' AS plan, NULL AS plan_expires_at,
                true AS feature_rooms, true AS feature_orders, true AS feature_reports
         FROM users WHERE LOWER(email) = LOWER($1)`, [email]
      );
      user = r.rows[0];
    }
    const dummy = '$2b$10$YKpZ3J3GQG4F6vY8MXmNROZ9.RfB6gQKG0l7sN1bZkJ1tOBbNhNcq';
    const match = await bcrypt.compare(password, user?.password || dummy);
    if (!user || !match || !user.is_active)
      return res.status(401).json({ success:false, error:'Invalid email or password' });
    if (!user.tenant_active)
      return res.status(403).json({ success:false, error:'Your account has been suspended. Contact your administrator.' });

    // Use sentinel UUID for single-tenant (null tenant_id) so WHERE tenant_id=$1 works
    const effectiveTenantId = user.tenant_id || '00000000-0000-0000-0000-000000000001';
    const token = signToken({ id:user.id, email:user.email, role:user.role, tenant_id:effectiveTenantId });
    logger.info(`Login: ${user.email} (${user.role}) tenant=${effectiveTenantId}`);
    res.json({ success:true, token, user:{
      id:user.id, name:user.name, email:user.email, role:user.role,
      tenant_id:effectiveTenantId,
      tenant_name:user.tenant_name,
      tenant_slug:user.tenant_slug,
      encrypted_slug: encryptSlug(user.tenant_slug),
      assigned_floor:user.assigned_floor,
      plan:user.plan, plan_expires_at:user.plan_expires_at,
      features:{ rooms:user.feature_rooms, orders:user.feature_orders, reports:user.feature_reports },
      theme: user.theme || null,
    }});
  } catch (err) {
    logger.error('Login error:', err);
    res.status(500).json({ success:false, error:'Login failed. Please try again.' });
  }
}

async function superLogin(req, res) {
  try {
    const { email, password } = req.body;
    const r = await query('SELECT * FROM super_admins WHERE LOWER(email)=LOWER($1)', [email]);
    const sa = r.rows[0];
    const dummy = '$2b$10$YKpZ3J3GQG4F6vY8MXmNROZ9.RfB6gQKG0l7sN1bZkJ1tOBbNhNcq';
    const match = await bcrypt.compare(password, sa?.password || dummy);
    if (!sa || !match || !sa.is_active)
      return res.status(401).json({ success:false, error:'Invalid email or password' });
    const token = signSuperToken({ id:sa.id, email:sa.email });
    res.json({ success:true, token, admin:{ id:sa.id, name:sa.name, email:sa.email } });
  } catch (err) {
    logger.error('Super login error:', err);
    res.status(500).json({ success:false, error:'Login failed. Please try again.' });
  }
}

async function getMe(req, res) {
  const slug = req.user.tenant_slug || null;
  // For staff role: fetch their linked staff record id
  let staff_id = req.user.staff_id || null;
  if (!staff_id && req.user.role === 'staff') {
    try {
      const sr = await query('SELECT id FROM staff WHERE user_id=$1 AND tenant_id=$2', [req.user.id, req.user.tenant_id || '00000000-0000-0000-0000-000000000001']);
      staff_id = sr.rows[0]?.id || null;
    } catch { /* column may not exist on older schemas */ }
  }
  res.json({ success:true, user:{
    id:req.user.id, name:req.user.name, email:req.user.email, role:req.user.role,
    tenant_id:req.user.tenant_id, assigned_floor:req.user.assigned_floor,
    tenant_name:req.user.tenant_name,
    tenant_slug: slug,
    encrypted_slug: slug ? encryptSlug(slug) : null,
    plan:req.user.plan, plan_expires_at:req.user.plan_expires_at,
    features:{ rooms:req.user.feature_rooms, orders:req.user.feature_orders, reports:req.user.feature_reports },
    theme: req.user.theme || null,
    staff_id,
  }});
}

async function createUser(req, res) {
  try {
    const { name, email, password, role, assigned_floor } = req.body;
    if (!name?.trim())  return res.status(400).json({ success:false, error:'Name is required' });
    if (!email?.trim()) return res.status(400).json({ success:false, error:'Email is required' });
    if (!password || password.length < 6)
      return res.status(400).json({ success:false, error:'Password must be at least 6 characters' });
    const validRoles = ['admin','manager','cashier','staff'];
    if (role && !validRoles.includes(role))
      return res.status(400).json({ success:false, error:`Role must be one of: ${validRoles.join(', ')}` });
    const exists = await query('SELECT id FROM users WHERE LOWER(email)=$1 AND (tenant_id=$2 OR tenant_id IS NULL)', [email.toLowerCase(), req.tenantId]);
    if (exists.rows.length) return res.status(409).json({ success:false, error:'Email already registered' });
    const hash = await bcrypt.hash(password, 10);
    const { staff_id } = req.body;
    // If linking to a staff record, verify it belongs to this tenant and isn't already linked
    if (staff_id) {
      const sc = await query('SELECT id FROM staff WHERE id=$1 AND tenant_id=$2', [staff_id, req.tenantId]);
      if (!sc.rows.length) return res.status(404).json({ success:false, error:'Staff record not found' });
      const already = await query('SELECT id FROM users WHERE staff_id=$1', [staff_id]);
      if (already.rows.length) return res.status(409).json({ success:false, error:'This staff member already has a login account' });
    }
    const r = await query(
      `INSERT INTO users (name,email,password,role,assigned_floor,tenant_id,is_active,staff_id)
       VALUES ($1,$2,$3,$4,$5,$6,true,$7) RETURNING id,name,email,role,assigned_floor,is_active,staff_id`,
      [name.trim(), email.toLowerCase(), hash, role || 'cashier', assigned_floor||null, req.tenantId, staff_id||null]
    );
    // If linked to staff, update the staff record's user_id too
    if (staff_id && r.rows[0]) {
      await query('UPDATE staff SET user_id=$1, updated_at=NOW() WHERE id=$2 AND tenant_id=$3', [r.rows[0].id, staff_id, req.tenantId]);
    }
    res.status(201).json({ success:true, data:r.rows[0] });
  } catch (err) {
    if (err.code==='23505') return res.status(409).json({ success:false, error:'Email already registered' });
    logger.error('Create user:', err);
    res.status(500).json({ success:false, error:'Failed to create user' });
  }
}

async function updateUser(req, res) {
  try {
    const { name, email, role, password, assigned_floor } = req.body;
    if (password && password.length < 6)
      return res.status(400).json({ success:false, error:'Password must be at least 6 characters' });

    // Validate role if provided
    const validRoles = ['admin','manager','cashier','staff'];
    if (role && !validRoles.includes(role))
      return res.status(400).json({ success:false, error:`Role must be one of: ${validRoles.join(', ')}` });

    // Prevent admin from changing their own role
    if (req.params.id === req.user.id && role && role !== req.user.role)
      return res.status(403).json({ success:false, error:'Cannot change your own role' });

    const sets = ['updated_at=NOW()'];
    const p    = [req.params.id, req.tenantId];
    if (name?.trim())          { p.push(name.trim());           sets.push(`name=$${p.length}`); }
    if (email?.trim())         { p.push(email.toLowerCase());   sets.push(`email=$${p.length}`); }
    if (role)                  { p.push(role);                  sets.push(`role=$${p.length}`); }
    if (assigned_floor !== undefined) { p.push(assigned_floor||null); sets.push(`assigned_floor=$${p.length}`); }
    if (password) {
      const hash = await bcrypt.hash(password, 10);
      p.push(hash); sets.push(`password=$${p.length}`);
    }
    if (sets.length === 1) return res.status(400).json({ success:false, error:'Nothing to update' });
    const r = await query(
      `UPDATE users SET ${sets.join(',')} WHERE id=$1 AND (tenant_id=$2 OR tenant_id IS NULL) RETURNING id,name,email,role,is_active,assigned_floor`,
      p
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'User not found' });
    // Evict cached auth entry so role/password/floor changes are reflected immediately
    await cache.del(`auth:user:${req.params.id}`);
    res.json({ success:true, data:r.rows[0] });
  } catch (err) {
    if (err.code==='23505') return res.status(409).json({ success:false, error:'Email already in use by another account' });
    logger.error('Update user:', err);
    res.status(500).json({ success:false, error:'Failed to update user' });
  }
}

async function listUsers(req, res) {
  try {
    const r = await query(
      'SELECT id,name,email,role,is_active,assigned_floor,created_at FROM users WHERE (tenant_id=$1 OR tenant_id IS NULL) ORDER BY role,name',
      [req.tenantId]
    );
    res.json({ success:true, data:r.rows });
  } catch (err) { res.status(500).json({ success:false, error:'Failed to fetch users' }); }
}

async function toggleUser(req, res) {
  try {
    // Prevent admin from deactivating themselves
    if (req.params.id === req.user.id)
      return res.status(403).json({ success:false, error:'Cannot deactivate your own account' });
    const r = await query(
      'UPDATE users SET is_active=NOT is_active,updated_at=NOW() WHERE id=$1 AND (tenant_id=$2 OR tenant_id IS NULL) RETURNING id,name,is_active',
      [req.params.id, req.tenantId]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'User not found' });
    // Evict cached auth entry so the change takes effect immediately (within 5 min otherwise)
    await cache.del(`auth:user:${req.params.id}`);
    res.json({ success:true, data:r.rows[0] });
  } catch (err) { res.status(500).json({ success:false, error:'Failed to toggle user' }); }
}

module.exports = { login, superLogin, getMe, createUser, updateUser, listUsers, toggleUser };