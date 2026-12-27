// Read models: lists, dashboard, reports, integrity checks and rule-based insights.
// Nothing here changes data. No language model is used.
import { balance, today, businessRules } from './core.js';
import { reconciliation, jobTotals } from './productionService.js';

const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const kg = (g) => `${(g / 1000).toLocaleString('en-PK')} kg`;
const money = (p) => `Rs ${(p / 100).toLocaleString('en-PK')}`;

const lotRows = (store) => store.all(`SELECT l.*, p.name AS party, COALESCE(SUM(m.g),0) AS g, COALESCE(SUM(m.value_paisa),0) AS value
  FROM lots l LEFT JOIN moves m ON m.lot_id = l.id LEFT JOIN parties p ON p.id = l.party_id GROUP BY l.id ORDER BY l.id DESC`);

function jobRows(store, money_) {
  return store.all('SELECT j.*, p.name AS party FROM jobs j JOIN parties p ON p.id = j.party_id ORDER BY j.id DESC').map((job) => {
    const totals = jobTotals(store, job.id);
    const row = { ...job, produced_mm: totals.mm, rejected_mm: totals.rejected, delivered_mm: totals.delivered };
    if (money_) {
      row.cost_paisa = balance(store, '1210', 'job_id', job.id) + balance(store, '5000', 'job_id', job.id);
      row.income_paisa = -balance(store, '4000', 'job_id', job.id) || 0;
    } else {
      delete row.rate_paisa;
      delete row.est_cost_paisa;
    }
    return row;
  });
}

const partyRows = (store, money_) => store.all('SELECT * FROM parties ORDER BY name').map((p) => (money_
  ? { ...p, receivable: balance(store, '1100', 'party_id', p.id), payable: -balance(store, '2000', 'party_id', p.id) || 0 }
  : { id: p.id, name: p.name, type: p.type, phone: p.phone, address: p.address, terms: p.terms, active: p.active }));

/** Lists are filtered by text and paged on the server. */
export const LISTS = {
  orders: (store) => store.all('SELECT o.*, p.name AS party, o.ordered_g - o.received_g AS due_g FROM purchase_orders o JOIN parties p ON p.id = o.party_id ORDER BY o.id DESC'),
  maintenance: (store) => store.all('SELECT m.*, l.no AS loom FROM maintenance m JOIN looms l ON l.id = m.loom_id ORDER BY m.done_on IS NOT NULL, m.due, m.id DESC'),
  parties: (store, can) => partyRows(store, can('accounting.view')),
  lots: (store, can) => lotRows(store).map((l) => (can('accounting.view') ? l : { ...l, value: undefined })),
  moves: (store, can) => store.all(`SELECT m.id, m.date, m.type, m.g, m.ref, m.note, m.value_paisa, l.code AS lot, j.no AS job
    FROM moves m JOIN lots l ON l.id = m.lot_id LEFT JOIN jobs j ON j.id = m.job_id ORDER BY m.id DESC`)
    .map((m) => (can('accounting.view') ? m : { ...m, value_paisa: undefined })),
  jobs: (store, can) => jobRows(store, can('accounting.view') || can('jobs.manage')),
  looms: (store) => store.all(`SELECT l.*, (SELECT COALESCE(SUM(mm),0) FROM production p WHERE p.loom_id = l.id AND p.date = ? AND p.void_reason = '') AS today_mm,
    (SELECT j.no FROM production p JOIN jobs j ON j.id = p.job_id WHERE p.loom_id = l.id AND p.void_reason = '' ORDER BY p.id DESC LIMIT 1) AS job,
    (SELECT w.name FROM production p JOIN workers w ON w.id = p.worker_id WHERE p.loom_id = l.id AND p.void_reason = '' ORDER BY p.id DESC LIMIT 1) AS worker
    FROM looms l ORDER BY l.no`, today()),
  loomEvents: (store) => store.all('SELECT e.id, e.at, e.status, e.note, l.no AS loom FROM loom_events e JOIN looms l ON l.id = e.loom_id ORDER BY e.id DESC'),
  workers: (store) => store.all('SELECT * FROM workers ORDER BY name'),
  production: (store) => store.all(`SELECT p.id, p.date, p.shift, p.mm, p.rej_mm, p.start_mm, p.end_mm, p.void_reason, l.no AS loom, j.no AS job, w.name AS worker
    FROM production p JOIN looms l ON l.id = p.loom_id JOIN jobs j ON j.id = p.job_id JOIN workers w ON w.id = p.worker_id ORDER BY p.id DESC`),
  inspections: (store) => store.all('SELECT i.*, j.no AS job FROM inspections i JOIN jobs j ON j.id = i.job_id ORDER BY i.id DESC'),
  deliveries: (store, can) => store.all(`SELECT d.*, j.no AS job, p.name AS party, j.rate_paisa,
    (SELECT COALESCE(SUM(debit_paisa),0) FROM journal_lines l JOIN journals n ON n.id = l.journal_id WHERE n.source_type = 'invoice' AND n.source_id = d.id AND l.account = '1100') AS total
    FROM deliveries d JOIN jobs j ON j.id = d.job_id JOIN parties p ON p.id = j.party_id ORDER BY d.id DESC`)
    .map((d) => (can('accounting.view') ? d : { ...d, rate_paisa: undefined, total: undefined })),
  rates: (store) => store.all(`SELECT r.*, w.name AS worker, l.no AS loom, j.no AS job FROM rates r
    LEFT JOIN workers w ON w.id = r.worker_id LEFT JOIN looms l ON l.id = r.loom_id LEFT JOIN jobs j ON j.id = r.job_id ORDER BY r.id DESC`),
  wages: (store) => store.all(`SELECT g.*, w.name AS worker, (SELECT COALESCE(SUM(mm),0) FROM wage_lines x WHERE x.wage_id = g.id) AS mm,
    (SELECT GROUP_CONCAT(DISTINCT rate_paisa) FROM wage_lines x WHERE x.wage_id = g.id) AS rates
    FROM wages g JOIN workers w ON w.id = g.worker_id ORDER BY g.id DESC`),
  recons: (store) => store.all("SELECT * FROM jobs WHERE status <> 'draft' AND status <> 'cancelled' ORDER BY id DESC").map((job) => {
    const saved = store.get('SELECT data, note FROM recons WHERE job_id = ?', job.id);
    return { id: job.id, no: job.no, status: job.status, note: saved?.note, ...(saved ? JSON.parse(saved.data) : reconciliation(store, job)) };
  }),
  journals: (store) => store.all(`SELECT l.id, n.id AS journal, n.date, n.memo, n.source_type, n.source_id, n.reversal_of, l.account, a.name AS account_name,
    l.debit_paisa, l.credit_paisa, p.name AS party, j.no AS job,
    EXISTS (SELECT 1 FROM journals r WHERE r.reversal_of = n.id) AS reversed
    FROM journal_lines l JOIN journals n ON n.id = l.journal_id JOIN accounts a ON a.code = l.account
    LEFT JOIN parties p ON p.id = l.party_id LEFT JOIN jobs j ON j.id = l.job_id ORDER BY l.id DESC`),
};

export function list(store, name, can, { q, page, pageSize }) {
  let rows = LISTS[name](store, can);
  if (q) {
    const needle = q.toLowerCase();
    rows = rows.filter((row) => Object.values(row).some((v) => String(v ?? '').toLowerCase().includes(needle)));
  }
  return { items: rows.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total: rows.length };
}

/** Small lookup lists for form choices. */
export const options = (store) => ({
  parties: store.all('SELECT id, name, type FROM parties WHERE active = 1 ORDER BY name'),
  lots: store.all('SELECT l.id, l.code, l.owner, COALESCE(SUM(m.g),0) AS g FROM lots l LEFT JOIN moves m ON m.lot_id = l.id GROUP BY l.id ORDER BY l.code'),
  jobs: store.all("SELECT id, no, fabric, status FROM jobs WHERE status <> 'cancelled' ORDER BY id DESC"),
  looms: store.all('SELECT id, no, status FROM looms ORDER BY no'),
  workers: store.all('SELECT id, name FROM workers WHERE active = 1 ORDER BY name'),
  rules: businessRules(store),
});

export function statements(store) {
  const accounts = store.all(`SELECT a.code, a.name, a.type, COALESCE(SUM(l.debit_paisa),0) AS debit, COALESCE(SUM(l.credit_paisa),0) AS credit
    FROM accounts a LEFT JOIN journal_lines l ON l.account = a.code GROUP BY a.code ORDER BY a.code`);
  const net = (type) => accounts.filter((a) => a.type === type).reduce((s, a) => s + a.debit - a.credit, 0);
  const income = -net('income') || 0;
  const expense = net('expense');
  const cash = accounts.filter((a) => a.code === '1000' || a.code === '1010').reduce((s, a) => s + a.debit - a.credit, 0);
  return {
    accounts,
    profitAndLoss: { income, expense, profit: income - expense },
    balanceSheet: { assets: net('asset'), liabilities: -net('liability') || 0, equity: (-net('equity') || 0) + income - expense },
    cash,
  };
}

/** Cross-checks between ledgers. Every check should be true. */
export function integrity(store) {
  const v = (sql) => store.value(sql);
  return [
    ['Every journal balances', v('SELECT COUNT(*) FROM (SELECT journal_id FROM journal_lines GROUP BY journal_id HAVING SUM(debit_paisa) <> SUM(credit_paisa))') === 0],
    ['Yarn inventory account equals stock ledger value', balance(store, '1200') === v('SELECT COALESCE(SUM(value_paisa),0) FROM moves')],
    ['No lot has negative stock', v('SELECT COUNT(*) FROM (SELECT lot_id FROM moves GROUP BY lot_id HAVING SUM(g) < 0)') === 0],
    ['Wages payable equals approved unpaid statements', (-balance(store, '2100') || 0) === v("SELECT COALESCE(SUM(total_paisa),0) FROM wages WHERE status = 'approved'")],
    ['Delivered fabric does not exceed accepted fabric', v(`SELECT COUNT(*) FROM jobs j WHERE
      (SELECT COALESCE(SUM(mm),0) FROM deliveries d WHERE d.job_id = j.id) >
      (SELECT COALESCE(SUM(mm - rej_mm),0) FROM production p WHERE p.job_id = j.id AND p.void_reason = '')`) === 0],
  ].map(([name, ok]) => ({ name, ok }));
}

/** Each insight states its evidence, whether it is a fact or an estimate, and where to look. */
export function insights(store, can) {
  const out = [];
  const date = today();
  const add = (level, title, detail, kind, page) => out.push({ level, title, detail, kind, page });

  if (can('inventory.view')) {
    for (const lot of lotRows(store)) {
      const used = store.value("SELECT COALESCE(-SUM(g),0) FROM moves WHERE lot_id = ? AND type IN ('issue','return') AND date > ?", lot.id, addDays(date, -14));
      const days = used > 0 ? Math.floor(lot.g / (used / 14)) : null;
      if (days !== null && days <= 14) add('warning', `${lot.code} may run out in about ${days} days`, `Estimate: ${kg(lot.g)} in stock, ${kg(used)} net issued in the last 14 days.`, 'estimate', 'yarn');
      else if (lot.reorder_g && lot.g <= lot.reorder_g) add('warning', `${lot.code} is at or below its reorder level`, `${kg(lot.g)} in stock; reorder level ${kg(lot.reorder_g)}.`, 'fact', 'yarn');
    }
  }
  if (can('jobs.view')) {
    for (const job of store.all("SELECT * FROM jobs WHERE status IN ('approved','in_progress')")) {
      const t = jobTotals(store, job.id);
      const left = job.planned_mm - (t.mm - t.rejected);
      if (left <= 0) continue;
      const recent = store.value("SELECT COALESCE(SUM(mm - rej_mm),0) FROM production WHERE job_id = ? AND void_reason = '' AND date > ?", job.id, addDays(date, -7));
      const need = recent > 0 ? Math.ceil(left / (recent / 7)) : null;
      const have = Math.round((Date.parse(job.due) - Date.parse(date)) / 86_400_000);
      if (have < 0) add('danger', `${job.no} is past its delivery date`, `Due ${job.due}; ${left / 1000} m still to weave.`, 'fact', 'jobs');
      else if (need !== null && need > have) add('warning', `${job.no} may miss its delivery date`, `Estimate: about ${need} days needed at the last 7 days' pace; ${have} days left.`, 'estimate', 'jobs');
    }
  }
  if (can('reports.view')) {
    for (const job of store.all("SELECT * FROM jobs WHERE status = 'completed'")) {
      const r = reconciliation(store, job);
      if (r.unexplained > 0) add('warning', `${job.no}: material difference requires review`, `${kg(r.unexplained)} above the approved allowance. Issued ${kg(r.issued)}, returned ${kg(r.returned)}, calculated use ${kg(r.consumed)}.`, 'fact', 'recon');
    }
  }
  if (can('looms.view')) {
    const down = store.all("SELECT no FROM looms WHERE status = 'maintenance' ORDER BY no");
    if (down.length) add('danger', `${down.length} loom(s) under maintenance`, `Loom ${down.map((l) => l.no).join(', ')}.`, 'fact', 'looms');
  }
  if (can('production.view')) {
    for (const row of store.all(`SELECT l.no, SUM(p.mm) AS mm, SUM(p.rej_mm) AS rej FROM production p JOIN looms l ON l.id = p.loom_id
      WHERE p.void_reason = '' AND p.date > ? GROUP BY l.id HAVING SUM(p.rej_mm) * 100 > SUM(p.mm) * 5`, addDays(date, -7))) {
      add('warning', `Loom ${row.no} rejection is above 5%`, `${row.rej / 1000} m rejected of ${row.mm / 1000} m in 7 days.`, 'fact', 'production');
    }
  }
  if (can('looms.view')) {
    for (const m of store.all('SELECT m.title, m.due, l.no FROM maintenance m JOIN looms l ON l.id = m.loom_id WHERE m.done_on IS NULL AND m.due <= ? ORDER BY m.due LIMIT 5', date)) {
      add(m.due < date ? 'danger' : 'warning', `Loom ${m.no}: ${m.title} is ${m.due < date ? 'overdue' : 'due today'}`, `Due ${m.due}.`, 'fact', 'maintenance');
    }
  }
  if (can('inventory.view')) {
    for (const o of store.all("SELECT no, expected, ordered_g - received_g AS due FROM purchase_orders WHERE status = 'open' AND expected < ? LIMIT 5", date)) {
      add('warning', `${o.no} is late from the supplier`, `${kg(o.due)} was expected by ${o.expected}.`, 'fact', 'purchases');
    }
  }
  if (can('production.view')) {
    /* compares each loom's latest day with its own earlier average */
    for (const row of store.all(`WITH daily AS (SELECT loom_id, date, SUM(mm - rej_mm) AS mm FROM production WHERE void_reason = '' AND date > ? GROUP BY loom_id, date),
      last AS (SELECT MAX(date) AS date FROM daily)
      SELECT l.no, d.mm AS latest, CAST(AVG(p.mm) AS INTEGER) AS usual FROM daily d JOIN last ON last.date = d.date
      JOIN daily p ON p.loom_id = d.loom_id AND p.date < d.date JOIN looms l ON l.id = d.loom_id
      GROUP BY d.loom_id HAVING COUNT(*) >= 5 AND d.mm * 10 < AVG(p.mm) * 6 ORDER BY l.no LIMIT 5`, addDays(date, -15))) {
      add('warning', `Loom ${row.no} output dropped`, `Latest day ${row.latest / 1000} m against its usual ${row.usual / 1000} m.`, 'fact', 'production');
    }
  }
  if (can('accounting.view')) {
    for (const p of partyRows(store, true)) {
      if (p.credit_limit_paisa && p.receivable > p.credit_limit_paisa) add('danger', `${p.name} is over the credit limit`, `Owes ${money(p.receivable)}; limit ${money(p.credit_limit_paisa)}.`, 'fact', 'parties');
    }
  }
  return out;
}

export function dashboard(store, can) {
  const date = today();
  const from = addDays(date, -13);
  const out = { date, generatedAt: new Date().toISOString() };
  if (can('production.view')) {
    const daily = new Map(store.all("SELECT date, SUM(mm) AS mm, SUM(rej_mm) AS rej FROM production WHERE void_reason = '' AND date >= ? GROUP BY date", from).map((r) => [r.date, r]));
    out.trend = Array.from({ length: 14 }, (_, i) => addDays(from, i)).map((d) => ({ date: d, mm: daily.get(d)?.mm || 0, rej: daily.get(d)?.rej || 0 }));
  }
  if (can('looms.view')) out.looms = LISTS.looms(store).slice(0, 500);
  if (can('jobs.view')) out.jobs = jobRows(store, can('accounting.view')).filter((j) => j.status !== 'cancelled').slice(0, 6);
  if (can('inventory.view')) {
    out.yarn = {
      stockG: store.value('SELECT COALESCE(SUM(g),0) FROM moves'),
      usedG: store.value("SELECT COALESCE(-SUM(g),0) FROM moves WHERE type IN ('issue','return') AND date >= ?", from),
      locations: store.all("SELECT COALESCE(NULLIF(l.location,''),'Unassigned') AS name, SUM(m.g) AS g FROM moves m JOIN lots l ON l.id = m.lot_id GROUP BY name ORDER BY g DESC LIMIT 6"),
    };
  }
  if (can('reports.view')) out.recons = LISTS.recons(store).slice(0, 4);
  if (can('accounting.view')) {
    const s = statements(store);
    out.money = {
      income: s.profitAndLoss.income, profit: s.profitAndLoss.profit, cash: s.cash,
      receivable: balance(store, '1100'), payable: -balance(store, '2000') || 0, wages: -balance(store, '2100') || 0,
      inventory: balance(store, '1200'),
    };
  }
  out.insights = insights(store, can);
  return out;
}

export function report(store, { from, to }) {
  const group = (select, join, by) => store.all(`SELECT ${select} AS name, SUM(p.mm) AS mm, SUM(p.rej_mm) AS rej, COUNT(*) AS entries
    FROM production p ${join} WHERE p.void_reason = '' AND p.date BETWEEN ? AND ? GROUP BY ${by} ORDER BY mm DESC`, from, to);
  return {
    from, to,
    byLoom: group("'Loom ' || x.no", 'JOIN looms x ON x.id = p.loom_id', 'x.id'),
    byWorker: group('x.name', 'JOIN workers x ON x.id = p.worker_id', 'x.id'),
    byJob: group('x.no', 'JOIN jobs x ON x.id = p.job_id', 'x.id'),
    byDay: group('p.date', '', 'p.date'),
  };
}

/** Performance over 30 days and finish-date estimates for running jobs (7-day pace). */
export function analytics(store) {
  const date = today();
  const since = addDays(date, -29);
  const rank = (table, label, key) => store.all(`SELECT ${label} AS name, SUM(p.mm) AS mm, SUM(p.rej_mm) AS rej, COUNT(DISTINCT p.date) AS days
    FROM production p JOIN ${table} x ON x.id = p.${key} WHERE p.void_reason = '' AND p.date >= ? GROUP BY x.id ORDER BY SUM(p.mm - p.rej_mm) DESC`, since);
  const forecasts = store.all("SELECT * FROM jobs WHERE status IN ('approved','in_progress') ORDER BY due").map((job) => {
    const totals = jobTotals(store, job.id);
    const left = Math.max(0, job.planned_mm - (totals.mm - totals.rejected));
    const week = store.value("SELECT COALESCE(SUM(mm - rej_mm),0) FROM production WHERE job_id = ? AND void_reason = '' AND date > ?", job.id, addDays(date, -7));
    const days = left === 0 ? 0 : week > 0 ? Math.ceil(left / (week / 7)) : null;
    return { no: job.no, fabric: job.fabric, due: job.due, left, finish: days === null ? null : addDays(date, days) };
  });
  return { since, workers: rank('workers', 'x.name', 'worker_id'), looms: rank('looms', "'#' || x.no", 'loom_id'), forecasts };
}

export function loomDetail(store, id) {
  const since = addDays(today(), -29);
  const daily = new Map(store.all("SELECT date, SUM(mm) AS mm, SUM(rej_mm) AS rej FROM production WHERE loom_id = ? AND void_reason = '' AND date >= ? GROUP BY date", id, since).map((r) => [r.date, r]));
  return {
    days: Array.from({ length: 30 }, (_, i) => addDays(since, i)).map((d) => ({ date: d, mm: daily.get(d)?.mm || 0, rej: daily.get(d)?.rej || 0 })),
    events: store.all('SELECT at, status, note FROM loom_events WHERE loom_id = ? ORDER BY id DESC LIMIT 5', id),
  };
}

export const wageSlip = (store, id) => ({
  wage: store.get('SELECT g.*, w.name AS worker FROM wages g JOIN workers w ON w.id = g.worker_id WHERE g.id = ?', id) || null,
  lines: store.all(`SELECT p.date, p.shift, l.no AS loom, j.no AS job, x.mm, x.rate_paisa, x.amount_paisa FROM wage_lines x
    JOIN production p ON p.id = x.production_id JOIN looms l ON l.id = p.loom_id JOIN jobs j ON j.id = p.job_id WHERE x.wage_id = ? ORDER BY p.date`, id),
});
