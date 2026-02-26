const winston = require('winston');
const { combine, timestamp, errors, printf, colorize, simple } = winston.format;

const fmt = printf(({ timestamp: ts, level, message, stack }) =>
  stack ? `${ts} [${level.toUpperCase()}] ${message}\n${stack}` : `${ts} [${level.toUpperCase()}] ${message}`
);

const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: combine(timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }), errors({ stack: true }), fmt),
  transports: [
    new winston.transports.Console({ format: combine(colorize(), simple()) }),
  ],
});

if (process.env.NODE_ENV === 'production') {
  logger.add(new winston.transports.File({ filename: 'logs/error.log', level: 'error' }));
  logger.add(new winston.transports.File({ filename: 'logs/combined.log' }));
}

module.exports = { logger };
