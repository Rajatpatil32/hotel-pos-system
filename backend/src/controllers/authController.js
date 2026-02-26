const bcrypt = require('bcryptjs');
const { query } = require('../config/database');
const { signToken, signSuperToken } = require('../middleware/auth');
const { logger } = require('../utils/logger');

// ── Hotel user login ───────────────────────────────────────
async function login(req, res) {
  try {
    const { email, password } = req.body;
    const r = await query(
      `SELECT u.id,u.name,u.email,u.password,u.role,u.is_active,u.tenant_id,
              t.name AS tenant_name, t.is_active AS tenant_active,
              t.feature_rooms, t.feature_orders, t.feature_reports, t.plan
       FROM users u JOIN tenants t ON t.id=u.tenant_id WHERE u.email=$1`, [email]
    );
    const dummy = '$2b$10$invalidhashXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX';
    const user  = r.rows[0];
    const match = await bcrypt.compare(password, user?.password || dummy);
    if (!user || !match || !user.is_active)
      return res.status(401).json({ success:false, error:'Invalid email or password' });
    if (!user.tenant_active)
      return res.status(403).json({ success:false, error:'Account suspended. Contact support.' });

    const token = signToken({ id:user.id, email:user.email, role:user.role, tenant_id:user.tenant_id });
    logger.info(`Login: ${user.email} (${user.role}) tenant=${user.tenant_id}`);
    res.json({ success:true, token, user:{
      id:user.id, name:user.name, email:user.email, role:user.role,
      tenant_id:user.tenant_id, tenant_name:user.tenant_name,
      features:{ rooms:user.feature_rooms, orders:user.feature_orders, reports:user.feature_reports },
      plan:user.plan,
    }});
  } catch (err) {
    logger.error('Login error:', err);
    res.status(500).json({ success:false, error:'Login failed' });
  }
}

// ── Super-admin login ──────────────────────────────────────
async function superLogin(req, res) {
  try {
    const { email, password } = req.body;
    const r = await query('SELECT * FROM super_admins WHERE email=$1', [email]);
    const sa = r.rows[0];
    const dummy = '$2b$10$invalidhashXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX';
    const match = await bcrypt.compare(password, sa?.password || dummy);
    if (!sa || !sa.is_active)
      return res.status(401).json({ success:false, error:'Invalid credentials' });
    const token = signSuperToken({ id:sa.id, email:sa.email });
    res.json({ success:true, token, admin:{ id:sa.id, name:sa.name, email:sa.email } });
  } catch (err) {
    logger.error('Super login error:', err);
    res.status(500).json({ success:false, error:'Login failed' });
  }
}

async function getMe(req, res) {
  res.json({ success:true, user:{
    id:req.user.id, name:req.user.name, email:req.user.email, role:req.user.role,
    tenant_id:req.user.tenant_id,
    features:{ rooms:req.user.feature_rooms, orders:req.user.feature_orders, reports:req.user.feature_reports },
    plan:req.user.plan,
  }});
}

// Users are scoped to tenant
async function createUser(req, res) {
  try {
    const { name, email, password, role } = req.body;
    const exists = await query('SELECT id FROM users WHERE email=$1',[email]);
    if (exists.rows.length) return res.status(409).json({ success:false, error:'Email already registered' });
    const hash = await bcrypt.hash(password, 10);
    const r = await query(
      `INSERT INTO users (name,email,password,role,tenant_id) VALUES ($1,$2,$3,$4,$5) RETURNING id,name,email,role`,
      [name.trim(), email, hash, role, req.tenantId]
    );
    res.status(201).json({ success:true, data:r.rows[0] });
  } catch (err) {
    logger.error('Create user:', err);
    res.status(500).json({ success:false, error:'Failed to create user' });
  }
}

async function listUsers(req, res) {
  try {
    const r = await query(
      'SELECT id,name,email,role,is_active,created_at FROM users WHERE tenant_id=$1 ORDER BY created_at DESC',
      [req.tenantId]
    );
    res.json({ success:true, data:r.rows });
  } catch (err) { res.status(500).json({ success:false, error:'Failed to fetch users' }); }
}

async function toggleUser(req, res) {
  try {
    const r = await query(
      'UPDATE users SET is_active=NOT is_active WHERE id=$1 AND tenant_id=$2 RETURNING id,name,is_active',
      [req.params.id, req.tenantId]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'User not found' });
    res.json({ success:true, data:r.rows[0] });
  } catch (err) { res.status(500).json({ success:false, error:'Failed to update user' }); }
}

module.exports = { login, superLogin, getMe, createUser, listUsers, toggleUser };