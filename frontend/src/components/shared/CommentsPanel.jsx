import { useState, useEffect, useRef } from 'react';
import { api } from '../../utils/api';
import { useToast } from '../../context/ToastContext';

const AVATAR_COLORS = [
  ['#c9933a','rgba(201,147,58,.18)'],
  ['#4caf82','rgba(76,175,130,.18)'],
  ['#5b8dd9','rgba(91,141,217,.18)'],
  ['#d96b8a','rgba(217,107,138,.18)'],
  ['#9b6dd9','rgba(155,109,217,.18)'],
  ['#d9a03a','rgba(217,160,58,.18)'],
];
function getAvatarColor(name='') {
  const i = name.split('').reduce((a,c) => a + c.charCodeAt(0), 0) % AVATAR_COLORS.length;
  return AVATAR_COLORS[i];
}

function relTime(ts) {
  const diff = Math.floor((Date.now() - new Date(ts)) / 1000);
  if (diff < 5)    return 'just now';
  if (diff < 60)   return diff + 's ago';
  if (diff < 3600) return Math.floor(diff/60) + 'm ago';
  if (diff < 86400)return Math.floor(diff/3600) + 'h ago';
  return new Date(ts).toLocaleDateString('en-IN',{day:'numeric',month:'short'})
    + ' ' + new Date(ts).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
}

export default function CommentsPanel({ entityType, entityId, currentUser }) {
  const toast = useToast();
  const [comments, setComments] = useState([]);
  const [loading,  setLoading]  = useState(true);
  const [error,    setError]    = useState('');
  const [text,     setText]     = useState('');
  const [posting,  setPosting]  = useState(false);
  const feedRef  = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => { if (entityId) load(); }, [entityId]);
  useEffect(() => {
    if (!loading && feedRef.current)
      feedRef.current.scrollTop = feedRef.current.scrollHeight;
  }, [comments.length, loading]);

  async function load() {
    setLoading(true); setError('');
    try {
      const r = await api.comments({ entity_type: entityType, entity_id: entityId });
      setComments(r.data || []);
    } catch(e) { setError(e.message || 'Failed to load'); }
    finally { setLoading(false); }
  }

  async function post() {
    const body = text.trim();
    if (!body || posting) return;
    setPosting(true);
    try {
      const r = await api.addComment({ entity_type: entityType, entity_id: entityId, body });
      setComments(p => [...p, r.data]);
      setText('');
      if (inputRef.current) { inputRef.current.style.height='28px'; }
      inputRef.current?.focus();
    } catch(e) { toast(e.message || 'Failed to post', 'error'); }
    finally { setPosting(false); }
  }

  const [deleteId, setDeleteId] = useState(null);

  async function remove(id) {
    setDeleteId(id);
  }

  async function confirmRemove() {
    if (!deleteId) return;
    try {
      await api.deleteComment(deleteId);
      setComments(p => p.filter(c => c.id !== deleteId));
    } catch(e) { toast(e.message || 'Failed to delete', 'error'); }
    finally { setDeleteId(null); }
  }

  const isMe = c => currentUser?.id === c.user_id;
  const canDel = c => currentUser &&
    (currentUser.id === c.user_id || ['admin','manager'].includes(currentUser.role));

  return (
    <div style={{ display:'flex', flexDirection:'column', marginTop:12,
      borderTop:'1px solid rgba(255,248,230,.07)', paddingTop:12}}>

      {/* Header */}
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:10 }}>
        <span style={{ fontSize:11, fontWeight:700, color:'var(--cream3)', display:'flex', alignItems:'center', gap:6 }}>
          <span style={{ fontSize:14 }}>💬</span>
          Staff Notes
          {comments.length > 0 && (
            <span style={{ background:'var(--gold-glow)', color:'var(--gold-lt)', border:'1px solid var(--gold-rim)',
              borderRadius:99, padding:'0 7px', fontSize:9, fontWeight:900 }}>{comments.length}</span>
          )}
        </span>
        <button onClick={load} title="Refresh"
          style={{ background:'none', border:'none', color:'var(--cream4)', fontSize:13, cursor:'pointer', padding:2 }}>↻</button>
      </div>

      {error && (
        <div style={{ padding:'8px 12px', borderRadius:8, marginBottom:10,
          background:'var(--amber-s)', color:'var(--amber)', fontSize:11 }}>⚠️ {error}</div>
      )}

      {/* Feed */}
      <div ref={feedRef} style={{ maxHeight:220, overflowY:'auto', WebkitOverflowScrolling:'touch',
        display:'flex', flexDirection:'column', gap:8, marginBottom:12, paddingRight:2 }}>
        {loading ? (
          <div style={{ fontSize:11, color:'var(--cream4)', textAlign:'center', padding:'12px 0' }}>Loading…</div>
        ) : !error && comments.length === 0 ? (
          <div style={{ textAlign:'center', padding:'14px 0', color:'var(--cream4)', fontSize:11 }}>
            <div style={{ fontSize:22, marginBottom:5, opacity:.3 }}>💬</div>No notes yet
          </div>
        ) : comments.map((c, i) => {
          const mine = isMe(c);
          const [fg, bg] = getAvatarColor(c.user_name);
          const prevSame = i > 0 && comments[i-1].user_id === c.user_id;
          return (
            <div key={c.id} style={{ display:'flex', gap:7, flexDirection: mine?'row-reverse':'row', alignItems:'flex-end' }}>
              {/* Avatar */}
              <div style={{ width:26, height:26, borderRadius:'50%', flexShrink:0, background:bg,
                border:'1.5px solid '+fg+'55', display:'flex', alignItems:'center', justifyContent:'center',
                fontSize:10, fontWeight:900, color:fg, visibility: prevSame?'hidden':'visible', alignSelf:'flex-end' }}>
                {c.user_name?.charAt(0)?.toUpperCase()||'?'}
              </div>

              {/* Bubble col */}
              <div style={{ maxWidth:'75%', display:'flex', flexDirection:'column', gap:2,
                alignItems: mine?'flex-end':'flex-start' }}>
                {!prevSame && (
                  <div style={{ display:'flex', gap:5, alignItems:'center', flexDirection: mine?'row-reverse':'row' }}>
                    <span style={{ fontSize:10, fontWeight:700, color: mine?'var(--gold-lt)':'var(--cream3)' }}>
                      {mine ? 'You' : c.user_name}
                    </span>
                    <span style={{ fontSize:9, color:'var(--cream4)' }}>{relTime(c.created_at)}</span>
                  </div>
                )}

                {/* Bubble */}
                <div style={{ position:'relative', group:'bubble' }}>
                  <div style={{
                    padding:'8px 11px', wordBreak:'break-word', lineHeight:1.55,
                    fontSize:12, color:'var(--cream)', letterSpacing:.1,
                    borderRadius: mine?'13px 13px 3px 13px':'13px 13px 13px 3px',
                    background: mine
                      ? 'linear-gradient(135deg, rgba(201,147,58,.26), rgba(201,147,58,.12))'
                      : 'rgba(40,34,24,1)',
                    border: mine ? '1px solid var(--gold-rim)' : '1px solid rgba(255,248,230,.07)',
                    boxShadow: mine ? '0 2px 10px rgba(201,147,58,.12)' : '0 1px 6px rgba(0,0,0,.2)',
                  }}>
                    {c.body}
                  </div>

                  {canDel(c) && (
                    <button onClick={() => remove(c.id)} title="Delete note"
                      className="bubble-del"
                      style={{ position:'absolute', top:-5, right: mine?'auto':-5, left: mine?-5:'auto',
                        width:16, height:16, borderRadius:'50%', background:'var(--red-s)',
                        border:'1px solid rgba(224,85,85,.4)', color:'var(--red)',
                        fontSize:8, cursor:'pointer', fontWeight:900,
                        display:'none', alignItems:'center', justifyContent:'center', lineHeight:1 }}>
                      ✕
                    </button>
                  )}
                </div>

                {prevSame && (
                  <span style={{ fontSize:9, color:'var(--cream4)' }}>{relTime(c.created_at)}</span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Input */}
      {!error && (
        <div style={{ display:'flex', gap:7, alignItems:'flex-end', background:'rgba(40,34,24,1)',
          borderRadius:14, border:'1px solid rgba(255,248,230,.07)', padding:'7px 7px 7px 11px',
          transition:'border-color .15s' }}
          onFocusCapture={e => e.currentTarget.style.borderColor='var(--gold-rim)'}
          onBlurCapture={e  => e.currentTarget.style.borderColor='rgba(255,248,230,.07)'}>
          {/* Own avatar */}
          {currentUser && (() => {
            const [fg, bg] = getAvatarColor(currentUser.name||'');
            return (
              <div style={{ width:24, height:24, borderRadius:'50%', flexShrink:0, background:bg,
                border:'1.5px solid '+fg+'55', display:'flex', alignItems:'center', justifyContent:'center',
                fontSize:9, fontWeight:900, color:fg, alignSelf:'flex-end', marginBottom:1 }}>
                {(currentUser.name||'?').charAt(0).toUpperCase()}
              </div>
            );
          })()}

          <textarea ref={inputRef} rows={1}
            placeholder="Write a note… (Enter to send)"
            value={text} maxLength={1000}
            onChange={e => {
              setText(e.target.value);
              e.target.style.height = 'auto';
              e.target.style.height = Math.min(e.target.scrollHeight, 88) + 'px';
            }}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); post(); }
            }}
            style={{ flex:1, resize:'none', fontFamily:'inherit', outline:'none', background:'transparent',
              border:'none', color:'var(--cream)', fontSize:12, lineHeight:1.5,
              height:28, minHeight:28, maxHeight:88, overflow:'hidden' }} />

          <button onClick={post} disabled={posting || !text.trim()} title="Send"
            style={{ width:30, height:30, borderRadius:9, flexShrink:0, border:'none',
              background: text.trim() ? 'var(--gold)' : 'transparent',
              color: text.trim() ? '#1a0e00' : 'var(--cream4)',
              fontSize:14, fontWeight:900, cursor: text.trim()?'pointer':'default',
              display:'flex', alignItems:'center', justifyContent:'center',
              transition:'all .15s', transform: text.trim()?'scale(1)':'scale(.8)' }}>
            {posting ? '…' : '▲'}
          </button>
        </div>
      )}

      <style>{`
        div:hover > div .bubble-del { display:flex !important; }
      `}</style>

      {deleteId && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.85)',
          zIndex:9200, display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}>
          <div style={{ background:'var(--card2)', border:'1px solid rgba(224,85,85,.3)',
            borderRadius:16, padding:24, maxWidth:320, width:'100%', textAlign:'center' }}>
            <div style={{ fontSize:32, marginBottom:10 }}>🗑️</div>
            <div style={{ fontSize:14, fontWeight:800, color:'var(--cream)', marginBottom:6 }}>Delete note?</div>
            <div style={{ fontSize:11, color:'var(--cream4)', marginBottom:18 }}>This cannot be undone.</div>
            <div style={{ display:'flex', gap:8, justifyContent:'center' }}>
              <button className="btn btn-ghost" style={{ fontSize:12 }} onClick={() => setDeleteId(null)}>Cancel</button>
              <button className="btn btn-danger" style={{ fontSize:12 }} onClick={confirmRemove}>Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}