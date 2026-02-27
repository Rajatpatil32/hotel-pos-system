/**
 * CustomerRoomPage — Guest-facing room service request portal
 * URL: /room/:qrToken
 * 
 * Customer scans QR code in their room → sees this page
 * → can submit service requests (housekeeping, maintenance, food, etc.)
 * → can track status of their requests
 * 
 * No authentication required — uses room's QR token
 */
import { useState, useEffect, useCallback } from 'react';
import { publicApi } from '../../utils/api';

const REQ_CATEGORIES = [
  { k:'housekeeping', icon:'🧹', label:'Housekeeping', desc:'Cleaning, towels, linen' },
  { k:'maintenance',  icon:'🔧', label:'Maintenance',  desc:'AC, plumbing, electrical' },
  { k:'food',         icon:'🍽️', label:'Food & Drink',  desc:'Room service, beverages' },
  { k:'amenities',    icon:'🛎️', label:'Amenities',     desc:'Extra pillows, toiletries' },
  { k:'complaint',    icon:'⚠️', label:'Complaint',     desc:'Issue or feedback' },
  { k:'general',      icon:'📋', label:'General',       desc:'Other requests' },
];
const REQ_PRIORITY = [
  { k:'low',    label:'Low',    color:'#5b9cf6' },
  { k:'normal', label:'Normal', color:'#a89070' },
  { k:'high',   label:'High',   color:'#e0a030' },
  { k:'urgent', label:'Urgent', color:'#e05555' },
];
const STATUS_META = {
  open:        { label:'Pending',     color:'#e0a030', bg:'rgba(224,160,48,.12)',  icon:'⏳' },
  in_progress: { label:'In Progress', color:'#5b9cf6', bg:'rgba(91,141,217,.12)', icon:'🔄' },
  resolved:    { label:'Resolved',    color:'#4caf82', bg:'rgba(76,175,130,.12)', icon:'✅' },
};

// Parse QR token from URL
function getQRToken() {
  const parts = window.location.pathname.split('/').filter(Boolean);
  // /room/:qrToken
  if (parts[0] === 'room' && parts[1]) return parts[1];
  return new URLSearchParams(window.location.search).get('token') || '';
}

export default function CustomerRoomPage() {
  const qrToken = getQRToken();

  const [roomInfo, setRoomInfo] = useState(null);
  const [roomErr,  setRoomErr]  = useState('');
  const [roomLoading, setRoomLoading] = useState(true);

  const [view,    setView]    = useState('home'); // 'home' | 'new_request' | 'my_requests'
  const [requests, setRequests] = useState([]);
  const [reqLoading, setReqLoading] = useState(false);

  // Form state
  const [form, setForm] = useState({
    category: 'general', priority: 'normal',
    title: '', description: '', customer_name: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitDone, setSubmitDone] = useState(false);
  const [submitErr, setSubmitErr] = useState('');

  // Load room info
  useEffect(() => {
    if (!qrToken) {
      setRoomErr('Invalid QR code. Please scan the QR code in your room again.');
      setRoomLoading(false);
      return;
    }
    publicApi.roomByQR(qrToken)
      .then(r => setRoomInfo(r.data))
      .catch(e => setRoomErr(e.message || 'Unable to load room information. Please try scanning again.'))
      .finally(() => setRoomLoading(false));
  }, [qrToken]);

  const loadRequests = useCallback(async () => {
    if (!qrToken) return;
    setReqLoading(true);
    try {
      const r = await publicApi.roomRequests(qrToken);
      setRequests(r.data || []);
    } catch {
      // Silently fail — not critical
    } finally {
      setReqLoading(false);
    }
  }, [qrToken]);

  useEffect(() => {
    if (view === 'my_requests') loadRequests();
  }, [view, loadRequests]);

  async function handleSubmit() {
    if (!form.title.trim()) { setSubmitErr('Please describe your request.'); return; }
    if (!form.customer_name.trim()) { setSubmitErr('Please enter your name.'); return; }
    setSubmitErr('');
    setSubmitting(true);
    try {
      await publicApi.createRoomRequest(qrToken, {
        ...form, title: form.title.trim(), customer_name: form.customer_name.trim(),
      });
      setSubmitDone(true);
      setForm({ category:'general', priority:'normal', title:'', description:'', customer_name:'' });
    } catch(e) {
      setSubmitErr(e.message || 'Failed to submit request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  // Loading state
  if (roomLoading) return (
    <div style={styles.page}>
      <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:16, paddingTop:80 }}>
        <div style={styles.spinner} />
        <div style={{ color:'#a89070', fontSize:13 }}>Loading your room…</div>
      </div>
    </div>
  );

  // Error state
  if (roomErr) return (
    <div style={styles.page}>
      <div style={styles.card}>
        <div style={{ fontSize:40, marginBottom:16, textAlign:'center' }}>❌</div>
        <div style={{ fontSize:16, fontWeight:700, color:'#e05555', marginBottom:8, textAlign:'center' }}>
          Unable to Load Room
        </div>
        <div style={{ fontSize:13, color:'#a89070', textAlign:'center', lineHeight:1.6 }}>{roomErr}</div>
        <div style={{ marginTop:20, textAlign:'center', fontSize:12, color:'#6b5c44' }}>
          Please scan the QR code in your room, or contact the front desk for assistance.
        </div>
      </div>
    </div>
  );

  return (
    <div style={styles.page}>
      {/* Header */}
      <div style={styles.header}>
        <div style={{ fontSize:28, marginBottom:4 }}>🏨</div>
        <div style={{ fontSize:20, fontWeight:800, color:'#c9933a' }}>
          {roomInfo?.hotel_name || 'Grand Hotel'}
        </div>
        <div style={{ fontSize:13, color:'#a89070', marginTop:4 }}>
          Room {roomInfo?.room_number} · {roomInfo?.room_type && (roomInfo.room_type.charAt(0).toUpperCase() + roomInfo.room_type.slice(1))} · Floor {roomInfo?.floor}
        </div>
        {roomInfo?.guest_name && (
          <div style={{ fontSize:12, color:'#c9933a', marginTop:4 }}>
            Welcome, {roomInfo.guest_name}!
          </div>
        )}
      </div>

      {/* Main content */}
      <div style={{ maxWidth:480, margin:'0 auto', padding:'0 16px 32px' }}>

        {/* HOME: Two big action buttons */}
        {view === 'home' && (
          <div style={{ display:'flex', flexDirection:'column', gap:14, marginTop:8 }}>
            <p style={{ textAlign:'center', color:'#a89070', fontSize:13, lineHeight:1.6, margin:'0 0 8px' }}>
              Need something? Submit a request and our team will attend to you shortly.
            </p>
            <button onClick={() => { setSubmitDone(false); setView('new_request'); }} style={styles.bigBtn}>
              <span style={{ fontSize:32, marginBottom:8, display:'block' }}>🛎️</span>
              <span style={{ fontSize:16, fontWeight:800, display:'block' }}>Request a Service</span>
              <span style={{ fontSize:12, color:'#a89070', marginTop:4, display:'block' }}>
                Housekeeping, maintenance, food, amenities & more
              </span>
            </button>
            <button onClick={() => setView('my_requests')} style={{ ...styles.bigBtn, background:'rgba(36,30,22,.8)' }}>
              <span style={{ fontSize:32, marginBottom:8, display:'block' }}>📋</span>
              <span style={{ fontSize:16, fontWeight:800, display:'block', color:'#f5ede0' }}>Track My Requests</span>
              <span style={{ fontSize:12, color:'#a89070', marginTop:4, display:'block' }}>
                View status of previously submitted requests
              </span>
            </button>
            <div style={{ textAlign:'center', marginTop:16, fontSize:11, color:'#6b5c44' }}>
              For urgent assistance, please call the front desk.<br/>
              We aim to respond to all requests within 15 minutes.
            </div>
          </div>
        )}

        {/* NEW REQUEST: Form */}
        {view === 'new_request' && (
          <div>
            <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:20, marginTop:8 }}>
              <button onClick={() => { setView('home'); setSubmitDone(false); setSubmitErr(''); }} style={styles.backBtn}>← Back</button>
              <div style={{ fontSize:16, fontWeight:800, color:'#f5ede0' }}>New Service Request</div>
            </div>

            {submitDone ? (
              <div style={styles.successCard}>
                <div style={{ fontSize:48, marginBottom:16 }}>✅</div>
                <div style={{ fontSize:18, fontWeight:800, color:'#4caf82', marginBottom:8 }}>
                  Request Submitted!
                </div>
                <div style={{ fontSize:13, color:'#a89070', lineHeight:1.7 }}>
                  Your request has been sent to our team. We'll attend to you shortly.
                  {'\n'}You can track the status in "My Requests".
                </div>
                <div style={{ display:'flex', gap:10, marginTop:20 }}>
                  <button onClick={() => { setSubmitDone(false); }} style={{ ...styles.btnPrimary, flex:1 }}>
                    + Another Request
                  </button>
                  <button onClick={() => { setSubmitDone(false); setView('my_requests'); }} style={{ ...styles.btnGhost, flex:1 }}>
                    Track Requests
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ display:'flex', flexDirection:'column', gap:16 }}>
                {/* Your name */}
                <div>
                  <label style={styles.label}>Your Name *</label>
                  <input style={styles.input} value={form.customer_name} placeholder="So we know who to attend"
                    onChange={e => setForm(f=>({...f,customer_name:e.target.value}))} maxLength={100} />
                </div>

                {/* Category */}
                <div>
                  <label style={styles.label}>Category</label>
                  <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8 }}>
                    {REQ_CATEGORIES.map(c => (
                      <button key={c.k} onClick={() => setForm(f=>({...f,category:c.k}))}
                        style={{ ...styles.catBtn, ...(form.category===c.k ? styles.catBtnActive : {}) }}>
                        <span style={{ fontSize:20, display:'block', marginBottom:4 }}>{c.icon}</span>
                        <span style={{ fontSize:12, fontWeight:700 }}>{c.label}</span>
                        <span style={{ fontSize:10, color:'#6b5c44', display:'block' }}>{c.desc}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Priority */}
                <div>
                  <label style={styles.label}>Priority</label>
                  <div style={{ display:'flex', gap:8 }}>
                    {REQ_PRIORITY.map(p => (
                      <button key={p.k} onClick={() => setForm(f=>({...f,priority:p.k}))}
                        style={{
                          flex:1, padding:'8px 4px', borderRadius:8, fontSize:11, fontWeight:700,
                          cursor:'pointer', fontFamily:'inherit', textAlign:'center', border:'1px solid',
                          background: form.priority===p.k ? p.color+'22' : 'transparent',
                          borderColor: form.priority===p.k ? p.color : 'rgba(255,248,230,.08)',
                          color: form.priority===p.k ? p.color : '#6b5c44',
                        }}>{p.label}</button>
                    ))}
                  </div>
                </div>

                {/* Title */}
                <div>
                  <label style={styles.label}>What do you need? *</label>
                  <input style={styles.input} value={form.title}
                    placeholder="e.g. Extra towels, AC not cooling, Room cleaning"
                    onChange={e => setForm(f=>({...f,title:e.target.value}))} maxLength={200} />
                </div>

                {/* Description */}
                <div>
                  <label style={styles.label}>Additional Details (optional)</label>
                  <textarea style={{ ...styles.input, resize:'vertical', minHeight:80 }} value={form.description}
                    placeholder="Any extra information that might help our team…"
                    onChange={e => setForm(f=>({...f,description:e.target.value}))} maxLength={600} />
                </div>

                {/* Error */}
                {submitErr && (
                  <div style={{ background:'rgba(224,85,85,.1)', border:'1px solid rgba(224,85,85,.3)',
                    borderRadius:10, padding:12, fontSize:12, color:'#e05555' }}>
                    ❌ {submitErr}
                  </div>
                )}

                <button onClick={handleSubmit} disabled={submitting || !form.title.trim() || !form.customer_name.trim()}
                  style={{ ...styles.btnPrimary, opacity: (submitting || !form.title.trim() || !form.customer_name.trim()) ? .5 : 1 }}>
                  {submitting ? '⏳ Submitting…' : '🛎️ Submit Request'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* MY REQUESTS: Track status */}
        {view === 'my_requests' && (
          <div>
            <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:20, marginTop:8 }}>
              <button onClick={() => setView('home')} style={styles.backBtn}>← Back</button>
              <div style={{ fontSize:16, fontWeight:800, color:'#f5ede0' }}>My Requests</div>
              <button onClick={loadRequests} style={{ marginLeft:'auto', ...styles.backBtn }}>↻</button>
            </div>

            {reqLoading ? (
              <div style={{ display:'flex', justifyContent:'center', padding:40 }}>
                <div style={styles.spinner} />
              </div>
            ) : requests.length === 0 ? (
              <div style={{ textAlign:'center', padding:40 }}>
                <div style={{ fontSize:40, marginBottom:12 }}>📋</div>
                <div style={{ color:'#a89070', fontSize:13 }}>No requests found for this room.</div>
                <button onClick={() => setView('new_request')} style={{ ...styles.btnPrimary, marginTop:20 }}>
                  Submit a Request
                </button>
              </div>
            ) : (
              <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
                {requests.map(req => {
                  const cat = REQ_CATEGORIES.find(c=>c.k===req.category) || REQ_CATEGORIES[5];
                  const pri = REQ_PRIORITY.find(p=>p.k===req.priority) || REQ_PRIORITY[1];
                  const st  = STATUS_META[req.status] || STATUS_META.open;
                  return (
                    <div key={req.id} style={{
                      background:'rgba(28,24,18,.95)', borderRadius:14,
                      border:'1px solid rgba(255,248,230,.07)',
                      borderLeft:`3px solid ${st.color}`, padding:16,
                    }}>
                      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:8 }}>
                        <div style={{ display:'flex', gap:8, alignItems:'center' }}>
                          <span style={{ fontSize:20 }}>{cat.icon}</span>
                          <div>
                            <div style={{ fontWeight:700, fontSize:13, color:'#f5ede0' }}>{req.title}</div>
                            <div style={{ fontSize:10, color:'#6b5c44', marginTop:2 }}>{cat.label}</div>
                          </div>
                        </div>
                        <span style={{
                          background: st.bg, color: st.color, fontSize:10, fontWeight:800,
                          padding:'4px 10px', borderRadius:99, textTransform:'uppercase', letterSpacing:.5,
                          display:'flex', alignItems:'center', gap:4,
                        }}>
                          {st.icon} {st.label}
                        </span>
                      </div>
                      {req.description && (
                        <div style={{ fontSize:11, color:'#6b5c44', marginBottom:8, lineHeight:1.5 }}>
                          {req.description}
                        </div>
                      )}
                      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                        <span style={{ fontSize:10, color:pri.color, fontWeight:700 }}>
                          {req.priority==='urgent'?'🔴':req.priority==='high'?'🟠':req.priority==='low'?'🔵':'⚪'} {pri.label} priority
                        </span>
                        <span style={{ fontSize:10, color:'#6b5c44' }}>
                          {new Date(req.created_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}
                          {' '}{new Date(req.created_at).toLocaleDateString('en-IN',{day:'numeric',month:'short'})}
                        </span>
                      </div>
                      {req.status === 'resolved' && req.resolved_at && (
                        <div style={{ marginTop:8, fontSize:10, color:'#4caf82',
                          background:'rgba(76,175,130,.1)', padding:'4px 8px', borderRadius:6 }}>
                          ✅ Resolved at {new Date(req.resolved_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}
                        </div>
                      )}
                    </div>
                  );
                })}
                <div style={{ textAlign:'center', fontSize:11, color:'#6b5c44', paddingTop:8 }}>
                  Showing {requests.length} request{requests.length!==1?'s':''} for Room {roomInfo?.room_number}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Styles ─────────────────────────────────────────────── */
const styles = {
  page: {
    minHeight:'100vh',
    background:'linear-gradient(135deg, #0d0b08 0%, #1a1410 50%, #0d0b08 100%)',
    color:'#f5ede0',
    fontFamily:'-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  },
  header: {
    textAlign:'center',
    padding:'32px 20px 24px',
    borderBottom:'1px solid rgba(255,248,230,.06)',
    background:'rgba(201,147,58,.04)',
  },
  card: {
    background:'rgba(28,24,18,.95)',
    border:'1px solid rgba(255,248,230,.07)',
    borderRadius:16, padding:24,
    maxWidth:400, margin:'40px auto 0',
    marginLeft:'auto', marginRight:'auto',
  },
  bigBtn: {
    display:'block', width:'100%',
    background:'rgba(201,147,58,.1)',
    border:'1px solid rgba(201,147,58,.2)',
    borderRadius:16, padding:'20px 16px',
    textAlign:'center', cursor:'pointer',
    fontFamily:'inherit', color:'#c9933a',
    transition:'all .15s',
  },
  backBtn: {
    background:'rgba(255,248,230,.06)', border:'1px solid rgba(255,248,230,.08)',
    borderRadius:8, padding:'6px 12px', color:'#a89070', fontSize:12,
    fontWeight:700, cursor:'pointer', fontFamily:'inherit',
  },
  label: {
    display:'block', fontSize:11, fontWeight:700,
    color:'#6b5c44', textTransform:'uppercase', letterSpacing:.8, marginBottom:6,
  },
  input: {
    width:'100%', padding:'11px 14px', borderRadius:10, fontSize:13,
    background:'rgba(36,30,22,1)', border:'1px solid rgba(255,248,230,.08)',
    color:'#f5ede0', fontFamily:'inherit', outline:'none', boxSizing:'border-box',
  },
  catBtn: {
    padding:'12px 8px', borderRadius:12, cursor:'pointer', fontFamily:'inherit',
    background:'rgba(36,30,22,.8)', border:'1px solid rgba(255,248,230,.08)',
    color:'#a89070', textAlign:'center', transition:'all .15s',
  },
  catBtnActive: {
    background:'rgba(201,147,58,.15)', border:'1px solid rgba(201,147,58,.4)',
    color:'#c9933a',
  },
  btnPrimary: {
    width:'100%', padding:'14px', borderRadius:12, fontSize:14, fontWeight:700,
    background:'#c9933a', color:'#1a0e00', border:'none', cursor:'pointer',
    fontFamily:'inherit',
  },
  btnGhost: {
    width:'100%', padding:'14px', borderRadius:12, fontSize:14, fontWeight:700,
    background:'rgba(255,248,230,.06)', color:'#a89070',
    border:'1px solid rgba(255,248,230,.08)', cursor:'pointer', fontFamily:'inherit',
  },
  successCard: {
    textAlign:'center', background:'rgba(76,175,130,.08)',
    border:'1px solid rgba(76,175,130,.2)', borderRadius:16, padding:32,
  },
  spinner: {
    width:28, height:28, borderRadius:'50%',
    border:'3px solid rgba(201,147,58,.2)', borderTop:'3px solid #c9933a',
    animation:'spin .6s linear infinite',
  },
};