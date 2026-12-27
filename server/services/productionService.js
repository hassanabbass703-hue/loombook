// Jobs, looms, workers, production, quality, delivery and reconciliation.
import { rule, now, today, mulDiv, required, audit, post, balance, businessRules } from './core.js';

export const jobTotals = (store, jobId) => ({
  ...store.get("SELECT COALESCE(SUM(mm),0) AS mm, COALESCE(SUM(rej_mm),0) AS rejected FROM production WHERE job_id = ? AND void_reason = ''", jobId),
  delivered: store.value('SELECT COALESCE(SUM(mm),0) FROM deliveries WHERE job_id = ?', jobId),
});

export function createJob(ctx, input) {
  const party = required(ctx.store.byId('parties', input.partyId), 'Party');
  if (!party.active) throw rule('This party is inactive.');
  const no = `JOB-${String(ctx.store.next('job')).padStart(4, '0')}`;
  const id = ctx.store.insert('jobs', {
    no, party_id: party.id, fabric: input.fabric, planned_mm: input.planned, required_g: input.requiredYarn || 0,
    rate_paisa: input.rate, est_cost_paisa: input.estimatedCost || 0, due: input.due, status: 'draft', created_at: now(),
  });
  audit(ctx, 'job.created', 'job', id, { no });
  return { id, no };
}

const TRANSITIONS = { draft: ['approved', 'cancelled'], approved: ['cancelled'], in_progress: ['completed'], completed: ['in_progress'] };

export function changeJobStatus(ctx, id, { status }) {
  const job = required(ctx.store.byId('jobs', id), 'Job');
  if (!TRANSITIONS[job.status]?.includes(status)) throw rule(`A ${job.status} job cannot become ${status}.`);
  if (status === 'cancelled' && (ctx.store.get('SELECT 1 FROM moves WHERE job_id = ?', id) || ctx.store.get('SELECT 1 FROM production WHERE job_id = ?', id))) {
    throw rule('This job already has yarn or production and cannot be cancelled.');
  }
  ctx.store.set('jobs', id, { status });
  audit(ctx, 'job.status', 'job', id, { from: job.status, to: status });
  return { id };
}

export function createLooms(ctx, { first, last = first, hall, group = '' }) {
  if (last < first || last - first >= 500) throw rule('Enter a valid range of up to 500 looms.');
  for (let no = first; no <= last; no += 1) {
    if (ctx.store.get('SELECT 1 FROM looms WHERE no = ?', no)) throw rule(`Loom ${no} already exists.`);
    ctx.store.insert('looms', { no, hall, grp: group, status: 'idle' });
  }
  audit(ctx, 'loom.created', 'loom', `${first}-${last}`);
  return { created: last - first + 1 };
}

export function setLoomStatus(ctx, id, { status, note = '' }) {
  const loom = required(ctx.store.byId('looms', id), 'Loom');
  if (loom.status === status) throw rule(`Loom ${loom.no} is already ${status}.`);
  if (status === 'maintenance' && !note) throw rule('Describe the maintenance problem.');
  ctx.store.set('looms', id, { status });
  ctx.store.insert('loom_events', { loom_id: id, status, note, at: now(), user_id: ctx.actor.id });
  audit(ctx, 'loom.status', 'loom', id, { from: loom.status, to: status, note });
  return { id };
}

export function createWorker(ctx, { name, category = '' }) {
  const id = ctx.store.insert('workers', { name, category });
  audit(ctx, 'worker.created', 'worker', id, { name });
  return { id };
}

function addProduction(ctx, head, row) {
  const { store } = ctx;
  const loom = required(store.byId('looms', row.loomId), 'Loom');
  const job = required(store.byId('jobs', head.jobId), 'Job');
  const worker = required(store.byId('workers', row.workerId), 'Worker');
  if (!worker.active) throw rule(`${worker.name} is inactive.`);
  if (!['approved', 'in_progress'].includes(job.status)) throw rule(`Job ${job.no} is ${job.status}. Production is not allowed.`);
  if (loom.status === 'maintenance') throw rule(`Loom ${loom.no} is under maintenance.`);
  if (head.date > today()) throw rule('The date cannot be in the future.');
  let { meters } = row;
  const { startReading, endReading } = row;
  if (startReading !== undefined || endReading !== undefined) {
    if (startReading === undefined || endReading === undefined) throw rule('Enter both the start and end readings.');
    if (endReading <= startReading) throw rule('End reading must be larger than start reading.');
    if (meters !== undefined && meters !== endReading - startReading) throw rule('Meters do not match the readings.');
    meters = endReading - startReading;
  }
  if (meters === undefined) throw rule('Enter meters, or both readings.');
  if (row.rejected > meters) throw rule('Rejected meters cannot exceed produced meters.');
  if (store.get("SELECT 1 FROM production WHERE date = ? AND shift = ? AND loom_id = ? AND job_id = ? AND worker_id = ? AND void_reason = ''",
    head.date, head.shift, loom.id, job.id, worker.id)) {
    throw rule(`Duplicate: loom ${loom.no} already has this entry for this date, shift, job and worker.`);
  }
  const id = store.insert('production', {
    date: head.date, shift: head.shift, loom_id: loom.id, job_id: job.id, worker_id: worker.id,
    mm: meters, start_mm: startReading ?? null, end_mm: endReading ?? null, rej_mm: row.rejected || 0, created_by: ctx.actor.id, created_at: now(),
  });
  if (job.status === 'approved') store.set('jobs', job.id, { status: 'in_progress' });
  return id;
}

/** All rows are saved together or none (the request runs in one transaction). */
export function recordProduction(ctx, { date, shift, jobId, rows }) {
  const ids = rows.map((row) => addProduction(ctx, { date, shift, jobId }, row));
  audit(ctx, 'production.recorded', 'production', ids.join(','), { date, shift, jobId, entries: ids.length });
  return { ids };
}

export function voidProduction(ctx, id, { reason }) {
  const { store } = ctx;
  const entry = required(store.byId('production', id), 'Production entry');
  if (entry.void_reason) throw rule('This entry is already cancelled.');
  if (store.get('SELECT 1 FROM wage_lines WHERE production_id = ? AND active = 1', id)) throw rule('This entry is on a wage statement. Cancel the statement first.');
  const job = store.byId('jobs', entry.job_id);
  if (job.status === 'settled') throw rule('The job is settled.');
  const totals = jobTotals(store, job.id);
  if (totals.mm - totals.rejected - (entry.mm - entry.rej_mm) < totals.delivered) throw rule('This fabric has already been delivered.');
  store.set('production', id, { void_reason: reason });
  audit(ctx, 'production.cancelled', 'production', id, { reason });
  return { id };
}

export function inspect(ctx, input) {
  const job = required(ctx.store.byId('jobs', input.jobId), 'Job');
  if (!jobTotals(ctx.store, job.id).mm) throw rule('This job has no production to inspect.');
  const id = ctx.store.insert('inspections', {
    job_id: job.id, date: input.date, grade: input.grade, result: input.result, notes: input.notes || '', user_id: ctx.actor.id,
  });
  audit(ctx, 'quality.inspected', 'inspection', id, { job: job.no, result: input.result });
  return { id };
}

export function deliver(ctx, { jobId, date, meters }) {
  const { store } = ctx;
  const job = required(store.byId('jobs', jobId), 'Job');
  if (['draft', 'cancelled'].includes(job.status)) throw rule(`Job ${job.no} is ${job.status}.`);
  if (date > today()) throw rule('The date cannot be in the future.');
  const latest = store.get('SELECT result FROM inspections WHERE job_id = ? ORDER BY id DESC LIMIT 1', jobId);
  if (latest?.result !== 'passed') throw rule('Delivery needs a passed quality inspection (the latest one counts).');
  const totals = jobTotals(store, jobId);
  const available = totals.mm - totals.rejected - totals.delivered;
  if (meters > available) throw rule(`Only ${available / 1000} m of accepted fabric is available.`);
  const no = `DC-${String(store.next('delivery')).padStart(4, '0')}`;
  const id = store.insert('deliveries', { no, job_id: jobId, date, mm: meters, created_at: now() });
  audit(ctx, 'delivery.created', 'delivery', id, { no, job: job.no, mm: meters });
  return { id, no };
}

/** Figures for one job. Allowance and unexplained difference appear only under an approved rule. */
export function reconciliation(store, job) {
  const yarn = store.get(`SELECT COALESCE(-SUM(CASE WHEN type = 'issue' THEN g ELSE 0 END),0) AS issued,
    COALESCE(SUM(CASE WHEN type = 'return' THEN g ELSE 0 END),0) AS returned FROM moves WHERE job_id = ?`, job.id);
  const { mm } = jobTotals(store, job.id);
  const result = { issued: yarn.issued, returned: yarn.returned, mm };
  const rules = businessRules(store);
  if (rules.approved) {
    result.consumed = mulDiv(mm, rules.gramsPerM, 1000);
    result.difference = result.issued - result.returned - result.consumed;
    result.allowance = mulDiv(rules.wasteBase === 'issued' ? result.issued : result.consumed, rules.wasteBp, 10000);
    result.unexplained = result.difference - result.allowance;
    result.rules = { wasteBase: rules.wasteBase, wasteBp: rules.wasteBp, gramsPerM: rules.gramsPerM };
  }
  return result;
}

export function settleJob(ctx, id, { note }) {
  const { store } = ctx;
  const job = required(store.byId('jobs', id), 'Job');
  if (job.status !== 'completed') throw rule('Mark the job completed before settling it.');
  const figures = reconciliation(store, job);
  if (!figures.rules) throw rule('No approved wastage rule. Set it in Settings first.');
  store.insert('recons', { job_id: id, data: JSON.stringify(figures), note, at: now(), user_id: ctx.actor.id });
  // Cost still held in work in progress is recognised when the job closes.
  const open = balance(store, '1210', 'job_id', id);
  post(ctx, { date: today(), memo: `Close job ${job.no}`, source: 'settle', sourceId: id }, [['5000', open, { job_id: id }], ['1210', -open, { job_id: id }]]);
  store.set('jobs', id, { status: 'settled' });
  audit(ctx, 'job.settled', 'job', id, { note, figures });
  return { id };
}
