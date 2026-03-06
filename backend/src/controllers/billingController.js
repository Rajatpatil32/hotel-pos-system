const { query, withTransaction } = require('../config/database');
const { calculateTotals } = require('../utils/helpers');
const { logger } = require('../utils/logger');

async function recordPayment(req, res) {
  try {
    const { payment_mode, amount, transaction_reference='' } = req.body;
    const orderId = req.params.id;
    const tid = req.tenantId;

    await withTransaction(async (client) => {
      const r = await client.query('SELECT * FROM orders WHERE id=$1 AND (tenant_id=$2 OR tenant_id IS NULL) FOR UPDATE', [orderId, tid]);
      if (!r.rows.length) throw Object.assign(new Error('Order not found'), { status:404 });
      const order = r.rows[0];
      if (order.payment_status === 'paid') throw Object.assign(new Error('Order already paid'), { status:409 });
      if (order.status === 'cancelled') throw Object.assign(new Error('Cannot pay for a cancelled order'), { status:422 });

      const payStatus = payment_mode === 'room_charge' ? 'room_charge' : 'paid';
      await client.query(
        `INSERT INTO payments (order_id,payment_mode,amount,transaction_reference,processed_by)
         VALUES ($1,$2,$3,$4,$5)`,
        [orderId, payment_mode, amount, transaction_reference, req.user.id]
      );

      const wasCompleted = order.status === 'completed';
      await client.query(
        `UPDATE orders SET payment_status=$1, status=$2 WHERE id=$3`,
        [payStatus, wasCompleted ? order.status : 'completed', orderId]
      );

      // Stock deducted at order creation — no additional deduction needed here

      if (payStatus === 'paid') {
        const o = (await client.query('SELECT order_type,table_id FROM orders WHERE id=$1', [orderId])).rows[0];
        if (o.order_type === 'dine-in' && o.table_id) {
          const active = await client.query(
            `SELECT id FROM orders WHERE table_id=$1 AND status NOT IN ('completed','cancelled') AND id!=$2`,
            [o.table_id, orderId]
          );
          if (!active.rows.length) {
            await client.query(`UPDATE restaurant_tables SET status='available' WHERE id=$1 AND (tenant_id=$2 OR tenant_id IS NULL)`, [o.table_id, tid]);
          }
        }
      }
    });

    const updated = await query(
      `SELECT o.*,p.payment_mode,p.amount AS paid_amount,p.paid_at
       FROM orders o LEFT JOIN payments p ON p.order_id=o.id
       WHERE o.id=$1 ORDER BY p.paid_at DESC LIMIT 1`, [orderId]
    );
    res.json({ success:true, data:updated.rows[0] });
  } catch (err) {
    logger.error('Payment error:', err);
    res.status(err.status||500).json({ success:false, error:err.message||'Payment failed' });
  }
}

async function getInvoice(req, res) {
  try {
    const tid = req.tenantId;
    const r = await query(`
      SELECT o.*,
             $3::text AS hotel_name, $4::text AS hotel_address,
             $5::text AS hotel_phone, $6::text AS hotel_gst,
             rt.table_number, rm.room_number, rm.guest_name, rm.guest_phone,
             u.name AS served_by
      FROM orders o
      LEFT JOIN restaurant_tables rt ON rt.id=o.table_id
      LEFT JOIN rooms rm ON rm.id=o.room_id
      LEFT JOIN users u ON u.id=o.created_by
      WHERE o.id=$1 AND (o.tenant_id=$2 OR o.tenant_id IS NULL)`, [req.params.id, tid,
        process.env.HOTEL_NAME    || 'Hotel',
        process.env.HOTEL_ADDRESS || '',
        process.env.HOTEL_PHONE   || '',
        process.env.HOTEL_GST     || '']);
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Order not found' });
    const order = r.rows[0];
    const items    = await query('SELECT * FROM order_items WHERE order_id=$1 ORDER BY created_at', [req.params.id]);
    const payments = await query(
      `SELECT p.*,u.name AS processed_by_name FROM payments p LEFT JOIN users u ON u.id=p.processed_by WHERE p.order_id=$1`,
      [req.params.id]
    );
    const totals = calculateTotals(items.rows.map(i => ({ unit_price:i.unit_price, quantity:i.quantity, gst_percentage:i.gst_percent })));
    res.json({ success:true, data:{
      hotel: { name:order.hotel_name, address:order.hotel_address, phone:order.hotel_phone, gst_no:order.hotel_gst },
      order: { ...order, items:items.rows, payments:payments.rows },
      totals, generated_at: new Date().toISOString(),
    }});
  } catch (err) {
    logger.error('Invoice error:', err);
    res.status(500).json({ success:false, error:'Failed to generate invoice' });
  }
}


async function getRoomLedger(req, res) {
  try {
    const { room_id } = req.params;
    const tid = req.tenantId;

    const rm = await query(
      `SELECT * FROM rooms WHERE id=$1 AND (tenant_id=$2 OR tenant_id IS NULL)`,
      [room_id, tid]
    );
    if (!rm.rows.length)
      return res.status(404).json({ success:false, error:'Room not found' });

    const room = rm.rows[0];

    if (!room.check_in_date)
      return res.json({ success:true, data:{ room, nights:0, rate_per_night:room.rate_per_night, advance_payment:parseFloat(room.advance_payment||0), total_due:0, net_due:0 } });

    const nights = Math.max(
      1,
      Math.floor((new Date() - new Date(room.check_in_date)) / (1000*60*60*24))
    );

    const roomRent    = parseFloat(room.rate_per_night||0) * nights;
    const advancePaid = parseFloat(room.advance_payment||0);
    const netDue      = Math.max(0, roomRent - advancePaid);

    res.json({
      success:true,
      data:{
        room,
        nights,
        rate_per_night:    parseFloat(room.rate_per_night||0),
        advance_payment:   advancePaid,
        advance_payment_mode: room.advance_payment_mode,
        room_rent:         +roomRent.toFixed(2),
        total_due:         +netDue.toFixed(2),   // net after advance (backward compat)
        net_due:           +netDue.toFixed(2),
        gross_due:         +roomRent.toFixed(2),
      }
    });
  } catch (err) {
    logger.error('getRoomLedger:', err);
    res.status(500).json({ success:false, error:'Failed to fetch room ledger' });
  }
}

async function settleRoomLedger(req, res) {
  try {
    const { room_id } = req.params;
    const { payment_mode, transaction_reference='' } = req.body;
    const tid = req.tenantId;

    const rm = await query(
      `SELECT *
       FROM rooms
       WHERE id=$1 AND (tenant_id=$2 OR tenant_id IS NULL)`,
      [room_id, tid]
    );

    if (!rm.rows.length)
      return res.status(404).json({ success:false, error:'Room not found' });

    const room = rm.rows[0];

    if (!room.check_in_date)
      return res.status(400).json({ success:false, error:'Room not checked in' });

    const nights = Math.max(
      1,
      Math.floor((new Date() - new Date(room.check_in_date)) / (1000*60*60*24))
    );

    const roomRent    = parseFloat(room.rate_per_night||0) * nights;
    const advancePaid = parseFloat(room.advance_payment||0);
    const balanceDue  = Math.max(0, roomRent - advancePaid);

    await withTransaction(async (client) => {
      // Insert final payment for balance due only (advance already collected at check-in)
      if (balanceDue > 0) {
        await client.query(
          `INSERT INTO payments (payment_mode, amount, transaction_reference, processed_by)
           VALUES ($1,$2,$3,$4)`,
          [payment_mode, balanceDue, transaction_reference, req.user.id]
        );
      }

      // Vacate room and clear all guest/advance data
      await client.query(
        `UPDATE rooms
         SET status='vacant',
             guest_name=NULL, guest_phone=NULL,
             check_in_date=NULL, check_out_date=NULL,
             advance_payment=0, advance_payment_mode=NULL,
             advance_payment_ref=NULL, advance_paid_at=NULL,
             updated_at=NOW()
         WHERE id=$1 AND (tenant_id=$2 OR tenant_id IS NULL)`,
        [room_id, tid]
      );
    });

    res.json({
      success:true,
      message:'Room settled and checked out',
      total_room_rent:    +roomRent.toFixed(2),
      advance_collected:  +advancePaid.toFixed(2),
      balance_collected:  +balanceDue.toFixed(2),
      total_collected:    +roomRent.toFixed(2),
    });

  } catch (err) {
    logger.error('Settle ledger:', err);
    res.status(500).json({ success:false, error:'Failed to settle ledger' });
  }
}
// async function getRoomLedger(req, res) {
//   try {
//     const { room_id } = req.params;
//     const tid = req.tenantId;
//     const rm = await query('SELECT * FROM rooms WHERE id=$1 AND (tenant_id=$2 OR tenant_id IS NULL)', [room_id, tid]);
//     if (!rm.rows.length) return res.status(404).json({ success:false, error:'Room not found' });

//     const orders = await query(`
//   SELECT o.*,
//     (SELECT COALESCE(SUM(amount),0)
//      FROM payments
//      WHERE order_id=o.id) AS amount_paid
//   FROM orders o
//   WHERE o.room_id=$1
//     AND o.payment_status='pending'
//     AND (o.tenant_id=$2 OR o.tenant_id IS NULL)
//   ORDER BY o.created_at ASC
// `, [room_id, tid]);

// const totalDue = orders.rows.reduce(
//   (s, o) =>
//     s + (parseFloat(o.total_amount) - parseFloat(o.amount_paid)),
//   0
// );
//     for (const order of orders.rows) {
//       const items = await query('SELECT * FROM order_items WHERE order_id=$1', [order.id]);
//       order.items = items.rows;
//     }
//     res.json({ success:true, data:{ room:rm.rows[0], orders:orders.rows, total_due:+totalDue.toFixed(2) } });
//   } catch (err) { res.status(500).json({ success:false, error:'Failed to fetch room ledger' }); }
// }

// async function settleRoomLedger(req, res) {
//   try {
//     const { room_id } = req.params;
//     const { payment_mode, transaction_reference='' } = req.body;
//     const tid = req.tenantId;

//     const pending = await query(
//   `SELECT id,total_amount
//    FROM orders
//    WHERE room_id=$1
//      AND (tenant_id=$2 OR tenant_id IS NULL)
//      AND payment_status='pending'`,
//   [room_id, tid]
// );

// await withTransaction(async (client) => {

//   for (const order of pending.rows) {

//     await client.query(
//       `INSERT INTO payments
//        (order_id,payment_mode,amount,transaction_reference,processed_by)
//        VALUES ($1,$2,$3,$4,$5)`,
//       [order.id, payment_mode, order.total_amount, transaction_reference, req.user.id]
//     );

//     await client.query(
//       `UPDATE orders
//        SET payment_status='paid',
//            status='completed'
//        WHERE id=$1`,
//       [order.id]
//     );
//   }

//   await client.query(
//     `UPDATE rooms
//      SET status='vacant',
//          guest_name=NULL,
//          guest_phone=NULL,
//          check_in_date=NULL,
//          check_out_date=NULL
//      WHERE id=$1 AND (tenant_id=$2 OR tenant_id IS NULL)`,
//     [room_id, tid]
//   );
// });

//     const total = pending.rows.reduce((s, o) => s + parseFloat(o.total_amount), 0);
//     res.json({ success:true, message:'Room ledger settled', total_collected:+total.toFixed(2) });
//   } catch (err) {
//     logger.error('Settle ledger:', err);
//     res.status(500).json({ success:false, error:'Failed to settle ledger' });
//   }
// }

module.exports = { recordPayment, getInvoice, getRoomLedger, settleRoomLedger };