const { query } = require('../config/database');
const waService = require('../services/whatsappService');
const { logger } = require('../utils/logger');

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
      WHERE (r.tenant_id=$1 OR r.tenant_id IS NULL)`;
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

    // Generate a unique QR token if not provided
    const token = qr_token || `room-${req.tenantId.slice(0,8)}-${room_number}-${Date.now()}`;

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
       WHERE id=$5 AND (tenant_id=$6 OR tenant_id IS NULL) AND status='vacant' RETURNING *`,
      [room_number, room_type, floor, rate_per_night, req.params.id, req.tenantId]
    );
    if (!r.rows.length) {
      // Check if exists but occupied
      const exists = await query('SELECT status FROM rooms WHERE id=$1 AND (tenant_id=$2 OR tenant_id IS NULL)', [req.params.id, req.tenantId]);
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
      `SELECT id FROM rooms WHERE id=$1 AND (tenant_id=$2 OR tenant_id IS NULL) AND status='occupied'`,
      [req.params.id, req.tenantId]
    );
    if (occupied.rows.length)
      return res.status(409).json({ success:false, error:'Cannot delete an occupied room. Check out the guest first.' });

    const hasOrders = await query(
      `SELECT id FROM orders WHERE room_id=$1 AND status NOT IN ('completed','cancelled') LIMIT 1`,
      [req.params.id]
    );
    if (hasOrders.rows.length)
      return res.status(409).json({ success:false, error:'Room has active orders. Complete them before deleting.' });

    await query('DELETE FROM rooms WHERE id=$1 AND (tenant_id=$2 OR tenant_id IS NULL)', [req.params.id, req.tenantId]);
    res.json({ success:true });
  } catch(e) {
    logger.error('deleteRoom:', e);
    res.status(500).json({ success:false, error:'Failed to delete room' });
  }
}

// ── Check In ───────────────────────────────────────────────
async function checkIn(req, res) {
  // try {
    const {
      guest_name, guest_phone, check_in_date, check_out_date,
      advance_payment=0, advance_payment_mode=null, advance_payment_ref=null
    } = req.body;
    console.log("req-->",req.body)
    const r = await query(
      `UPDATE rooms SET
         status='occupied', guest_name=$1, guest_phone=$2,
         check_in_date=$3, check_out_date=$4,
         advance_payment=$5::numeric, advance_payment_mode=$6, advance_payment_ref=$7,
         advance_paid_at=CASE WHEN $5::numeric > 0 THEN NOW() ELSE NULL END,
         updated_at=NOW()
       WHERE id=$8 AND (tenant_id=$9 OR tenant_id IS NULL) AND status='vacant' RETURNING *`,
      [guest_name, guest_phone||null, check_in_date, check_out_date,
       parseFloat(advance_payment)||0, advance_payment_mode||null, advance_payment_ref||null,
       req.params.id, req.tenantId]
    );
    if (!r.rows.length) return res.status(409).json({ success:false, error:'Room not available for check-in (may be occupied or in maintenance)' });
    res.json({ success:true, data:r.rows[0] });
  // } catch(e) {
  //   logger.error('checkIn:', e);
  //   res.status(500).json({ success:false, error:'Check-in failed. Please try again.' });
  // }
}

// ── Check Out ──────────────────────────────────────────────
async function checkOut(req, res) {
  try {
    // Store room data before clearing guest info
    const existing = await query('SELECT * FROM rooms WHERE id=$1 AND (tenant_id=$2 OR tenant_id IS NULL)', [req.params.id, req.tenantId]);
    if (!existing.rows.length) return res.status(404).json({ success:false, error:'Room not found' });
    const prevRoom = existing.rows[0];

    const r = await query(
      `UPDATE rooms SET status='vacant', guest_name=NULL, guest_phone=NULL,
         check_in_date=NULL, check_out_date=NULL,
         advance_payment=0, advance_payment_mode=NULL, advance_payment_ref=NULL, advance_paid_at=NULL,
         updated_at=NOW()
       WHERE id=$1 AND (tenant_id=$2 OR tenant_id IS NULL) RETURNING *`,
      [req.params.id, req.tenantId]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Room not found' });
    res.json({ success:true, data:r.rows[0] });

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
      `UPDATE rooms SET status=$1, updated_at=NOW() WHERE id=$2 AND (tenant_id=$3 OR tenant_id IS NULL) RETURNING *`,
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
       WHERE rm.status='occupied' AND (rm.tenant_id=$1 OR rm.tenant_id IS NULL)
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
      `SELECT rm.id, rm.room_number, rm.room_type, rm.floor, rm.status, rm.guest_name, rm.tenant_id
       FROM rooms rm
       WHERE rm.qr_token = $1`,
      [qrToken]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Invalid QR code or room not found' });
    const room = r.rows[0];
    if (room.status !== 'occupied')
      return res.status(422).json({ success:false, error:'This room is not currently occupied' });
    res.json({ success:true, data:{ ...room, hotel_name: process.env.HOTEL_NAME || 'Hotel' } });
  } catch(e) {
    logger.error('getRoomByQR:', e);
    res.status(500).json({ success:false, error:'Failed to load room information' });
  }
}

// ── Public: Create room request (no auth — customer via QR) ─
async function createPublicRoomRequest(req, res) {
  try {
    const { qrToken } = req.params;
    const { category='general', priority='normal', title, description, customer_name } = req.body;

    if (!title?.trim()) return res.status(422).json({ success:false, error:'Request title is required' });

    // Find room by QR token
    const r = await query(
      `SELECT rm.id, rm.room_number, rm.status, rm.tenant_id
       FROM rooms rm
       WHERE rm.qr_token = $1`,
      [qrToken]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Invalid QR code' });
    const room = r.rows[0];

    if (room.status !== 'occupied')
      return res.status(422).json({ success:false, error:'This room is not currently occupied' });

    const req2 = await query(
      `INSERT INTO room_requests (room_id, category, priority, title, description, raised_by, tenant_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [room.id, category, priority, title.trim(), description?.trim()||null,
       customer_name?.trim() || 'Guest', room.tenant_id]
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
    const r = await query(
      `SELECT rm.id AS room_id, rm.room_number, rm.status
       FROM rooms rm WHERE rm.qr_token = $1`,
      [qrToken]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Invalid QR code' });
    const room = r.rows[0];

    const requests = await query(
      `SELECT id, category, priority, title, description, status, raised_by, created_at, resolved_at
       FROM room_requests WHERE room_id = $1 ORDER BY created_at DESC LIMIT 20`,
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
       WHERE id=$${p.length-1} AND (tenant_id=$${p.length} OR tenant_id IS NULL)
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

module.exports = {
  getRooms, createRoom, updateRoom, updateGuestInfo, deleteRoom,
  checkIn, checkOut, updateRoomStatus, getAllRoomDues,
  getRoomByQR, createPublicRoomRequest, getPublicRoomRequests,
};