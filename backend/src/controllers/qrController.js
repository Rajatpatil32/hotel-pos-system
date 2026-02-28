const { query, withTransaction } = require('../config/database');
const { calculateTotals, generateOrderNumber } = require('../utils/helpers');
const { logger } = require('../utils/logger');

// ── Get Public Menu (no auth) ──────────────────────────────
async function getPublicMenu(req, res) {
  try {
    const { slug } = req.params;
    const tenant = await query(
      'SELECT id, name, feature_orders FROM tenants WHERE slug=$1 AND is_active=true',
      [slug]
    );
    if (!tenant.rows.length)
      return res.status(404).json({ success:false, error:'Hotel not found' });
    const tid = tenant.rows[0].id;

    if (tenant.rows[0].feature_orders === false)
      return res.status(403).json({ success:false, error:'Online ordering is not enabled for this hotel' });

    const cats = await query(
      'SELECT id, name, sort_order FROM categories WHERE tenant_id=$1 AND is_active=true ORDER BY sort_order, name',
      [tid]
    );
    const items = await query(
      `SELECT id, name, description, price, gst_percentage, category_id, stock_quantity, image_url
       FROM menu_items WHERE tenant_id=$1 AND is_available=true AND stock_quantity > 0 ORDER BY name`,
      [tid]
    );

    const grouped = cats.rows.map(c => ({
      ...c,
      items: items.rows.filter(i => i.category_id === c.id),
    })).filter(g => g.items.length > 0);

    res.json({ success:true, data:grouped, hotel_name: tenant.rows[0].name });
  } catch(err) {
    logger.error('getPublicMenu:', err);
    res.status(500).json({ success:false, error:'Failed to load menu' });
  }
}

// ── Get Public Order Status (no auth) ─────────────────────
async function getPublicOrderStatus(req, res) {
  try {
    const { id } = req.params;
    const r = await query(
      `SELECT id, order_number, status, payment_status, total_amount, subtotal, tax_amount,
              order_type, notes, created_at FROM orders WHERE id=$1`,
      [id]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Order not found' });
    const order = r.rows[0];
    const items = await query(
      'SELECT item_name, quantity, unit_price, subtotal, tax_amount FROM order_items WHERE order_id=$1',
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
    const { items, notes='', order_type='takeaway', table_number, room_number, customer_name } = req.body;

    if (!items?.length)
      return res.status(422).json({ success:false, error:'At least one item required' });

    const tenant = await query(
      'SELECT id, name, feature_orders FROM tenants WHERE slug=$1 AND is_active=true', [slug]
    );
    if (!tenant.rows.length)
      return res.status(404).json({ success:false, error:'Hotel not found' });

    const tid = tenant.rows[0].id;
    if (tenant.rows[0].feature_orders === false)
      return res.status(403).json({ success:false, error:'Ordering is not enabled' });

    let tableId = null, roomId = null;

    if (order_type === 'dine-in' && table_number) {
      const t = await query(
        'SELECT id FROM restaurant_tables WHERE table_number=$1 AND tenant_id=$2', [table_number, tid]
      );
      if (t.rows.length) tableId = t.rows[0].id;
    }
    if (order_type === 'room-service' && room_number) {
      const r = await query(
        'SELECT id FROM rooms WHERE room_number=$1 AND tenant_id=$2 AND status=\'occupied\'', [room_number, tid]
      );
      if (r.rows.length) roomId = r.rows[0].id;
    }

    let createdOrder;
    await withTransaction(async (client) => {
      const resolvedItems = [];
      for (const item of items) {
        const r = await client.query(
          'SELECT id,name,price,gst_percentage,stock_quantity,is_available FROM menu_items WHERE id=$1 AND tenant_id=$2 FOR UPDATE',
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

      const totals = calculateTotals(resolvedItems);
      const orderNumber = await generateOrderNumber(tid);

      const allNotes = [
        customer_name ? `Customer: ${customer_name}` : '',
        notes,
      ].filter(Boolean).join(' | ');

      const orderR = await client.query(
        `INSERT INTO orders (order_number, order_type, table_id, room_id, status, payment_status,
           subtotal, tax_amount, total_amount, notes, tenant_id)
         VALUES ($1,$2,$3,$4,'new','pending',$5,$6,$7,$8,$9) RETURNING *`,
        [orderNumber, order_type, tableId, roomId, totals.subtotal, totals.tax_amount, totals.total_amount, allNotes, tid]
      );
      const order = orderR.rows[0];

      for (const item of resolvedItems) {
        const lineTotal = item.unit_price * item.quantity;
        const lineTax   = parseFloat(((lineTotal * item.gst_percentage) / 100).toFixed(2));
        await client.query(
          `INSERT INTO order_items (order_id,menu_item_id,quantity,unit_price,gst_percent,subtotal,tax_amount,item_name)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [order.id, item.menu_item_id, item.quantity, item.unit_price, item.gst_percentage, lineTotal, lineTax, item.item_name]
        );
        // Deduct stock immediately
        await client.query(
          'UPDATE menu_items SET stock_quantity = stock_quantity - $1 WHERE id=$2 AND tenant_id=$3',
          [item.quantity, item.menu_item_id, tid]
        );
      }

      if (order_type === 'dine-in' && tableId) {
        await client.query('UPDATE restaurant_tables SET status=\'occupied\' WHERE id=$1', [tableId]);
      }
      createdOrder = order;
    });

    res.status(201).json({ success:true, data:{ id:createdOrder.id, order_number:createdOrder.order_number, status:createdOrder.status, total_amount:createdOrder.total_amount } });
  } catch(err) {
    logger.error('placePublicOrder:', err);
    res.status(err.status||500).json({ success:false, error:err.message||'Failed to place order' });
  }
}

// ── Get Stale Orders (for auto-complete notification) ─────
async function getStaleOrders(req, res) {
  // try {
    const tid = req.tenantId;
    console.log("tid-->",tid)
    // Orders from yesterday or older that are still not completed
    const r = await query(  
      `SELECT o.id, o.order_number, o.order_type, o.status, o.created_at,
              rt.table_number, rm.room_number, rm.guest_name
       FROM orders o
       LEFT JOIN restaurant_tables rt ON rt.id=o.table_id
       LEFT JOIN rooms rm ON rm.id=o.room_id
       WHERE o.tenant_id=$1
         AND o.status NOT IN ('completed','cancelled')
         AND o.created_at::date < CURRENT_DATE
       ORDER BY o.created_at ASC`,
      [tid]
    );
    res.json({ success:true, data:r.rows, count:r.rows.length });
  // } catch(err) {
  //   res.status(500).json({ success:false, error:'Failed to fetch stale orders' });
  // }
}

// ── Bulk Complete Stale Orders ─────────────────────────────
async function bulkCompleteStaleOrders(req, res) {
  try {
    const { order_ids } = req.body;
    const tid = req.tenantId;
    if (!Array.isArray(order_ids) || !order_ids.length)
      return res.status(422).json({ success:false, error:'order_ids required' });

    await query(
      `UPDATE orders SET status='completed', payment_status=CASE WHEN payment_status='pending' THEN 'pending' ELSE payment_status END
       WHERE id = ANY($1::uuid[]) AND tenant_id=$2 AND status NOT IN ('completed','cancelled')`,
      [order_ids, tid]
    );

    // Free up tables for completed dine-in orders
    await query(
      `UPDATE restaurant_tables rt SET status='available'
       WHERE rt.id IN (
         SELECT table_id FROM orders WHERE id = ANY($1::uuid[]) AND table_id IS NOT NULL
       )`,
      [order_ids]
    );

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
    const r = await query(
      `SELECT id, body, user_name, is_customer, created_at FROM comments
       WHERE entity_type='order' AND entity_id=$1 ORDER BY created_at ASC`,
      [order_id]
    );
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

    // Verify order exists and is public-accessible
    const order = await query('SELECT id FROM orders WHERE id=$1', [order_id]);
    if (!order.rows.length) return res.status(404).json({ success:false, error:'Order not found' });

    const r = await query(
      `INSERT INTO comments (entity_type, entity_id, body, user_name, is_customer)
       VALUES ('order', $1, $2, $3, true) RETURNING *`,
      [order_id, body.trim(), customer_name?.trim() || 'Customer']
    );
    res.status(201).json({ success:true, data:r.rows[0] });
  } catch(err) {
    res.status(500).json({ success:false, error:'Failed to post comment' });
  }
}

module.exports = {
  getPublicMenu, getPublicOrderStatus, placePublicOrder,
  getStaleOrders, bulkCompleteStaleOrders,
  getPublicComments, addPublicComment,
};