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

const app  = express();
const PORT = process.env.PORT || 4000;

// ── Security Headers ──────────────────────────────────────
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));

// ── CORS ──────────────────────────────────────────────────
app.use(cors({
  origin: process.env.FRONTEND_ORIGIN || 'http://localhost:3000',
  credentials: true,
  methods: ['GET','POST','PUT','PATCH','DELETE','OPTIONS'],
  allowedHeaders: ['Content-Type','Authorization'],
}));

// ── Body Parsing (size-limited to prevent DoS) ────────────
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: false, limit: '100kb' }));

// ── Compression ───────────────────────────────────────────
app.use(compression());

// ── HTTP Logging ──────────────────────────────────────────
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

// ── Global Rate Limiter ───────────────────────────────────
app.use(rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000'),
  max:      parseInt(process.env.RATE_LIMIT_MAX       || '300'),
  standardHeaders: true, legacyHeaders: false,
  message: { success:false, error:'Too many requests, please slow down.' },
}));

// ── Auth-specific strict rate limiter ─────────────────────
app.use('/api/auth/login', rateLimit({
  windowMs: 15 * 60 * 1000,
  max:      parseInt(process.env.AUTH_RATE_LIMIT_MAX || '20'),
  message: { success:false, error:'Too many login attempts.' },
}));

// ── Health check ──────────────────────────────────────────
app.get('/health', (_req, res) => res.json({ status:'ok', time:new Date() }));

// ── API Routes ────────────────────────────────────────────
app.use('/api', routes);

// ── 404 ───────────────────────────────────────────────────
app.use((_req, res) => res.status(404).json({ success:false, error:'Endpoint not found' }));

// ── Global Error Handler ──────────────────────────────────
app.use((err, _req, res, _next) => {
  logger.error(err);
  res.status(err.status || 500).json({ success:false, error: err.message || 'Internal server error' });
});

// ── Start ─────────────────────────────────────────────────
async function start() {
  await testConnection();
  app.listen(PORT, () => logger.info(`🏨 Hotel POS API listening on port ${PORT}`));
}

start().catch(err => {
  logger.error('Server startup failed:', err);
  process.exit(1);
});

module.exports = app;
