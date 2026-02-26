const { query } = require('../config/database');

async function getRooms(req, res) {
  try {
    const { status } = req.query;
    let sql = `SELECT * FROM rooms WHERE tenant_id=$1`;
    const p = [req.tenantId];
    if (status) { p.push(status); sql += ` AND status=$${p.length}`; }
    sql += ` ORDER BY room_number`;
    const r = await query(sql, p);
    res.json({ success:true, data:r.rows });
  } catch(e) { res.status(500).json({ success:false, error:'Failed to fetch rooms' }); }
}

async function checkIn(req, res) {
  try {
    const { guest_name, guest_phone, check_in_date, check_out_date } = req.body;
    const r = await query(
      `UPDATE rooms SET status='occupied', guest_name=$1, guest_phone=$2,
         check_in_date=$3, check_out_date=$4, updated_at=NOW()
       WHERE id=$5 AND tenant_id=$6 AND status='vacant' RETURNING *`,
      [guest_name, guest_phone||null, check_in_date, check_out_date, req.params.id, req.tenantId]
    );
    if (!r.rows.length) return res.status(409).json({ success:false, error:'Room not available for check-in' });
    res.json({ success:true, data:r.rows[0] });
  } catch(e) { res.status(500).json({ success:false, error:'Check-in failed' }); }
}

async function checkOut(req, res) {
  try {
    const r = await query(
      `UPDATE rooms SET status='vacant', guest_name=NULL, guest_phone=NULL,
         check_in_date=NULL, check_out_date=NULL, updated_at=NOW()
       WHERE id=$1 AND tenant_id=$2 RETURNING *`,
      [req.params.id, req.tenantId]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Room not found' });
    res.json({ success:true, data:r.rows[0] });
  } catch(e) { res.status(500).json({ success:false, error:'Check-out failed' }); }
}

async function updateRoomStatus(req, res) {
  try {
    const { status } = req.body;
    const r = await query(
      `UPDATE rooms SET status=$1, updated_at=NOW() WHERE id=$2 AND tenant_id=$3 RETURNING *`,
      [status, req.params.id, req.tenantId]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Room not found' });
    res.json({ success:true, data:r.rows[0] });
  } catch(e) { res.status(500).json({ success:false, error:'Failed to update room status' }); }
}

async function getAllRoomDues(req, res) {
  try {
    const r = await query(
      `SELECT rm.id, rm.room_number, rm.guest_name,
              COALESCE(SUM(o.total_amount),0)::float AS total_due,
              COUNT(o.id)::int AS order_count
       FROM rooms rm
       LEFT JOIN orders o ON o.room_id=rm.id AND o.payment_status='pending' AND o.tenant_id=$1
       WHERE rm.status='occupied' AND rm.tenant_id=$1
       GROUP BY rm.id ORDER BY rm.room_number`,
      [req.tenantId]
    );
    res.json({ success:true, data:r.rows });
  } catch(e) { res.status(500).json({ success:false, error:'Failed to fetch room dues' }); }
}

module.exports = { getRooms, checkIn, checkOut, updateRoomStatus, getAllRoomDues };