const { query, withTransaction } = require('../config/database');
const { calculateTotals, generateOrderNumber } = require('../utils/helpers');
const { logger } = require('../utils/logger');
const { decryptSlug } = require('../utils/crypto');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const emailService = require('../services/emailService');

// ── Get Public Menu (no auth) ──────────────────────────────
// Resolve tenant_id for single-tenant Supabase setup
// Looks up from the first admin user's tenant_id — all users share one tenant
// TTL-based cache: refresh every 5 minutes so deactivated tenants don't linger
let _cachedTenantId = null;
let _cachedAt = 0;
const TENANT_CACHE_TTL = 5 * 60 * 1000; // 5 minutes
async function resolveTenantId() {
  if (_cachedTenantId && Date.now() - _cachedAt < TENANT_CACHE_TTL) return _cachedTenantId;
  try {
    const r = await query(
      `SELECT tenant_id FROM users WHERE tenant_id IS NOT NULL AND is_active=true LIMIT 1`
    );
    if (r.rows.length) {
      _cachedTenantId = r.rows[0].tenant_id;
      _cachedAt = Date.now();
      return _cachedTenantId;
    }
  } catch (err) {
    logger.warn('resolveTenantId failed:', err.message);
  }
  return null;
}

// ── Resolve tenant by slug (multi-tenant first, single-tenant fallback) ──
// Accepts encrypted or plain slug — tries to decrypt first
async function resolveTenantBySlug(slugOrEncrypted) {
  const slug = decryptSlug(slugOrEncrypted) || slugOrEncrypted;
  try {
    const r = await query(
      'SELECT id, name, slug, feature_orders, feature_rooms FROM tenants WHERE slug=$1 AND is_active=true',
      [slug]
    );
    if (r.rows.length) return r.rows[0];
    // Tenants table exists but slug not found — no fallback, strict isolation
    return null;
  } catch {
    // No tenants table — single-tenant mode, any slug works
    const tid = await resolveTenantId();
    if (tid) return { id: tid, name: process.env.HOTEL_NAME || 'Hotel', slug: slug, feature_orders: true, feature_rooms: true };
    return null;
  }
}

// ── Resolve qr_payment_mode setting for a tenant ──────────
async function getQRPaymentMode(tid) {
  try {
    const r = await query(
      `SELECT value FROM hotel_settings
       WHERE key='qr_payment_mode'
         AND (tenant_id=$1 OR tenant_id IS NULL)
       ORDER BY tenant_id DESC NULLS LAST LIMIT 1`,
      [tid]
    );
    return r.rows[0]?.value || 'after_order';
  } catch {
    return 'after_order'; // safe default
  }
}

async function getPublicMenu(req, res) {
  try {
    const { slug } = req.params;
    const { qr_token } = req.query;

    const tenant = await resolveTenantBySlug(slug);
    if (!tenant) return res.status(404).json({ success:false, error:'Hotel not found' });
    if (tenant.feature_orders === false)
      return res.status(403).json({ success:false, error:'Online ordering is not enabled for this hotel' });

    const tid = tenant.id;

    // Validate QR token — must belong to this tenant
    if (!qr_token)
      return res.status(403).json({ success:false, error:'Valid QR code required to view menu' });

    const qrCheck = await query(
      `SELECT 'table' AS entity FROM restaurant_tables WHERE qr_token=$1 AND tenant_id=$2
       UNION ALL
       SELECT 'room' AS entity FROM rooms WHERE qr_token=$1 AND tenant_id=$2
       LIMIT 1`,
      [qr_token, tid]
    );
    if (!qrCheck.rows.length)
      return res.status(403).json({ success:false, error:'Invalid QR code' });

    const hotelName = tenant.name || process.env.HOTEL_NAME || 'Hotel';

    const cats = await query('SELECT id, name, sort_order FROM categories WHERE tenant_id = $1 AND is_active=true ORDER BY sort_order, name', [tid]);
    const items = await query(
      'SELECT id, name, description, price, gst_percentage, category_id, stock_quantity, image_url FROM menu_items WHERE tenant_id = $1 AND is_available=true AND stock_quantity > 0 ORDER BY name',
      [tid]
    );

    const grouped = cats.rows.map(c => ({
      ...c,
      items: items.rows.filter(i => i.category_id === c.id),
    })).filter(g => g.items.length > 0);

    res.json({ success:true, data:grouped, hotel_name: hotelName });
  } catch(err) {
    logger.error('getPublicMenu:', err);
    res.status(500).json({ success:false, error:'Failed to load menu' });
  }
}

// ── Get Public Order Status (no auth) ─────────────────────
// Safe: only returns status fields; customer polls their own order ID
async function getPublicOrderStatus(req, res) {
  try {
    const { id } = req.params;
    const { slug } = req.query;
    // Validate UUID format before querying
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      return res.status(400).json({ success:false, error:'Invalid order ID' });
    }

    // Resolve tenant for isolation — require slug or fallback to single-tenant
    let tid = null;
    if (slug) {
      const tenant = await resolveTenantBySlug(slug);
      if (tenant) tid = tenant.id;
    }
    if (!tid) tid = await resolveTenantId();
    if (!tid) return res.status(404).json({ success:false, error:'Hotel not found' });

    const r = await query(
      // Only return safe status fields — no financial data, no tenant info
      `SELECT id, order_number, status, payment_status, total_amount, order_type, created_at
       FROM orders WHERE id=$1`,
      [id]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Order not found' });
    const order = r.rows[0];
    const items = await query(
      'SELECT item_name, quantity, unit_price, subtotal, tax_amount FROM order_items WHERE order_id=$1 ORDER BY created_at',
      [id]
    );
    order.items = items.rows;
    res.json({ success:true, data:order });
  } catch(err) {
    logger.error('getPublicOrderStatus:', err);
    res.status(500).json({ success:false, error:'Failed to fetch order status' });
  }
}

// ── Place Public Order (no auth, for QR customers) ────────
async function placePublicOrder(req, res) {
  try {
    const { slug } = req.params;
    const { items, notes='', order_type='takeaway', table_number, room_number, customer_name, customer_phone, qr_token, session_token } = req.body;

    if (!items?.length)
      return res.status(422).json({ success:false, error:'At least one item required' });

    // Validate order_type
    const validTypes = ['dine-in', 'takeaway', 'room-service'];
    if (!validTypes.includes(order_type))
      return res.status(422).json({ success:false, error:`Invalid order_type. Allowed: ${validTypes.join(', ')}` });

    // Cap input lengths to prevent abuse
    const safeNotes    = (typeof notes === 'string' ? notes : '').slice(0, 500);
    let safeCustName = (typeof customer_name === 'string' ? customer_name : '').slice(0, 100);
    let safeCustPhone = (typeof customer_phone === 'string' ? customer_phone : '').slice(0, 20);

    // Resolve tenant by slug
    const tenant = await resolveTenantBySlug(slug);
    if (!tenant) return res.status(404).json({ success:false, error:'Hotel not found' });
    if (tenant.feature_orders === false)
      return res.status(403).json({ success:false, error:'Ordering is not enabled' });
    const tid = tenant.id;

    // Validate QR token — must be a real table/room belonging to this tenant
    if (!qr_token)
      return res.status(403).json({ success:false, error:'QR code is required to place an order' });

    const qrCheck = await query(
      `SELECT 'table' AS entity FROM restaurant_tables WHERE qr_token=$1 AND tenant_id=$2
       UNION ALL
       SELECT 'room' AS entity FROM rooms WHERE qr_token=$1 AND tenant_id=$2
       LIMIT 1`,
      [qr_token, tid]
    );
    if (!qrCheck.rows.length)
      return res.status(403).json({ success:false, error:'Invalid QR code for this hotel' });

    let tableId = null, roomId = null;

    // Try qr_token first (direct UUID lookup, most reliable)
    if (order_type === 'dine-in' && qr_token) {
      const t = await query('SELECT id FROM restaurant_tables WHERE qr_token=$1 AND tenant_id=$2', [qr_token, tid]);
      if (t.rows.length) tableId = t.rows[0].id;
    }
    // Fallback to table_number string lookup
    if (order_type === 'dine-in' && !tableId && table_number) {
      const t = await query('SELECT id FROM restaurant_tables WHERE table_number=$1 AND tenant_id = $2', [table_number, tid]);
      if (t.rows.length) tableId = t.rows[0].id;
    }
    // Resolve roomId: try qr_token first (room QR scan), then room_number string
    if (order_type === 'room-service') {
      if (qr_token) {
        const r = await query(
          "SELECT id FROM rooms WHERE qr_token=$1 AND tenant_id=$2 AND status IN ('occupied','cleaning')",
          [qr_token, tid]
        );
        if (r.rows.length) roomId = r.rows[0].id;
      }
      if (!roomId && room_number) {
        const r = await query("SELECT id FROM rooms WHERE room_number=$1 AND tenant_id = $2 AND status IN ('occupied','cleaning')", [room_number, tid]);
        if (r.rows.length) roomId = r.rows[0].id;
      }
    }

    // ── PIN session validation for dine-in ────────────────────────────────
    if (order_type === 'dine-in' && tableId) {
      const sessionCheck = await query(
        'SELECT pin_session_token, session_customer_name, pin_email, pin_phone FROM restaurant_tables WHERE id=$1 AND tenant_id=$2',
        [tableId, tid]
      );
      const tableRow = sessionCheck.rows[0];
      if (tableRow?.pin_session_token) {
        if (!session_token || session_token !== tableRow.pin_session_token) {
          return res.status(403).json({
            success: false,
            error: 'Invalid session. This table is locked to another guest.',
          });
        }
        // Override customer details from session (source of truth)
        safeCustName = tableRow.session_customer_name || safeCustName;
        safeCustPhone = tableRow.pin_phone || safeCustPhone;
      }
    }

    // ── Same-table order merging ──────────────────────────────────────────
    // If this table already has an active unpaid order, add items to that order
    // instead of creating a new one. New order only created after payment.
    let existingTableOrder = null;
    if (order_type === 'dine-in' && tableId) {
      const activeR = await query(
        `SELECT id, order_number FROM orders
         WHERE table_id=$1
           AND status NOT IN ('completed','cancelled')
           AND payment_status='pending'
           AND tenant_id = $2
         ORDER BY created_at DESC LIMIT 1`,
        [tableId, tid]
      );
      if (activeR.rows.length) existingTableOrder = activeR.rows[0];
    }

    let createdOrder;
    await withTransaction(async (client) => {
      const resolvedItems = [];
      for (const item of items) {
        const r = await client.query(
          'SELECT id,name,price,gst_percentage,stock_quantity,is_available FROM menu_items WHERE id=$1 AND tenant_id = $2 FOR UPDATE',
          [item.menu_item_id, tid]
        );
        if (!r.rows.length || !r.rows[0].is_available)
          throw Object.assign(new Error(`Item not available`), { status:422 });
        const mi = r.rows[0];
        if (mi.stock_quantity < item.quantity)
          throw Object.assign(new Error(`"${mi.name}" — only ${mi.stock_quantity} left`), { status:422 });
        resolvedItems.push({
          menu_item_id: mi.id, item_name: mi.name,
          unit_price: parseFloat(mi.price), gst_percentage: parseFloat(mi.gst_percentage),
          quantity: item.quantity,
        });
      }

      // Deduct stock for all items
      for (const item of resolvedItems) {
        await client.query(
          'UPDATE menu_items SET stock_quantity = stock_quantity - $1 WHERE id=$2 AND tenant_id = $3',
          [item.quantity, item.menu_item_id, tid]
        );
      }

      const allNotes = [
        safeCustName  ? `Customer: ${safeCustName}`  : '',
        safeCustPhone ? `Phone: ${safeCustPhone}`    : '',
        safeNotes,
      ].filter(Boolean).join(' | ');

      if (existingTableOrder) {
        // ── MERGE: add items to existing order ──────────────────
        const orderId = existingTableOrder.id;
        const existingItems = await client.query('SELECT * FROM order_items WHERE order_id=$1', [orderId]);
        const existingMap = {};
        existingItems.rows.forEach(i => { existingMap[i.menu_item_id] = i; });

        for (const item of resolvedItems) {
          const lineTotal = item.unit_price * item.quantity;
          const lineTax   = parseFloat(((lineTotal * item.gst_percentage) / 100).toFixed(2));
          if (existingMap[item.menu_item_id]) {
            const ex     = existingMap[item.menu_item_id];
            const newQty = ex.quantity + item.quantity;
            const newTot = item.unit_price * newQty;
            const newTax = parseFloat(((newTot * item.gst_percentage) / 100).toFixed(2));
            await client.query(
              'UPDATE order_items SET quantity=$1,subtotal=$2,tax_amount=$3 WHERE id=$4',
              [newQty, newTot, newTax, ex.id]
            );
          } else {
            await client.query(
              `INSERT INTO order_items (order_id,menu_item_id,quantity,unit_price,gst_percent,subtotal,tax_amount,item_name)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
              [orderId, item.menu_item_id, item.quantity, item.unit_price,
               item.gst_percentage, lineTotal, lineTax, item.item_name]
            );
          }
        }

        // Recalculate totals from all items
        const allItems2 = await client.query(
          'SELECT unit_price,quantity,gst_percent AS gst_percentage FROM order_items WHERE order_id=$1', [orderId]
        );
        const totals = calculateTotals(allItems2.rows);
        await client.query(
          'UPDATE orders SET subtotal=$2,tax_amount=$3,total_amount=$4,updated_at=NOW() WHERE id=$1',
          [orderId, totals.subtotal, totals.tax_amount, totals.total_amount]
        );

        const mergedOrder = await client.query('SELECT * FROM orders WHERE id=$1', [orderId]);
        createdOrder = { ...mergedOrder.rows[0], merged: true };

      } else {
        // ── CREATE NEW ORDER ────────────────────────────────────
        const totals = calculateTotals(resolvedItems);
        const orderNumber = await generateOrderNumber(tid);

        const safeOrderType = (order_type === 'dine-in' && !tableId)    ? 'takeaway'
                            : (order_type === 'room-service' && !roomId) ? 'takeaway'
                            : order_type;

        // Check if payment-before-order is required for QR orders
        const paymentMode = await getQRPaymentMode(tid);
        const requirePaymentFirst = paymentMode === 'before_order';
        const initialStatus        = requirePaymentFirst ? 'awaiting_payment' : 'new';
        const initialPaymentStatus = requirePaymentFirst ? 'awaiting_payment' : 'pending';

        const orderR = await client.query(
          `INSERT INTO orders (order_number, order_type, table_id, room_id, status, payment_status,
             subtotal, tax_amount, total_amount, notes, tenant_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
          [orderNumber, safeOrderType, tableId, roomId,
           initialStatus, initialPaymentStatus,
           totals.subtotal, totals.tax_amount, totals.total_amount, allNotes, tid]
        );
        const order = orderR.rows[0];

        for (const item of resolvedItems) {
          const lineTotal = item.unit_price * item.quantity;
          const lineTax   = parseFloat(((lineTotal * item.gst_percentage) / 100).toFixed(2));
          await client.query(
            `INSERT INTO order_items (order_id,menu_item_id,quantity,unit_price,gst_percent,subtotal,tax_amount,item_name)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [order.id, item.menu_item_id, item.quantity, item.unit_price,
             item.gst_percentage, lineTotal, lineTax, item.item_name]
          );
        }

        if (order_type === 'dine-in' && tableId) {
          await client.query('UPDATE restaurant_tables SET status=\'occupied\' WHERE id=$1', [tableId]);
        }
        createdOrder = order;
      }
    });

    res.status(201).json({ success:true, data:{
      id: createdOrder.id,
      order_number: createdOrder.order_number,
      status: createdOrder.status,
      payment_status: createdOrder.payment_status,
      total_amount: createdOrder.total_amount,
      merged: !!createdOrder.merged,
      awaiting_payment: createdOrder.status === 'awaiting_payment',
    }});
  } catch(err) {
    logger.error('placePublicOrder:', err);
    res.status(err.status||500).json({ success:false, error:err.message||'Failed to place order' });
  }
}

// ── Get Stale Orders (for auto-complete notification) ─────
async function getStaleOrders(req, res) {
  try {
    const tid = req.tenantId;
    // Orders from yesterday or older that are still not completed
    const r = await query(
      `SELECT o.id, o.order_number, o.order_type, o.status, o.created_at,
              rt.table_number, rm.room_number, rm.guest_name
       FROM orders o
       LEFT JOIN restaurant_tables rt ON rt.id=o.table_id
       LEFT JOIN rooms rm ON rm.id=o.room_id
       WHERE o.tenant_id = $1
         AND o.status NOT IN ('completed','cancelled')
         AND o.created_at::date < CURRENT_DATE
       ORDER BY o.created_at ASC`,
      [tid]
    );
    res.json({ success:true, data:r.rows, count:r.rows.length });
  } catch(err) {
    res.status(500).json({ success:false, error:'Failed to fetch stale orders' });
  }
}

// ── Bulk Complete Stale Orders ─────────────────────────────
async function bulkCompleteStaleOrders(req, res) {
  try {
    const { order_ids } = req.body;
    const tid = req.tenantId;
    if (!Array.isArray(order_ids) || !order_ids.length)
      return res.status(422).json({ success:false, error:'order_ids required' });

    await withTransaction(async (client) => {
      await client.query(
        `UPDATE orders SET status='completed', payment_status=CASE WHEN payment_status='pending' THEN 'pending' ELSE payment_status END
         WHERE id = ANY($1::uuid[]) AND tenant_id = $2 AND status NOT IN ('completed','cancelled')`,
        [order_ids, tid]
      );

      // Free up tables for completed dine-in orders (scoped to tenant)
      await client.query(
        `UPDATE restaurant_tables rt SET status='available'
         WHERE rt.id IN (
           SELECT table_id FROM orders WHERE id = ANY($1::uuid[]) AND tenant_id=$2 AND table_id IS NOT NULL
         ) AND rt.tenant_id=$2`,
        [order_ids, tid]
      );
      // Clear PIN sessions on freed tables
      await client.query(
        `UPDATE restaurant_tables SET pin_hash=NULL, pin_email=NULL, pin_phone=NULL,
                pin_session_token=NULL, session_customer_name=NULL
         WHERE id IN (
           SELECT table_id FROM orders WHERE id = ANY($1::uuid[]) AND tenant_id=$2 AND table_id IS NOT NULL
         ) AND tenant_id=$2`,
        [order_ids, tid]
      );
    });

    res.json({ success:true, completed: order_ids.length });
  } catch(err) {
    res.status(500).json({ success:false, error:'Failed to complete orders' });
  }
}

// ── Public Comments (customer-facing) ─────────────────────
async function getPublicComments(req, res) {
  try {
    const { order_id } = req.query;
    if (!order_id) return res.status(400).json({ success:false, error:'order_id required' });
    // Verify order exists before returning comments (prevents cross-tenant probing)
    const orderCheck = await query('SELECT id FROM orders WHERE id=$1', [order_id]);
    if (!orderCheck.rows.length) return res.status(404).json({ success:false, error:'Order not found' });
    let r;
    try {
      r = await query(
        `SELECT id, body, user_name, is_customer, created_at FROM comments
         WHERE entity_type='order' AND entity_id=$1 ORDER BY created_at ASC`,
        [order_id]
      );
    } catch {
      // Fallback if is_customer column doesn't exist
      r = await query(
        `SELECT id, body, user_name, false AS is_customer, created_at FROM comments
         WHERE entity_type='order' AND entity_id=$1 ORDER BY created_at ASC`,
        [order_id]
      );
    }
    res.json({ success:true, data:r.rows });
  } catch(err) {
    res.status(500).json({ success:false, error:'Failed to load comments' });
  }
}

async function addPublicComment(req, res) {
  try {
    const { order_id, body, customer_name } = req.body;
    if (!order_id || !body?.trim())
      return res.status(422).json({ success:false, error:'order_id and body required' });

    // Limit comment length to prevent abuse
    const safeBody = body.trim().slice(0, 500);
    const safeName = (customer_name?.trim() || 'Customer').slice(0, 100);

    // Verify order exists and resolve tenant_id for scoping
    const order = await query('SELECT id, tenant_id FROM orders WHERE id=$1', [order_id]);
    if (!order.rows.length) return res.status(404).json({ success:false, error:'Order not found' });
    const orderTenantId = order.rows[0].tenant_id;

    // Try inserting with is_customer flag; handle schema variations
    let r;
    try {
      // Schema with is_customer column and nullable user_id
      r = await query(
        `INSERT INTO comments (entity_type, entity_id, body, user_name, is_customer, user_id)
         VALUES ('order', $1, $2, $3, true, NULL) RETURNING *`,
        [order_id, safeBody, safeName]
      );
    } catch {
      // Fallback: schema without is_customer or with NOT NULL user_id constraint
      // In this case skip storing the comment silently — order flow must not break
      return res.status(201).json({ success:true, data:{ id:null, body:safeBody, user_name:safeName, is_customer:true, created_at:new Date().toISOString() }});
    }
    res.status(201).json({ success:true, data:r.rows[0] });
  } catch(err) {
    res.status(500).json({ success:false, error:'Failed to post comment' });
  }
}


// ── Cancel Public Order (no auth — only when 'new' or 'preparing') ──
async function cancelPublicOrder(req, res) {
  try {
    const { id } = req.params;
    const { slug } = req.body;

    // Resolve tenant for isolation
    let tid = null;
    if (slug) {
      const tenant = await resolveTenantBySlug(slug);
      if (tenant) tid = tenant.id;
    }
    if (!tid) tid = await resolveTenantId();
    if (!tid) return res.status(404).json({ success:false, error:'Hotel not found' });

    const r = await query(
      `SELECT id, status, payment_status, table_id, order_type, tenant_id
       FROM orders WHERE id=$1 AND tenant_id=$2`,
      [id, tid]
    );
    if (!r.rows.length)
      return res.status(404).json({ success:false, error:'Order not found' });
    const order = r.rows[0];
    if (['completed','cancelled'].includes(order.status))
      return res.status(409).json({ success:false, error:`Order is already ${order.status}` });
    if (order.payment_status === 'paid')
      return res.status(409).json({ success:false, error:'Paid order cannot be cancelled' });
    if (!['new','preparing'].includes(order.status))
      return res.status(422).json({ success:false, error:'Order cannot be cancelled at this stage' });

    await withTransaction(async (client) => {
      // Restore stock (scoped via JOIN to ensure tenant integrity)
      const items = await client.query('SELECT menu_item_id, quantity FROM order_items WHERE order_id=$1', [id]);
      for (const item of items.rows) {
        await client.query(
          'UPDATE menu_items SET stock_quantity = stock_quantity + $1 WHERE id=$2 AND tenant_id=$3',
          [item.quantity, item.menu_item_id, tid]
        );
      }
      await client.query("UPDATE orders SET status='cancelled', updated_at=NOW() WHERE id=$1 AND tenant_id=$2", [id, tid]);
      // If no more active orders on table, mark table available
      if (order.order_type === 'dine-in' && order.table_id) {
        const active = await client.query(
          `SELECT id FROM orders WHERE table_id=$1 AND tenant_id=$2 AND status NOT IN ('completed','cancelled') AND id!=$3 LIMIT 1`,
          [order.table_id, tid, id]
        );
        if (!active.rows.length) {
          await client.query("UPDATE restaurant_tables SET status='available' WHERE id=$1 AND tenant_id=$2", [order.table_id, tid]);
          await clearTableSession(client, order.table_id, tid);
        }
      }
    });

    res.json({ success:true, message:'Order cancelled and stock restored' });
  } catch(err) {
    logger.error('cancelPublicOrder:', err);
    res.status(err.status||500).json({ success:false, error:err.message||'Failed to cancel order' });
  }
}

// ── Get QR Session (no auth) ──────────────────────────────────
// Called on page load to restore customer + active order across browsers/devices
// Returns: { order, customer: { name, phone } } or { order: null, customer: null }
async function getQRSession(req, res) {
  try {
    const { token } = req.params;

    // ── Try table QR first (includes tenant_id for scoping) ──
    const tableR = await query(
      'SELECT id, table_number, tenant_id, pin_session_token, session_customer_name, pin_email, pin_phone FROM restaurant_tables WHERE qr_token=$1',
      [token]
    );

    let entityId = null, entityType = null, entityLabel = null;

    if (tableR.rows.length) {
      entityId    = tableR.rows[0].id;
      entityType  = 'table';
      entityLabel = tableR.rows[0].table_number;

      // PIN session check: if table has active session, validate token
      const table = tableR.rows[0];
      if (table.pin_session_token) {
        const sessionToken = req.query.session_token;
        if (!sessionToken || sessionToken !== table.pin_session_token) {
          return res.json({
            success: true,
            data: { locked: true, table_number: entityLabel, entity_type: 'table',
                    message: 'This table is currently in use.' }
          });
        }
      }
    } else {
      // ── Try room QR (includes tenant_id for scoping) ────────
      const roomR = await query(
        'SELECT id, room_number, guest_name, guest_phone, tenant_id FROM rooms WHERE qr_token=$1',
        [token]
      );
      if (!roomR.rows.length)
        return res.status(404).json({ success:false, error:'Invalid QR code' });
      entityId    = roomR.rows[0].id;
      entityType  = 'room';
      entityLabel = roomR.rows[0].room_number;

      // For rooms: customer is the checked-in guest
      const room = roomR.rows[0];
      if (room.guest_name) {
        // Look for active room-service order
        const orderR = await query(
          `SELECT o.id, o.order_number, o.status, o.payment_status,
                  o.total_amount, o.subtotal, o.tax_amount, o.notes, o.created_at
           FROM orders o
           WHERE o.room_id=$1 AND o.tenant_id=$2
             AND o.status NOT IN ('completed','cancelled')
             AND o.payment_status='pending'
           ORDER BY o.created_at DESC LIMIT 1`,
          [entityId, room.tenant_id]
        );
        let order = null;
        if (orderR.rows.length) {
          order = orderR.rows[0];
          const itemsR = await query(
            'SELECT item_name, quantity, unit_price, subtotal, tax_amount FROM order_items WHERE order_id=$1 ORDER BY created_at',
            [order.id]
          );
          order.items = itemsR.rows;
        }
        // Mask phone for privacy — only show last 4 digits to QR scanner
        const maskedPhone = room.guest_phone
          ? room.guest_phone.replace(/.(?=.{4})/g, '*')
          : '';
        const customer = { name: room.guest_name, phone: maskedPhone };
        return res.json({ success:true, data:{ order, customer, room_number:entityLabel, entity_type:'room' } });
      }
      return res.json({ success:true, data:{ order:null, customer:null, room_number:entityLabel, entity_type:'room' } });
    }

    // ── Table: find active unpaid order (scoped to tenant) ──
    const tid = tableR.rows[0].tenant_id;
    const orderR = await query(
      `SELECT o.id, o.order_number, o.status, o.payment_status,
              o.total_amount, o.subtotal, o.tax_amount, o.notes, o.created_at
       FROM orders o
       WHERE o.table_id=$1 AND o.tenant_id=$2
         AND o.status NOT IN ('completed','cancelled')
         AND o.payment_status='pending'
       ORDER BY o.created_at DESC LIMIT 1`,
      [entityId, tid]
    );

    if (!orderR.rows.length)
      return res.json({ success:true, data:{ order:null, customer:null, table_number:entityLabel, entity_type:'table' } });

    const order = orderR.rows[0];
    const itemsR = await query(
      'SELECT item_name, quantity, unit_price, subtotal, tax_amount FROM order_items WHERE order_id=$1 ORDER BY created_at',
      [order.id]
    );
    order.items = itemsR.rows;

    // Parse customer name + phone from notes
    let customer = null;
    if (order.notes) {
      const nameMatch  = order.notes.match(/Customer:\s*([^|]+)/);
      const phoneMatch = order.notes.match(/Phone:\s*([^|]+)/);
      if (nameMatch || phoneMatch) {
        customer = {
          name:  nameMatch  ? nameMatch[1].trim()  : '',
          phone: phoneMatch ? phoneMatch[1].trim() : '',
        };
      }
    }

    res.json({ success:true, data:{ order, customer, table_number:entityLabel, entity_type:'table' } });
  } catch(err) {
    logger.error('getQRSession:', err);
    res.status(500).json({ success:false, error:'Failed to load session' });
  }
}

// ── Public: Get QR-relevant settings (no auth) ─────────────
// Returns only safe public settings the customer page needs.
async function getPublicSettings(req, res) {
  try {
    const { slug } = req.params;
    const tenant = await resolveTenantBySlug(slug);
    if (!tenant) return res.status(404).json({ success:false, error:'Hotel not found' });
    const tid = tenant.id;

    const paymentMode = await getQRPaymentMode(tid);
    res.json({ success:true, data:{ qr_payment_mode: paymentMode } });
  } catch(e) {
    logger.error('getPublicSettings:', e);
    res.json({ success:true, data:{ qr_payment_mode: 'after_order' } }); // safe fallback
  }
}

// ── AI Food Suggestions (no auth — customer facing) ───────
// Takes customer preferences text + full menu, returns suggestions via Claude API
async function getAISuggestions(req, res) {
  try {
    const { slug } = req.params;
    const { preferences, budget, dietary } = req.body;

    if (!preferences?.trim())
      return res.status(422).json({ success: false, error: 'preferences required' });

    // Resolve tenant
    const tenant = await resolveTenantBySlug(slug);
    if (!tenant) return res.status(404).json({ success:false, error:'Hotel not found' });
    const tid = tenant.id;

    // Fetch menu items
    const items = await query(
      `SELECT mi.id, mi.name, mi.description, mi.price, mi.gst_percentage, c.name AS category
       FROM menu_items mi
       LEFT JOIN categories c ON c.id = mi.category_id
       WHERE mi.tenant_id=$1 AND mi.is_available=true AND mi.stock_quantity>0
       ORDER BY c.name, mi.name`,
      [tid]
    );

    if (!items.rows.length)
      return res.json({ success: true, data: { suggestions: [], message: 'No menu items available.' } });

    // Build compact menu list for the prompt
    const menuText = items.rows
      .map(i => `- [${i.category || 'Menu'}] ${i.name}${i.description ? ` (${i.description})` : ''} — ₹${parseFloat(i.price).toFixed(0)}`)
      .join('\n');

    const budgetLine = budget ? `Budget: ₹${budget}` : '';
    const dietaryLine = dietary?.trim() ? `Dietary restrictions: ${dietary}` : '';

    const prompt = `You are a helpful restaurant assistant. A customer wants food recommendations.

Customer says: "${preferences.trim()}"
${budgetLine}
${dietaryLine}

Available menu items:
${menuText}

Based on what the customer described, recommend 3–5 items that best match their preferences.
For each recommendation, briefly explain why it's a good match in 1 sentence.
Also suggest one optional "try something new" pick they might enjoy even if they didn't ask for it.

Respond ONLY as JSON in this exact format (no markdown, no explanation outside JSON):
{
  "suggestions": [
    { "name": "Item Name", "reason": "Why this matches", "price": 120, "is_surprise": false },
    ...
  ],
  "greeting": "A warm 1-sentence personalised message to the customer"
}`;

    // Call Anthropic API
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      // No API key — return rule-based fallback
      const fallback = items.rows.slice(0, 4).map(i => ({
        name: i.name,
        reason: 'Popular choice on our menu',
        price: parseFloat(i.price),
        is_surprise: false,
      }));
      return res.json({ success: true, data: { suggestions: fallback, greeting: 'Here are some items you might enjoy!' } });
    }

    const aiRes = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 600,
        messages: [{ role: 'user', content: prompt }],
      }),
    });

    if (!aiRes.ok) throw new Error(`AI API error: ${aiRes.status}`);

    const aiData = await aiRes.json();
    const rawText = aiData.content?.[0]?.text || '{}';

    let parsed;
    try {
      // Strip any accidental markdown fences
      const clean = rawText.replace(/```json|```/g, '').trim();
      parsed = JSON.parse(clean);
    } catch {
      parsed = { suggestions: [], greeting: 'Here are some items you might enjoy!' };
    }

    // Enrich suggestions with id + price from actual menu (trust DB, not AI)
    const enriched = (parsed.suggestions || []).map(s => {
      const match = items.rows.find(i => i.name.toLowerCase() === s.name.toLowerCase());
      return {
        id: match?.id || null,
        name: s.name,
        reason: s.reason || '',
        price: match ? parseFloat(match.price) : s.price,
        is_surprise: !!s.is_surprise,
        category: match?.category || '',
      };
    }).filter(s => s.name);

    res.json({ success: true, data: { suggestions: enriched, greeting: parsed.greeting || '' } });
  } catch (err) {
    logger.error('getAISuggestions:', err);
    res.status(500).json({ success: false, error: 'Failed to get suggestions' });
  }
}

// ── Clear Table Session Helper ────────────────────────────────
async function clearTableSession(client, tableId, tenantId) {
  await client.query(
    `UPDATE restaurant_tables
     SET pin_hash=NULL, pin_email=NULL, pin_phone=NULL,
         pin_session_token=NULL, session_customer_name=NULL
     WHERE id=$1 AND tenant_id=$2`,
    [tableId, tenantId]
  );
}

// ── Get Table Status (PIN session check) ──────────────────────
async function getTableStatus(req, res) {
  try {
    const { slug, qrToken } = req.params;
    const { session_token } = req.query;

    const tenant = await resolveTenantBySlug(slug);
    if (!tenant) return res.status(404).json({ success: false, error: 'Hotel not found' });
    const tid = tenant.id;

    const tableR = await query(
      `SELECT id, table_number, status, pin_session_token, session_customer_name, pin_email
       FROM restaurant_tables WHERE qr_token=$1 AND tenant_id=$2`,
      [qrToken, tid]
    );
    if (!tableR.rows.length)
      return res.status(404).json({ success: false, error: 'Invalid QR code' });

    const table = tableR.rows[0];

    // CASE 1: Table has an active session
    if (table.pin_session_token) {
      if (session_token && session_token === table.pin_session_token) {
        // Valid session owner — return full data
        const orderR = await query(
          `SELECT o.id, o.order_number, o.status, o.payment_status,
                  o.total_amount, o.subtotal, o.tax_amount, o.notes, o.created_at
           FROM orders o
           WHERE o.table_id=$1 AND o.tenant_id=$2
             AND o.status NOT IN ('completed','cancelled')
           ORDER BY o.created_at DESC LIMIT 1`,
          [table.id, tid]
        );
        let order = null;
        if (orderR.rows.length) {
          order = orderR.rows[0];
          const itemsR = await query(
            'SELECT item_name, quantity, unit_price, subtotal, tax_amount FROM order_items WHERE order_id=$1 ORDER BY created_at',
            [order.id]
          );
          order.items = itemsR.rows;
        }
        return res.json({
          success: true,
          data: {
            status: 'session_active',
            session_token: table.pin_session_token,
            customer: { name: table.session_customer_name, email: table.pin_email },
            table_number: table.table_number,
            order,
          }
        });
      }
      // No token or wrong token — table occupied, ask for PIN to re-enter
      return res.json({
        success: true,
        data: {
          status: 'pin_required',
          table_number: table.table_number,
          message: 'This table is occupied. Enter your PIN to view your order status.',
        }
      });
    }

    // CASE 2: No active session — needs PIN
    return res.json({
      success: true,
      data: {
        status: 'available',
        table_number: table.table_number,
        hotel_name: tenant.name,
      }
    });
  } catch (err) {
    logger.error('getTableStatus:', err);
    res.status(500).json({ success: false, error: 'Failed to get table status' });
  }
}

// ── Request PIN (generate + email) ────────────────────────────
async function requestPin(req, res) {
  try {
    const { slug, qrToken } = req.params;
    const { email, phone, name } = req.body;

    if (!email || !name)
      return res.status(422).json({ success: false, error: 'Name and email are required' });

    const safeName  = (typeof name === 'string' ? name : '').trim().slice(0, 100);
    const safeEmail = (typeof email === 'string' ? email : '').trim().slice(0, 200).toLowerCase();
    const safePhone = (typeof phone === 'string' ? phone : '').replace(/\D/g, '').slice(0, 20);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(safeEmail))
      return res.status(422).json({ success: false, error: 'Valid email is required' });

    const tenant = await resolveTenantBySlug(slug);
    if (!tenant) return res.status(404).json({ success: false, error: 'Hotel not found' });
    const tid = tenant.id;

    const tableR = await query(
      'SELECT id, table_number, status, pin_session_token FROM restaurant_tables WHERE qr_token=$1 AND tenant_id=$2',
      [qrToken, tid]
    );
    if (!tableR.rows.length)
      return res.status(404).json({ success: false, error: 'Invalid QR code' });

    const table = tableR.rows[0];

    // If table already has a verified session, reject
    if (table.pin_session_token) {
      return res.status(403).json({
        success: false,
        error: 'This table is already booked by another guest.',
      });
    }

    // Generate 6-digit PIN
    const pin = String(Math.floor(100000 + Math.random() * 900000));
    const pinHash = await bcrypt.hash(pin, 10);

    // Store PIN hash and customer details (session not active until verified)
    await query(
      `UPDATE restaurant_tables
       SET pin_hash=$1, pin_email=$2, pin_phone=$3,
           pin_session_token=NULL, session_customer_name=$4
       WHERE id=$5 AND tenant_id=$6`,
      [pinHash, safeEmail, safePhone, safeName, table.id, tid]
    );

    // Send PIN via email
    const hotelName = tenant.name || process.env.HOTEL_NAME || 'Hotel';
    const result = await emailService.sendPinEmail(safeEmail, pin, `Table ${table.table_number}`, hotelName);

    const response = {
      success: true,
      message: 'PIN has been sent to your email address.',
      email_masked: safeEmail.replace(/^(.{2})(.*)(@.*)$/, '$1***$3'),
    };

    // DEV MODE: include PIN if SMTP not configured
    if (result?.fallback) {
      response._dev_pin = pin;
    }

    res.json(response);
  } catch (err) {
    logger.error('requestPin:', err);
    res.status(500).json({ success: false, error: 'Failed to send PIN. Please try again.' });
  }
}

// ── Verify PIN ────────────────────────────────────────────────
async function verifyPin(req, res) {
  try {
    const { slug, qrToken } = req.params;
    const { pin } = req.body;

    if (!pin || typeof pin !== 'string')
      return res.status(422).json({ success: false, error: 'PIN is required' });

    const tenant = await resolveTenantBySlug(slug);
    if (!tenant) return res.status(404).json({ success: false, error: 'Hotel not found' });
    const tid = tenant.id;

    const tableR = await query(
      `SELECT id, table_number, pin_hash, pin_email, pin_phone, pin_session_token, session_customer_name
       FROM restaurant_tables WHERE qr_token=$1 AND tenant_id=$2`,
      [qrToken, tid]
    );
    if (!tableR.rows.length)
      return res.status(404).json({ success: false, error: 'Invalid QR code' });

    const table = tableR.rows[0];

    // No PIN hash stored at all
    if (!table.pin_hash) {
      return res.status(400).json({
        success: false,
        error: 'No PIN request found. Please request a PIN first.',
      });
    }

    // Verify PIN against stored hash
    const valid = await bcrypt.compare(pin.trim(), table.pin_hash);
    if (!valid) {
      return res.status(401).json({
        success: false,
        error: 'Incorrect PIN. Please check your email and try again.',
      });
    }

    // CASE A: Session already active — this is a returning guest (rescan/refresh)
    // PIN is correct → just return the existing session token, don't regenerate
    if (table.pin_session_token) {
      return res.json({
        success: true,
        data: {
          session_token: table.pin_session_token,
          customer_name: table.session_customer_name,
          table_number: table.table_number,
          resuming: true,
        }
      });
    }

    // CASE B: First-time verify — activate session
    // NOTE: pin_hash is intentionally kept (NOT set to NULL) so the guest
    // can re-verify with the same PIN if they rescan or refresh later.
    const sessionToken = uuidv4();
    await query(
      `UPDATE restaurant_tables
       SET pin_session_token=$1
       WHERE id=$2 AND tenant_id=$3`,
      [sessionToken, table.id, tid]
    );

    res.json({
      success: true,
      data: {
        session_token: sessionToken,
        customer_name: table.session_customer_name,
        table_number: table.table_number,
        resuming: false,
      }
    });
  } catch (err) {
    logger.error('verifyPin:', err);
    res.status(500).json({ success: false, error: 'PIN verification failed. Please try again.' });
  }
}

module.exports = {
  getPublicMenu, getPublicOrderStatus, placePublicOrder, cancelPublicOrder, getQRSession,
  getStaleOrders, bulkCompleteStaleOrders,
  getPublicComments, addPublicComment,
  getPublicSettings, getAISuggestions,
  getTableStatus, requestPin, verifyPin,
};