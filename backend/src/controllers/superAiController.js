// ── Super Admin AI Chat ─────────────────────────────────────
// Answers any platform-level question for super admins.
// Pure rule-based — no external AI API.

const { query } = require('../config/database');
const { logger } = require('../utils/logger');

async function superAiChat(req, res) {
  try {
    const { message } = req.body;
    if (!message?.trim())
      return res.status(422).json({ success: false, error: 'message required' });

    const msg   = message.toLowerCase().trim();
    const lines = [];
    const add   = s => lines.push(s);
    const br    = () => lines.push('');
    const bold  = s => `**${s}**`;
    const inr   = v => '₹' + (parseFloat(v)||0).toLocaleString('en-IN', { minimumFractionDigits:2, maximumFractionDigits:2 });
    const num   = v => parseInt(v)||0;
    const is    = (...w) => w.some(x => msg.includes(x));
    const pad   = n => String(n).padStart(2,'0');
    const now   = new Date(new Date().toLocaleString('en-US', { timeZone:'Asia/Kolkata' }));
    const fmt   = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
    const today = fmt(now);
    const fmtD  = d => new Date(d).toLocaleDateString('en-IN', { day:'2-digit', month:'short', year:'numeric' });

    // ── Date range helpers ──────────────────────────────
    let dateFrom = today, dateTo = today, periodLabel = 'Today';
    const daysAgo = n => { const d = new Date(now); d.setDate(d.getDate()-n); return fmt(d); };
    if (is('yesterday'))            { dateFrom = dateTo = daysAgo(1); periodLabel = 'Yesterday'; }
    else if (is('last 7','past 7')) { dateFrom = daysAgo(6); periodLabel = 'Last 7 Days'; }
    else if (is('last 30','past 30','this month','current month')) { dateFrom = `${now.getFullYear()}-${pad(now.getMonth()+1)}-01`; periodLabel = 'This Month'; }
    else if (is('last month')) { const lm = new Date(now.getFullYear(),now.getMonth()-1,1); const le = new Date(now.getFullYear(),now.getMonth(),0); dateFrom = fmt(lm); dateTo = fmt(le); periodLabel = 'Last Month'; }
    else if (is('this year','current year')) { dateFrom = `${now.getFullYear()}-01-01`; periodLabel = `Year ${now.getFullYear()}`; }
    else if (is('last year')) { const y=now.getFullYear()-1; dateFrom=`${y}-01-01`; dateTo=`${y}-12-31`; periodLabel=`Year ${y}`; }
    else if (is('this week','current week')) { const d=now.getDay()||7; const m=new Date(now); m.setDate(now.getDate()-d+1); dateFrom=fmt(m); periodLabel='This Week'; }
    else if (is('last week')) { const d=now.getDay()||7; const m=new Date(now); m.setDate(now.getDate()-d-6); const s=new Date(now); s.setDate(now.getDate()-d); dateFrom=fmt(m); dateTo=fmt(s); periodLabel='Last Week'; }
    const periodStr = dateFrom===dateTo ? fmtD(dateFrom) : `${fmtD(dateFrom)} – ${fmtD(dateTo)}`;

    // ── GREETING ──────────────────────────────────────
    if (/^(hi+|hello|hey|namaste|good\s*(morning|evening|afternoon|night)|howdy|greetings)[\s!?.,]*$/.test(msg)) {
      return res.json({ success:true, data:{ reply:
        `Hello! 👋 I'm your **Platform AI Assistant**.\n\nAs a super admin, ask me anything about the platform:\n\n• "How many tenants are active?"\n• "Total revenue across all hotels today"\n• "Which tenant has the most orders this month?"\n• "Show expiring plans next 30 days"\n• "Highest revenue hotel this week"\n• "Suspended accounts"\n• "New signups this month"\n• "Platform revenue from billing"\n• "Which plan do most hotels use?"\n• "Show top 10 hotels by revenue"\n• "Orders across all hotels today"\n• "Tenant with most rooms"\n• "Hotels that haven't been active in 30 days"\n• "Billing overview"\n\nType **help** to see all I can do!`
      }});
    }

    // ── HELP ───────────────────────────────────────────
    if (/^(help|what can you|capabilities|commands|features)/.test(msg)) {
      return res.json({ success:true, data:{ reply:
        `📚 **Super Admin AI — What I Can Answer**\n\n` +
        `🏨 **Tenants** — total tenants, active, suspended, new signups, by plan, search by name\n` +
        `💰 **Revenue** — platform revenue across all tenants, per-tenant revenue, top earners\n` +
        `📋 **Orders** — total orders platform-wide, per-tenant, active orders, order trends\n` +
        `📅 **Plans** — plan distribution, expiring plans, expired plans, upgrades\n` +
        `💳 **Billing** — billing records, collected vs pending, revenue by plan\n` +
        `📊 **Platform Stats** — overall KPIs, growth, trends\n` +
        `🔍 **Tenant Lookup** — search specific hotel, get tenant details\n` +
        `⚠️ **Alerts** — expiring plans, inactive hotels, overdue billing\n` +
        `👥 **Users** — total users across platform, users per tenant\n` +
        `🏗️ **Rooms & Menus** — which tenant has most rooms/menu items\n\n` +
        `📆 **Time periods**: today, yesterday, this week, last week, this month, last month, this year, last 7 days, last 30 days\n\n` +
        `Just ask in plain English!`
      }});
    }

    // ── THANK YOU ───────────────────────────────────
    if (/^(thanks?|thank\s*you|thx|ty|great|awesome|perfect|ok|okay|got it)[\s!?.]*$/i.test(msg)) {
      return res.json({ success:true, data:{ reply: `You're welcome! 😊 Ask me anything about the platform anytime.` }});
    }

    // ── INTENT DETECTION ──────────────────────────────
    const wantsTenants   = is('tenant','hotel','property','client','customer','account','signup','registered','onboard');
    const wantsRevenue   = is('revenue','sales','income','earn','collection','money','amount','₹','inr','gross','net','paid','billing revenue','platform revenue');
    const wantsOrders    = is('order','orders','transaction','booking');
    const wantsPlans     = is('plan','basic','premium','enterprise','subscription','expir','trial','tier');
    const wantsBilling   = is('billing','invoice','payment','bill','due','collected','unpaid','receipt');
    const wantsUsers     = is('user','staff','admin','manager','account','login','access');
    const wantsTop       = is('top','highest','most','best','biggest','largest','maximum','leading','rank');
    const wantsLow       = is('lowest','least','minimum','worst','bottom','smallest','inactive','dead');
    const wantsAlert     = is('expir','suspend','inactive','overdue','alert','warning','danger','problem','issue','renew');
    const wantsRooms     = is('room','accommodation','capacity');
    const wantsGrowth    = is('growth','trend','month over month','week over week','increase','decrease','change','compared');
    const wantsSummary   = is('summary','overview','dashboard','report','stats','statistics','kpi','snapshot','total','how many','how much','all');
    const nothingSpec    = !wantsTenants && !wantsRevenue && !wantsOrders && !wantsPlans && !wantsBilling && !wantsUsers && !wantsTop && !wantsAlert && !wantsRooms && !wantsGrowth;

    add(`📅 ${bold(periodLabel)} — ${periodStr}`);
    br();

    // ── OVERALL PLATFORM SUMMARY ────────────────────
    if (wantsSummary || nothingSpec) {
      const [tStats, oStats, bStats, uStats, planDist] = await Promise.all([
        query(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER(WHERE is_active=true)::int AS active, COUNT(*) FILTER(WHERE is_active=false)::int AS suspended, COUNT(*) FILTER(WHERE created_at::date >= $1)::int AS new_today, COUNT(*) FILTER(WHERE created_at >= NOW()-INTERVAL '30 days')::int AS new_30 FROM tenants`, [today]),
        query(`SELECT COUNT(*)::int AS total, COALESCE(SUM(total_amount) FILTER(WHERE status NOT IN('cancelled')),0)::numeric AS gross, COALESCE(SUM(total_amount) FILTER(WHERE payment_status='paid' AND status='completed'),0)::numeric AS collected FROM orders WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1 AND $2`, [dateFrom, dateTo]),
        query(`SELECT COALESCE(SUM(amount) FILTER(WHERE status='paid'),0)::numeric AS collected, COALESCE(SUM(amount) FILTER(WHERE status='pending'),0)::numeric AS pending, COUNT(*)::int AS total FROM billing_records WHERE created_at::date BETWEEN $1 AND $2`, [dateFrom, dateTo]),
        query(`SELECT COUNT(*)::int AS total FROM users WHERE is_active=true`),
        query(`SELECT plan, COUNT(*)::int AS cnt FROM tenants WHERE is_active=true GROUP BY plan ORDER BY cnt DESC`),
      ]);
      const t = tStats.rows[0], o = oStats.rows[0], b = bStats.rows[0], u = uStats.rows[0];
      add(`🏨 ${bold('Tenants:')} ${t.total} total · ${t.active} active · ${t.suspended} suspended · ${t.new_30} new (30d)`);
      add(`📋 ${bold('Orders:')} ${num(o.total)} orders · Gross ${inr(o.gross)} · Collected ${inr(o.collected)}`);
      add(`💳 ${bold('Billing:')} Collected ${inr(b.collected)} · Pending ${inr(b.pending)}`);
      add(`👥 ${bold('Users:')} ${u.total} active across platform`);
      br();
      if (planDist.rows.length) {
        add(bold('Plan Distribution:'));
        planDist.rows.forEach(p => add(`  • ${p.plan}: ${p.cnt} hotel${p.cnt!==1?'s':''}`));
      }
    }

    // ── TENANT STATS ────────────────────────────────
    if (wantsTenants && !wantsTop && !wantsLow) {
      const r = await query(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER(WHERE is_active=true)::int AS active, COUNT(*) FILTER(WHERE is_active=false)::int AS suspended, COUNT(*) FILTER(WHERE created_at >= NOW()-INTERVAL '30 days')::int AS new_30, COUNT(*) FILTER(WHERE created_at >= NOW()-INTERVAL '7 days')::int AS new_7, COUNT(*) FILTER(WHERE created_at::date=$1)::int AS new_today FROM tenants`, [today]);
      const t = r.rows[0];
      add(`🏨 ${bold('Tenant Overview')}`);
      add(`Total registered: ${bold(t.total)}`);
      add(`Active: ${bold(t.active)}  |  Suspended: ${bold(t.suspended)}`);
      add(`New today: ${bold(t.new_today)}  |  New this week: ${bold(t.new_7)}  |  New this month: ${bold(t.new_30)}`);
    }

    // ── TOP TENANTS BY REVENUE ───────────────────────
    if (wantsTop && (wantsRevenue || wantsTenants || wantsOrders)) {
      const limit = (msg.match(/top\s+(\d+)/)||[])[1] || '10';
      const r = await query(`SELECT t.name, t.plan, COUNT(o.id)::int AS orders, COALESCE(SUM(o.total_amount) FILTER(WHERE o.payment_status='paid'),0)::numeric AS revenue FROM tenants t LEFT JOIN orders o ON o.tenant_id=t.id AND o.created_at::date BETWEEN $1 AND $2 WHERE t.is_active=true GROUP BY t.id,t.name,t.plan ORDER BY revenue DESC LIMIT $3`, [dateFrom, dateTo, parseInt(limit)]);
      add(bold(`Top ${limit} Hotels by Revenue — ${periodLabel}`));
      br();
      if (!r.rows.length) { add(`No revenue data for this period.`); }
      else r.rows.forEach((t,i) => add(`${i+1}. ${bold(t.name)} (${t.plan}) — ${inr(t.revenue)} · ${t.orders} orders`));
    }

    // ── TOP TENANTS BY ORDERS ────────────────────────
    if (wantsTop && wantsOrders && !wantsRevenue) {
      const r = await query(`SELECT t.name, t.plan, COUNT(o.id)::int AS orders FROM tenants t LEFT JOIN orders o ON o.tenant_id=t.id AND o.created_at::date BETWEEN $1 AND $2 GROUP BY t.id,t.name,t.plan ORDER BY orders DESC LIMIT 10`, [dateFrom, dateTo]);
      add(bold(`Top Hotels by Orders — ${periodLabel}`));
      r.rows.forEach((t,i) => add(`${i+1}. ${bold(t.name)} — ${t.orders} orders`));
    }

    // ── REVENUE BREAKDOWN ────────────────────────────
    if (wantsRevenue && !wantsTop) {
      const [totals, byTenant] = await Promise.all([
        query(`SELECT COALESCE(SUM(total_amount) FILTER(WHERE status NOT IN('cancelled')),0)::numeric AS gross, COALESCE(SUM(total_amount) FILTER(WHERE payment_status='paid' AND status='completed'),0)::numeric AS collected, COALESCE(SUM(tax_amount) FILTER(WHERE status NOT IN('cancelled')),0)::numeric AS tax, COUNT(*) FILTER(WHERE status NOT IN('cancelled'))::int AS orders FROM orders WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1 AND $2`, [dateFrom, dateTo]),
        query(`SELECT t.name, COALESCE(SUM(o.total_amount) FILTER(WHERE o.payment_status='paid'),0)::numeric AS rev FROM tenants t JOIN orders o ON o.tenant_id=t.id WHERE o.created_at::date BETWEEN $1 AND $2 GROUP BY t.name ORDER BY rev DESC LIMIT 5`, [dateFrom, dateTo]),
      ]);
      const r = totals.rows[0];
      add(bold(`Platform Revenue — ${periodLabel}`));
      add(`Gross Sales: ${bold(inr(r.gross))}  |  Collected: ${bold(inr(r.collected))}`);
      add(`Tax Collected: ${inr(r.tax)}  |  Orders: ${r.orders}`);
      if (byTenant.rows.length) {
        br(); add(bold('Top 5 by Revenue:'));
        byTenant.rows.forEach((t,i) => add(`  ${i+1}. ${t.name}: ${inr(t.rev)}`));
      }
    }

    // ── ORDERS ACROSS PLATFORM ───────────────────────
    if (wantsOrders && !wantsTop) {
      const r = await query(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER(WHERE status='completed')::int AS completed, COUNT(*) FILTER(WHERE status='cancelled')::int AS cancelled, COUNT(*) FILTER(WHERE status NOT IN('completed','cancelled'))::int AS active, COALESCE(SUM(total_amount) FILTER(WHERE status NOT IN('cancelled')),0)::numeric AS gross FROM orders WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1 AND $2`, [dateFrom, dateTo]);
      const o = r.rows[0];
      add(bold(`Orders — ${periodLabel}`));
      add(`Total: ${bold(o.total)}  |  Completed: ${o.completed}  |  Cancelled: ${o.cancelled}  |  Active: ${o.active}`);
      add(`Gross Value: ${bold(inr(o.gross))}`);
    }

    // ── PLAN DISTRIBUTION ────────────────────────────
    if (wantsPlans) {
      const [dist, expiring] = await Promise.all([
        query(`SELECT plan, COUNT(*)::int AS cnt, COUNT(*) FILTER(WHERE is_active=true)::int AS active FROM tenants GROUP BY plan ORDER BY cnt DESC`),
        query(`SELECT name, plan, plan_expires_at FROM tenants WHERE is_active=true AND plan_expires_at IS NOT NULL AND plan_expires_at BETWEEN NOW() AND NOW()+INTERVAL '30 days' ORDER BY plan_expires_at ASC LIMIT 10`),
      ]);
      add(bold('Plan Distribution'));
      dist.rows.forEach(p => add(`  • ${p.plan}: ${p.cnt} hotels (${p.active} active)`));
      if (expiring.rows.length) {
        br(); add(bold(`⚠️ Expiring in 30 Days (${expiring.rows.length}):`));
        expiring.rows.forEach(t => add(`  • ${t.name} (${t.plan}) — expires ${fmtD(t.plan_expires_at)}`));
      }
    }

    // ── BILLING OVERVIEW ─────────────────────────────
    if (wantsBilling) {
      const r = await query(`SELECT COALESCE(SUM(amount) FILTER(WHERE status='paid'),0)::numeric AS collected, COALESCE(SUM(amount) FILTER(WHERE status='pending'),0)::numeric AS pending, COALESCE(SUM(amount) FILTER(WHERE status='overdue'),0)::numeric AS overdue, COUNT(*)::int AS total, COUNT(*) FILTER(WHERE status='paid')::int AS paid_count, COUNT(*) FILTER(WHERE status='pending')::int AS pending_count FROM billing_records`);
      const b = r.rows[0];
      add(bold('Billing Overview — All Time'));
      add(`Collected: ${bold(inr(b.collected))} (${b.paid_count} records)`);
      add(`Pending: ${bold(inr(b.pending))} (${b.pending_count} records)`);
      add(`Overdue: ${bold(inr(b.overdue))}`);
      add(`Total Records: ${b.total}`);
    }

    // ── ALERTS — EXPIRING / SUSPENDED / INACTIVE ─────
    if (wantsAlert) {
      const [expiring, suspended, expired] = await Promise.all([
        query(`SELECT name, plan, plan_expires_at, email FROM tenants WHERE is_active=true AND plan_expires_at IS NOT NULL AND plan_expires_at BETWEEN NOW() AND NOW()+INTERVAL '30 days' ORDER BY plan_expires_at ASC`),
        query(`SELECT name, plan, suspended_reason, updated_at FROM tenants WHERE is_active=false ORDER BY updated_at DESC LIMIT 10`),
        query(`SELECT name, plan, plan_expires_at FROM tenants WHERE is_active=true AND plan_expires_at < NOW() LIMIT 10`),
      ]);
      if (expiring.rows.length) {
        add(bold(`⏰ Plans Expiring in 30 Days (${expiring.rows.length}):`));
        expiring.rows.forEach(t => add(`  • ${t.name} (${t.plan}) — ${fmtD(t.plan_expires_at)}`));
        br();
      }
      if (expired.rows.length) {
        add(bold(`🔴 Already Expired (${expired.rows.length}):`));
        expired.rows.forEach(t => add(`  • ${t.name} (${t.plan}) — expired ${fmtD(t.plan_expires_at)}`));
        br();
      }
      if (suspended.rows.length) {
        add(bold(`⛔ Suspended Accounts (${suspended.rows.length}):`));
        suspended.rows.forEach(t => add(`  • ${t.name} (${t.plan})${t.suspended_reason ? ' — '+t.suspended_reason : ''}`));
      }
      if (!expiring.rows.length && !suspended.rows.length && !expired.rows.length) {
        add(`✅ No alerts — all plans are valid and no accounts are suspended.`);
      }
    }

    // ── USERS ACROSS PLATFORM ────────────────────────
    if (wantsUsers) {
      const r = await query(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER(WHERE is_active=true)::int AS active, COUNT(*) FILTER(WHERE role='admin')::int AS admins, COUNT(*) FILTER(WHERE role='manager')::int AS managers, COUNT(*) FILTER(WHERE role='cashier')::int AS cashiers, COUNT(*) FILTER(WHERE role='staff')::int AS staff FROM users`);
      const u = r.rows[0];
      add(bold('Users Across Platform'));
      add(`Total: ${bold(u.total)}  |  Active: ${u.active}`);
      add(`Admins: ${u.admins}  |  Managers: ${u.managers}  |  Cashiers: ${u.cashiers}  |  Staff: ${u.staff}`);
    }

    // ── ROOMS ────────────────────────────────────────
    if (wantsRooms) {
      const r = await query(`SELECT t.name, COUNT(rm.id)::int AS rooms, COUNT(rm.id) FILTER(WHERE rm.status='occupied')::int AS occupied, COUNT(rm.id) FILTER(WHERE rm.status='vacant')::int AS vacant FROM tenants t LEFT JOIN rooms rm ON rm.tenant_id=t.id WHERE t.is_active=true GROUP BY t.name ORDER BY rooms DESC LIMIT 10`);
      add(bold('Rooms by Hotel (Top 10)'));
      if (!r.rows.length) add('No room data found.');
      else r.rows.forEach((t,i) => add(`${i+1}. ${t.name}: ${t.rooms} rooms (${t.occupied} occupied, ${t.vacant} vacant)`));
    }

    // ── GROWTH / TRENDS ──────────────────────────────
    if (wantsGrowth) {
      const r = await query(`SELECT DATE_TRUNC('month', created_at)::date AS month, COUNT(*)::int AS signups FROM tenants GROUP BY month ORDER BY month DESC LIMIT 6`);
      add(bold('Monthly Tenant Signups (Last 6 Months)'));
      r.rows.forEach(m => add(`  ${fmtD(m.month).slice(3)}: ${m.signups} new hotel${m.signups!==1?'s':''}`));
    }

    // ── SPECIFIC HOTEL LOOKUP ────────────────────────
    const searchMatch = msg.match(/(?:search|find|lookup|show|tell me about|details? (?:of|for)|info (?:about|on))\s+(?:hotel\s+)?(.+?)(?:\s*$)/i);
    if (searchMatch && searchMatch[1] && searchMatch[1].length > 2) {
      const term = searchMatch[1].trim().replace(/['"]/g,'');
      const r = await query(`SELECT t.*, (SELECT COUNT(*)::int FROM users WHERE tenant_id=t.id) AS users, (SELECT COUNT(*)::int FROM orders WHERE tenant_id=t.id) AS total_orders, (SELECT COUNT(*)::int FROM rooms WHERE tenant_id=t.id) AS rooms FROM tenants t WHERE LOWER(t.name) LIKE $1 OR LOWER(t.slug) LIKE $1 OR LOWER(t.email) LIKE $1 LIMIT 3`, [`%${term}%`]);
      if (!r.rows.length) { add(`❌ No hotel found matching "${term}".`); }
      else r.rows.forEach(t => {
        add(bold(t.name));
        add(`Slug: ${t.slug}  |  Plan: ${t.plan}  |  Status: ${t.is_active?'✅ Active':'⛔ Suspended'}`);
        add(`Email: ${t.email||'—'}  |  Phone: ${t.phone||'—'}`);
        add(`Users: ${t.users}  |  Orders: ${t.total_orders}  |  Rooms: ${t.rooms}`);
        if (t.plan_expires_at) add(`Plan Expires: ${fmtD(t.plan_expires_at)}`);
        br();
      });
    }

    // Remove trailing blanks
    while (lines[lines.length-1] === '') lines.pop();
    if (!lines.length) {
      lines.push(`I couldn't find specific data for that query. Try asking about:\n• "Platform summary"\n• "Top 10 hotels by revenue this month"\n• "Expiring plans"\n• "Orders today across all hotels"\n• "Billing overview"`);
    }

    return res.json({ success:true, data:{ reply: lines.join('\n') }});
  } catch(err) {
    logger.error('superAiChat:', err);
    res.status(500).json({ success:false, error: err.message || 'AI chat failed' });
  }
}

module.exports = { superAiChat };