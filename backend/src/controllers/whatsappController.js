    /**
 * WhatsApp Webhook Controller
 * ─────────────────────────────────────────────────────────
 * Handles:
 *   GET  /webhook/whatsapp  — Meta verification challenge
 *   POST /webhook/whatsapp  — Incoming messages from staff
 *
 * Staff two-way replies:
 *   "1" → mark task/order as in_progress / started
 *   "2" → mark task/order as completed
 */
const { query } = require('../config/database');
const { logger } = require('../utils/logger');
const { logMessage, sendText } = require('../services/whatsappService');

const WA_VERIFY_TOKEN = process.env.WA_VERIFY_TOKEN;
const WA_PHONE_ID     = process.env.WA_PHONE_ID;

/* ── GET: Webhook verification ────────────────────────────── */
function verifyWebhook(req, res) {
  const mode      = req.query['hub.mode'];
  const token     = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === WA_VERIFY_TOKEN) {
    logger.info('WhatsApp webhook verified ✓');
    return res.status(200).send(challenge);
  }
  logger.warn('WhatsApp webhook verification failed — token mismatch');
  res.sendStatus(403);
}

/* ── POST: Incoming messages ─────────────────────────────── */
async function receiveWebhook(req, res) {
  // Always respond 200 immediately — Meta re-sends if no quick ack
  res.sendStatus(200);

  try {
    const body = req.body;
    if (body.object !== 'whatsapp_business_account') return;

    const entries = body.entry || [];
    for (const entry of entries) {
      for (const change of (entry.changes || [])) {
        if (change.field !== 'messages') continue;
        const value = change.value;
        for (const msg of (value.messages || [])) {
          await processIncomingMessage(msg, value.metadata);
        }
        // Process status updates (delivered/read/failed)
        for (const status of (value.statuses || [])) {
          await processStatusUpdate(status);
        }
      }
    }
  } catch(e) {
    logger.error('Webhook processing error:', e);
  }
}

/* ── Process a single incoming message ────────────────────── */
async function processIncomingMessage(msg, metadata) {
  const fromNumber = msg.from;           // sender's phone number
  const waMessageId = msg.id;
  const timestamp   = new Date(parseInt(msg.timestamp) * 1000);

  let body = '';
  if (msg.type === 'text') {
    body = msg.text?.body?.trim() || '';
  } else if (msg.type === 'interactive') {
    body = msg.interactive?.button_reply?.id || msg.interactive?.list_reply?.id || '';
  }

  logger.info(`WA inbound from ${fromNumber}: "${body}"`);

  // Find staff by phone number (across all tenants for this WA number)
  const staffRes = await query(
    `SELECT s.*, t.id AS tenant_id FROM staff s
     JOIN tenants t ON t.id = s.tenant_id
     WHERE (s.whatsapp_number=$1 OR s.phone_number=$1) AND s.is_active=true
     LIMIT 1`,
    [fromNumber]
  );

  if (!staffRes.rows.length) {
    logger.warn(`WA message from unknown number ${fromNumber}`);
    return;
  }
  const staff = staffRes.rows[0];

  // Log the inbound message
  await logMessage({
    tenantId: staff.tenant_id,
    direction: 'inbound',
    waMessageId,
    from: fromNumber,
    to: metadata?.phone_number_id || WA_PHONE_ID || 'system',
    body,
    staffId: staff.id,
  });

  const reply = body.trim();

  // Handle task replies
  if (reply === '1' || reply === '2') {
    const newStatus = reply === '1' ? 'in_progress' : 'completed';
    await handleStaffReply({ staff, reply, newStatus });
  } else {
    // Unknown reply — send help message
    const helpText = `Hi ${staff.name}! 👋\n\nReply with:\n*1* — To mark your current task as started\n*2* — To mark it as completed\n\nIf you have a question, contact your manager.`;
    await sendText({ to: fromNumber, body: helpText }).catch(()=>{});
  }
}

/* ── Handle "1" or "2" reply from staff ────────────────────── */
async function handleStaffReply({ staff, reply, newStatus }) {
  // Find the most recent pending/in_progress task for this staff member
  const taskRes = await query(
    `SELECT * FROM room_tasks
     WHERE assigned_staff_id=$1 AND status NOT IN ('completed','cancelled')
     ORDER BY created_at DESC LIMIT 1`,
    [staff.id]
  );

  if (taskRes.rows.length) {
    const task = taskRes.rows[0];
    const updateFields = newStatus === 'in_progress'
      ? `status='in_progress', started_at=NOW(), wa_reply_received=$1, wa_replied_at=NOW(), updated_at=NOW()`
      : `status='completed', completed_at=NOW(), wa_reply_received=$1, wa_replied_at=NOW(), updated_at=NOW()`;

    await query(
      `UPDATE room_tasks SET ${updateFields} WHERE id=$2`,
      [reply, task.id]
    );

    const confirmMsg = newStatus === 'in_progress'
      ? `✅ Got it! Your task for Room ${task.room_number || 'task'} is marked as *Started*.\n\nReply *2* when done.`
      : `🎉 Great work! Task for Room ${task.room_number || 'task'} is marked as *Completed*.`;

    await sendText({ to: staff.whatsapp_number, body: confirmMsg }).catch(()=>{});
    logger.info(`Task ${task.id} → ${newStatus} by staff ${staff.name} via WA`);
    return;
  }

  // Check for active orders
  const orderRes = await query(
    `SELECT o.*, rt.room_number, t.table_number
     FROM orders o
     LEFT JOIN rooms rt ON rt.id=o.room_id
     LEFT JOIN restaurant_tables t ON t.id=o.table_id
     WHERE o.assigned_staff_id=$1 AND o.status NOT IN ('completed','cancelled')
     ORDER BY o.created_at DESC LIMIT 1`,
    [staff.id]
  );

  if (orderRes.rows.length) {
    const order = orderRes.rows[0];
    const nextStatus = newStatus === 'in_progress' ? 'preparing' : 'ready';

    await query(
      `UPDATE orders SET status=$1, updated_at=NOW() WHERE id=$2`,
      [nextStatus, order.id]
    );

    const confirmMsg = nextStatus === 'preparing'
      ? `✅ Order *#${order.order_number}* is marked as *Preparing*.\n\nReply *2* when ready.`
      : `🔔 Order *#${order.order_number}* is marked as *Ready*! Staff will serve the guest.`;

    await sendText({ to: staff.whatsapp_number, body: confirmMsg }).catch(()=>{});
    logger.info(`Order ${order.id} → ${nextStatus} by ${staff.name} via WA`);
    return;
  }

  // No active work found
  await sendText({ to: staff.whatsapp_number, body: `Hi ${staff.name}! You have no active tasks right now. I'll notify you when something is assigned. 👍` }).catch(()=>{});
}

/* ── Process delivery/read status updates ─────────────────── */
async function processStatusUpdate(status) {
  if (!status.id) return;
  try {
    await query(
      `UPDATE whatsapp_messages SET status=$1 WHERE wa_message_id=$2`,
      [status.status, status.id]
    );
  } catch(e) { /* non-critical */ }
}

module.exports = { verifyWebhook, receiveWebhook };