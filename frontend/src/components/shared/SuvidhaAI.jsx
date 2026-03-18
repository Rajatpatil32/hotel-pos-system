import { useState, useRef, useEffect, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api } from '../../utils/api';

/* ─── Role gate ─────────────────────────────────────────────── */
const ALLOWED_ROLES = ['admin', 'manager'];

/* ─── Quick-start chips ─────────────────────────────────────── */
const CHIPS = [
  "Today's revenue summary",
  "Top 5 selling items this month",
  "Rooms with pending dues",
  "Active pending orders",
  "Low stock items",
  "GST collected this month",
  "Payment mode breakdown today",
  "Compare today vs yesterday",
  "Busiest hour today",
  "Category wise sales today",
  "Staff performance today",
  "Average order value this week",
];

const WELCOME = `Hi! I'm **Suvidha AI** 👋

Ask me anything about your hotel in plain English:

• *"What was our revenue today?"*
• *"Which rooms have pending dues?"*
• *"Top selling items this month"*
• *"Show active pending orders"*
• *"Low stock items"*

Type **help** to see everything I can do!`;

/* ─── Markdown-lite renderer ─────────────────────────────────── */
function renderContent(content) {
  return content.split('\n').map((line, i) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g).map((p, j) =>
      p.startsWith('**') && p.endsWith('**')
        ? <strong key={j} style={{ color: 'var(--blue-ult, #5B9BFF)' }}>{p.slice(2, -2)}</strong>
        : p.replace(/\*([^*]+)\*/g, '$1')
    );
    if (line.startsWith('• ') || line.startsWith('* ') || line.startsWith('- ')) {
      return (
        <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 3 }}>
          <span style={{ color: 'var(--blue-ult, #5B9BFF)', flexShrink: 0 }}>•</span>
          <span>{parts.map((p, j) => typeof p === 'string' ? p.replace(/^[•*\-]\s*/, '') : p)}</span>
        </div>
      );
    }
    if (line === '') return <div key={i} style={{ height: 5 }} />;
    return <div key={i} style={{ marginBottom: 2 }}>{parts}</div>;
  });
}

/* ─── Main Component ─────────────────────────────────────────── */
export default function SuvidhaAI() {
  const { user } = useAuth();
  const toast = useToast();

  /* Role guard */
  if (!user || !ALLOWED_ROLES.includes(user.role)) return null;

  return <SuvidhaAIInner user={user} toast={toast} />;
}

function SuvidhaAIInner({ user, toast }) {
  const [open, setOpen]       = useState(false);
  const [minimized, setMin]   = useState(false);
  const [messages, setMsgs]   = useState([
    { role: 'assistant', content: WELCOME, ts: new Date() }
  ]);
  const [input, setInput]     = useState('');
  const [loading, setLoading] = useState(false);
  const [unread, setUnread]   = useState(0);
  const [shake, setShake]     = useState(false);

  const bottomRef  = useRef(null);
  const inputRef   = useRef(null);
  const chatRef    = useRef(null);

  /* Auto-scroll on new message */
  useEffect(() => {
    if (open && !minimized) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, open, minimized]);

  /* Focus input when opened */
  useEffect(() => {
    if (open && !minimized) {
      setTimeout(() => inputRef.current?.focus(), 300);
      setUnread(0);
    }
  }, [open, minimized]);

  /* Shake button when new AI message arrives while closed */
  useEffect(() => {
    if (!open && messages.length > 1 && messages[messages.length - 1].role === 'assistant') {
      setUnread(u => u + 1);
      setShake(true);
      setTimeout(() => setShake(false), 800);
    }
  }, [messages]);

  /* Close on Escape */
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape' && open) setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const send = useCallback(async (text) => {
    const trimmed = (text || input).trim();
    if (!trimmed || loading) return;

    setMsgs(prev => [...prev, { role: 'user', content: trimmed, ts: new Date() }]);
    setInput('');
    setLoading(true);

    try {
      const r = await api.rptAiChat({
        message: trimmed,
        history: messages.slice(-8).map(m => ({ role: m.role, content: m.content })),
      });
      setMsgs(prev => [...prev, {
        role: 'assistant',
        content: r.data?.reply || 'Sorry, I could not get a response.',
        ts: new Date(),
      }]);
    } catch (e) {
      setMsgs(prev => [...prev, {
        role: 'assistant',
        content: `⚠️ ${e.message || 'Something went wrong. Please try again.'}`,
        ts: new Date(),
      }]);
    } finally {
      setLoading(false);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [input, loading, messages]);

  const handleChip = (chip) => {
    setInput(chip);
    setTimeout(() => send(chip), 50);
  };

  const clearChat = () => setMsgs([{
    role: 'assistant',
    content: 'Chat cleared! What would you like to know? 📊',
    ts: new Date(),
  }]);

  const toggleOpen = () => {
    setOpen(o => !o);
    setMin(false);
    if (!open) setUnread(0);
  };

  /* ── Styles ── */
  const S = {
    /* Floating button */
    fab: {
      position: 'fixed',
      bottom: 24,
      right: 24,
      width: 56,
      height: 56,
      borderRadius: '50%',
      background: 'linear-gradient(135deg,#7C3AED,#0057FF)',
      border: 'none',
      cursor: 'pointer',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      boxShadow: '0 4px 20px rgba(124,58,237,.45)',
      zIndex: 9400,
      transition: 'transform .2s cubic-bezier(.34,1.56,.64,1), box-shadow .2s',
      animation: shake ? 'suvidha-shake .6s ease' : 'none',
    },
    fabIcon: {
      fontSize: 24,
      lineHeight: 1,
      transition: 'transform .3s',
      transform: open ? 'rotate(90deg) scale(0.85)' : 'rotate(0) scale(1)',
    },
    /* Unread badge */
    badge: {
      position: 'absolute',
      top: -4,
      right: -4,
      minWidth: 20,
      height: 20,
      borderRadius: 10,
      background: '#DC2626',
      color: '#fff',
      fontSize: 10,
      fontWeight: 900,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '0 4px',
      border: '2px solid #fff',
      animation: 'suvidha-pop .3s ease',
    },
    /* Chat window */
    window: {
      position: 'fixed',
      bottom: 92,
      right: 24,
      width: 'min(420px, calc(100vw - 32px))',
      height: minimized ? 56 : 'min(600px, calc(100vh - 120px))',
      background: 'var(--surface, #fff)',
      border: '1px solid rgba(124,58,237,.2)',
      borderRadius: 20,
      boxShadow: '0 24px 64px rgba(0,0,0,.18), 0 0 0 1px rgba(124,58,237,.12)',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
      zIndex: 9399,
      transformOrigin: 'bottom right',
      animation: 'suvidha-slide-in .28s cubic-bezier(.22,1,.36,1)',
    },
    /* Header */
    header: {
      background: 'linear-gradient(135deg,#7C3AED 0%,#0057FF 100%)',
      padding: '12px 14px',
      display: 'flex',
      alignItems: 'center',
      gap: 10,
      flexShrink: 0,
      cursor: 'pointer',
      userSelect: 'none',
    },
    /* Avatar */
    avatar: {
      width: 34,
      height: 34,
      borderRadius: 10,
      background: 'rgba(255,255,255,.2)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      fontSize: 18,
      flexShrink: 0,
      border: '1px solid rgba(255,255,255,.25)',
    },
    /* Messages area */
    msgs: {
      flex: 1,
      overflowY: 'auto',
      padding: '14px 14px 0',
      display: 'flex',
      flexDirection: 'column',
      gap: 10,
    },
    /* Input area */
    inputWrap: {
      padding: '10px 12px 12px',
      borderTop: '1px solid rgba(124,58,237,.1)',
      flexShrink: 0,
      background: 'var(--surface, #fff)',
    },
  };

  return (
    <>
      {/* ── CSS animations ── */}
      <style>{`
        @keyframes suvidha-slide-in {
          from { opacity:0; transform:scale(.92) translateY(12px); }
          to   { opacity:1; transform:scale(1) translateY(0); }
        }
        @keyframes suvidha-shake {
          0%,100% { transform:translateX(0); }
          20%      { transform:translateX(-5px) rotate(-3deg); }
          40%      { transform:translateX(5px) rotate(3deg); }
          60%      { transform:translateX(-4px) rotate(-2deg); }
          80%      { transform:translateX(4px) rotate(2deg); }
        }
        @keyframes suvidha-pop {
          0%   { transform:scale(0); }
          70%  { transform:scale(1.2); }
          100% { transform:scale(1); }
        }
        @keyframes suvidha-bounce {
          0%,80%,100% { transform:translateY(0); }
          40%          { transform:translateY(-5px); }
        }
        @keyframes suvidha-pulse {
          0%,100% { box-shadow:0 4px 20px rgba(124,58,237,.45); }
          50%      { box-shadow:0 4px 28px rgba(124,58,237,.7), 0 0 0 8px rgba(124,58,237,.08); }
        }
        .suvidha-fab:hover {
          transform: scale(1.08) !important;
          box-shadow: 0 6px 28px rgba(124,58,237,.6) !important;
        }
        .suvidha-fab:active { transform: scale(.96) !important; }
        .suvidha-chip:hover {
          background: rgba(124,58,237,.12) !important;
          border-color: rgba(124,58,237,.35) !important;
        }
        .suvidha-send:not(:disabled):hover {
          background: linear-gradient(135deg,#6D28D9,#003FBF) !important;
          transform: scale(1.05);
        }
        .suvidha-msg-wrap { scrollbar-width: thin; scrollbar-color: rgba(124,58,237,.2) transparent; }
        .suvidha-msg-wrap::-webkit-scrollbar { width: 4px; }
        .suvidha-msg-wrap::-webkit-scrollbar-thumb { background: rgba(124,58,237,.2); border-radius: 99px; }
        .suvidha-hdr-btn:hover { background: rgba(255,255,255,.2) !important; }
        @media(max-width:768px) {
          /* Push FAB above mobile bottom nav (60px) */
          .suvidha-fab-btn { bottom:80px !important; right:16px !important; }
          .suvidha-window  { bottom:148px !important; right:12px !important; width:calc(100vw - 24px) !important; height:min(520px, calc(100vh - 200px)) !important; }
        }
        @media(max-width:480px) {
          .suvidha-fab-btn { bottom:80px !important; right:12px !important; }
          .suvidha-window  { bottom:148px !important; right:8px !important; width:calc(100vw - 16px) !important; }
        }
      `}</style>

      {/* ── FAB button ── */}
      <button
        className="suvidha-fab-btn"
        onClick={toggleOpen}
        title="Suvidha AI - Hotel Assistant"
        style={{
          ...S.fab,
          animation: (!open && unread === 0) ? 'suvidha-pulse 3s ease infinite' : S.fab.animation,
        }}
      >
        <span style={S.fabIcon}>{open ? '✕' : '🤖'}</span>
        {!open && unread > 0 && (
          <span style={S.badge}>{unread > 9 ? '9+' : unread}</span>
        )}
      </button>

      {/* ── Chat window ── */}
      {open && (
        <div className="suvidha-window" style={S.window} ref={chatRef}>

          {/* Header */}
          <div style={S.header} onClick={() => setMin(m => !m)}>
            <div style={S.avatar}>🤖</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#fff', fontFamily: 'Space Grotesk, sans-serif', lineHeight: 1.2 }}>
                Suvidha AI
              </div>
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,.7)', marginTop: 1, display: 'flex', alignItems: 'center', gap: 4 }}>
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#4ADE80', display: 'inline-block', flexShrink: 0 }} />
                Hotel AI Assistant · {user.role}
              </div>
            </div>
            {/* Header buttons */}
            <button className="suvidha-hdr-btn" onClick={e => { e.stopPropagation(); clearChat(); }}
              style={{ background: 'rgba(255,255,255,.12)', border: '1px solid rgba(255,255,255,.2)', borderRadius: 7, width: 28, height: 28, cursor: 'pointer', fontSize: 12, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
              title="Clear chat">🗑</button>
            <button className="suvidha-hdr-btn" onClick={e => { e.stopPropagation(); setMin(m => !m); }}
              style={{ background: 'rgba(255,255,255,.12)', border: '1px solid rgba(255,255,255,.2)', borderRadius: 7, width: 28, height: 28, cursor: 'pointer', fontSize: 14, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
              title={minimized ? 'Expand' : 'Minimise'}>
              {minimized ? '▲' : '▼'}
            </button>
            <button className="suvidha-hdr-btn" onClick={e => { e.stopPropagation(); setOpen(false); }}
              style={{ background: 'rgba(255,255,255,.12)', border: '1px solid rgba(255,255,255,.2)', borderRadius: 7, width: 28, height: 28, cursor: 'pointer', fontSize: 13, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
              title="Close">✕</button>
          </div>

          {/* Body — hidden when minimised */}
          {!minimized && (
            <>
              {/* Messages */}
              <div className="suvidha-msg-wrap" style={S.msgs}>
                {messages.map((msg, idx) => (
                  <div key={idx} style={{
                    display: 'flex',
                    gap: 8,
                    flexDirection: msg.role === 'user' ? 'row-reverse' : 'row',
                    alignItems: 'flex-end',
                  }}>
                    <div style={{
                      width: 28, height: 28, borderRadius: 8, flexShrink: 0,
                      background: msg.role === 'user'
                        ? 'linear-gradient(135deg,#0057FF,#003FBF)'
                        : 'linear-gradient(135deg,#7C3AED,#4F46E5)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13,
                    }}>
                      {msg.role === 'user' ? '👤' : '🤖'}
                    </div>
                    <div style={{
                      maxWidth: '78%',
                      background: msg.role === 'user'
                        ? 'linear-gradient(135deg,#0057FF,#003FBF)'
                        : 'var(--surface2, #F8FAFF)',
                      border: msg.role === 'user' ? 'none' : '1px solid rgba(0,87,255,.08)',
                      borderRadius: msg.role === 'user' ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                      padding: '10px 12px',
                      color: msg.role === 'user' ? '#fff' : 'var(--text, #0A1225)',
                      fontSize: 12.5,
                      lineHeight: 1.65,
                      boxShadow: msg.role === 'user'
                        ? '0 3px 12px rgba(0,87,255,.25)'
                        : '0 1px 6px rgba(0,0,0,.06)',
                    }}>
                      {msg.role === 'assistant' ? renderContent(msg.content) : msg.content}
                      <div style={{
                        fontSize: 9, marginTop: 4, opacity: .5, textAlign: 'right',
                        color: msg.role === 'user' ? 'rgba(255,255,255,.7)' : 'var(--text3)',
                      }}>
                        {msg.ts.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                  </div>
                ))}

                {/* Typing indicator */}
                {loading && (
                  <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                    <div style={{
                      width: 28, height: 28, borderRadius: 8, flexShrink: 0,
                      background: 'linear-gradient(135deg,#7C3AED,#4F46E5)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13,
                    }}>🤖</div>
                    <div style={{
                      background: 'var(--surface2, #F8FAFF)',
                      border: '1px solid rgba(0,87,255,.08)',
                      borderRadius: '14px 14px 14px 4px',
                      padding: '12px 16px',
                      display: 'flex', gap: 4, alignItems: 'center',
                    }}>
                      {[0, 1, 2].map(i => (
                        <div key={i} style={{
                          width: 6, height: 6, borderRadius: '50%',
                          background: '#7C3AED', opacity: .7,
                          animation: `suvidha-bounce 1.2s ease ${i * 0.2}s infinite`,
                        }} />
                      ))}
                    </div>
                  </div>
                )}
                <div ref={bottomRef} style={{ height: 4 }} />
              </div>

              {/* Quick chips — only at the start */}
              {messages.length <= 1 && (
                <div style={{ padding: '8px 12px 0', display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  {CHIPS.slice(0, 6).map(chip => (
                    <button key={chip} className="suvidha-chip"
                      onClick={() => handleChip(chip)}
                      style={{
                        padding: '4px 10px', borderRadius: 99, fontSize: 10.5, fontWeight: 600,
                        background: 'var(--surface2, #F8FAFF)',
                        border: '1px solid rgba(124,58,237,.18)',
                        color: '#7C3AED', cursor: 'pointer', fontFamily: 'inherit',
                        transition: 'all .12s', whiteSpace: 'nowrap',
                      }}>
                      {chip}
                    </button>
                  ))}
                </div>
              )}

              {/* Input */}
              <div style={S.inputWrap}>
                <div style={{
                  display: 'flex', gap: 8, alignItems: 'flex-end',
                  background: 'var(--surface2, #F8FAFF)',
                  border: '1.5px solid rgba(124,58,237,.2)',
                  borderRadius: 12, padding: '8px 10px',
                  transition: 'border-color .15s, box-shadow .15s',
                }}
                  onFocusCapture={e => { e.currentTarget.style.borderColor = 'rgba(124,58,237,.5)'; e.currentTarget.style.boxShadow = '0 0 0 3px rgba(124,58,237,.1)'; }}
                  onBlurCapture={e => { e.currentTarget.style.borderColor = 'rgba(124,58,237,.2)'; e.currentTarget.style.boxShadow = 'none'; }}
                >
                  <textarea
                    ref={inputRef}
                    value={input}
                    onChange={e => setInput(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
                    }}
                    placeholder="Ask anything about your hotel…"
                    rows={1}
                    style={{
                      flex: 1, background: 'transparent', border: 'none', outline: 'none',
                      color: 'var(--text, #0A1225)', fontSize: 12.5, fontFamily: 'inherit',
                      resize: 'none', lineHeight: 1.5, maxHeight: 80, overflowY: 'auto',
                    }}
                    onInput={e => {
                      e.target.style.height = 'auto';
                      e.target.style.height = Math.min(e.target.scrollHeight, 80) + 'px';
                    }}
                  />
                  <button className="suvidha-send"
                    onClick={() => send()}
                    disabled={loading || !input.trim()}
                    style={{
                      width: 34, height: 34, borderRadius: 9, border: 'none', flexShrink: 0,
                      background: loading || !input.trim()
                        ? 'rgba(124,58,237,.12)'
                        : 'linear-gradient(135deg,#7C3AED,#0057FF)',
                      color: loading || !input.trim() ? '#7C3AED' : '#fff',
                      cursor: loading || !input.trim() ? 'not-allowed' : 'pointer',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: 15, transition: 'all .15s',
                    }}>
                    {loading ? '⏳' : '▲'}
                  </button>
                </div>
                <div style={{ fontSize: 9.5, color: 'var(--text4, #7B8BB5)', textAlign: 'center', marginTop: 5, letterSpacing: .3 }}>
                  Enter to send · Shift+Enter new line · Esc to close
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}