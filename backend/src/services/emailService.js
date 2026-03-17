const { logger } = require('../utils/logger');

const SMTP_USER = process.env.SMTP_USER;
const SMTP_PASS = process.env.SMTP_PASS;
const SMTP_FROM = process.env.SMTP_FROM || SMTP_USER;

let transporter = null;

function getTransporter() {
  if (transporter) return transporter;
  if (!SMTP_USER || !SMTP_PASS) {
    logger.warn('Email not configured — SMTP_USER or SMTP_PASS missing');
    return null;
  }
  const nodemailer = require('nodemailer');
  transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: SMTP_USER, pass: SMTP_PASS },
  });
  return transporter;
}

async function sendPinEmail(email, pin, tableName, hotelName) {
  const t = getTransporter();
  if (!t) {
    logger.info(`[DEV] PIN for ${email} (${tableName}): ${pin}`);
    return { fallback: true };
  }

  await t.sendMail({
    from: `"${hotelName}" <${SMTP_FROM}>`,
    to: email,
    subject: `Your Table PIN — ${hotelName}`,
    html: `<div style="font-family:sans-serif;max-width:400px;margin:0 auto;">
      <h2>Your Dine-in PIN</h2>
      <p>Use this PIN to access your table (${tableName}) at ${hotelName}:</p>
      <div style="font-size:32px;font-weight:bold;letter-spacing:8px;
                  text-align:center;padding:20px;background:#f0f4ff;
                  border-radius:12px;margin:20px 0;">${pin}</div>
      <p style="color:#666;font-size:12px;">This PIN is valid until your table session ends.</p>
    </div>`,
  });
  return { sent: true };
}

module.exports = { sendPinEmail };
