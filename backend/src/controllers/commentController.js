const { query } = require('../config/database');

async function getComments(req, res) {
  const { entity_type, entity_id } = req.query;
  if (!entity_type || !entity_id) return res.status(400).json({ success:false, error:'entity_type and entity_id required' });
  try {
    const r = await query(
      `SELECT id,user_id,user_name,body,created_at FROM comments
       WHERE entity_type=$1 AND entity_id=$2 AND (tenant_id=$3 OR tenant_id IS NULL) ORDER BY created_at ASC`,
      [entity_type, entity_id, req.tenantId]
    );
    res.json({ success:true, data:r.rows });
  } catch(e) { res.status(500).json({ success:false, error:'Failed to fetch comments' }); }
}

async function addComment(req, res) {
  const { entity_type, entity_id, body } = req.body;
  if (!entity_type || !entity_id || !body?.trim()) return res.status(400).json({ success:false, error:'Missing fields' });
  try {
    const r = await query(
      `INSERT INTO comments (entity_type,entity_id,user_id,user_name,body,tenant_id)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [entity_type, entity_id, req.user.id, req.user.name, body.trim(), req.tenantId]
    );
    res.status(201).json({ success:true, data:r.rows[0] });
  } catch(e) { res.status(500).json({ success:false, error:'Failed to add comment' }); }
}

async function deleteComment(req, res) {
  try {
    const r = await query('SELECT * FROM comments WHERE id=$1 AND (tenant_id=$2 OR tenant_id IS NULL)', [req.params.id,req.tenantId]);
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Not found' });
    const c = r.rows[0];
    if (c.user_id!==req.user.id && !['admin','manager'].includes(req.user.role))
      return res.status(403).json({ success:false, error:'Not allowed' });
    await query('DELETE FROM comments WHERE id=$1', [req.params.id]);
    res.json({ success:true });
  } catch(e) { res.status(500).json({ success:false, error:'Failed to delete' }); }
}

module.exports = { getComments, addComment, deleteComment };