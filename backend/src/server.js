require('dotenv').config();

const express      = require('express');
const cors         = require('cors');
const helmet       = require('helmet');
const compression  = require('compression');
const morgan       = require('morgan');
const rateLimit    = require('express-rate-limit');
const { testConnection } = require('./config/database');
const { logger }   = require('./utils/logger');
const routes       = require('./routes/index');
const errorHandler = require('./middleware/errorHandler');

const app  = express();
const PORT = process.env.PORT || 4000;

// Trust first proxy (Nginx/ALB/Cloudflare) so rate-limiters see real client IPs
app.set('trust proxy', parseInt(process.env.TRUST_PROXY || '1'));

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      imgSrc: ["'self'", "data:", "blob:"],
      connectSrc: ["'self'"],
      frameSrc: ["'none'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
    },
  },
  crossOriginEmbedderPolicy: false,
  // Additional security headers
  hsts: { maxAge: 31536000, includeSubDomains: true, preload: true },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  noSniff: true,
  xssFilter: true,
}));

// Parse allowed CORS origins (comma-separated in env)
const allowedOrigins = (process.env.FRONTEND_ORIGIN || 'http://localhost:3000')
  .split(',').map(o => o.trim()).filter(Boolean);
app.use(cors({
  origin: (origin, cb) => {
    // Allow requests with no origin (mobile apps, curl, health checks)
    if (!origin) return cb(null, true);
    if (allowedOrigins.includes(origin)) return cb(null, true);
    cb(new Error('CORS: origin not allowed'));
  },
  credentials: true,
  methods: ['GET','POST','PUT','PATCH','DELETE','OPTIONS'],
  allowedHeaders: ['Content-Type','Authorization'],
  maxAge: 86400, // Cache preflight for 24h
}));

app.use(express.json({ limit: '50kb' }));
app.use(express.urlencoded({ extended: false, limit: '50kb' }));
app.use(compression());
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

// Auth-specific strict rate limiter — BEFORE global
app.use('/api/auth/login', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: parseInt(process.env.AUTH_RATE_LIMIT_MAX || '30'),
  message: { success:false, error:'Too many login attempts. Please wait 15 minutes.' },
  standardHeaders: true, legacyHeaders: false,
}));
app.use('/api/super/login', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { success:false, error:'Too many super-admin login attempts.' },
  standardHeaders: true, legacyHeaders: false,
}));

// Public QR order endpoints — stricter limit to prevent order spam
app.use('/api/public', rateLimit({
  windowMs: 60 * 1000,       // 1 minute
  max: parseInt(process.env.QR_RATE_LIMIT_MAX || '60'),
  standardHeaders: true, legacyHeaders: false,
  message: { success:false, error:'Too many requests. Please slow down.' },
}));

// Global rate limiter — generous for polling-heavy hotel POS
// Staff polls orders/badges every 8s across multiple tabs
// 3000 per 15min = ~200/min which handles a busy hotel fine
app.use(rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000'),
  max:      parseInt(process.env.RATE_LIMIT_MAX       || '3000'),
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path === '/health',
  message: { success:false, error:'Too many requests. Please try again shortly.' },
}));

app.get('/health', (_req, res) => res.json({ status:'ok', time:new Date() }));
app.use('/api', routes);
app.use((_req, res) => res.status(404).json({ success:false, error:'Endpoint not found' }));
app.use(errorHandler);

async function start() {
  await testConnection();
  const server = app.listen(PORT, () => logger.info(`🏨 Hotel POS API listening on port ${PORT}`));

  // ── Graceful shutdown ───────────────────────────────────
  function shutdown(signal) {
    logger.info(`${signal} received — shutting down gracefully`);
    server.close(async () => {
      try { await require('./config/database').pool.end(); } catch {}
      logger.info('Server closed');
      process.exit(0);
    });
    // Force exit after 10s if connections hang
    setTimeout(() => { logger.error('Forced shutdown after timeout'); process.exit(1); }, 10000);
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT',  () => shutdown('SIGINT'));
}
start().catch(err => { logger.error('Server startup failed:', err); process.exit(1); });
module.exports = app;