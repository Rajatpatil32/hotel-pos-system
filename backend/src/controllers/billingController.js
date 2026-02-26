const { query, withTransaction } = require('../config/database');
const { calculateTotals, formatINR } = require('../utils/helpers');
const { logger } = require('../utils/logger');

async function recordPayment(req, res) {
  try {
    const { payment_mode, amount, transaction_reference='' } = req.body;
    const orderId = req.params.id;

    await withTransaction(async (client) => {
      const r = await client.query('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [orderId]);
      if (!r.rows.length) throw Object.assign(new Error('Order not found'), { status:404 });
      const order = r.rows[0];

      if (order.payment_status === 'paid')
        throw Object.assign(new Error('Order already paid'), { status:409 });
      if (['cancelled'].includes(order.status))
        throw Object.assign(new Error('Cannot pay for a cancelled order'), { status:422 });

      // Business rule: room_charge → payment_status = room_charge
      const payStatus = payment_mode === 'room_charge' ? 'room_charge' : 'paid';

      await client.query(
        `INSERT INTO payments (order_id,payment_mode,amount,transaction_reference,processed_by)
         VALUES ($1,$2,$3,$4,$5)`,
        [orderId, payment_mode, amount, transaction_reference, req.user.id]
      );

      // Only trigger completion logic if not already completed
      const wasCompleted = order.status === 'completed';
      const newOrderStatus = wasCompleted ? order.status : 'completed';

      await client.query(
        `UPDATE orders SET payment_status=$1, status=$2 WHERE id=$3`,
        [payStatus, newOrderStatus, orderId]
      );

      // Stock deduction: only when transitioning to completed for the first time
      if (!wasCompleted) {
        const items = await client.query('SELECT * FROM order_items WHERE order_id=$1', [orderId]);
        for (const item of items.rows) {
          const mi = await client.query(
            'SELECT stock_quantity FROM menu_items WHERE id=$1 FOR UPDATE', [item.menu_item_id]
          );
          if (!mi.rows.length) continue;
          const before = mi.rows[0].stock_quantity;
          const after  = Math.max(0, before - item.quantity);
          await client.query('UPDATE menu_items SET stock_quantity=$1 WHERE id=$2', [after, item.menu_item_id]);
          await client.query(
            `INSERT INTO inventory_log (menu_item_id,change_type,quantity,stock_before,stock_after,reference_order_id,notes,created_by)
             VALUES ($1,'deduction',$2,$3,$4,$5,'Payment recorded',$6)`,
            [item.menu_item_id, item.quantity, before, after, orderId, null]
          );
        }
      }

      // Free dine-in table when paid (room_charge stays open on ledger)
      if (payStatus === 'paid') {
        const updOrder = await client.query('SELECT order_type,table_id FROM orders WHERE id=$1', [orderId]);
        const o = updOrder.rows[0];
        if (o.order_type === 'dine-in' && o.table_id) {
          const active = await client.query(
            `SELECT id FROM orders WHERE table_id=$1 AND status NOT IN ('completed','cancelled') AND id!=$2`,
            [o.table_id, orderId]
          );
          if (!active.rows.length) {
            await client.query(`UPDATE restaurant_tables SET status='available' WHERE id=$1`, [o.table_id]);
          }
        }
      }
    });

    const updated = await query(`
      SELECT o.*,p.payment_mode,p.amount AS paid_amount,p.paid_at
      FROM orders o LEFT JOIN payments p ON p.order_id=o.id
      WHERE o.id=$1 ORDER BY p.paid_at DESC LIMIT 1`, [orderId]);

    res.json({ success:true, data:updated.rows[0] });
  } catch (err) {
    logger.error('Payment error:', err);
    res.status(err.status||500).json({ success:false, error:err.message||'Payment failed' });
  }
}

async function getInvoice(req, res) {
  try {
    const r = await query(`
      SELECT o.*,
        rt.table_number, rm.room_number, rm.guest_name, rm.guest_phone,
        u.name AS served_by
      FROM orders o
      LEFT JOIN restaurant_tables rt ON rt.id=o.table_id
      LEFT JOIN rooms rm ON rm.id=o.room_id
      LEFT JOIN users u ON u.id=o.created_by
      WHERE o.id=$1`, [req.params.id]);

    if (!r.rows.length) return res.status(404).json({ success:false, error:'Order not found' });
    const order = r.rows[0];

    const items = await query('SELECT * FROM order_items WHERE order_id=$1 ORDER BY created_at', [req.params.id]);
    const payments = await query('SELECT p.*,u.name AS processed_by_name FROM payments p LEFT JOIN users u ON u.id=p.processed_by WHERE p.order_id=$1', [req.params.id]);

    // Rebuild GST breakdown
    const totals = calculateTotals(items.rows.map(i => ({
      unit_price: i.unit_price, quantity: i.quantity, gst_percentage: i.gst_percent
    })));

    const invoice = {
      hotel: {
        name:    process.env.HOTEL_NAME    || 'Grand Palace Hotel',
        address: process.env.HOTEL_ADDRESS || '123 Main Street',
        phone:   process.env.HOTEL_PHONE   || '+91-9876543210',
        gst_no:  process.env.HOTEL_GST_NUMBER || 'GST NOT SET',
      },
      order: {
        ...order,
        items: items.rows,
        payments: payments.rows,
      },
      totals,
      generated_at: new Date().toISOString(),
    };

    res.json({ success:true, data:invoice });
  } catch (err) {
    logger.error('Invoice error:', err);
    res.status(500).json({ success:false, error:'Failed to generate invoice' });
  }
}

async function getRoomLedger(req, res) {
  try {
    const { room_id } = req.params;
    const rm = await query('SELECT * FROM rooms WHERE id=$1', [room_id]);
    if (!rm.rows.length) return res.status(404).json({ success:false, error:'Room not found' });

    const orders = await query(`
      SELECT o.*,
        (SELECT COALESCE(SUM(amount),0) FROM payments WHERE order_id=o.id) AS amount_paid
      FROM orders o
      WHERE o.room_id=$1 AND o.payment_status IN ('pending','room_charge')
      ORDER BY o.created_at ASC`, [room_id]);

    const totalDue = orders.rows.reduce((s, o) => s + parseFloat(o.total_amount), 0);

    // Attach items to each
    for (const order of orders.rows) {
      const items = await query('SELECT * FROM order_items WHERE order_id=$1', [order.id]);
      order.items = items.rows;
    }

    res.json({
      success: true,
      data: {
        room:      rm.rows[0],
        orders:    orders.rows,
        total_due: +totalDue.toFixed(2),
      }
    });
  } catch (err) {
    res.status(500).json({ success:false, error:'Failed to fetch room ledger' });
  }
}

async function settleRoomLedger(req, res) {
  try {
    const { room_id } = req.params;
    const { payment_mode, transaction_reference='' } = req.body;

    const pendingOrders = await query(
      `SELECT id,total_amount,status FROM orders WHERE room_id=$1 AND payment_status IN ('pending','room_charge')`,
      [room_id]
    );
    if (!pendingOrders.rows.length)
      return res.status(404).json({ success:false, error:'No pending charges for this room' });

    await withTransaction(async (client) => {
      for (const order of pendingOrders.rows) {
        const wasCompleted = order.status === 'completed';

        // Insert payment record
        await client.query(
          `INSERT INTO payments (order_id,payment_mode,amount,transaction_reference,processed_by)
           VALUES ($1,$2,$3,$4,$5)`,
          [order.id, payment_mode, order.total_amount, transaction_reference, req.user.id]
        );

        // Mark order paid and completed
        await client.query(
          `UPDATE orders SET payment_status='paid', status='completed' WHERE id=$1`,
          [order.id]
        );

        // Deduct stock if order was not already completed
        if (!wasCompleted) {
          const items = await client.query('SELECT * FROM order_items WHERE order_id=$1', [order.id]);
          for (const item of items.rows) {
            const mi = await client.query(
              'SELECT stock_quantity FROM menu_items WHERE id=$1 FOR UPDATE', [item.menu_item_id]
            );
            if (!mi.rows.length) continue;
            const before = mi.rows[0].stock_quantity;
            const after  = Math.max(0, before - item.quantity);
            await client.query('UPDATE menu_items SET stock_quantity=$1 WHERE id=$2', [after, item.menu_item_id]);
            await client.query(
              `INSERT INTO inventory_log (menu_item_id,change_type,quantity,stock_before,stock_after,reference_order_id,notes,created_by)
               VALUES ($1,'deduction',$2,$3,$4,$5,'Room ledger settled',$6)`,
              [item.menu_item_id, item.quantity, before, after, order.id, req.user.id]
            );
          }
        }
      }
      // Check-out: free the room
      await client.query(
        `UPDATE rooms SET status='vacant',guest_name=NULL,guest_phone=NULL,check_in_date=NULL,check_out_date=NULL WHERE id=$1`,
        [room_id]
      );
    });

    const total = pendingOrders.rows.reduce((s, o) => s + parseFloat(o.total_amount), 0);
    res.json({ success:true, message:'Room ledger settled and room checked out', total_collected: +total.toFixed(2) });
  } catch (err) {
    logger.error('Settle ledger error:', err);
    res.status(500).json({ success:false, error:'Failed to settle ledger' });
  }
}

module.exports = { recordPayment, getInvoice, getRoomLedger, settleRoomLedger };
