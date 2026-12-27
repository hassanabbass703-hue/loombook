// Imports a backup made by the original single-file LoomBook.html.
import { rule, now, today, mulDiv, audit, post } from './core.js';
import { AppError } from '../utils/errors.js';

const PARTY_TYPES = { Customer: 'customer', Supplier: 'supplier', 'Job worker': 'other', 'Fabric buyer': 'customer', Other: 'other' };
const JOB_STATUS = { Draft: 'draft', Approved: 'approved', 'Material Issued': 'in_progress', 'In Production': 'in_progress', 'Partially Completed': 'in_progress', Completed: 'completed', 'Under Reconciliation': 'completed', Settled: 'settled', Cancelled: 'cancelled' };
const LOOM_STATUS = { running: 'running', stopped: 'idle', maintenance: 'maintenance' };
const KEYS = ['parties', 'lots', 'moves', 'looms', 'workers', 'jobs', 'prod', 'rates', 'wages', 'recons'];

export class DryRun extends Error {
  constructor(report) { super('dry run'); this.report = report; }
}

/** A damaged or edited file is refused with a clear message; the transaction saves nothing. */
export function importLegacy(ctx, input) {
  try {
    return readLegacy(ctx, input);
  } catch (error) {
    if (error instanceof DryRun || error instanceof AppError) throw error;
    throw rule('This backup file is damaged or incomplete. Nothing was saved.');
  }
}

function readLegacy(ctx, { data, dryRun }) {
  const { store } = ctx;
  if (!data || data.v !== 1 || !KEYS.every((k) => Array.isArray(data[k]))) throw rule('This is not a LoomBook.html backup file.');
  if (data.demo) throw rule('This backup contains sample data and cannot be imported as factory records.');
  if (['parties', 'lots', 'looms', 'workers', 'jobs'].some((t) => store.value(`SELECT COUNT(*) FROM ${t}`))) throw rule('Import needs an empty system.');

  const map = Object.fromEntries(KEYS.map((k) => [k, new Map()]));
  const ref = (table, oldId) => {
    if (!oldId) return null;
    const id = map[table].get(Number(oldId));
    if (!id) throw rule(`The backup refers to a missing record in ${table} (#${oldId}).`);
    return id;
  };
  const add = (key, old, table, row) => map[key].set(old.id, store.insert(table, row));

  for (const p of data.parties) {
    add('parties', p, 'parties', { name: p.name, name_key: p.name.toLowerCase().replace(/\s+/g, ' '), type: PARTY_TYPES[p.type] || 'other', phone: p.phone || '', address: p.address || '', terms: p.terms || '', active: p.active ? 1 : 0, created_at: now() });
  }
  let jobNumber = 0;
  for (const j of data.jobs) {
    jobNumber = Math.max(jobNumber, Number(String(j.no).split('-')[1]) || 0);
    add('jobs', j, 'jobs', { no: j.no, party_id: ref('parties', j.party), fabric: j.fabric, planned_mm: j.planned, rate_paisa: 0, due: today(), status: JOB_STATUS[j.status] || 'draft', created_at: now() });
  }
  store.run("INSERT INTO sequences (name, value) VALUES ('job', ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value", jobNumber);
  for (const l of data.lots) {
    add('lots', l, 'lots', { code: l.code, yarn: l.yarn, count: l.count, owner: l.owner, party_id: ref('parties', l.party), location: l.location || '', reorder_g: l.reorder || 0, created_at: now() });
  }
  for (const m of data.moves) {
    // The old file kept no purchase costs, so imported stock carries zero value.
    add('moves', m, 'moves', { date: m.date, lot_id: ref('lots', m.lot), type: m.type, g: m.g, value_paisa: 0, job_id: ref('jobs', m.job), ref: m.ref || '', note: m.note || '', created_by: ctx.actor.id, created_at: now() });
  }
  for (const l of data.looms) add('looms', l, 'looms', { no: l.no, hall: l.hall, grp: l.group || '', status: LOOM_STATUS[l.status] || 'idle' });
  for (const w of data.workers) add('workers', w, 'workers', { name: w.name, category: w.category || '' });
  for (const p of data.prod) {
    add('prod', p, 'production', { date: p.date, shift: p.shift.toLowerCase(), loom_id: ref('looms', p.loom), job_id: ref('jobs', p.job), worker_id: ref('workers', p.worker), mm: p.mm, rej_mm: p.rej, start_mm: p.start ?? null, end_mm: p.end ?? null, void_reason: p.void || '', created_by: ctx.actor.id, created_at: now() });
  }
  for (const r of data.rates) {
    add('rates', r, 'rates', { paisa: r.paisa, from_date: r.from, worker_id: ref('workers', r.worker), loom_id: ref('looms', r.loom), job_id: ref('jobs', r.job), fabric: r.fabric || '', approved_by: r.approved ? ctx.actor.id : null, created_at: now() });
  }
  for (const w of data.wages) {
    const status = w.status.toLowerCase();
    add('wages', w, 'wages', { worker_id: ref('workers', w.worker), from_date: w.from, to_date: w.to, basis: w.basis, gross_paisa: w.gross, adj_paisa: w.adj, note: w.note || '', total_paisa: w.total, status, created_at: now() });
    for (const line of w.lines) {
      if (line.amount !== mulDiv(line.mm, line.paisa, 1000)) throw rule(`Wage statement #${w.id} has a line whose amount does not match its rate.`);
      store.insert('wage_lines', { wage_id: map.wages.get(w.id), production_id: ref('prod', line.prod), mm: line.mm, rate_paisa: line.paisa, amount_paisa: line.amount, active: status === 'cancelled' ? 0 : 1 });
    }
    if (status === 'approved') post(ctx, { date: today(), memo: `Opening wage liability #${map.wages.get(w.id)}`, source: 'wage', sourceId: map.wages.get(w.id) }, [['3000', w.total], ['2100', -w.total]]);
  }
  for (const r of data.recons) {
    store.insert('recons', { job_id: ref('jobs', r.job), data: JSON.stringify({ ...r, mm: r.meters }), note: r.note || 'Imported', at: now(), user_id: ctx.actor.id });
  }

  const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
  const checks = [
    ...[['parties', 'parties'], ['lots', 'lots'], ['moves', 'moves'], ['looms', 'looms'], ['workers', 'workers'], ['jobs', 'jobs'], ['prod', 'production'], ['rates', 'rates'], ['wages', 'wages']]
      .map(([key, table]) => ({ name: `${key} count`, source: data[key].length, imported: store.value(`SELECT COUNT(*) FROM ${table}`) })),
    { name: 'stock grams', source: sum(data.moves, (m) => m.g), imported: store.value('SELECT COALESCE(SUM(g),0) FROM moves') },
    { name: 'produced millimetres', source: sum(data.prod, (p) => p.mm), imported: store.value('SELECT COALESCE(SUM(mm),0) FROM production') },
    { name: 'wage totals (paisa)', source: sum(data.wages, (w) => w.total), imported: store.value('SELECT COALESCE(SUM(total_paisa),0) FROM wages') },
  ];
  if (checks.some((c) => c.source !== c.imported)) throw rule('Import totals do not match. Nothing was saved.');
  const report = { dryRun, checks, notes: ['Business rules are not imported; set them in Settings.', 'Imported jobs need a rate and delivery date check.', 'Stock imported without purchase cost.'] };
  // Throwing rolls the whole transaction back.
  if (dryRun) throw new DryRun(report);
  audit(ctx, 'data.imported', 'import', null, { checks });
  return report;
}
