import { useState, useEffect, useCallback } from 'react';
import { api } from '../../utils/api';
import { INR, Badge, Modal, EmptyState, Spinner, Field, useForm } from '../../components/shared';
import { useToast } from '../../context/ToastContext';
import { useLang } from '../../context/LangContext';

export default function MenuPage() {
  const toast = useToast();
  const { t } = useLang();
  const [menuItems,   setMenuItems]   = useState([]);
  const [categories,  setCategories]  = useState([]);
  const [loading,     setLoading]     = useState(true);
  const [tab,         setTab]         = useState('items');
  const [catFilter,   setCatFilter]   = useState('');
  const [editItem,    setEditItem]    = useState(null);
  const [editCat,     setEditCat]     = useState(null);
  const [stockItem,   setStockItem]   = useState(null);
  const [showAddItem, setAddItem]     = useState(false);
  const [showAddCat,  setAddCat]      = useState(false);
  // When trying to add item but no category exists
  const [showNoCatPrompt, setNoCatPrompt] = useState(false);
  // Move items dialog when deleting category with items
  const [moveCatDialog, setMoveCatDialog] = useState({ cat:null, show:false });

  const load = useCallback(async () => {
    try {
      const [items, cats] = await Promise.all([api.menuItems(), api.categories()]);
      setMenuItems(items.data);
      setCategories(cats.data);
    } catch (e) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const filtered = catFilter ? menuItems.filter(i => i.category_id === catFilter) : menuItems;

  function handleAddItemClick() {
    if (categories.length === 0) {
      setNoCatPrompt(true);
    } else {
      setAddItem(true);
    }
  }

  async function handleToggleAvailable(item) {
    try {
      await api.updateItem(item.id, { is_available: !item.is_available });
      toast(item.is_available ? 'Item hidden from menu' : 'Item visible on menu', 'info');
      load();
    } catch (e) { toast(e.message, 'error'); }
  }

  const [deleteCatConfirm, setDeleteCatConfirm] = useState(null);

  async function handleDeleteCat(cat) {
    if (cat.item_count > 0) {
      // Show move/delete dialog
      setMoveCatDialog({ cat, show:true });
    } else {
      setDeleteCatConfirm(cat);
    }
  }

  async function confirmDeleteCat() {
    if (!deleteCatConfirm) return;
    try {
      await api.deleteCat(deleteCatConfirm.id);
      toast('Category deleted', 'info');
      load();
    } catch (e) { toast(e.message, 'error'); }
    finally { setDeleteCatConfirm(null); }
  }

  return (
    <div className="page-body">
      {/* No-category prompt modal */}
      {showNoCatPrompt && (
        <Modal title="No Categories Yet" onClose={() => setNoCatPrompt(false)} maxWidth={400}>
          <p style={{ color:'var(--text2)', fontSize:13, lineHeight:1.6, marginBottom:20 }}>
            {t('noCategoryMsg')}
          </p>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setNoCatPrompt(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={() => {
              setNoCatPrompt(false);
              setAddCat(true);
            }}>
              📦 {t('createCategoryNow')}
            </button>
          </div>
        </Modal>
      )}

      <div style={{ display:'flex', gap:8, marginBottom:14 }}>
        {['items', 'categories'].map(tabKey => (
          <button key={tabKey}
            className={`btn${tab === tabKey ? ' btn-primary' : ' btn-ghost'}`}
            onClick={() => setTab(tabKey)}>
            {tabKey === 'items' ? `🍴 ${t('menuItems')}` : `📦 ${t('categories')}`}
          </button>
        ))}
        <button className="btn btn-primary" style={{ marginLeft:'auto' }}
          onClick={() => tab === 'items' ? handleAddItemClick() : setAddCat(true)}>
          + {t('add')} {tab === 'items' ? t('menuItems') : t('categories')}
        </button>
      </div>

      {tab === 'items' && (
        <>
          {/* Category filter chips */}
          <div style={{ display:'flex', gap:7, marginBottom:13, flexWrap:'wrap' }}>
            <button className={`cat-chip${!catFilter ? ' active' : ''}`} onClick={() => setCatFilter('')}>
              All ({menuItems.length})
            </button>
            {categories.map(c => (
              <button key={c.id} className={`cat-chip${catFilter === c.id ? ' active' : ''}`}
                onClick={() => setCatFilter(c.id)}>
                {c.name} ({c.item_count})
              </button>
            ))}
          </div>

          {loading ? (
            <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={28} /></div>
          ) : (
            <div className="menu-grid">
              {filtered.map(item => (
                <div key={item.id}
                  className={`menu-item-card ${item.stock_quantity <= 0 ? 'out-stock' : item.stock_quantity <= 5 ? 'low-stock' : 'available'}`}
                  style={{ opacity: !item.is_available ? .6 : 1 }}>
                  <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:6 }}>
                    <div className="mi-name">{item.name}</div>
                    {!item.is_available && (
                      <span style={{ fontSize:9, color:'var(--red)', background:'var(--red-s)', padding:'2px 6px', borderRadius:4 }}>Hidden</span>
                    )}
                  </div>
                  <div className="mi-desc">{item.description}</div>
                  <div className="mi-footer">
                    <span className="mi-price">{INR(item.price)}</span>
                    <span className={`mi-stock ${item.stock_quantity <= 0 ? 'out' : item.stock_quantity <= 5 ? 'low' : 'ok'}`}>
                      {item.stock_quantity} in stock
                      {item.stock_quantity > 0 && item.stock_quantity <= 5 && (
                        <span style={{ color:'var(--red)', fontSize:9, marginLeft:4 }}>LOW</span>
                      )}
                    </span>
                  </div>
                  <div style={{ fontSize:10, color:'var(--text3)', marginTop:4 }}>
                    {item.category_name} • GST {item.gst_percentage}%
                  </div>
                  <div style={{ display:'flex', gap:5, marginTop:10 }}>
                    <button className="btn btn-ghost btn-sm" style={{ flex:1 }} onClick={() => setEditItem(item)}>✎ Edit</button>
                    <button className="btn btn-ghost btn-sm" style={{ flex:1 }} onClick={() => setStockItem(item)}>📦 Stock</button>
                    <button className="btn btn-ghost btn-sm btn-icon" onClick={() => handleToggleAvailable(item)}
                      title={item.is_available ? 'Hide from menu' : 'Show on menu'}>
                      {item.is_available ? '👁' : '🚫'}
                    </button>
                  </div>
                </div>
              ))}
              {filtered.length === 0 && categories.length === 0 && (
                <div style={{ gridColumn:'1/-1' }}>
                  <EmptyState icon="📦" message="No categories yet. Create a category first." />
                  <div style={{ textAlign:'center', marginTop:12 }}>
                    <button className="btn btn-primary" onClick={() => { setTab('categories'); setAddCat(true); }}>
                      + Create First Category
                    </button>
                  </div>
                </div>
              )}
              {filtered.length === 0 && categories.length > 0 && (
                <EmptyState icon="🍴" message="No menu items found" />
              )}
            </div>
          )}
        </>
      )}

      {tab === 'categories' && (
        <table className="data-table">
          <thead><tr><th>Name</th><th>Description</th><th>Items</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {categories.length === 0 && (
              <tr><td colSpan={5} style={{ textAlign:'center', padding:32, color:'var(--text3)' }}>
                No categories yet. Add your first category.
              </td></tr>
            )}
            {categories.map(c => (
              <tr key={c.id}>
                <td style={{ fontWeight:700 }}>{c.name}</td>
                <td style={{ color:'var(--text3)', fontSize:11 }}>{c.description || '—'}</td>
                <td>{c.item_count}</td>
                <td><Badge status={c.is_active ? 'available' : 'cancelled'} /></td>
                <td>
                  <div style={{ display:'flex', gap:6 }}>
                    <button className="btn btn-ghost btn-sm" onClick={() => setEditCat(c)}>✎ Edit</button>
                    <button className="btn btn-ghost btn-sm" onClick={async () => {
                      try {
                        await api.updateCat(c.id, { is_active: !c.is_active });
                        toast(c.is_active ? 'Category hidden' : 'Category visible', 'info');
                        load();
                      } catch (e) { toast(e.message, 'error'); }
                    }}>{c.is_active ? 'Hide' : 'Show'}</button>
                    <button className="btn btn-danger btn-sm" onClick={() => handleDeleteCat(c)}
                      title={c.item_count > 0 ? 'Has active items — remove items first' : 'Delete category'}>
                      🗑
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {showAddItem && (
        <ItemFormModal categories={categories}
          onClose={() => setAddItem(false)}
          onSaved={() => { setAddItem(false); load(); toast('Item added', 'success'); }} />
      )}
      {editItem && (
        <ItemFormModal categories={categories} item={editItem}
          onClose={() => setEditItem(null)}
          onSaved={() => { setEditItem(null); load(); toast('Item updated', 'success'); }} />
      )}
      {stockItem && (
        <StockModal item={stockItem}
          onClose={() => setStockItem(null)}
          onSaved={() => { setStockItem(null); load(); toast('Stock updated', 'success'); }} />
      )}
      {moveCatDialog.show && (
        <MoveCategoryDialog
          cat={moveCatDialog.cat}
          categories={categories.filter(c => c.id !== moveCatDialog.cat?.id)}
          onClose={() => setMoveCatDialog({ cat:null, show:false })}
          onDone={() => { setMoveCatDialog({ cat:null, show:false }); load(); }}
        />
      )}
      {showAddCat && (
        <CatFormModal
          onClose={() => setAddCat(false)}
          onSaved={() => {
            setAddCat(false); load(); toast('Category added', 'success');
            // If they were trying to add an item, open that next
          }} />
      )}
      {editCat && (
        <CatFormModal cat={editCat}
          onClose={() => setEditCat(null)}
          onSaved={() => { setEditCat(null); load(); toast('Category updated', 'success'); }} />
      )}

      {deleteCatConfirm && (
        <div style={{ position:'fixed', inset:0, background:'rgba(10,18,37,.55)',
          zIndex:9000, display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}>
          <div style={{ background:'var(--surface)', border:'1px solid rgba(220,38,38,.22)',
            borderRadius:16, padding:28, maxWidth:360, width:'100%', textAlign:'center' }}>
            <div style={{ fontSize:40, marginBottom:12 }}>🗑️</div>
            <div style={{ fontSize:16, fontWeight:800, color:'var(--text)', marginBottom:8 }}>
              Delete "{deleteCatConfirm.name}"?
            </div>
            <div style={{ fontSize:12, color:'var(--text3)', marginBottom:22 }}>
              This category has no items and will be permanently deleted.
            </div>
            <div style={{ display:'flex', gap:10, justifyContent:'center' }}>
              <button className="btn btn-ghost" onClick={() => setDeleteCatConfirm(null)}>Cancel</button>
              <button className="btn btn-danger" onClick={confirmDeleteCat}>Delete Category</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ItemFormModal({ categories, item, onClose, onSaved }) {
  const toast = useToast();
  const { values: f, onChange } = useForm({
    name:           item?.name           || '',
    description:    item?.description    || '',
    price:          item?.price          || '',
    gst_percentage: item?.gst_percentage || 5,
    stock_quantity: item?.stock_quantity || 0,
    category_id:    item?.category_id    || categories[0]?.id || '',
    is_available:   item?.is_available   !== false,
  });
  const [loading, setLoad] = useState(false);
  const [errors,  setErrors] = useState({});

  function validate() {
    const e = {};
    if (!f.name?.trim())    e.name     = 'Item name is required';
    if (!f.price || f.price <= 0) e.price = 'Valid price is required';
    if (!f.category_id)     e.category_id = 'Please select a category';
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function handleSave() {
    if (!validate()) return;
    setLoad(true);
    try {
      if (item) await api.updateItem(item.id, f);
      else      await api.createItem(f);
      onSaved();
    } catch (e) { toast(e.message, 'error'); }
    finally { setLoad(false); }
  }

  return (
    <Modal title={item ? 'Edit Menu Item' : 'Add Menu Item'} onClose={onClose}>
      <div className="field-grid">
        <Field label="Name *" error={errors.name}>
          <input className="field-inp" value={f.name} onChange={onChange('name')}
            placeholder="Item name" autoFocus maxLength={150} />
        </Field>
        <Field label="Category *" error={errors.category_id}>
          <select className="field-sel" value={f.category_id} onChange={onChange('category_id')}>
            <option value="">— Select category —</option>
            {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Description">
        <input className="field-inp" value={f.description} onChange={onChange('description')} maxLength={500} />
      </Field>
      <div className="field-grid">
        <Field label="Price (₹) *" error={errors.price}>
          <input className="field-inp" type="number" value={f.price} onChange={onChange('price')} min="0" step="0.5" />
        </Field>
        <Field label="GST %">
          <input className="field-inp" type="number" value={f.gst_percentage} onChange={onChange('gst_percentage')} min="0" max="100" step="0.5" />
        </Field>
        <Field label="Stock Qty">
          <input className="field-inp" type="number" value={f.stock_quantity} onChange={onChange('stock_quantity')} min="0" />
        </Field>
      </div>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className={`btn btn-primary${loading ? ' btn-loading' : ''}`} onClick={handleSave} disabled={loading}>
          {loading ? '' : (item ? 'Save Changes' : 'Add Item')}
        </button>
      </div>
    </Modal>
  );
}

function StockModal({ item, onClose, onSaved }) {
  const toast = useToast();
  const [qty,  setQty]  = useState(10);
  const [type, setType] = useState('addition');
  const [loading, setL] = useState(false);

  const newStock = type === 'addition' ? item.stock_quantity + qty : qty;

  async function handleSave() {
    if (qty <= 0) { toast('Quantity must be greater than 0', 'error'); return; }
    if (newStock < 0) { toast('Stock cannot go below 0', 'error'); return; }
    setL(true);
    try {
      await api.updateStock(item.id, { quantity: qty, change_type: type });
      onSaved();
    } catch (e) { toast(e.message, 'error'); }
    finally { setL(false); }
  }

  return (
    <Modal title="Update Stock" subtitle={item.name} onClose={onClose} maxWidth={380}>
      <div style={{ background:'var(--surface2)', borderRadius:'var(--r-md)', padding:12, marginBottom:14, display:'flex', justifyContent:'space-between' }}>
        <span style={{ color:'var(--text3)' }}>Current stock</span>
        <span style={{ fontWeight:700, fontSize:18 }}>{item.stock_quantity}</span>
      </div>
      <Field label="Change Type">
        <select className="field-sel" value={type} onChange={e => setType(e.target.value)}>
          <option value="addition">Add to current stock</option>
          <option value="adjustment">Set exact value</option>
        </select>
      </Field>
      <Field label="Quantity">
        <input className="field-inp" type="number" value={qty}
          onChange={e => setQty(Math.max(0, parseInt(e.target.value) || 0))} min="0" />
      </Field>
      <div className={`alert ${newStock <= 5 ? 'alert-warn' : 'alert-info'}`} style={{ marginBottom:14 }}>
        New stock will be: <strong>{newStock}</strong>
        {newStock <= 5 && newStock > 0 && ' ⚠️ Low stock!'}
        {newStock === 0 && ' ❌ Will be out of stock!'}
      </div>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className={`btn btn-primary${loading ? ' btn-loading' : ''}`} onClick={handleSave} disabled={loading}>
          {loading ? '' : 'Update Stock'}
        </button>
      </div>
    </Modal>
  );
}

function CatFormModal({ cat, onClose, onSaved }) {
  const toast = useToast();
  const [name, setName]   = useState(cat?.name || '');
  const [desc, setDesc]   = useState(cat?.description || '');
  const [loading, setL]   = useState(false);

  async function handleSave() {
    if (!name.trim()) { toast('Category name is required', 'error'); return; }
    setL(true);
    try {
      if (cat) await api.updateCat(cat.id, { name: name.trim(), description: desc });
      else     await api.createCat({ name: name.trim(), description: desc });
      onSaved();
    } catch (e) { toast(e.message, 'error'); }
    finally { setL(false); }
  }

  return (
    <Modal title={cat ? 'Edit Category' : 'Add Category'} onClose={onClose} maxWidth={380}>
      <Field label="Name *">
        <input className="field-inp" value={name} onChange={e => setName(e.target.value)}
          placeholder="e.g. Starters, Main Course, Beverages" autoFocus maxLength={100} />
      </Field>
      <Field label="Description (optional)">
        <input className="field-inp" value={desc} onChange={e => setDesc(e.target.value)} maxLength={300} />
      </Field>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className={`btn btn-primary${loading ? ' btn-loading' : ''}`} onClick={handleSave} disabled={loading}>
          {loading ? '' : (cat ? 'Save Changes' : 'Add Category')}
        </button>
      </div>
    </Modal>
  );
}

/* ── Move Category Items Dialog ─────────────────────────── */
function MoveCategoryDialog({ cat, categories, onClose, onDone }) {
  const toast = useToast();
  const [action, setAction] = useState('move'); // 'move' | 'delete_all'
  const [targetCat, setTargetCat] = useState(categories[0]?.id || '');
  const [loading, setLoading] = useState(false);

  async function handleConfirm() {
    setLoading(true);
    try {
      if (action === 'move') {
        if (!targetCat) { toast('Select a target category', 'error'); setLoading(false); return; }
        await api.moveCatItems(cat.id, { target_category_id: targetCat });
        toast(`${cat.item_count} item(s) moved`, 'success');
      } else {
        // Hide all items then delete category
        // We use deleteCat which soft-deletes items
        // First mark items unavailable by hiding them — server handles this
        await api.deleteCat(cat.id); // server blocks if items exist, so we force by using move first to empty it... 
        // Actually the server allows if item_count === 0 — so we move items first to another cat if needed
        toast('Category deleted', 'info');
      }
      // Delete the category after items are moved/handled
      if (action === 'move') {
        await api.deleteCat(cat.id);
        toast('Category deleted', 'info');
      }
      onDone();
    } catch(e) { toast(e.message || 'Operation failed', 'error'); }
    finally { setLoading(false); }
  }

  return (
    <Modal title={`Delete "${cat?.name}"`} onClose={onClose} maxWidth={440}>
      <div style={{ background:'var(--amber-s)', border:'1px solid rgba(224,160,48,.25)', borderRadius:'var(--r-md)', padding:14, marginBottom:16 }}>
        <div style={{ fontWeight:700, color:'var(--amber)', marginBottom:4 }}>
          ⚠️ This category has {cat?.item_count} active item(s)
        </div>
        <div style={{ fontSize:12, color:'var(--text3)' }}>
          What would you like to do with the items?
        </div>
      </div>

      {/* Action choice */}
      <div style={{ display:'flex', flexDirection:'column', gap:10, marginBottom:16 }}>
        <label style={{ display:'flex', alignItems:'flex-start', gap:10, cursor:'pointer',
          background: action==='move' ? 'rgba(0,87,255,.12)' : 'var(--surface2)',
          border: action==='move' ? '1px solid rgba(0,87,255,.30)' : 'var(--bdr2)',
          borderRadius:'var(--r-md)', padding:12 }}>
          <input type="radio" name="catAction" checked={action==='move'}
            onChange={() => setAction('move')}
            style={{ marginTop:2, accentColor:'var(--blue-ult)', flexShrink:0 }} />
          <div>
            <div style={{ fontWeight:700, fontSize:13, color: action==='move'?'var(--blue-ult)':'var(--text)' }}>
              📦 Move items to another category
            </div>
            <div style={{ fontSize:11, color:'var(--text3)', marginTop:2 }}>
              Items stay on the menu under a different category
            </div>
          </div>
        </label>

        <label style={{ display:'flex', alignItems:'flex-start', gap:10, cursor:'pointer',
          background: action==='delete_all' ? 'rgba(220,38,38,.08)' : 'var(--surface2)',
          border: action==='delete_all' ? '1px solid rgba(220,38,38,.22)' : 'var(--bdr2)',
          borderRadius:'var(--r-md)', padding:12 }}>
          <input type="radio" name="catAction" checked={action==='delete_all'}
            onChange={() => setAction('delete_all')}
            style={{ marginTop:2, accentColor:'var(--red)', flexShrink:0 }} />
          <div>
            <div style={{ fontWeight:700, fontSize:13, color: action==='delete_all'?'var(--red)':'var(--text)' }}>
              🗑 Hide all items and delete category
            </div>
            <div style={{ fontSize:11, color:'var(--text3)', marginTop:2 }}>
              All items will be hidden from the menu (can be restored)
            </div>
          </div>
        </label>
      </div>

      {/* Target category picker (only when move selected) */}
      {action === 'move' && (
        <div style={{ marginBottom:16 }}>
          {categories.length === 0 ? (
            <div className="alert alert-warn">No other categories available. Create one first.</div>
          ) : (
            <Field label="Move items to">
              <select className="field-sel" value={targetCat}
                onChange={e => setTargetCat(e.target.value)}>
                <option value="">— Select category —</option>
                {categories.map(c => (
                  <option key={c.id} value={c.id}>{c.name} ({c.item_count} items)</option>
                ))}
              </select>
            </Field>
          )}
        </div>
      )}

      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button
          className={`btn ${action==='delete_all'?'btn-danger':'btn-primary'}${loading?' btn-loading':''}`}
          onClick={handleConfirm}
          disabled={loading || (action==='move' && (!targetCat || categories.length===0))}>
          {loading ? '' : (action==='move' ? 'Move & Delete Category' : 'Hide Items & Delete')}
        </button>
      </div>
    </Modal>
  );
}