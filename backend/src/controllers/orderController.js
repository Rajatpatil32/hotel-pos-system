const { query, withTransaction } = require('../config/database');
const { generateOrderNumber, calculateTotals } = require('../utils/helpers');
const { logger } = require('../utils/logger');

async function createOrder(req, res) {
  try {
    const { order_type, table_id=null, room_id=null, items, notes='' } = req.body;

    // Business rule: cannot assign room-service to a vacant room
    if (order_type === 'room-service' && room_id) {
      const rm = await query('SELECT status FROM rooms WHERE id=$1', [room_id]);
      if (!rm.rows.length) return res.status(404).json({ success:false, error:'Room not found' });
      if (rm.rows[0].status !== 'occupied')
        return res.status(422).json({ success:false, error:'Cannot place room-service order for a vacant room' });
    }

    let createdOrder;

    await withTransaction(async (client) => {
      // Fetch and validate all menu items
      const resolvedItems = [];
      for (const item of items) {
        const r = await client.query(
          'SELECT id,name,price,gst_percentage,stock_quantity,is_available FROM menu_items WHERE id=$1 FOR UPDATE',
          [item.menu_item_id]
        );
        if (!r.rows.length || !r.rows[0].is_available)
          throw Object.assign(new Error(`Item "${item.menu_item_id}" not available`), { status:422 });

        const mi = r.rows[0];
        // Business rule: cannot deduct if stock = 0
        if (mi.stock_quantity < item.quantity)
          throw Object.assign(new Error(`Insufficient stock for "${mi.name}" (available: ${mi.stock_quantity})`), { status:422 });

        resolvedItems.push({
          menu_item_id: mi.id,
          item_name:    mi.name,
          unit_price:   parseFloat(mi.price),
          gst_percentage: parseFloat(mi.gst_percentage),
          quantity:     item.quantity,
          notes:        item.notes || '',
        });
      }

      const totals      = calculateTotals(resolvedItems.map(i => ({ ...i, gst_percentage: i.gst_percentage })));
      const orderNumber = await generateOrderNumber();

      // Create order
      const orderR = await client.query(
        `INSERT INTO orders (order_number,order_type,table_id,room_id,status,payment_status,
           subtotal,tax_amount,total_amount,notes,created_by)
         VALUES ($1,$2,$3,$4,'new','pending',$5,$6,$7,$8,$9)
         RETURNING *`,
        [orderNumber, order_type, table_id, room_id,
         totals.subtotal, totals.tax_amount, totals.total_amount, notes, req.user?.id || null]
      );
      const order = orderR.rows[0];

      // Insert order items
      for (const item of resolvedItems) {
        const lineTotal = item.unit_price * item.quantity;
        const lineTax   = parseFloat(((lineTotal * item.gst_percentage) / 100).toFixed(2));
        await client.query(
          `INSERT INTO order_items (order_id,menu_item_id,quantity,unit_price,gst_percent,subtotal,tax_amount,item_name,notes)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [order.id, item.menu_item_id, item.quantity, item.unit_price,
           item.gst_percentage, lineTotal, lineTax, item.item_name, item.notes]
        );
      }

      // Mark table as occupied for dine-in
      if (order_type==='dine-in' && table_id) {
        await client.query(`UPDATE restaurant_tables SET status='occupied' WHERE id=$1`, [table_id]);
      }

      createdOrder = order;
    });

    // Return order with items
    const full = await getOrderById(createdOrder.id);
    res.status(201).json({ success:true, data:full });
  } catch (err) {
    logger.error('Create order error:', err);
    res.status(err.status||500).json({ success:false, error:err.message||'Failed to create order' });
  }
}

async function getOrders(req, res) {
  try {
    const { status, order_type, room_id, table_id, date, limit=50, offset=0 } = req.query;
    let sql = `
      SELECT o.*,
        rt.table_number, r.room_number, r.guest_name,
        u.name AS created_by_name
      FROM orders o
      LEFT JOIN restaurant_tables rt ON rt.id=o.table_id
      LEFT JOIN rooms r ON r.id=o.room_id
      LEFT JOIN users u ON u.id=o.created_by
      WHERE 1=1`;
    const p = [];

    if (status)     { p.push(status);     sql += ` AND o.status=$${p.length}`; }
    if (order_type) { p.push(order_type); sql += ` AND o.order_type=$${p.length}`; }
    if (room_id)    { p.push(room_id);    sql += ` AND o.room_id=$${p.length}`; }
    if (table_id)   { p.push(table_id);   sql += ` AND o.table_id=$${p.length}`; }
    if (date)       { p.push(date);       sql += ` AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date=$${p.length}`; }

    sql += ` ORDER BY o.created_at DESC LIMIT $${p.length+1} OFFSET $${p.length+2}`;
    p.push(parseInt(limit), parseInt(offset));

    const r = await query(sql, p);

    // Attach items to each order
    const orderIds = r.rows.map(o => o.id);
    let itemsMap = {};
    if (orderIds.length) {
      const items = await query(
        `SELECT * FROM order_items WHERE order_id = ANY($1::uuid[])`, [orderIds]
      );
      items.rows.forEach(i => {
        if (!itemsMap[i.order_id]) itemsMap[i.order_id] = [];
        itemsMap[i.order_id].push(i);
      });
    }

    const orders = r.rows.map(o => ({ ...o, items: itemsMap[o.id] || [] }));
    res.json({ success:true, data:orders, count:orders.length });
  } catch (err) {
    logger.error('Get orders error:', err);
    res.status(500).json({ success:false, error:'Failed to fetch orders' });
  }
}

async function getOrder(req, res) {
  try {
    const order = await getOrderById(req.params.id);
    if (!order) return res.status(404).json({ success:false, error:'Order not found' });
    res.json({ success:true, data:order });
  } catch (err) {
    res.status(500).json({ success:false, error:'Failed to fetch order' });
  }
}

async function updateOrderStatus(req, res) {
  try {
    const { status } = req.body;
    const orderId = req.params.id;

    await withTransaction(async (client) => {
      const r = await client.query('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [orderId]);
      if (!r.rows.length) throw Object.assign(new Error('Order not found'), { status:404 });
      const order = r.rows[0];

      // Business rule: when completed → deduct stock
      if (status === 'completed' && order.status !== 'completed') {
        const items = await client.query('SELECT * FROM order_items WHERE order_id=$1', [orderId]);
        for (const item of items.rows) {
          const mi = await client.query(
            'SELECT stock_quantity FROM menu_items WHERE id=$1 FOR UPDATE', [item.menu_item_id]
          );
          if (!mi.rows.length) continue;
          const before = mi.rows[0].stock_quantity;
          // Business rule: cannot go below 0
          const after  = Math.max(0, before - item.quantity);

          await client.query('UPDATE menu_items SET stock_quantity=$1 WHERE id=$2', [after, item.menu_item_id]);
          await client.query(
            `INSERT INTO inventory_log (menu_item_id,change_type,quantity,stock_before,stock_after,reference_order_id,notes,created_by)
             VALUES ($1,'deduction',$2,$3,$4,$5,'Order completed',$6)`,
            [item.menu_item_id, item.quantity, before, after, orderId, req.user.id]
          );
        }
      }

      // If cancelled and was dine-in, free the table
      if (status === 'cancelled' && order.order_type==='dine-in' && order.table_id) {
        await client.query(`UPDATE restaurant_tables SET status='available' WHERE id=$1`, [order.table_id]);
      }

      await client.query('UPDATE orders SET status=$1 WHERE id=$2', [status, orderId]);
    });

    const updated = await getOrderById(orderId);
    res.json({ success:true, data:updated });
  } catch (err) {
    logger.error('Update status error:', err);
    res.status(err.status||500).json({ success:false, error:err.message||'Failed to update status' });
  }
}

// ── Internal helper ──────────────────────────────────────
async function getOrderById(id) {
  const r = await query(`
    SELECT o.*,
      rt.table_number, r.room_number, r.guest_name, r.guest_phone,
      u.name AS created_by_name
    FROM orders o
    LEFT JOIN restaurant_tables rt ON rt.id=o.table_id
    LEFT JOIN rooms r ON r.id=o.room_id
    LEFT JOIN users u ON u.id=o.created_by
    WHERE o.id=$1`, [id]);
  if (!r.rows.length) return null;
  const order = r.rows[0];
  const items = await query('SELECT * FROM order_items WHERE order_id=$1 ORDER BY created_at', [id]);
  order.items = items.rows;
  return order;
}



// ── Restaurant Table helpers ──────────────────────────────

async function getTables(req, res) {
  try {
    const { status } = req.query;
    let sql = 'SELECT * FROM restaurant_tables WHERE 1=1';
    const p = [];
    if (status) { p.push(status); sql += ` AND status=$${p.length}`; }
    sql += ' ORDER BY table_number';
    const r = await query(sql, p);
    res.json({ success: true, data: r.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Failed to fetch tables' });
  }
}

async function updateTableStatus(req, res) {
  try {
    const { status } = req.body;
    const valid = ['available', 'occupied', 'reserved'];
    if (!valid.includes(status)) {
      return res.status(422).json({ success: false, error: 'Invalid status' });
    }
    const r = await query(
      'UPDATE restaurant_tables SET status=$1 WHERE id=$2 RETURNING *',
      [status, req.params.id]
    );
    if (!r.rows.length) return res.status(404).json({ success: false, error: 'Table not found' });
    res.json({ success: true, data: r.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Failed to update table status' });
  }
}


// ── Public order endpoint (customer QR scan — takeaway only) ─
async function createPublicOrder(req, res) {
  try {
    const { items, notes = '' } = req.body;

    if (!items || !items.length) {
      return res.status(422).json({ success: false, error: 'At least one item required' });
    }

    let createdOrder;
    await withTransaction(async (client) => {
      const resolvedItems = [];

      for (const item of items) {
        if (!item.menu_item_id || !item.quantity || item.quantity < 1) continue;

        const r = await client.query(
          'SELECT id,name,price,gst_percentage,stock_quantity,is_available FROM menu_items WHERE id=$1 FOR UPDATE',
          [item.menu_item_id]
        );
        if (!r.rows.length || !r.rows[0].is_available) {
          throw Object.assign(new Error(`Item not available`), { status: 422 });
        }
        const mi = r.rows[0];
        if (mi.stock_quantity < item.quantity) {
          throw Object.assign(new Error(`"${mi.name}" out of stock (${mi.stock_quantity} left)`), { status: 422 });
        }

        resolvedItems.push({
          menu_item_id:   mi.id,
          item_name:      mi.name,
          unit_price:     parseFloat(mi.price),
          gst_percentage: parseFloat(mi.gst_percentage),
          quantity:       item.quantity,
        });
      }

      if (!resolvedItems.length) {
        throw Object.assign(new Error('No valid items'), { status: 422 });
      }

      const { calculateTotals } = require('../utils/helpers');
      const totals      = calculateTotals(resolvedItems);
      const orderNumber = await generateOrderNumber();

      const orderR = await client.query(
        `INSERT INTO orders (order_number,order_type,status,payment_status,
           subtotal,tax_amount,total_amount,notes)
         VALUES ($1,'takeaway','new','pending',$2,$3,$4,$5)
         RETURNING *`,
        [orderNumber, totals.subtotal, totals.tax_amount, totals.total_amount, notes]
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
      }

      createdOrder = order;
    });

    const full = await getOrderById(createdOrder.id);
    res.status(201).json({ success: true, data: full });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, error: err.message || 'Failed to place order' });
  }
}


async function getPublicOrderStatus(req, res) {
  try {
    const { id } = req.params;
    const r = await query(`
      SELECT id, order_number, status, payment_status, total_amount, subtotal, tax_amount,
             order_type, notes, created_at
      FROM orders WHERE id = $1`, [id]);

    if (!r.rows.length) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }
    const order = r.rows[0];
    const items = await query(
      'SELECT item_name, quantity, unit_price, subtotal, tax_amount FROM order_items WHERE order_id=$1',
      [id]
    );
    order.items = items.rows;
    res.json({ success: true, data: order });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Failed to fetch order' });
  }
}

module.exports = { createOrder, createPublicOrder, getPublicOrderStatus, getOrders, getOrder, updateOrderStatus, getTables, updateTableStatus };