import React, { useState, useEffect, useCallback, useRef } from 'react';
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
  { k:'low',    label:'Low',    color:'var(--text3)'  },
  { k:'normal', label:'Normal', color:'var(--text2)'  },
  { k:'high',   label:'High',   color:'var(--amber)'   },
  { k:'urgent', label:'Urgent', color:'var(--red)'     },
];
const REQ_STATUS = {
  open:        { label:'Open',        color:'var(--amber)',  bg:'var(--amber-s)'   },
  in_progress: { label:'In Progress', color:'var(--blue-ult)',bg:'rgba(0,87,255,.12)' },
  resolved:    { label:'Resolved',    color:'var(--green)',  bg:'var(--green-s)'   },
};
const ROOM_TYPES = ['standard','deluxe','suite','executive','villa'];

/* ── Status config ──────────────────────────────────────── */
const STATUS_CONFIG = {
  occupied:    { color:'#DC2626', bg:'rgba(220,38,38,.09)',   border:'rgba(220,38,38,.22)',   icon:'🔴', label:'Occupied'    },
  vacant:      { color:'#059669', bg:'rgba(5,150,105,.08)',   border:'rgba(5,150,105,.20)', icon:'🟢', label:'Vacant'      },
  maintenance: { color:'#e0a030', bg:'rgba(224,160,48,.12)',  border:'rgba(224,160,48,.3)',  icon:'🟡', label:'Maintenance' },
  cleaning:    { color:'#3B82F6', bg:'rgba(8,145,178,.08)',   border:'rgba(8,145,178,.20)', icon:'🔵', label:'Cleaning'    },
};

function catInfo(k) { return REQ_CATEGORIES.find(c=>c.k===k) || REQ_CATEGORIES[5]; }
function priInfo(k) { return REQ_PRIORITY.find(p=>p.k===k)   || REQ_PRIORITY[1]; }
function stInfo(k)  { return REQ_STATUS[k]                    || REQ_STATUS.open; }

/* ── Color-coded Status Badge ───────────────────────────── */
function StatusBadge({ status }) {
  const cfg = STATUS_CONFIG[status] || { color:'var(--text3)', bg:'transparent', border:'transparent', label: status, icon:'⬜' };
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
  const [roomSearch, setRoomSearch] = useState('');
  const roomSearchRef = React.useRef(null);
  const [mainTab,    setMainTab]   = useState('rooms');
  const [groupBy,    setGroupBy]   = useState('floor'); // 'status' | 'floor'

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
  const [qrRoom,       setQrRoom]       = useState(null); // QR code modal for rooms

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

  // Keyboard shortcut: Ctrl+K or / focuses room search
  useEffect(() => {
    function onKey(e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') { e.preventDefault(); roomSearchRef.current?.focus(); }
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        e.preventDefault(); roomSearchRef.current?.focus();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Client-side search: room number, floor, guest name, type, status
  const rq = roomSearch.toLowerCase().trim();
  const searchedRooms = rq
    ? rooms.filter(r =>
        r.room_number?.toString().toLowerCase().includes(rq) ||
        r.floor?.toString().includes(rq) ||
        (r.guest_name || '').toLowerCase().includes(rq) ||
        (r.room_type || '').toLowerCase().includes(rq) ||
        (r.status || '').toLowerCase().includes(rq) ||
        (r.assigned_staff_name || '').toLowerCase().includes(rq)
      )
    : rooms;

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
    occupied:    searchedRooms.filter(r => r.status==='occupied'),
    vacant:      searchedRooms.filter(r => r.status==='vacant'),
    maintenance: searchedRooms.filter(r => r.status==='maintenance'),
    cleaning:    searchedRooms.filter(r => r.status==='cleaning'),
  };

  const vacantCount   = searchedRooms.filter(r => r.status === 'vacant').length;
  const occupiedCount = searchedRooms.filter(r => r.status === 'occupied').length;
  const maintCount    = searchedRooms.filter(r => r.status === 'maintenance').length;
  const cleanCount    = searchedRooms.filter(r => r.status === 'cleaning').length;

  const renderSection = (label, list, statusKey) => list.length > 0 && (
    <>
      {label && (
        <div className="form-section" style={{ display:'flex', alignItems:'center', gap:8 }}>
          <span>{label}</span>
          <span style={{
            fontSize:10, fontWeight:800, padding:'2px 8px', borderRadius:99,
            background: STATUS_CONFIG[statusKey]?.bg || 'var(--surface2)',
            color: STATUS_CONFIG[statusKey]?.color || 'var(--text3)',
            border: `1px solid ${STATUS_CONFIG[statusKey]?.border || 'transparent'}`,
          }}>{list.length}</span>
        </div>
      )}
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
            onQRCode={()=>setQrRoom(room)}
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
            { val:rooms.length,  label:t('allRooms'),    cfg:{ color:'var(--blue-ult)', bg:'rgba(0,87,255,.08)', border:'rgba(0,87,255,.20)' }, filt:'' },
            { val:occupiedCount, label:t('occupied'),    cfg:STATUS_CONFIG.occupied,    filt:'occupied' },
            { val:vacantCount,   label:t('vacant'),      cfg:STATUS_CONFIG.vacant,      filt:'vacant' },
            { val:maintCount,    label:t('maintenance'), cfg:STATUS_CONFIG.maintenance, filt:'maintenance' },
            { val:cleanCount,    label:'Cleaning',       cfg:STATUS_CONFIG.cleaning,    filt:'cleaning' },
          ].map(r => (
            <button key={r.filt}
              onClick={() => setFilter(f => f===r.filt ? '' : r.filt)}
              style={{
                padding:'5px 14px', borderRadius:99, cursor:'pointer', fontSize:12, fontWeight:700,
                background: filter===r.filt ? r.cfg.bg   : 'var(--surface2)',
                border:     filter===r.filt ? `1px solid ${r.cfg.border||r.cfg.color+'55'}` : 'var(--bdr2)',
                color:      filter===r.filt ? r.cfg.color : (r.val===0 ? '#3a3020' : 'var(--text3)'),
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
          {/* Search bar */}
          <div style={{ position:'relative', marginBottom:12 }}>
            <span style={{ position:'absolute', left:11, top:'50%', transform:'translateY(-50%)',
              fontSize:14, color:'var(--text3)', pointerEvents:'none' }}>🔍</span>
            <input
              ref={roomSearchRef}
              type="search"
              className="search-bar"
              style={{ paddingLeft:34, paddingRight: roomSearch ? 36 : 14 }}
              placeholder="Search room no, floor, guest, type… (Ctrl+K or /)"
              value={roomSearch}
              onChange={e => setRoomSearch(e.target.value)}
            />
            {roomSearch && (
              <button onClick={() => setRoomSearch('')} style={{
                position:'absolute', right:10, top:'50%', transform:'translateY(-50%)',
                background:'none', border:'none', cursor:'pointer', color:'var(--text3)',
                fontSize:16, lineHeight:1, padding:2,
              }}>✕</button>
            )}
          </div>
          {roomSearch && !loading && (
            <div style={{ fontSize:11, color:'var(--text3)', marginBottom:8 }}>
              {searchedRooms.length === 0
                ? `No rooms match "${roomSearch}"`
                : `${searchedRooms.length} room${searchedRooms.length!==1?'s':''} match "${roomSearch}"`}
            </div>
          )}

          {/* Status filter + view mode toggle */}
          <div style={{ display:'flex', gap:6, marginBottom:14, flexWrap:'wrap', alignItems:'center' }}>
            {['','occupied','vacant','maintenance','cleaning'].map(s => (
              <button key={s} onClick={()=>setFilter(s)}
                className={`btn btn-sm${filter===s?' btn-primary':' btn-ghost'}`}>
                {s===''?'All':s.charAt(0).toUpperCase()+s.slice(1)}
              </button>
            ))}
            <div style={{ marginLeft:'auto', display:'flex', gap:8, alignItems:'center' }}>
              <span style={{ fontSize:11, color:'var(--text3)' }}>Group by:</span>
              <button
                onClick={() => setGroupBy(g => g === 'floor' ? 'status' : 'floor')}
                className="btn btn-ghost btn-sm"
                style={{ fontWeight:700 }}>
                {groupBy === 'status' ? '🏢 By Floor' : '🔴 By Status'}
              </button>
              <div style={{ display:'flex', gap:8, fontSize:11 }}>
                <span style={{ color:STATUS_CONFIG.occupied.color }}>🔴 {grouped.occupied.length}</span>
                <span style={{ color:STATUS_CONFIG.vacant.color }}>🟢 {grouped.vacant.length}</span>
                <span style={{ color:STATUS_CONFIG.maintenance.color }}>🟡 {grouped.maintenance.length}</span>
                {grouped.cleaning.length > 0 && <span style={{ color:STATUS_CONFIG.cleaning.color }}>🔵 {grouped.cleaning.length}</span>}
              </div>
              <button className="btn btn-ghost btn-sm" onClick={load} title="Refresh">↻</button>
            </div>
          </div>

          {loading ? (
            <SkeletonCard count={6} />
          ) : searchedRooms.length === 0 ? (
            <EmptyState icon={roomSearch ? '🔍' : '🏨'}
              message={roomSearch ? `No rooms match "${roomSearch}"` : filter ? `No ${filter} rooms found` : 'No rooms yet. Go to Manage Rooms to add rooms.'} />
          ) : groupBy === 'floor' ? (
            /* ── FLOOR-WISE VIEW ── */
            <FloorWiseView rooms={searchedRooms} filter={filter} renderSection={renderSection} />
          ) : (
            /* ── STATUS-WISE VIEW (default) ── */
            <>
              {(!filter||filter==='occupied')    && renderSection('Occupied Rooms',  grouped.occupied,    'occupied')}
              {(!filter||filter==='cleaning')    && <div style={{marginTop:18}}>{renderSection('Being Cleaned',  grouped.cleaning, 'cleaning')}</div>}
              {(!filter||filter==='vacant')      && <div style={{marginTop:18}}>{renderSection('Vacant Rooms',   grouped.vacant,   'vacant')}</div>}
              {(!filter||filter==='maintenance') && <div style={{marginTop:18}}>{renderSection('Maintenance',    grouped.maintenance,'maintenance')}</div>}
              {searchedRooms.length>0 && grouped.occupied.length===0 && grouped.vacant.length===0 && grouped.maintenance.length===0 && grouped.cleaning.length===0 && (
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
          onEditGuest={(room) => setEditGuestRoom(room)}
          onQRCode={(room) => setQrRoom(room)} />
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
      {qrRoom       && <RoomQRModal room={qrRoom} onClose={()=>setQrRoom(null)} />}

      {/* Inline vacant confirmation */}
      {confirmVacant && (
        <div style={{ position:'fixed', inset:0, background:'rgba(10,18,37,.55)',
          zIndex:9000, display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}>
          <div style={{ background:'var(--surface)', border:'1px solid rgba(224,160,48,.3)',
            borderRadius:16, padding:28, maxWidth:380, width:'100%', textAlign:'center' }}>
            <div style={{ fontSize:40, marginBottom:12 }}>🏨</div>
            <div style={{ fontSize:16, fontWeight:800, color:'var(--text)', marginBottom:8 }}>
              Mark Room {confirmVacant.room_number} as Vacant?
            </div>
            <div style={{ fontSize:12, color:'var(--text3)', marginBottom:22, lineHeight:1.6 }}>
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

/* ── Floor-Wise View ─────────────────────────────────────── */
function FloorWiseView({ rooms, filter, renderSection }) {
  // Get sorted unique floors
  const floors = [...new Set(rooms.map(r => r.floor).filter(f => f != null))].sort((a, b) => a - b);
  if (floors.length === 0) return null;

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:24 }}>
      {floors.map(floor => {
        let floorRooms = rooms.filter(r => r.floor === floor);
        if (filter) floorRooms = floorRooms.filter(r => r.status === filter);
        if (floorRooms.length === 0) return null;

        // Mini status counts for this floor
        const occ   = floorRooms.filter(r => r.status==='occupied').length;
        const vac   = floorRooms.filter(r => r.status==='vacant').length;
        const maint = floorRooms.filter(r => r.status==='maintenance').length;
        const clean = floorRooms.filter(r => r.status==='cleaning').length;

        return (
          <div key={floor}>
            {/* Floor header */}
            <div style={{
              display:'flex', alignItems:'center', gap:10, marginBottom:10,
              paddingBottom:8, borderBottom:'2px solid rgba(0,87,255,.10)',
            }}>
              <div style={{
                width:36, height:36, borderRadius:10, flexShrink:0,
                background:'rgba(0,87,255,.10)', border:'1px solid rgba(0,87,255,.20)',
                display:'flex', alignItems:'center', justifyContent:'center',
                fontWeight:900, fontSize:14, color:'var(--blue-ult)',
              }}>
                {floor}
              </div>
              <div>
                <div style={{ fontWeight:800, fontSize:14, color:'var(--text)' }}>
                  Floor {floor}
                </div>
                <div style={{ display:'flex', gap:8, fontSize:10, color:'var(--text3)', marginTop:2 }}>
                  {occ   > 0 && <span style={{ color:STATUS_CONFIG.occupied.color    }}>🔴 {occ} occupied</span>}
                  {vac   > 0 && <span style={{ color:STATUS_CONFIG.vacant.color      }}>🟢 {vac} vacant</span>}
                  {maint > 0 && <span style={{ color:STATUS_CONFIG.maintenance.color }}>🟡 {maint} maintenance</span>}
                  {clean > 0 && <span style={{ color:STATUS_CONFIG.cleaning.color    }}>🔵 {clean} cleaning</span>}
                </div>
              </div>
              <div style={{
                marginLeft:'auto', fontSize:11, fontWeight:700,
                padding:'3px 10px', borderRadius:99,
                background:'rgba(0,87,255,.07)', color:'var(--blue-ult)',
              }}>
                {floorRooms.length} room{floorRooms.length!==1?'s':''}
              </div>
            </div>
            {/* Rooms grid for this floor */}
            {renderSection(null, floorRooms, null)}
          </div>
        );
      })}
    </div>
  );
}

/* ── jsPDF loader for rooms (same CDN as OrdersPage) ────────── */
let _roomJsPDFLoaded = false;
let _roomJsPDFPromise = null;
function loadRoomJsPDF() {
  if (_roomJsPDFLoaded) return Promise.resolve();
  if (_roomJsPDFPromise) return _roomJsPDFPromise;
  _roomJsPDFPromise = new Promise((resolve, reject) => {
    if (window.jspdf) { _roomJsPDFLoaded = true; resolve(); return; }
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
    s.onload  = () => { _roomJsPDFLoaded = true; resolve(); };
    s.onerror = () => reject(new Error('Failed to load jsPDF'));
    document.head.appendChild(s);
  });
  return _roomJsPDFPromise;
}

/* ── Bulk QR PDF export — Rooms ──────────────────────────────
   Renders each room QR card onto a canvas using drawRoomQRCard(),
   converts to PNG, and places one card per A4 page.
   PDF saved as "{hotelName}-Room-QR-Codes.pdf".
─────────────────────────────────────────────────────────────── */
async function handleBulkRoomQRExport(rooms, user, setBusy, toast) {
  const validRooms = rooms.filter(r => r.qr_token);
  if (!validRooms.length) {
    toast('No rooms with QR tokens found', 'warning');
    return;
  }
  setBusy(true);
  try {
    await loadRoomQRScript();
    await loadRoomJsPDF();

    const { jsPDF } = window.jspdf;
    const PAGE_W  = 210, PAGE_H  = 297;
    const MARGIN  = 10;
    const CARD_W  = PAGE_W - MARGIN * 2;
    const CARD_H  = Math.round(CARD_W * 820 / 600);
    const OFFSET_Y = (PAGE_H - CARD_H) / 2;

    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

    const hotelName = user?.tenant_name || 'Hotel';
    const slug      = user?.encrypted_slug || user?.tenant_slug || 'hotel';

    for (let i = 0; i < validRooms.length; i++) {
      const room = validRooms[i];
      const url  = `${window.location.origin}/room/${slug}/${room.qr_token}`;

      const canvas = document.createElement('canvas');
      await drawRoomQRCard({
        url,
        roomNumber: room.room_number,
        roomType  : room.room_type,
        floor     : room.floor,
        hotelName,
        canvasEl  : canvas,
      });

      const imgData = canvas.toDataURL('image/png');
      if (i > 0) pdf.addPage();
      pdf.addImage(imgData, 'PNG', MARGIN, OFFSET_Y, CARD_W, CARD_H);
    }

    pdf.save(`${hotelName.replace(/\s+/g, '-')}-Room-QR-Codes.pdf`);
    toast(`PDF exported — ${validRooms.length} room QR codes`, 'success');
  } catch (err) {
    toast('PDF export failed: ' + err.message, 'error');
  } finally {
    setBusy(false);
  }
}

/* ── Manage Rooms Tab ────────────────────────────────────── */
function ManageRoomsTab({ rooms, loading, onRefresh, onAdd, onEdit, onDelete, onEditGuest, onQRCode }) {
  const toast = useToast();
  const { user } = useAuth();

  // Filters
  const [floorFilter,    setFloorFilter]    = useState('');
  const [typeFilter,     setTypeFilter]     = useState('');
  const [statusFilter,   setStatusFilter]   = useState('');

  // Bulk delete
  const [selected,       setSelected]       = useState(new Set());
  const [bulkDelConfirm, setBulkDelConfirm] = useState(false);
  const [bulkDeleting,   setBulkDeleting]   = useState(false);

  // Bulk QR PDF export
  const [bulkRoomQRBusy, setBulkRoomQRBusy] = useState(false);

  // Derive unique floor and type options from current rooms
  const floors = [...new Set(rooms.map(r => r.floor).filter(Boolean))].sort((a,b)=>a-b);
  const types  = [...new Set(rooms.map(r => r.room_type).filter(Boolean))].sort();

  // Apply filters
  const filtered = rooms.filter(r => {
    if (floorFilter  && String(r.floor)     !== String(floorFilter))  return false;
    if (typeFilter   && r.room_type         !== typeFilter)             return false;
    if (statusFilter && r.status            !== statusFilter)           return false;
    return true;
  });

  const allSelected = filtered.length > 0 && filtered.every(r => selected.has(r.id));

  function toggleRoom(id) {
    setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }
  function toggleAll() {
    if (allSelected) {
      setSelected(prev => { const n = new Set(prev); filtered.forEach(r => n.delete(r.id)); return n; });
    } else {
      setSelected(prev => { const n = new Set(prev); filtered.forEach(r => n.add(r.id)); return n; });
    }
  }

  async function handleBulkDelete() {
    setBulkDeleting(true);
    try {
      const ids = [...selected];
      const r = await api.bulkDeleteRooms(ids);
      setBulkDelConfirm(false);
      setSelected(new Set());
      toast(r.message || `${r.deleted} room(s) deleted`, r.skipped > 0 ? 'info' : 'success');
      onRefresh();
    } catch(e) {
      toast(e.message || 'Bulk delete failed', 'error');
    } finally {
      setBulkDeleting(false);
    }
  }

  // Reset selection when filters change
  useEffect(() => { setSelected(new Set()); }, [floorFilter, typeFilter, statusFilter]);

  return (
    <div>
      {/* ── Filter bar + actions ── */}
      <div style={{ display:'flex', gap:8, marginBottom:14, flexWrap:'wrap', alignItems:'center' }}>
        {/* Floor filter */}
        <select value={floorFilter} onChange={e => setFloorFilter(e.target.value)}
          style={{ fontSize:12, padding:'5px 10px', borderRadius:8, border:'1px solid rgba(0,87,255,.15)',
            background:'var(--surface)', color:'var(--text)', fontFamily:'inherit', cursor:'pointer' }}>
          <option value="">All Floors ({rooms.length})</option>
          {floors.map(f => (
            <option key={f} value={f}>
              Floor {f} ({rooms.filter(r => String(r.floor) === String(f)).length})
            </option>
          ))}
        </select>

        {/* Type filter */}
        <select value={typeFilter} onChange={e => setTypeFilter(e.target.value)}
          style={{ fontSize:12, padding:'5px 10px', borderRadius:8, border:'1px solid rgba(0,87,255,.15)',
            background:'var(--surface)', color:'var(--text)', fontFamily:'inherit', cursor:'pointer',
            textTransform:'capitalize' }}>
          <option value="">All Types</option>
          {types.map(t => (
            <option key={t} value={t} style={{ textTransform:'capitalize' }}>
              {t.charAt(0).toUpperCase() + t.slice(1)} ({rooms.filter(r => r.room_type === t).length})
            </option>
          ))}
        </select>

        {/* Status filter */}
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}
          style={{ fontSize:12, padding:'5px 10px', borderRadius:8, border:'1px solid rgba(0,87,255,.15)',
            background:'var(--surface)', color:'var(--text)', fontFamily:'inherit', cursor:'pointer' }}>
          <option value="">All Status</option>
          {['vacant','occupied','maintenance','cleaning'].map(s => (
            <option key={s} value={s}>
              {s.charAt(0).toUpperCase() + s.slice(1)} ({rooms.filter(r => r.status === s).length})
            </option>
          ))}
        </select>

        {/* Clear filters */}
        {(floorFilter || typeFilter || statusFilter) && (
          <button className="btn btn-ghost btn-sm"
            onClick={() => { setFloorFilter(''); setTypeFilter(''); setStatusFilter(''); }}>
            ✕ Clear filters
          </button>
        )}

        <div style={{ marginLeft:'auto', display:'flex', gap:8 }}>
          <button className="btn btn-ghost btn-sm" onClick={onRefresh}>↻ Refresh</button>
          <button className="btn btn-ghost btn-sm"
            disabled={bulkRoomQRBusy || rooms.length === 0}
            onClick={() => handleBulkRoomQRExport(rooms, user, setBulkRoomQRBusy, toast)}>
            {bulkRoomQRBusy ? '⏳ Generating…' : '⬇ Export All QRs (PDF)'}
          </button>
          <button className="btn btn-primary" onClick={onAdd}>+ Add Room</button>
        </div>
      </div>

      {/* ── Bulk action bar ── */}
      {!loading && filtered.length > 0 && (
        <div style={{
          display:'flex', alignItems:'center', gap:10, marginBottom:12,
          padding:'7px 12px', borderRadius:10,
          background: selected.size > 0 ? 'rgba(220,38,38,.06)' : 'var(--surface2)',
          border: selected.size > 0 ? '1px solid rgba(220,38,38,.18)' : '1px solid rgba(0,87,255,.06)',
          transition:'all .15s', minHeight:38,
        }}>
          {selected.size === 0 ? (
            <span style={{ fontSize:11, color:'var(--text3)' }}>
              Click any row to select for bulk delete
            </span>
          ) : (
            <>
              <span style={{ fontSize:12, fontWeight:800, color:'#DC2626' }}>
                {selected.size} room{selected.size!==1?'s':''} selected
              </span>
              {[...selected].some(id => rooms.find(r=>r.id===id)?.status==='occupied') && (
                <span style={{ fontSize:11, color:'#b45309', fontWeight:600 }}>
                  · occupied will be skipped
                </span>
              )}
              <button className="btn btn-danger btn-sm" onClick={() => setBulkDelConfirm(true)}>
                🗑 Delete {selected.size}
              </button>
              <button className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set())}>
                ✕ Clear
              </button>
            </>
          )}
          <button onClick={toggleAll} style={{
            marginLeft:'auto', background:'none', border:'none',
            fontSize:11, color:'var(--blue-ult)', cursor:'pointer',
            fontFamily:'inherit', fontWeight:600, padding:'2px 6px',
          }}>
            {allSelected ? 'Deselect all' : `Select all ${filtered.length}`}
          </button>
        </div>
      )}

      {loading ? (
        <SkeletonTable rows={6} cols={8} />
      ) : filtered.length === 0 ? (
        <EmptyState icon="🏨" message={
          (floorFilter || typeFilter || statusFilter)
            ? 'No rooms match the selected filters.'
            : 'No rooms yet. Click + Add Room to get started.'
        } />
      ) : (
        <div style={{ overflowX:'auto', WebkitOverflowScrolling:'touch' }}>
          <table className="data-table" style={{ minWidth: 720 }}>
            <thead>
              <tr>
                <th style={{ width:36 }}></th>
                <th>Room #</th><th>Type</th><th>Floor</th><th>Rate/Night</th>
                <th>Status</th><th>Guest</th><th>Assigned</th><th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(room => {
                const isSelected = selected.has(room.id);
                return (
                  <tr key={room.id}
                    onClick={() => toggleRoom(room.id)}
                    style={{
                      background: isSelected ? 'rgba(220,38,38,.05)' : 'transparent',
                      outline: isSelected ? '1px solid rgba(220,38,38,.25)' : 'none',
                      cursor: 'pointer',
                      userSelect: 'none',
                    }}>
                    <td style={{ padding:'6px 8px', textAlign:'center' }}>
                      <div style={{
                        width:22, height:22, borderRadius:'50%', margin:'0 auto',
                        display:'flex', alignItems:'center', justifyContent:'center',
                        fontSize:12, fontWeight:900,
                        background: isSelected ? '#DC2626' : 'rgba(0,0,0,.06)',
                        color: isSelected ? '#fff' : 'rgba(0,0,0,.2)',
                        border: isSelected ? 'none' : '1.5px solid rgba(0,0,0,.12)',
                        transition:'all .15s',
                        boxShadow: isSelected ? '0 2px 6px rgba(220,38,38,.35)' : 'none',
                      }}>
                        {isSelected ? '✓' : ''}
                      </div>
                    </td>
                    <td style={{ fontWeight:700 }}>{room.room_number}</td>
                    <td style={{ textTransform:'capitalize' }}>{room.room_type}</td>
                    <td>{room.floor}</td>
                    <td>{room.rate_per_night ? INR(room.rate_per_night) : '—'}</td>
                    <td><StatusBadge status={room.status}/></td>
                    <td style={{ fontSize:11, color:'var(--text3)' }}>{room.guest_name || '—'}</td>
                    <td style={{ fontSize:11, color: room.assigned_staff_name ? 'var(--green)' : 'var(--text3)' }}>
                      {room.assigned_staff_name || '—'}
                    </td>
                    <td onClick={e => e.stopPropagation()}>
                      <div style={{ display:'flex', gap:5 }}>
                        {room.status === 'vacant' ? (
                          <button className="btn btn-ghost btn-sm" onClick={()=>onEdit(room)} title="Edit room details">✎ Room</button>
                        ) : (
                          <span title={`Room details locked — status: ${room.status}`}
                            style={{ padding:'4px 8px', fontSize:10, color:'var(--text3)', opacity:.35, cursor:'not-allowed' }}>✎ Room</span>
                        )}
                        {['occupied','cleaning','maintenance'].includes(room.status) && (
                          <button className="btn btn-ghost btn-sm" onClick={()=>onEditGuest(room)}
                            title="Edit guest / stay info"
                            style={{ color:'var(--blue)', border:'1px solid rgba(0,87,255,.20)' }}>
                            ✎ Guest
                          </button>
                        )}
                        <button className="btn btn-danger btn-sm" onClick={()=>onDelete(room)}
                          disabled={room.status === 'occupied'} title={room.status === 'occupied' ? 'Check out first' : 'Delete'}>🗑</button>
                        {room.qr_token && (
                          <button className="btn btn-ghost btn-sm" title="View QR Code"
                            onClick={() => onQRCode && onQRCode(room)}>QR</button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Bulk delete confirmation */}
      {bulkDelConfirm && (
        <div style={{ position:'fixed', inset:0, background:'rgba(10,18,37,.55)',
          zIndex:9000, display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}>
          <div style={{ background:'var(--surface)', border:'1px solid rgba(220,38,38,.25)',
            borderRadius:16, padding:28, maxWidth:400, width:'100%', textAlign:'center',
            boxShadow:'0 20px 60px rgba(0,0,0,.6)' }}>
            <div style={{ fontSize:40, marginBottom:12 }}>🗑️</div>
            <div style={{ fontSize:16, fontWeight:800, color:'var(--text)', marginBottom:8 }}>
              Delete {selected.size} room{selected.size !== 1 ? 's' : ''}?
            </div>
            {[...selected].some(id => rooms.find(r=>r.id===id)?.status==='occupied') && (
              <div style={{ fontSize:12, color:'#b45309', background:'rgba(224,160,48,.08)',
                border:'1px solid rgba(224,160,48,.25)', borderRadius:8, padding:'8px 12px', marginBottom:12 }}>
                ⚠️ Occupied rooms will be skipped automatically.
              </div>
            )}
            <div style={{ fontSize:12, color:'var(--text3)', marginBottom:22, lineHeight:1.6 }}>
              This permanently removes the selected vacant/maintenance/cleaning rooms. This cannot be undone.
            </div>
            <div style={{ display:'flex', gap:10, justifyContent:'center' }}>
              <button className="btn btn-ghost" onClick={() => setBulkDelConfirm(false)} disabled={bulkDeleting}>Cancel</button>
              <button className={`btn btn-danger${bulkDeleting?' btn-loading':''}`}
                onClick={handleBulkDelete} disabled={bulkDeleting}>
                {bulkDeleting ? '' : `Delete Rooms`}
              </button>
            </div>
          </div>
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
        <div style={{ fontSize:14, fontWeight:700, color:'var(--text)', marginBottom:8 }}>Delete Room {room.room_number}?</div>
        <div style={{ fontSize:12, color:'var(--text3)', lineHeight:1.6 }}>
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
    background:'var(--surface2)', border:'1px solid rgba(0,87,255,.07)',
    borderRadius:8, padding:'8px 12px', color:'var(--text)',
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
        background:'rgba(0,87,255,.06)', border:'1px solid rgba(0,87,255,.18)',
        fontSize:11, color:'var(--blue-ult)', display:'flex', gap:7, alignItems:'center',
      }}>
        <span>✎</span>
        <span>You can edit guest details without checking out. Changes take effect immediately.</span>
      </div>

      {/* Guest Name + Phone */}
      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12, marginBottom:12 }}>
        <Field label="Guest Name *">
          <input style={inpStyle} value={form.guest_name} autoFocus
            onChange={e=>setF('guest_name', e.target.value)} placeholder="Full name" maxLength={100}
            onFocus={e=>e.target.style.borderColor='rgba(0,87,255,.50)'}
            onBlur={e=>e.target.style.borderColor='rgba(0,87,255,.07)'} />
        </Field>
        <Field label="Phone">
          <input style={inpStyle} value={form.guest_phone} type="tel"
            onChange={e=>setF('guest_phone', e.target.value)} placeholder="+91 98765 43210" maxLength={20}
            onFocus={e=>e.target.style.borderColor='rgba(0,87,255,.50)'}
            onBlur={e=>e.target.style.borderColor='rgba(0,87,255,.07)'} />
        </Field>
      </div>

      {/* Dates */}
      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12, marginBottom:12 }}>
        <Field label="Check-in Date">
          <input style={inpStyle} type="date" value={form.check_in_date}
            onChange={e=>setF('check_in_date', e.target.value)}
            onFocus={e=>e.target.style.borderColor='rgba(0,87,255,.50)'}
            onBlur={e=>e.target.style.borderColor='rgba(0,87,255,.07)'} />
        </Field>
        <Field label="Check-out Date">
          <input style={inpStyle} type="date" value={form.check_out_date}
            min={form.check_in_date}
            onChange={e=>setF('check_out_date', e.target.value)}
            onFocus={e=>e.target.style.borderColor='rgba(0,87,255,.50)'}
            onBlur={e=>e.target.style.borderColor='rgba(0,87,255,.07)'} />
        </Field>
      </div>

      {/* Rate */}
      <Field label="Rate per Night (₹)">
        <input style={{ ...inpStyle, marginBottom:12 }} type="number" value={form.rate_per_night}
          min={0} step={50} placeholder="0"
          onChange={e=>setF('rate_per_night', e.target.value)}
          onFocus={e=>e.target.style.borderColor='rgba(0,87,255,.50)'}
          onBlur={e=>e.target.style.borderColor='rgba(0,87,255,.07)'} />
      </Field>

      {/* Notes */}
      <Field label="Notes / Special Requests">
        <textarea style={{ ...inpStyle, resize:'vertical', minHeight:72 }}
          value={form.notes} placeholder="Any notes or special requests…"
          onChange={e=>setF('notes', e.target.value)} maxLength={500}
          onFocus={e=>e.target.style.borderColor='rgba(0,87,255,.50)'}
          onBlur={e=>e.target.style.borderColor='rgba(0,87,255,.07)'} />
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
        <div style={{ fontSize:12, color:'var(--text3)', marginBottom:10 }}>
          Select a staff member to assign to this room.
        </div>

        {/* None option */}
        <div onClick={()=>setSelected('')} style={{
          display:'flex', alignItems:'center', gap:10, padding:'10px 12px', borderRadius:10,
          cursor:'pointer', marginBottom:6,
          background: selected==='' ? 'rgba(0,87,255,.08)' : 'var(--surface2)',
          border: selected==='' ? '1px solid rgba(0,87,255,.25)' : 'var(--bdr2)',
        }}>
          <span style={{ fontSize:18 }}>🚫</span>
          <div>
            <div style={{ fontSize:12, fontWeight:700, color: selected==='' ? 'var(--blue-ult)' : 'var(--text2)' }}>Not Assigned</div>
            <div style={{ fontSize:10, color:'var(--text3)' }}>Remove assignment</div>
          </div>
          {selected==='' && <span style={{ marginLeft:'auto', color:'var(--blue-ult)' }}>✓</span>}
        </div>

        {active.length === 0 ? (
          <div style={{ padding:16, textAlign:'center', color:'var(--text3)', fontSize:12 }}>
            No active staff found.
          </div>
        ) : active.map(s => (
          <div key={s.id} onClick={()=>setSelected(s.id)} style={{
            display:'flex', alignItems:'center', gap:10, padding:'10px 12px', borderRadius:10,
            cursor:'pointer', marginBottom:6,
            background: selected===s.id ? 'rgba(5,150,105,.08)' : 'var(--surface2)',
            border: selected===s.id ? '1px solid rgba(5,150,105,.24)' : 'var(--bdr2)',
          }}>
            <div style={{
              width:32, height:32, borderRadius:'50%', background:'var(--surface3)', flexShrink:0,
              display:'flex', alignItems:'center', justifyContent:'center',
              fontSize:13, fontWeight:800, color:'var(--blue-ult)',
            }}>{s.name?.[0]?.toUpperCase()}</div>
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ fontSize:12, fontWeight:700, color: selected===s.id ? 'var(--green)' : 'var(--text)' }}>{s.name}</div>
              <div style={{ fontSize:10, color:'var(--text3)', textTransform:'capitalize' }}>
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
function RoomCard({ room, onCheckin, onCheckout, onLedger, onSettle, onMaintenance, onMarkVacant, onSetCleaning, onRequests, onEdit, onEditGuest, onDelete, onAssign, onOpenComments, onQRCode, currentUser, isAdmin, staffList }) {
  const isOccupied    = room.status === 'occupied';
  const isVacant      = room.status === 'vacant';
  const isMaintenance = room.status === 'maintenance';
  const isCleaning    = room.status === 'cleaning';
  const statusCfg = STATUS_CONFIG[room.status] || STATUS_CONFIG.vacant;

  const nights = isOccupied && room.check_in_date && room.check_out_date
    ? Math.max(1, Math.ceil((new Date(room.check_out_date)-new Date(room.check_in_date))/86400000))
    : 0;

  const tenantSlug = currentUser?.encrypted_slug || currentUser?.tenant_slug || 'hotel';
  const roomQrUrl = room.qr_token ? `${window.location.origin}/room/${tenantSlug}/${room.qr_token}` : null;

  return (
    <div style={{
      background:'var(--surface)', border:`1.5px solid ${statusCfg.border}`,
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
            <div style={{ fontFamily:"'Space Grotesk',sans-serif", fontSize:22, fontWeight:700, color:'var(--blue-ult)', lineHeight:1.1 }}>
              {room.room_number}
            </div>
            <div style={{ fontSize:10, textTransform:'uppercase', letterSpacing:1.5, color:'var(--text3)', marginTop:2 }}>
              {room.room_type} · Floor {room.floor}
              {room.rate_per_night > 0 && <span style={{ color:'var(--blue-ult)', marginLeft:5 }}>{INR(room.rate_per_night)}/night</span>}
            </div>
          </div>
          <StatusBadge status={room.status} />
        </div>

        {/* Guest info */}
        {isOccupied && (
          <div style={{ marginBottom:8, padding:'8px 10px', background:'rgba(220,38,38,.05)', borderRadius:8, border:'1px solid rgba(220,38,38,.09)' }}>
            <div style={{ fontSize:13, fontWeight:700, color:'var(--text)' }}>👤 {room.guest_name}</div>
            {room.guest_phone && <div style={{ fontSize:11, color:'var(--text3)', marginTop:1 }}>📞 {room.guest_phone}</div>}
            <div style={{ fontSize:11, color:'var(--text3)', marginTop:3 }}>
              📅 {room.check_in_date ? new Date(room.check_in_date).toLocaleDateString('en-IN') : '—'}
              {' → '}
              {room.check_out_date ? new Date(room.check_out_date).toLocaleDateString('en-IN') : '—'}
              {nights > 0 && <span style={{ color:'var(--blue-ult)', marginLeft:5, fontWeight:700 }}>({nights}n)</span>}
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
          <div style={{ fontSize:11, color:'#3B82F6', marginBottom:8, background:'rgba(8,145,178,.08)', padding:'6px 10px', borderRadius:8 }}>
            🧹 Being cleaned
          </div>
        )}

        {/* Assigned Staff — always visible */}
        <div style={{
          display:'flex', alignItems:'center', gap:7, marginBottom:10,
          padding:'7px 10px', borderRadius:8,
          background: room.assigned_staff_name ? 'rgba(5,150,105,.06)' : 'var(--surface2)',
          border: room.assigned_staff_name ? '1px solid rgba(5,150,105,.12)' : 'var(--bdr2)',
        }}>
          <span style={{ fontSize:14, flexShrink:0 }}>{room.assigned_staff_name ? '👷' : '👤'}</span>
          <div style={{ flex:1, minWidth:0 }}>
            <div style={{ fontSize:9, color:'var(--text3)', textTransform:'uppercase', letterSpacing:.8 }}>Assigned Staff</div>
            <div style={{ fontSize:12, fontWeight:700, color: room.assigned_staff_name ? 'var(--green)' : 'var(--text3)',
              overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
              {room.assigned_staff_name || 'Not Assigned'}
            </div>
          </div>
          {isAdmin && (
            <button onClick={onAssign} style={{
              padding:'3px 8px', borderRadius:6, fontSize:10, fontWeight:700, flexShrink:0,
              background:'transparent', border:'var(--bdr2)', color:'var(--text3)',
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
              background:'rgba(0,87,255,.06)', border:'1px solid rgba(0,87,255,.18)',
              color:'var(--blue-ult)', fontSize:11, fontWeight:700, fontFamily:'inherit',
              display:'flex', alignItems:'center', justifyContent:'center', gap:5,
              whiteSpace:'nowrap', transition:'all .15s',
            }}
              onMouseEnter={e=>e.currentTarget.style.background='rgba(0,87,255,.12)'}
              onMouseLeave={e=>e.currentTarget.style.background='rgba(0,87,255,.06)'}>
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
              style={{ width:'100%', justifyContent:'center', color:'#3B82F6' }}>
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
              background:'rgba(0,87,255,.12)', border:'1px solid rgba(0,87,255,.30)',
              color:'var(--blue-ult)', fontSize:10, fontWeight:700, fontFamily:'inherit',
              display:'flex', alignItems:'center', justifyContent:'center', gap:4, whiteSpace:'nowrap',
            }}>🔔 Requests</button>

            {isAdmin && (
              <button onClick={onOpenComments} style={{
                flex:1, padding:'6px 0', borderRadius:'var(--r-md)', cursor:'pointer', minWidth:0,
                background:'var(--surface2)', border:'var(--bdr2)',
                color:'var(--text3)', fontSize:10, fontWeight:700, fontFamily:'inherit',
                display:'flex', alignItems:'center', justifyContent:'center', gap:4, whiteSpace:'nowrap',
              }}>💬 Notes</button>
            )}

            {isAdmin && room.qr_token && (
              <button title="View QR Code" onClick={onQRCode} style={{
                padding:'6px 10px', borderRadius:'var(--r-md)', cursor:'pointer', flexShrink:0,
                background:'var(--blue-s10)', border:'1px solid var(--blue-s15)',
                color:'var(--blue-ult)', fontSize:10, fontWeight:700, fontFamily:'inherit', whiteSpace:'nowrap',
              }}>📲 QR</button>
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
            background:filterSt===f.k?'rgba(0,87,255,.12)':'transparent',
            border:filterSt===f.k?'1px solid rgba(0,87,255,.30)':'1px solid rgba(0,87,255,.06)',
            color:filterSt===f.k?'var(--blue-ult)':'var(--text3)',
          }}>{f.label}{f.count>0&&<span style={{marginLeft:5,opacity:.7}}>({f.count})</span>}</button>
        ))}
        <button onClick={()=>setShowForm(v=>!v)} className="btn btn-primary btn-sm" style={{marginLeft:'auto'}}>
          {showForm?'✕ Cancel':'+ New Request'}
        </button>
      </div>

      {showForm && (
        <div style={{background:'var(--surface2)',borderRadius:'var(--r-lg)',padding:16,marginBottom:16,border:'1px solid rgba(0,87,255,.30)'}}>
          <div style={{fontSize:12,fontWeight:700,color:'var(--blue-ult)',marginBottom:12}}>🔔 Raise New Request</div>
          <div style={{marginBottom:12}}>
            <div style={{fontSize:10,color:'var(--text3)',marginBottom:6,textTransform:'uppercase',letterSpacing:.8}}>Category</div>
            <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
              {REQ_CATEGORIES.map(c=>(
                <button key={c.k} onClick={()=>setForm(f=>({...f,category:c.k}))} style={{
                  padding:'5px 10px',borderRadius:99,fontSize:11,fontWeight:600,cursor:'pointer',fontFamily:'inherit',
                  background:form.category===c.k?'rgba(0,87,255,.12)':'transparent',
                  border:form.category===c.k?'1px solid rgba(0,87,255,.30)':'1px solid rgba(0,87,255,.06)',
                  color:form.category===c.k?'var(--blue-ult)':'var(--text3)',
                }}>{c.icon} {c.label}</button>
              ))}
            </div>
          </div>
          <div style={{marginBottom:12}}>
            <div style={{fontSize:10,color:'var(--text3)',marginBottom:6,textTransform:'uppercase',letterSpacing:.8}}>Priority</div>
            <div style={{display:'flex',gap:6}}>
              {REQ_PRIORITY.map(p=>(
                <button key={p.k} onClick={()=>setForm(f=>({...f,priority:p.k}))} style={{
                  flex:1,padding:'6px 0',borderRadius:8,fontSize:11,fontWeight:700,cursor:'pointer',fontFamily:'inherit',textAlign:'center',
                  background:form.priority===p.k?p.color+'22':'transparent',
                  border:form.priority===p.k?`1px solid ${p.color}`:'1px solid rgba(0,87,255,.06)',
                  color:form.priority===p.k?p.color:'var(--text3)',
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
                <div key={req.id} style={{background:'var(--surface2)',borderRadius:'var(--r-lg)',border:'1px solid rgba(0,87,255,.06)',borderLeft:`3px solid ${st.color}`,padding:'12px 14px'}}>
                  <div style={{display:'flex',alignItems:'flex-start',gap:8,marginBottom:8}}>
                    <span style={{fontSize:18,flexShrink:0}}>{cat.icon}</span>
                    <div style={{flex:1,minWidth:0}}>
                      <div style={{fontWeight:700,fontSize:13,color:'var(--text)',marginBottom:2}}>{req.title}</div>
                      {req.description&&<div style={{fontSize:11,color:'var(--text3)',lineHeight:1.45,marginBottom:4}}>{req.description}</div>}
                      <div style={{display:'flex',gap:6,flexWrap:'wrap',alignItems:'center'}}>
                        <span style={{background:st.bg,color:st.color,fontSize:9,fontWeight:800,padding:'2px 8px',borderRadius:99,textTransform:'uppercase',letterSpacing:.5}}>{st.label}</span>
                        <span style={{fontSize:9,color:pri.color,fontWeight:700}}>{req.priority==='urgent'?'🔴':req.priority==='high'?'🟠':req.priority==='low'?'🔵':'⚪'} {pri.label}</span>
                        {req.assigned_staff_name&&<span style={{fontSize:9,color:'var(--green)',fontWeight:700}}>👷 {req.assigned_staff_name}</span>}
                        <span style={{fontSize:9,color:'var(--text3)',marginLeft:'auto'}}>{new Date(req.created_at).toLocaleDateString('en-IN',{day:'numeric',month:'short'})} {new Date(req.created_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</span>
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
                      {req.status==='open'&&<button onClick={()=>handleStatus(req.id,'in_progress')} style={{padding:'5px 12px',borderRadius:99,fontSize:10,fontWeight:700,background:'rgba(0,87,255,.12)',border:'1px solid rgba(0,87,255,.30)',color:'var(--blue-ult)',cursor:'pointer',fontFamily:'inherit'}}>▶ Start</button>}
                      {req.status==='in_progress'&&<button onClick={()=>handleStatus(req.id,'open')} style={{padding:'5px 12px',borderRadius:99,fontSize:10,fontWeight:700,background:'transparent',border:'1px solid rgba(0,87,255,.07)',color:'var(--text3)',cursor:'pointer',fontFamily:'inherit'}}>◀ Re-open</button>}
                      <button onClick={()=>handleStatus(req.id,'resolved')} style={{padding:'5px 12px',borderRadius:99,fontSize:10,fontWeight:700,background:'var(--green-s)',border:'1px solid rgba(5,150,105,.24)',color:'var(--green)',cursor:'pointer',fontFamily:'inherit'}}>✓ Resolve</button>
                      {['admin','manager'].includes(currentUser?.role)&&<button onClick={()=>handleDelete(req.id)} style={{marginLeft:'auto',padding:'5px 10px',borderRadius:99,fontSize:10,fontWeight:700,background:'var(--red-s)',border:'1px solid rgba(220,38,38,.22)',color:'var(--red)',cursor:'pointer',fontFamily:'inherit'}}>🗑</button>}
                    </div>
                  )}
                  {req.status==='resolved'&&['admin','manager'].includes(currentUser?.role)&&(
                    <button onClick={()=>handleDelete(req.id)} style={{padding:'4px 10px',borderRadius:99,fontSize:10,fontWeight:700,background:'var(--red-s)',border:'1px solid rgba(220,38,38,.22)',color:'var(--red)',cursor:'pointer',fontFamily:'inherit'}}>🗑 Delete</button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      <div className="modal-actions"><button className="btn btn-ghost" onClick={onClose}>Close</button></div>

      {deleteReqId && (
        <div style={{ position:'fixed', inset:0, background:'rgba(10,18,37,.55)',
          zIndex:9100, display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}>
          <div style={{ background:'var(--surface)', border:'1px solid rgba(220,38,38,.22)',
            borderRadius:16, padding:28, maxWidth:340, width:'100%', textAlign:'center' }}>
            <div style={{ fontSize:36, marginBottom:12 }}>🗑️</div>
            <div style={{ fontSize:15, fontWeight:800, color:'var(--text)', marginBottom:8 }}>Delete this request?</div>
            <div style={{ fontSize:12, color:'var(--text3)', marginBottom:22 }}>This cannot be undone.</div>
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
        <div style={{ background:'rgba(0,87,255,.06)', border:'1px solid rgba(8,145,178,.16)',
          borderRadius:9, padding:'10px 13px', marginBottom:12 }}>
          <div style={{ fontSize:11, color:'#3B82F6', fontWeight:700, marginBottom:4 }}>📅 Estimated Stay</div>
          <div style={{ fontSize:12, color:'var(--text2)' }}>
            {nights} night{nights!==1?'s':''} × {INR(room.rate_per_night)} = <strong style={{ color:'var(--text)' }}>{INR(estimatedTotal)}</strong>
          </div>
        </div>
      )}

      {/* Advance Payment section */}
      <div style={{ background:'rgba(5,150,105,.05)', border:'1px solid rgba(5,150,105,.16)',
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
                background: form.advance_payment_mode===k?'rgba(0,87,255,.12)':'var(--surface2)',
                border: form.advance_payment_mode===k?'1px solid rgba(0,87,255,.30)':'var(--bdr2)',
                color: form.advance_payment_mode===k?'var(--blue-ult)':'var(--text3)',
              }}>{lb}</button>
            ))}
          </div>
          <Field label="Reference / Txn ID">
            <input className="field-inp" value={form.advance_payment_ref}
              onChange={e=>setF('advance_payment_ref',e.target.value)} placeholder="Optional" />
          </Field>
        </>)}
        {advance > 0 && estimatedTotal > 0 && (
          <div style={{ fontSize:11, color:'var(--text2)', marginTop:8,
            padding:'7px 10px', background:'var(--surface2)', borderRadius:7 }}>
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
          <div style={{background:'var(--surface2)',borderRadius:'var(--r-md)',padding:14,marginBottom:12}}>
            <div style={{display:'flex',justifyContent:'space-between',marginBottom:5,fontSize:12}}>
              <span style={{color:'var(--text3)'}}>Guest</span>
              <span style={{fontWeight:700}}>{data.room?.guest_name||'—'}</span>
            </div>
            {data.room?.check_in_date&&<div style={{display:'flex',justifyContent:'space-between',marginBottom:5,fontSize:12}}>
              <span style={{color:'var(--text3)'}}>Check-in</span>
              <span>{new Date(data.room.check_in_date).toLocaleDateString('en-IN')}</span>
            </div>}
            {data.room?.check_out_date&&<div style={{display:'flex',justifyContent:'space-between',marginBottom:5,fontSize:12}}>
              <span style={{color:'var(--text3)'}}>Expected checkout</span>
              <span>{new Date(data.room.check_out_date).toLocaleDateString('en-IN')}</span>
            </div>}
          </div>

          {/* Bill breakdown */}
          <div style={{background:'var(--surface2)',borderRadius:'var(--r-md)',padding:14,marginBottom:12}}>
            <div style={{fontSize:11,fontWeight:700,color:'var(--text3)',textTransform:'uppercase',letterSpacing:.8,marginBottom:8}}>Bill Breakdown</div>
            {data.nights>0&&<div style={{display:'flex',justifyContent:'space-between',fontSize:13,marginBottom:6}}>
              <span style={{color:'var(--text2)'}}>Room rent ({data.nights} night{data.nights!==1?'s':''})</span>
              <span style={{fontWeight:700}}>{INR(parseFloat(data.gross_due||data.room_rent)||0)}</span>
            </div>}
            {parseFloat(data.advance_payment)>0&&<div style={{display:'flex',justifyContent:'space-between',fontSize:13,marginBottom:6}}>
              <span style={{color:'var(--green)'}}>Advance paid{data.advance_payment_mode?` (${data.advance_payment_mode})`:''}</span>
              <span style={{fontWeight:700,color:'var(--green)'}}>− {INR(parseFloat(data.advance_payment)||0)}</span>
            </div>}
            <div style={{display:'flex',justifyContent:'space-between',fontSize:14,fontWeight:700,
              borderTop:'var(--bdr2)',paddingTop:8,marginTop:4,marginBottom: parseFloat(data.food_due)>0 ? 12 : 0}}>
              <span>Room balance</span>
              <span style={{color:parseFloat(data.total_due)>0?'var(--amber)':'var(--green)'}}>{INR(parseFloat(data.total_due)||0)}</span>
            </div>
            {parseFloat(data.food_due)>0&&<>
              <div style={{fontSize:11,fontWeight:700,color:'var(--text3)',textTransform:'uppercase',letterSpacing:.8,marginBottom:6}}>🍽️ Room Service Orders</div>
              {(data.food_orders||[]).map(ord=>(
                <div key={ord.id} style={{background:'var(--surface)',borderRadius:8,padding:'8px 10px',marginBottom:8}}>
                  <div style={{display:'flex',justifyContent:'space-between',fontSize:12,marginBottom:3}}>
                    <span style={{fontWeight:700}}>#{ord.order_number}</span>
                    <span style={{color:'var(--blue-ult)',fontWeight:700}}>{INR(parseFloat(ord.total_amount)||0)}</span>
                  </div>
                  {(ord.items||[]).map((item,i)=>(
                    <div key={i} style={{display:'flex',justifyContent:'space-between',fontSize:11,color:'var(--text3)',padding:'1px 0'}}>
                      <span>{item.item_name} ×{item.quantity}</span>
                      <span>{INR((parseFloat(item.subtotal)||0)+(parseFloat(item.tax_amount)||0))}</span>
                    </div>
                  ))}
                </div>
              ))}
              <div style={{display:'flex',justifyContent:'space-between',fontSize:14,fontWeight:700,
                borderTop:'var(--bdr2)',paddingTop:8,marginTop:2,marginBottom:10}}>
                <span>Food total</span>
                <span style={{color:'var(--amber)'}}>{INR(parseFloat(data.food_due)||0)}</span>
              </div>
            </>}
            <div style={{display:'flex',justifyContent:'space-between',fontSize:18,fontWeight:900,
              borderTop:'var(--bdr-solid)',paddingTop:10,marginTop:4}}>
              <span>Grand Total</span>
              <span style={{color:parseFloat(data.grand_total||data.total_due)>0?'var(--red)':'var(--green)'}}>
                {INR(parseFloat(data.grand_total||data.total_due)||0)}
              </span>
            </div>
          </div>

          {parseFloat(data.grand_total||data.total_due)===0&&<div className="alert alert-info" style={{marginBottom:12}}>✅ No dues — advance covers full stay</div>}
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

  // Safe number helper — never returns NaN
  const safeNum = (v) => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };

  // Compute nights from the confirmed dates (not server value, in case dates were changed)
  const confirmedNights = (() => {
    if (checkIn && checkOut) {
      const diff = Math.floor((new Date(checkOut) - new Date(checkIn)) / 86400000);
      return isNaN(diff) || diff < 1 ? 1 : diff;
    }
    return safeNum(data?.nights) || 1;
  })();
  const ratePerNight = safeNum(data?.rate_per_night ?? room.rate_per_night);
  const grossRent    = ratePerNight * confirmedNights;
  const advancePaid  = safeNum(data?.advance_payment ?? room.advance_payment);
  const balanceDue   = Math.max(0, grossRent - advancePaid);
  const foodDue      = safeNum(data?.food_due);
  const foodOrders   = data?.food_orders || [];
  const grandTotal   = balanceDue + foodDue;

  async function handleSettle() {
    if (!mode) { toast('Select a payment mode', 'error'); return; }
    setLoading(true);
    try {
      await api.settleRoom(room.id, {
        payment_mode: mode,
        transaction_reference: ref,
        check_in_date:  checkIn  || undefined,
        check_out_date: checkOut || undefined,
        confirmed_nights: confirmedNights,
      });
      onDone();
    } catch(e) {
      toast(e.message || 'Settlement failed', 'error');
    } finally {
      setLoading(false);
    }
  }

  const inpSt = {
    background: 'var(--surface2)', border: '1px solid rgba(0,87,255,.08)',
    borderRadius: 8, padding: '8px 12px', color: 'var(--text)',
    fontSize: 13, width: '100%', fontFamily: 'inherit',
  };

  return (
    <Modal title={`Settle & Check Out — Room ${room.room_number}`}
      subtitle={room.guest_name} onClose={onClose} maxWidth={460}>

      {/* ── Step indicators ── */}
      <div style={{ display:'flex', gap:0, marginBottom:20, borderRadius:10, overflow:'hidden',
        border:'1px solid rgba(0,87,255,.07)' }}>
        {[['1','Confirm Dates'],['2','Collect Payment']].map(([n, label], si) => (
          <div key={n} style={{
            flex:1, padding:'10px 0', textAlign:'center', fontSize:11, fontWeight:700,
            background: step === si+1 ? 'rgba(0,87,255,.12)' : 'var(--surface2)',
            color: step === si+1 ? 'var(--blue-ult)' : 'var(--text3)',
            borderRight: si===0 ? '1px solid rgba(0,87,255,.07)' : 'none',
            cursor: si+1 < step ? 'pointer' : 'default',
            transition: 'all .15s',
          }} onClick={() => { if (si+1 < step) setStep(si+1); }}>
            <span style={{ display:'inline-flex', alignItems:'center', justifyContent:'center',
              width:18, height:18, borderRadius:'50%', fontSize:10, fontWeight:900, marginRight:6,
              background: step > si+1 ? 'var(--green)' : step===si+1 ? 'var(--blue-ult)' : 'rgba(0,87,255,.08)',
              color: step >= si+1 ? 'var(--surface)' : 'var(--text3)',
            }}>{step > si+1 ? '✓' : n}</span>
            {label}
          </div>
        ))}
      </div>

      {/* ── STEP 1: Confirm Dates ── */}
      {step === 1 && (
        <>
          <div style={{ background:'rgba(0,87,255,.05)', border:'1px solid rgba(0,87,255,.12)',
            borderRadius:10, padding:'12px 14px', marginBottom:16, fontSize:12, color:'var(--blue-ult)' }}>
            📅 Verify check-in and check-out dates before collecting payment.
            Edit if the guest stayed longer or shorter.
          </div>

          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12, marginBottom:14 }}>
            <div>
              <label style={{ fontSize:10, color:'var(--text3)', display:'block', marginBottom:5,
                textTransform:'uppercase', letterSpacing:.8 }}>Check-in Date</label>
              <input type="date" value={checkIn} onChange={e => setCheckIn(e.target.value)} style={inpSt} />
            </div>
            <div>
              <label style={{ fontSize:10, color:'var(--text3)', display:'block', marginBottom:5,
                textTransform:'uppercase', letterSpacing:.8 }}>Check-out Date</label>
              <input type="date" value={checkOut} min={checkIn}
                onChange={e => setCheckOut(e.target.value)} style={inpSt} />
            </div>
          </div>

          {/* Live bill preview */}
          {dataLoading
            ? <div style={{ textAlign:'center', padding:20 }}><Spinner size={22}/></div>
            : (
              <div style={{ background:'var(--surface2)', borderRadius:'var(--r-md)', padding:14, marginBottom:16 }}>
                <div style={{ fontSize:10, fontWeight:800, color:'var(--text3)',
                  textTransform:'uppercase', letterSpacing:.8, marginBottom:10 }}>Bill Preview</div>

                {/* Room rent section */}
                <div style={{ fontSize:11, fontWeight:700, color:'var(--text3)', marginBottom:6, textTransform:'uppercase', letterSpacing:.6 }}>🏨 Room Rent</div>
                <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, marginBottom:4 }}>
                  <span style={{ color:'var(--text3)' }}>Rate / night</span>
                  <span>{INR(ratePerNight)}</span>
                </div>
                <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, marginBottom:4 }}>
                  <span style={{ color:'var(--text3)' }}>Nights ({checkIn || '?'} → {checkOut || '?'})</span>
                  <span style={{ fontWeight:700 }}>{confirmedNights}</span>
                </div>
                <div style={{ display:'flex', justifyContent:'space-between', fontSize:13, marginBottom:4 }}>
                  <span style={{ color:'var(--text3)' }}>Gross room rent</span>
                  <span style={{ fontWeight:700 }}>{INR(grossRent)}</span>
                </div>
                {advancePaid > 0 && (
                  <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, marginBottom:4 }}>
                    <span style={{ color:'var(--green)' }}>
                      Advance paid {data?.advance_payment_mode ? `(${data.advance_payment_mode})` : ''}
                    </span>
                    <span style={{ color:'var(--green)', fontWeight:700 }}>− {INR(advancePaid)}</span>
                  </div>
                )}
                <div style={{ display:'flex', justifyContent:'space-between', fontSize:13, fontWeight:700,
                  borderTop:'var(--bdr2)', paddingTop:6, marginTop:4, marginBottom: foodDue > 0 ? 12 : 0 }}>
                  <span>Room balance</span>
                  <span style={{ color: balanceDue > 0 ? 'var(--amber)' : 'var(--green)' }}>{INR(balanceDue)}</span>
                </div>

                {/* Food orders section */}
                {foodDue > 0 && (
                  <>
                    <div style={{ fontSize:11, fontWeight:700, color:'var(--text3)', marginBottom:6, textTransform:'uppercase', letterSpacing:.6 }}>🍽️ Room Service Orders</div>
                    {foodOrders.map((ord, idx) => (
                      <div key={ord.id} style={{ marginBottom:8, background:'var(--surface)', borderRadius:8, padding:'8px 10px' }}>
                        <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, marginBottom:4 }}>
                          <span style={{ fontWeight:700, color:'var(--text)' }}>#{ord.order_number}</span>
                          <span style={{ fontWeight:700, color:'var(--blue-ult)' }}>{INR(ord.total_amount)}</span>
                        </div>
                        {(ord.items || []).map((item, i) => (
                          <div key={i} style={{ display:'flex', justifyContent:'space-between', fontSize:11, color:'var(--text3)', padding:'1px 0' }}>
                            <span>{item.item_name} ×{item.quantity}</span>
                            <span>{INR((parseFloat(item.subtotal) || 0) + (parseFloat(item.tax_amount) || 0))}</span>
                          </div>
                        ))}
                        <div style={{ fontSize:10, color:'var(--text3)', marginTop:3 }}>
                          {new Date(ord.created_at).toLocaleString('en-IN', { day:'numeric', month:'short', hour:'2-digit', minute:'2-digit' })}
                        </div>
                      </div>
                    ))}
                    <div style={{ display:'flex', justifyContent:'space-between', fontSize:13, fontWeight:700,
                      borderTop:'var(--bdr2)', paddingTop:6, marginTop:2, marginBottom:10 }}>
                      <span>Food total</span>
                      <span style={{ color:'var(--amber)' }}>{INR(foodDue)}</span>
                    </div>
                  </>
                )}

                {/* Grand total */}
                <div style={{ display:'flex', justifyContent:'space-between', fontSize:20, fontWeight:900,
                  borderTop:'var(--bdr-solid)', paddingTop:10, marginTop:4 }}>
                  <span>Grand Total</span>
                  <span style={{ color: grandTotal > 0 ? 'var(--red)' : 'var(--green)' }}>
                    {INR(grandTotal)}
                  </span>
                </div>
              </div>
            )
          }

          {grandTotal === 0 && (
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
          <div style={{ background:'var(--surface2)', borderRadius:'var(--r-md)', padding:'10px 14px',
            marginBottom:14, display:'flex', justifyContent:'space-between', alignItems:'center' }}>
            <div style={{ fontSize:12, color:'var(--text3)' }}>
              {confirmedNights} night{confirmedNights!==1?'s':''} · Advance {INR(advancePaid)} paid
              {foodDue > 0 && <span style={{ display:'block', color:'var(--text3)' }}>🍽️ Food orders: {INR(foodDue)}</span>}
            </div>
            <div style={{ fontSize:22, fontWeight:900,
              color: grandTotal > 0 ? 'var(--red)' : 'var(--green)' }}>
              {INR(grandTotal)}
            </div>
          </div>

          {grandTotal === 0 && (
            <div className="alert alert-info" style={{ marginBottom:14 }}>
              ✅ No cash to collect — proceed to check out.
            </div>
          )}

          {grandTotal > 0 && (
            <>
              <Field label="Payment Mode">
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:7 }}>
                  {[['cash','💵','Cash'],['card','💳','Card'],['upi','📱','UPI'],['bank_transfer','🏦','Bank']].map(([k,ic,lb]) => (
                    <button key={k} onClick={() => setMode(k)} className="btn btn-sm"
                      style={{ justifyContent:'center', minHeight:44,
                        background: mode===k ? 'rgba(0,87,255,.12)' : 'var(--surface2)',
                        border:     mode===k ? '1px solid rgba(0,87,255,.30)' : 'var(--bdr2)',
                        color:      mode===k ? 'var(--blue-ult)' : 'var(--text3)',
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
              {loading ? '' : (grandTotal > 0 ? `Collect ${INR(grandTotal)} & Check Out` : 'Confirm Check Out')}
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
    background:'var(--surface2)', border:'1px solid rgba(0,87,255,.07)',
    borderRadius:7, padding:'5px 10px', color:'var(--text)', fontSize:12, fontFamily:'inherit',
  };

  const STATUS_C = {
    occupied:'#e0a030', checked_out:'#059669', vacant:'#059669',
    maintenance:'#DC2626', cleaning:'#3B82F6',
  };

  const thSt = { padding:'9px 12px', textAlign:'left', fontWeight:700, fontSize:10,
    textTransform:'uppercase', letterSpacing:.8, color:'var(--blue)', whiteSpace:'nowrap',
    cursor:'pointer', userSelect:'none', borderBottom:'1px solid rgba(0,87,255,.10)',
    background:'rgba(0,87,255,.06)' };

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
        <span style={{ color:'var(--text3)', fontSize:12 }}>→</span>
        <input type="date" value={to}   onChange={e=>setTo(e.target.value)}   style={inputSt} max={today} />
        <input placeholder="🔍 Room, guest, phone…" value={search} onChange={e=>setSearch(e.target.value)}
          style={{ ...inputSt, minWidth:180 }} />
        <span style={{ fontSize:12, color:'var(--text3)', marginLeft:'auto' }}>
          {filtered.length} record{filtered.length!==1?'s':''}
        </span>
        <button className="btn btn-ghost btn-sm" onClick={exportCSV} style={{ fontSize:11, color:'var(--green)' }}>⬇ CSV</button>
        <button className="btn btn-ghost btn-sm" onClick={load} title="Refresh">↻</button>
      </div>

      {/* ── Legend ── */}
      <div style={{ display:'flex', gap:12, marginBottom:10, fontSize:11, color:'var(--text3)' }}>
        <span style={{ color:'#059669' }}>● Checked Out</span>
        <span style={{ color:'#e0a030' }}>● Currently Occupied</span>
        <span style={{ fontSize:10, opacity:.6 }}>History is permanently preserved — survives checkout &amp; settle.</span>
      </div>

      {/* ── Table ── */}
      <div style={{ overflowX:'auto', borderRadius:10, border:'1px solid rgba(0,87,255,.06)' }}>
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
              <tr><td colSpan={cols.length} style={{ padding:40, textAlign:'center', color:'var(--text3)', fontSize:13 }}>
                No room activity for this period
              </td></tr>
            ) : visible.map((r, i) => {
              const isLive = r.status === 'occupied';
              const sc     = isLive ? '#e0a030' : '#059669';
              return (
                <tr key={(r.room_number||'')+i} style={{
                  background: i%2===0 ? 'transparent' : 'rgba(255,248,230,.02)',
                  borderBottom:'1px solid rgba(0,87,255,.03)',
                }}
                  onMouseEnter={e => e.currentTarget.style.background='rgba(0,87,255,.05)'}
                  onMouseLeave={e => e.currentTarget.style.background=i%2===0?'transparent':'rgba(255,248,230,.02)'}>

                  {/* Room # */}
                  <td style={{ ...tdSt, fontWeight:700, color:'var(--blue)' }}>{r.room_number}</td>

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
                    <div style={{ fontWeight:600, color:'var(--text)' }}>{r.guest_name||'—'}</div>
                    {r.guest_phone && <div style={{ fontSize:10, color:'var(--text3)' }}>{r.guest_phone}</div>}
                  </td>

                  {/* Check-in */}
                  <td style={{ ...tdSt, color:'var(--text2)', whiteSpace:'nowrap' }}>{fmtDate(r.check_in_date)}</td>

                  {/* Checked-out timestamp */}
                  <td style={{ ...tdSt, whiteSpace:'nowrap' }}>
                    {isLive
                      ? <span style={{ color:'var(--amber)', fontWeight:600 }}>Still in</span>
                      : <div>
                          <div style={{ color:'var(--text2)' }}>{fmtDate(r.actual_checkout_at)}</div>
                          <div style={{ fontSize:10, color:'var(--text3)' }}>{fmtTime(r.actual_checkout_at)}</div>
                        </div>
                    }
                  </td>

                  {/* Nights */}
                  <td style={{ ...tdSt, color:'var(--text3)', textAlign:'center' }}>
                    {r.nights_stayed || '—'}
                  </td>

                  {/* Total paid */}
                  <td style={{ ...tdSt, fontWeight:700, color: r.total_collected > 0 ? 'var(--green)' : 'var(--text3)' }}>
                    {isLive ? '—' : INRfmt(r.total_collected)}
                  </td>

                  {/* Checkout method */}
                  <td style={tdSt}>
                    {r.checkout_type === 'settle'
                      ? <span style={{ color:'var(--green)', fontWeight:700 }}>💳 Settle</span>
                      : r.checkout_type === 'direct'
                        ? <span style={{ color:'var(--text3)' }}>🚪 Direct</span>
                        : <span style={{ color:'var(--text3)' }}>—</span>}
                  </td>

                  {/* Notes */}
                  <td style={{ ...tdSt, color:'var(--text3)', fontSize:11, maxWidth:160, whiteSpace:'normal' }}>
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
          <span style={{ fontSize:12, padding:'5px 10px', color:'var(--text2)' }}>Page {pg} / {totalPages}</span>
          <button className="btn btn-ghost btn-sm" onClick={()=>setPage(p=>Math.min(totalPages,p+1))} disabled={pg===totalPages}>›</button>
          <button className="btn btn-ghost btn-sm" onClick={()=>setPage(totalPages)} disabled={pg===totalPages}>»</button>
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────────────────────
   ROOM QR CODE MODAL — Production-Grade
   Generates a real scannable QR code entirely in the browser.
   • No backend required — uses qrcode.js via CDN
   • Branded card: hotel name (top) + QR + SuvidhaSetu ad (bottom)
   • Download PNG, Print Card
   • Uses tenant theme primary color for QR foreground
   Props: { room, onClose }
───────────────────────────────────────── */

// ── Shared QR helpers (mirrors OrdersPage — safe to redeclare in module scope) ──
// These are declared here only if OrdersPage is not in scope (separate chunk).
// In practice Vite tree-shakes correctly; both files are separate route chunks.

let _roomQRLoaded = false;
let _roomQRLoadPromise = null;
function loadRoomQRScript() {
  if (_roomQRLoaded) return Promise.resolve();
  if (_roomQRLoadPromise) return _roomQRLoadPromise;
  _roomQRLoadPromise = new Promise((resolve, reject) => {
    if (window.QRCode) { _roomQRLoaded = true; resolve(); return; }
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
    s.onload = () => { _roomQRLoaded = true; resolve(); };
    s.onerror = () => reject(new Error('Failed to load QR library'));
    document.head.appendChild(s);
  });
  return _roomQRLoadPromise;
}

function getTenantPrimaryColor() {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--blue').trim();
  return v || '#0057FF';
}

function roomRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

async function drawRoomQRCard({ url, roomNumber, roomType, floor, hotelName, canvasEl }) {
  await loadRoomQRScript();

  const W = 600, H = 820;
  const primaryColor = getTenantPrimaryColor();

  const ctx = canvasEl.getContext('2d');
  canvasEl.width  = W;
  canvasEl.height = H;

  // Background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  // Top accent bar
  ctx.fillStyle = primaryColor;
  ctx.fillRect(0, 0, W, 8);

  // Hotel name
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 28px "DM Sans", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(hotelName || 'Welcome', W / 2, 60);

  // Divider
  ctx.strokeStyle = '#E2E8FF';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(40, 74); ctx.lineTo(W - 40, 74);
  ctx.stroke();

  // Room label
  ctx.fillStyle = primaryColor;
  ctx.font = 'bold 46px "DM Sans", Arial, sans-serif';
  ctx.fillText(`Room ${roomNumber}`, W / 2, 130);

  // Room type / floor
  const meta = [
    roomType ? roomType.charAt(0).toUpperCase() + roomType.slice(1) : '',
    floor    ? `Floor ${floor}` : '',
  ].filter(Boolean).join('   ·   ');
  if (meta) {
    ctx.fillStyle = '#64748B';
    ctx.font = '18px "DM Sans", Arial, sans-serif';
    ctx.fillText(meta, W / 2, 162);
  }

  // QR code
  const qrSize = 320, qrX = (W - qrSize) / 2, qrY = 185;
  const tmp = document.createElement('div');
  tmp.style.cssText = 'position:absolute;left:-9999px;top:-9999px;width:'+qrSize+'px;height:'+qrSize+'px;';
  document.body.appendChild(tmp);

  await new Promise((resolve, reject) => {
    try {
      /* global QRCode */
      new window.QRCode(tmp, {
        text        : url,
        width       : qrSize,
        height      : qrSize,
        colorDark   : primaryColor,
        colorLight  : '#FFFFFF',
        correctLevel: window.QRCode.CorrectLevel.H,
      });
      setTimeout(resolve, 80);
    } catch(e) { reject(e); }
  });

  const qrImg = tmp.querySelector('img') || tmp.querySelector('canvas');
  const pad = 12;
  if (qrImg) {
    ctx.fillStyle = '#FFFFFF';
    ctx.shadowColor = 'rgba(0,87,255,0.12)';
    ctx.shadowBlur = 24;
    roomRoundRect(ctx, qrX - pad, qrY - pad, qrSize + pad*2, qrSize + pad*2, 16);
    ctx.fill();
    ctx.shadowBlur = 0;

    if (qrImg.tagName === 'CANVAS') {
      ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);
    } else {
      await new Promise(res => {
        const i = new Image();
        i.onload = () => { ctx.drawImage(i, qrX, qrY, qrSize, qrSize); res(); };
        i.src = qrImg.src;
      });
    }
  }
  document.body.removeChild(tmp);

  // "Scan to Request" label
  const labelY = qrY + qrSize + pad + 36;
  ctx.fillStyle = primaryColor;
  ctx.font = 'bold 22px "DM Sans", Arial, sans-serif';
  ctx.fillText('📱 Scan to Request Room Service', W / 2, labelY);

  // Instructions
  ctx.fillStyle = '#64748B';
  ctx.font = '15px "DM Sans", Arial, sans-serif';
  ['1. Scan the QR code above', '2. Browse services & place requests', '3. Track your requests in real-time']
    .forEach((step, i) => ctx.fillText(step, W / 2, labelY + 32 + i * 24));

  // Divider
  const divY = labelY + 120;
  ctx.strokeStyle = '#E2E8FF';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(40, divY); ctx.lineTo(W - 40, divY);
  ctx.stroke();

  // SuvidhaSetu footer
  const adY = divY + 20;
  ctx.fillStyle = 'rgba(0,87,255,0.07)';
  roomRoundRect(ctx, 40, adY, W - 80, 80, 10);
  ctx.fill();

  ctx.fillStyle = '#64748B';
  ctx.font = '12px "DM Sans", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Powered by', W / 2, adY + 22);

  ctx.fillStyle = '#0057FF';
  ctx.font = 'bold 22px "DM Sans", Arial, sans-serif';
  ctx.fillText('SuvidhaSetu', W / 2, adY + 48);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '13px "DM Sans", Arial, sans-serif';
  ctx.fillText('Hotel Management Platform', W / 2, adY + 68);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '12px "DM Sans", Arial, sans-serif';
  ctx.fillText('+91-8370060350  ·  biz@suvidhaSetu.in', W / 2, adY + 92);

  // Bottom bar
  ctx.fillStyle = primaryColor;
  ctx.fillRect(0, H - 6, W, 6);

  return canvasEl;
}

function RoomQRModal({ room, onClose }) {
  const { user } = useAuth();
  const toast    = useToast();

  const [status,   setStatus]   = useState('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const canvasRef = useRef(null);

  const tenantSlug = user?.encrypted_slug || user?.tenant_slug || 'hotel';
  const hotelName  = user?.tenant_name || 'Hotel';
  const fullUrl = room.qr_token
    ? `${window.location.origin}/room/${tenantSlug}/${room.qr_token}`
    : null;

  useEffect(() => {
    if (!canvasRef.current || !fullUrl) {
      setStatus(fullUrl ? 'loading' : 'error');
      if (!fullUrl) setErrorMsg('No QR token found for this room.');
      return;
    }
    setStatus('loading');
    drawRoomQRCard({
      url       : fullUrl,
      roomNumber: room.room_number,
      roomType  : room.room_type,
      floor     : room.floor,
      hotelName,
      canvasEl  : canvasRef.current,
    })
      .then(() => setStatus('ready'))
      .catch(e => { setStatus('error'); setErrorMsg(e.message || 'QR generation failed'); });
  }, [fullUrl, hotelName, room.room_number, room.room_type, room.floor]);

  function downloadPNG() {
    if (!canvasRef.current) return;
    const a = document.createElement('a');
    a.href     = canvasRef.current.toDataURL('image/png');
    a.download = `QR-Room-${room.room_number}.png`;
    a.click();
  }

  function copyUrl() {
    if (!fullUrl) return;
    navigator.clipboard?.writeText(fullUrl)
      .then(() => toast('Room QR link copied!', 'success'))
      .catch(() => toast('Copy failed', 'warning'));
  }

  function printQR() {
    if (!canvasRef.current || status !== 'ready') return;
    const dataUrl = canvasRef.current.toDataURL('image/png');
    const win = window.open('', '_blank', 'width=660,height=900');
    win.document.write(`<!DOCTYPE html><html><head>
      <title>QR - Room ${room.room_number}</title>
      <style>
        body { margin:0; padding:24px; background:#fff; display:flex;
               justify-content:center; }
        img  { max-width:600px; width:100%; border-radius:12px;
               box-shadow:0 4px 24px rgba(0,0,0,.10); }
        @media print { body { padding:0; } img { box-shadow:none; } }
      </style></head>
      <body><img src="${dataUrl}" /></body></html>`);
    win.document.close();
    setTimeout(() => win.print(), 500);
  }

  return (
    <Modal title={`Room ${room.room_number} — QR Code`} onClose={onClose} maxWidth={460}>
      <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:14, padding:'8px 0 16px' }}>

        <div style={{
          width:'100%', maxWidth:360,
          aspectRatio:'600/820',
          borderRadius:12,
          overflow:'hidden',
          border:'1px solid rgba(0,87,255,.12)',
          background:'var(--surface2)',
          display:'flex', alignItems:'center', justifyContent:'center',
          position:'relative',
        }}>
          <canvas
            ref={canvasRef}
            style={{
              width:'100%', height:'100%',
              display: status === 'loading' ? 'none' : 'block',
              objectFit:'contain',
            }}
          />
          {status === 'loading' && <Spinner />}
          {status === 'error' && (
            <div style={{ fontSize:12, color:'var(--red)', padding:16, textAlign:'center', lineHeight:1.5 }}>
              ⚠️ {errorMsg}
            </div>
          )}
        </div>

        {fullUrl && (
          <div style={{
            width:'100%', maxWidth:360,
            background:'rgba(255,255,255,.04)',
            border:'1px solid rgba(255,255,255,.08)',
            borderRadius:8, padding:'8px 10px',
            fontSize:10, color:'var(--text3)',
            wordBreak:'break-all', fontFamily:'monospace', textAlign:'left',
          }}>
            {fullUrl}
          </div>
        )}

        <div style={{ display:'flex', gap:8, flexWrap:'wrap', justifyContent:'center' }}>
          <button className="btn btn-ghost" onClick={copyUrl}>📋 Copy Link</button>
          <button className="btn btn-ghost" onClick={downloadPNG} disabled={status !== 'ready'}>⬇ Download PNG</button>
          <button className="btn btn-primary" onClick={printQR} disabled={status !== 'ready'}>🖨️ Print Card</button>
        </div>
      </div>

      <div className="modal-actions" style={{ justifyContent:'center' }}>
        <button className="btn btn-ghost" onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}