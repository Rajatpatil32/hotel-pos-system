const { query } = require('../config/database');
const waService = require('../services/whatsappService');
const { logger } = require('../utils/logger');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const emailService = require('../services/emailService');

// ── List Rooms ─────────────────────────────────────────────
async function getRooms(req, res) {
  try {
    const { status } = req.query;
    let sql = `
      SELECT r.*,
        s.name  AS assigned_staff_name,
        s.phone_number AS assigned_staff_phone,
        s.id    AS assigned_staff_id
      FROM rooms r
      LEFT JOIN staff s ON s.id = r.assigned_staff_id
      WHERE r.tenant_id = $1`;
    const p = [req.tenantId];
    if (status) { p.push(status); sql += ` AND r.status=$${p.length}`; }
    sql += ` ORDER BY r.room_number`;
    const r = await query(sql, p);
    res.json({ success:true, data:r.rows });
  } catch(e) {
    logger.error('getRooms:', e);
    res.status(500).json({ success:false, error:'Failed to fetch rooms' });
  }
}

// ── Create Room ────────────────────────────────────────────
async function createRoom(req, res) {
  try {
    const { room_number, room_type='standard', floor=1, rate_per_night=0, qr_token } = req.body;
    if (!room_number?.toString().trim())
      return res.status(422).json({ success:false, error:'Room number is required' });

    // Generate a cryptographically secure QR token
    const { randomUUID } = require('crypto');
    const token = qr_token || randomUUID();

    const r = await query(
      `INSERT INTO rooms (room_number, room_type, floor, rate_per_night, qr_token, status, tenant_id)
       VALUES ($1, $2, $3, $4, $5, 'vacant', $6) RETURNING *`,
      [room_number.toString().trim(), room_type, floor, rate_per_night, token, req.tenantId]
    );
    res.status(201).json({ success:true, data:r.rows[0] });
  } catch(e) {
    if (e.code === '23505') return res.status(409).json({ success:false, error:'Room number already exists' });
    logger.error('createRoom:', e);
    res.status(500).json({ success:false, error:'Failed to create room' });
  }
}

// ── Update Room ────────────────────────────────────────────
async function updateRoom(req, res) {
  try {
    const { room_number, room_type, floor, rate_per_night } = req.body;
    const r = await query(
      `UPDATE rooms SET
         room_number   = COALESCE($1, room_number),
         room_type     = COALESCE($2, room_type),
         floor         = COALESCE($3, floor),
         rate_per_night= COALESCE($4, rate_per_night),
         updated_at    = NOW()
       WHERE id=$5 AND tenant_id = $6 AND status='vacant' RETURNING *`,
      [room_number, room_type, floor, rate_per_night, req.params.id, req.tenantId]
    );
    if (!r.rows.length) {
      // Check if exists but occupied
      const exists = await query('SELECT status FROM rooms WHERE id=$1 AND tenant_id = $2', [req.params.id, req.tenantId]);
      if (exists.rows.length && exists.rows[0].status !== 'vacant')
        return res.status(409).json({ success:false, error:'Cannot edit an occupied or maintenance room. Check out the guest first.' });
      return res.status(404).json({ success:false, error:'Room not found' });
    }
    res.json({ success:true, data:r.rows[0] });
  } catch(e) {
    if (e.code === '23505') return res.status(409).json({ success:false, error:'Room number already exists' });
    logger.error('updateRoom:', e);
    res.status(500).json({ success:false, error:'Failed to update room' });
  }
}

// ── Delete Room ────────────────────────────────────────────
async function deleteRoom(req, res) {
  try {
    // Block if occupied or has pending orders
    const occupied = await query(
      `SELECT id FROM rooms WHERE id=$1 AND tenant_id = $2 AND status='occupied'`,
      [req.params.id, req.tenantId]
    );
    if (occupied.rows.length)
      return res.status(409).json({ success:false, error:'Cannot delete an occupied room. Check out the guest first.' });

    const hasOrders = await query(
      `SELECT id FROM orders WHERE room_id=$1 AND tenant_id=$2 AND status NOT IN ('completed','cancelled') LIMIT 1`,
      [req.params.id, req.tenantId]
    );
    if (hasOrders.rows.length)
      return res.status(409).json({ success:false, error:'Room has active orders. Complete them before deleting.' });

    await query('DELETE FROM rooms WHERE id=$1 AND tenant_id = $2', [req.params.id, req.tenantId]);
    res.json({ success:true });
  } catch(e) {
    logger.error('deleteRoom:', e);
    res.status(500).json({ success:false, error:'Failed to delete room' });
  }
}

// ── Check In ───────────────────────────────────────────────
async function checkIn(req, res) {
  try {
    const {
      guest_name, guest_phone, check_in_date, check_out_date,
      advance_payment=0, advance_payment_mode=null, advance_payment_ref=null
    } = req.body;
    const r = await query(
      `UPDATE rooms SET
         status='occupied', guest_name=$1, guest_phone=$2,
         check_in_date=$3, check_out_date=$4,
         advance_payment=$5:: numeric, advance_payment_mode=$6, advance_payment_ref=$7,
         advance_paid_at=CASE WHEN $5:: numeric > 0 THEN NOW() ELSE NULL END,
         updated_at=NOW()
       WHERE id=$8 AND tenant_id = $9 AND status='vacant' RETURNING *`,
      [guest_name, guest_phone||null, check_in_date, check_out_date,
       parseFloat(advance_payment)||0, advance_payment_mode||null, advance_payment_ref||null,
       req.params.id, req.tenantId]
    );
    if (!r.rows.length) return res.status(409).json({ success:false, error:'Room not available for check-in (may be occupied or in maintenance)' });
    res.json({ success:true, data:r.rows[0] });
  } catch(e) {
    logger.error('checkIn:', e);
    res.status(500).json({ success:false, error:'Check-in failed. Please try again.' });
  }
}

// ── Check Out ──────────────────────────────────────────────
// IMPORTANT: Direct checkout is only allowed when:
//   1. No unpaid food/room-service orders exist for this room
//   2. Room rent balance is zero (fully covered by advance)
// If either condition fails, redirect to "Settle & Check Out" flow.
async function checkOut(req, res) {
  try {
    const existing = await query(
      'SELECT * FROM rooms WHERE id=$1 AND tenant_id = $2',
      [req.params.id, req.tenantId]
    );
    if (!existing.rows.length) return res.status(404).json({ success:false, error:'Room not found' });
    const prevRoom = existing.rows[0];

    // ── GUARD 1: Unpaid food / room-service orders ──────────
    const unpaidOrders = await query(
      `SELECT COUNT(*)::int AS cnt FROM orders
       WHERE room_id=$1 AND tenant_id=$2
         AND payment_status NOT IN ('paid','room_charge','cancelled')
         AND status NOT IN ('completed','cancelled')`,
      [req.params.id, req.tenantId]
    );
    if (unpaidOrders.rows[0].cnt > 0) {
      return res.status(422).json({
        success: false,
        error: `This room has ${unpaidOrders.rows[0].cnt} unpaid order(s). Please use "Settle & Check Out" to collect payment first.`,
        code: 'UNPAID_ORDERS',
      });
    }

    // ── GUARD 2: Outstanding room rent balance ──────────────
    if (prevRoom.check_in_date && parseFloat(prevRoom.rate_per_night || 0) > 0) {
      const nights = Math.max(1, Math.floor(
        (new Date() - new Date(prevRoom.check_in_date)) / (1000 * 60 * 60 * 24)
      ));
      const roomRent    = parseFloat(prevRoom.rate_per_night) * nights;
      const advancePaid = parseFloat(prevRoom.advance_payment || 0);
      const balanceDue  = roomRent - advancePaid;

      if (balanceDue > 0.5) { // 0.5 tolerance for rounding
        return res.status(422).json({
          success: false,
          error: `Room rent balance of ₹${balanceDue.toFixed(0)} is outstanding. Please use "Settle & Check Out" to collect payment first.`,
          code: 'UNPAID_RENT',
          balance_due: +balanceDue.toFixed(2),
        });
      }
    }

    // ── Log the stay before clearing ────────────────────────
    const { withTransaction } = require('../config/database');
    await withTransaction(async (client) => {
      if (prevRoom.guest_name && prevRoom.check_in_date) {
        const nights = prevRoom.check_in_date
          ? Math.max(1, Math.floor((new Date() - new Date(prevRoom.check_in_date)) / 86400000))
          : null;
        await client.query(
          `INSERT INTO guest_stay_log
             (tenant_id, room_id, room_number, room_type, floor,
              guest_name, guest_phone, check_in_date, check_out_date,
              actual_checkout_at, nights_stayed, rate_per_night,
              advance_payment, advance_payment_mode,
              balance_paid, total_collected, checkout_by, checkout_type, notes)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW(),$10,$11,$12,$13,0,$12,$14,'direct',$15)`,
          [
            req.tenantId, prevRoom.id, prevRoom.room_number, prevRoom.room_type, prevRoom.floor,
            prevRoom.guest_name, prevRoom.guest_phone, prevRoom.check_in_date, prevRoom.check_out_date,
            nights, parseFloat(prevRoom.rate_per_night || 0),
            parseFloat(prevRoom.advance_payment || 0), prevRoom.advance_payment_mode,
            req.user?.id || null,
            prevRoom.notes || null,
          ]
        );
      }

      await client.query(
        `UPDATE rooms SET status='vacant', guest_name=NULL, guest_phone=NULL,
           check_in_date=NULL, check_out_date=NULL,
           advance_payment=0, advance_payment_mode=NULL, advance_payment_ref=NULL, advance_paid_at=NULL,
           pin_hash=NULL, pin_email=NULL, pin_session_token=NULL, session_guest_name=NULL,
           updated_at=NOW()
         WHERE id=$1 AND tenant_id = $2`,
        [req.params.id, req.tenantId]
      );
    });

    res.json({ success:true });

    // Fire WA cleaning notification (async — don't block response)
    waService.triggerCheckoutCleaning({ room: prevRoom, tenantId: req.tenantId });
  } catch(e) {
    logger.error('checkOut:', e);
    res.status(500).json({ success:false, error:'Check-out failed. Please try again.' });
  }
}

// ── Update Room Status ─────────────────────────────────────
async function updateRoomStatus(req, res) {
  try {
    const { status } = req.body;
    const valid = ['vacant','occupied','maintenance','cleaning'];
    if (!valid.includes(status))
      return res.status(422).json({ success:false, error:'Status must be vacant, occupied, maintenance, or cleaning' });

    const r = await query(
      `UPDATE rooms SET status=$1, updated_at=NOW() WHERE id=$2 AND tenant_id = $3 RETURNING *`,
      [status, req.params.id, req.tenantId]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Room not found' });
    res.json({ success:true, data:r.rows[0] });
  } catch(e) {
    logger.error('updateRoomStatus:', e);
    res.status(500).json({ success:false, error:'Failed to update room status' });
  }
}

// ── Room Dues (for all occupied rooms) ────────────────────
async function getAllRoomDues(req, res) {
  try {
    const r = await query(
      `SELECT
         rm.id, rm.room_number, rm.guest_name, rm.guest_phone,
         rm.check_in_date, rm.check_out_date,
         rm.rate_per_night,
         COALESCE(rm.advance_payment, 0) AS advance_payment,
         rm.advance_payment_mode,
         GREATEST((CURRENT_DATE - rm.check_in_date)::int, 1) AS nights_stayed,
         (rm.rate_per_night * GREATEST((CURRENT_DATE - rm.check_in_date)::int, 1)) AS room_rent,
         GREATEST(
           (rm.rate_per_night * GREATEST((CURRENT_DATE - rm.check_in_date)::int, 1))
           - COALESCE(rm.advance_payment, 0),
           0
         ) AS balance_due
       FROM rooms rm
       WHERE rm.status='occupied' AND rm.tenant_id = $1
       ORDER BY rm.room_number`,
      [req.tenantId]
    );
    // Rename balance_due to total_due for backward compat with dashboard
    const rows = r.rows.map(row => ({
      ...row,
      total_due: parseFloat(row.balance_due),
    }));
    res.json({ success:true, data:rows });
  } catch(e) {
    logger.error('getAllRoomDues:', e);
    res.status(500).json({ success:false, error:'Failed to fetch room dues' });
  }
}

// ── Public: Get room by QR token (no auth) ─────────────────
// Used by customer to identify their room when scanning QR
async function getRoomByQR(req, res) {
  try {
    const { qrToken } = req.params;
    const r = await query(
      `SELECT rm.id, rm.room_number, rm.room_type, rm.floor, rm.status, rm.guest_name, rm.tenant_id,
              t.slug AS tenant_slug, t.name AS hotel_name
       FROM rooms rm
       LEFT JOIN tenants t ON t.id = rm.tenant_id
       WHERE rm.qr_token = $1`,
      [qrToken]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Invalid QR code or room not found' });
    const room = r.rows[0];
    if (room.status !== 'occupied')
      return res.status(422).json({ success:false, error:'This room is not currently occupied' });
    res.json({ success:true, data:{ ...room, hotel_name: room.hotel_name || process.env.HOTEL_NAME || 'Hotel' } });
  } catch(e) {
    logger.error('getRoomByQR:', e);
    res.status(500).json({ success:false, error:'Failed to load room information' });
  }
}

// ── Public: Create room request (no auth — customer via QR) ─
async function createPublicRoomRequest(req, res) {
  try {
    const { qrToken } = req.params;
    const { category='general', priority='normal', title, description, customer_name, session_token } = req.body;

    if (!title?.trim()) return res.status(422).json({ success:false, error:'Request title is required' });

    const r = await query(
      `SELECT id, room_number, status, tenant_id, pin_session_token, session_guest_name
       FROM rooms WHERE qr_token = $1`,
      [qrToken]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Invalid QR code' });
    const room = r.rows[0];

    if (room.status !== 'occupied')
      return res.status(422).json({ success:false, error:'This room is not currently occupied' });

    // Enforce session token when room has an active PIN session
    if (room.pin_session_token) {
      if (!session_token || session_token !== room.pin_session_token) {
        return res.status(403).json({ success:false, error:'Please verify your PIN first.', pin_required:true });
      }
    }

    const guestName = room.session_guest_name || customer_name?.trim() || 'Guest';

    const req2 = await query(
      `INSERT INTO room_requests (room_id, category, priority, title, description, raised_by, tenant_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [room.id, category, priority, title.trim(), description?.trim()||null, guestName, room.tenant_id]
    );
    res.status(201).json({ success:true, data:req2.rows[0], room_number:room.room_number });
  } catch(e) {
    logger.error('createPublicRoomRequest:', e);
    res.status(500).json({ success:false, error:'Failed to submit request. Please try again.' });
  }
}

// ── Public: List requests for a room (customer view via QR) ─
async function getPublicRoomRequests(req, res) {
  try {
    const { qrToken } = req.params;
    const { session_token } = req.query;

    const r = await query(
      `SELECT id AS room_id, room_number, status, pin_session_token
       FROM rooms WHERE qr_token = $1`,
      [qrToken]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Invalid QR code' });
    const room = r.rows[0];

    // Enforce session token when room has an active PIN session
    if (room.pin_session_token) {
      if (!session_token || session_token !== room.pin_session_token) {
        return res.status(403).json({ success:false, error:'Please verify your PIN to view requests.', pin_required:true });
      }
    }

    const requests = await query(
      `SELECT id, category, priority, title, description, status, raised_by, created_at, resolved_at
       FROM room_requests WHERE room_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [room.room_id]
    );
    res.json({ success:true, data:requests.rows, room_number:room.room_number });
  } catch(e) {
    logger.error('getPublicRoomRequests:', e);
    res.status(500).json({ success:false, error:'Failed to load requests' });
  }
}


// ── Update Guest Info (works on occupied rooms) ────────────
async function updateGuestInfo(req, res) {
  try {
    const {
      guest_name, guest_phone,
      check_in_date, check_out_date,
      rate_per_night, notes,
    } = req.body;

    // Build dynamic SET clause — only update provided fields
    const sets = ['updated_at=NOW()'];
    const p    = [];

    if (guest_name     !== undefined) { p.push(guest_name);     sets.push(`guest_name=$${p.length}`); }
    if (guest_phone    !== undefined) { p.push(guest_phone||null); sets.push(`guest_phone=$${p.length}`); }
    if (check_in_date  !== undefined) { p.push(check_in_date);  sets.push(`check_in_date=$${p.length}`); }
    if (check_out_date !== undefined) { p.push(check_out_date); sets.push(`check_out_date=$${p.length}`); }
    if (rate_per_night !== undefined) { p.push(rate_per_night); sets.push(`rate_per_night=$${p.length}`); }
    if (notes          !== undefined) { p.push(notes||null);    sets.push(`notes=$${p.length}`); }

    if (sets.length === 1) {
      return res.status(422).json({ success:false, error:'No fields to update' });
    }

    p.push(req.params.id);
    p.push(req.tenantId);

    const r = await query(
      `UPDATE rooms SET ${sets.join(',')}
       WHERE id=$${p.length-1} AND tenant_id=$${p.length}
       RETURNING *`,
      p
    );

    if (!r.rows.length)
      return res.status(404).json({ success:false, error:'Room not found' });

    res.json({ success:true, data:r.rows[0] });
  } catch(e) {
    logger.error('updateGuestInfo:', e);
    res.status(500).json({ success:false, error:'Failed to update guest info' });
  }
}

// ── Public: Get Room Status (PIN session check) ───────────────
async function getRoomStatus(req, res) {
  try {
    const { qrToken } = req.params;
    const { session_token } = req.query;

    const r = await query(
      `SELECT rm.id, rm.room_number, rm.room_type, rm.floor, rm.status,
              rm.guest_name, rm.pin_session_token, rm.pin_hash, rm.pin_email,
              rm.session_guest_name, rm.tenant_id,
              t.name AS hotel_name, t.slug AS tenant_slug
       FROM rooms rm
       LEFT JOIN tenants t ON t.id = rm.tenant_id
       WHERE rm.qr_token = $1`,
      [qrToken]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Invalid QR code' });
    const room = r.rows[0];

    if (room.status !== 'occupied') {
      return res.json({ success:true, data:{ status:'vacant', room_number:room.room_number } });
    }

    // CASE 1: Active PIN session — validate token
    if (room.pin_session_token) {
      if (session_token && session_token === room.pin_session_token) {
        // Valid session — fetch active orders for this room
        const ordersR = await query(
          `SELECT o.id, o.order_number, o.status, o.payment_status,
                  o.total_amount, o.created_at
           FROM orders o
           WHERE o.room_id=$1 AND o.tenant_id=$2
             AND o.status NOT IN ('completed','cancelled')
           ORDER BY o.created_at DESC LIMIT 1`,
          [room.id, room.tenant_id]
        );
        let activeOrder = null;
        if (ordersR.rows.length) {
          activeOrder = ordersR.rows[0];
          const itemsR = await query(
            'SELECT item_name, quantity, unit_price, subtotal, tax_amount FROM order_items WHERE order_id=$1 ORDER BY created_at',
            [activeOrder.id]
          );
          activeOrder.items = itemsR.rows;
        }
        return res.json({
          success:true,
          data:{
            status:'session_active',
            session_token: room.pin_session_token,
            room_number: room.room_number,
            room_type: room.room_type,
            floor: room.floor,
            guest_name: room.session_guest_name || room.guest_name,
            hotel_name: room.hotel_name || process.env.HOTEL_NAME || 'Hotel',
            active_order: activeOrder,
          }
        });
      }
      // No/wrong token — room occupied, ask for PIN
      return res.json({
        success:true,
        data:{
          status:'pin_required',
          room_number: room.room_number,
          message:'This room is occupied. Enter your PIN to access room services.',
        }
      });
    }

    // CASE 2: Occupied but no PIN session yet — first scan
    return res.json({
      success:true,
      data:{
        status:'available',
        room_number: room.room_number,
        room_type: room.room_type,
        floor: room.floor,
        hotel_name: room.hotel_name || process.env.HOTEL_NAME || 'Hotel',
      }
    });
  } catch(e) {
    logger.error('getRoomStatus:', e);
    res.status(500).json({ success:false, error:'Failed to get room status' });
  }
}

// ── Public: Request Room PIN ──────────────────────────────────
async function requestRoomPin(req, res) {
  try {
    const { qrToken } = req.params;
    const { email, name, phone } = req.body;

    if (!email || !name)
      return res.status(422).json({ success:false, error:'Name and email are required' });

    const safeName  = String(name).trim().slice(0, 100);
    const safeEmail = String(email).trim().slice(0, 200).toLowerCase();
    const safePhone = String(phone || '').replace(/\D/g, '').slice(0, 20);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(safeEmail))
      return res.status(422).json({ success:false, error:'Valid email is required' });

    const r = await query(
      `SELECT id, room_number, status, tenant_id, pin_session_token, pin_email
       FROM rooms WHERE qr_token = $1`,
      [qrToken]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Invalid QR code' });
    const room = r.rows[0];

    if (room.status !== 'occupied')
      return res.status(422).json({ success:false, error:'This room is not currently occupied' });

    // If session active and email doesn't match — reject
    if (room.pin_session_token && room.pin_email && safeEmail !== room.pin_email) {
      return res.status(403).json({
        success:false,
        error:'This room is registered under a different guest. Please contact the front desk.',
      });
    }

    // Generate PIN and store hash (keep pin_hash alive for rescan re-verification)
    const pin = String(Math.floor(100000 + Math.random() * 900000));
    const pinHash = await bcrypt.hash(pin, 10);

    if (room.pin_session_token) {
      // Re-send PIN for existing session (rescan flow)
      await query(
        `UPDATE rooms SET pin_hash=$1 WHERE id=$2 AND tenant_id=$3`,
        [pinHash, room.id, room.tenant_id]
      );
    } else {
      // First-time setup
      await query(
        `UPDATE rooms
         SET pin_hash=$1, pin_email=$2, session_guest_name=$3
         WHERE id=$4 AND tenant_id=$5`,
        [pinHash, safeEmail, safeName, room.id, room.tenant_id]
      );
    }

    // Get hotel name for email
    const tenantR = await query('SELECT name FROM tenants WHERE id=$1', [room.tenant_id]).catch(() => ({ rows: [] }));
    const hotelName = tenantR.rows[0]?.name || process.env.HOTEL_NAME || 'Hotel';

    const result = await emailService.sendPinEmail(safeEmail, pin, `Room ${room.room_number}`, hotelName);

    const response = {
      success:true,
      message: room.pin_session_token
        ? 'PIN sent to your email. Enter it to access your room services.'
        : 'PIN sent to your email. Use it to access room services.',
      email_masked: safeEmail.replace(/^(.{2})(.*)(@.*)$/, '$1***$3'),
      resuming: !!room.pin_session_token,
    };
    if (result?.fallback) response._dev_pin = pin;

    res.json(response);
  } catch(e) {
    logger.error('requestRoomPin:', e);
    res.status(500).json({ success:false, error:'Failed to send PIN. Please try again.' });
  }
}

// ── Public: Verify Room PIN ───────────────────────────────────
async function verifyRoomPin(req, res) {
  try {
    const { qrToken } = req.params;
    const { pin } = req.body;

    if (!pin || typeof pin !== 'string')
      return res.status(422).json({ success:false, error:'PIN is required' });

    const r = await query(
      `SELECT id, room_number, pin_hash, pin_session_token, session_guest_name, tenant_id
       FROM rooms WHERE qr_token = $1`,
      [qrToken]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Invalid QR code' });
    const room = r.rows[0];

    if (!room.pin_hash)
      return res.status(400).json({ success:false, error:'No PIN request found. Please request a PIN first.' });

    const valid = await bcrypt.compare(pin.trim(), room.pin_hash);
    if (!valid)
      return res.status(401).json({ success:false, error:'Incorrect PIN. Please check your email and try again.' });

    // Returning guest (rescan) — return existing session token
    if (room.pin_session_token) {
      return res.json({
        success:true,
        data:{
          session_token: room.pin_session_token,
          guest_name: room.session_guest_name,
          room_number: room.room_number,
          resuming:true,
        }
      });
    }

    // First-time verify — activate session (keep pin_hash for future rescans)
    const sessionToken = uuidv4();
    await query(
      `UPDATE rooms SET pin_session_token=$1 WHERE id=$2 AND tenant_id=$3`,
      [sessionToken, room.id, room.tenant_id]
    );

    res.json({
      success:true,
      data:{
        session_token: sessionToken,
        guest_name: room.session_guest_name,
        room_number: room.room_number,
        resuming:false,
      }
    });
  } catch(e) {
    logger.error('verifyRoomPin:', e);
    res.status(500).json({ success:false, error:'PIN verification failed. Please try again.' });
  }
}

// ── Public: Get food order history for a room (session-gated) ─
async function getPublicRoomOrders(req, res) {
  try {
    const { qrToken } = req.params;
    const { session_token } = req.query;

    const r = await query(
      `SELECT id, room_number, status, pin_session_token, tenant_id
       FROM rooms WHERE qr_token = $1`,
      [qrToken]
    );
    if (!r.rows.length) return res.status(404).json({ success: false, error: 'Invalid QR code' });
    const room = r.rows[0];

    // Enforce session token
    if (room.pin_session_token) {
      if (!session_token || session_token !== room.pin_session_token) {
        return res.status(403).json({ success: false, error: 'Please verify your PIN to view orders.', pin_required: true });
      }
    }

    const ordersR = await query(
      `SELECT o.id, o.order_number, o.status, o.payment_status,
              o.total_amount, o.created_at
       FROM orders o
       WHERE o.room_id = $1 AND o.tenant_id = $2
       ORDER BY o.created_at DESC LIMIT 20`,
      [room.id, room.tenant_id]
    );

    // Attach items to each order
    const orders = [];
    for (const ord of ordersR.rows) {
      const itemsR = await query(
        'SELECT item_name, quantity, unit_price, subtotal, tax_amount FROM order_items WHERE order_id=$1 ORDER BY created_at',
        [ord.id]
      );
      orders.push({ ...ord, items: itemsR.rows });
    }

    res.json({ success: true, data: orders });
  } catch(e) {
    logger.error('getPublicRoomOrders:', e);
    res.status(500).json({ success: false, error: 'Failed to load order history' });
  }
}

async function bulkDeleteRooms(req, res) {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0)
      return res.status(422).json({ success: false, error: 'ids array is required' });

    // Find which rooms are occupied or have active orders — single queries
    const occupiedCheck = await query(
      `SELECT id FROM rooms WHERE id = ANY($1::uuid[]) AND tenant_id=$2 AND status='occupied'`,
      [ids, req.tenantId]
    );
    const activeOrderCheck = await query(
      `SELECT DISTINCT room_id FROM orders
       WHERE room_id = ANY($1::uuid[]) AND tenant_id=$2 AND status NOT IN ('completed','cancelled')`,
      [ids, req.tenantId]
    );

    const blockedIds = new Set([
      ...occupiedCheck.rows.map(r => r.id),
      ...activeOrderCheck.rows.map(r => r.room_id),
    ]);

    const deletableIds = ids.filter(id => !blockedIds.has(id));
    let deleted = 0;
    if (deletableIds.length > 0) {
      const r = await query(
        `DELETE FROM rooms WHERE id = ANY($1::uuid[]) AND tenant_id=$2`,
        [deletableIds, req.tenantId]
      );
      deleted = r.rowCount;
    }

    res.json({
      success: true,
      deleted,
      skipped: blockedIds.size,
      skipped_ids: [...blockedIds],
      message: blockedIds.size > 0
        ? `${deleted} room(s) deleted. ${blockedIds.size} skipped (occupied or has active orders).`
        : `${deleted} room(s) deleted.`,
    });
  } catch(e) {
    logger.error('bulkDeleteRooms:', e);
    res.status(500).json({ success: false, error: 'Bulk delete failed' });
  }
}

module.exports = {
  getRooms, createRoom, updateRoom, updateGuestInfo, deleteRoom, bulkDeleteRooms,
  checkIn, checkOut, updateRoomStatus, getAllRoomDues,
  getRoomByQR, createPublicRoomRequest, getPublicRoomRequests,
  getRoomStatus, requestRoomPin, verifyRoomPin, getPublicRoomOrders,
};  