// One entry per business operation: route, permission, input schema and service call.
// Changes run inside a single database transaction (see app.js).
import * as v from '../validators/index.js';
import * as inventory from '../services/inventoryService.js';
import * as production from '../services/productionService.js';
import * as finance from '../services/financeService.js';
import * as insight from '../services/insightService.js';
import * as ops from '../services/operationsService.js';
import { createBackup } from '../services/backupService.js';
import { readFileSync, rmSync } from 'node:fs';
import { basename } from 'node:path';
import { rule, today, audit } from '../services/core.js';
import { importLegacy } from '../services/importService.js';
import { forbidden, notFound } from '../utils/errors.js';

const o = v.optional;
const name = v.text(1, 120);
const note = v.text(1, 300);
const free = o(v.text(0, 300));
const id = v.positiveInt;
// Upper limits stop one typing mistake from producing totals too large to calculate.
const MAX = { weight: 1e10, meters: 1e10, rowMeters: 1e8, reading: 1e11, money: 1e12, rate: 1e8 };
const weight = v.decimal(3, { max: MAX.weight });
const meters = v.decimal(3, { max: MAX.meters });
const money = v.decimal(2, { max: MAX.money });
const zeroMoney = v.decimal(2, { zero: true, max: MAX.money });
const price = v.decimal(2, { max: MAX.rate });
const zeroWeight = v.decimal(3, { zero: true, max: MAX.weight });
const account = v.oneOf(['1000', '1010']);

const change = (op, path, access, schema, run, extra = {}) => ({ method: 'POST', path: `/api/${path}`, access, handler: op, schema, run, tx: true, status: 201, ...extra });
const withId = (fn) => (ctx, input, params) => fn(ctx, v.parseId(params.id), input);

export const CHANGES = [
  change('party', 'parties', 'parties.manage', { name, type: v.oneOf(['customer', 'supplier', 'both', 'other']), phone: free, address: free, terms: free, creditLimit: o(zeroMoney) }, inventory.createParty),
  change('partyActive', 'parties/:id/active', 'parties.manage', { active: v.boolean }, withId(inventory.setPartyActive)),
  change('lot', 'lots', 'inventory.manage', { code: v.text(1, 40), yarn: name, count: v.text(1, 30), owner: v.oneOf(['mill', 'customer']), partyId: o(id), location: free, reorder: o(zeroWeight) }, inventory.createLot),
  change('move', 'moves', 'inventory.manage', { type: v.oneOf(['receipt', 'issue', 'return']), date: v.date, lotId: id, jobId: o(id), weight, cost: o(zeroMoney), ref: free, note: free }, inventory.moveStock),
  change('adjust', 'adjustments', 'inventory.adjust', { date: v.date, lotId: id, weight: v.decimal(3, { negative: true, max: MAX.weight }), note, ref: free }, (ctx, input) => inventory.moveStock(ctx, { ...input, type: 'adjust' })),
  change('job', 'jobs', 'jobs.manage', { partyId: id, fabric: name, planned: meters, requiredYarn: o(zeroWeight), rate: v.decimal(2, { zero: true, max: MAX.rate }), estimatedCost: o(zeroMoney), due: v.date }, production.createJob),
  change('jobStatus', 'jobs/:id/status', 'jobs.approve', { status: v.oneOf(['approved', 'cancelled', 'completed', 'in_progress']) }, withId(production.changeJobStatus)),
  change('settle', 'jobs/:id/settle', 'jobs.approve', { note }, withId(production.settleJob)),
  change('looms', 'looms', 'looms.manage', { first: id, last: o(id), hall: name, group: free }, production.createLooms),
  change('loomStatus', 'looms/:id/status', 'looms.manage', { status: v.oneOf(['running', 'idle', 'maintenance']), note: free }, withId(production.setLoomStatus)),
  change('worker', 'workers', 'workers.manage', { name, category: free }, production.createWorker),
  change('production', 'production', 'production.record', { date: v.date, shift: v.oneOf(['day', 'night']), jobId: id, rows: v.rows({ loomId: id, workerId: id, meters: o(v.decimal(3, { max: MAX.rowMeters })), startReading: o(v.decimal(3, { zero: true, max: MAX.reading })), endReading: o(v.decimal(3, { zero: true, max: MAX.reading })), rejected: o(v.decimal(3, { zero: true, max: MAX.rowMeters })) }) }, production.recordProduction),
  change('voidProduction', 'production/:id/cancel', 'production.correct', { reason: note }, withId(production.voidProduction)),
  change('inspect', 'inspections', 'quality.record', { jobId: id, date: v.date, grade: v.text(1, 30), result: v.oneOf(['passed', 'failed']), notes: free }, production.inspect),
  change('deliver', 'deliveries', 'sales.manage', { jobId: id, date: v.date, meters }, production.deliver),
  change('invoice', 'deliveries/:id/invoice', 'accounting.post', { discount: o(zeroMoney) }, withId(finance.invoiceDelivery)),
  change('payment', 'payments', 'accounting.post', { partyId: id, date: v.date, amount: money, account, direction: v.oneOf(['in', 'out']) }, finance.recordPayment),
  change('reversePayment', 'payments/:id/reverse', 'accounting.post', { reason: note }, withId(finance.reversePayment)),
  change('expense', 'expenses', 'accounting.post', { jobId: id, date: v.date, category: v.oneOf(['Electricity', 'Overhead', 'Processing', 'Other']), amount: money, account, note: free }, finance.addJobExpense),
  change('rate', 'rates', 'wages.manage', { rate: price, from: v.date, workerId: o(id), loomId: o(id), jobId: o(id), fabric: free }, finance.createRate),
  change('approveRate', 'rates/:id/approve', 'wages.rates_approve', {}, (ctx, input, params) => finance.approveRate(ctx, v.parseId(params.id))),
  change('wage', 'wages', 'wages.manage', { workerId: id, from: v.date, to: v.date, kind: o(v.oneOf(['bonus', 'deduction'])), adjustment: o(zeroMoney), note: free }, finance.createWage),
  change('approveWage', 'wages/:id/approve', 'wages.approve', {}, (ctx, input, params) => finance.approveWage(ctx, v.parseId(params.id))),
  change('cancelWage', 'wages/:id/cancel', 'wages.approve', { reason: note }, withId(finance.cancelWage)),
  change('payWage', 'wages/:id/pay', 'accounting.post', { account }, withId(finance.payWage)),
  change('rules', 'rules', 'settings.manage', { payBasis: v.oneOf(['', 'gross', 'accepted']), wasteBase: v.oneOf(['', 'consumed', 'issued']), wastePercent: o(v.decimal(2, { zero: true, max: 10000 })), gramsPerMeter: o(v.decimal(0, { max: 10_000 })), approved: v.boolean }, finance.saveRules),
  change('order', 'orders', 'inventory.manage', { partyId: id, date: v.date, yarn: name, count: v.text(1, 30), weight, rate: price, expected: v.date, note: free }, ops.createOrder),
  change('receiveOrder', 'orders/:id/receive', 'inventory.manage', { lotId: id, weight, date: v.date, ref: free }, withId(ops.receiveOrder)),
  change('closeOrder', 'orders/:id/close', 'inventory.manage', { reason: note }, withId(ops.closeOrder)),
  change('attendance', 'attendance', 'workers.manage', { date: v.date, rows: v.rows({ workerId: id, status: v.oneOf(['present', 'absent', 'leave', 'half']) }) }, ops.markAttendance),
  change('maintenance', 'maintenance', 'looms.manage', { loomId: id, title: name, due: v.date, repeatDays: o(v.intUpTo(3650)) }, ops.scheduleMaintenance),
  change('doneMaintenance', 'maintenance/:id/done', 'looms.manage', { date: v.date, cost: o(zeroMoney), note: free }, withId(ops.completeMaintenance)),
  change('companyTheme', 'theme', 'settings.manage', { accent: v.text(7, 7), theme: v.oneOf(['light', 'dark', 'system']), side: v.oneOf(['navy', 'color', 'light']), bg: v.oneOf(['aurora', 'weave', 'plain']), density: v.oneOf(['comfortable', 'compact']), corners: v.oneOf(['sharp', 'soft', 'round']), tagline: free }, (ctx, input) => {
    if (!/^#[0-9a-fA-F]{6}$/.test(input.accent)) throw rule('Choose a valid colour.');
    ctx.store.run('INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by',
      'theme', JSON.stringify(input), new Date().toISOString(), ctx.actor.id);
    audit(ctx, 'theme.updated', 'settings', null, input);
    return input;
  }),
  change('import', 'import', 'data.import', { data: v.object, dryRun: v.boolean }, importLegacy, { bodyLimit: 5 * 1024 * 1024, status: 200 }),
];

const LIST_ACCESS = {
  parties: 'parties.view', lots: 'inventory.view', moves: 'inventory.view', jobs: 'jobs.view', looms: 'looms.view', loomEvents: 'looms.view',
  workers: 'workers.view', production: 'production.view', inspections: 'jobs.view', deliveries: 'jobs.view', rates: 'wages.view', wages: 'wages.view',
  recons: 'reports.view', journals: 'accounting.view', orders: 'inventory.view', maintenance: 'looms.view',
};

const read = (op, path, access, run) => ({ method: 'GET', path: `/api/${path}`, access, handler: op, run });
const can = (ctx) => (code) => ctx.actor.permissions.has(code);
const search = (query) => String(query.get('q') || '').slice(0, 80);

export const READS = [
  ...Object.entries(LIST_ACCESS).map(([entity, access]) => read(`list_${entity}`, `list/${entity}`, access,
    (ctx, query) => insight.list(ctx.store, entity, can(ctx), { ...v.parsePage(query), q: search(query) }))),
  read('overview', 'overview', 'dashboard.view', (ctx) => insight.dashboard(ctx.store, can(ctx))),
  read('options', 'options', 'session', (ctx) => {
    const all = insight.options(ctx.store);
    // Names only. A form choice is also needed by whoever performs the action that uses it
    // (issuing yarn needs job numbers; preparing wages needs workers and looms).
    const allowed = { parties: ['parties.view'], lots: ['inventory.view'], jobs: ['jobs.view', 'inventory.manage'], looms: ['looms.view', 'wages.manage'], workers: ['workers.view', 'wages.manage'] };
    for (const [key, permissions] of Object.entries(allowed)) if (!permissions.some(can(ctx))) all[key] = [];
    return all;
  }),
  read('attendanceSheet', 'attendance', 'workers.view', (ctx, query) => ops.attendanceFor(ctx.store, v.validate({ date: query.get('date') || today() }, { date: v.date }).date)),
  read('backup', 'backup', 'backup.download', async (ctx) => {
    const file = await createBackup(ctx.config.databaseFile, ctx.config.backupDir);
    const data = readFileSync(file).toString('base64');
    const name = basename(file);
    rmSync(file, { force: true });
    audit(ctx, 'backup.downloaded', 'backup', null, { name });
    return { name, data };
  }),
  read('analytics', 'analytics', 'reports.view', (ctx) => insight.analytics(ctx.store)),
  read('loomDetail', 'loom', 'production.view', (ctx, query) => insight.loomDetail(ctx.store, v.parseId(query.get('id')))),
  read('wageSlip', 'wage-slip', 'wages.view', (ctx, query) => insight.wageSlip(ctx.store, v.parseId(query.get('id')))),
  read('insights', 'insights', 'dashboard.view', (ctx) => insight.insights(ctx.store, can(ctx))),
  read('report', 'report', 'reports.view', (ctx, query) => insight.report(ctx.store, v.validate({ from: query.get('from'), to: query.get('to') }, { from: v.date, to: v.date }))),
  read('statements', 'statements', 'accounting.view', (ctx) => ({ ...insight.statements(ctx.store), checks: insight.integrity(ctx.store) })),
  read('search', 'search', 'session', (ctx, query) => {
    const q = search(query);
    if (!q) return [];
    return [['parties', 'parties', 'name'], ['jobs', 'jobs', 'no'], ['lots', 'yarn', 'code'], ['workers', 'workers', 'name']]
      .filter(([entity]) => can(ctx)(LIST_ACCESS[entity]))
      .flatMap(([entity, page, label]) => insight.list(ctx.store, entity, () => false, { q, page: 1, pageSize: 5 }).items.map((row) => ({ page, q: row[label], label: row[label], type: entity })));
  }),
];

export const OPERATIONS = [...CHANGES, ...READS];

export function runOperation(operation, ctx, { body, params, query }) {
  if (!operation) throw notFound();
  if (operation.method === 'GET') return operation.run(ctx, query);
  if (operation.handler === 'rules' && !ctx.actor.permissions.has('settings.manage')) throw forbidden();
  return operation.run(ctx, v.validate(body, operation.schema), params);
}
