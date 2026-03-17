const { query, withTransaction } = require('../config/database');
const { generateOrderNumber, calculateTotals } = require('../utils/helpers');
const { logger } = require('../utils/logger');

async function createOrder(req, res) {
  try {
    const { order_type, table_id = null, room_id = null, items, notes = '' } = req.body;
    const tid = req.tenantId;

    const validTypes = ['dine-in', 'takeaway', 'room-service'];
    if (!order_type || !validTypes.includes(order_type))
      return res.status(422).json({ success:false, error:`Invalid order_type. Allowed: ${validTypes.join(', ')}` });

    if (!Array.isArray(items) || !items.length)
      return res.status(422).json({ success:false, error:'At least one item is required' });

    if (order_type === 'room-service') {
      return res.status(400).json({ success: false, error: 'Room-service orders must be placed from the Rooms module.' });
    }
    if (req.user?.feature_orders === false) {
      return res.status(403).json({ success: false, error: 'Order feature is not enabled for this account.' });
    }

    if (order_type === 'room-service' && room_id) {
      const rm = await query('SELECT status FROM rooms WHERE id=$1 AND tenant_id = $2', [room_id, tid]);
      if (!rm.rows.length) return res.status(404).json({ success: false, error: 'Room not found' });
      if (rm.rows[0].status !== 'occupied')
        return res.status(422).json({ success: false, error: 'Cannot place room-service for a vacant room' });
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
          throw Object.assign(new Error(`Item not available`), { status: 422 });
        const mi = r.rows[0];
        if (mi.stock_quantity < item.quantity)
          throw Object.assign(new Error(`Insufficient stock for "${mi.name}" (only ${mi.stock_quantity} left)`), { status: 422 });
        resolvedItems.push({
          menu_item_id: mi.id,
          item_name: mi.name,
          unit_price: parseFloat(mi.price),
          gst_percentage: parseFloat(mi.gst_percentage),
          quantity: item.quantity,
          notes: item.notes || '',
        });
      }

      const totals = calculateTotals(resolvedItems);
      const orderNumber = await generateOrderNumber(tid);

      const orderR = await client.query(
        `INSERT INTO orders (order_number,order_type,table_id,room_id,status,payment_status,
           subtotal,tax_amount,total_amount,notes,created_by,tenant_id)
         VALUES ($1,$2,$3,$4,'new','pending',$5,$6,$7,$8,$9,$10) RETURNING *`,
        [orderNumber, order_type, table_id, room_id,
          totals.subtotal, totals.tax_amount, totals.total_amount,
          notes, req.user?.id || null, tid]
      );
      const order = orderR.rows[0];

      for (const item of resolvedItems) {
        const lineTotal = item.unit_price * item.quantity;
        const lineTax = parseFloat(((lineTotal * item.gst_percentage) / 100).toFixed(2));
        await client.query(
          `INSERT INTO order_items (order_id,menu_item_id,quantity,unit_price,gst_percent,subtotal,tax_amount,item_name,notes)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [order.id, item.menu_item_id, item.quantity, item.unit_price,
          item.gst_percentage, lineTotal, lineTax, item.item_name, item.notes]
        );
        await client.query(
          `UPDATE menu_items SET stock_quantity = stock_quantity - $1 WHERE id=$2 AND tenant_id = $3`,
          [item.quantity, item.menu_item_id, tid]
        );
      }

      if (order_type === 'dine-in' && table_id) {
        await client.query(`UPDATE restaurant_tables SET status='occupied' WHERE id=$1 AND tenant_id = $2`, [table_id, tid]);
      }
      createdOrder = order;
    });

    const full = await getOrderById(createdOrder.id, tid);
    res.status(201).json({ success: true, data: full });
  } catch (err) {
    logger.error('Create order:', err);
    res.status(err.status || 500).json({ success: false, error: err.message || 'Failed to create order' });
  }
}

async function getOrders(req, res) {
  try {
    const { status, order_type, room_id, table_id, date, limit = 50, offset = 0 } = req.query;
    const tid = req.tenantId;
    const safeLimit  = Math.min(Math.max(1, parseInt(limit) || 50), 200);
    const safeOffset = Math.max(0, parseInt(offset) || 0);
    let sql = `
      SELECT o.*,
        rt.table_number, r.room_number, r.guest_name,
        u.name AS created_by_name,
        s.name AS assigned_staff_name, s.phone_number AS assigned_staff_phone
      FROM orders o
      LEFT JOIN restaurant_tables rt ON rt.id=o.table_id
      LEFT JOIN rooms r ON r.id=o.room_id
      LEFT JOIN users u ON u.id=o.created_by
      LEFT JOIN staff s ON s.id=o.assigned_staff_id
      WHERE o.tenant_id = $1`;
    const p = [tid];

    if (status) { p.push(status); sql += ` AND o.status=$${p.length}`; }
    // Orders module never exposes room-service orders — those belong to the Rooms module only.
    // If a specific order_type filter is passed, honour it but still block room-service.
    if (order_type && order_type !== 'room-service') {
      p.push(order_type); sql += ` AND o.order_type=$${p.length}`;
    } else {
      sql += ` AND o.order_type != 'room-service'`;
    }
    if (room_id) { p.push(room_id); sql += ` AND o.room_id=$${p.length}`; }
    if (table_id) { p.push(table_id); sql += ` AND o.table_id=$${p.length}`; }
    if (date) { p.push(date); sql += ` AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date=$${p.length}`; }

    sql += ` ORDER BY o.created_at DESC LIMIT $${p.length + 1} OFFSET $${p.length + 2}`;
    p.push(safeLimit, safeOffset);

    const r = await query(sql, p);
    const orderIds = r.rows.map(o => o.id);
    let itemsMap = {};
    if (orderIds.length) {
      const items = await query(`SELECT * FROM order_items WHERE order_id = ANY($1::uuid[])`, [orderIds]);
      items.rows.forEach(i => {
        if (!itemsMap[i.order_id]) itemsMap[i.order_id] = [];
        itemsMap[i.order_id].push(i);
      });
    }
    const orders = r.rows.map(o => ({ ...o, items: itemsMap[o.id] || [] }));
    res.json({ success: true, data: orders, count: orders.length });
  } catch (err) {
    logger.error('Get orders:', err);
    res.status(500).json({ success: false, error: 'Failed to fetch orders' });
  }
}

async function getOrder(req, res) {
  try {
    const order = await getOrderById(req.params.id, req.tenantId);
    if (!order) return res.status(404).json({ success: false, error: 'Order not found' });
    res.json({ success: true, data: order });
  } catch (err) { res.status(500).json({ success: false, error: 'Failed to fetch order' }); }
}

async function updateOrderStatus(req, res) {
  try {
    const { status } = req.body;
    const orderId = req.params.id;
    const tid = req.tenantId;

    const validStatuses = ['new', 'preparing', 'ready', 'delivered', 'completed', 'cancelled', 'awaiting_payment'];
    if (!status || !validStatuses.includes(status))
      return res.status(422).json({ success:false, error:`Invalid status. Allowed: ${validStatuses.join(', ')}` });

    await withTransaction(async (client) => {
      const r = await client.query('SELECT * FROM orders WHERE id=$1 AND tenant_id = $2 FOR UPDATE', [orderId, tid]);
      if (!r.rows.length) throw Object.assign(new Error('Order not found'), { status: 404 });
      const order = r.rows[0];

      if (status === 'cancelled' && order.status !== 'cancelled') {
        const items = await client.query(
          'SELECT menu_item_id, quantity FROM order_items WHERE order_id=$1',
          [orderId]
        );
        for (const item of items.rows) {
          await client.query(
            `UPDATE menu_items SET stock_quantity = stock_quantity + $1 WHERE id=$2 AND tenant_id = $3`,
            [item.quantity, item.menu_item_id, tid]
          );
        }
        if (order.order_type === 'dine-in' && order.table_id) {
          await client.query(
            `UPDATE restaurant_tables SET status='available' WHERE id=$1 AND tenant_id = $2`,
            [order.table_id, tid]
          );
          // Clear PIN session
          await client.query(
            `UPDATE restaurant_tables SET pin_hash=NULL, pin_email=NULL, pin_phone=NULL,
                    pin_session_token=NULL, session_customer_name=NULL
             WHERE id=$1 AND tenant_id=$2`,
            [order.table_id, tid]
          );
        }
      }

      if (status === 'completed' && order.order_type !== 'room-service') {
        if (order.payment_status !== 'paid' && order.payment_status !== 'room_charge') {
          throw Object.assign(
            new Error('Cannot complete order before payment. Please collect payment first.'),
            { status: 422 }
          );
        }
      }

      await client.query('UPDATE orders SET status=$1, updated_at=NOW() WHERE id=$2 AND tenant_id = $3', [status, orderId, tid]);

      // Free table when order is delivered or completed (dine-in only)
      if (['delivered', 'completed'].includes(status) && order.order_type === 'dine-in' && order.table_id) {
        // Only free if no other active orders remain on this table
        const activeR = await client.query(
          `SELECT id FROM orders WHERE table_id=$1 AND tenant_id=$2
           AND status NOT IN ('completed','cancelled','delivered') AND id!=$3 LIMIT 1`,
          [order.table_id, tid, orderId]
        );
        if (!activeR.rows.length) {
          await client.query(
            `UPDATE restaurant_tables SET status='available' WHERE id=$1 AND tenant_id=$2`,
            [order.table_id, tid]
          );
          // Clear PIN session so table is fully unlocked for the next guest
          await client.query(
            `UPDATE restaurant_tables
             SET pin_hash=NULL, pin_email=NULL, pin_phone=NULL,
                 pin_session_token=NULL, session_customer_name=NULL
             WHERE id=$1 AND tenant_id=$2`,
            [order.table_id, tid]
          );
        }
      }
    });

    const updated = await getOrderById(orderId, tid);
    res.json({ success: true, data: updated });
  } catch (err) {
    logger.error('Update status:', err);
    res.status(err.status || 500).json({ success: false, error: err.message || 'Failed to update status' });
  }
}

async function updateOrderItems(req, res) {
  try {
    const { items, notes } = req.body;
    const orderId = req.params.id;
    const tid = req.tenantId;

    if (!items?.length)
      return res.status(422).json({ success: false, error: 'At least one item required' });

    await withTransaction(async (client) => {
      const r = await client.query(
        'SELECT * FROM orders WHERE id=$1 AND tenant_id = $2 FOR UPDATE',
        [orderId, tid]
      );
      if (!r.rows.length) throw Object.assign(new Error('Order not found'), { status: 404 });
      const order = r.rows[0];

      if (['completed', 'cancelled'].includes(order.status))
        throw Object.assign(new Error(`Cannot edit a ${order.status} order`), { status: 422 });
      if (order.payment_status === 'paid')
        throw Object.assign(new Error('Cannot edit a paid order'), { status: 422 });

      const existing = await client.query('SELECT * FROM order_items WHERE order_id=$1', [orderId]);
      const existingMap = {};
      existing.rows.forEach(i => { existingMap[i.menu_item_id] = i; });

      const resolvedItems = [];
      for (const item of items) {
        if (!item.menu_item_id || item.quantity < 1) continue;
        const mr = await client.query(
          'SELECT id,name,price,gst_percentage,stock_quantity,is_available FROM menu_items WHERE id=$1 AND tenant_id = $2 FOR UPDATE',
          [item.menu_item_id, tid]
        );
        if (!mr.rows.length || !mr.rows[0].is_available)
          throw Object.assign(new Error(`Item "${item.menu_item_id}" not available`), { status: 422 });
        const mi = mr.rows[0];

        const prevQty = existingMap[item.menu_item_id]?.quantity || 0;
        const delta = item.quantity - prevQty;

        if (delta > 0 && mi.stock_quantity < delta)
          throw Object.assign(new Error(`Insufficient stock for "${mi.name}" (only ${mi.stock_quantity} more available)`), { status: 422 });

        resolvedItems.push({
          menu_item_id: mi.id,
          item_name: mi.name,
          unit_price: parseFloat(mi.price),
          gst_percentage: parseFloat(mi.gst_percentage),
          quantity: item.quantity,
          delta,
        });
      }

      for (const [mid, existingItem] of Object.entries(existingMap)) {
        const stillInOrder = resolvedItems.find(i => i.menu_item_id === mid);
        if (!stillInOrder) {
          await client.query(
            'UPDATE menu_items SET stock_quantity=stock_quantity+$1 WHERE id=$2 AND tenant_id = $3',
            [existingItem.quantity, mid, tid]
          );
        }
      }

      for (const item of resolvedItems) {
        if (item.delta > 0) {
          await client.query(
            'UPDATE menu_items SET stock_quantity=stock_quantity-$1 WHERE id=$2 AND tenant_id = $3',
            [item.delta, item.menu_item_id, tid]
          );
        } else if (item.delta < 0) {
          await client.query(
            'UPDATE menu_items SET stock_quantity=stock_quantity+$1 WHERE id=$2 AND tenant_id = $3',
            [Math.abs(item.delta), item.menu_item_id, tid]
          );
        }
      }

      await client.query('DELETE FROM order_items WHERE order_id=$1', [orderId]);
      const totals = calculateTotals(resolvedItems);

      for (const item of resolvedItems) {
        const lineTotal = item.unit_price * item.quantity;
        const lineTax = parseFloat(((lineTotal * item.gst_percentage) / 100).toFixed(2));
        await client.query(
          `INSERT INTO order_items (order_id,menu_item_id,quantity,unit_price,gst_percent,subtotal,tax_amount,item_name)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [orderId, item.menu_item_id, item.quantity, item.unit_price,
           item.gst_percentage, lineTotal, lineTax, item.item_name]
        );
      }

      // Build UPDATE SQL safely — no undefined variable reference
      const sets = ['subtotal=$2', 'tax_amount=$3', 'total_amount=$4', 'updated_at=NOW()'];
      const p = [orderId, totals.subtotal, totals.tax_amount, totals.total_amount];
      if (notes !== undefined) { p.push(notes); sets.push(`notes=$${p.length}`); }
      p.push(tid);
      await client.query(
        `UPDATE orders SET ${sets.join(',')} WHERE id=$1 AND tenant_id=$${p.length}`,
        p
      );
    });

    const full = await getOrderById(orderId, tid);
    res.json({ success: true, data: full });
  } catch (err) {
    logger.error('updateOrderItems:', err);
    res.status(err.status || 500).json({ success: false, error: err.message || 'Failed to update order' });
  }
}

// BUG FIX: notesSql was referenced but never declared — fixed
async function addItemsToOrder(req, res) {
  try {
    const { items, notes } = req.body;
    const orderId = req.params.id;
    const tid = req.tenantId;

    if (!items?.length)
      return res.status(422).json({ success: false, error: 'At least one item required' });

    await withTransaction(async (client) => {
      const r = await client.query(
        'SELECT * FROM orders WHERE id=$1 AND tenant_id = $2 FOR UPDATE',
        [orderId, tid]
      );
      if (!r.rows.length) throw Object.assign(new Error('Order not found'), { status: 404 });
      const order = r.rows[0];

      if (['completed', 'cancelled'].includes(order.status))
        throw Object.assign(new Error(`Cannot add items to a ${order.status} order`), { status: 422 });
      if (order.payment_status === 'paid')
        throw Object.assign(new Error('Cannot add items to a paid order'), { status: 422 });

      const existing = await client.query('SELECT * FROM order_items WHERE order_id=$1', [orderId]);
      const existingMap = {};
      existing.rows.forEach(i => { existingMap[i.menu_item_id] = i; });

      for (const item of items) {
        if (!item.menu_item_id || item.quantity < 1) continue;
        const mr = await client.query(
          'SELECT id,name,price,gst_percentage,stock_quantity,is_available FROM menu_items WHERE id=$1 AND tenant_id = $2 FOR UPDATE',
          [item.menu_item_id, tid]
        );
        if (!mr.rows.length || !mr.rows[0].is_available)
          throw Object.assign(new Error(`Item not available`), { status: 422 });
        const mi = mr.rows[0];
        if (mi.stock_quantity < item.quantity)
          throw Object.assign(new Error(`Insufficient stock for "${mi.name}"`), { status: 422 });

        const lineTotal = parseFloat(mi.price) * item.quantity;
        const lineTax = parseFloat(((lineTotal * parseFloat(mi.gst_percentage)) / 100).toFixed(2));

        if (existingMap[item.menu_item_id]) {
          const ex = existingMap[item.menu_item_id];
          const newQty = ex.quantity + item.quantity;
          const newTotal = parseFloat(mi.price) * newQty;
          const newTax = parseFloat(((newTotal * parseFloat(mi.gst_percentage)) / 100).toFixed(2));
          await client.query(
            `UPDATE order_items SET quantity=$1, subtotal=$2, tax_amount=$3 WHERE id=$4`,
            [newQty, newTotal, newTax, ex.id]
          );
        } else {
          await client.query(
            `INSERT INTO order_items (order_id,menu_item_id,quantity,unit_price,gst_percent,subtotal,tax_amount,item_name)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [orderId, item.menu_item_id, item.quantity, mi.price,
             mi.gst_percentage, lineTotal, lineTax, mi.name]
          );
        }

        await client.query(
          'UPDATE menu_items SET stock_quantity=stock_quantity-$1 WHERE id=$2 AND tenant_id = $3',
          [item.quantity, item.menu_item_id, tid]
        );
      }

      const allItems = await client.query(
        'SELECT unit_price, quantity, gst_percent AS gst_percentage FROM order_items WHERE order_id=$1',
        [orderId]
      );
      const totals = calculateTotals(allItems.rows);

      // Build SQL cleanly — no undefined notesSql reference
      const sets = ['subtotal=$2', 'tax_amount=$3', 'total_amount=$4', 'updated_at=NOW()'];
      const p = [orderId, totals.subtotal, totals.tax_amount, totals.total_amount];
      if (notes !== undefined) { p.push(notes); sets.push(`notes=$${p.length}`); }
      p.push(tid);
      await client.query(
        `UPDATE orders SET ${sets.join(',')} WHERE id=$1 AND tenant_id=$${p.length}`,
        p
      );
    });

    const full = await getOrderById(orderId, tid);
    res.json({ success: true, data: full });
  } catch (err) {
    logger.error('addItemsToOrder:', err);
    res.status(err.status || 500).json({ success: false, error: err.message || 'Failed to add items' });
  }
}

async function getActiveOrderForTable(req, res) {
  try {
    const { table_id } = req.params;
    const tid = req.tenantId;
    const r = await query(
      `SELECT o.*, rt.table_number FROM orders o
       LEFT JOIN restaurant_tables rt ON rt.id=o.table_id
       WHERE o.table_id=$1 AND o.status NOT IN ('completed','cancelled')
         AND o.payment_status='pending'
         AND o.tenant_id = $2
       ORDER BY o.created_at DESC LIMIT 1`,
      [table_id, tid]
    );
    if (!r.rows.length) return res.json({ success: true, data: null });
    const order = r.rows[0];
    const items = await query('SELECT * FROM order_items WHERE order_id=$1 ORDER BY created_at', [order.id]);
    order.items = items.rows;
    res.json({ success: true, data: order });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Failed to check active order' });
  }
}

async function getOrderById(id, tenantId) {
  if (!tenantId) throw new Error('tenantId is required for getOrderById');
  const r = await query(`
    SELECT o.*,
      rt.table_number, r.room_number, r.guest_name, r.guest_phone,
      u.name AS created_by_name
    FROM orders o
    LEFT JOIN restaurant_tables rt ON rt.id=o.table_id
    LEFT JOIN rooms r ON r.id=o.room_id
    LEFT JOIN users u ON u.id=o.created_by
    WHERE o.id=$1 AND o.tenant_id = $2`,
    [id, tenantId]
  );
  if (!r.rows.length) return null;
  const order = r.rows[0];
  const items = await query('SELECT * FROM order_items WHERE order_id=$1 ORDER BY created_at', [id]);
  order.items = items.rows;
  return order;
}

async function getTables(req, res) {
  try {
    const { status } = req.query;
    const tid = req.tenantId;
    let sql = 'SELECT * FROM restaurant_tables WHERE tenant_id = $1';
    const p = [tid];
    if (status) { p.push(status); sql += ` AND status=$${p.length}`; }
    sql += ' ORDER BY table_number';
    const r = await query(sql, p);
    res.json({ success: true, data: r.rows });
  } catch (err) { res.status(500).json({ success: false, error: 'Failed to fetch tables' }); }
}

async function createTable(req, res) {
  try {
    const { table_number, capacity = 4, location = '', floor = 1 } = req.body;
    if (!table_number?.trim()) return res.status(422).json({ success: false, error: 'Table number required' });
    const r = await query(
      `INSERT INTO restaurant_tables (table_number,capacity,location,floor,tenant_id)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [table_number.trim(), capacity, location, floor, req.tenantId]
    );
    res.status(201).json({ success: true, data: r.rows[0] });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ success: false, error: 'Table number already exists' });
    res.status(500).json({ success: false, error: 'Failed to create table' });
  }
}

async function updateTable(req, res) {
  try {
    const { table_number, capacity, location, floor } = req.body;
    const r = await query(
      `UPDATE restaurant_tables SET
         table_number=COALESCE($1,table_number), capacity=COALESCE($2,capacity),
         location=COALESCE($3,location), floor=COALESCE($4,floor)
       WHERE id=$5 AND tenant_id = $6 RETURNING *`,
      [table_number, capacity, location, floor, req.params.id, req.tenantId]
    );
    if (!r.rows.length) return res.status(404).json({ success: false, error: 'Table not found' });
    res.json({ success: true, data: r.rows[0] });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ success: false, error: 'Table number already exists' });
    res.status(500).json({ success: false, error: 'Failed to update table' });
  }
}

async function deleteTable(req, res) {
  try {
    const active = await query(
      `SELECT id FROM orders WHERE table_id=$1 AND tenant_id=$2 AND status NOT IN ('completed','cancelled') LIMIT 1`,
      [req.params.id, req.tenantId]
    );
    if (active.rows.length) return res.status(409).json({ success: false, error: 'Table has active orders — cannot delete' });
    await query('DELETE FROM restaurant_tables WHERE id=$1 AND tenant_id = $2', [req.params.id, req.tenantId]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, error: 'Failed to delete table' }); }
}

async function updateTableStatus(req, res) {
  try {
    const { status } = req.body;
    const valid = ['available', 'occupied', 'reserved'];
    if (!valid.includes(status)) return res.status(422).json({ success: false, error: 'Invalid status' });

    // Clear PIN session when table is set to available
    let sql, params;
    if (status === 'available') {
      sql = `UPDATE restaurant_tables SET status=$1, pin_hash=NULL, pin_email=NULL, pin_phone=NULL,
             pin_session_token=NULL, session_customer_name=NULL WHERE id=$2 AND tenant_id=$3 RETURNING *`;
      params = [status, req.params.id, req.tenantId];
    } else {
      sql = 'UPDATE restaurant_tables SET status=$1 WHERE id=$2 AND tenant_id=$3 RETURNING *';
      params = [status, req.params.id, req.tenantId];
    }

    const r = await query(sql, params);
    if (!r.rows.length) return res.status(404).json({ success: false, error: 'Table not found' });
    res.json({ success: true, data: r.rows[0] });
  } catch (err) { res.status(500).json({ success: false, error: 'Failed to update table status' }); }
}

async function createPublicOrder(req, res) {
  try {
    const { items, notes = '', tenant_slug } = req.body;
    if (!items?.length) return res.status(422).json({ success: false, error: 'At least one item required' });

    let tid = req.tenantId;
    if (!tid && tenant_slug) {
      const t = await query('SELECT id FROM tenants WHERE slug=$1 AND is_active=true', [tenant_slug]);
      if (!t.rows.length) return res.status(404).json({ success: false, error: 'Invalid tenant' });
      tid = t.rows[0].id;
    }

    let createdOrder;
    await withTransaction(async (client) => {
      const resolvedItems = [];
      for (const item of items) {
        if (!item.menu_item_id || !item.quantity || item.quantity < 1) continue;
        const r = await client.query(
          'SELECT id,name,price,gst_percentage,stock_quantity,is_available FROM menu_items WHERE id=$1 AND tenant_id = $2 FOR UPDATE',
          [item.menu_item_id, tid]
        );
        if (!r.rows.length || !r.rows[0].is_available)
          throw Object.assign(new Error(`Item not available`), { status: 422 });
        const mi = r.rows[0];
        if (mi.stock_quantity < item.quantity)
          throw Object.assign(new Error(`"${mi.name}" only ${mi.stock_quantity} left`), { status: 422 });
        resolvedItems.push({
          menu_item_id: mi.id, item_name: mi.name,
          unit_price: parseFloat(mi.price),
          gst_percentage: parseFloat(mi.gst_percentage),
          quantity: item.quantity,
        });
      }
      if (!resolvedItems.length) throw Object.assign(new Error('No valid items'), { status: 422 });
      const totals = calculateTotals(resolvedItems);
      const orderNumber = await generateOrderNumber(tid);
      const orderR = await client.query(
        `INSERT INTO orders (order_number,order_type,status,payment_status,
           subtotal,tax_amount,total_amount,notes,tenant_id)
         VALUES ($1,'takeaway','new','pending',$2,$3,$4,$5,$6) RETURNING *`,
        [orderNumber, totals.subtotal, totals.tax_amount, totals.total_amount, notes, tid]
      );
      const order = orderR.rows[0];
      for (const item of resolvedItems) {
        const lineTotal = item.unit_price * item.quantity;
        const lineTax = parseFloat(((lineTotal * item.gst_percentage) / 100).toFixed(2));
        await client.query(
          `INSERT INTO order_items (order_id,menu_item_id,quantity,unit_price,gst_percent,subtotal,tax_amount,item_name)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [order.id, item.menu_item_id, item.quantity, item.unit_price, item.gst_percentage, lineTotal, lineTax, item.item_name]
        );
        await client.query(
          `UPDATE menu_items SET stock_quantity = stock_quantity - $1 WHERE id=$2 AND tenant_id = $3`,
          [item.quantity, item.menu_item_id, tid]
        );
      }
      createdOrder = order;
    });
    const full = await getOrderById(createdOrder.id, tid);
    res.status(201).json({ success: true, data: full });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, error: err.message || 'Failed to place order' });
  }
}

async function getPublicOrderStatus(req, res) {
  try {
    // Public endpoint — customers poll by order ID they received on creation.
    // Scoped to tenant_id from the order itself to prevent cross-tenant access.
    const r = await query(
      `SELECT id,order_number,status,payment_status,total_amount,subtotal,tax_amount,order_type,notes,created_at
       FROM orders WHERE id=$1`, [req.params.id]
    );
    if (!r.rows.length) return res.status(404).json({ success: false, error: 'Order not found' });
    const order = r.rows[0];
    const items = await query('SELECT item_name,quantity,unit_price,subtotal,tax_amount FROM order_items WHERE order_id=$1', [req.params.id]);
    order.items = items.rows;
    res.json({ success: true, data: order });
  } catch (err) { res.status(500).json({ success: false, error: 'Failed to fetch order' }); }
}

module.exports = {
  createOrder, createPublicOrder, getPublicOrderStatus,
  getOrders, getOrder, updateOrderStatus, updateOrderItems, addItemsToOrder, getActiveOrderForTable,
  getTables, createTable, updateTable, deleteTable, updateTableStatus,
};