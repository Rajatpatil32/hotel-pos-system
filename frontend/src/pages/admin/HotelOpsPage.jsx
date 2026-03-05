import { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../../utils/api';
import { Spinner } from '../../components/shared';

/* ── helpers ─────────────────────────────────────────────── */
const today = () => new Date().toISOString().slice(0, 10);
const weekAgo = () => new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
const monthAgo = () => new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
const fmt = (v) => v ?? '—';
const fmtDate = (v) => v ? new Date(v).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' }) : '—';
const fmtDT = (v) => v ? new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
const fmtAmt = (v) => v != null ? `₹${parseFloat(v).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '—';

/* ── CSV Export ──────────────────────────────────────────── */
function exportCSV(rows, filename) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const csv = [
    headers.join(','),
    ...rows.map(row => headers.map(h => {
      const val = String(row[h] ?? '').replace(/"/g, '""');
      return val.includes(',') || val.includes('\n') ? `"${val}"` : val;
    }).join(',')),
  ].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

/* ── Status badge ────────────────────────────────────────── */
const STATUS_COLORS = {
  occupied: '#e0a030', vacant: '#4caf82', maintenance: '#e05555', cleaning: '#5b9cf6',
  pending: '#e0a030', paid: '#4caf82', refunded: '#5b9cf6', cancelled: '#e05555',
  completed: '#4caf82', 'in_progress': '#5b9cf6', open: '#e05555', resolved: '#4caf82',
  new: '#c9933a', preparing: '#e0a030', ready: '#5b9cf6', delivered: '#4caf82',
  low: '#4caf82', normal: '#5b9cf6', high: '#e0a030', urgent: '#e05555',
  cash: '#4caf82', card: '#5b9cf6', upi: '#c9933a', room_charge: '#a89070',
  'checked-in': '#4caf82', 'checked-out': '#a89070', booked: '#5b9cf6',
};
function Badge({ v }) {
  const color = STATUS_COLORS[String(v).toLowerCase().replace(/ /g,'_')] || '#a89070';
  return (
    <span style={{
      display: 'inline-block', padding: '2px 8px', borderRadius: 99,
      fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: .5,
      background: color + '22', color, border: `1px solid ${color}44`,
      whiteSpace: 'nowrap',
    }}>{v || '—'}</span>
  );
}

/* ── Date Range Picker ───────────────────────────────────── */
function DateRange({ from, to, onChange }) {
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
      {[
        { label: 'Today', f: today(), t: today() },
        { label: '7 Days', f: weekAgo(), t: today() },
        { label: '30 Days', f: monthAgo(), t: today() },
      ].map(p => (
        <button key={p.label} onClick={() => onChange(p.f, p.t)}
          className={`btn btn-sm ${from === p.f && to === p.t ? 'btn-primary' : 'btn-ghost'}`}
          style={{ fontSize: 11 }}>{p.label}</button>
      ))}
      <input type="date" value={from} onChange={e => onChange(e.target.value, to)}
        style={inputStyle} max={today()} />
      <span style={{ color: 'var(--cream4)', fontSize: 12 }}>→</span>
      <input type="date" value={to} onChange={e => onChange(from, e.target.value)}
        style={inputStyle} max={today()} />
    </div>
  );
}

const inputStyle = {
  background: 'var(--card3)', border: '1px solid rgba(255,248,230,.1)',
  borderRadius: 7, padding: '5px 10px', color: 'var(--cream)', fontSize: 12,
};

/* ── Search + Sort + Paginate Table ──────────────────────── */
function OpsTable({ columns, data, loading, filename, searchKeys = [] }) {
  const [search, setSearch] = useState('');
  const [sortCol, setSortCol] = useState(null);
  const [sortDir, setSortDir] = useState('asc');
  const [page, setPage] = useState(1);
  const PER_PAGE = 25;

  const filtered = data.filter(row => {
    if (!search) return true;
    const q = search.toLowerCase();
    return searchKeys.some(k => String(row[k] ?? '').toLowerCase().includes(q));
  });

  const sorted = sortCol
    ? [...filtered].sort((a, b) => {
      const av = a[sortCol] ?? '', bv = b[sortCol] ?? '';
      const cmp = String(av).localeCompare(String(bv), undefined, { numeric: true });
      return sortDir === 'asc' ? cmp : -cmp;
    })
    : filtered;

  const totalPages = Math.max(1, Math.ceil(sorted.length / PER_PAGE));
  const pg = Math.min(page, totalPages);
  const visible = sorted.slice((pg - 1) * PER_PAGE, pg * PER_PAGE);

  const handleSort = (col) => {
    if (sortCol === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortCol(col); setSortDir('asc'); }
    setPage(1);
  };

  useEffect(() => { setPage(1); }, [search, data]);

  const exportRows = sorted.map(row => {
    const out = {};
    columns.forEach(c => { out[c.label] = c.raw ? c.raw(row) : (row[c.key] ?? ''); });
    return out;
  });

  return (
    <div>
      {/* Toolbar */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <input placeholder="🔍 Search…" value={search} onChange={e => setSearch(e.target.value)}
          style={{ ...inputStyle, flex: 1, minWidth: 180, maxWidth: 280 }} />
        <span style={{ fontSize: 12, color: 'var(--cream4)', marginLeft: 'auto' }}>
          {filtered.length} row{filtered.length !== 1 ? 's' : ''}
        </span>
        <button className="btn btn-ghost btn-sm" onClick={() => exportCSV(exportRows, filename)}
          style={{ fontSize: 11, color: 'var(--green)' }}>
          ⬇ Export CSV
        </button>
      </div>

      {/* Table */}
      <div style={{ overflowX: 'auto', borderRadius: 10, border: '1px solid rgba(255,248,230,.07)' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr style={{ background: 'rgba(201,147,58,.08)', position: 'sticky', top: 0, zIndex: 2 }}>
              {columns.map(c => (
                <th key={c.key} onClick={() => handleSort(c.key)}
                  style={{
                    padding: '9px 12px', textAlign: 'left', fontWeight: 700, fontSize: 10,
                    textTransform: 'uppercase', letterSpacing: .8, color: 'var(--gold)',
                    whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none',
                    borderBottom: '1px solid rgba(201,147,58,.15)',
                  }}>
                  {c.label}
                  {sortCol === c.key && <span style={{ marginLeft: 4 }}>{sortDir === 'asc' ? '↑' : '↓'}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={columns.length} style={{ padding: 40, textAlign: 'center' }}>
                <Spinner />
              </td></tr>
            ) : visible.length === 0 ? (
              <tr><td colSpan={columns.length} style={{ padding: 40, textAlign: 'center', color: 'var(--cream4)', fontSize: 13 }}>
                No data for this period
              </td></tr>
            ) : visible.map((row, i) => (
              <tr key={i} style={{
                background: i % 2 === 0 ? 'transparent' : 'rgba(255,248,230,.02)',
                borderBottom: '1px solid rgba(255,248,230,.04)',
                transition: 'background .1s',
              }}
                onMouseEnter={e => e.currentTarget.style.background = 'rgba(201,147,58,.06)'}
                onMouseLeave={e => e.currentTarget.style.background = i % 2 === 0 ? 'transparent' : 'rgba(255,248,230,.02)'}>
                {columns.map(c => (
                  <td key={c.key} style={{ padding: '8px 12px', color: 'var(--cream2)', whiteSpace: c.wrap ? 'normal' : 'nowrap' }}>
                    {c.render ? c.render(row) : fmt(row[c.key])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div style={{ display: 'flex', justifyContent: 'center', gap: 4, marginTop: 12 }}>
          <button className="btn btn-ghost btn-sm" onClick={() => setPage(1)} disabled={pg === 1}>«</button>
          <button className="btn btn-ghost btn-sm" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={pg === 1}>‹</button>
          <span style={{ fontSize: 12, padding: '5px 10px', color: 'var(--cream3)' }}>
            Page {pg} / {totalPages}
          </span>
          <button className="btn btn-ghost btn-sm" onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={pg === totalPages}>›</button>
          <button className="btn btn-ghost btn-sm" onClick={() => setPage(totalPages)} disabled={pg === totalPages}>»</button>
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────────────────────────────────────
   TABLE 1 — Room Occupancy
───────────────────────────────────────────────────────── */
function RoomOccupancyTable() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [from, setFrom] = useState(weekAgo());
  const [to, setTo] = useState(today());

  const load = useCallback(async () => {
    setLoading(true);
    try { const r = await api.opsRoomOccupancy({ date_from: from, date_to: to }); setData(r.data || []); }
    catch { setData([]); } finally { setLoading(false); }
  }, [from, to]);

  useEffect(() => { load(); }, [load]);

  const columns = [
    { key: 'updated_at',   label: 'Date',         render: r => fmtDate(r.updated_at), raw: r => fmtDate(r.updated_at) },
    { key: 'room_number',  label: 'Room No.' },
    { key: 'room_type',    label: 'Room Type',    render: r => <span style={{ textTransform: 'capitalize' }}>{r.room_type || '—'}</span> },
    { key: 'floor',        label: 'Floor',        render: r => r.floor ? `Floor ${r.floor}` : '—' },
    { key: 'guest_name',   label: 'Guest Name',   render: r => <span style={{ color: 'var(--cream)', fontWeight: 600 }}>{r.guest_name || '—'}</span> },
    { key: 'guest_phone',  label: 'Phone' },
    { key: 'check_in_date', label: 'Check-In',    render: r => fmtDate(r.check_in_date) },
    { key: 'check_out_date',label: 'Check-Out',   render: r => fmtDate(r.check_out_date) },
    { key: 'status',       label: 'Room Status',  render: r => <Badge v={r.status} /> },
    { key: 'assigned_staff_name', label: 'Staff', render: r => r.assigned_staff_name ? <span style={{ color: 'var(--blue)' }}>👷 {r.assigned_staff_name}</span> : '—' },
    { key: 'notes',        label: 'Notes',        wrap: true, render: r => <span style={{ color: 'var(--cream4)', fontSize: 11 }}>{r.notes || '—'}</span> },
  ];

  return (
    <div>
      <div style={{ marginBottom: 12 }}>
        <DateRange from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />
      </div>
      <OpsTable columns={columns} data={data} loading={loading}
        filename={`room-occupancy-${from}-${to}.csv`}
        searchKeys={['room_number', 'guest_name', 'guest_phone', 'room_type']} />
    </div>
  );
}

/* ─────────────────────────────────────────────────────────
   TABLE 2 — Room Service Orders
───────────────────────────────────────────────────────── */
function RoomServiceTable() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [from, setFrom] = useState(weekAgo());
  const [to, setTo] = useState(today());

  const load = useCallback(async () => {
    setLoading(true);
    try { const r = await api.opsRoomService({ date_from: from, date_to: to }); setData(r.data || []); }
    catch { setData([]); } finally { setLoading(false); }
  }, [from, to]);

  useEffect(() => { load(); }, [load]);

  const columns = [
    { key: 'created_at',   label: 'Date/Time',    render: r => fmtDT(r.created_at) },
    { key: 'order_number', label: 'Order ID',     render: r => <code style={{ color: 'var(--gold)', fontSize: 11 }}>{r.order_number}</code> },
    { key: 'room_number',  label: 'Room No.' },
    { key: 'guest_name',   label: 'Guest Name',   render: r => <span style={{ fontWeight: 600 }}>{r.guest_name || '—'}</span> },
    { key: 'items',        label: 'Items',        wrap: true, render: r => {
      const items = typeof r.items === 'string' ? JSON.parse(r.items) : (r.items || []);
      const valid = items.filter(i => i.name);
      if (!valid.length) return '—';
      return <span style={{ color: 'var(--cream3)', fontSize: 11 }}>{valid.map(i => `${i.name} ×${i.qty}`).join(', ')}</span>;
    }},
    { key: 'total_amount', label: 'Total',        render: r => <span style={{ color: 'var(--green)', fontWeight: 700 }}>{fmtAmt(r.total_amount)}</span> },
    { key: 'status',       label: 'Order Status', render: r => <Badge v={r.status} /> },
    { key: 'payment_status', label: 'Payment',    render: r => <Badge v={r.payment_status} /> },
    { key: 'assigned_staff_name', label: 'Staff', render: r => r.assigned_staff_name ? `👷 ${r.assigned_staff_name}` : '—' },
    { key: 'notes',        label: 'Notes',        wrap: true, render: r => <span style={{ color: 'var(--cream4)', fontSize: 11 }}>{r.notes || '—'}</span> },
  ];

  return (
    <div>
      <div style={{ marginBottom: 12 }}>
        <DateRange from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />
      </div>
      <OpsTable columns={columns} data={data} loading={loading}
        filename={`room-service-${from}-${to}.csv`}
        searchKeys={['order_number', 'room_number', 'guest_name']} />
    </div>
  );
}

/* ─────────────────────────────────────────────────────────
   TABLE 3 — Payments
───────────────────────────────────────────────────────── */
function PaymentsTable() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [from, setFrom] = useState(weekAgo());
  const [to, setTo] = useState(today());
  const [modeFilter, setModeFilter] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const p = { date_from: from, date_to: to };
      if (modeFilter) p.payment_mode = modeFilter;
      const r = await api.opsPayments(p);
      setData(r.data || []);
    } catch { setData([]); } finally { setLoading(false); }
  }, [from, to, modeFilter]);

  useEffect(() => { load(); }, [load]);

  const total = data.reduce((s, r) => s + parseFloat(r.amount || 0), 0);

  const columns = [
    { key: 'paid_at',      label: 'Date/Time',      render: r => fmtDT(r.paid_at) },
    { key: 'id',           label: 'Payment ID',     render: r => <code style={{ fontSize: 10, color: 'var(--cream4)' }}>{String(r.id).slice(0,8)}…</code> },
    { key: 'guest_name',   label: 'Guest Name',     render: r => <span style={{ fontWeight: 600 }}>{r.guest_name || '—'}</span> },
    { key: 'room_number',  label: 'Room',           render: r => r.room_number || (r.table_number ? `Tbl ${r.table_number}` : '—') },
    { key: 'order_number', label: 'Reference',      render: r => <code style={{ color: 'var(--gold)', fontSize: 11 }}>{r.order_number}</code> },
    { key: 'order_type',   label: 'Type',           render: r => <Badge v={r.order_type} /> },
    { key: 'amount',       label: 'Amount',         render: r => <span style={{ color: 'var(--green)', fontWeight: 700 }}>{fmtAmt(r.amount)}</span> },
    { key: 'payment_mode', label: 'Method',         render: r => <Badge v={r.payment_mode} /> },
    { key: 'payment_status',label:'Status',         render: r => <Badge v={r.payment_status} /> },
    { key: 'collected_by', label: 'Collected By',   render: r => r.collected_by || '—' },
    { key: 'transaction_reference', label: 'Ref #', render: r => <span style={{ fontSize: 11, color: 'var(--cream4)' }}>{r.transaction_reference || '—'}</span> },
  ];

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <DateRange from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />
        <select value={modeFilter} onChange={e => setModeFilter(e.target.value)} style={{ ...inputStyle }}>
          <option value="">All Methods</option>
          <option value="cash">Cash</option>
          <option value="card">Card</option>
          <option value="upi">UPI</option>
          <option value="room_charge">Room Charge</option>
        </select>
      </div>
      {data.length > 0 && (
        <div style={{ display: 'flex', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
          <div style={{ background: 'rgba(76,175,130,.1)', border: '1px solid rgba(76,175,130,.2)', borderRadius: 8, padding: '8px 16px', fontSize: 12 }}>
            <span style={{ color: 'var(--cream4)' }}>Total Collected: </span>
            <span style={{ color: 'var(--green)', fontWeight: 700, fontSize: 14 }}>{fmtAmt(total)}</span>
          </div>
          <div style={{ background: 'rgba(201,147,58,.1)', border: '1px solid rgba(201,147,58,.2)', borderRadius: 8, padding: '8px 16px', fontSize: 12 }}>
            <span style={{ color: 'var(--cream4)' }}>Transactions: </span>
            <span style={{ color: 'var(--gold)', fontWeight: 700, fontSize: 14 }}>{data.length}</span>
          </div>
        </div>
      )}
      <OpsTable columns={columns} data={data} loading={loading}
        filename={`payments-${from}-${to}.csv`}
        searchKeys={['guest_name', 'room_number', 'order_number', 'collected_by']} />
    </div>
  );
}

/* ─────────────────────────────────────────────────────────
   TABLE 4 — Daily Revenue Summary
───────────────────────────────────────────────────────── */
function DailyRevenueTable() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [from, setFrom] = useState(weekAgo());
  const [to, setTo] = useState(today());

  const load = useCallback(async () => {
    setLoading(true);
    try { const r = await api.opsDailyRevenue({ date_from: from, date_to: to }); setData(r.data || []); }
    catch { setData([]); } finally { setLoading(false); }
  }, [from, to]);

  useEffect(() => { load(); }, [load]);

  const totals = data.reduce((acc, r) => ({
    food: acc.food + parseFloat(r.food_revenue || 0),
    other: acc.other + parseFloat(r.other_revenue || 0),
    cash: acc.cash + parseFloat(r.cash_payments || 0),
    card: acc.card + parseFloat(r.card_payments || 0),
    upi: acc.upi + parseFloat(r.upi_payments || 0),
    pending: acc.pending + parseFloat(r.pending_payments || 0),
    total: acc.total + parseFloat(r.total_revenue || 0),
  }), { food: 0, other: 0, cash: 0, card: 0, upi: 0, pending: 0, total: 0 });

  const columns = [
    { key: 'date',             label: 'Date',              render: r => <span style={{ fontWeight: 700, color: 'var(--cream)' }}>{fmtDate(r.date)}</span> },
    { key: 'food_revenue',     label: 'Room Svc Revenue',  render: r => fmtAmt(r.food_revenue) },
    { key: 'other_revenue',    label: 'Other Revenue',     render: r => fmtAmt(r.other_revenue) },
    { key: 'total_revenue',    label: 'Total Revenue',     render: r => <span style={{ color: 'var(--green)', fontWeight: 700 }}>{fmtAmt(r.total_revenue)}</span> },
    { key: 'cash_payments',    label: 'Cash',              render: r => fmtAmt(r.cash_payments) },
    { key: 'card_payments',    label: 'Card',              render: r => fmtAmt(r.card_payments) },
    { key: 'upi_payments',     label: 'UPI',               render: r => fmtAmt(r.upi_payments) },
    { key: 'pending_payments', label: 'Pending',           render: r => <span style={{ color: parseFloat(r.pending_payments) > 0 ? 'var(--amber)' : 'var(--cream4)' }}>{fmtAmt(r.pending_payments)}</span> },
  ];

  return (
    <div>
      <div style={{ marginBottom: 12 }}>
        <DateRange from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />
      </div>
      {data.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8, marginBottom: 14 }}>
          {[
            { label: 'Total Revenue', val: totals.total, color: 'var(--green)' },
            { label: 'Cash', val: totals.cash, color: 'var(--green)' },
            { label: 'Card', val: totals.card, color: 'var(--blue)' },
            { label: 'UPI', val: totals.upi, color: 'var(--gold)' },
            { label: 'Pending', val: totals.pending, color: 'var(--amber)' },
          ].map(s => (
            <div key={s.label} style={{ background: 'var(--card3)', borderRadius: 8, padding: '10px 14px', border: '1px solid rgba(255,248,230,.07)' }}>
              <div style={{ fontSize: 10, color: 'var(--cream4)', marginBottom: 3, textTransform: 'uppercase', letterSpacing: .5 }}>{s.label}</div>
              <div style={{ fontSize: 16, fontWeight: 700, color: s.color }}>{fmtAmt(s.val)}</div>
            </div>
          ))}
        </div>
      )}
      <OpsTable columns={columns} data={data} loading={loading}
        filename={`daily-revenue-${from}-${to}.csv`}
        searchKeys={['date']} />
    </div>
  );
}

/* ─────────────────────────────────────────────────────────
   TABLE 5 — Housekeeping
───────────────────────────────────────────────────────── */
function HousekeepingTable() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [statusFilter, setStatusFilter] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const p = { date_from: from, date_to: to };
      if (statusFilter) p.status = statusFilter;
      const r = await api.opsHousekeeping(p);
      setData(r.data || []);
    } catch { setData([]); } finally { setLoading(false); }
  }, [from, to, statusFilter]);

  useEffect(() => { load(); }, [load]);

  const columns = [
    { key: 'created_at',   label: 'Date',           render: r => fmtDate(r.created_at) },
    { key: 'room_number',  label: 'Room No.' },
    { key: 'title',        label: 'Task',           render: r => <span style={{ color: 'var(--cream)', fontWeight: 600 }}>{r.title || '—'}</span> },
    { key: 'task_type',    label: 'Type',           render: r => <Badge v={r.task_type} /> },
    { key: 'status',       label: 'Status',         render: r => <Badge v={r.status} /> },
    { key: 'priority',     label: 'Priority',       render: r => <Badge v={r.priority} /> },
    { key: 'staff_name',   label: 'Staff Assigned', render: r => r.staff_name ? <span style={{ color: 'var(--blue)' }}>👷 {r.staff_name}</span> : <span style={{ color: 'var(--amber)' }}>⚠ Unassigned</span> },
    { key: 'started_at',   label: 'Start Time',     render: r => fmtDT(r.started_at) },
    { key: 'completed_at', label: 'End Time',       render: r => fmtDT(r.completed_at) },
    { key: 'description',  label: 'Notes',          wrap: true, render: r => <span style={{ color: 'var(--cream4)', fontSize: 11 }}>{r.description || '—'}</span> },
  ];

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <DateRange from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} style={{ ...inputStyle }}>
          <option value="">All Status</option>
          <option value="pending">Pending</option>
          <option value="in_progress">In Progress</option>
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>
      <OpsTable columns={columns} data={data} loading={loading}
        filename={`housekeeping-${from}-${to}.csv`}
        searchKeys={['room_number', 'staff_name', 'title', 'task_type']} />
    </div>
  );
}

/* ─────────────────────────────────────────────────────────
   TABLE 6 — Guest Stay Log
───────────────────────────────────────────────────────── */
function GuestStayTable() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [from, setFrom] = useState(monthAgo());
  const [to, setTo] = useState(today());

  const load = useCallback(async () => {
    setLoading(true);
    try { const r = await api.opsGuestStayLog({ date_from: from, date_to: to }); setData(r.data || []); }
    catch { setData([]); } finally { setLoading(false); }
  }, [from, to]);

  useEffect(() => { load(); }, [load]);

  const columns = [
    { key: 'check_in_date', label: 'Check-In',     render: r => fmtDate(r.check_in_date) },
    { key: 'guest_name',    label: 'Guest Name',   render: r => <span style={{ fontWeight: 700, color: 'var(--cream)' }}>{r.guest_name || '—'}</span> },
    { key: 'guest_phone',   label: 'Phone' },
    { key: 'room_number',   label: 'Room No.' },
    { key: 'room_type',     label: 'Room Type',    render: r => <span style={{ textTransform: 'capitalize' }}>{r.room_type || '—'}</span> },
    { key: 'check_out_date',label: 'Check-Out',    render: r => fmtDate(r.check_out_date) },
    { key: 'stay_days',     label: 'Stay (Days)',  render: r => r.stay_days != null ? <span style={{ color: 'var(--gold)', fontWeight: 700 }}>{r.stay_days}d</span> : '—' },
    { key: 'status',        label: 'Status',       render: r => <Badge v={r.status} /> },
    { key: 'pending_amount',label: 'Dues',         render: r => r.pending_amount > 0 ? <span style={{ color: 'var(--red)', fontWeight: 700 }}>{fmtAmt(r.pending_amount)}</span> : <span style={{ color: 'var(--green)' }}>✓ Clear</span> },
    { key: 'notes',         label: 'Special Req.', wrap: true, render: r => <span style={{ color: 'var(--cream4)', fontSize: 11 }}>{r.notes || '—'}</span> },
  ];

  return (
    <div>
      <div style={{ marginBottom: 12 }}>
        <DateRange from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />
      </div>
      <OpsTable columns={columns} data={data} loading={loading}
        filename={`guest-stay-log-${from}-${to}.csv`}
        searchKeys={['guest_name', 'guest_phone', 'room_number']} />
    </div>
  );
}

/* ─────────────────────────────────────────────────────────
   TABLE 7 — Maintenance Issues
───────────────────────────────────────────────────────── */
function MaintenanceTable() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [from, setFrom] = useState(monthAgo());
  const [to, setTo] = useState(today());
  const [statusFilter, setStatusFilter] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const p = { date_from: from, date_to: to };
      if (statusFilter) p.status = statusFilter;
      const r = await api.opsMaintenance(p);
      setData(r.data || []);
    } catch { setData([]); } finally { setLoading(false); }
  }, [from, to, statusFilter]);

  useEffect(() => { load(); }, [load]);

  const columns = [
    { key: 'created_at',   label: 'Date',           render: r => fmtDate(r.created_at) },
    { key: 'room_number',  label: 'Room No.' },
    { key: 'title',        label: 'Issue',          render: r => <span style={{ fontWeight: 600, color: 'var(--cream)' }}>{r.title || '—'}</span> },
    { key: 'description',  label: 'Description',    wrap: true, render: r => <span style={{ color: 'var(--cream3)', fontSize: 11 }}>{r.description || '—'}</span> },
    { key: 'priority',     label: 'Priority',       render: r => <Badge v={r.priority} /> },
    { key: 'status',       label: 'Status',         render: r => <Badge v={r.status} /> },
    { key: 'staff_name',   label: 'Assigned Staff', render: r => r.staff_name ? <span style={{ color: 'var(--blue)' }}>👷 {r.staff_name}</span> : <span style={{ color: 'var(--amber)' }}>⚠ Unassigned</span> },
    { key: 'completed_at', label: 'Resolved Date',  render: r => fmtDT(r.completed_at) },
  ];

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <DateRange from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} style={{ ...inputStyle }}>
          <option value="">All Status</option>
          <option value="pending">Open</option>
          <option value="in_progress">In Progress</option>
          <option value="completed">Resolved</option>
        </select>
      </div>
      <OpsTable columns={columns} data={data} loading={loading}
        filename={`maintenance-${from}-${to}.csv`}
        searchKeys={['room_number', 'title', 'staff_name', 'description']} />
    </div>
  );
}

/* ─────────────────────────────────────────────────────────
   MAIN PAGE
───────────────────────────────────────────────────────── */
const TABS = [
  { key: 'occupancy',    label: '🏨 Room Occupancy',    desc: 'Track which rooms are occupied or available' },
  { key: 'roomservice',  label: '🍽️ Room Service',       desc: 'Services ordered by guests' },
  { key: 'payments',     label: '💳 Payments',           desc: 'All payments — rooms & orders combined' },
  { key: 'revenue',      label: '📊 Daily Revenue',      desc: 'Revenue breakdown by day' },
  { key: 'housekeeping', label: '🧹 Housekeeping',       desc: 'Cleaning and task tracking' },
  { key: 'guestlog',     label: '👤 Guest Stay Log',     desc: 'History of all guest stays' },
  { key: 'maintenance',  label: '🔧 Maintenance',        desc: 'Issues and repairs tracking' },
];

export default function HotelOpsPage() {
  const [tab, setTab] = useState('occupancy');
  const active = TABS.find(t => t.key === tab);

  return (
    <div className="page-body">
      {/* Tab nav */}
      <div style={{ overflowX: 'auto', marginBottom: 18, paddingBottom: 4 }}>
        <div style={{ display: 'flex', gap: 6, minWidth: 'max-content' }}>
          {TABS.map(t => (
            <button key={t.key} onClick={() => setTab(t.key)}
              className={`btn btn-sm ${tab === t.key ? 'btn-primary' : 'btn-ghost'}`}
              style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Active tab description */}
      {active && (
        <div style={{
          marginBottom: 16, fontSize: 12, color: 'var(--cream4)',
          padding: '8px 12px', background: 'var(--glass)',
          borderRadius: 8, border: '1px solid rgba(255,248,230,.06)',
          display: 'flex', alignItems: 'center', gap: 8,
        }}>
          <span style={{ color: 'var(--gold)' }}>📋</span>
          <span>{active.desc}</span>
          <span style={{ marginLeft: 'auto', fontSize: 10, color: 'rgba(255,248,230,.2)', fontStyle: 'italic' }}>View-only • Export available</span>
        </div>
      )}

      {/* Table content */}
      <div style={{
        background: 'var(--card2)', borderRadius: 12,
        border: '1px solid rgba(255,248,230,.07)', padding: '16px',
        minHeight: 400,
      }}>
        {tab === 'occupancy'    && <RoomOccupancyTable />}
        {tab === 'roomservice'  && <RoomServiceTable />}
        {tab === 'payments'     && <PaymentsTable />}
        {tab === 'revenue'      && <DailyRevenueTable />}
        {tab === 'housekeeping' && <HousekeepingTable />}
        {tab === 'guestlog'     && <GuestStayTable />}
        {tab === 'maintenance'  && <MaintenanceTable />}
      </div>
    </div>
  );
}