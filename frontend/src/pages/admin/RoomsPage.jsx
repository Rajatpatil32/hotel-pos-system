import { useState, useEffect, useCallback } from 'react';
import { api } from '../../utils/api';
import { INR, Badge, Modal, EmptyState, Spinner, Field, SkeletonCard, SkeletonTable } from '../../components/shared';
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

/* ── Status config ──────────────────────────────────────── */
const STATUS_CONFIG = {
  occupied:    { color:'#e05555', bg:'rgba(224,85,85,.13)',   border:'rgba(224,85,85,.3)',   icon:'🔴', label:'Occupied'    },
  vacant:      { color:'#4caf82', bg:'rgba(76,175,130,.1)',   border:'rgba(76,175,130,.25)', icon:'🟢', label:'Vacant'      },
  maintenance: { color:'#e0a030', bg:'rgba(224,160,48,.12)',  border:'rgba(224,160,48,.3)',  icon:'🟡', label:'Maintenance' },
  cleaning:    { color:'#5b9cf6', bg:'rgba(91,156,246,.1)',   border:'rgba(91,156,246,.25)', icon:'🔵', label:'Cleaning'    },
};

function catInfo(k) { return REQ_CATEGORIES.find(c=>c.k===k) || REQ_CATEGORIES[5]; }
function priInfo(k) { return REQ_PRIORITY.find(p=>p.k===k)   || REQ_PRIORITY[1]; }
function stInfo(k)  { return REQ_STATUS[k]                    || REQ_STATUS.open; }

/* ── Color-coded Status Badge ───────────────────────────── */
function StatusBadge({ status }) {
  const cfg = STATUS_CONFIG[status] || { color:'var(--cream4)', bg:'transparent', border:'transparent', label: status, icon:'⬜' };
  return (
    <span style={{
      display:'inline-flex', alignItems:'center', gap:4,
      padding:'3px 9px', borderRadius:99, fontSize:9, fontWeight:800,
      textTransform:'uppercase', letterSpacing:.8,
      color:cfg.color, background:cfg.bg, border:`1px solid ${cfg.border}`,
      whiteSpace:'nowrap', flexShrink:0,
    }}>
      {cfg.icon} {cfg.label}
    </span>
  );
}

/* ── RoomsPage ──────────────────────────────────────────── */
export default function RoomsPage() {
  const toast = useToast();
  const { user } = useAuth();
  const [rooms,      setRooms]     = useState([]);
  const [staff,      setStaff]     = useState([]);
  const [loading,    setLoading]   = useState(true);
  const [filter,     setFilter]    = useState('');
  const [mainTab,    setMainTab]   = useState('rooms');

  const [checkinRoom,  setCheckinRoom]  = useState(null);
  const [ledgerRoom,   setLedgerRoom]   = useState(null);
  const [settleRoom,   setSettleRoom]   = useState(null);
  const [reqRoom,      setReqRoom]      = useState(null);
  const [editRoom,     setEditRoom]     = useState(null);
  const [showAddRoom,  setShowAddRoom]  = useState(false);
  const [confirmDel,   setConfirmDel]   = useState(null);
  const [confirmVacant, setConfirmVacant] = useState(null);
  const [assignRoom,   setAssignRoom]   = useState(null);
  const [editGuestRoom, setEditGuestRoom] = useState(null);
  const [commentsRoom, setCommentsRoom] = useState(null); // modal — open by clicking 💬

  const { t, lang } = useLang();
  const isAdmin = ['admin','manager'].includes(user?.role);

  // Load staff once on mount — independent of filter changes
  useEffect(() => {
    api.listStaff()
      .then(r => setStaff(r.data || []))
      .catch(() => {}); // staff table may not exist yet
  }, []);

  const load = useCallback(async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    try {
      const roomsRes = await api.rooms(filter ? { status: filter } : {});
      setRooms(roomsRes.data || []);
    } catch(e) {
      toast(e.message || 'Failed to load rooms', 'error');
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => { load(); }, [load]);

  async function handleCheckout(room) {
    // If balance is due, skip the error toast and open Settle modal
    // which handles date confirmation + payment in one guided flow.
    try {
      await api.checkOut(room.id);
      toast(`Room ${room.room_number} — ${room.guest_name} checked out`, 'success');
      load();
    } catch(e) {
      if (e.code === 'UNPAID_ORDERS' || e.code === 'UNPAID_RENT') {
        setSettleRoom(room);
      } else {
        toast(e.message || 'Check-out failed', 'error');
      }
    }
  }

  async function handleSetMaintenance(room) {
    try {
      await api.roomStatus(room.id, { status:'maintenance' });
      toast(`Room ${room.room_number} set to maintenance`, 'info');
      load();
    } catch(e) { toast(e.message || 'Failed to update room', 'error'); }
  }

  async function handleSetCleaning(room) {
    try {
      await api.roomStatus(room.id, { status:'cleaning' });
      toast(`Room ${room.room_number} set to cleaning`, 'info');
      load();
    } catch(e) { toast(e.message || 'Failed to update room', 'error'); }
  }

  async function handleMarkVacant(room) {
    setConfirmVacant(room);
  }

  async function confirmMarkVacant() {
    if (!confirmVacant) return;
    try {
      await api.roomStatus(confirmVacant.id, { status:'vacant' });
      toast(`Room ${confirmVacant.room_number} is now vacant ✓`, 'success');
      load();
    } catch(e) { toast(e.message || 'Failed to update room', 'error'); }
    finally { setConfirmVacant(null); }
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

  async function handleAssignStaff(room, staffId) {
    // Optimistic update — instantly reflect change in UI
    const staffMember = staff.find(s => s.id === staffId);
    setRooms(prev => prev.map(r =>
      r.id === room.id
        ? { ...r, assigned_staff_id: staffId || null, assigned_staff_name: staffMember?.name || null }
        : r
    ));
    setAssignRoom(null);
    try {
      await api.assignRoomStaff(room.id, { assigned_staff_id: staffId || null });
      toast(staffId ? `${staffMember?.name || 'Staff'} assigned to Room ${room.room_number}` : 'Staff unassigned', 'success');
      load(false); // silent background refresh to sync with server
    } catch(e) {
      toast(e.message || 'Failed to assign staff', 'error');
      load(false); // revert optimistic update on error
    }
  }

  const grouped = {
    occupied:    rooms.filter(r => r.status==='occupied'),
    vacant:      rooms.filter(r => r.status==='vacant'),
    maintenance: rooms.filter(r => r.status==='maintenance'),
    cleaning:    rooms.filter(r => r.status==='cleaning'),
  };

  const vacantCount   = rooms.filter(r => r.status === 'vacant').length;
  const occupiedCount = rooms.filter(r => r.status === 'occupied').length;
  const maintCount    = rooms.filter(r => r.status === 'maintenance').length;
  const cleanCount    = rooms.filter(r => r.status === 'cleaning').length;

  const renderSection = (label, list, statusKey) => list.length > 0 && (
    <>
      <div className="form-section" style={{ display:'flex', alignItems:'center', gap:8 }}>
        <span>{label}</span>
        <span style={{
          fontSize:10, fontWeight:800, padding:'2px 8px', borderRadius:99,
          background: STATUS_CONFIG[statusKey]?.bg || 'var(--card3)',
          color: STATUS_CONFIG[statusKey]?.color || 'var(--cream4)',
          border: `1px solid ${STATUS_CONFIG[statusKey]?.border || 'transparent'}`,
        }}>{list.length}</span>
      </div>
      <div className="rooms-grid content-ready">
        {list.map(room => (
          <RoomCard key={room.id} room={room} currentUser={user} isAdmin={isAdmin} staffList={staff}
            onOpenComments={()=>setCommentsRoom(room)}
            onCheckin={()=>setCheckinRoom(room)}
            onCheckout={()=>handleCheckout(room)}
            onLedger={()=>setLedgerRoom(room)}
            onSettle={()=>setSettleRoom(room)}
            onMaintenance={()=>handleSetMaintenance(room)}
            onMarkVacant={()=>handleMarkVacant(room)}
            onRequests={()=>setReqRoom(room)}
            onEdit={()=>setEditRoom(room)}
            onEditGuest={()=>setEditGuestRoom(room)}
            onDelete={()=>setConfirmDel(room)}
            onAssign={()=>setAssignRoom(room)}
            onSetCleaning={()=>handleSetCleaning(room)} />
        ))}
      </div>
    </>
  );

  return (
    <div className="page-body">

      {/* ── Stats Bar — always show all, dim zeros ── */}
      {!loading && (
        <div style={{ display:'flex', gap:8, marginBottom:14, flexWrap:'wrap' }}>
          {[
            { val:rooms.length,  label:t('allRooms'),    cfg:{ color:'var(--gold-lt)', bg:'rgba(201,147,58,.12)', border:'rgba(201,147,58,.25)' }, filt:'' },
            { val:occupiedCount, label:t('occupied'),    cfg:STATUS_CONFIG.occupied,    filt:'occupied' },
            { val:vacantCount,   label:t('vacant'),      cfg:STATUS_CONFIG.vacant,      filt:'vacant' },
            { val:maintCount,    label:t('maintenance'), cfg:STATUS_CONFIG.maintenance, filt:'maintenance' },
            { val:cleanCount,    label:'Cleaning',       cfg:STATUS_CONFIG.cleaning,    filt:'cleaning' },
          ].map(r => (
            <button key={r.filt}
              onClick={() => setFilter(f => f===r.filt ? '' : r.filt)}
              style={{
                padding:'5px 14px', borderRadius:99, cursor:'pointer', fontSize:12, fontWeight:700,
                background: filter===r.filt ? r.cfg.bg   : 'var(--card3)',
                border:     filter===r.filt ? `1px solid ${r.cfg.border||r.cfg.color+'55'}` : 'var(--border2)',
                color:      filter===r.filt ? r.cfg.color : (r.val===0 ? '#3a3020' : 'var(--cream4)'),
                fontFamily:'inherit', transition:'all .12s',
                outline:    filter===r.filt ? `2px solid ${r.cfg.color}30` : 'none',
                opacity:    r.val===0 && filter!==r.filt ? 0.42 : 1,
              }}>
              {r.val} {r.label}
            </button>
          ))}
        </div>
      )}

      {/* ── Tabs ── */}
      {isAdmin && (
        <div style={{ display:'flex', gap:6, marginBottom:14 }}>
          <button className={`btn${mainTab==='rooms'?' btn-primary':' btn-ghost'}`}
            onClick={() => setMainTab('rooms')}>🏨 Room Dashboard</button>
          <button className={`btn${mainTab==='manage'?' btn-primary':' btn-ghost'}`}
            onClick={() => setMainTab('manage')}>⚙️ Manage Rooms</button>
          <button className={`btn${mainTab==='history'?' btn-primary':' btn-ghost'}`}
            onClick={() => setMainTab('history')}>📜 Room History</button>
        </div>
      )}

      {/* ── ROOM DASHBOARD TAB ── */}
      {mainTab === 'rooms' && (
        <>
          <div style={{ display:'flex', gap:9, marginBottom:18, flexWrap:'wrap', alignItems:'center' }}>
            {['','occupied','vacant','maintenance','cleaning'].map(s => (
              <button key={s} onClick={()=>setFilter(s)}
                className={`btn btn-sm${filter===s?' btn-primary':' btn-ghost'}`}>
                {s===''?'All Rooms':s.charAt(0).toUpperCase()+s.slice(1)}
              </button>
            ))}
            <div style={{ marginLeft:'auto', display:'flex', gap:10, fontSize:11 }}>
              <span style={{ color:STATUS_CONFIG.occupied.color }}>🔴 {grouped.occupied.length}</span>
              <span style={{ color:STATUS_CONFIG.vacant.color }}>🟢 {grouped.vacant.length}</span>
              <span style={{ color:STATUS_CONFIG.maintenance.color }}>🟡 {grouped.maintenance.length}</span>
              {grouped.cleaning.length > 0 && <span style={{ color:STATUS_CONFIG.cleaning.color }}>🔵 {grouped.cleaning.length}</span>}
            </div>
            <button className="btn btn-ghost btn-sm" onClick={load} title="Refresh">↻</button>
          </div>

          {loading ? (
            <SkeletonCard count={6} />
          ) : rooms.length === 0 ? (
            <EmptyState icon="🏨" message={filter ? `No ${filter} rooms found` : 'No rooms yet. Go to Manage Rooms to add rooms.'} />
          ) : (
            <>
              {(!filter||filter==='occupied')    && renderSection('Occupied Rooms',  grouped.occupied,    'occupied')}
              {(!filter||filter==='cleaning')    && <div style={{marginTop:18}}>{renderSection('Being Cleaned',  grouped.cleaning, 'cleaning')}</div>}
              {(!filter||filter==='vacant')      && <div style={{marginTop:18}}>{renderSection('Vacant Rooms',   grouped.vacant,   'vacant')}</div>}
              {(!filter||filter==='maintenance') && <div style={{marginTop:18}}>{renderSection('Maintenance',    grouped.maintenance,'maintenance')}</div>}
              {!loading && rooms.length>0 && grouped.occupied.length===0 && grouped.vacant.length===0 && grouped.maintenance.length===0 && grouped.cleaning.length===0 && (
                <EmptyState icon="🔍" message="No rooms match this filter" />
              )}
            </>
          )}
        </>
      )}

      {/* ── MANAGE ROOMS TAB ── */}
      {mainTab === 'manage' && isAdmin && (
        <ManageRoomsTab rooms={rooms} loading={loading} onRefresh={load}
          onAdd={() => setShowAddRoom(true)}
          onEdit={(room) => setEditRoom(room)}
          onDelete={(room) => setConfirmDel(room)}
          onEditGuest={(room) => setEditGuestRoom(room)} />
      )}

      {/* ── HISTORY TAB ── */}
      {mainTab === 'history' && isAdmin && <RoomHistoryTab />}

      {/* ── MODALS ── */}
      {checkinRoom  && <CheckinModal room={checkinRoom} onClose={()=>setCheckinRoom(null)} onDone={()=>{setCheckinRoom(null);load();}} />}
      {ledgerRoom   && <LedgerModal room={ledgerRoom} onClose={()=>setLedgerRoom(null)} />}
      {settleRoom   && <SettleModal room={settleRoom} onClose={()=>setSettleRoom(null)} onDone={()=>{setSettleRoom(null);load();toast('Ledger settled & room checked out!','success');}} />}
      {reqRoom      && <RequestsModal room={reqRoom} currentUser={user} onClose={()=>setReqRoom(null)} />}
      {assignRoom   && <AssignStaffModal room={assignRoom} staffList={staff} onClose={()=>setAssignRoom(null)} onAssign={(sid)=>handleAssignStaff(assignRoom,sid)} />}
      {commentsRoom && (
        <Modal title={`Notes — Room ${commentsRoom.room_number}`}
          subtitle={commentsRoom.guest_name || undefined}
          onClose={()=>setCommentsRoom(null)} maxWidth={560}>
          <CommentsPanel entityType="room" entityId={commentsRoom.id} currentUser={user}/>
        </Modal>
      )}
      {editGuestRoom && <EditGuestModal room={editGuestRoom} onClose={()=>setEditGuestRoom(null)}
        onSaved={(updated) => {
          setRooms(prev => prev.map(r => r.id === updated.id ? { ...r, ...updated } : r));
          setEditGuestRoom(null);
          toast(`Room ${updated.room_number} — guest info updated`, 'success');
        }} />}
      {showAddRoom  && <RoomFormModal onClose={()=>setShowAddRoom(false)} onSaved={()=>{setShowAddRoom(false);load();toast('Room added','success');}} />}
      {editRoom     && <RoomFormModal room={editRoom} onClose={()=>setEditRoom(null)} onSaved={()=>{setEditRoom(null);load();toast('Room updated','success');}} />}
      {confirmDel   && <ConfirmDeleteRoomModal room={confirmDel} onCancel={()=>setConfirmDel(null)} onConfirm={()=>handleDeleteRoom(confirmDel)} />}

      {/* Inline vacant confirmation */}
      {confirmVacant && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.85)',
          zIndex:9000, display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}>
          <div style={{ background:'var(--card2)', border:'1px solid rgba(224,160,48,.3)',
            borderRadius:16, padding:28, maxWidth:380, width:'100%', textAlign:'center' }}>
            <div style={{ fontSize:40, marginBottom:12 }}>🏨</div>
            <div style={{ fontSize:16, fontWeight:800, color:'var(--cream)', marginBottom:8 }}>
              Mark Room {confirmVacant.room_number} as Vacant?
            </div>
            <div style={{ fontSize:12, color:'var(--cream4)', marginBottom:22, lineHeight:1.6 }}>
              This will clear the room status. Make sure the guest has checked out.
            </div>
            <div style={{ display:'flex', gap:10, justifyContent:'center' }}>
              <button className="btn btn-ghost" onClick={() => setConfirmVacant(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={confirmMarkVacant}>Mark Vacant</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Manage Rooms Tab ────────────────────────────────────── */
function ManageRoomsTab({ rooms, loading, onRefresh, onAdd, onEdit, onDelete, onEditGuest }) {
  const toast = useToast();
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
        <SkeletonTable rows={6} cols={8} />
      ) : rooms.length === 0 ? (
        <EmptyState icon="🏨" message="No rooms yet. Click + Add Room to get started." />
      ) : (
        <div style={{ overflowX:'auto' }}>
          <table className="data-table">
            <thead>
              <tr><th>Room #</th><th>Type</th><th>Floor</th><th>Rate/Night</th><th>Status</th><th>Guest</th><th>Assigned</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {rooms.map(room => (
                <tr key={room.id}>
                  <td style={{ fontWeight:700 }}>{room.room_number}</td>
                  <td style={{ textTransform:'capitalize' }}>{room.room_type}</td>
                  <td>{room.floor}</td>
                  <td>{room.rate_per_night ? INR(room.rate_per_night) : '—'}</td>
                  <td><StatusBadge status={room.status}/></td>
                  <td style={{ fontSize:11, color:'var(--cream4)' }}>{room.guest_name || '—'}</td>
                  <td style={{ fontSize:11, color: room.assigned_staff_name ? 'var(--green)' : 'var(--cream4)' }}>
                    {room.assigned_staff_name || '—'}
                  </td>
                  <td>
                    <div style={{ display:'flex', gap:5 }}>
                      {room.status === 'vacant' ? (
                        <button className="btn btn-ghost btn-sm" onClick={()=>onEdit(room)} title="Edit room details">✎ Room</button>
                      ) : (
                        <span title={`Room details locked — status: ${room.status}`}
                          style={{ padding:'4px 8px', fontSize:10, color:'var(--cream4)', opacity:.35, cursor:'not-allowed' }}>✎ Room</span>
                      )}
                      {['occupied','cleaning','maintenance'].includes(room.status) && (
                        <button className="btn btn-ghost btn-sm" onClick={()=>onEditGuest(room)}
                          title="Edit guest / stay info"
                          style={{ color:'var(--gold)', border:'1px solid rgba(201,147,58,.25)' }}>
                          ✎ Guest
                        </button>
                      )}
                      <button className="btn btn-danger btn-sm" onClick={()=>onDelete(room)}
                        disabled={room.status === 'occupied'} title={room.status === 'occupied' ? 'Check out first' : 'Delete'}>🗑</button>
                      {room.qr_token && (
                        <button className="btn btn-ghost btn-sm" title="Copy QR URL"
                          onClick={() => {
                            const url = `${window.location.origin}/room/${room.qr_token}`;
                            navigator.clipboard?.writeText(url)
                              .then(() => toast('Room QR URL copied!', 'success'))
                              .catch(() => toast('Copy failed — try manually', 'warning'));
                          }}>📋</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ── Room Form Modal ─────────────────────────────────────── */
function RoomFormModal({ room, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({
    room_number:    room?.room_number    || '',
    room_type:      room?.room_type      || 'standard',
    floor:          room?.floor          || 1,
    rate_per_night: room?.rate_per_night || '',
  });
  const [loading, setLoading] = useState(false);
  const setF = (k,v) => setForm(f=>({...f,[k]:v}));

  async function handleSave() {
    if (!form.room_number?.toString().trim()) { toast('Room number is required','error'); return; }
    setLoading(true);
    try {
      if (room) await api.updateRoom(room.id, form);
      else      await api.createRoom(form);
      onSaved();
    } catch(e) { toast(e.message||'Failed to save room','error'); }
    finally { setLoading(false); }
  }

  return (
    <Modal title={room ? `Edit Room ${room.room_number}` : 'Add New Room'} onClose={onClose} maxWidth={400}>
      {room && room.status !== 'vacant' && (
        <div className="alert alert-warn" style={{ marginBottom:14 }}>⚠️ Only vacant rooms can be edited.</div>
      )}
      <div className="field-grid">
        <Field label="Room Number *">
          <input className="field-inp" value={form.room_number} autoFocus
            onChange={e=>setF('room_number',e.target.value)} placeholder="e.g. 101" maxLength={20}/>
        </Field>
        <Field label="Floor">
          <input className="field-inp" type="number" value={form.floor} min={1} max={100}
            onChange={e=>setF('floor',parseInt(e.target.value)||1)}/>
        </Field>
      </div>
      <Field label="Room Type">
        <select className="field-sel" value={form.room_type} onChange={e=>setF('room_type',e.target.value)}>
          {ROOM_TYPES.map(t => <option key={t} value={t}>{t.charAt(0).toUpperCase()+t.slice(1)}</option>)}
        </select>
      </Field>
      <Field label="Rate per Night (₹)">
        <input className="field-inp" type="number" value={form.rate_per_night} min={0} step={50}
          onChange={e=>setF('rate_per_night',e.target.value)} placeholder="0"/>
      </Field>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className={`btn btn-primary${loading?' btn-loading':''}`} onClick={handleSave} disabled={loading}>
          {loading ? '' : (room ? 'Save Changes' : 'Add Room')}
        </button>
      </div>
    </Modal>
  );
}

/* ── Confirm Delete Modal ────────────────────────────────── */
function ConfirmDeleteRoomModal({ room, onCancel, onConfirm }) {
  const [loading, setLoading] = useState(false);
  async function go() { setLoading(true); await onConfirm(); setLoading(false); }
  return (
    <Modal title="Delete Room" onClose={onCancel} maxWidth={380}>
      <div style={{ textAlign:'center', padding:'8px 0 20px' }}>
        <div style={{ fontSize:40, marginBottom:12 }}>🗑️</div>
        <div style={{ fontSize:14, fontWeight:700, color:'var(--cream)', marginBottom:8 }}>Delete Room {room.room_number}?</div>
        <div style={{ fontSize:12, color:'var(--cream4)', lineHeight:1.6 }}>
          This permanently removes the room. History remains.
          {room.status !== 'vacant' && <><br/><span style={{ color:'var(--amber)' }}>Room must be vacant first.</span></>}
        </div>
      </div>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onCancel}>Cancel</button>
        <button className={`btn btn-danger${loading?' btn-loading':''}`} onClick={go}
          disabled={loading || room.status==='occupied'}>
          {loading ? '' : 'Delete Room'}
        </button>
      </div>
    </Modal>
  );
}


/* ── Edit Guest Info Modal (works on occupied rooms) ─────── */
function EditGuestModal({ room, onClose, onSaved }) {
  const toast = useToast();
  const fmt = d => d ? (typeof d === 'string' ? d.slice(0,10) : new Date(d).toISOString().slice(0,10)) : '';

  const [form, setForm] = useState({
    guest_name:     room.guest_name     || '',
    guest_phone:    room.guest_phone    || '',
    check_in_date:  fmt(room.check_in_date),
    check_out_date: fmt(room.check_out_date),
    rate_per_night: room.rate_per_night || '',
    notes:          room.notes          || '',
  });
  const [loading, setLoading] = useState(false);
  const setF = (k, v) => setForm(f => ({ ...f, [k]: v }));

  async function handleSave() {
    if (!form.guest_name.trim()) { toast('Guest name is required', 'error'); return; }
    if (form.check_out_date && form.check_in_date &&
        new Date(form.check_out_date) <= new Date(form.check_in_date)) {
      toast('Check-out must be after check-in', 'error'); return;
    }
    setLoading(true);
    try {
      const r = await api.updateGuest(room.id, {
        guest_name:     form.guest_name.trim(),
        guest_phone:    form.guest_phone.trim() || null,
        check_in_date:  form.check_in_date  || null,
        check_out_date: form.check_out_date || null,
        rate_per_night: form.rate_per_night !== '' ? parseFloat(form.rate_per_night) : null,
        notes:          form.notes.trim()   || null,
      });
      onSaved(r.data);
    } catch(e) {
      toast(e.message || 'Failed to update guest info', 'error');
    } finally {
      setLoading(false);
    }
  }

  const inpStyle = {
    background:'var(--card3)', border:'1px solid rgba(255,248,230,.1)',
    borderRadius:8, padding:'8px 12px', color:'var(--cream)',
    fontSize:13, width:'100%', fontFamily:'inherit',
    transition:'border-color .15s',
  };

  return (
    <Modal title={`Edit — Room ${room.room_number}`}
      subtitle={`Currently: ${room.guest_name || 'Occupied'}`}
      onClose={onClose} maxWidth={460}>

      {/* Info banner */}
      <div style={{
        marginBottom:16, padding:'9px 13px', borderRadius:9,
        background:'rgba(201,147,58,.08)', border:'1px solid rgba(201,147,58,.2)',
        fontSize:11, color:'var(--gold-lt)', display:'flex', gap:7, alignItems:'center',
      }}>
        <span>✎</span>
        <span>You can edit guest details without checking out. Changes take effect immediately.</span>
      </div>

      {/* Guest Name + Phone */}
      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12, marginBottom:12 }}>
        <Field label="Guest Name *">
          <input style={inpStyle} value={form.guest_name} autoFocus
            onChange={e=>setF('guest_name', e.target.value)} placeholder="Full name" maxLength={100}
            onFocus={e=>e.target.style.borderColor='rgba(201,147,58,.5)'}
            onBlur={e=>e.target.style.borderColor='rgba(255,248,230,.1)'} />
        </Field>
        <Field label="Phone">
          <input style={inpStyle} value={form.guest_phone} type="tel"
            onChange={e=>setF('guest_phone', e.target.value)} placeholder="+91 98765 43210" maxLength={20}
            onFocus={e=>e.target.style.borderColor='rgba(201,147,58,.5)'}
            onBlur={e=>e.target.style.borderColor='rgba(255,248,230,.1)'} />
        </Field>
      </div>

      {/* Dates */}
      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12, marginBottom:12 }}>
        <Field label="Check-in Date">
          <input style={inpStyle} type="date" value={form.check_in_date}
            onChange={e=>setF('check_in_date', e.target.value)}
            onFocus={e=>e.target.style.borderColor='rgba(201,147,58,.5)'}
            onBlur={e=>e.target.style.borderColor='rgba(255,248,230,.1)'} />
        </Field>
        <Field label="Check-out Date">
          <input style={inpStyle} type="date" value={form.check_out_date}
            min={form.check_in_date}
            onChange={e=>setF('check_out_date', e.target.value)}
            onFocus={e=>e.target.style.borderColor='rgba(201,147,58,.5)'}
            onBlur={e=>e.target.style.borderColor='rgba(255,248,230,.1)'} />
        </Field>
      </div>

      {/* Rate */}
      <Field label="Rate per Night (₹)">
        <input style={{ ...inpStyle, marginBottom:12 }} type="number" value={form.rate_per_night}
          min={0} step={50} placeholder="0"
          onChange={e=>setF('rate_per_night', e.target.value)}
          onFocus={e=>e.target.style.borderColor='rgba(201,147,58,.5)'}
          onBlur={e=>e.target.style.borderColor='rgba(255,248,230,.1)'} />
      </Field>

      {/* Notes */}
      <Field label="Notes / Special Requests">
        <textarea style={{ ...inpStyle, resize:'vertical', minHeight:72 }}
          value={form.notes} placeholder="Any notes or special requests…"
          onChange={e=>setF('notes', e.target.value)} maxLength={500}
          onFocus={e=>e.target.style.borderColor='rgba(201,147,58,.5)'}
          onBlur={e=>e.target.style.borderColor='rgba(255,248,230,.1)'} />
      </Field>

      <div className="modal-actions" style={{ marginTop:4 }}>
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className={`btn btn-primary${loading?' btn-loading':''}`}
          onClick={handleSave} disabled={loading}>
          {loading ? '' : '✓ Save Changes'}
        </button>
      </div>
    </Modal>
  );
}

/* ── Assign Staff Modal ─────────────────────────────────── */
function AssignStaffModal({ room, staffList, onClose, onAssign }) {
  const [selected, setSelected] = useState(room.assigned_staff_id || '');
  const [saving, setSaving] = useState(false);
  // Only show active staff; if staffList is empty, show a helpful message
  const active = staffList.filter(s => s.is_active !== false);

  async function handleSave() { setSaving(true); await onAssign(selected||null); setSaving(false); }

  return (
    <Modal title={`Assign Staff — Room ${room.room_number}`} onClose={onClose} maxWidth={380}>
      <div style={{ marginBottom:16 }}>
        <div style={{ fontSize:12, color:'var(--cream4)', marginBottom:10 }}>
          Select a staff member to assign to this room.
        </div>

        {/* None option */}
        <div onClick={()=>setSelected('')} style={{
          display:'flex', alignItems:'center', gap:10, padding:'10px 12px', borderRadius:10,
          cursor:'pointer', marginBottom:6,
          background: selected==='' ? 'rgba(201,147,58,.12)' : 'var(--card3)',
          border: selected==='' ? '1px solid rgba(201,147,58,.3)' : 'var(--border2)',
        }}>
          <span style={{ fontSize:18 }}>🚫</span>
          <div>
            <div style={{ fontSize:12, fontWeight:700, color: selected==='' ? 'var(--gold-lt)' : 'var(--cream3)' }}>Not Assigned</div>
            <div style={{ fontSize:10, color:'var(--cream4)' }}>Remove assignment</div>
          </div>
          {selected==='' && <span style={{ marginLeft:'auto', color:'var(--gold-lt)' }}>✓</span>}
        </div>

        {active.length === 0 ? (
          <div style={{ padding:16, textAlign:'center', color:'var(--cream4)', fontSize:12 }}>
            No active staff found.
          </div>
        ) : active.map(s => (
          <div key={s.id} onClick={()=>setSelected(s.id)} style={{
            display:'flex', alignItems:'center', gap:10, padding:'10px 12px', borderRadius:10,
            cursor:'pointer', marginBottom:6,
            background: selected===s.id ? 'rgba(76,175,130,.1)' : 'var(--card3)',
            border: selected===s.id ? '1px solid rgba(76,175,130,.3)' : 'var(--border2)',
          }}>
            <div style={{
              width:32, height:32, borderRadius:'50%', background:'var(--card4)', flexShrink:0,
              display:'flex', alignItems:'center', justifyContent:'center',
              fontSize:13, fontWeight:800, color:'var(--gold-lt)',
            }}>{s.name?.[0]?.toUpperCase()}</div>
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ fontSize:12, fontWeight:700, color: selected===s.id ? 'var(--green)' : 'var(--cream)' }}>{s.name}</div>
              <div style={{ fontSize:10, color:'var(--cream4)', textTransform:'capitalize' }}>
                {s.role}{s.phone ? ` · ${s.phone}` : ''}
              </div>
            </div>
            {selected===s.id && <span style={{ color:'var(--green)' }}>✓</span>}
          </div>
        ))}
      </div>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className={`btn btn-primary${saving?' btn-loading':''}`} onClick={handleSave} disabled={saving}>
          {saving ? '' : 'Assign'}
        </button>
      </div>
    </Modal>
  );
}

/* ── Room Card ──────────────────────────────────────────────
   KEY FIXES vs. old design:
   1. flex-column layout — card grows to grid row height
   2. Checkout button is in its own full-width row → never overflows
   3. all buttons use white-space:nowrap + flex:0 1 auto
   4. color-coded status badge + top accent stripe
   5. assigned staff display with assign button
────────────────────────────────────────────────────────── */
function RoomCard({ room, onCheckin, onCheckout, onLedger, onSettle, onMaintenance, onMarkVacant, onSetCleaning, onRequests, onEdit, onEditGuest, onDelete, onAssign, onOpenComments, currentUser, isAdmin, staffList }) {
  const isOccupied    = room.status === 'occupied';
  const isVacant      = room.status === 'vacant';
  const isMaintenance = room.status === 'maintenance';
  const isCleaning    = room.status === 'cleaning';
  const statusCfg = STATUS_CONFIG[room.status] || STATUS_CONFIG.vacant;

  const nights = isOccupied && room.check_in_date && room.check_out_date
    ? Math.max(1, Math.ceil((new Date(room.check_out_date)-new Date(room.check_in_date))/86400000))
    : 0;

  const roomQrUrl = room.qr_token ? `${window.location.origin}/room/${room.qr_token}` : null;

  return (
    <div style={{
      background:'var(--card)', border:`1.5px solid ${statusCfg.border}`,
      borderRadius:14, padding:0, display:'flex', flexDirection:'column',
      overflow:'hidden', transition:'all .15s',
      /* grid ensures equal height rows — no extra CSS needed */
    }}>

      {/* Color accent stripe */}
      <div style={{
        height:4, flexShrink:0,
        background:`linear-gradient(90deg, ${statusCfg.color}60, ${statusCfg.color}18)`,
      }} />

      {/* Card body */}
      <div style={{ padding:'12px 14px', flex:1, display:'flex', flexDirection:'column' }}>

        {/* Header */}
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:8 }}>
          <div style={{ flex:1, minWidth:0 }}>
            <div style={{ fontFamily:"'Playfair Display',serif", fontSize:22, fontWeight:700, color:'var(--gold-lt)', lineHeight:1.1 }}>
              {room.room_number}
            </div>
            <div style={{ fontSize:10, textTransform:'uppercase', letterSpacing:1.5, color:'var(--cream4)', marginTop:2 }}>
              {room.room_type} · Floor {room.floor}
              {room.rate_per_night > 0 && <span style={{ color:'var(--gold-lt)', marginLeft:5 }}>{INR(room.rate_per_night)}/night</span>}
            </div>
          </div>
          <StatusBadge status={room.status} />
        </div>

        {/* Guest info */}
        {isOccupied && (
          <div style={{ marginBottom:8, padding:'8px 10px', background:'rgba(224,85,85,.07)', borderRadius:8, border:'1px solid rgba(224,85,85,.12)' }}>
            <div style={{ fontSize:13, fontWeight:700, color:'var(--cream)' }}>👤 {room.guest_name}</div>
            {room.guest_phone && <div style={{ fontSize:11, color:'var(--cream4)', marginTop:1 }}>📞 {room.guest_phone}</div>}
            <div style={{ fontSize:11, color:'var(--cream4)', marginTop:3 }}>
              📅 {room.check_in_date ? new Date(room.check_in_date).toLocaleDateString('en-IN') : '—'}
              {' → '}
              {room.check_out_date ? new Date(room.check_out_date).toLocaleDateString('en-IN') : '—'}
              {nights > 0 && <span style={{ color:'var(--gold-lt)', marginLeft:5, fontWeight:700 }}>({nights}n)</span>}
            </div>
          </div>
        )}

        {/* Status banners */}
        {isMaintenance && (
          <div style={{ fontSize:11, color:'var(--amber)', marginBottom:8, background:'var(--amber-s)', padding:'6px 10px', borderRadius:8 }}>
            🔧 Under maintenance
          </div>
        )}
        {isCleaning && (
          <div style={{ fontSize:11, color:'#5b9cf6', marginBottom:8, background:'rgba(91,156,246,.1)', padding:'6px 10px', borderRadius:8 }}>
            🧹 Being cleaned
          </div>
        )}

        {/* Assigned Staff — always visible */}
        <div style={{
          display:'flex', alignItems:'center', gap:7, marginBottom:10,
          padding:'7px 10px', borderRadius:8,
          background: room.assigned_staff_name ? 'rgba(76,175,130,.08)' : 'var(--card3)',
          border: room.assigned_staff_name ? '1px solid rgba(76,175,130,.18)' : 'var(--border2)',
        }}>
          <span style={{ fontSize:14, flexShrink:0 }}>{room.assigned_staff_name ? '👷' : '👤'}</span>
          <div style={{ flex:1, minWidth:0 }}>
            <div style={{ fontSize:9, color:'var(--cream4)', textTransform:'uppercase', letterSpacing:.8 }}>Assigned Staff</div>
            <div style={{ fontSize:12, fontWeight:700, color: room.assigned_staff_name ? 'var(--green)' : 'var(--cream4)',
              overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
              {room.assigned_staff_name || 'Not Assigned'}
            </div>
          </div>
          {isAdmin && (
            <button onClick={onAssign} style={{
              padding:'3px 8px', borderRadius:6, fontSize:10, fontWeight:700, flexShrink:0,
              background:'transparent', border:'var(--border2)', color:'var(--cream4)',
              cursor:'pointer', fontFamily:'inherit',
            }}>
              {room.assigned_staff_name ? '↺' : '+ Assign'}
            </button>
          )}
        </div>

        {/* Spacer — pushes actions to bottom */}
        <div style={{ flex:1 }} />

        {/* ── ACTION ZONE ──────────────────────────────────
            Layout rules:
            - Each button row uses display:flex
            - No flex:1 on buttons (causes overflow)
            - Checkout gets its own dedicated full-width row
            - All buttons have white-space:nowrap
        ─────────────────────────────────────────────── */}
        <div style={{ display:'flex', flexDirection:'column', gap:7, marginTop:6 }}>

          {/* Vacant actions */}
          {isVacant && isAdmin && (
            <div style={{ display:'flex', gap:6 }}>
              <button className="btn btn-primary btn-sm" onClick={onCheckin}
                style={{ flex:1, justifyContent:'center', minWidth:0 }}>
                ✓ Check In
              </button>
              <button className="btn btn-ghost btn-sm" onClick={onMaintenance} title="Set maintenance"
                style={{ flexShrink:0, whiteSpace:'nowrap' }}>
                🔧
              </button>
            </div>
          )}

          {/* Occupied — ledger + settle row */}
          {isOccupied && (
            <div style={{ display:'flex', gap:6 }}>
              <button className="btn btn-ghost btn-sm" onClick={onLedger}
                style={{ flex:1, justifyContent:'center', minWidth:0, whiteSpace:'nowrap' }}>
                📋 Ledger
              </button>
              {isAdmin && (
                <button className="btn btn-ghost btn-sm" onClick={onSettle}
                  style={{ flex:1, justifyContent:'center', minWidth:0, color:'var(--green)', whiteSpace:'nowrap' }}>
                  💳 Settle
                </button>
              )}
            </div>
          )}

          {/* Edit guest info — only for occupied rooms */}
          {isOccupied && isAdmin && (
            <button onClick={onEditGuest} style={{
              width:'100%', padding:'7px 0', borderRadius:'var(--r-md)', cursor:'pointer',
              background:'rgba(201,147,58,.08)', border:'1px solid rgba(201,147,58,.2)',
              color:'var(--gold-lt)', fontSize:11, fontWeight:700, fontFamily:'inherit',
              display:'flex', alignItems:'center', justifyContent:'center', gap:5,
              whiteSpace:'nowrap', transition:'all .15s',
            }}
              onMouseEnter={e=>e.currentTarget.style.background='rgba(201,147,58,.16)'}
              onMouseLeave={e=>e.currentTarget.style.background='rgba(201,147,58,.08)'}>
              ✎ Edit Guest Info
            </button>
          )}

          {/* CHECKOUT — dedicated full-width row, cannot overflow */}
          {isOccupied && isAdmin && (
            <button className="btn btn-danger btn-sm" onClick={onCheckout}
              style={{
                width:'100%', justifyContent:'center',
                padding:'9px 0', fontSize:11, fontWeight:800, letterSpacing:.4,
              }}>
              🚪 Check Out
            </button>
          )}

          {/* Maintenance / Cleaning */}
          {isOccupied && isAdmin && (
            <button className="btn btn-ghost btn-sm" onClick={onSetCleaning}
              style={{ width:'100%', justifyContent:'center', color:'#5b9cf6' }}>
              🧹 Set Cleaning
            </button>
          )}
          {(isMaintenance || isCleaning) && isAdmin && (
            <button className="btn btn-primary btn-sm" onClick={onMarkVacant}
              style={{ width:'100%', justifyContent:'center' }}>
              ✓ Cleaning Done — Mark Vacant
            </button>
          )}

          {/* Utility row */}
          <div style={{ display:'flex', gap:6 }}>
            <button onClick={onRequests} style={{
              flex:1, padding:'6px 0', borderRadius:'var(--r-md)', cursor:'pointer', minWidth:0,
              background:'var(--gold-glow)', border:'1px solid var(--gold-rim)',
              color:'var(--gold-lt)', fontSize:10, fontWeight:700, fontFamily:'inherit',
              display:'flex', alignItems:'center', justifyContent:'center', gap:4, whiteSpace:'nowrap',
            }}>🔔 Requests</button>

            {isAdmin && (
              <button onClick={onOpenComments} style={{
                flex:1, padding:'6px 0', borderRadius:'var(--r-md)', cursor:'pointer', minWidth:0,
                background:'var(--card3)', border:'var(--border2)',
                color:'var(--cream4)', fontSize:10, fontWeight:700, fontFamily:'inherit',
                display:'flex', alignItems:'center', justifyContent:'center', gap:4, whiteSpace:'nowrap',
              }}>💬 Notes</button>
            )}

            {isAdmin && roomQrUrl && isOccupied && (
              <button title="Copy Guest QR URL" onClick={()=>{
                navigator.clipboard?.writeText(roomQrUrl)
                  .then(()=>{ /* success - toast is in parent scope */ })
                  .catch(()=>{});
                // Show URL in a non-blocking way
                const msg = document.createElement('div');
                msg.textContent = '📋 QR URL copied!';
                Object.assign(msg.style, {
                  position:'fixed', bottom:'80px', left:'50%', transform:'translateX(-50%)',
                  background:'#2a2218', border:'1px solid rgba(201,147,58,.3)', color:'#e8b860',
                  padding:'8px 18px', borderRadius:'8px', fontSize:'12px', fontWeight:'700',
                  zIndex:'99999', pointerEvents:'none', fontFamily:'Lato,sans-serif',
                });
                document.body.appendChild(msg);
                setTimeout(() => msg.remove(), 2200);
                navigator.clipboard?.writeText(roomQrUrl).catch(()=>{});
              }} style={{
                padding:'6px 10px', borderRadius:'var(--r-md)', cursor:'pointer', flexShrink:0,
                background:'var(--card3)', border:'var(--border2)',
                color:'var(--cream4)', fontSize:10, fontWeight:700, fontFamily:'inherit', whiteSpace:'nowrap',
              }}>📲</button>
            )}
          </div>
        </div>
      </div>

      {/* Notes open as modal — see commentsRoom state in parent */}
    </div>
  );
}

/* ── Requests Modal ─────────────────────────────────────── */
function RequestsModal({ room, currentUser, onClose }) {
  const toast = useToast();
  const [requests, setRequests] = useState([]);
  const [loading, setLoading]   = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [filterSt, setFilterSt] = useState('');
  const [form, setForm] = useState({ category:'general', priority:'normal', title:'', description:'' });
  const [saving, setSaving] = useState(false);

  useEffect(() => { loadReqs(); }, []);

  async function loadReqs() {
    setLoading(true);
    try { const r = await api.roomRequests({ room_id:room.id }); setRequests(r.data||[]); }
    catch(e) { toast(e.message||'Failed to load requests','error'); }
    finally { setLoading(false); }
  }

  async function handleCreate() {
    if (!form.title.trim()) { toast('Title required','error'); return; }
    setSaving(true);
    try {
      await api.createRoomRequest({...form, room_id:room.id, title:form.title.trim()});
      toast('Request raised','success');
      setShowForm(false);
      setForm({category:'general',priority:'normal',title:'',description:''});
      loadReqs();
    } catch(e) { toast(e.message||'Failed','error'); }
    finally { setSaving(false); }
  }

  async function handleStatus(id, status) {
    try {
      await api.updateRoomRequest(id, { status });
      setRequests(prev => prev.map(r => r.id===id ? {...r, status, resolved_at: status==='resolved'?new Date().toISOString():r.resolved_at} : r));
      toast(status==='resolved'?'✅ Resolved':'Updated','success');
    } catch(e) { toast(e.message||'Failed','error'); }
  }

  const [deleteReqId, setDeleteReqId] = useState(null);

  async function handleDelete(id) {
    setDeleteReqId(id);
  }

  async function confirmDeleteReq() {
    if (!deleteReqId) return;
    try { await api.deleteRoomRequest(deleteReqId); setRequests(prev=>prev.filter(r=>r.id!==deleteReqId)); toast('Deleted','info'); }
    catch(e) { toast(e.message||'Failed','error'); }
    finally { setDeleteReqId(null); }
  }

  const shown = filterSt ? requests.filter(r=>r.status===filterSt) : requests;

  return (
    <Modal title={`Room ${room.room_number} — Requests`}
      subtitle={room.guest_name?`Guest: ${room.guest_name}`:undefined}
      maxWidth={580} onClose={onClose}>

      <div style={{ display:'flex', gap:7, marginBottom:16, flexWrap:'wrap', alignItems:'center' }}>
        {[{k:'',label:'All',count:requests.length},{k:'open',label:'Open',count:requests.filter(r=>r.status==='open').length},{k:'in_progress',label:'In Progress',count:requests.filter(r=>r.status==='in_progress').length},{k:'resolved',label:'Resolved',count:requests.filter(r=>r.status==='resolved').length}].map(f=>(
          <button key={f.k} onClick={()=>setFilterSt(f.k)} style={{
            padding:'5px 12px', borderRadius:99, fontFamily:'inherit', fontSize:11, fontWeight:700, cursor:'pointer',
            background:filterSt===f.k?'var(--gold-glow)':'transparent',
            border:filterSt===f.k?'1px solid var(--gold-rim)':'1px solid rgba(255,248,230,.08)',
            color:filterSt===f.k?'var(--gold-lt)':'var(--cream4)',
          }}>{f.label}{f.count>0&&<span style={{marginLeft:5,opacity:.7}}>({f.count})</span>}</button>
        ))}
        <button onClick={()=>setShowForm(v=>!v)} className="btn btn-primary btn-sm" style={{marginLeft:'auto'}}>
          {showForm?'✕ Cancel':'+ New Request'}
        </button>
      </div>

      {showForm && (
        <div style={{background:'var(--card3)',borderRadius:'var(--r-lg)',padding:16,marginBottom:16,border:'1px solid var(--gold-rim)'}}>
          <div style={{fontSize:12,fontWeight:700,color:'var(--gold-lt)',marginBottom:12}}>🔔 Raise New Request</div>
          <div style={{marginBottom:12}}>
            <div style={{fontSize:10,color:'var(--cream4)',marginBottom:6,textTransform:'uppercase',letterSpacing:.8}}>Category</div>
            <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
              {REQ_CATEGORIES.map(c=>(
                <button key={c.k} onClick={()=>setForm(f=>({...f,category:c.k}))} style={{
                  padding:'5px 10px',borderRadius:99,fontSize:11,fontWeight:600,cursor:'pointer',fontFamily:'inherit',
                  background:form.category===c.k?'var(--gold-glow)':'transparent',
                  border:form.category===c.k?'1px solid var(--gold-rim)':'1px solid rgba(255,248,230,.08)',
                  color:form.category===c.k?'var(--gold-lt)':'var(--cream4)',
                }}>{c.icon} {c.label}</button>
              ))}
            </div>
          </div>
          <div style={{marginBottom:12}}>
            <div style={{fontSize:10,color:'var(--cream4)',marginBottom:6,textTransform:'uppercase',letterSpacing:.8}}>Priority</div>
            <div style={{display:'flex',gap:6}}>
              {REQ_PRIORITY.map(p=>(
                <button key={p.k} onClick={()=>setForm(f=>({...f,priority:p.k}))} style={{
                  flex:1,padding:'6px 0',borderRadius:8,fontSize:11,fontWeight:700,cursor:'pointer',fontFamily:'inherit',textAlign:'center',
                  background:form.priority===p.k?p.color+'22':'transparent',
                  border:form.priority===p.k?`1px solid ${p.color}`:'1px solid rgba(255,248,230,.08)',
                  color:form.priority===p.k?p.color:'var(--cream4)',
                }}>{p.label}</button>
              ))}
            </div>
          </div>
          <input className="field-inp" placeholder="Brief title" maxLength={200}
            value={form.title} onChange={e=>setForm(f=>({...f,title:e.target.value}))} style={{marginBottom:8}} autoFocus/>
          <textarea className="field-inp" placeholder="Details (optional)" rows={2}
            value={form.description} onChange={e=>setForm(f=>({...f,description:e.target.value}))}
            maxLength={600} style={{resize:'none',marginBottom:12}}/>
          <button className={`btn btn-primary${saving?' btn-loading':''}`}
            onClick={handleCreate} disabled={saving||!form.title.trim()} style={{width:'100%',justifyContent:'center'}}>
            {saving?'':'🔔 Raise Request'}
          </button>
        </div>
      )}

      {loading ? <div style={{display:'flex',justifyContent:'center',padding:32}}><Spinner/></div>
        : shown.length===0 ? <EmptyState icon={filterSt?'🔍':'🔔'} message={filterSt?'No matching requests':'No service requests yet'}/>
        : (
          <div style={{display:'flex',flexDirection:'column',gap:10}}>
            {shown.map(req=>{
              const cat=catInfo(req.category); const pri=priInfo(req.priority); const st=stInfo(req.status);
              return (
                <div key={req.id} style={{background:'var(--card3)',borderRadius:'var(--r-lg)',border:'1px solid rgba(255,248,230,.07)',borderLeft:`3px solid ${st.color}`,padding:'12px 14px'}}>
                  <div style={{display:'flex',alignItems:'flex-start',gap:8,marginBottom:8}}>
                    <span style={{fontSize:18,flexShrink:0}}>{cat.icon}</span>
                    <div style={{flex:1,minWidth:0}}>
                      <div style={{fontWeight:700,fontSize:13,color:'var(--cream)',marginBottom:2}}>{req.title}</div>
                      {req.description&&<div style={{fontSize:11,color:'var(--cream4)',lineHeight:1.45,marginBottom:4}}>{req.description}</div>}
                      <div style={{display:'flex',gap:6,flexWrap:'wrap',alignItems:'center'}}>
                        <span style={{background:st.bg,color:st.color,fontSize:9,fontWeight:800,padding:'2px 8px',borderRadius:99,textTransform:'uppercase',letterSpacing:.5}}>{st.label}</span>
                        <span style={{fontSize:9,color:pri.color,fontWeight:700}}>{req.priority==='urgent'?'🔴':req.priority==='high'?'🟠':req.priority==='low'?'🔵':'⚪'} {pri.label}</span>
                        {req.assigned_staff_name&&<span style={{fontSize:9,color:'var(--green)',fontWeight:700}}>👷 {req.assigned_staff_name}</span>}
                        <span style={{fontSize:9,color:'var(--cream4)',marginLeft:'auto'}}>{new Date(req.created_at).toLocaleDateString('en-IN',{day:'numeric',month:'short'})} {new Date(req.created_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</span>
                      </div>
                    </div>
                  </div>
                  {req.status==='resolved'&&req.resolved_at&&(
                    <div style={{fontSize:10,color:'var(--green)',marginBottom:8,background:'var(--green-s)',padding:'4px 8px',borderRadius:6}}>
                      ✅ Resolved {new Date(req.resolved_at).toLocaleDateString('en-IN',{day:'numeric',month:'short'})} at {new Date(req.resolved_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}
                    </div>
                  )}
                  {req.status!=='resolved'&&(
                    <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
                      {req.status==='open'&&<button onClick={()=>handleStatus(req.id,'in_progress')} style={{padding:'5px 12px',borderRadius:99,fontSize:10,fontWeight:700,background:'var(--gold-glow)',border:'1px solid var(--gold-rim)',color:'var(--gold-lt)',cursor:'pointer',fontFamily:'inherit'}}>▶ Start</button>}
                      {req.status==='in_progress'&&<button onClick={()=>handleStatus(req.id,'open')} style={{padding:'5px 12px',borderRadius:99,fontSize:10,fontWeight:700,background:'transparent',border:'1px solid rgba(255,248,230,.1)',color:'var(--cream4)',cursor:'pointer',fontFamily:'inherit'}}>◀ Re-open</button>}
                      <button onClick={()=>handleStatus(req.id,'resolved')} style={{padding:'5px 12px',borderRadius:99,fontSize:10,fontWeight:700,background:'var(--green-s)',border:'1px solid rgba(76,175,130,.3)',color:'var(--green)',cursor:'pointer',fontFamily:'inherit'}}>✓ Resolve</button>
                      {['admin','manager'].includes(currentUser?.role)&&<button onClick={()=>handleDelete(req.id)} style={{marginLeft:'auto',padding:'5px 10px',borderRadius:99,fontSize:10,fontWeight:700,background:'var(--red-s)',border:'1px solid rgba(224,85,85,.3)',color:'var(--red)',cursor:'pointer',fontFamily:'inherit'}}>🗑</button>}
                    </div>
                  )}
                  {req.status==='resolved'&&['admin','manager'].includes(currentUser?.role)&&(
                    <button onClick={()=>handleDelete(req.id)} style={{padding:'4px 10px',borderRadius:99,fontSize:10,fontWeight:700,background:'var(--red-s)',border:'1px solid rgba(224,85,85,.3)',color:'var(--red)',cursor:'pointer',fontFamily:'inherit'}}>🗑 Delete</button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      <div className="modal-actions"><button className="btn btn-ghost" onClick={onClose}>Close</button></div>

      {deleteReqId && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.85)',
          zIndex:9100, display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}>
          <div style={{ background:'var(--card2)', border:'1px solid rgba(224,85,85,.3)',
            borderRadius:16, padding:28, maxWidth:340, width:'100%', textAlign:'center' }}>
            <div style={{ fontSize:36, marginBottom:12 }}>🗑️</div>
            <div style={{ fontSize:15, fontWeight:800, color:'var(--cream)', marginBottom:8 }}>Delete this request?</div>
            <div style={{ fontSize:12, color:'var(--cream4)', marginBottom:22 }}>This cannot be undone.</div>
            <div style={{ display:'flex', gap:10, justifyContent:'center' }}>
              <button className="btn btn-ghost" onClick={() => setDeleteReqId(null)}>Cancel</button>
              <button className="btn btn-danger" onClick={confirmDeleteReq}>Delete</button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

/* ── Check-in Modal ─────────────────────────────────────── */
function CheckinModal({ room, onClose, onDone }) {
  const toast = useToast();
  const localDate = () => { const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
  const tomorrow = () => { const d=new Date(Date.now()+86400000); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
  const [form, setForm] = useState({
    guest_name:'', guest_phone:'', check_in_date:localDate(), check_out_date:tomorrow(),
    advance_payment:'', advance_payment_mode:'cash', advance_payment_ref:'',
  });
  const [loading, setLoading] = useState(false);
  const setF = (k,v) => setForm(f=>({...f,[k]:v}));

  const nights = form.check_in_date && form.check_out_date
    ? Math.max(1, Math.round((new Date(form.check_out_date)-new Date(form.check_in_date))/86400000))
    : 1;
  const estimatedTotal = room.rate_per_night > 0 ? room.rate_per_night * nights : 0;
  const advance = parseFloat(form.advance_payment)||0;
  const balanceAtCheckout = Math.max(0, estimatedTotal - advance);

  async function handleCheckin() {
    if (!form.guest_name.trim()) { toast('Guest name is required','error'); return; }
    if (new Date(form.check_out_date) <= new Date(form.check_in_date)) { toast('Check-out must be after check-in','error'); return; }
    if (advance > estimatedTotal && estimatedTotal > 0) { toast('Advance cannot exceed estimated total','error'); return; }
    setLoading(true);
    try {
      await api.checkIn(room.id, {
        guest_name: form.guest_name,
        guest_phone: form.guest_phone,
        check_in_date: form.check_in_date,
        check_out_date: form.check_out_date,
        advance_payment: advance || 0,
        advance_payment_mode: advance > 0 ? form.advance_payment_mode : null,
        advance_payment_ref: form.advance_payment_ref || null,
      });
      toast(`Room ${room.room_number} — ${form.guest_name} checked in${advance > 0 ? ` · Advance ${INR(advance)} collected` : ''}`, 'success');
      onDone();
    }
    catch(e) { toast(e.message||'Check-in failed','error'); }
    finally { setLoading(false); }
  }

  return (
    <Modal title={`Check In — Room ${room.room_number}`} onClose={onClose} maxWidth={460}>
      <div className="form-section" style={{ textTransform:'capitalize' }}>
        {room.room_type} · Floor {room.floor}{room.rate_per_night>0&&` · ${INR(room.rate_per_night)}/night`}
      </div>

      <Field label="Guest Name *"><input className="field-inp" value={form.guest_name} onChange={e=>setF('guest_name',e.target.value)} placeholder="Full name" autoFocus maxLength={100}/></Field>
      <Field label="Guest Phone"><input className="field-inp" value={form.guest_phone} onChange={e=>setF('guest_phone',e.target.value)} placeholder="+91 98765 43210" type="tel" maxLength={20}/></Field>
      <div className="field-grid">
        <Field label="Check-in Date *"><input className="field-inp" type="date" value={form.check_in_date} onChange={e=>setF('check_in_date',e.target.value)}/></Field>
        <Field label="Check-out Date *"><input className="field-inp" type="date" value={form.check_out_date} onChange={e=>setF('check_out_date',e.target.value)} min={form.check_in_date}/></Field>
      </div>

      {/* Estimated bill preview */}
      {estimatedTotal > 0 && (
        <div style={{ background:'rgba(91,156,246,.08)', border:'1px solid rgba(91,156,246,.2)',
          borderRadius:9, padding:'10px 13px', marginBottom:12 }}>
          <div style={{ fontSize:11, color:'#5b9cf6', fontWeight:700, marginBottom:4 }}>📅 Estimated Stay</div>
          <div style={{ fontSize:12, color:'var(--cream3)' }}>
            {nights} night{nights!==1?'s':''} × {INR(room.rate_per_night)} = <strong style={{ color:'var(--cream)' }}>{INR(estimatedTotal)}</strong>
          </div>
        </div>
      )}

      {/* Advance Payment section */}
      <div style={{ background:'rgba(76,175,130,.06)', border:'1px solid rgba(76,175,130,.2)',
        borderRadius:10, padding:'12px 14px', marginBottom:16 }}>
        <div style={{ fontSize:12, fontWeight:800, color:'var(--green)', marginBottom:10 }}>
          💵 Advance Payment (Optional)
        </div>
        <Field label="Advance Amount">
          <input className="field-inp" type="number" min={0} step={100}
            value={form.advance_payment} onChange={e=>setF('advance_payment',e.target.value)}
            placeholder="0 — leave blank if no advance" />
        </Field>
        {advance > 0 && (<>
          <div style={{ display:'flex', gap:6, marginBottom:10 }}>
            {[['cash','💵 Cash'],['card','💳 Card'],['upi','📱 UPI']].map(([k,lb]) => (
              <button key={k} onClick={()=>setF('advance_payment_mode',k)} style={{
                flex:1, padding:'7px 4px', borderRadius:8, fontSize:11, fontWeight:700,
                cursor:'pointer', fontFamily:'inherit', textAlign:'center',
                background: form.advance_payment_mode===k?'var(--gold-glow)':'var(--card3)',
                border: form.advance_payment_mode===k?'1px solid var(--gold-rim)':'var(--border2)',
                color: form.advance_payment_mode===k?'var(--gold-lt)':'var(--cream4)',
              }}>{lb}</button>
            ))}
          </div>
          <Field label="Reference / Txn ID">
            <input className="field-inp" value={form.advance_payment_ref}
              onChange={e=>setF('advance_payment_ref',e.target.value)} placeholder="Optional" />
          </Field>
        </>)}
        {advance > 0 && estimatedTotal > 0 && (
          <div style={{ fontSize:11, color:'var(--cream3)', marginTop:8,
            padding:'7px 10px', background:'var(--card3)', borderRadius:7 }}>
            Advance: <strong style={{ color:'var(--green)' }}>{INR(advance)}</strong>
            {' '}· Balance at checkout: <strong style={{ color: balanceAtCheckout>0?'var(--amber)':'var(--green)' }}>{INR(balanceAtCheckout)}</strong>
          </div>
        )}
      </div>

      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className={`btn btn-primary${loading?' btn-loading':''}`} onClick={handleCheckin} disabled={loading}>
          {loading ? '' : (advance > 0 ? `Collect ${INR(advance)} & Check In` : 'Confirm Check-In')}
        </button>
      </div>
    </Modal>
  );
}

/* ── Ledger Modal ───────────────────────────────────────── */
function LedgerModal({ room, onClose }) {
  const [data,setData]=useState(null); const [loading,setLoading]=useState(true); const [err,setErr]=useState('');
  useEffect(()=>{ api.roomLedger(room.id).then(r=>setData(r.data)).catch(e=>setErr(e.message||'Failed')).finally(()=>setLoading(false)); },[room.id]);
  return (
    <Modal title={`Room Ledger — ${room.room_number}`} subtitle={room.guest_name} onClose={onClose} maxWidth={580}>
      {loading&&<div style={{display:'flex',justifyContent:'center',padding:40}}><Spinner size={28}/></div>}
      {err&&<div className="alert alert-warn">{err}</div>}
      {!loading&&!err&&data&&(
        <>
          {/* Stay summary */}
          <div style={{background:'var(--card3)',borderRadius:'var(--r-md)',padding:14,marginBottom:12}}>
            <div style={{display:'flex',justifyContent:'space-between',marginBottom:5,fontSize:12}}>
              <span style={{color:'var(--cream4)'}}>Guest</span>
              <span style={{fontWeight:700}}>{data.room?.guest_name||'—'}</span>
            </div>
            {data.room?.check_in_date&&<div style={{display:'flex',justifyContent:'space-between',marginBottom:5,fontSize:12}}>
              <span style={{color:'var(--cream4)'}}>Check-in</span>
              <span>{new Date(data.room.check_in_date).toLocaleDateString('en-IN')}</span>
            </div>}
            {data.room?.check_out_date&&<div style={{display:'flex',justifyContent:'space-between',marginBottom:5,fontSize:12}}>
              <span style={{color:'var(--cream4)'}}>Expected checkout</span>
              <span>{new Date(data.room.check_out_date).toLocaleDateString('en-IN')}</span>
            </div>}
          </div>

          {/* Bill breakdown */}
          <div style={{background:'var(--card3)',borderRadius:'var(--r-md)',padding:14,marginBottom:12}}>
            <div style={{fontSize:11,fontWeight:700,color:'var(--cream4)',textTransform:'uppercase',letterSpacing:.8,marginBottom:8}}>Bill Breakdown</div>
            {data.nights>0&&<div style={{display:'flex',justifyContent:'space-between',fontSize:13,marginBottom:6}}>
              <span style={{color:'var(--cream3)'}}>Room rent ({data.nights} night{data.nights!==1?'s':''})</span>
              <span style={{fontWeight:700}}>{INR(data.gross_due||data.room_rent||0)}</span>
            </div>}
            {data.advance_payment>0&&<div style={{display:'flex',justifyContent:'space-between',fontSize:13,marginBottom:6}}>
              <span style={{color:'var(--green)'}}>Advance paid{data.advance_payment_mode?` (${data.advance_payment_mode})`:''}</span>
              <span style={{fontWeight:700,color:'var(--green)'}}>− {INR(data.advance_payment)}</span>
            </div>}
            <div style={{display:'flex',justifyContent:'space-between',fontSize:16,fontWeight:900,
              borderTop:'var(--border)',paddingTop:10,marginTop:4}}>
              <span>Balance Due</span>
              <span style={{color:data.total_due>0?'var(--red)':'var(--green)'}}>{INR(data.total_due)}</span>
            </div>
          </div>

          {data.total_due===0&&<div className="alert alert-info" style={{marginBottom:12}}>✅ No dues — advance covers full stay</div>}
          <div className="modal-actions"><button className="btn btn-ghost" onClick={onClose}>Close</button></div>
        </>
      )}
    </Modal>
  );
}

/* ── Settle Modal ───────────────────────────────────────── */
function SettleModal({ room, onClose, onDone }) {
  const toast = useToast();

  // ── Step 1: Confirm dates ──────────────────────────────
  // ── Step 2: Collect payment ───────────────────────────
  const [step, setStep] = useState(1);

  // Date fields — pre-filled from room data, editable before locking in
  const fmt = d => d ? (typeof d === 'string' ? d.slice(0,10) : new Date(d).toISOString().slice(0,10)) : '';
  const [checkIn,  setCheckIn]  = useState(fmt(room.check_in_date));
  const [checkOut, setCheckOut] = useState(fmt(room.check_out_date));

  const [mode, setMode] = useState('cash');
  const [ref,  setRef]  = useState('');
  const [data, setData] = useState(null);
  const [loading,     setLoading]     = useState(false);
  const [dataLoading, setDataLoading] = useState(true);

  // Load ledger with potentially-updated dates
  const loadLedger = () => {
    setDataLoading(true);
    api.roomLedger(room.id)
      .then(r => setData(r.data))
      .catch(() => {})
      .finally(() => setDataLoading(false));
  };

  useEffect(() => { loadLedger(); }, [room.id]);

  // Compute nights from the confirmed dates (not server value, in case dates were changed)
  const confirmedNights = checkIn && checkOut
    ? Math.max(1, Math.floor((new Date(checkOut) - new Date(checkIn)) / 86400000))
    : data?.nights || 0;
  const ratePerNight   = parseFloat(data?.rate_per_night || room.rate_per_night || 0);
  const grossRent      = ratePerNight * confirmedNights;
  const advancePaid    = parseFloat(data?.advance_payment || room.advance_payment || 0);
  const balanceDue     = Math.max(0, grossRent - advancePaid);

  async function handleSettle() {
    if (!mode) { toast('Select a payment mode', 'error'); return; }
    setLoading(true);
    try {
      await api.settleRoom(room.id, { payment_mode: mode, transaction_reference: ref });
      onDone();
    } catch(e) {
      toast(e.message || 'Settlement failed', 'error');
    } finally {
      setLoading(false);
    }
  }

  const inpSt = {
    background: 'var(--card3)', border: '1px solid rgba(255,248,230,.12)',
    borderRadius: 8, padding: '8px 12px', color: 'var(--cream)',
    fontSize: 13, width: '100%', fontFamily: 'inherit',
  };

  return (
    <Modal title={`Settle & Check Out — Room ${room.room_number}`}
      subtitle={room.guest_name} onClose={onClose} maxWidth={460}>

      {/* ── Step indicators ── */}
      <div style={{ display:'flex', gap:0, marginBottom:20, borderRadius:10, overflow:'hidden',
        border:'1px solid rgba(255,248,230,.1)' }}>
        {[['1','Confirm Dates'],['2','Collect Payment']].map(([n, label], si) => (
          <div key={n} style={{
            flex:1, padding:'10px 0', textAlign:'center', fontSize:11, fontWeight:700,
            background: step === si+1 ? 'rgba(201,147,58,.18)' : 'var(--card3)',
            color: step === si+1 ? 'var(--gold-lt)' : 'var(--cream4)',
            borderRight: si===0 ? '1px solid rgba(255,248,230,.1)' : 'none',
            cursor: si+1 < step ? 'pointer' : 'default',
            transition: 'all .15s',
          }} onClick={() => { if (si+1 < step) setStep(si+1); }}>
            <span style={{ display:'inline-flex', alignItems:'center', justifyContent:'center',
              width:18, height:18, borderRadius:'50%', fontSize:10, fontWeight:900, marginRight:6,
              background: step > si+1 ? 'var(--green)' : step===si+1 ? 'var(--gold-lt)' : 'rgba(255,248,230,.12)',
              color: step >= si+1 ? 'var(--card)' : 'var(--cream4)',
            }}>{step > si+1 ? '✓' : n}</span>
            {label}
          </div>
        ))}
      </div>

      {/* ── STEP 1: Confirm Dates ── */}
      {step === 1 && (
        <>
          <div style={{ background:'rgba(201,147,58,.07)', border:'1px solid rgba(201,147,58,.18)',
            borderRadius:10, padding:'12px 14px', marginBottom:16, fontSize:12, color:'var(--gold-lt)' }}>
            📅 Verify check-in and check-out dates before collecting payment.
            Edit if the guest stayed longer or shorter.
          </div>

          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12, marginBottom:14 }}>
            <div>
              <label style={{ fontSize:10, color:'var(--cream4)', display:'block', marginBottom:5,
                textTransform:'uppercase', letterSpacing:.8 }}>Check-in Date</label>
              <input type="date" value={checkIn} onChange={e => setCheckIn(e.target.value)} style={inpSt} />
            </div>
            <div>
              <label style={{ fontSize:10, color:'var(--cream4)', display:'block', marginBottom:5,
                textTransform:'uppercase', letterSpacing:.8 }}>Check-out Date</label>
              <input type="date" value={checkOut} min={checkIn}
                onChange={e => setCheckOut(e.target.value)} style={inpSt} />
            </div>
          </div>

          {/* Live bill preview */}
          {dataLoading
            ? <div style={{ textAlign:'center', padding:20 }}><Spinner size={22}/></div>
            : (
              <div style={{ background:'var(--card3)', borderRadius:'var(--r-md)', padding:14, marginBottom:16 }}>
                <div style={{ fontSize:10, fontWeight:800, color:'var(--cream4)',
                  textTransform:'uppercase', letterSpacing:.8, marginBottom:10 }}>Bill Preview</div>
                <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, marginBottom:6 }}>
                  <span style={{ color:'var(--cream4)' }}>
                    Rate / night
                  </span>
                  <span>{INR(ratePerNight)}</span>
                </div>
                <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, marginBottom:6 }}>
                  <span style={{ color:'var(--cream4)' }}>
                    Nights ({checkIn || '?'} → {checkOut || '?'})
                  </span>
                  <span style={{ fontWeight:700 }}>{confirmedNights}</span>
                </div>
                <div style={{ display:'flex', justifyContent:'space-between', fontSize:13, marginBottom:6 }}>
                  <span style={{ color:'var(--cream4)' }}>Gross room rent</span>
                  <span style={{ fontWeight:700 }}>{INR(grossRent)}</span>
                </div>
                {advancePaid > 0 && (
                  <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, marginBottom:6 }}>
                    <span style={{ color:'var(--green)' }}>
                      Advance paid {data?.advance_payment_mode ? `(${data.advance_payment_mode})` : ''}
                    </span>
                    <span style={{ color:'var(--green)', fontWeight:700 }}>− {INR(advancePaid)}</span>
                  </div>
                )}
                <div style={{ display:'flex', justifyContent:'space-between', fontSize:18, fontWeight:900,
                  borderTop:'var(--border)', paddingTop:10, marginTop:4 }}>
                  <span>Balance Due</span>
                  <span style={{ color: balanceDue > 0 ? 'var(--red)' : 'var(--green)' }}>
                    {INR(balanceDue)}
                  </span>
                </div>
              </div>
            )
          }

          {balanceDue === 0 && (
            <div className="alert alert-info" style={{ marginBottom:14 }}>
              ✅ No balance due — advance covers the full stay.
            </div>
          )}

          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" onClick={() => {
              if (checkOut && checkIn && new Date(checkOut) <= new Date(checkIn)) {
                toast('Check-out must be after check-in', 'error'); return;
              }
              setStep(2);
            }}>
              Dates Confirmed →
            </button>
          </div>
        </>
      )}

      {/* ── STEP 2: Collect Payment ── */}
      {step === 2 && (
        <>
          {/* Summary strip */}
          <div style={{ background:'var(--card3)', borderRadius:'var(--r-md)', padding:'10px 14px',
            marginBottom:14, display:'flex', justifyContent:'space-between', alignItems:'center' }}>
            <div style={{ fontSize:12, color:'var(--cream4)' }}>
              {confirmedNights} night{confirmedNights!==1?'s':''} ·
              Advance {INR(advancePaid)} paid
            </div>
            <div style={{ fontSize:20, fontWeight:900,
              color: balanceDue > 0 ? 'var(--red)' : 'var(--green)' }}>
              {INR(balanceDue)}
            </div>
          </div>

          {balanceDue === 0 && (
            <div className="alert alert-info" style={{ marginBottom:14 }}>
              ✅ No cash to collect — proceed to check out.
            </div>
          )}

          {balanceDue > 0 && (
            <>
              <Field label="Payment Mode">
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:7 }}>
                  {[['cash','💵','Cash'],['card','💳','Card'],['upi','📱','UPI'],['bank_transfer','🏦','Bank']].map(([k,ic,lb]) => (
                    <button key={k} onClick={() => setMode(k)} className="btn btn-sm"
                      style={{ justifyContent:'center', minHeight:44,
                        background: mode===k ? 'var(--gold-glow)' : 'var(--card3)',
                        border:     mode===k ? '1px solid var(--gold-rim)' : 'var(--border2)',
                        color:      mode===k ? 'var(--gold-lt)' : 'var(--cream4)',
                      }}>{ic} {lb}</button>
                  ))}
                </div>
              </Field>
              {mode !== 'cash' && (
                <Field label="Transaction Reference">
                  <input className="field-inp" placeholder="Txn ID / reference (optional)"
                    value={ref} onChange={e => setRef(e.target.value)} />
                </Field>
              )}
            </>
          )}

          <div className="alert alert-warn" style={{ marginBottom:14 }}>
            ⚠️ Room will be checked out. All pending food orders will be marked paid.
          </div>

          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setStep(1)}>← Back</button>
            <button className={`btn btn-primary${loading?' btn-loading':''}`}
              onClick={handleSettle} disabled={loading}>
              {loading ? '' : (balanceDue > 0 ? `Collect ${INR(balanceDue)} & Check Out` : 'Confirm Check Out')}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

/* ── Room History Tab ─────────────────────────────────────── */
function RoomHistoryTab() {
  const today    = new Date().toISOString().slice(0,10);
  const weekAgo  = new Date(Date.now()-6*86400000).toISOString().slice(0,10);
  const monthAgo = new Date(Date.now()-29*86400000).toISOString().slice(0,10);

  const [data,    setData]    = useState([]);
  const [loading, setLoading] = useState(false);
  const [from,    setFrom]    = useState(weekAgo);
  const [to,      setTo]      = useState(today);
  const [search,  setSearch]  = useState('');
  const [sortCol, setSortCol] = useState('actual_checkout_at');
  const [sortDir, setSortDir] = useState('desc');
  const [page,    setPage]    = useState(1);
  const PER_PAGE = 30;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.opsRoomOccupancy({ date_from: from, date_to: to });
      setData(r.data || []);
    } catch { setData([]); }
    finally { setLoading(false); }
  }, [from, to]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); }, [search, from, to]);

  const fmtDate = v => v ? new Date(v).toLocaleDateString('en-IN', { day:'2-digit', month:'short', year:'2-digit' }) : '—';
  const fmtTime = v => v ? new Date(v).toLocaleTimeString('en-IN', { hour:'2-digit', minute:'2-digit' }) : '';
  const INRfmt  = v => v > 0 ? `₹${Number(v).toLocaleString('en-IN')}` : '—';

  const filtered = data.filter(r => {
    if (!search) return true;
    const q = search.toLowerCase();
    return [r.room_number, r.guest_name, r.guest_phone, r.room_type, r.status]
      .some(v => String(v||'').toLowerCase().includes(q));
  });

  const sorted = [...filtered].sort((a,b) => {
    const av = a[sortCol]??'', bv = b[sortCol]??'';
    const cmp = String(av).localeCompare(String(bv), undefined, { numeric:true });
    return sortDir === 'asc' ? cmp : -cmp;
  });

  const totalPages = Math.max(1, Math.ceil(sorted.length / PER_PAGE));
  const pg      = Math.min(page, totalPages);
  const visible = sorted.slice((pg-1)*PER_PAGE, pg*PER_PAGE);

  const handleSort = col => {
    if (sortCol === col) setSortDir(d => d==='asc'?'desc':'asc');
    else { setSortCol(col); setSortDir('desc'); }
  };

  function exportCSV() {
    if (!filtered.length) return;
    const cols = ['room_number','room_type','floor','status','guest_name','guest_phone',
                  'check_in_date','check_out_date','actual_checkout_at',
                  'nights_stayed','rate_per_night','advance_payment',
                  'balance_paid','total_collected','payment_mode','checkout_type','notes'];
    const rows = [cols.join(','), ...filtered.map(r =>
      cols.map(k => {
        let v = k.includes('date') || k.includes('_at') ? fmtDate(r[k]) : (r[k]??'');
        v = String(v).replace(/"/g, '""');
        return v.includes(',') ? `"${v}"` : v;
      }).join(',')
    )].join('\n');
    const b = new Blob(['\uFEFF'+rows], { type:'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(b);
    const a = document.createElement('a'); a.href=url; a.download=`room-history-${from}-${to}.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  const inputSt = {
    background:'var(--card3)', border:'1px solid rgba(255,248,230,.1)',
    borderRadius:7, padding:'5px 10px', color:'var(--cream)', fontSize:12, fontFamily:'inherit',
  };

  const STATUS_C = {
    occupied:'#e0a030', checked_out:'#4caf82', vacant:'#4caf82',
    maintenance:'#e05555', cleaning:'#5b9cf6',
  };

  const thSt = { padding:'9px 12px', textAlign:'left', fontWeight:700, fontSize:10,
    textTransform:'uppercase', letterSpacing:.8, color:'var(--gold)', whiteSpace:'nowrap',
    cursor:'pointer', userSelect:'none', borderBottom:'1px solid rgba(201,147,58,.15)',
    background:'rgba(201,147,58,.08)' };

  const tdSt = { padding:'8px 10px', verticalAlign:'middle' };

  const cols = [
    { key:'room_number',         label:'Room'       },
    { key:'status',              label:'Status'     },
    { key:'guest_name',          label:'Guest'      },
    { key:'check_in_date',       label:'Check-In'   },
    { key:'actual_checkout_at',  label:'Checked Out'},
    { key:'nights_stayed',       label:'Nights'     },
    { key:'total_collected',     label:'Total Paid' },
    { key:'checkout_type',       label:'Method'     },
    { key:'notes',               label:'Notes'      },
  ];

  return (
    <div>
      {/* ── Filter bar ── */}
      <div style={{ display:'flex', gap:7, marginBottom:12, flexWrap:'wrap', alignItems:'center' }}>
        {[
          { label:'Today',   f:today,    t:today },
          { label:'7 Days',  f:weekAgo,  t:today },
          { label:'30 Days', f:monthAgo, t:today },
        ].map(p => (
          <button key={p.label} onClick={() => { setFrom(p.f); setTo(p.t); }}
            className={`btn btn-sm ${from===p.f && to===p.t ? 'btn-primary' : 'btn-ghost'}`}
            style={{ fontSize:11 }}>{p.label}</button>
        ))}
        <input type="date" value={from} onChange={e=>setFrom(e.target.value)} style={inputSt} max={today} />
        <span style={{ color:'var(--cream4)', fontSize:12 }}>→</span>
        <input type="date" value={to}   onChange={e=>setTo(e.target.value)}   style={inputSt} max={today} />
        <input placeholder="🔍 Room, guest, phone…" value={search} onChange={e=>setSearch(e.target.value)}
          style={{ ...inputSt, minWidth:180 }} />
        <span style={{ fontSize:12, color:'var(--cream4)', marginLeft:'auto' }}>
          {filtered.length} record{filtered.length!==1?'s':''}
        </span>
        <button className="btn btn-ghost btn-sm" onClick={exportCSV} style={{ fontSize:11, color:'var(--green)' }}>⬇ CSV</button>
        <button className="btn btn-ghost btn-sm" onClick={load} title="Refresh">↻</button>
      </div>

      {/* ── Legend ── */}
      <div style={{ display:'flex', gap:12, marginBottom:10, fontSize:11, color:'var(--cream4)' }}>
        <span style={{ color:'#4caf82' }}>● Checked Out</span>
        <span style={{ color:'#e0a030' }}>● Currently Occupied</span>
        <span style={{ fontSize:10, opacity:.6 }}>History is permanently preserved — survives checkout &amp; settle.</span>
      </div>

      {/* ── Table ── */}
      <div style={{ overflowX:'auto', borderRadius:10, border:'1px solid rgba(255,248,230,.07)' }}>
        <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12 }}>
          <thead>
            <tr>
              {cols.map(col => (
                <th key={col.key} onClick={() => handleSort(col.key)} style={thSt}>
                  {col.label}{sortCol===col.key ? (sortDir==='asc'?' ↑':' ↓') : ''}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={cols.length} style={{ padding:40, textAlign:'center' }}><Spinner size={28}/></td></tr>
            ) : visible.length === 0 ? (
              <tr><td colSpan={cols.length} style={{ padding:40, textAlign:'center', color:'var(--cream4)', fontSize:13 }}>
                No room activity for this period
              </td></tr>
            ) : visible.map((r, i) => {
              const isLive = r.status === 'occupied';
              const sc     = isLive ? '#e0a030' : '#4caf82';
              return (
                <tr key={(r.room_number||'')+i} style={{
                  background: i%2===0 ? 'transparent' : 'rgba(255,248,230,.02)',
                  borderBottom:'1px solid rgba(255,248,230,.04)',
                }}
                  onMouseEnter={e => e.currentTarget.style.background='rgba(201,147,58,.06)'}
                  onMouseLeave={e => e.currentTarget.style.background=i%2===0?'transparent':'rgba(255,248,230,.02)'}>

                  {/* Room # */}
                  <td style={{ ...tdSt, fontWeight:700, color:'var(--gold)' }}>{r.room_number}</td>

                  {/* Status badge */}
                  <td style={tdSt}>
                    <span style={{ display:'inline-block', padding:'2px 8px', borderRadius:99,
                      fontSize:10, fontWeight:700, textTransform:'uppercase', letterSpacing:.5,
                      background:sc+'22', color:sc, border:`1px solid ${sc}44` }}>
                      {isLive ? '🔴 Occupied' : '✅ Out'}
                    </span>
                  </td>

                  {/* Guest */}
                  <td style={tdSt}>
                    <div style={{ fontWeight:600, color:'var(--cream)' }}>{r.guest_name||'—'}</div>
                    {r.guest_phone && <div style={{ fontSize:10, color:'var(--cream4)' }}>{r.guest_phone}</div>}
                  </td>

                  {/* Check-in */}
                  <td style={{ ...tdSt, color:'var(--cream3)', whiteSpace:'nowrap' }}>{fmtDate(r.check_in_date)}</td>

                  {/* Checked-out timestamp */}
                  <td style={{ ...tdSt, whiteSpace:'nowrap' }}>
                    {isLive
                      ? <span style={{ color:'var(--amber)', fontWeight:600 }}>Still in</span>
                      : <div>
                          <div style={{ color:'var(--cream3)' }}>{fmtDate(r.actual_checkout_at)}</div>
                          <div style={{ fontSize:10, color:'var(--cream4)' }}>{fmtTime(r.actual_checkout_at)}</div>
                        </div>
                    }
                  </td>

                  {/* Nights */}
                  <td style={{ ...tdSt, color:'var(--cream4)', textAlign:'center' }}>
                    {r.nights_stayed || '—'}
                  </td>

                  {/* Total paid */}
                  <td style={{ ...tdSt, fontWeight:700, color: r.total_collected > 0 ? 'var(--green)' : 'var(--cream4)' }}>
                    {isLive ? '—' : INRfmt(r.total_collected)}
                  </td>

                  {/* Checkout method */}
                  <td style={tdSt}>
                    {r.checkout_type === 'settle'
                      ? <span style={{ color:'var(--green)', fontWeight:700 }}>💳 Settle</span>
                      : r.checkout_type === 'direct'
                        ? <span style={{ color:'var(--cream4)' }}>🚪 Direct</span>
                        : <span style={{ color:'var(--cream4)' }}>—</span>}
                  </td>

                  {/* Notes */}
                  <td style={{ ...tdSt, color:'var(--cream4)', fontSize:11, maxWidth:160, whiteSpace:'normal' }}>
                    {r.notes||'—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div style={{ display:'flex', justifyContent:'center', gap:4, marginTop:12 }}>
          <button className="btn btn-ghost btn-sm" onClick={()=>setPage(1)} disabled={pg===1}>«</button>
          <button className="btn btn-ghost btn-sm" onClick={()=>setPage(p=>Math.max(1,p-1))} disabled={pg===1}>‹</button>
          <span style={{ fontSize:12, padding:'5px 10px', color:'var(--cream3)' }}>Page {pg} / {totalPages}</span>
          <button className="btn btn-ghost btn-sm" onClick={()=>setPage(p=>Math.min(totalPages,p+1))} disabled={pg===totalPages}>›</button>
          <button className="btn btn-ghost btn-sm" onClick={()=>setPage(totalPages)} disabled={pg===totalPages}>»</button>
        </div>
      )}
    </div>
  );
}