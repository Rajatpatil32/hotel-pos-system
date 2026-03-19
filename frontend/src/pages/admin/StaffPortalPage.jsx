import { useState, useEffect, useCallback } from 'react';
import { api } from '../../utils/api';
import { Spinner } from '../../components/shared';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';

const STATUS_CONFIG = {
  pending:     { label: 'Pending',     color: '#e0a030', bg: 'rgba(224,160,48,.10)',  icon: '⏳', next: 'in_progress', nextLabel: 'Start Task'    },
  in_progress: { label: 'In Progress', color: '#3B82F6', bg: 'rgba(59,130,246,.10)', icon: '🔄', next: 'completed',   nextLabel: 'Mark Complete' },
  completed:   { label: 'Completed',   color: '#059669', bg: 'rgba(5,150,105,.10)',  icon: '✅', next: null,          nextLabel: null             },
  cancelled:   { label: 'Cancelled',   color: '#6b7280', bg: 'rgba(107,114,128,.10)',icon: '🚫', next: null,          nextLabel: null             },
};

const PRIORITY_COLOR = {
  low:    '#6b7280',
  normal: '#3B82F6',
  high:   '#e0a030',
  urgent: '#DC2626',
};

const TASK_ICONS = {
  cleaning:    '🧹',
  maintenance: '🔧',
  inspection:  '🔍',
  laundry:     '👕',
  amenities:   '🛎️',
  other:       '📋',
};

export default function StaffPortalPage() {
  const toast      = useToast();
  const { user }   = useAuth();
  const [tasks,    setTasks]    = useState([]);
  const [loading,  setLoading]  = useState(true);
  const [filter,   setFilter]   = useState('active'); // 'active' | 'completed' | 'all'
  const [updating, setUpdating] = useState({}); // taskId → true

  const loadTasks = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.roomTasks();
      setTasks(r.data || []);
    } catch(e) {
      toast(e.message, 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadTasks(); }, [loadTasks]);

  // Auto-refresh every 30s
  useEffect(() => {
    const id = setInterval(loadTasks, 30000);
    return () => clearInterval(id);
  }, [loadTasks]);

  async function handleStatusUpdate(task, newStatus) {
    setUpdating(u => ({ ...u, [task.id]: true }));
    try {
      await api.updateRoomTask(task.id, { status: newStatus });
      toast(
        newStatus === 'completed'   ? `✅ Task completed!` :
        newStatus === 'in_progress' ? `🔄 Task started` : 'Status updated',
        'success'
      );
      loadTasks();
    } catch(e) {
      toast(e.message, 'error');
    } finally {
      setUpdating(u => ({ ...u, [task.id]: false }));
    }
  }

  const filteredTasks = tasks.filter(t => {
    if (filter === 'active')    return ['pending', 'in_progress'].includes(t.status);
    if (filter === 'completed') return t.status === 'completed';
    return true;
  });

  const pendingCount     = tasks.filter(t => t.status === 'pending').length;
  const inProgressCount  = tasks.filter(t => t.status === 'in_progress').length;
  const completedCount   = tasks.filter(t => t.status === 'completed').length;

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', padding: '0 0 40px' }}>

      {/* ── Welcome header ── */}
      <div style={{
        background: 'linear-gradient(135deg, #0057FF 0%, #1E3A6E 100%)',
        padding: '28px 20px 24px',
        marginBottom: 0,
      }}>
        <div style={{ maxWidth: 680, margin: '0 auto' }}>
          <div style={{ fontSize: 13, color: 'rgba(255,255,255,.65)', marginBottom: 4, fontWeight: 600 }}>
            Welcome back,
          </div>
          <div style={{ fontSize: 24, fontWeight: 800, color: '#fff', marginBottom: 2 }}>
            {user?.name} 👋
          </div>
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,.55)' }}>
            Here are your assigned tasks
          </div>
        </div>
      </div>

      {/* ── Stats strip ── */}
      <div style={{
        background: 'var(--surface)',
        borderBottom: '1px solid rgba(0,87,255,.06)',
        padding: '14px 20px',
        marginBottom: 20,
      }}>
        <div style={{
          maxWidth: 680, margin: '0 auto',
          display: 'flex', gap: 0,
          borderRadius: 10, overflow: 'hidden',
          border: '1px solid rgba(0,87,255,.10)',
        }}>
          {[
            { label: 'Pending',     count: pendingCount,    color: '#e0a030', bg: 'rgba(224,160,48,.08)',  icon: '⏳' },
            { label: 'In Progress', count: inProgressCount, color: '#3B82F6', bg: 'rgba(59,130,246,.08)', icon: '🔄' },
            { label: 'Completed',   count: completedCount,  color: '#059669', bg: 'rgba(5,150,105,.08)',  icon: '✅' },
          ].map((s, i) => (
            <div key={s.label} style={{
              flex: 1, padding: '12px 8px', textAlign: 'center',
              background: s.bg,
              borderRight: i < 2 ? '1px solid rgba(0,87,255,.08)' : 'none',
            }}>
              <div style={{ fontSize: 20, fontWeight: 800, color: s.color }}>{s.count}</div>
              <div style={{ fontSize: 10, color: 'var(--text3)', fontWeight: 600 }}>{s.icon} {s.label}</div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Filter tabs ── */}
      <div style={{ maxWidth: 680, margin: '0 auto 16px', padding: '0 16px' }}>
        <div style={{ display: 'flex', gap: 6 }}>
          {[
            { key: 'active',    label: `Active (${pendingCount + inProgressCount})` },
            { key: 'completed', label: `Done (${completedCount})` },
            { key: 'all',       label: `All (${tasks.length})` },
          ].map(f => (
            <button key={f.key} onClick={() => setFilter(f.key)} style={{
              padding: '7px 14px', borderRadius: 8, fontSize: 12, fontWeight: 700,
              cursor: 'pointer', fontFamily: 'inherit', border: 'none',
              background: filter === f.key ? '#0057FF'              : 'var(--surface)',
              color:      filter === f.key ? '#fff'                 : 'var(--text3)',
              boxShadow:  filter === f.key ? '0 2px 8px rgba(0,87,255,.25)' : '0 1px 4px rgba(0,0,0,.06)',
              transition: 'all .15s',
            }}>
              {f.label}
            </button>
          ))}
          <button onClick={loadTasks} title="Refresh" style={{
            marginLeft: 'auto', padding: '7px 12px', borderRadius: 8,
            background: 'var(--surface)', border: '1px solid rgba(0,87,255,.10)',
            color: 'var(--text3)', cursor: 'pointer', fontSize: 14, fontFamily: 'inherit',
          }}>↻</button>
        </div>
      </div>

      {/* ── Task list ── */}
      <div style={{ maxWidth: 680, margin: '0 auto', padding: '0 16px' }}>
        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 48 }}>
            <Spinner size={32} />
          </div>
        ) : filteredTasks.length === 0 ? (
          <div style={{
            textAlign: 'center', padding: '52px 20px',
            background: 'var(--surface)', borderRadius: 16,
            border: '1px dashed rgba(0,87,255,.12)',
          }}>
            <div style={{ fontSize: 44, marginBottom: 12 }}>
              {filter === 'completed' ? '🎉' : '📋'}
            </div>
            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)', marginBottom: 6 }}>
              {filter === 'completed' ? 'No completed tasks yet' : 'No tasks right now'}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text3)' }}>
              {filter === 'completed'
                ? 'Complete your pending tasks and they\'ll show up here.'
                : 'Your manager will assign tasks to you. Check back soon!'}
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {filteredTasks.map(task => <TaskCard key={task.id} task={task} onUpdate={handleStatusUpdate} isUpdating={!!updating[task.id]} />)}
          </div>
        )}
      </div>
    </div>
  );
}

function TaskCard({ task, onUpdate, isUpdating }) {
  const sc       = STATUS_CONFIG[task.status] || STATUS_CONFIG.pending;
  const taskIcon = TASK_ICONS[task.task_type] || '📋';
  const priColor = PRIORITY_COLOR[task.priority] || '#6b7280';
  const [expanded, setExpanded] = useState(false);

  const createdAt   = new Date(task.created_at);
  const timeAgo     = getTimeAgo(createdAt);
  const isOverdue   = task.status !== 'completed' && task.status !== 'cancelled' &&
                      task.priority === 'urgent' && (Date.now() - createdAt) > 2 * 3600 * 1000;

  return (
    <div style={{
      background: 'var(--surface)',
      borderRadius: 14,
      border: `1px solid ${isOverdue ? 'rgba(220,38,38,.25)' : 'rgba(0,87,255,.07)'}`,
      overflow: 'hidden',
      boxShadow: '0 2px 12px rgba(0,0,0,.05)',
      transition: 'box-shadow .15s',
    }}>
      {/* Priority stripe */}
      <div style={{ height: 3, background: priColor, opacity: .7 }} />

      <div style={{ padding: '14px 16px' }}>
        {/* Header row */}
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 10 }}>
          {/* Task type icon */}
          <div style={{
            width: 40, height: 40, borderRadius: 10, flexShrink: 0,
            background: sc.bg, display: 'flex', alignItems: 'center',
            justifyContent: 'center', fontSize: 20,
          }}>
            {taskIcon}
          </div>

          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text)', marginBottom: 3,
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {task.title}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              {/* Room badge */}
              {task.room_number && (
                <span style={{
                  fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 6,
                  background: 'rgba(0,87,255,.08)', color: 'var(--blue-ult)',
                }}>
                  🏨 Room {task.room_number}
                </span>
              )}
              {/* Priority badge */}
              <span style={{
                fontSize: 10, fontWeight: 800, padding: '2px 7px', borderRadius: 99,
                background: `${priColor}18`, color: priColor,
                textTransform: 'uppercase', letterSpacing: .4,
              }}>
                {task.priority}
              </span>
              {/* Time */}
              <span style={{ fontSize: 10, color: 'var(--text3)' }}>{timeAgo}</span>
            </div>
          </div>

          {/* Status pill */}
          <div style={{
            fontSize: 10, fontWeight: 800, padding: '4px 10px', borderRadius: 99,
            background: sc.bg, color: sc.color, flexShrink: 0,
            textTransform: 'uppercase', letterSpacing: .4, border: `1px solid ${sc.color}30`,
          }}>
            {sc.icon} {sc.label}
          </div>
        </div>

        {/* Description (expandable) */}
        {task.description && (
          <div style={{ marginBottom: 12 }}>
            <div style={{
              fontSize: 12, color: 'var(--text2)', lineHeight: 1.6,
              overflow: 'hidden',
              maxHeight: expanded ? 'none' : '2.4em',
              display: '-webkit-box', WebkitLineClamp: expanded ? 'unset' : 2,
              WebkitBoxOrient: 'vertical',
            }}>
              {task.description}
            </div>
            {task.description.length > 80 && (
              <button onClick={() => setExpanded(e => !e)} style={{
                background: 'none', border: 'none', color: 'var(--blue)',
                fontSize: 11, cursor: 'pointer', fontFamily: 'inherit',
                padding: 0, marginTop: 2,
              }}>
                {expanded ? 'Show less' : 'Show more'}
              </button>
            )}
          </div>
        )}

        {/* Timestamps */}
        {(task.started_at || task.completed_at) && (
          <div style={{
            display: 'flex', gap: 12, marginBottom: 12,
            padding: '8px 10px', background: 'var(--surface2)', borderRadius: 8,
            fontSize: 11, color: 'var(--text3)',
          }}>
            {task.started_at && (
              <span>▶ Started: {new Date(task.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
            )}
            {task.completed_at && (
              <span>✅ Done: {new Date(task.completed_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
            )}
          </div>
        )}

        {/* Action button */}
        {sc.next && (
          <button
            onClick={() => onUpdate(task, sc.next)}
            disabled={isUpdating}
            style={{
              width: '100%', padding: '11px 16px', borderRadius: 10,
              border: 'none', cursor: isUpdating ? 'wait' : 'pointer',
              fontFamily: 'inherit', fontWeight: 800, fontSize: 13,
              transition: 'all .15s',
              background: sc.next === 'completed'
                ? 'linear-gradient(135deg, #059669, #047857)'
                : 'linear-gradient(135deg, #3B82F6, #2563EB)',
              color: '#fff',
              opacity: isUpdating ? .6 : 1,
              boxShadow: isUpdating ? 'none' : sc.next === 'completed'
                ? '0 4px 14px rgba(5,150,105,.35)'
                : '0 4px 14px rgba(59,130,246,.35)',
            }}
          >
            {isUpdating ? (
              <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                <Spinner size={14} color="#fff" /> Updating…
              </span>
            ) : (
              `${sc.next === 'completed' ? '✅' : '▶'} ${sc.nextLabel}`
            )}
          </button>
        )}

        {task.status === 'completed' && (
          <div style={{
            textAlign: 'center', padding: '8px', fontSize: 12,
            color: '#059669', fontWeight: 700,
          }}>
            ✅ Great work! Task completed.
          </div>
        )}
      </div>
    </div>
  );
}

function getTimeAgo(date) {
  const diff = Date.now() - date;
  const mins = Math.floor(diff / 60000);
  if (mins < 1)  return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24)  return `${hrs}h ago`;
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}