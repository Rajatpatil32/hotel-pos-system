const { query, withTransaction } = require('../config/database');
const { calculateTotals } = require('../utils/helpers');
const { logger } = require('../utils/logger');

async function recordPayment(req, res) {
  try {
    const { payment_mode, transaction_reference='' } = req.body;
    const orderId = req.params.id;
    const tid = req.tenantId;

    const validModes = ['cash', 'card', 'upi', 'room_charge', 'online', 'wallet'];
    if (!payment_mode || !validModes.includes(payment_mode))
      return res.status(422).json({ success:false, error:`Invalid payment_mode. Allowed: ${validModes.join(', ')}` });

    await withTransaction(async (client) => {
      const r = await client.query('SELECT * FROM orders WHERE id=$1 AND tenant_id=$2 FOR UPDATE', [orderId, tid]);
      if (!r.rows.length) throw Object.assign(new Error('Order not found'), { status:404 });
      const order = r.rows[0];
      if (order.payment_status === 'paid') throw Object.assign(new Error('Order already paid'), { status:409 });
      if (order.status === 'cancelled') throw Object.assign(new Error('Cannot pay for a cancelled order'), { status:422 });

      // SECURITY: Always use DB total_amount — never trust frontend amount
      const amount = parseFloat(order.total_amount);

      const payStatus = payment_mode === 'room_charge' ? 'room_charge' : 'paid';
      await client.query(
        `INSERT INTO payments (order_id,payment_mode,amount,transaction_reference,processed_by)
         VALUES ($1,$2,$3,$4,$5)`,
        [orderId, payment_mode, amount, transaction_reference, req.user.id]
      );

      const wasCompleted = order.status === 'completed';
      await client.query(
        `UPDATE orders SET payment_status=$1, status=$2, updated_at=NOW() WHERE id=$3`,
        [payStatus, wasCompleted ? order.status : 'completed', orderId]
      );

      if (payStatus === 'paid') {
        const o = (await client.query('SELECT order_type,table_id FROM orders WHERE id=$1 AND tenant_id=$2', [orderId, tid])).rows[0];
        if (o?.order_type === 'dine-in' && o.table_id) {
          const active = await client.query(
            `SELECT id FROM orders WHERE table_id=$1 AND status NOT IN ('completed','cancelled') AND id!=$2 AND tenant_id=$3`,
            [o.table_id, orderId, tid]
          );
          if (!active.rows.length) {
            await client.query(`UPDATE restaurant_tables SET status='available' WHERE id=$1 AND tenant_id=$2`, [o.table_id, tid]);
            // Clear PIN session
            await client.query(
              `UPDATE restaurant_tables SET pin_hash=NULL, pin_email=NULL, pin_phone=NULL,
                      pin_session_token=NULL, session_customer_name=NULL
               WHERE id=$1 AND tenant_id=$2`,
              [o.table_id, tid]
            );
          }
        }
      }
    });

    const updated = await query(
      `SELECT o.*,p.payment_mode,p.amount AS paid_amount,p.paid_at
       FROM orders o LEFT JOIN payments p ON p.order_id=o.id
       WHERE o.id=$1 AND o.tenant_id=$2 ORDER BY p.paid_at DESC LIMIT 1`, [orderId, tid]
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
      WHERE o.id=$1 AND o.tenant_id = $2`, [req.params.id, tid,
        process.env.HOTEL_NAME    || 'Hotel',
        process.env.HOTEL_ADDRESS || '',
        process.env.HOTEL_PHONE   || '',
        process.env.HOTEL_GST     || '']);
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Order not found' });
    const order = r.rows[0];
    // order_id from tenant-validated order above — safe to query by FK
    const items    = await query('SELECT * FROM order_items WHERE order_id=$1 ORDER BY created_at', [order.id]);
    const payments = await query(
      `SELECT p.*,u.name AS processed_by_name FROM payments p LEFT JOIN users u ON u.id=p.processed_by WHERE p.order_id=$1`,
      [order.id]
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
      `SELECT * FROM rooms WHERE id=$1 AND tenant_id = $2`,
      [room_id, tid]
    );
    if (!rm.rows.length)
      return res.status(404).json({ success:false, error:'Room not found' });

    const room = rm.rows[0];

    if (!room.check_in_date)
      return res.json({ success:true, data:{ room, nights:0, rate_per_night:room.rate_per_night, advance_payment:parseFloat(room.advance_payment||0), food_due:0, food_orders:[], total_due:0, net_due:0 } });

    const nights = Math.max(
      1,
      Math.floor((new Date() - new Date(room.check_in_date)) / (1000*60*60*24))
    );

    const roomRent    = parseFloat(room.rate_per_night||0) * nights;
    const advancePaid = parseFloat(room.advance_payment||0);
    const netDue      = Math.max(0, roomRent - advancePaid);

    // Fetch room-service food orders for the CURRENT stay only (from check-in date)
    // Use DATE comparison to avoid timezone edge cases
    const foodOrdersR = await query(
      `SELECT o.id, o.order_number, o.status, o.payment_status,
              o.total_amount, o.subtotal, o.tax_amount, o.notes, o.created_at
       FROM orders o
       WHERE o.room_id=$1 AND o.tenant_id=$2
         AND o.status NOT IN ('cancelled')
         AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date >= $3::date
       ORDER BY o.created_at ASC`,
      [room_id, tid, room.check_in_date]
    );

    const foodOrders = [];
    for (const ord of foodOrdersR.rows) {
      const itemsR = await query(
        `SELECT item_name, quantity, unit_price, gst_percent, subtotal, tax_amount
         FROM order_items WHERE order_id=$1 ORDER BY created_at`,
        [ord.id]
      );
      foodOrders.push({ ...ord, items: itemsR.rows });
    }

    // food_due = all room-service orders that are charged to room (payment_status = 'room_charge')
    // plus any that are still pending — these all get settled at checkout
    const foodDue = foodOrders
      .filter(o => ['room_charge', 'pending'].includes(o.payment_status))
      .reduce((s, o) => s + parseFloat(o.total_amount || 0), 0);

    const grandTotal = netDue + foodDue;

    res.json({
      success:true,
      data:{
        room,
        nights,
        rate_per_night:       parseFloat(room.rate_per_night||0),
        advance_payment:      advancePaid,
        advance_payment_mode: room.advance_payment_mode,
        room_rent:            +roomRent.toFixed(2),
        total_due:            +netDue.toFixed(2),    // backward compat (room rent balance only)
        net_due:              +netDue.toFixed(2),
        gross_due:            +roomRent.toFixed(2),
        food_due:             +foodDue.toFixed(2),
        food_orders:          foodOrders,
        grand_total:          +grandTotal.toFixed(2),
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
    const {
      payment_mode,
      transaction_reference = '',
      check_in_date:  reqCheckIn,
      check_out_date: reqCheckOut,
      confirmed_nights: reqNights,
    } = req.body;
    const tid = req.tenantId;

    const validModes = ['cash', 'card', 'upi', 'room_charge', 'online', 'wallet'];
    if (!payment_mode || !validModes.includes(payment_mode))
      return res.status(422).json({ success:false, error:`Invalid payment_mode. Allowed: ${validModes.join(', ')}` });

    const rm = await query(
      `SELECT * FROM rooms WHERE id=$1 AND tenant_id = $2`,
      [room_id, tid]
    );
    if (!rm.rows.length)
      return res.status(404).json({ success:false, error:'Room not found' });

    const room = rm.rows[0];

    if (!room.check_in_date)
      return res.status(400).json({ success:false, error:'Room is not checked in' });

    // Use confirmed dates from frontend (staff may have corrected them).
    // Fall back to DB dates if not provided.
    const effectiveCheckIn  = reqCheckIn  || room.check_in_date;
    const effectiveCheckOut = reqCheckOut || room.check_out_date || new Date().toISOString().slice(0, 10);

    // Nights: use frontend-confirmed value if provided, otherwise calculate
    const nights = reqNights
      ? Math.max(1, parseInt(reqNights))
      : Math.max(1, Math.floor((new Date(effectiveCheckOut) - new Date(effectiveCheckIn)) / (1000*60*60*24)));

    const roomRent    = parseFloat(room.rate_per_night || 0) * nights;
    const advancePaid = parseFloat(room.advance_payment || 0);
    const balanceDue  = Math.max(0, roomRent - advancePaid);

    // Fetch unsettled food orders for the CURRENT stay only (from check-in date)
    // Includes 'room_charge' (added to bill) and 'pending' — excludes already paid and cancelled
    const pendingOrders = await query(
      `SELECT id, total_amount FROM orders
       WHERE room_id=$1 AND tenant_id=$2
         AND payment_status IN ('room_charge','pending')
         AND status NOT IN ('cancelled')
         AND (created_at AT TIME ZONE 'Asia/Kolkata')::date >= $3::date`,
      [room_id, tid, effectiveCheckIn]
    );
    const foodDue = pendingOrders.rows.reduce((s, o) => s + parseFloat(o.total_amount || 0), 0);
    const grandTotal = balanceDue + foodDue;

    await withTransaction(async (client) => {
      // ── 1. Settle all pending food orders ────────────────
      for (const order of pendingOrders.rows) {
        await client.query(
          `INSERT INTO payments (order_id, payment_mode, amount, transaction_reference, processed_by)
           VALUES ($1,$2,$3,$4,$5)`,
          [order.id, payment_mode, parseFloat(order.total_amount), transaction_reference, req.user.id]
        );
        await client.query(
          `UPDATE orders SET payment_status='paid', status='completed', updated_at=NOW() WHERE id=$1 AND tenant_id=$2`,
          [order.id, tid]
        );
      }

      // ── 2. Create room-rent payment record (if balance > 0) ──
      if (balanceDue > 0.005) {
        const orderNum = `ROOM-${room.room_number}-${Date.now()}`;
        const rentOrderR = await client.query(
          `INSERT INTO orders
             (order_number, order_type, room_id, status, payment_status,
              subtotal, tax_amount, total_amount, notes, tenant_id)
           VALUES ($1,'room-service',$2,'completed','paid',$3,0,$3,$4,$5)
           RETURNING id`,
          [orderNum, room_id, +balanceDue.toFixed(2),
           `Room rent balance — checkout ${new Date().toISOString().slice(0,10)}`, tid]
        );
        await client.query(
          `INSERT INTO payments (order_id, payment_mode, amount, transaction_reference, processed_by)
           VALUES ($1,$2,$3,$4,$5)`,
          [rentOrderR.rows[0].id, payment_mode, +balanceDue.toFixed(2), transaction_reference, req.user.id]
        );
      }

      // ── 3. Log stay history before clearing room ─────────
      if (room.guest_name) {
        await client.query(
          `INSERT INTO guest_stay_log
             (tenant_id, room_id, room_number, room_type, floor,
              guest_name, guest_phone, check_in_date, check_out_date,
              actual_checkout_at, nights_stayed, rate_per_night,
              advance_payment, advance_payment_mode,
              balance_paid, payment_mode, total_collected,
              checkout_by, checkout_type, notes)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW(),$10,$11,$12,$13,$14,$15,$16,$17,'settle',$18)`,
          [
            tid, room.id, room.room_number, room.room_type, room.floor,
            room.guest_name, room.guest_phone,
            effectiveCheckIn, effectiveCheckOut,
            nights, parseFloat(room.rate_per_night || 0),
            advancePaid, room.advance_payment_mode,
            +balanceDue.toFixed(2), payment_mode, +grandTotal.toFixed(2),
            req.user?.id || null,
            room.notes || null,
          ]
        );
      }

      // ── 4. Vacate room — clear all guest data and PIN session ─
      await client.query(
        `UPDATE rooms
         SET status='vacant',
             guest_name=NULL, guest_phone=NULL,
             check_in_date=NULL, check_out_date=NULL,
             advance_payment=0, advance_payment_mode=NULL,
             advance_payment_ref=NULL, advance_paid_at=NULL,
             pin_hash=NULL, pin_email=NULL,
             pin_session_token=NULL, session_guest_name=NULL,
             updated_at=NOW()
         WHERE id=$1 AND tenant_id = $2`,
        [room_id, tid]
      );
    });

    res.json({
      success: true,
      message: 'Room settled and checked out',
      total_room_rent:    +roomRent.toFixed(2),
      advance_collected:  +advancePaid.toFixed(2),
      balance_collected:  +balanceDue.toFixed(2),
      food_dues_settled:  +foodDue.toFixed(2),
      total_collected:    +grandTotal.toFixed(2),
    });

  } catch (err) {
    logger.error('Settle ledger:', err);
    res.status(500).json({ success:false, error:'Failed to settle ledger' });
  }
}

// ── Admin: Approve QR payment + activate order ─────────────
// Called by admin/cashier after verifying customer's payment proof.
// Transitions order from awaiting_payment → new (kitchen picks it up).
async function approveQRPayment(req, res) {
  try {
    const orderId = req.params.id;
    const tid     = req.tenantId;
    const { payment_mode = 'cash', transaction_reference = '' } = req.body;

    const validModes = ['cash', 'card', 'upi', 'online', 'wallet'];
    if (!validModes.includes(payment_mode))
      return res.status(422).json({ success:false, error:`Invalid payment_mode. Allowed: ${validModes.join(', ')}` });

    await withTransaction(async (client) => {
      const r = await client.query(
        `SELECT * FROM orders WHERE id=$1 AND tenant_id=$2 FOR UPDATE`,
        [orderId, tid]
      );
      if (!r.rows.length)
        throw Object.assign(new Error('Order not found'), { status: 404 });

      const order = r.rows[0];
      if (order.status !== 'awaiting_payment')
        throw Object.assign(new Error('Order is not awaiting payment'), { status: 409 });

      const amount = parseFloat(order.total_amount);

      // Record payment
      await client.query(
        `INSERT INTO payments (order_id, payment_mode, amount, transaction_reference, processed_by)
         VALUES ($1,$2,$3,$4,$5)`,
        [orderId, payment_mode, amount, transaction_reference, req.user.id]
      );

      // Activate order → kitchen queue
      await client.query(
        `UPDATE orders SET status='new', payment_status='paid', updated_at=NOW()
         WHERE id=$1 AND tenant_id=$2`,
        [orderId, tid]
      );
    });

    const updated = await query(
      `SELECT o.*, p.payment_mode, p.amount AS paid_amount, p.paid_at
       FROM orders o LEFT JOIN payments p ON p.order_id=o.id
       WHERE o.id=$1 AND o.tenant_id=$2 ORDER BY p.paid_at DESC LIMIT 1`,
      [orderId, tid]
    );

    res.json({ success: true, data: updated.rows[0] });
  } catch (err) {
    logger.error('approveQRPayment:', err);
    res.status(err.status || 500).json({ success: false, error: err.message || 'Approval failed' });
  }
}

module.exports = { recordPayment, getInvoice, getRoomLedger, settleRoomLedger, approveQRPayment };