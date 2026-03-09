const { logger } = require('../utils/logger');

/**
 * Centralized error handler.
 * All errors flow through here — never expose stack traces in production.
 */
const errorHandler = (err, req, res, _next) => {
  const status = err.status || err.statusCode || 500;

  // Structured log with request context
  logger.error(`[${req.method} ${req.path}] ${err.message}`, {
    status,
    tenantId: req.tenantId,
    userId: req.user?.id,
    ...(process.env.NODE_ENV !== 'production' ? { stack: err.stack } : {}),
  });

  // Never leak internal details to clients in production
  const clientMessage = status < 500
    ? (err.message || 'Invalid request')
    : 'An internal error occurred. Please try again.';

  res.status(status).json({
    success: false,
    error: clientMessage,
    ...(err.details ? { details: err.details } : {}),
  });
};

module.exports = errorHandler;