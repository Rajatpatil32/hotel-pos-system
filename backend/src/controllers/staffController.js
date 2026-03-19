const { query } = require('../config/database');
const { logger } = require('../utils/logger');
const bcrypt = require('bcryptjs');

// ── List Staff ─────────────────────────────────────────────
async function listStaff(req, res) {
  try {
    const { role, active } = req.query;
    let sql = `SELECT s.*, u.email AS user_email, u.id AS linked_user_id
               FROM staff s
               LEFT JOIN users u ON u.id = s.user_id
               WHERE s.tenant_id = $1`;
    const p = [req.tenantId];
    if (role) { p.push(role); sql += ` AND s.role = $${p.length}`; }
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
    const { name, role, phone_number, whatsapp_number } = req.body;
    if (!name?.trim()) return res.status(422).json({ success: false, error: 'Name is required' });
    if (!role?.trim()) return res.status(422).json({ success: false, error: 'Role is required' });

    const r = await query(
      `INSERT INTO staff (tenant_id, name, role, phone_number, whatsapp_number)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [
        req.tenantId,
        name.trim(),
        role.trim(),
        phone_number?.trim() || null,
        whatsapp_number?.trim() || phone_number?.trim() || null,
      ]
    );
    res.status(201).json({ success: true, data: r.rows[0] });
  } catch(e) {
    logger.error('createStaff:', e);
    res.status(500).json({ success: false, error: 'Failed to create staff member' });
  }
}

// ── Update Staff ───────────────────────────────────────────
async function updateStaff(req, res) {
  try {
    const { name, role, phone_number, whatsapp_number, is_active } = req.body;
    const r = await query(
      `UPDATE staff SET
         name            = COALESCE($1, name),
         role            = COALESCE($2, role),
         phone_number    = COALESCE($3, phone_number),
         whatsapp_number = COALESCE($4, whatsapp_number),
         is_active       = COALESCE($5, is_active),
         updated_at      = NOW()
       WHERE id = $6 AND tenant_id = $7 RETURNING *`,
      [name || null, role || null, phone_number !== undefined ? (phone_number || null) : null,
       whatsapp_number !== undefined ? (whatsapp_number || null) : null,
       is_active !== undefined ? is_active : null,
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
    // Check active order assignments (scoped to tenant)
    const orderCheck = await query(
      `SELECT COUNT(*) FROM orders WHERE assigned_staff_id=$1 AND tenant_id=$2 AND status NOT IN ('completed','cancelled')`,
      [req.params.id, req.tenantId]
    );
    const activeOrders = parseInt(orderCheck.rows[0].count);

    // Check occupied room assignments (scoped to tenant)
    const roomCheck = await query(
      `SELECT COUNT(*) FROM rooms WHERE assigned_staff_id=$1 AND tenant_id=$2 AND status='occupied'`,
      [req.params.id, req.tenantId]
    );
    const activeRooms = parseInt(roomCheck.rows[0].count);

    // Check room tasks (graceful — table may not exist yet)
    let activeTasks = 0;
    try {
      const taskCheck = await query(
        `SELECT COUNT(*) FROM room_tasks WHERE assigned_staff_id=$1 AND tenant_id=$2 AND status NOT IN ('completed','cancelled')`,
        [req.params.id, req.tenantId]
      );
      activeTasks = parseInt(taskCheck.rows[0].count);
    } catch { /* room_tasks table may not exist yet */ }

    if (activeOrders || activeRooms || activeTasks) {
      return res.status(409).json({
        success: false,
        error: `Cannot delete: staff has ${activeOrders} active order(s), ${activeRooms} occupied room(s), ${activeTasks} pending task(s). Reassign first.`,
      });
    }

    // Soft-delete to preserve FK references in historical orders/tasks
    await query('UPDATE staff SET is_active=false, updated_at=NOW() WHERE id=$1 AND tenant_id = $2', [req.params.id, req.tenantId]);
    res.json({ success: true, message: 'Staff member deactivated' });
  } catch(e) {
    logger.error('deleteStaff:', e);
    res.status(500).json({ success: false, error: 'Failed to delete staff' });
  }
}

// ── Assign Staff to Order ──────────────────────────────────
async function assignOrderStaff(req, res) {
  try {
    const { assigned_staff_id } = req.body;

    // If assigning (not unassigning), verify staff belongs to this tenant
    if (assigned_staff_id) {
      const staffCheck = await query(
        'SELECT id FROM staff WHERE id=$1 AND tenant_id = $2 AND is_active=true',
        [assigned_staff_id, req.tenantId]
      );
      if (!staffCheck.rows.length) {
        return res.status(404).json({ success: false, error: 'Staff member not found or inactive' });
      }
    }

    const r = await query(
      `UPDATE orders SET assigned_staff_id=$1, updated_at=NOW()
       WHERE id=$2 AND tenant_id = $3
       RETURNING id, order_number, status, assigned_staff_id`,
      [assigned_staff_id || null, req.params.id, req.tenantId]
    );
    if (!r.rows.length) return res.status(404).json({ success: false, error: 'Order not found' });

    // Return updated order with staff name
    const updated = await query(
      `SELECT o.id, o.order_number, o.status, o.assigned_staff_id,
              s.name AS assigned_staff_name
       FROM orders o
       LEFT JOIN staff s ON s.id=o.assigned_staff_id
       WHERE o.id=$1 AND o.tenant_id=$2`,
      [r.rows[0].id, req.tenantId]
    );

    res.json({ success: true, data: updated.rows[0] });
  } catch(e) {
    logger.error('assignOrderStaff:', e);
    res.status(500).json({ success: false, error: 'Failed to assign staff to order' });
  }
}

// ── Assign Staff to Room ───────────────────────────────────
async function assignRoomStaff(req, res) {
  try {
    const { assigned_staff_id } = req.body;

    // Validate staff exists and belongs to this tenant
    let staffRow = null;
    if (assigned_staff_id) {
      const staffCheck = await query(
        'SELECT id, name FROM staff WHERE id=$1 AND tenant_id=$2 AND is_active=true',
        [assigned_staff_id, req.tenantId]
      );
      if (!staffCheck.rows.length) {
        return res.status(404).json({ success: false, error: 'Staff member not found or inactive' });
      }
      staffRow = staffCheck.rows[0];
    }

    // Find the room (scoped to tenant)
    const roomCheck = await query(
      `SELECT id, room_number, status FROM rooms WHERE id=$1 AND tenant_id=$2`,
      [req.params.id, req.tenantId]
    );
    if (!roomCheck.rows.length) {
      return res.status(404).json({ success: false, error: 'Room not found' });
    }

    // Update — scoped to tenant
    const r = await query(
      `UPDATE rooms
       SET assigned_staff_id = $1::uuid,
           updated_at = NOW()
       WHERE id = $2 AND tenant_id = $3
       RETURNING id, room_number, status, assigned_staff_id`,
      [assigned_staff_id || null, req.params.id, req.tenantId]
    );

    res.json({
      success: true,
      data: {
        ...r.rows[0],
        assigned_staff_name: staffRow?.name || null,
      }
    });
  } catch(e) {
    logger.error('assignRoomStaff:', e);
    res.status(500).json({
      success: false,
      error: 'Failed to assign staff to room',
      detail: process.env.NODE_ENV !== 'production' ? e.message : undefined,
    });
  }
}

// ── Create / Link Login Account for Staff ─────────────────
async function createStaffLogin(req, res) {
  try {
    const { email, password, name: overrideName } = req.body;
    if (!email?.trim()) return res.status(422).json({ success: false, error: 'Email is required' });
    if (!password || password.length < 6) return res.status(422).json({ success: false, error: 'Password must be at least 6 characters' });

    // Fetch the staff record
    const staffRow = await query(
      'SELECT * FROM staff WHERE id=$1 AND tenant_id=$2',
      [req.params.id, req.tenantId]
    );
    if (!staffRow.rows.length) return res.status(404).json({ success: false, error: 'Staff not found' });
    const staff = staffRow.rows[0];

    // Check staff doesn't already have a linked login
    if (staff.user_id) {
      return res.status(409).json({ success: false, error: 'This staff member already has a login account' });
    }

    // Check email is not already taken in this tenant
    const emailCheck = await query(
      'SELECT id FROM users WHERE LOWER(email)=$1 AND (tenant_id=$2 OR tenant_id IS NULL)',
      [email.toLowerCase(), req.tenantId]
    );
    if (emailCheck.rows.length) {
      return res.status(409).json({ success: false, error: 'Email already registered to another account' });
    }

    const hash = await bcrypt.hash(password, 10);
    const displayName = (overrideName?.trim()) || staff.name;

    // Create the user account
    const userRow = await query(
      `INSERT INTO users (name, email, password, role, tenant_id, is_active, staff_id)
       VALUES ($1, $2, $3, 'staff', $4, true, $5)
       RETURNING id, name, email, role, is_active, staff_id`,
      [displayName, email.toLowerCase(), hash, req.tenantId, staff.id]
    );
    const newUser = userRow.rows[0];

    // Back-link the staff record to the user
    await query(
      'UPDATE staff SET user_id=$1, updated_at=NOW() WHERE id=$2 AND tenant_id=$3',
      [newUser.id, staff.id, req.tenantId]
    );

    res.status(201).json({
      success: true,
      data: { staff_id: staff.id, user: newUser },
      message: `Login account created for ${staff.name}`,
    });
  } catch(e) {
    if (e.code === '23505') return res.status(409).json({ success: false, error: 'Email already registered' });
    logger.error('createStaffLogin:', e);
    res.status(500).json({ success: false, error: 'Failed to create login account' });
  }
}

// ── Revoke Login Account for Staff ────────────────────────
async function revokeStaffLogin(req, res) {
  try {
    const staffRow = await query(
      'SELECT * FROM staff WHERE id=$1 AND tenant_id=$2',
      [req.params.id, req.tenantId]
    );
    if (!staffRow.rows.length) return res.status(404).json({ success: false, error: 'Staff not found' });
    const staff = staffRow.rows[0];

    if (!staff.user_id) {
      return res.status(404).json({ success: false, error: 'This staff member has no login account' });
    }

    // Delete the user account
    await query('DELETE FROM users WHERE id=$1 AND tenant_id=$2', [staff.user_id, req.tenantId]);

    // Clear the user_id link
    await query('UPDATE staff SET user_id=NULL, updated_at=NOW() WHERE id=$1', [staff.id]);

    res.json({ success: true, message: 'Login access revoked' });
  } catch(e) {
    logger.error('revokeStaffLogin:', e);
    res.status(500).json({ success: false, error: 'Failed to revoke login account' });
  }
}

// ── Room Tasks ─────────────────────────────────────────────
async function listRoomTasks(req, res) {
  try {
    const { room_id, status, task_type, assigned_staff_id } = req.query;
    let sql = `
      SELECT t.*, s.name AS staff_name, s.phone_number AS staff_phone,
             r.room_number, r.status AS room_status
      FROM room_tasks t
      LEFT JOIN staff s ON s.id = t.assigned_staff_id
      LEFT JOIN rooms r ON r.id = t.room_id
      WHERE t.tenant_id = $1`;
    const p = [req.tenantId];

    // Staff role: ONLY see tasks assigned to themselves
    if (req.user.role === 'staff') {
      const sr = await query(
        'SELECT id FROM staff WHERE user_id=$1 AND tenant_id=$2',
        [req.user.id, req.tenantId]
      );
      if (!sr.rows.length) return res.json({ success: true, data: [] });
      p.push(sr.rows[0].id);
      sql += ` AND t.assigned_staff_id = $${p.length}`;
      // Staff can still filter their own tasks by status
      if (status) { p.push(status); sql += ` AND t.status=$${p.length}`; }
    } else {
      // Admin/manager: normal filters
      if (room_id)           { p.push(room_id);           sql += ` AND t.room_id=$${p.length}`; }
      if (status)            { p.push(status);             sql += ` AND t.status=$${p.length}`; }
      if (task_type)         { p.push(task_type);          sql += ` AND t.task_type=$${p.length}`; }
      if (assigned_staff_id) { p.push(assigned_staff_id);  sql += ` AND t.assigned_staff_id=$${p.length}`; }
    }

    sql += ` ORDER BY t.created_at DESC`;
    const r = await query(sql, p);
    res.json({ success: true, data: r.rows });
  } catch(e) {
    logger.error('listRoomTasks:', e);
    res.status(500).json({ success: false, error: 'Failed to fetch tasks' });
  }
}

async function createRoomTask(req, res) {
  try {
    const { room_id, task_type='cleaning', title, description, priority='normal', assigned_staff_id } = req.body;
    if (!room_id)       return res.status(422).json({ success: false, error: 'room_id is required' });
    if (!title?.trim()) return res.status(422).json({ success: false, error: 'title is required' });

    if (assigned_staff_id) {
      const sc = await query('SELECT id FROM staff WHERE id=$1 AND tenant_id = $2', [assigned_staff_id, req.tenantId]);
      if (!sc.rows.length) return res.status(404).json({ success: false, error: 'Staff not found' });
    }

    const r = await query(
      `INSERT INTO room_tasks (tenant_id, room_id, task_type, title, description, priority, assigned_staff_id, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [req.tenantId, room_id, task_type, title.trim(), description?.trim() || null,
       priority, assigned_staff_id || null, req.user?.id || null]
    );
    res.status(201).json({ success: true, data: r.rows[0] });
  } catch(e) {
    logger.error('createRoomTask:', e);
    res.status(500).json({ success: false, error: 'Failed to create task' });
  }
}

async function updateRoomTask(req, res) {
  try {
    const { status, assigned_staff_id, title, description, priority } = req.body;

    // Fetch current state to compute timestamp transitions
    const cur = await query(
      'SELECT * FROM room_tasks WHERE id=$1 AND tenant_id = $2',
      [req.params.id, req.tenantId]
    );
    if (!cur.rows.length) return res.status(404).json({ success: false, error: 'Task not found' });
    const task = cur.rows[0];

    // ── Staff role: access control ─────────────────────────
    // Staff may ONLY update status on tasks assigned to them
    if (req.user.role === 'staff') {
      // Find their linked staff record
      const sr = await query(
        'SELECT id FROM staff WHERE user_id=$1 AND tenant_id=$2',
        [req.user.id, req.tenantId]
      );
      if (!sr.rows.length) {
        return res.status(403).json({ success: false, error: 'No staff record linked to your account' });
      }
      const myStaffId = sr.rows[0].id;
      // Verify the task is assigned to this staff member
      if (task.assigned_staff_id !== myStaffId) {
        return res.status(403).json({ success: false, error: 'You can only update tasks assigned to you' });
      }
      // Staff may only change status — not reassign, retitle, re-prioritise
      if (assigned_staff_id !== undefined || title !== undefined || description !== undefined || priority !== undefined) {
        return res.status(403).json({ success: false, error: 'Staff may only update task status' });
      }
      // Staff may only move status forward (pending → in_progress → completed)
      const ALLOWED_TRANSITIONS = {
        pending:     ['in_progress'],
        in_progress: ['completed'],
        completed:   [],
        cancelled:   [],
      };
      if (status && status !== task.status) {
        const allowed = ALLOWED_TRANSITIONS[task.status] || [];
        if (!allowed.includes(status)) {
          return res.status(403).json({
            success: false,
            error: `Cannot change status from '${task.status}' to '${status}'`,
          });
        }
      }
    }

    // Build update with explicit timestamp handling
    const newStatus      = status || task.status;
    const newStartedAt   = (newStatus === 'in_progress' && !task.started_at) ? new Date() : task.started_at;
    const newCompletedAt = (newStatus === 'completed'   && !task.completed_at) ? new Date() : task.completed_at;
    const newCompletedBy = (newStatus === 'completed') ? (req.user?.id || task.completed_by) : task.completed_by;

    const r = await query(
      `UPDATE room_tasks SET
         status            = $1,
         assigned_staff_id = COALESCE($2, assigned_staff_id),
         title             = COALESCE($3, title),
         description       = COALESCE($4, description),
         priority          = COALESCE($5, priority),
         started_at        = $6,
         completed_at      = $7,
         completed_by      = $8,
         updated_at        = NOW()
       WHERE id = $9 AND tenant_id = $10 RETURNING *`,
      [newStatus,
       assigned_staff_id !== undefined ? (assigned_staff_id || null) : null,
       title || null, description !== undefined ? (description || null) : null, priority || null,
       newStartedAt, newCompletedAt, newCompletedBy,
       req.params.id, req.tenantId]
    );
    res.json({ success: true, data: r.rows[0] });
  } catch(e) {
    logger.error('updateRoomTask:', e);
    res.status(500).json({ success: false, error: 'Failed to update task' });
  }
}

async function deleteRoomTask(req, res) {
  try {
    await query('DELETE FROM room_tasks WHERE id=$1 AND tenant_id = $2', [req.params.id, req.tenantId]);
    res.json({ success: true });
  } catch(e) {
    logger.error('deleteRoomTask:', e);
    res.status(500).json({ success: false, error: 'Failed to delete task' });
  }
}

module.exports = {
  listStaff, getStaff, createStaff, updateStaff, deleteStaff,
  assignOrderStaff, assignRoomStaff,
  createStaffLogin, revokeStaffLogin,
  listRoomTasks, createRoomTask, updateRoomTask, deleteRoomTask,
};