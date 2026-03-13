const { logger } = require('../utils/logger');

// PostgreSQL error code → human-readable message mapping
const PG_ERROR_MESSAGES = {
  '23505': 'A record with this value already exists.',
  '23503': 'Referenced record not found.',
  '23502': 'A required field is missing.',
  '23514': 'Value violates a database constraint.',
  '42703': 'Invalid field name in query.',
  '22P02': 'Invalid data format.',
  '42P01': 'Database table not found — run migrations.',
  'P0001': 'Database rule violation.',
};

/**
 * Centralized Express error handler.
 * All unhandled errors flow here — never exposes stack traces in production.
 * Maps PostgreSQL errors to user-friendly messages.
 */
const errorHandler = (err, req, res, _next) => {
  let status  = err.status || err.statusCode || 500;
  let message = err.message || 'Internal server error';

  // Map PostgreSQL errors to 422 client errors
  if (err.code && PG_ERROR_MESSAGES[err.code]) {
    status  = status >= 500 ? 422 : status;
    message = PG_ERROR_MESSAGES[err.code];
  }

  // JWT errors
  if (err.name === 'JsonWebTokenError') { status = 401; message = 'Invalid token'; }
  if (err.name === 'TokenExpiredError') { status = 401; message = 'Session expired. Please log in again.'; }

  // Payload too large
  if (err.type === 'entity.too.large') { status = 413; message = 'Request body too large'; }

  // CORS rejection
  if (err.message && err.message.startsWith('CORS:')) { status = 403; message = 'Origin not allowed'; }

  // Structured log (stack only in dev)
  if (status >= 500) {
    logger.error(`[${req.method} ${req.path}] ${message}`, {
      status, tenantId: req.tenantId, userId: req.user?.id, pgCode: err.code,
      ...(process.env.NODE_ENV !== 'production' ? { stack: err.stack } : {}),
    });
  } else {
    logger.warn(`[${req.method} ${req.path}] ${status} ${message}`);
  }

  // Never leak internals in production
  const clientMessage = status < 500
    ? message
    : 'An internal error occurred. Please try again.';

  res.status(status).json({
    success: false,
    error: clientMessage,
    ...(err.details ? { details: err.details } : {}),
  });
};

module.exports = errorHandler;