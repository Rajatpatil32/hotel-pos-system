import { useState, useEffect, useCallback } from 'react';
import { api } from '../../utils/api';
import { INR, Badge, Modal, EmptyState, Spinner, Field, useForm } from '../../components/shared';
import { useToast } from '../../context/ToastContext';

export default function MenuPage() {
  const toast = useToast();
  const [menuItems,   setMenuItems]   = useState([]);
  const [categories,  setCategories]  = useState([]);
  const [loading,     setLoading]     = useState(true);
  const [tab,         setTab]         = useState('items');
  const [catFilter,   setCatFilter]   = useState('');
  const [editItem,    setEditItem]    = useState(null);
  const [stockItem,   setStockItem]   = useState(null);
  const [showAddItem, setAddItem]     = useState(false);
  const [showAddCat,  setAddCat]      = useState(false);

  const load = useCallback(async () => {
    try {
      const [items, cats] = await Promise.all([api.menuItems(), api.categories()]);
      setMenuItems(items.data);
      setCategories(cats.data);
    } catch (e) { toast(e.message,'error'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const filtered = catFilter ? menuItems.filter(i => i.category_id===catFilter) : menuItems;

  async function handleToggleAvailable(item) {
    try {
      await api.updateItem(item.id, { is_available: !item.is_available });
      toast(item.is_available ? 'Item hidden' : 'Item visible', 'info');
      load();
    } catch (e) { toast(e.message,'error'); }
  }

  return (
    <div className="page-body">
      <div style={{ display:'flex',gap:8,marginBottom:14 }}>
        {['items','categories'].map(t => (
          <button key={t} className={`btn${tab===t?' btn-primary':' btn-ghost'}`}
            onClick={()=>setTab(t)}>
            {t==='items'?'🍴 Menu Items':'📦 Categories'}
          </button>
        ))}
        <button className="btn btn-primary" style={{marginLeft:'auto'}}
          onClick={()=>tab==='items'?setAddItem(true):setAddCat(true)}>
          + Add {tab==='items'?'Item':'Category'}
        </button>
      </div>

      {tab === 'items' && (
        <>
          <div style={{ display:'flex',gap:7,marginBottom:13,flexWrap:'wrap' }}>
            <button className={`cat-chip${!catFilter?' active':''}`} onClick={()=>setCatFilter('')}>All</button>
            {categories.map(c => (
              <button key={c.id} className={`cat-chip${catFilter===c.id?' active':''}`}
                onClick={()=>setCatFilter(c.id)}>{c.name} ({c.item_count})</button>
            ))}
          </div>

          {loading ? (
            <div style={{display:'flex',justifyContent:'center',padding:32}}><Spinner size={28}/></div>
          ) : (
            <div className="menu-grid">
              {filtered.map(item => (
                <div key={item.id} className={`menu-item-card ${item.stock_quantity<=0?'out-stock':item.stock_quantity<=5?'low-stock':'available'}`}
                  style={{opacity:!item.is_available?.6:1}}>
                  <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',marginBottom:6}}>
                    <div className="mi-name">{item.name}</div>
                    {!item.is_available && <span style={{fontSize:9,color:'var(--red)',background:'var(--red-s)',padding:'2px 6px',borderRadius:4}}>Hidden</span>}
                  </div>
                  <div className="mi-desc">{item.description}</div>
                  <div className="mi-footer">
                    <span className="mi-price">{INR(item.price)}</span>
                    <span className={`mi-stock ${item.stock_quantity<=0?'out':item.stock_quantity<=5?'low':'ok'}`}>
                      {item.stock_quantity} in stock
                    </span>
                  </div>
                  <div style={{fontSize:10,color:'var(--cream4)',marginTop:4}}>{item.category_name} • GST {item.gst_percentage}%</div>
                  <div style={{display:'flex',gap:5,marginTop:10}}>
                    <button className="btn btn-ghost btn-sm" style={{flex:1,justifyContent:'center'}} onClick={()=>setEditItem(item)}>✎ Edit</button>
                    <button className="btn btn-ghost btn-sm" style={{flex:1,justifyContent:'center'}} onClick={()=>setStockItem(item)}>📦 Stock</button>
                    <button className="btn btn-ghost btn-sm btn-icon" onClick={()=>handleToggleAvailable(item)}>
                      {item.is_available?'👁':'🚫'}
                    </button>
                  </div>
                </div>
              ))}
              {filtered.length===0 && <EmptyState icon="🍴" message="No menu items found" />}
            </div>
          )}
        </>
      )}

      {tab === 'categories' && (
        <table className="data-table">
          <thead><tr><th>Name</th><th>Description</th><th>Items</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {categories.map(c => (
              <tr key={c.id}>
                <td style={{fontWeight:700}}>{c.name}</td>
                <td style={{color:'var(--cream4)',fontSize:11}}>{c.description}</td>
                <td>{c.item_count}</td>
                <td><Badge status={c.is_active?'available':'cancelled'} /></td>
                <td>
                  <button className="btn btn-ghost btn-sm" onClick={async()=>{
                    await api.updateCat(c.id,{is_active:!c.is_active});
                    toast('Updated','info'); load();
                  }}>Toggle</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {showAddItem && <ItemFormModal categories={categories} onClose={()=>setAddItem(false)} onSaved={()=>{setAddItem(false);load();toast('Item added','success');}} />}
      {editItem    && <ItemFormModal categories={categories} item={editItem} onClose={()=>setEditItem(null)} onSaved={()=>{setEditItem(null);load();toast('Item updated','success');}} />}
      {stockItem   && <StockModal item={stockItem} onClose={()=>setStockItem(null)} onSaved={()=>{setStockItem(null);load();toast('Stock updated','success');}} />}
      {showAddCat  && <CatFormModal onClose={()=>setAddCat(false)} onSaved={()=>{setAddCat(false);load();toast('Category added','success');}} />}
    </div>
  );
}

function ItemFormModal({ categories, item, onClose, onSaved }) {
  const toast = useToast();
  const { values:f, onChange } = useForm({
    name:           item?.name || '',
    description:    item?.description || '',
    price:          item?.price || '',
    gst_percentage: item?.gst_percentage || 5,
    stock_quantity: item?.stock_quantity || 0,
    category_id:    item?.category_id || categories[0]?.id || '',
    is_available:   item?.is_available !== false,
  });
  const [loading, setLoad] = useState(false);

  async function handleSave() {
    setLoad(true);
    try {
      if (item) await api.updateItem(item.id, f);
      else await api.createItem(f);
      onSaved();
    } catch (e) { toast(e.message,'error'); }
    finally { setLoad(false); }
  }

  return (
    <Modal title={item ? 'Edit Item' : 'Add Menu Item'} onClose={onClose}>
      <div className="field-grid">
        <Field label="Name *"><input className="field-inp" value={f.name} onChange={onChange('name')} placeholder="Item name" /></Field>
        <Field label="Category">
          <select className="field-sel" value={f.category_id} onChange={onChange('category_id')}>
            {categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Description"><input className="field-inp" value={f.description} onChange={onChange('description')} /></Field>
      <div className="field-grid">
        <Field label="Price (₹)"><input className="field-inp" type="number" value={f.price} onChange={onChange('price')} min="0" /></Field>
        <Field label="GST %"><input className="field-inp" type="number" value={f.gst_percentage} onChange={onChange('gst_percentage')} min="0" max="100" step="0.5" /></Field>
        <Field label="Stock Qty"><input className="field-inp" type="number" value={f.stock_quantity} onChange={onChange('stock_quantity')} min="0" /></Field>
      </div>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className={`btn btn-primary${loading?' btn-loading':''}`} onClick={handleSave} disabled={loading}>
          {loading ? '' : (item?'Save Changes':'Add Item')}
        </button>
      </div>
    </Modal>
  );
}

function StockModal({ item, onClose, onSaved }) {
  const toast = useToast();
  const [qty, setQty]   = useState(10);
  const [type, setType] = useState('addition');
  const [loading, setL] = useState(false);

  async function handleSave() {
    setL(true);
    try {
      await api.updateStock(item.id, { quantity:qty, change_type:type });
      onSaved();
    } catch (e) { toast(e.message,'error'); }
    finally { setL(false); }
  }

  return (
    <Modal title="Update Stock" subtitle={item.name} onClose={onClose} maxWidth={380}>
      <div style={{ background:'var(--card3)',borderRadius:'var(--r-md)',padding:12,marginBottom:14,display:'flex',justifyContent:'space-between' }}>
        <span style={{color:'var(--cream4)'}}>Current stock</span>
        <span style={{fontWeight:700,fontSize:18}}>{item.stock_quantity}</span>
      </div>
      <Field label="Change Type">
        <select className="field-sel" value={type} onChange={e=>setType(e.target.value)}>
          <option value="addition">Addition (add to current)</option>
          <option value="adjustment">Adjustment (set exact value)</option>
        </select>
      </Field>
      <Field label="Quantity">
        <input className="field-inp" type="number" value={qty} onChange={e=>setQty(parseInt(e.target.value)||0)} min="1" />
      </Field>
      <div className="alert alert-info" style={{marginBottom:14}}>
        New stock will be: <strong>{type==='addition' ? item.stock_quantity+qty : qty}</strong>
      </div>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className={`btn btn-primary${loading?' btn-loading':''}`} onClick={handleSave} disabled={loading}>
          {loading ? '' : 'Update Stock'}
        </button>
      </div>
    </Modal>
  );
}

function CatFormModal({ onClose, onSaved }) {
  const toast = useToast();
  const [name, setName]   = useState('');
  const [desc, setDesc]   = useState('');
  const [loading, setL]   = useState(false);

  async function handleSave() {
    if (!name.trim()) { toast('Name required','error'); return; }
    setL(true);
    try { await api.createCat({ name:name.trim(), description:desc }); onSaved(); }
    catch (e) { toast(e.message,'error'); }
    finally { setL(false); }
  }

  return (
    <Modal title="Add Category" onClose={onClose} maxWidth={380}>
      <Field label="Name"><input className="field-inp" value={name} onChange={e=>setName(e.target.value)} placeholder="Category name" /></Field>
      <Field label="Description"><input className="field-inp" value={desc} onChange={e=>setDesc(e.target.value)} /></Field>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className={`btn btn-primary${loading?' btn-loading':''}`} onClick={handleSave} disabled={loading}>
          {loading ? '' : 'Add Category'}
        </button>
      </div>
    </Modal>
  );
}
