/**
 * Centralized API Response Utilities
 * Ensures consistent response format across all controllers.
 * Usage:
 *   const { ok, fail, notFound, forbidden, invalid } = require('../utils/response');
 *   return ok(res, data);
 *   return fail(res, 'Something went wrong', 500);
 */

/**
 * 200 OK — success with data
 * @param {Response} res
 * @param {*} data
 * @param {object} [extra] — additional top-level fields (e.g. { count: 5 })
 */
function ok(res, data, extra = {}) {
  return res.json({ success: true, data, ...extra });
}

/**
 * 201 Created
 */
function created(res, data) {
  return res.status(201).json({ success: true, data });
}

/**
 * Generic failure
 * @param {Response} res
 * @param {string|Error} err
 * @param {number} [status=500]
 */
function fail(res, err, status = 500) {
  const message = err instanceof Error ? err.message : (err || 'Internal server error');
  const code    = err?.status || status;
  return res.status(code).json({ success: false, error: message });
}

/**
 * 404 Not Found
 */
function notFound(res, resource = 'Resource') {
  return res.status(404).json({ success: false, error: `${resource} not found` });
}

/**
 * 422 Unprocessable Entity
 */
function invalid(res, message) {
  return res.status(422).json({ success: false, error: message });
}

/**
 * 403 Forbidden
 */
function forbidden(res, message = 'Access denied') {
  return res.status(403).json({ success: false, error: message });
}

/**
 * 409 Conflict
 */
function conflict(res, message) {
  return res.status(409).json({ success: false, error: message });
}

/**
 * Wrap a controller function with auto error handling.
 * Catches thrown errors and converts them to consistent API responses.
 * 
 * Usage:
 *   async function myController(req, res) { ... }
 *   module.exports = { myController: wrap(myController) };
 */
function wrap(fn) {
  return async (req, res, next) => {
    try {
      await fn(req, res, next);
    } catch (err) {
      const status = err.status || 500;
      if (status >= 500) {
        const { logger } = require('./logger');
        logger.error(`[${fn.name}] ${err.message}`, { stack: err.stack });
      }
      return res.status(status).json({
        success: false,
        error: err.message || 'Internal server error',
      });
    }
  };
}

module.exports = { ok, created, fail, notFound, invalid, forbidden, conflict, wrap };