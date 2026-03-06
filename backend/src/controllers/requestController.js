const { query } = require('../config/database');

async function getRequests(req, res) {
  const { room_id, status } = req.query;
  if (!room_id) return res.status(400).json({ success:false, error:'room_id required' });
  try {
    let sql = `SELECT * FROM room_requests WHERE room_id=$1 AND (tenant_id=$2 OR tenant_id IS NULL)`;
    const p = [room_id, req.tenantId];
    if (status) { p.push(status); sql += ` AND status=$${p.length}`; }
    sql += ` ORDER BY created_at DESC`;
    const r = await query(sql, p);
    res.json({ success:true, data:r.rows });
  } catch(e) { res.status(500).json({ success:false, error:'Failed to fetch requests' }); }
}

async function createRequest(req, res) {
  const { room_id,category='general',priority='normal',title,description } = req.body;
  if (!room_id || !title?.trim()) return res.status(400).json({ success:false, error:'room_id and title required' });
  try {
    const r = await query(
      `INSERT INTO room_requests (room_id,category,priority,title,description,raised_by,tenant_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [room_id,category,priority,title.trim(),description?.trim()||null,req.user.name,req.tenantId]
    );
    res.status(201).json({ success:true, data:r.rows[0] });
  } catch(e) { res.status(500).json({ success:false, error:'Failed to create request' }); }
}

async function updateRequest(req, res) {
  const { status, assigned_to } = req.body;
  try {
    const sets = ['updated_at=NOW()'];
    const p = [req.params.id, req.tenantId];
    if (status) { p.push(status); sets.push(`status=$${p.length}`); if(status==='resolved') sets.push('resolved_at=NOW()'); }
    if (assigned_to!==undefined) { p.push(assigned_to); sets.push(`assigned_to=$${p.length}`); }
    const r = await query(`UPDATE room_requests SET ${sets.join(',')} WHERE id=$1 AND (tenant_id=$2 OR tenant_id IS NULL) RETURNING *`, p);
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Not found' });
    res.json({ success:true, data:r.rows[0] });
  } catch(e) { res.status(500).json({ success:false, error:'Failed to update' }); }
}

async function deleteRequest(req, res) {
  try {
    await query('DELETE FROM room_requests WHERE id=$1 AND (tenant_id=$2 OR tenant_id IS NULL)', [req.params.id, req.tenantId]);
    res.json({ success:true });
  } catch(e) { res.status(500).json({ success:false, error:'Failed to delete' }); }
}

module.exports = { getRequests, createRequest, updateRequest, deleteRequest };