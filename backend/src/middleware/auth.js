const jwt  = require('jsonwebtoken');
const { query } = require('../config/database');
const { logger } = require('../utils/logger');
const cache = require('../utils/cache');

const JWT_SECRET  = process.env.JWT_SECRET;
const JWT_EXPIRES = process.env.JWT_EXPIRES || '8h';

if (!JWT_SECRET) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('FATAL: JWT_SECRET environment variable is not set. Refusing to start in production without it.');
  }
  // Dev-only warning
  console.warn('[AUTH] WARNING: JWT_SECRET not set — using insecure dev fallback. Set JWT_SECRET in .env before production deployment.');
}

const _JWT_SECRET = JWT_SECRET || 'dev_secret_CHANGE_IN_PROD_DO_NOT_USE';

function signToken(payload) {
  return jwt.sign(payload, _JWT_SECRET, { expiresIn: JWT_EXPIRES, issuer: 'hotel-pos' });
}
function signSuperToken(payload) {
  return jwt.sign({ ...payload, _super:true }, _JWT_SECRET, { expiresIn:'12h', issuer:'hotel-pos-super' });
}

async function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer '))
    return res.status(401).json({ success:false, error:'Authorization header missing' });
  const token = header.slice(7);
  let decoded;
  try {
    decoded = jwt.verify(token, _JWT_SECRET, { issuer:'hotel-pos', algorithms:['HS256'] });
  } catch (err) {
    return res.status(401).json({ success:false, error: err.name==='TokenExpiredError' ? 'Session expired. Please log in again.' : 'Invalid token' });
  }
  try {
    // ── Check cache first (avoids DB hit on every request) ──
    const cacheKey = `auth:user:${decoded.id}`;
    let user = await cache.get(cacheKey);

    if (!user) {
      // Try with tenants JOIN first (multi-tenant); fall back to users-only (Supabase single-tenant)
      try {
        const r = await query(
          `SELECT u.id, u.name, u.email, u.role, u.is_active, u.tenant_id,
                  t.is_active AS tenant_active, t.plan, t.plan_expires_at,
                  t.feature_rooms, t.feature_orders, t.feature_reports,
                  t.theme, t.slug AS tenant_slug, t.name AS tenant_name
           FROM users u JOIN tenants t ON t.id = u.tenant_id
           WHERE u.id = $1`, [decoded.id]
        );
        user = r.rows[0];
      } catch {
        // tenants table doesn't exist (Supabase single-tenant) — query users directly
        const r = await query(
          `SELECT id, name, email, role, is_active, tenant_id,
                  true AS tenant_active, 'basic' AS plan, NULL AS plan_expires_at,
                  true AS feature_rooms, true AS feature_orders, true AS feature_reports
           FROM users WHERE id = $1`, [decoded.id]
        );
        user = r.rows[0];
      }
      // Cache for 5 minutes
      if (user) await cache.set(cacheKey, user, 300);
    }
    if (!user || !user.is_active)
      return res.status(401).json({ success:false, error:'Account not found or disabled' });
    if (!user.tenant_active)
      return res.status(403).json({ success:false, error:'Account suspended. Contact support.' });
    req.user     = user;
    // Supabase single-tenant: if tenant_id is null, use a fixed sentinel so
    // WHERE tenant_id=$1 still works (all rows share the same null-safe value).
    // In production multi-tenant this should never be null.
    if (!user.tenant_id) {
      logger.warn(`[AUTH] User ${user.id} has no tenant_id — using sentinel. Check DB setup.`);
    }
    req.tenantId = user.tenant_id || '00000000-0000-0000-0000-000000000001';
    req.user.feature_rooms   = user.feature_rooms;
    req.user.feature_orders  = user.feature_orders;
    req.user.feature_reports = user.feature_reports;
    req.user.theme           = user.theme || null;
    next();
  } catch (err) {
    logger.error('Auth middleware DB error:', err);
    res.status(500).json({ success:false, error:'Authentication error' });
  }
}

async function requireSuperAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer '))
    return res.status(401).json({ success:false, error:'Authorization required' });
  const token = header.slice(7);
  let decoded;
  try {
    decoded = jwt.verify(token, _JWT_SECRET, { issuer:'hotel-pos-super', algorithms:['HS256'] });
  } catch {
    return res.status(401).json({ success:false, error:'Invalid or expired token' });
  }
  try {
    const r = await query('SELECT id,name,email,is_active FROM super_admins WHERE id=$1', [decoded.id]);
    const sa = r.rows[0];
    if (!sa || !sa.is_active)
      return res.status(401).json({ success:false, error:'Super-admin not found or disabled' });
    req.superAdmin = sa;
    next();
  } catch (err) {
    logger.error('Super auth error:', err);
    res.status(500).json({ success:false, error:'Authentication error' });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ success:false, error:'Not authenticated' });
    if (!roles.includes(req.user.role))
      return res.status(403).json({ success:false, error:`Access denied. Required: ${roles.join(', ')}` });
    next();
  };
}

module.exports = { signToken, signSuperToken, requireAuth, requireSuperAuth, requireRole };