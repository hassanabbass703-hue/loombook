// Wage rates, wage statements, invoices, payments, job expenses and business rules.
import { rule, now, today, mulDiv, required, audit, post, reverse, balance, businessRules } from './core.js';
import { settingsRepository } from '../repositories/auditRepository.js';
import { jobTotals } from './productionService.js';

export function createRate(ctx, input) {
  if (input.workerId) required(ctx.store.byId('workers', input.workerId), 'Worker');
  if (input.loomId) required(ctx.store.byId('looms', input.loomId), 'Loom');
  if (input.jobId) required(ctx.store.byId('jobs', input.jobId), 'Job');
  const id = ctx.store.insert('rates', {
    paisa: input.rate, from_date: input.from, worker_id: input.workerId || null, loom_id: input.loomId || null,
    job_id: input.jobId || null, fabric: input.fabric || '', created_at: now(),
  });
  audit(ctx, 'wage_rate.created', 'rate', id, { paisa: input.rate });
  return { id };
}

export function approveRate(ctx, id) {
  const rate = required(ctx.store.byId('rates', id), 'Rate');
  if (rate.approved_by) throw rule('This rate is already approved.');
  ctx.store.set('rates', id, { approved_by: ctx.actor.id });
  audit(ctx, 'wage_rate.approved', 'rate', id, { paisa: rate.paisa });
  return { id };
}

/** Most specific approved rate wins; newest date within a rule; a tie between rules blocks payment. */
function rateFor(rates, entry) {
  const match = rates.filter((r) => r.from_date <= entry.date
    && (!r.worker_id || r.worker_id === entry.worker_id) && (!r.loom_id || r.loom_id === entry.loom_id)
    && (!r.job_id || r.job_id === entry.job_id) && (!r.fabric || r.fabric.toLowerCase() === entry.fabric.toLowerCase()));
  if (!match.length) throw rule(`No approved wage rate for ${entry.date} (entry #${entry.id}).`);
  const weight = (r) => [r.worker_id, r.loom_id, r.job_id, r.fabric].filter(Boolean).length;
  const scope = (r) => [r.worker_id, r.loom_id, r.job_id, r.fabric.toLowerCase()].join('|');
  match.sort((a, b) => weight(b) - weight(a) || b.from_date.localeCompare(a.from_date) || b.id - a.id);
  if (match.some((r) => weight(r) === weight(match[0]) && scope(r) !== scope(match[0]))) {
    throw rule(`Two different wage rates match entry #${entry.id}. Make one rule more specific.`);
  }
  return match[0];
}

export function createWage(ctx, input) {
  const { store } = ctx;
  const { payBasis } = businessRules(store);
  if (!payBasis) throw rule('Choose the payable meters basis in Settings first.');
  required(store.byId('workers', input.workerId), 'Worker');
  if (input.from > input.to) throw rule('"From" is after "To".');
  const entries = store.all(`SELECT p.*, j.fabric FROM production p JOIN jobs j ON j.id = p.job_id
    WHERE p.worker_id = ? AND p.date BETWEEN ? AND ? AND p.void_reason = ''
    AND NOT EXISTS (SELECT 1 FROM wage_lines w WHERE w.production_id = p.id AND w.active = 1) ORDER BY p.date, p.id`,
  input.workerId, input.from, input.to);
  if (!entries.length) throw rule('No unpaid production for this worker and period.');
  const rates = store.all('SELECT * FROM rates WHERE approved_by IS NOT NULL');
  const lines = entries.map((entry) => {
    const rate = rateFor(rates, entry);
    const mm = payBasis === 'gross' ? entry.mm : entry.mm - entry.rej_mm;
    return { production_id: entry.id, mm, rate_paisa: rate.paisa, amount_paisa: mulDiv(mm, rate.paisa, 1000) };
  });
  const gross = lines.reduce((sum, l) => sum + l.amount_paisa, 0);
  const adjustment = (input.adjustment || 0) * (input.kind === 'bonus' ? 1 : -1);
  if (adjustment && !input.note) throw rule('An adjustment needs a reason.');
  if (gross + adjustment < 0) throw rule('The deduction is larger than the wage.');
  const id = store.insert('wages', {
    worker_id: input.workerId, from_date: input.from, to_date: input.to, basis: payBasis, gross_paisa: gross,
    adj_paisa: adjustment, note: input.note || '', total_paisa: gross + adjustment, status: 'draft', created_at: now(),
  });
  for (const line of lines) store.insert('wage_lines', { ...line, wage_id: id });
  audit(ctx, 'wage.drafted', 'wage', id, { gross, adjustment });
  return { id, total: gross + adjustment };
}

export function approveWage(ctx, id) {
  const { store } = ctx;
  const wage = required(store.byId('wages', id), 'Wage statement');
  if (wage.status !== 'draft') throw rule(`The statement is ${wage.status}.`);
  const byJob = store.all(`SELECT p.job_id, SUM(l.amount_paisa) AS amount FROM wage_lines l
    JOIN production p ON p.id = l.production_id WHERE l.wage_id = ? GROUP BY p.job_id`, id);
  post(ctx, { date: today(), memo: `Wage statement #${id}`, source: 'wage', sourceId: id }, [
    ...byJob.map((j) => {
      const settled = store.byId('jobs', j.job_id).status === 'settled';
      return [settled ? '5000' : '1210', j.amount, { job_id: j.job_id }];
    }),
    ['6100', wage.adj_paisa],
    ['2100', -wage.total_paisa],
  ]);
  store.set('wages', id, { status: 'approved' });
  audit(ctx, 'wage.approved', 'wage', id, { total: wage.total_paisa });
  return { id };
}

export function cancelWage(ctx, id, { reason }) {
  const wage = required(ctx.store.byId('wages', id), 'Wage statement');
  if (!['draft', 'approved'].includes(wage.status)) throw rule(`A ${wage.status} statement cannot be cancelled.`);
  const jobs = ctx.store.all('SELECT DISTINCT p.job_id FROM wage_lines l JOIN production p ON p.id = l.production_id WHERE l.wage_id = ?', id);
  if (wage.status === 'approved' && jobs.some((j) => ctx.store.byId('jobs', j.job_id).status === 'settled')) throw rule('A job on this statement is already settled.');
  reverse(ctx, 'wage', id, today(), `Cancel wage statement #${id}`);
  ctx.store.set('wages', id, { status: 'cancelled' });
  ctx.store.run('UPDATE wage_lines SET active = 0 WHERE wage_id = ?', id);
  audit(ctx, 'wage.cancelled', 'wage', id, { reason });
  return { id };
}

export function payWage(ctx, id, { account }) {
  const wage = required(ctx.store.byId('wages', id), 'Wage statement');
  if (wage.status !== 'approved') throw rule('Only an approved statement can be paid.');
  post(ctx, { date: today(), memo: `Wages paid #${id}`, source: 'wage_payment', sourceId: id }, [['2100', wage.total_paisa], [account, -wage.total_paisa]]);
  ctx.store.set('wages', id, { status: 'paid' });
  audit(ctx, 'wage.paid', 'wage', id, { total: wage.total_paisa, account });
  return { id };
}

export function invoiceDelivery(ctx, id, { discount = 0 }) {
  const { store } = ctx;
  const delivery = required(store.byId('deliveries', id), 'Delivery');
  if (delivery.invoiced) throw rule('This delivery is already invoiced.');
  const job = store.byId('jobs', delivery.job_id);
  const total = mulDiv(delivery.mm, job.rate_paisa, 1000) - discount;
  if (total <= 0) throw rule('The invoice total must be more than zero. Check the job rate and discount.');
  const tags = { party_id: job.party_id, job_id: job.id };
  post(ctx, { date: today(), memo: `Invoice for ${delivery.no}`, source: 'invoice', sourceId: id }, [['1100', total, tags], ['4000', -total, tags]]);
  // Move the matching share of the job's cost from work in progress to cost of jobs.
  const totals = jobTotals(store, job.id);
  const uninvoiced = totals.mm - totals.rejected - store.value('SELECT COALESCE(SUM(mm),0) FROM deliveries WHERE job_id = ? AND invoiced = 1', job.id);
  const open = balance(store, '1210', 'job_id', job.id);
  const share = uninvoiced > delivery.mm ? mulDiv(open, delivery.mm, uninvoiced) : open;
  post(ctx, { date: today(), memo: `Cost of ${delivery.no}`, source: 'invoice', sourceId: id }, [['5000', share, { job_id: job.id }], ['1210', -share, { job_id: job.id }]]);
  store.set('deliveries', id, { invoiced: 1 });
  audit(ctx, 'invoice.posted', 'delivery', id, { total, discount });
  return { id, total };
}

export function recordPayment(ctx, { partyId, date, amount, account, direction }) {
  const { store } = ctx;
  required(store.byId('parties', partyId), 'Party');
  if (date > today()) throw rule('The date cannot be in the future.');
  const control = direction === 'in' ? '1100' : '2000';
  const open = balance(store, control, 'party_id', partyId) * (direction === 'in' ? 1 : -1);
  if (amount > open) throw rule(`The outstanding balance is only Rs ${(Math.max(open, 0) / 100).toFixed(2)}. Advances are not supported yet.`);
  const paymentId = store.next('payment');
  const signed = direction === 'in' ? amount : -amount;
  post(ctx, { date, memo: direction === 'in' ? 'Customer payment' : 'Supplier payment', source: 'payment', sourceId: paymentId },
    [[account, signed], [control, -signed, { party_id: partyId }]]);
  audit(ctx, 'payment.recorded', 'payment', paymentId, { partyId, amount, direction });
  return { id: paymentId };
}

export function reversePayment(ctx, id, { reason }) {
  if (!reverse(ctx, 'payment', id, today(), `Reversal: ${reason}`)) throw rule('This payment does not exist or is already reversed.');
  audit(ctx, 'payment.reversed', 'payment', id, { reason });
  return { id };
}

export function addJobExpense(ctx, { jobId, date, category, amount, account, note = '' }) {
  const job = required(ctx.store.byId('jobs', jobId), 'Job');
  if (['draft', 'settled', 'cancelled'].includes(job.status)) throw rule(`Job ${job.no} is ${job.status}.`);
  const id = ctx.store.next('expense');
  post(ctx, { date, memo: `${category}: ${job.no}${note ? ` (${note})` : ''}`, source: 'expense', sourceId: id }, [['1210', amount, { job_id: jobId }], [account, -amount]]);
  audit(ctx, 'expense.posted', 'expense', id, { job: job.no, category, amount });
  return { id };
}

export function saveRules(ctx, input) {
  const next = { payBasis: input.payBasis, wasteBase: input.wasteBase, wasteBp: input.wastePercent, gramsPerM: input.gramsPerMeter, approved: input.approved ? '1' : '0' };
  if (input.approved && (!next.wasteBase || next.wasteBp === undefined || !next.gramsPerM)) throw rule('Fill base, percentage and grams per meter before approving.');
  const before = businessRules(ctx.store);
  for (const [key, value] of Object.entries(next)) {
    if (value === undefined || value === '') ctx.store.run('DELETE FROM settings WHERE key = ?', `rule.${key}`);
    else settingsRepository.set(ctx.db, `rule.${key}`, String(value), ctx.actor.id);
  }
  audit(ctx, 'rules.changed', 'settings', null, { before, after: businessRules(ctx.store) });
  return businessRules(ctx.store);
}
