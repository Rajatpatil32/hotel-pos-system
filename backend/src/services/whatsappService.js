/**
 * WhatsApp Cloud API Service
 *
 * Required env vars:
 *   WA_PHONE_ID       — Your Meta phone number ID
 *   WA_ACCESS_TOKEN   — Permanent system user token
 *   WA_VERIFY_TOKEN   — Webhook verification token (you choose this)
 */
const { query } = require('../config/database');
const { logger } = require('../utils/logger');

const WA_API_URL      = 'https://graph.facebook.com/v19.0';
const WA_PHONE_ID     = process.env.WA_PHONE_ID;
const WA_ACCESS_TOKEN = process.env.WA_ACCESS_TOKEN;

/* ── Core send helper ────────────────────────────────────── */
async function sendRawMessage(payload) {
  if (!WA_PHONE_ID || !WA_ACCESS_TOKEN) {
    logger.warn('WhatsApp not configured — WA_PHONE_ID or WA_ACCESS_TOKEN missing');
    return null;
  }
  const res = await fetch(`${WA_API_URL}/${WA_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${WA_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) { logger.error('WA API error:', data); throw new Error(data.error?.message || 'WA send failed'); }
  return data;
}

/* ── Template message (required outside 24-hr window) ────── */
async function sendTemplate({ to, templateName, languageCode='en', components=[] }) {
  return sendRawMessage({
    messaging_product:'whatsapp', to, type:'template',
    template:{ name:templateName, language:{ code:languageCode }, components },
  });
}

/* ── Free-form text (within 24-hr session window) ─────────── */
async function sendText({ to, body }) {
  return sendRawMessage({
    messaging_product:'whatsapp', to, type:'text',
    text:{ body, preview_url:false },
  });
}

/* ── DB log ──────────────────────────────────────────────── */
async function logMessage({ tenantId, direction, waMessageId, from, to, body, templateName, status='sent', relatedType, relatedId, staffId }) {
  try {
    await query(
      `INSERT INTO whatsapp_messages (tenant_id,direction,wa_message_id,from_number,to_number,body,template_name,status,related_type,related_id,staff_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [tenantId, direction, waMessageId||null, from, to, body||null, templateName||null, status, relatedType||null, relatedId||null, staffId||null]
    );
  } catch(e) { logger.error('WA log error:', e); }
}

/* ── EVENT: Room checkout → cleaning task ─────────────────── */
async function triggerCheckoutCleaning({ room, tenantId }) {
  try {
    const staffRes = await query(
      `SELECT s.* FROM staff s JOIN rooms r ON r.assigned_staff_id=s.id
       WHERE r.id=$1 AND s.tenant_id=$2 AND s.whatsapp_number IS NOT NULL AND s.is_active=true`,
      [room.id, tenantId]
    );
    if (!staffRes.rows.length) { logger.info(`No WA staff for room ${room.room_number}`); return; }
    const staff = staffRes.rows[0];

    // Create room task record
    const taskRes = await query(
      `INSERT INTO room_tasks (tenant_id,room_id,task_type,title,assigned_staff_id,status,wa_message_sent)
       VALUES ($1,$2,'cleaning',$3,$4,'pending',false) RETURNING *`,
      [tenantId, room.id, `Post-checkout cleaning — Room ${room.room_number}`, staff.id]
    );
    const task = taskRes.rows[0];

    const body = `🧹 *Cleaning Task*\n\nRoom *${room.room_number}* needs cleaning.\nGuest: ${room.guest_name||'—'}\n\nReply:\n*1* — Started\n*2* — Done`;

    let waData;
    try { waData = await sendText({ to:staff.whatsapp_number, body }); }
    catch { waData = await sendTemplate({ to:staff.whatsapp_number, templateName:'room_cleaning_task', components:[{type:'body',parameters:[{type:'text',text:room.room_number},{type:'text',text:room.guest_name||'Guest'}]}] }); }

    await query('UPDATE room_tasks SET wa_message_sent=true WHERE id=$1', [task.id]);
    await logMessage({ tenantId, direction:'outbound', waMessageId:waData?.messages?.[0]?.id, from:WA_PHONE_ID, to:staff.whatsapp_number, body, relatedType:'room_task', relatedId:task.id, staffId:staff.id });
    logger.info(`Checkout cleaning WA → ${staff.name} for room ${room.room_number}`);
  } catch(e) { logger.error('triggerCheckoutCleaning:', e); }
}

/* ── EVENT: New order → kitchen staff ────────────────────── */
async function triggerNewOrder({ order, items, tenantId }) {
  try {
    if (!order.assigned_staff_id) return;
    const staffRes = await query(
      `SELECT * FROM staff WHERE id=$1 AND tenant_id=$2 AND whatsapp_number IS NOT NULL AND is_active=true`,
      [order.assigned_staff_id, tenantId]
    );
    if (!staffRes.rows.length) return;
    const staff = staffRes.rows[0];

    const itemList = (items||[]).map(i=>`• ${i.item_name} ×${i.quantity}`).join('\n');
    const location = order.order_type==='dine-in' ? `Table ${order.table_number}` : order.order_type;
    const body = `🍽️ *New Order #${order.order_number}*\n\n📍 ${location}\n\n${itemList}\n\n💰 ₹${parseFloat(order.total_amount).toFixed(2)}\n\nReply:\n*1* — Preparing\n*2* — Ready`;

    let waData;
    try { waData = await sendText({ to:staff.whatsapp_number, body }); }
    catch { waData = await sendTemplate({ to:staff.whatsapp_number, templateName:'new_order_alert', components:[{type:'body',parameters:[{type:'text',text:order.order_number}]}] }); }

    await logMessage({ tenantId, direction:'outbound', waMessageId:waData?.messages?.[0]?.id, from:WA_PHONE_ID, to:staff.whatsapp_number, body, relatedType:'order', relatedId:order.id, staffId:staff.id });
    logger.info(`New order WA → ${staff.name} for #${order.order_number}`);
  } catch(e) { logger.error('triggerNewOrder WA:', e); }
}

/* ── EVENT: Low inventory → managers ─────────────────────── */
async function triggerLowInventory({ item, tenantId }) {
  try {
    const mgrs = await query(
      `SELECT * FROM staff WHERE tenant_id=$1 AND role IN ('manager','admin') AND whatsapp_number IS NOT NULL AND is_active=true`,
      [tenantId]
    );
    if (!mgrs.rows.length) return;
    const body = `⚠️ *Low Stock Alert*\n\n*${item.name}* — only *${item.stock_quantity}* left.\n\nPlease reorder soon.`;
    for (const mgr of mgrs.rows) {
      const waData = await sendText({ to:mgr.whatsapp_number, body }).catch(()=>null);
      if (waData) await logMessage({ tenantId, direction:'outbound', waMessageId:waData?.messages?.[0]?.id, from:WA_PHONE_ID, to:mgr.whatsapp_number, body, relatedType:'menu_item', relatedId:item.id, staffId:mgr.id });
    }
  } catch(e) { logger.error('triggerLowInventory WA:', e); }
}

/* ── EVENT: Daily summary → owner (call from cron) ──────── */
async function triggerDailySummary({ tenantId, summary={} }) {
  try {
    const owners = await query(
      `SELECT * FROM staff WHERE tenant_id=$1 AND role='admin' AND whatsapp_number IS NOT NULL AND is_active=true`,
      [tenantId]
    );
    if (!owners.rows.length) return;
    const { totalOrders=0, revenue=0, occupiedRooms=0, pendingTasks=0 } = summary;
    const date = new Date().toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'});
    const body = `📊 *Daily Summary — ${date}*\n\n🍽️ Orders: *${totalOrders}*\n💰 Revenue: *₹${Number(revenue).toFixed(2)}*\n🏨 Occupied: *${occupiedRooms}*\n📋 Pending: *${pendingTasks}*\n\nGood night! 🌙`;
    for (const owner of owners.rows) {
      const waData = await sendText({ to:owner.whatsapp_number, body }).catch(()=>null);
      if (waData) await logMessage({ tenantId, direction:'outbound', waMessageId:waData?.messages?.[0]?.id, from:WA_PHONE_ID, to:owner.whatsapp_number, body, relatedType:'daily_summary', staffId:owner.id });
    }
    logger.info(`Daily summary sent to ${owners.rows.length} owner(s)`);
  } catch(e) { logger.error('triggerDailySummary WA:', e); }
}

module.exports = {
  sendText, sendTemplate, logMessage,
  triggerCheckoutCleaning, triggerNewOrder, triggerLowInventory, triggerDailySummary,
};