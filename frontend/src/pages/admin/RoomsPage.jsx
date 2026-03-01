import { useState, useEffect, useCallback } from 'react';
import { api } from '../../utils/api';
import { INR, Badge, Modal, EmptyState, Spinner, Field } from '../../components/shared';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import CommentsPanel from '../../components/shared/CommentsPanel';
import { useLang } from '../../context/LangContext';

/* ── constants ─────────────────────────────────────────── */
const REQ_CATEGORIES = [
  { k:'housekeeping', icon:'🧹', label:'Housekeeping' },
  { k:'maintenance',  icon:'🔧', label:'Maintenance'  },
  { k:'food',         icon:'🍽️', label:'Food & Drink'  },
  { k:'amenities',    icon:'🛎️', label:'Amenities'     },
  { k:'complaint',    icon:'⚠️', label:'Complaint'     },
  { k:'general',      icon:'📋', label:'General'       },
];
const REQ_PRIORITY = [
  { k:'low',    label:'Low',    color:'var(--cream4)'  },
  { k:'normal', label:'Normal', color:'var(--cream3)'  },
  { k:'high',   label:'High',   color:'var(--amber)'   },
  { k:'urgent', label:'Urgent', color:'var(--red)'     },
];
const REQ_STATUS = {
  open:        { label:'Open',        color:'var(--amber)',  bg:'var(--amber-s)'   },
  in_progress: { label:'In Progress', color:'var(--gold-lt)',bg:'var(--gold-glow)' },
  resolved:    { label:'Resolved',    color:'var(--green)',  bg:'var(--green-s)'   },
};
const ROOM_TYPES = ['standard','deluxe','suite','executive','villa'];

function catInfo(k)  { return REQ_CATEGORIES.find(c=>c.k===k) || REQ_CATEGORIES[5]; }
function priInfo(k)  { return REQ_PRIORITY.find(p=>p.k===k)   || REQ_PRIORITY[1]; }
function stInfo(k)   { return REQ_STATUS[k]                    || REQ_STATUS.open; }

/* ── RoomsPage ──────────────────────────────────────────── */
export default function RoomsPage() {
  const toast = useToast();
  const { user } = useAuth();
  const [rooms,       setRooms]      = useState([]);
  const [loading,     setLoading]    = useState(true);
  const [filter,      setFilter]     = useState('');
  const [mainTab,     setMainTab]    = useState('rooms'); // 'rooms' | 'manage'

  // Modals
  const [checkinRoom,  setCheckinRoom]  = useState(null);
  const [ledgerRoom,   setLedgerRoom]   = useState(null);
  const [settleRoom,   setSettleRoom]   = useState(null);
  const [reqRoom,      setReqRoom]      = useState(null);
  const [editRoom,     setEditRoom]     = useState(null);   // null = create new
  const [showAddRoom,  setShowAddRoom]  = useState(false);
  const [confirmDel,   setConfirmDel]   = useState(null);   // room to delete

  const { t, lang } = useLang();
  const isAdmin = ['admin','manager'].includes(user?.role);

  const load = useCallback(async () => {
    try {
      const r = await api.rooms(filter ? { status: filter } : {});
      setRooms(r.data || []);
    } catch(e) {
      toast(e.message || 'Failed to load rooms', 'error');
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => { load(); }, [load]);

  async function handleCheckout(room) {
    if (!window.confirm(`Check out ${room.guest_name} from Room ${room.room_number}?\nThis cannot be undone.`)) return;
    try {
      await api.checkOut(room.id);
      toast(`Room ${room.room_number} — ${room.guest_name} checked out`, 'success');
      load();
    } catch(e) { toast(e.message || 'Check-out failed', 'error'); }
  }

  async function handleSetMaintenance(room) {
    try {
      await api.roomStatus(room.id, { status:'maintenance' });
      toast(`Room ${room.room_number} set to maintenance`, 'info');
      load();
    } catch(e) { toast(e.message || 'Failed to update room', 'error'); }
  }

  async function handleMarkVacant(room) {
    try {
      await api.roomStatus(room.id, { status:'vacant' });
      toast(`Room ${room.room_number} is now vacant`, 'success');
      load();
    } catch(e) { toast(e.message || 'Failed to update room', 'error'); }
  }

  async function handleDeleteRoom(room) {
    try {
      await api.deleteRoom(room.id);
      toast(`Room ${room.room_number} deleted`, 'info');
      setConfirmDel(null);
      load();
    } catch(e) {
      toast(e.message || 'Failed to delete room', 'error');
      setConfirmDel(null);
    }
  }

  const grouped = {
    occupied:    rooms.filter(r => r.status==='occupied'),
    vacant:      rooms.filter(r => r.status==='vacant'),
    maintenance: rooms.filter(r => r.status==='maintenance'),
  };

  const renderSection = (label, list) => list.length > 0 && (
    <>
      <div className="form-section">{label} ({list.length})</div>
      <div className="rooms-grid">
        {list.map(room => (
          <RoomCard key={room.id} room={room} currentUser={user} isAdmin={isAdmin}
            onCheckin={()=>setCheckinRoom(room)}
            onCheckout={()=>handleCheckout(room)}
            onLedger={()=>setLedgerRoom(room)}
            onSettle={()=>setSettleRoom(room)}
            onMaintenance={()=>handleSetMaintenance(room)}
            onMarkVacant={()=>handleMarkVacant(room)}
            onRequests={()=>setReqRoom(room)}
            onEdit={()=>setEditRoom(room)}
            onDelete={()=>setConfirmDel(room)} />
        ))}
      </div>
    </>
  );

  const vacantCount = rooms.filter(r => r.status === 'vacant').length;
  const occupiedCount = rooms.filter(r => r.status === 'occupied').length;
  const maintCount = rooms.filter(r => r.status === 'maintenance').length;

  return (
    <div className="page-body">
      {/* ── Room Stats Bar ── */}
      {!loading && rooms.length > 0 && (
        <div style={{ display:'flex', gap:8, marginBottom:14, flexWrap:'wrap' }}>
          {[
            { val: rooms.length,  label: t('allRooms'),    color:'var(--gold-lt)',  bg:'rgba(201,147,58,.12)', filt:'' },
            { val: occupiedCount, label: t('occupied'),    color:'var(--amber)',    bg:'rgba(224,160,48,.12)', filt:'occupied' },
            { val: vacantCount,   label: t('vacant'),      color:'var(--green)',    bg:'rgba(76,175,130,.12)', filt:'vacant' },
            { val: maintCount,    label: t('maintenance'), color:'var(--red)',      bg:'rgba(224,85,85,.1)',   filt:'maintenance' },
          ].map(r => (            // ← always show ALL buttons; never hide any
            <button key={r.filt}
              onClick={() => setFilter(f => f===r.filt ? '' : r.filt)}
              style={{
                padding:'5px 14px', borderRadius:99, cursor:'pointer', fontSize:12, fontWeight:700,
                background: filter===r.filt ? r.bg : 'var(--card3)',
                border: filter===r.filt ? '1px solid '+r.color+'55' : 'var(--border2)',
                color: filter===r.filt ? r.color : (r.val === 0 ? 'var(--cream5)' : 'var(--cream4)'),
                fontFamily:'inherit', transition:'all .12s',
                outline: filter===r.filt ? '2px solid '+r.color+'40' : 'none',
                opacity: r.val === 0 && filter !== r.filt ? 0.45 : 1,
              }}>
              {r.val} {r.label}
            </button>
          ))}
        </div>
      )}

      {/* Main tabs: Dashboard | Manage Rooms */}
      {isAdmin && (
        <div style={{ display:'flex', gap:6, marginBottom:14 }}>
          <button className={`btn${mainTab==='rooms'?' btn-primary':' btn-ghost'}`}
            onClick={() => setMainTab('rooms')}>🏨 Room Dashboard</button>
          <button className={`btn${mainTab==='manage'?' btn-primary':' btn-ghost'}`}
            onClick={() => setMainTab('manage')}>⚙️ Manage Rooms</button>
        </div>
      )}

      {/* ── ROOM DASHBOARD TAB ── */}
      {mainTab === 'rooms' && (
        <>
          {/* Filter bar */}
          <div style={{ display:'flex', gap:9, marginBottom:18, flexWrap:'wrap', alignItems:'center' }}>
            {['','occupied','vacant','maintenance'].map(s => (
              <button key={s} onClick={()=>setFilter(s)}
                className={`btn btn-sm${filter===s?' btn-primary':' btn-ghost'}`}>
                {s===''?'All Rooms':s.charAt(0).toUpperCase()+s.slice(1)}
              </button>
            ))}
            <div style={{ marginLeft:'auto', display:'flex', gap:12, fontSize:11, color:'var(--cream4)' }}>
              <span>🏨 {grouped.occupied.length} occupied</span>
              <span>🟢 {grouped.vacant.length} vacant</span>
              <span>🔧 {grouped.maintenance.length} maintenance</span>
            </div>
            <button className="btn btn-ghost btn-sm" onClick={load} title="Refresh">↻</button>
          </div>

          {loading ? (
            <div style={{ display:'flex', justifyContent:'center', padding:40 }}>
              <Spinner size={32}/>
            </div>
          ) : rooms.length === 0 ? (
            <EmptyState icon="🏨" message={filter ? `No ${filter} rooms found` : 'No rooms yet. Go to Manage Rooms to add rooms.'} />
          ) : (
            <>
              {(!filter||filter==='occupied')    && renderSection('Occupied Rooms', grouped.occupied)}
              {(!filter||filter==='vacant')      && <div style={{marginTop:18}}>{renderSection('Vacant Rooms', grouped.vacant)}</div>}
              {(!filter||filter==='maintenance') && <div style={{marginTop:18}}>{renderSection('Under Maintenance', grouped.maintenance)}</div>}
              {!loading && rooms.length > 0 && grouped.occupied.length===0 && grouped.vacant.length===0 && grouped.maintenance.length===0 && (
                <EmptyState icon="🔍" message="No rooms match this filter" />
              )}
            </>
          )}
        </>
      )}

      {/* ── MANAGE ROOMS TAB ── */}
      {mainTab === 'manage' && isAdmin && (
        <ManageRoomsTab
          rooms={rooms}
          loading={loading}
          onRefresh={load}
          onAdd={() => setShowAddRoom(true)}
          onEdit={(room) => setEditRoom(room)}
          onDelete={(room) => setConfirmDel(room)}
        />
      )}

      {/* ── MODALS ── */}
      {checkinRoom && (
        <CheckinModal room={checkinRoom} onClose={()=>setCheckinRoom(null)}
          onDone={()=>{ setCheckinRoom(null); load(); }} />
      )}
      {ledgerRoom && (
        <LedgerModal room={ledgerRoom} onClose={()=>setLedgerRoom(null)} />
      )}
      {settleRoom && (
        <SettleModal room={settleRoom} onClose={()=>setSettleRoom(null)}
          onDone={()=>{ setSettleRoom(null); load(); toast('Ledger settled & room checked out!','success'); }} />
      )}
      {reqRoom && (
        <RequestsModal room={reqRoom} currentUser={user} onClose={()=>setReqRoom(null)} />
      )}
      {showAddRoom && (
        <RoomFormModal onClose={()=>setShowAddRoom(false)}
          onSaved={()=>{ setShowAddRoom(false); load(); toast('Room added','success'); }} />
      )}
      {editRoom && (
        <RoomFormModal room={editRoom} onClose={()=>setEditRoom(null)}
          onSaved={()=>{ setEditRoom(null); load(); toast('Room updated','success'); }} />
      )}
      {confirmDel && (
        <ConfirmDeleteRoomModal room={confirmDel}
          onCancel={()=>setConfirmDel(null)}
          onConfirm={()=>handleDeleteRoom(confirmDel)} />
      )}
    </div>
  );
}

/* ── Manage Rooms Tab ────────────────────────────────────── */
function ManageRoomsTab({ rooms, loading, onRefresh, onAdd, onEdit, onDelete }) {
  return (
    <div>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:16 }}>
        <div style={{ fontSize:13, color:'var(--cream4)' }}>{rooms.length} room{rooms.length!==1?'s':''} total</div>
        <div style={{ display:'flex', gap:8 }}>
          <button className="btn btn-ghost btn-sm" onClick={onRefresh}>↻ Refresh</button>
          <button className="btn btn-primary" onClick={onAdd}>+ Add Room</button>
        </div>
      </div>

      {loading ? (
        <div style={{ display:'flex', justifyContent:'center', padding:40 }}><Spinner size={28}/></div>
      ) : rooms.length === 0 ? (
        <EmptyState icon="🏨" message="No rooms yet. Click + Add Room to get started." />
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th>Room #</th><th>Type</th><th>Floor</th><th>Rate/Night</th>
              <th>Status</th><th>Guest</th><th>QR Token</th><th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rooms.map(room => (
              <tr key={room.id}>
                <td style={{ fontWeight:700 }}>{room.room_number}</td>
                <td style={{ textTransform:'capitalize' }}>{room.room_type}</td>
                <td>{room.floor}</td>
                <td>{room.rate_per_night ? INR(room.rate_per_night) : '—'}</td>
                <td><Badge status={room.status}/></td>
                <td style={{ fontSize:11, color:'var(--cream4)' }}>{room.guest_name || '—'}</td>
                <td style={{ fontSize:9, color:'var(--cream4)', fontFamily:'monospace', maxWidth:120, overflow:'hidden', textOverflow:'ellipsis' }}>
                  {room.qr_token ? (
                    <span title={room.qr_token}>{room.qr_token.slice(0,20)}…</span>
                  ) : '—'}
                </td>
                <td>
                  <div style={{ display:'flex', gap:5 }}>
                    <button className="btn btn-ghost btn-sm"
                      onClick={() => onEdit(room)}
                      disabled={room.status !== 'vacant'}
                      title={room.status !== 'vacant' ? 'Can only edit vacant rooms' : 'Edit room'}>
                      ✎ Edit
                    </button>
                    <button className="btn btn-danger btn-sm"
                      onClick={() => onDelete(room)}
                      disabled={room.status === 'occupied'}
                      title={room.status === 'occupied' ? 'Check out guest before deleting' : 'Delete room'}>
                      🗑
                    </button>
                    {room.qr_token && (
                      <button className="btn btn-ghost btn-sm"
                        title="Copy QR URL for this room"
                        onClick={() => {
                          const url = `${window.location.origin}/room/${room.qr_token}`;
                          navigator.clipboard?.writeText(url).then(()=>{}).catch(()=>{});
                          alert(`Room QR URL:\n${url}\n\nShare this with guests so they can submit service requests.`);
                        }}>
                        📋 QR Link
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/* ── Room Form Modal (Add / Edit) ───────────────────────── */
function RoomFormModal({ room, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({
    room_number:    room?.room_number    || '',
    room_type:      room?.room_type      || 'standard',
    floor:          room?.floor          || 1,
    rate_per_night: room?.rate_per_night || '',
  });
  const [loading, setLoading] = useState(false);
  const setF = (k, v) => setForm(f => ({ ...f, [k]: v }));

  async function handleSave() {
    if (!form.room_number?.toString().trim()) {
      toast('Room number is required', 'error'); return;
    }
    setLoading(true);
    try {
      if (room) await api.updateRoom(room.id, form);
      else      await api.createRoom(form);
      onSaved();
    } catch(e) { toast(e.message || 'Failed to save room', 'error'); }
    finally { setLoading(false); }
  }

  return (
    <Modal title={room ? `Edit Room ${room.room_number}` : 'Add New Room'} onClose={onClose} maxWidth={400}>
      {room && room.status !== 'vacant' && (
        <div className="alert alert-warn" style={{ marginBottom:14 }}>
          ⚠️ This room is {room.status}. Only vacant rooms can be edited.
        </div>
      )}
      <div className="field-grid">
        <Field label="Room Number *">
          <input className="field-inp" value={form.room_number} autoFocus
            onChange={e => setF('room_number', e.target.value)}
            placeholder="e.g. 101, 2A, PH1" maxLength={20} />
        </Field>
        <Field label="Floor">
          <input className="field-inp" type="number" value={form.floor} min={1} max={100}
            onChange={e => setF('floor', parseInt(e.target.value) || 1)} />
        </Field>
      </div>
      <Field label="Room Type">
        <select className="field-sel" value={form.room_type}
          onChange={e => setF('room_type', e.target.value)}>
          {ROOM_TYPES.map(t => (
            <option key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</option>
          ))}
        </select>
      </Field>
      <Field label="Rate per Night (₹)">
        <input className="field-inp" type="number" value={form.rate_per_night} min={0} step={50}
          onChange={e => setF('rate_per_night', e.target.value)}
          placeholder="0" />
      </Field>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className={`btn btn-primary${loading?' btn-loading':''}`}
          onClick={handleSave} disabled={loading}>
          {loading ? '' : (room ? 'Save Changes' : 'Add Room')}
        </button>
      </div>
    </Modal>
  );
}

/* ── Confirm Delete Room Modal ───────────────────────────── */
function ConfirmDeleteRoomModal({ room, onCancel, onConfirm }) {
  const [loading, setLoading] = useState(false);
  async function go() {
    setLoading(true);
    await onConfirm();
    setLoading(false);
  }
  return (
    <Modal title="Delete Room" onClose={onCancel} maxWidth={380}>
      <div style={{ textAlign:'center', padding:'8px 0 20px' }}>
        <div style={{ fontSize:40, marginBottom:12 }}>🗑️</div>
        <div style={{ fontSize:14, fontWeight:700, color:'var(--cream)', marginBottom:8 }}>
          Delete Room {room.room_number}?
        </div>
        <div style={{ fontSize:12, color:'var(--cream4)', lineHeight:1.6 }}>
          This will permanently remove the room. All past orders and history will remain.<br/>
          {room.status !== 'vacant' && (
            <span style={{ color:'var(--amber)' }}>Room must be vacant before deleting.</span>
          )}
        </div>
      </div>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onCancel}>Cancel</button>
        <button className={`btn btn-danger${loading?' btn-loading':''}`}
          onClick={go} disabled={loading || room.status === 'occupied'}>
          {loading ? '' : 'Delete Room'}
        </button>
      </div>
    </Modal>
  );
}

/* ── Room Card ──────────────────────────────────────────── */
function RoomCard({ room, onCheckin, onCheckout, onLedger, onSettle, onMaintenance, onMarkVacant, onRequests, onEdit, onDelete, currentUser, isAdmin }) {
  const isOccupied    = room.status === 'occupied';
  const isVacant      = room.status === 'vacant';
  const isMaintenance = room.status === 'maintenance';
  const [showComments, setShowComments] = useState(false);

  const nights = isOccupied && room.check_in_date && room.check_out_date
    ? Math.max(1, Math.ceil((new Date(room.check_out_date) - new Date(room.check_in_date)) / 86400000))
    : 0;

  // Room QR URL for sharing with guest
  const roomQrUrl = room.qr_token
    ? `${window.location.origin}/room/${room.qr_token}`
    : null;

  return (
    <div className={`room-card ${room.status}`}>
      {/* Header */}
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:8 }}>
        <div>
          <div className="room-number">{room.room_number}</div>
          <div className="room-type" style={{ textTransform:'capitalize' }}>
            {room.room_type} · Floor {room.floor}
            {room.rate_per_night > 0 && <span style={{ color:'var(--gold-lt)', marginLeft:6 }}>{INR(room.rate_per_night)}/night</span>}
          </div>
        </div>
        <Badge status={room.status}/>
      </div>

      {/* Guest info */}
      {isOccupied && (
        <div style={{ marginBottom:8 }}>
          <div className="room-guest">👤 {room.guest_name}</div>
          {room.guest_phone && <div className="room-dates">📞 {room.guest_phone}</div>}
          <div className="room-dates" style={{ marginTop:4 }}>
            📅 {room.check_in_date ? new Date(room.check_in_date).toLocaleDateString('en-IN') : '—'}
            {' → '}
            {room.check_out_date ? new Date(room.check_out_date).toLocaleDateString('en-IN') : '—'}
            {nights > 0 && <span style={{ color:'var(--gold-lt)', marginLeft:6 }}>({nights}n)</span>}
          </div>
        </div>
      )}

      {/* Maintenance notice */}
      {isMaintenance && (
        <div style={{ fontSize:11, color:'var(--amber)', marginBottom:8, background:'var(--amber-s)', padding:'6px 8px', borderRadius:6 }}>
          🔧 Under maintenance
        </div>
      )}

      {/* Action buttons */}
      <div className="room-actions" style={{ marginTop:8 }}>
        {isVacant && isAdmin && (
          <>
            <button className="btn btn-primary btn-sm" onClick={onCheckin}>Check In</button>
            <button className="btn btn-ghost btn-sm" onClick={onMaintenance} title="Set to maintenance">🔧 Maint.</button>
          </>
        )}
        {isOccupied && (
          <>
            <button className="btn btn-ghost btn-sm" onClick={onLedger}>📋 Ledger</button>
            {isAdmin && (
              <button className="btn btn-ghost btn-sm" style={{ color:'var(--green)' }} onClick={onSettle}>💳 Settle</button>
            )}
            {isAdmin && (
              <button className="btn btn-danger btn-sm" onClick={onCheckout}>Check Out</button>
            )}
          </>
        )}
        {isMaintenance && isAdmin && (
          <button className="btn btn-primary btn-sm" onClick={onMarkVacant}>✓ Mark Vacant</button>
        )}
      </div>

      {/* Service requests + QR + Comments */}
      <div style={{ display:'flex', gap:6, marginTop:10, flexWrap:'wrap' }}>
        <button onClick={onRequests} style={{
          flex:1, minWidth:80, padding:'7px 0', borderRadius:'var(--r-md)', cursor:'pointer',
          background:'var(--gold-glow)', border:'1px solid var(--gold-rim)',
          color:'var(--gold-lt)', fontSize:11, fontWeight:700, fontFamily:'inherit',
          display:'flex', alignItems:'center', justifyContent:'center', gap:5,
        }}>
          🔔 Requests
        </button>
        {isAdmin && (
          <button onClick={() => setShowComments(v => !v)} style={{
            flex:1, minWidth:80, padding:'7px 0', borderRadius:'var(--r-md)', cursor:'pointer',
            background:'var(--card3)', border:'var(--border2)',
            color:'var(--cream4)', fontSize:11, fontWeight:700, fontFamily:'inherit',
            display:'flex', alignItems:'center', justifyContent:'center', gap:5,
          }}>
            💬 Notes{showComments ? ' ▲' : ' ▼'}
          </button>
        )}
        {isAdmin && roomQrUrl && isOccupied && (
          <button
            title="Share QR link with guest"
            onClick={() => {
              navigator.clipboard?.writeText(roomQrUrl).then(()=>{}).catch(()=>{});
              alert(`Guest Service QR URL:\n${roomQrUrl}\n\nShare this with the guest so they can submit service requests from their device.`);
            }}
            style={{
              padding:'7px 10px', borderRadius:'var(--r-md)', cursor:'pointer',
              background:'var(--card3)', border:'var(--border2)',
              color:'var(--cream4)', fontSize:11, fontWeight:700, fontFamily:'inherit',
            }}>
            📲 Share QR
          </button>
        )}
      </div>

      {/* Staff notes (comments) */}
      {showComments && (
        <div style={{ marginTop:10 }}>
          <CommentsPanel entityType="room" entityId={room.id} currentUser={currentUser}/>
        </div>
      )}
    </div>
  );
}

/* ── Requests Modal ─────────────────────────────────────── */
function RequestsModal({ room, currentUser, onClose }) {
  const toast = useToast();
  const [requests, setRequests]   = useState([]);
  const [loading,  setLoading]    = useState(true);
  const [showForm, setShowForm]   = useState(false);
  const [filterSt, setFilterSt]   = useState('');
  const [form, setForm] = useState({ category:'general', priority:'normal', title:'', description:'' });
  const [saving, setSaving] = useState(false);

  useEffect(() => { loadReqs(); }, []);

  async function loadReqs() {
    setLoading(true);
    try {
      const r = await api.roomRequests({ room_id: room.id });
      setRequests(r.data || []);
    } catch(e) { toast(e.message || 'Failed to load requests', 'error'); }
    finally { setLoading(false); }
  }

  async function handleCreate() {
    if (!form.title.trim()) { toast('Title required', 'error'); return; }
    setSaving(true);
    try {
      await api.createRoomRequest({ ...form, room_id: room.id, title: form.title.trim() });
      toast('Request raised', 'success');
      setShowForm(false);
      setForm({ category:'general', priority:'normal', title:'', description:'' });
      loadReqs();
    } catch(e) { toast(e.message || 'Failed to raise request', 'error'); }
    finally { setSaving(false); }
  }

  async function handleStatus(id, status) {
    try {
      await api.updateRoomRequest(id, { status });
      setRequests(prev => prev.map(r => r.id===id
        ? {...r, status, resolved_at: status==='resolved' ? new Date().toISOString() : r.resolved_at}
        : r));
      toast(status==='resolved' ? '✅ Marked resolved' : 'Status updated', 'success');
    } catch(e) { toast(e.message || 'Failed to update', 'error'); }
  }

  async function handleDelete(id) {
    if (!window.confirm('Delete this request?')) return;
    try {
      await api.deleteRoomRequest(id);
      setRequests(prev => prev.filter(r => r.id!==id));
      toast('Request deleted', 'info');
    } catch(e) { toast(e.message || 'Failed to delete', 'error'); }
  }

  const shown = filterSt ? requests.filter(r => r.status===filterSt) : requests;
  const openCount = requests.filter(r => r.status==='open').length;
  const inpCount  = requests.filter(r => r.status==='in_progress').length;

  return (
    <Modal title={`Room ${room.room_number} — Service Requests`}
      subtitle={room.guest_name ? `Guest: ${room.guest_name}` : undefined}
      maxWidth={580} onClose={onClose}>

      {/* Stats + filter row */}
      <div style={{ display:'flex', gap:7, marginBottom:16, flexWrap:'wrap', alignItems:'center' }}>
        {[
          { k:'', label:'All', count: requests.length },
          { k:'open',        label:'Open',        count: openCount },
          { k:'in_progress', label:'In Progress',  count: inpCount },
          { k:'resolved',    label:'Resolved',     count: requests.filter(r=>r.status==='resolved').length },
        ].map(f => (
          <button key={f.k} onClick={()=>setFilterSt(f.k)} style={{
            padding:'5px 12px', borderRadius:99, fontFamily:'inherit',
            fontSize:11, fontWeight:700, cursor:'pointer',
            background: filterSt===f.k ? 'var(--gold-glow)' : 'transparent',
            border: filterSt===f.k ? '1px solid var(--gold-rim)' : '1px solid rgba(255,248,230,.08)',
            color: filterSt===f.k ? 'var(--gold-lt)' : 'var(--cream4)',
          }}>
            {f.label}{f.count > 0 && <span style={{ marginLeft:5, opacity:.7 }}>({f.count})</span>}
          </button>
        ))}
        <button onClick={()=>setShowForm(v=>!v)}
          className="btn btn-primary btn-sm"
          style={{ marginLeft:'auto' }}>
          {showForm ? '✕ Cancel' : '+ New Request'}
        </button>
      </div>

      {/* New request form */}
      {showForm && (
        <div style={{ background:'var(--card3)', borderRadius:'var(--r-lg)',
          padding:16, marginBottom:16, border:'1px solid var(--gold-rim)' }}>
          <div style={{ fontSize:12, fontWeight:700, color:'var(--gold-lt)', marginBottom:12 }}>
            🔔 Raise New Request
          </div>
          <div style={{ marginBottom:12 }}>
            <div style={{ fontSize:10, color:'var(--cream4)', marginBottom:6, textTransform:'uppercase', letterSpacing:.8 }}>Category</div>
            <div style={{ display:'flex', gap:6, flexWrap:'wrap' }}>
              {REQ_CATEGORIES.map(c => (
                <button key={c.k} onClick={()=>setForm(f=>({...f,category:c.k}))} style={{
                  padding:'5px 10px', borderRadius:99, fontSize:11, fontWeight:600,
                  cursor:'pointer', fontFamily:'inherit',
                  background: form.category===c.k ? 'var(--gold-glow)' : 'transparent',
                  border: form.category===c.k ? '1px solid var(--gold-rim)' : '1px solid rgba(255,248,230,.08)',
                  color: form.category===c.k ? 'var(--gold-lt)' : 'var(--cream4)',
                }}>
                  {c.icon} {c.label}
                </button>
              ))}
            </div>
          </div>
          <div style={{ marginBottom:12 }}>
            <div style={{ fontSize:10, color:'var(--cream4)', marginBottom:6, textTransform:'uppercase', letterSpacing:.8 }}>Priority</div>
            <div style={{ display:'flex', gap:6 }}>
              {REQ_PRIORITY.map(p => (
                <button key={p.k} onClick={()=>setForm(f=>({...f,priority:p.k}))} style={{
                  flex:1, padding:'6px 0', borderRadius:8, fontSize:11, fontWeight:700,
                  cursor:'pointer', fontFamily:'inherit', textAlign:'center',
                  background: form.priority===p.k ? p.color+'22' : 'transparent',
                  border: form.priority===p.k ? '1px solid '+p.color : '1px solid rgba(255,248,230,.08)',
                  color: form.priority===p.k ? p.color : 'var(--cream4)',
                }}>{p.label}</button>
              ))}
            </div>
          </div>
          <input className="field-inp" placeholder="Brief title (e.g. AC not working)" maxLength={200}
            value={form.title} onChange={e=>setForm(f=>({...f,title:e.target.value}))}
            style={{ marginBottom:8 }} autoFocus />
          <textarea className="field-inp" placeholder="Additional details (optional)" rows={2}
            value={form.description} onChange={e=>setForm(f=>({...f,description:e.target.value}))}
            maxLength={600} style={{ resize:'none', marginBottom:12 }} />
          <button className={`btn btn-primary${saving?' btn-loading':''}`}
            onClick={handleCreate} disabled={saving||!form.title.trim()}
            style={{ width:'100%', justifyContent:'center' }}>
            {saving ? '' : '🔔 Raise Request'}
          </button>
        </div>
      )}

      {/* Requests list */}
      {loading ? (
        <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner/></div>
      ) : shown.length === 0 ? (
        <EmptyState icon={filterSt ? '🔍' : '🔔'}
          message={filterSt ? 'No requests with this status' : 'No service requests yet'} />
      ) : (
        <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
          {shown.map(req => {
            const cat = catInfo(req.category);
            const pri = priInfo(req.priority);
            const st  = stInfo(req.status);
            return (
              <div key={req.id} style={{
                background:'var(--card3)', borderRadius:'var(--r-lg)',
                border:'1px solid rgba(255,248,230,.07)',
                borderLeft:`3px solid ${st.color}`,
                padding:'12px 14px',
              }}>
                <div style={{ display:'flex', alignItems:'flex-start', gap:8, marginBottom:8 }}>
                  <span style={{ fontSize:18, flexShrink:0, marginTop:1 }}>{cat.icon}</span>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontWeight:700, fontSize:13, color:'var(--cream)', marginBottom:2 }}>
                      {req.title}
                    </div>
                    {req.description && (
                      <div style={{ fontSize:11, color:'var(--cream4)', lineHeight:1.45, marginBottom:4 }}>
                        {req.description}
                      </div>
                    )}
                    <div style={{ display:'flex', gap:6, flexWrap:'wrap', alignItems:'center' }}>
                      <span style={{
                        background: st.bg, color: st.color,
                        fontSize:9, fontWeight:800, padding:'2px 8px', borderRadius:99,
                        textTransform:'uppercase', letterSpacing:.5,
                      }}>{st.label}</span>
                      <span style={{ fontSize:9, color:pri.color, fontWeight:700 }}>
                        {req.priority==='urgent'?'🔴':req.priority==='high'?'🟠':req.priority==='low'?'🔵':'⚪'} {pri.label}
                      </span>
                      <span style={{ fontSize:9, color:'var(--cream4)' }}>{cat.label}</span>
                      {req.raised_by && (
                        <span style={{ fontSize:9, color:'var(--cream4)' }}>by {req.raised_by}</span>
                      )}
                      <span style={{ fontSize:9, color:'var(--cream4)', marginLeft:'auto' }}>
                        {new Date(req.created_at).toLocaleDateString('en-IN',{day:'numeric',month:'short'})}
                        {' '}{new Date(req.created_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}
                      </span>
                    </div>
                  </div>
                </div>
                {req.status==='resolved' && req.resolved_at && (
                  <div style={{ fontSize:10, color:'var(--green)', marginBottom:8,
                    background:'var(--green-s)', padding:'4px 8px', borderRadius:6 }}>
                    ✅ Resolved {new Date(req.resolved_at).toLocaleDateString('en-IN',{day:'numeric',month:'short'})}
                    {' at '}{new Date(req.resolved_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}
                  </div>
                )}
                {req.status !== 'resolved' && (
                  <div style={{ display:'flex', gap:6, flexWrap:'wrap' }}>
                    {req.status === 'open' && (
                      <button onClick={()=>handleStatus(req.id,'in_progress')} style={{
                        padding:'5px 12px', borderRadius:99, fontSize:10, fontWeight:700,
                        background:'var(--gold-glow)', border:'1px solid var(--gold-rim)',
                        color:'var(--gold-lt)', cursor:'pointer', fontFamily:'inherit',
                      }}>▶ Start</button>
                    )}
                    {req.status === 'in_progress' && (
                      <button onClick={()=>handleStatus(req.id,'open')} style={{
                        padding:'5px 12px', borderRadius:99, fontSize:10, fontWeight:700,
                        background:'transparent', border:'1px solid rgba(255,248,230,.1)',
                        color:'var(--cream4)', cursor:'pointer', fontFamily:'inherit',
                      }}>◀ Re-open</button>
                    )}
                    <button onClick={()=>handleStatus(req.id,'resolved')} style={{
                      padding:'5px 12px', borderRadius:99, fontSize:10, fontWeight:700,
                      background:'var(--green-s)', border:'1px solid rgba(76,175,130,.3)',
                      color:'var(--green)', cursor:'pointer', fontFamily:'inherit',
                    }}>✓ Resolve</button>
                    {['admin','manager'].includes(currentUser?.role) && (
                      <button onClick={()=>handleDelete(req.id)} style={{
                        marginLeft:'auto', padding:'5px 10px', borderRadius:99, fontSize:10, fontWeight:700,
                        background:'var(--red-s)', border:'1px solid rgba(224,85,85,.3)',
                        color:'var(--red)', cursor:'pointer', fontFamily:'inherit',
                      }}>🗑</button>
                    )}
                  </div>
                )}
                {req.status === 'resolved' && ['admin','manager'].includes(currentUser?.role) && (
                  <button onClick={()=>handleDelete(req.id)} style={{
                    padding:'4px 10px', borderRadius:99, fontSize:10, fontWeight:700,
                    background:'var(--red-s)', border:'1px solid rgba(224,85,85,.3)',
                    color:'var(--red)', cursor:'pointer', fontFamily:'inherit',
                  }}>🗑 Delete</button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}

/* ── Check-in Modal ─────────────────────────────────────── */
function CheckinModal({ room, onClose, onDone }) {
  const toast = useToast();
  const localDate = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  };
  const tomorrow = () => {
    const d = new Date(Date.now() + 86400000);
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  };

  const [form, setForm] = useState({
    guest_name:'', guest_phone:'', check_in_date:localDate(), check_out_date:tomorrow()
  });
  const [loading, setLoading] = useState(false);
  const setF = (k,v) => setForm(f=>({...f,[k]:v}));

  async function handleCheckin() {
    if (!form.guest_name.trim()) { toast('Guest name is required', 'error'); return; }
    if (new Date(form.check_out_date) <= new Date(form.check_in_date)) {
      toast('Check-out date must be after check-in date', 'error'); return;
    }
    setLoading(true);
    try {
      await api.checkIn(room.id, form);
      toast(`Room ${room.room_number} — ${form.guest_name} checked in successfully`, 'success');
      onDone();
    } catch(e) { toast(e.message || 'Check-in failed. Please try again.', 'error'); }
    finally { setLoading(false); }
  }

  return (
    <Modal title={`Check In — Room ${room.room_number}`} onClose={onClose} maxWidth={420}>
      <div className="form-section" style={{ textTransform:'capitalize' }}>
        {room.room_type} · Floor {room.floor}
        {room.rate_per_night > 0 && ` · ${INR(room.rate_per_night)}/night`}
      </div>
      <Field label="Guest Name *">
        <input className="field-inp" value={form.guest_name}
          onChange={e=>setF('guest_name',e.target.value)}
          placeholder="Full name" autoFocus maxLength={100}/>
      </Field>
      <Field label="Guest Phone">
        <input className="field-inp" value={form.guest_phone}
          onChange={e=>setF('guest_phone',e.target.value)}
          placeholder="+91 98765 43210" type="tel" maxLength={20}/>
      </Field>
      <div className="field-grid">
        <Field label="Check-in Date *">
          <input className="field-inp" type="date" value={form.check_in_date}
            onChange={e=>setF('check_in_date',e.target.value)}/>
        </Field>
        <Field label="Check-out Date *">
          <input className="field-inp" type="date" value={form.check_out_date}
            onChange={e=>setF('check_out_date',e.target.value)} min={form.check_in_date}/>
        </Field>
      </div>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className={`btn btn-primary${loading?' btn-loading':''}`}
          onClick={handleCheckin} disabled={loading}>
          {loading ? '' : 'Confirm Check-In'}
        </button>
      </div>
    </Modal>
  );
}

/* ── Ledger Modal ───────────────────────────────────────── */
function LedgerModal({ room, onClose }) {
  const toast = useToast();
  const [data, setData]       = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr]         = useState('');

  useEffect(() => {
    api.roomLedger(room.id)
      .then(r => setData(r.data))
      .catch(e => setErr(e.message || 'Failed to load ledger'))
      .finally(() => setLoading(false));
  }, [room.id]);

  return (
    <Modal title={`Room Ledger — ${room.room_number}`} subtitle={room.guest_name} onClose={onClose} maxWidth={580}>
      {loading && (
        <div style={{ display:'flex', justifyContent:'center', padding:40 }}><Spinner size={28}/></div>
      )}
      {err && (
        <div className="alert alert-warn">{err}</div>
      )}
      {!loading && !err && data && (
        <>
          {data.orders?.length === 0 ? (
            <div style={{ padding:20, textAlign:'center', color:'var(--cream4)' }}>
              ✅ No unpaid orders for this room
            </div>
          ) : (
            <div style={{ overflowX:'auto' }}>
              <table className="data-table">
                <thead><tr><th>#</th><th>Items</th><th>Status</th><th>Time</th><th>Amount</th></tr></thead>
                <tbody>
                  {(data.orders||[]).map(o => (
                    <tr key={o.id}>
                      <td style={{ fontFamily:'monospace', fontSize:10 }}>{o.order_number}</td>
                      <td style={{ fontSize:11 }}>
                        {(o.items||[]).map(i => `${i.item_name}×${i.quantity}`).join(', ') || '—'}
                      </td>
                      <td><Badge status={o.status}/></td>
                      <td style={{ fontSize:10, color:'var(--cream4)' }}>
                        {new Date(o.created_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}
                      </td>
                      <td style={{ fontWeight:700, color:'var(--gold-lt)' }}>{INR(o.total_amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div style={{ background:'var(--card3)', borderRadius:'var(--r-md)', padding:14, marginTop:14,
            display:'flex', justifyContent:'space-between', alignItems:'center' }}>
            <span style={{ color:'var(--cream4)', fontSize:13 }}>Total Pending</span>
            <span style={{ fontSize:22, fontWeight:900, color: data.total_due > 0 ? 'var(--red)' : 'var(--green)' }}>
              {INR(data.total_due)}
            </span>
          </div>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={onClose}>Close</button>
          </div>
        </>
      )}
    </Modal>
  );
}

/* ── Settle Modal ───────────────────────────────────────── */
function SettleModal({ room, onClose, onDone }) {
  const toast = useToast();
  const [mode, setMode]       = useState('cash');
  const [ref,  setRef]        = useState('');
  const [data, setData]       = useState(null);
  const [loading, setLoading] = useState(false);
  const [dataLoading, setDataLoading] = useState(true);

  useEffect(() => {
    api.roomLedger(room.id)
      .then(r => setData(r.data))
      .catch(() => {})
      .finally(() => setDataLoading(false));
  }, [room.id]);

  async function handleSettle() {
    setLoading(true);
    try {
      await api.settleRoom(room.id, { payment_mode:mode, transaction_reference:ref });
      onDone();
    } catch(e) { toast(e.message || 'Settlement failed. Please try again.', 'error'); }
    finally { setLoading(false); }
  }

  return (
    <Modal title={`Settle Room ${room.room_number}`} subtitle={room.guest_name} onClose={onClose} maxWidth={420}>
      {dataLoading ? (
        <div style={{ display:'flex', justifyContent:'center', padding:24 }}><Spinner/></div>
      ) : (
        <>
          {data && (
            <div style={{ background:'var(--card3)', borderRadius:'var(--r-md)', padding:13, marginBottom:16,
              display:'flex', justifyContent:'space-between', alignItems:'center' }}>
              <div>
                <div style={{ fontSize:11, color:'var(--cream4)' }}>Total Pending</div>
                <div style={{ fontSize:24, fontWeight:900, color:'var(--red)' }}>{INR(data.total_due)}</div>
                <div style={{ fontSize:11, color:'var(--cream4)' }}>{data.orders?.length || 0} orders</div>
              </div>
              <div style={{ textAlign:'right', fontSize:11, color:'var(--cream4)' }}>
                <div>Room {room.room_number}</div>
                {room.guest_name && <div>{room.guest_name}</div>}
              </div>
            </div>
          )}
          {data?.total_due === 0 && (
            <div className="alert alert-info" style={{ marginBottom:14 }}>
              ✅ No pending dues. You can still check out the room.
            </div>
          )}
          <Field label="Payment Mode">
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:7 }}>
              {[['cash','💵','Cash'],['card','💳','Card'],['upi','📱','UPI'],['bank_transfer','🏦','Bank Transfer']].map(([k,ic,lb]) => (
                <button key={k} onClick={()=>setMode(k)} className="btn btn-sm" style={{
                  justifyContent:'center', minHeight:44,
                  background: mode===k ? 'var(--gold-glow)' : 'var(--card3)',
                  border:     mode===k ? '1px solid var(--gold-rim)' : 'var(--border2)',
                  color:      mode===k ? 'var(--gold-lt)' : 'var(--cream4)',
                }}>{ic} {lb}</button>
              ))}
            </div>
          </Field>
          {mode !== 'cash' && (
            <Field label="Transaction Reference">
              <input className="field-inp" placeholder="Txn ID (optional)"
                value={ref} onChange={e=>setRef(e.target.value)} />
            </Field>
          )}
          <div className="alert alert-warn" style={{ marginBottom:14 }}>
            ⚠️ All pending orders will be marked paid and the room will be checked out.
          </div>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
            <button className={`btn btn-primary${loading?' btn-loading':''}`}
              onClick={handleSettle} disabled={loading}>
              {loading ? '' : 'Settle & Check Out'}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}