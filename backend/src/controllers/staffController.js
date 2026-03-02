const { query } = require('../config/database');
const { logger } = require('../utils/logger');

// ── List Staff ─────────────────────────────────────────────
async function listStaff(req, res) {
  try {
    const { role, active } = req.query;
    let sql = `SELECT s.*, u.email AS user_email
               FROM staff s
               LEFT JOIN users u ON u.id = s.user_id
               WHERE s.tenant_id = $1`;
    const p = [req.tenantId];
    if (role)   { p.push(role);   sql += ` AND s.role = $${p.length}`; }
    if (active !== undefined) {
      p.push(active === 'false' ? false : true);
      sql += ` AND s.is_active = $${p.length}`;
    }
    sql += ` ORDER BY s.name`;
    const r = await query(sql, p);
    res.json({ success: true, data: r.rows });
  } catch(e) {
    logger.error('listStaff:', e);
    res.status(500).json({ success: false, error: 'Failed to fetch staff' });
  }
}

// ── Get Single Staff ───────────────────────────────────────
async function getStaff(req, res) {
  try {
    const r = await query(
      `SELECT s.*, u.email AS user_email FROM staff s
       LEFT JOIN users u ON u.id = s.user_id
       WHERE s.id = $1 AND s.tenant_id = $2`,
      [req.params.id, req.tenantId]
    );
    if (!r.rows.length) return res.status(404).json({ success: false, error: 'Staff not found' });
    res.json({ success: true, data: r.rows[0] });
  } catch(e) {
    logger.error('getStaff:', e);
    res.status(500).json({ success: false, error: 'Failed to fetch staff' });
  }
}

// ── Create Staff ───────────────────────────────────────────
async function createStaff(req, res) {
  try {
    const { name, role, phone_number, whatsapp_number, user_id } = req.body;
    if (!name?.trim()) return res.status(422).json({ success: false, error: 'Name is required' });
    if (!role?.trim()) return res.status(422).json({ success: false, error: 'Role is required' });

    const r = await query(
      `INSERT INTO staff (tenant_id, name, role, phone_number, whatsapp_number, user_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [req.tenantId, name.trim(), role.trim(),
       phone_number?.trim() || null,
       whatsapp_number?.trim() || phone_number?.trim() || null,
       user_id || null]
    );
    res.status(201).json({ success: true, data: r.rows[0] });
  } catch(e) {
    logger.error('createStaff:', e);
    res.status(500).json({ success: false, error: 'Failed to create staff' });
  }
}

// ── Update Staff ───────────────────────────────────────────
async function updateStaff(req, res) {
  try {
    const { name, role, phone_number, whatsapp_number, user_id, is_active } = req.body;
    const r = await query(
      `UPDATE staff SET
         name            = COALESCE($1, name),
         role            = COALESCE($2, role),
         phone_number    = COALESCE($3, phone_number),
         whatsapp_number = COALESCE($4, whatsapp_number),
         user_id         = COALESCE($5, user_id),
         is_active       = COALESCE($6, is_active),
         updated_at      = NOW()
       WHERE id = $7 AND tenant_id = $8 RETURNING *`,
      [name, role, phone_number, whatsapp_number, user_id, is_active,
       req.params.id, req.tenantId]
    );
    if (!r.rows.length) return res.status(404).json({ success: false, error: 'Staff not found' });
    res.json({ success: true, data: r.rows[0] });
  } catch(e) {
    logger.error('updateStaff:', e);
    res.status(500).json({ success: false, error: 'Failed to update staff' });
  }
}

// ── Delete Staff ───────────────────────────────────────────
async function deleteStaff(req, res) {
  try {
    // Check for active assignments
    const [orderCheck, roomCheck, taskCheck] = await Promise.all([
      query(`SELECT COUNT(*) FROM orders WHERE assigned_staff_id=$1 AND status NOT IN ('completed','cancelled')`, [req.params.id]),
      query(`SELECT COUNT(*) FROM rooms  WHERE assigned_staff_id=$1 AND status='occupied'`, [req.params.id]),
      query(`SELECT COUNT(*) FROM room_tasks WHERE assigned_staff_id=$1 AND status NOT IN ('completed','cancelled')`, [req.params.id]),
    ]);
    const activeOrders = parseInt(orderCheck.rows[0].count);
    const activeRooms  = parseInt(roomCheck.rows[0].count);
    const activeTasks  = parseInt(taskCheck.rows[0].count);
    if (activeOrders || activeRooms || activeTasks) {
      return res.status(409).json({
        success: false,
        error: `This staff member has ${activeOrders} active orders, ${activeRooms} occupied rooms, and ${activeTasks} pending tasks. Reassign first.`,
      });
    }
    await query('DELETE FROM staff WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenantId]);
    res.json({ success: true });
  } catch(e) {
    logger.error('deleteStaff:', e);
    res.status(500).json({ success: false, error: 'Failed to delete staff' });
  }
}

// ── Assign Staff to Order ──────────────────────────────────
async function assignOrderStaff(req, res) {
  try {
    const { assigned_staff_id } = req.body;
    // Verify staff belongs to this tenant
    if (assigned_staff_id) {
      const staffCheck = await query('SELECT id FROM staff WHERE id=$1 AND tenant_id=$2', [assigned_staff_id, req.tenantId]);
      if (!staffCheck.rows.length) return res.status(404).json({ success: false, error: 'Staff not found' });
    }
    const r = await query(
      `UPDATE orders SET assigned_staff_id=$1, updated_at=NOW()
       WHERE id=$2 AND tenant_id=$3 RETURNING *`,
      [assigned_staff_id || null, req.params.id, req.tenantId]
    );
    if (!r.rows.length) return res.status(404).json({ success: false, error: 'Order not found' });
    res.json({ success: true, data: r.rows[0] });
  } catch(e) {
    logger.error('assignOrderStaff:', e);
    res.status(500).json({ success: false, error: 'Failed to assign staff to order' });
  }
}

// ── Assign Staff to Room ───────────────────────────────────
async function assignRoomStaff(req, res) {
  try {
    const { assigned_staff_id } = req.body;
    if (assigned_staff_id) {
      const staffCheck = await query('SELECT id FROM users WHERE id=$1 AND tenant_id=$2', [assigned_staff_id, req.tenantId]);
      if (!staffCheck.rows.length) return res.status(404).json({ success: false, error: 'Staff not found' });
    }
    const r = await query(
      `UPDATE rooms SET assigned_staff_id=$1, updated_at=NOW()
       WHERE id=$2 AND tenant_id=$3 RETURNING *`,
      [assigned_staff_id || null, req.params.id, req.tenantId]
    );
    if (!r.rows.length) return res.status(404).json({ success: false, error: 'Room not found' });
    res.json({ success: true, data: r.rows[0] });
  } catch(e) {
    logger.error('assignRoomStaff:', e);
    res.status(500).json({ success: false, error: 'Failed to assign staff to room' });
  }
}

// ── Room Tasks CRUD ────────────────────────────────────────
async function listRoomTasks(req, res) {
  try {
    const { room_id, status, task_type, assigned_staff_id } = req.query;
    let sql = `SELECT t.*, s.name AS staff_name, s.phone_number AS staff_phone, r.room_number
               FROM room_tasks t
               LEFT JOIN staff s ON s.id = t.assigned_staff_id
               LEFT JOIN rooms r ON r.id = t.room_id
               WHERE t.tenant_id = $1`;
    const p = [req.tenantId];
    if (room_id) { p.push(room_id); sql += ` AND t.room_id=$${p.length}`; }
    if (status)  { p.push(status);  sql += ` AND t.status=$${p.length}`; }
    if (task_type) { p.push(task_type); sql += ` AND t.task_type=$${p.length}`; }
    if (assigned_staff_id) { p.push(assigned_staff_id); sql += ` AND t.assigned_staff_id=$${p.length}`; }
    sql += ` ORDER BY t.created_at DESC`;
    const r = await query(sql, p);
    res.json({ success: true, data: r.rows });
  } catch(e) {
    logger.error('listRoomTasks:', e);
    res.status(500).json({ success: false, error: 'Failed to fetch tasks' });
  }
}

async function createRoomTask(req, res) {
//   try {
    const { room_id, task_type, title, description, priority='normal', assigned_staff_id } = req.body;
    if (!room_id)    return res.status(422).json({ success: false, error: 'room_id required' });
    if (!task_type)  return res.status(422).json({ success: false, error: 'task_type required' });
    if (!title?.trim()) return res.status(422).json({ success: false, error: 'title required' });
    if (assigned_staff_id) {
      const sc = await query('SELECT id FROM users WHERE id=$1 AND tenant_id=$2', [assigned_staff_id, req.tenantId]);
      console.log("--->",sc)
      if (!sc.rows.length) return res.status(404).json({ success: false, error: 'Staff not found' });
    }
    const r = await query(
      `INSERT INTO room_tasks (tenant_id,room_id,task_type,title,description,priority,assigned_staff_id,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [req.tenantId, room_id, task_type, title.trim(), description?.trim()||null, priority, assigned_staff_id||null, req.user?.id||null]
    );
    res.status(201).json({ success: true, data: r.rows[0] });
//   } catch(e) {
//     logger.error('createRoomTask:', e);
//     res.status(500).json({ success: false, error: 'Failed to create task' });
//   }
}

async function updateRoomTask(req, res) {
  try {
    const { status, assigned_staff_id, title, description, priority } = req.body;
    const current = await query('SELECT * FROM room_tasks WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenantId]);
    if (!current.rows.length) return res.status(404).json({ success: false, error: 'Task not found' });
    const task = current.rows[0];

    // Compute timestamps based on status transitions
    const startedAt   = (status === 'in_progress' && !task.started_at) ? 'NOW()' : 'started_at';
    const completedAt = (status === 'completed'   && !task.completed_at) ? 'NOW()' : 'completed_at';
    const completedBy = (status === 'completed') ? req.user?.id : task.completed_by;

    const r = await query(
      `UPDATE room_tasks SET
         status            = COALESCE($1, status),
         assigned_staff_id = COALESCE($2, assigned_staff_id),
         title             = COALESCE($3, title),
         description       = COALESCE($4, description),
         priority          = COALESCE($5, priority),
         started_at        = ${startedAt},
         completed_at      = ${completedAt},
         completed_by      = $6,
         updated_at        = NOW()
       WHERE id = $7 AND tenant_id = $8 RETURNING *`,
      [status, assigned_staff_id, title, description, priority, completedBy, req.params.id, req.tenantId]
    );
    res.json({ success: true, data: r.rows[0] });
  } catch(e) {
    logger.error('updateRoomTask:', e);
    res.status(500).json({ success: false, error: 'Failed to update task' });
  }
}

async function deleteRoomTask(req, res) {
  try {
    await query('DELETE FROM room_tasks WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenantId]);
    res.json({ success: true });
  } catch(e) {
    logger.error('deleteRoomTask:', e);
    res.status(500).json({ success: false, error: 'Failed to delete task' });
  }
}

module.exports = {
  listStaff, getStaff, createStaff, updateStaff, deleteStaff,
  assignOrderStaff, assignRoomStaff,
  listRoomTasks, createRoomTask, updateRoomTask, deleteRoomTask,
};