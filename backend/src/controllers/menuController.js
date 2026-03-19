const { query, withTransaction } = require('../config/database');
const { logger } = require('../utils/logger');

// ── Categories ─────────────────────────────────────────────
async function getCategories(req, res) {
  try {
    const tid = req.tenantId;
    const r = await query(`
      SELECT c.id, c.name, c.description, c.sort_order,
             COUNT(m.id)::int AS item_count
      FROM categories c
      LEFT JOIN menu_items m ON m.category_id=c.id AND m.is_available=true AND (m.tenant_id=$1 OR m.tenant_id IS NULL)
      WHERE c.is_active=true AND (c.tenant_id=$1 OR c.tenant_id IS NULL)
      GROUP BY c.id ORDER BY c.sort_order, c.name`, [tid]);
    res.json({ success:true, data:r.rows });
  } catch (err) { res.status(500).json({ success:false, error:'Failed to fetch categories' }); }
}

async function createCategory(req, res) {
  try {
    const { name, description='', sort_order=0 } = req.body;
    if (!name || typeof name !== 'string' || !name.trim())
      return res.status(422).json({ success:false, error:'Category name is required' });
    const r = await query(
      `INSERT INTO categories (name,description,sort_order,tenant_id) VALUES ($1,$2,$3,$4) RETURNING *`,
      [name.trim(), description, sort_order, req.tenantId]
    );
    res.status(201).json({ success:true, data:r.rows[0] });
  } catch (err) {
    if (err.code==='23505') return res.status(409).json({ success:false, error:'Category name already exists' });
    res.status(500).json({ success:false, error:'Failed to create category' });
  }
}

async function updateCategory(req, res) {
  try {
    const { name, description, sort_order, is_active } = req.body;
    const r = await query(
      `UPDATE categories SET name=COALESCE($1,name), description=COALESCE($2,description),
         sort_order=COALESCE($3,sort_order), is_active=COALESCE($4,is_active)
       WHERE id=$5 AND tenant_id=$6 RETURNING *`,
      [name,description,sort_order,is_active,req.params.id,req.tenantId]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Category not found' });
    res.json({ success:true, data:r.rows[0] });
  } catch (err) { res.status(500).json({ success:false, error:'Failed to update category' }); }
}

// ── Menu Items ─────────────────────────────────────────────
async function getMenuItems(req, res) {
  try {
    const { category_id, available_only, low_stock } = req.query;
    const tid = req.tenantId;
    let sql = `SELECT m.*,c.name AS category_name FROM menu_items m
               JOIN categories c ON c.id=m.category_id WHERE (m.tenant_id=$1 OR m.tenant_id IS NULL)`;
    const p = [tid];
    if (category_id)            { p.push(category_id); sql += ` AND m.category_id=$${p.length}`; }
    if (available_only==='true') sql += ` AND m.is_available=true`;
    if (low_stock==='true')      sql += ` AND m.stock_quantity<=5 AND m.is_available=true`;
    sql += ` ORDER BY c.sort_order,c.name,m.name`;
    const r = await query(sql, p);
    res.json({ success:true, data:r.rows });
  } catch (err) { res.status(500).json({ success:false, error:'Failed to fetch menu' }); }
}

async function getMenuPublic(req, res) {
  try {
    const tid = req.tenantId;
    const cats  = await query(`SELECT id,name,description,sort_order FROM categories WHERE is_active=true AND (tenant_id=$1 OR tenant_id IS NULL) ORDER BY sort_order,name`, [tid]);
    const items = await query(`SELECT id,category_id,name,description,price,gst_percentage,stock_quantity,is_available
      FROM menu_items WHERE is_available=true AND stock_quantity>0 AND (tenant_id=$1 OR tenant_id IS NULL) ORDER BY name`, [tid]);
    const grouped = cats.rows.map(c => ({
      ...c, items: items.rows.filter(i => i.category_id===c.id)
    })).filter(c => c.items.length);
    res.json({ success:true, data:grouped });
  } catch (err) { res.status(500).json({ success:false, error:'Failed to fetch menu' }); }
}

async function createMenuItem(req, res) {
  try {
    const { category_id,name,description='',price,gst_percentage=5,stock_quantity=0,is_available=true } = req.body;
    if (!name || typeof name !== 'string' || !name.trim())
      return res.status(422).json({ success:false, error:'Item name is required' });
    if (price == null || isNaN(Number(price)) || Number(price) < 0)
      return res.status(422).json({ success:false, error:'Valid price is required (>= 0)' });
    if (!category_id)
      return res.status(422).json({ success:false, error:'category_id is required' });
    const r = await query(
      `INSERT INTO menu_items (category_id,name,description,price,gst_percentage,stock_quantity,is_available,tenant_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [category_id,name.trim(),description,price,gst_percentage,stock_quantity,is_available,req.tenantId]
    );
    res.status(201).json({ success:true, data:r.rows[0] });
  } catch (err) { logger.error('Create item:',err); res.status(500).json({ success:false, error:'Failed to create item' }); }
}

async function updateMenuItem(req, res) {
  try {
    const { name,description,price,gst_percentage,is_available,category_id,stock_quantity } = req.body;
    const r = await query(
      `UPDATE menu_items SET category_id=COALESCE($1,category_id), name=COALESCE($2,name),
         description=COALESCE($3,description), price=COALESCE($4,price),
         gst_percentage=COALESCE($5,gst_percentage), is_available=COALESCE($6,is_available),
         stock_quantity=COALESCE($7,stock_quantity)
       WHERE id=$8 AND tenant_id=$9 RETURNING *`,
      [category_id,name,description,price,gst_percentage,is_available,stock_quantity,req.params.id,req.tenantId]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Item not found' });
    res.json({ success:true, data:r.rows[0] });
  } catch (err) { res.status(500).json({ success:false, error:'Failed to update item' }); }
}

async function deleteCategory(req, res) {
  try {
    const tid = req.tenantId;
    // Check if any active items exist in this category
    const check = await query(
      'SELECT COUNT(*)::int AS cnt FROM menu_items WHERE category_id=$1 AND (tenant_id=$2 OR tenant_id IS NULL) AND is_available=true',
      [req.params.id, tid]
    );
    if (check.rows[0].cnt > 0) {
      return res.status(409).json({
        success: false,
        error: `Cannot delete — this category has ${check.rows[0].cnt} active item(s). Hide or move them first.`,
      });
    }
    // Soft delete (set is_active = false)
    const r = await query(
      'UPDATE categories SET is_active=false WHERE id=$1 AND tenant_id=$2 RETURNING id',
      [req.params.id, tid]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, error:'Category not found' });
    res.json({ success:true, message:'Category hidden' });
  } catch (err) {
    res.status(500).json({ success:false, error:'Failed to delete category' });
  }
}

async function deleteMenuItem(req, res) {
  try {
    // Check if referenced in any active/pending orders for THIS tenant
    const check = await query(
      `SELECT COUNT(*)::int AS cnt FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE oi.menu_item_id=$1 AND o.tenant_id=$2 AND o.status NOT IN ('completed','cancelled')`,
      [req.params.id, req.tenantId]
    );
    if (check.rows[0].cnt > 0) {
      return res.status(409).json({
        success: false,
        error: 'Item is in active orders. Cannot delete until those orders are completed.',
      });
    }
    await query('UPDATE menu_items SET is_available=false WHERE id=$1 AND tenant_id=$2', [req.params.id, req.tenantId]);
    res.json({ success:true, message:'Item hidden from menu' });
  } catch (err) { res.status(500).json({ success:false, error:'Failed to delete item' }); }
}

async function updateStock(req, res) {
  try {
    const { quantity, change_type, notes='' } = req.body;
    const itemId = req.params.id;
    let updatedItem;
    await withTransaction(async (client) => {
      const row = await client.query('SELECT * FROM menu_items WHERE id=$1 AND (tenant_id=$2 OR tenant_id IS NULL) FOR UPDATE', [itemId,req.tenantId]);
      if (!row.rows.length) throw Object.assign(new Error('Item not found'), { status:404 });
      const current  = row.rows[0].stock_quantity;
      const newStock = change_type==='addition' ? current + parseInt(quantity) : parseInt(quantity);
      if (newStock < 0) throw Object.assign(new Error('Stock cannot be negative'), { status:422 });
      await client.query('UPDATE menu_items SET stock_quantity=$1 WHERE id=$2 AND (tenant_id=$3 OR tenant_id IS NULL)', [newStock, itemId, req.tenantId]);
      await client.query(
        `INSERT INTO inventory_log (menu_item_id,change_type,quantity,stock_before,stock_after,notes,created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [itemId,change_type,quantity,current,newStock,notes,req.user.id]
      );
      updatedItem = (await client.query('SELECT * FROM menu_items WHERE id=$1 AND (tenant_id=$2 OR tenant_id IS NULL)',[itemId, req.tenantId])).rows[0];
    });
    res.json({ success:true, data:updatedItem });
  } catch (err) { res.status(err.status||500).json({ success:false, error:err.message||'Failed' }); }
}

async function getLowStockItems(req, res) {
  try {
    const r = await query(
      `SELECT m.*,c.name AS category_name FROM menu_items m JOIN categories c ON c.id=m.category_id
       WHERE m.stock_quantity<=5 AND m.is_available=true AND m.tenant_id=$1 ORDER BY m.stock_quantity ASC`,
      [req.tenantId]
    );
    res.json({ success:true, data:r.rows });
  } catch (err) { res.status(500).json({ success:false, error:'Failed to fetch low stock' }); }
}

async function bulkDeleteMenuItems(req, res) {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0)
      return res.status(422).json({ success: false, error: 'ids array is required' });

    // Check each item for active orders in a single query
    const activeCheck = await query(
      `SELECT DISTINCT oi.menu_item_id FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE oi.menu_item_id = ANY($1::uuid[])
         AND o.tenant_id = $2
         AND o.status NOT IN ('completed','cancelled')`,
      [ids, req.tenantId]
    );
    const blockedIds = new Set(activeCheck.rows.map(r => r.menu_item_id));

    // Only soft-delete items that aren't blocked, scoped to tenant
    const deletableIds = ids.filter(id => !blockedIds.has(id));
    let deleted = 0;
    if (deletableIds.length > 0) {
      const r = await query(
        `UPDATE menu_items SET is_available=false, updated_at=NOW()
         WHERE id = ANY($1::uuid[]) AND (tenant_id=$2 OR tenant_id IS NULL)`,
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
        ? `${deleted} item(s) removed. ${blockedIds.size} skipped (in active orders).`
        : `${deleted} item(s) removed.`,
    });
  } catch (err) {
    logger.error('bulkDeleteMenuItems:', err);
    res.status(500).json({ success: false, error: 'Bulk delete failed' });
  }
}

module.exports = {
  getCategories, createCategory, updateCategory, deleteCategory, moveCategoryItems,
  getMenuItems, getMenuPublic, createMenuItem, updateMenuItem, deleteMenuItem,
  updateStock, getLowStockItems, bulkDeleteMenuItems,
};

// ── Move items from one category to another (before delete) ─
async function moveCategoryItems(req, res) {
  try {
    const { target_category_id } = req.body;
    const sourceId = req.params.id;
    const tid = req.tenantId;

    if (!target_category_id)
      return res.status(422).json({ success:false, error:'target_category_id is required' });

    // Verify target category exists and belongs to this tenant
    const target = await query(
      'SELECT id FROM categories WHERE id=$1 AND (tenant_id=$2 OR tenant_id IS NULL) AND is_active=true',
      [target_category_id, tid]
    );
    if (!target.rows.length)
      return res.status(404).json({ success:false, error:'Target category not found' });

    // Move all items
    const r = await query(
      'UPDATE menu_items SET category_id=$1 WHERE category_id=$2 AND (tenant_id=$3 OR tenant_id IS NULL)',
      [target_category_id, sourceId, tid]
    );
    res.json({ success:true, moved: r.rowCount });
  } catch(e) {
    res.status(500).json({ success:false, error:'Failed to move items' });
  }
}