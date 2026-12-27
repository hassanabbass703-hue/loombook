// The 18-step factory scenario, driven through the HTTP API.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from '../fixtures/app.js';
import { today, mulDiv } from '../../server/services/core.js';

describe('yarn to payment, end to end', () => {
  let t;
  let owner;
  const date = today();
  const ids = {};
  before(async () => { t = await startApp(); owner = await t.setupOwner(); });
  after(async () => { await t.stop(); });

  const post = async (path, body, headers) => {
    const res = await owner.request('POST', `/api/${path}`, body, headers);
    assert.ok(res.status < 300, `${path}: ${res.status} ${res.text}`);
    return res.body;
  };
  const refused = async (path, body, pattern) => {
    const res = await owner.request('POST', `/api/${path}`, body);
    assert.equal(res.status, 409, `${path}: ${res.status} ${res.text}`);
    assert.match(res.body.error.message, pattern);
  };
  const get = async (path) => (await owner.request('GET', `/api/${path}`)).body;
  const items = async (entity) => (await get(`list/${entity}?pageSize=100`)).items;
  const checksPass = async () => {
    for (const check of (await get('statements')).checks) assert.ok(check.ok, check.name);
  };

  it('creates customer, supplier, job with required yarn', async () => {
    ids.customer = (await post('parties', { name: 'Test Customer', type: 'customer' })).id;
    ids.supplier = (await post('parties', { name: 'Test Supplier', type: 'supplier' })).id;
    await refused('parties', { name: 'test  customer', type: 'customer' }, /already exists/);
    ids.job = (await post('jobs', { partyId: ids.customer, fabric: 'Grey', planned: '9000', requiredYarn: '900', rate: '45', estimatedCost: '300000', due: date })).id;
    await post(`jobs/${ids.job}/status`, { status: 'approved' });
  });

  it('receives and allocates yarn with exact cost', async () => {
    ids.lot = (await post('lots', { code: 'L1', yarn: 'Cotton', count: '30', owner: 'mill', partyId: ids.supplier })).id;
    await post('moves', { type: 'receipt', date, lotId: ids.lot, weight: '1500', cost: '750000', ref: 'GRN-1' });
    await refused('moves', { type: 'receipt', date, lotId: ids.lot, weight: '1', cost: '1', ref: 'GRN-1' }, /already recorded/);
    await refused('moves', { type: 'issue', date, lotId: ids.lot, jobId: ids.job, weight: '1501' }, /Not enough stock/);
    await post('moves', { type: 'issue', date, lotId: ids.lot, jobId: ids.job, weight: '1000' });
    await refused('moves', { type: 'return', date, lotId: ids.lot, jobId: ids.job, weight: '1001' }, /Return exceeds/);
  });

  it('assigns loom and worker, records production once', async () => {
    await post('looms', { first: 1, last: 3, hall: 'A' });
    ids.loom = (await items('looms'))[0].id;
    ids.worker = (await post('workers', { name: 'Test Worker' })).id;
    const body = { date, shift: 'day', jobId: ids.job, rows: [{ loomId: ids.loom, workerId: ids.worker, meters: '9000', rejected: '100' }] };
    const first = await post('production', body, { 'idempotency-key': 'abc' });
    assert.deepEqual(await post('production', body, { 'idempotency-key': 'abc' }), first, 'a retry returns the same result');
    await refused('production', body, /Duplicate/);
    assert.equal((await items('production')).length, 1);
  });

  it('saves a bulk entry completely or not at all', async () => {
    const good = { loomId: ids.loom + 1, workerId: ids.worker, meters: '10' };
    await refused('production', { date, shift: 'day', jobId: ids.job, rows: [good, { ...good, loomId: ids.loom }] }, /Duplicate/);
    assert.equal((await items('production')).length, 1);
  });

  it('reconciles only under an approved rule', async () => {
    await post('moves', { type: 'return', date, lotId: ids.lot, jobId: ids.job, weight: '40' });
    await post(`jobs/${ids.job}/status`, { status: 'completed' });
    await refused(`jobs/${ids.job}/settle`, { note: 'x' }, /No approved wastage rule/);
    await post('rules', { payBasis: 'gross', wasteBase: 'consumed', wastePercent: '3', gramsPerMeter: '100', approved: true });
    const [recon] = await items('recons');
    assert.deepEqual([recon.consumed, recon.difference, recon.allowance, recon.unexplained], [900_000, 60_000, 27_000, 33_000]);
  });

  it('pays 850 m at Rs 12 less Rs 2,000 as Rs 8,200, and keeps history after a rate change', async () => {
    await post(`jobs/${ids.job}/status`, { status: 'in_progress' });
    const other = (await post('workers', { name: 'Second Worker' })).id;
    await post('production', { date, shift: 'night', jobId: ids.job, rows: [{ loomId: ids.loom, workerId: other, meters: '850' }] });
    const rate = (await post('rates', { rate: '12', from: '2020-01-01' })).id;
    await refused('wages', { workerId: other, from: date, to: date }, /No approved wage rate/);
    await post(`rates/${rate}/approve`, {});
    const wage = await post('wages', { workerId: other, from: date, to: date, kind: 'deduction', adjustment: '2000', note: 'advance' });
    assert.equal(wage.total, 820_000);
    await refused('wages', { workerId: other, from: date, to: date }, /No unpaid production/);
    await post(`wages/${wage.id}/approve`, {});
    const newer = (await post('rates', { rate: '99', from: '2020-01-02' })).id;
    await post(`rates/${newer}/approve`, {});
    assert.equal((await items('wages'))[0].total_paisa, 820_000);
    ids.wage = wage.id;
    await checksPass();
  });

  it('adds job cost, passes quality, delivers, invoices and receives payment', async () => {
    await post('expenses', { jobId: ids.job, date, category: 'Electricity', amount: '1000', account: '1000' });
    await refused('deliveries', { jobId: ids.job, date, meters: '100' }, /quality inspection/);
    await post('inspections', { jobId: ids.job, date, grade: 'A', result: 'passed' });
    await refused('deliveries', { jobId: ids.job, date, meters: '9751' }, /accepted fabric/);
    ids.delivery = (await post('deliveries', { jobId: ids.job, date, meters: '9000' })).id;
    const invoice = await post(`deliveries/${ids.delivery}/invoice`, { discount: '150000' });
    assert.equal(invoice.total, 25_500_000, '9000 x Rs 45 - Rs 150,000 = Rs 255,000');
    await refused(`deliveries/${ids.delivery}/invoice`, {}, /already invoiced/);
    await refused('payments', { partyId: ids.customer, date, amount: '255000.01', account: '1010', direction: 'in' }, /outstanding/);
    const payment = await post('payments', { partyId: ids.customer, date, amount: '255000', account: '1010', direction: 'in' });
    await post(`payments/${payment.id}/reverse`, { reason: 'bounced' });
    await refused(`payments/${payment.id}/reverse`, { reason: 'again' }, /already reversed/);
    await post('payments', { partyId: ids.customer, date, amount: '255000', account: '1010', direction: 'in' });
    await post(`wages/${ids.wage}/pay`, { account: '1000' });
    await post('payments', { partyId: ids.supplier, date, amount: '750000', account: '1010', direction: 'out' });
  });

  it('verifies accounting, inventory and audit history', async () => {
    await post(`jobs/${ids.job}/status`, { status: 'completed' });
    await post(`jobs/${ids.job}/settle`, { note: 'checked' });
    await checksPass();
    const s = await get('statements');
    const account = (code) => { const a = s.accounts.find((x) => x.code === code); return a.debit - a.credit; };
    assert.equal(account('1100'), 0);
    assert.equal(account('2000'), 0);
    assert.equal(account('1210'), 0, 'no cost left in work in progress after settlement');
    assert.equal(account('1200'), 27_000_000, '540 kg left of 1,500 kg that cost Rs 750,000');
    assert.equal(s.balanceSheet.assets, s.balanceSheet.liabilities + s.balanceSheet.equity);
    assert.equal((await items('lots'))[0].g, 540_000);
    const actions = t.app.db.prepare('SELECT DISTINCT action FROM audit_log').all().map((r) => r.action);
    for (const expected of ['stock.issue', 'production.recorded', 'wage.approved', 'invoice.posted', 'payment.reversed', 'job.settled']) assert.ok(actions.includes(expected), expected);
    assert.throws(() => t.app.db.exec('DELETE FROM journal_lines'), /immutable/);
    assert.throws(() => t.app.db.exec('UPDATE moves SET g = 1'), /append-only/);
  });

  it('serves reports, search and dashboard from the same records', async () => {
    assert.equal((await get(`report?from=${date}&to=${date}`)).byDay[0].mm, 9_850_000);
    assert.equal((await get('search?q=L1'))[0].type, 'lots');
    const overview = await get('overview');
    assert.equal(overview.money.cash, -100_000 - 820_000 + 25_500_000 - 75_000_000);
  });

  it('keeps money away from users without accounting permission', async () => {
    const supervisor = await t.userWithRole(owner, 'supervisor');
    const overview = (await supervisor.request('GET', '/api/overview')).body;
    assert.equal(overview.money, undefined);
    assert.equal(overview.jobs[0].rate_paisa, undefined);
    assert.equal(overview.jobs[0].cost_paisa, undefined);
    for (const [method, path] of [['GET', '/api/statements'], ['GET', '/api/list/journals'], ['POST', '/api/payments'], ['POST', '/api/wages/1/approve'], ['POST', '/api/rules'], ['POST', '/api/import']]) {
      assert.equal((await supervisor.request(method, path, {})).status, 403, path);
    }
    const hits = (await supervisor.request('GET', '/api/search?q=Test')).body;
    assert.ok(hits.every((h) => h.type === 'jobs' || h.type === 'workers'));
  });

  it('rounds without floating point error', () => {
    assert.equal(mulDiv(1_005, 100, 1000), 101);
    assert.equal(mulDiv(-1_005, 100, 1000), -101);
    assert.equal(mulDiv(9_000_000_000, 9_999_999, 1000), 89_999_991_000_000);
  });
});

describe('import from the original LoomBook.html', () => {
  let t;
  let owner;
  before(async () => { t = await startApp(); owner = await t.setupOwner(); });
  after(async () => { await t.stop(); });

  const backup = () => ({
    v: 1, demo: false, company: 'Old', rules: {}, seq: {}, audit: [],
    parties: [{ id: 1, name: 'Old Customer', type: 'Customer', active: true }],
    lots: [{ id: 1, code: 'OLD-1', yarn: 'Cotton', count: '20', owner: 'mill', party: null, reorder: 0 }],
    looms: [{ id: 1, no: 7, hall: 'A', group: '', status: 'stopped' }],
    workers: [{ id: 1, name: 'W', category: '' }],
    jobs: [{ id: 1, no: 'JOB-0004', party: 1, fabric: 'Grey', planned: 1000000, status: 'In Production' }],
    moves: [{ id: 1, date: '2026-01-01', lot: 1, type: 'receipt', g: 5000, ref: '', note: '' }],
    prod: [{ id: 1, date: '2026-01-02', shift: 'Day', loom: 1, job: 1, worker: 1, mm: 850000, rej: 0, void: '' }],
    rates: [], recons: [],
    wages: [{ id: 1, worker: 1, from: '2026-01-01', to: '2026-01-31', basis: 'gross', gross: 1020000, adj: 0, note: '', total: 1020000, status: 'Approved', lines: [{ prod: 1, mm: 850000, paisa: 1200, amount: 1020000 }] }],
  });
  const send = (data, dryRun) => owner.request('POST', '/api/import', { data, dryRun });
  const count = () => t.app.db.prepare('SELECT COUNT(*) AS n FROM parties').get().n;

  it('dry run reports matching totals and saves nothing', async () => {
    const res = await send(backup(), true);
    assert.equal(res.status, 200, res.text);
    assert.ok(res.body.checks.every((c) => c.source === c.imported));
    assert.equal(count(), 0);
  });

  it('a broken reference rolls everything back', async () => {
    const bad = backup();
    bad.prod[0].loom = 99;
    assert.equal((await send(bad, false)).status, 409);
    assert.equal(count(), 0);
  });

  it('imports once, carries the wage liability and continues numbering', async () => {
    assert.equal((await send(backup(), false)).status, 200);
    assert.equal((await send(backup(), false)).status, 409);
    const statements = (await owner.request('GET', '/api/statements')).body;
    assert.ok(statements.checks.every((c) => c.ok), JSON.stringify(statements.checks));
    const job = await owner.request('POST', '/api/jobs', { partyId: 1, fabric: 'x', planned: '1', rate: '1', due: '2027-01-01' });
    assert.equal(job.body.no, 'JOB-0005');
  });
});

describe('performance, loom detail and wage slip', () => {
  let t;
  before(async () => { t = await startApp(); });
  after(async () => { await t.stop(); });

  it('answers the owner and refuses a signed-out visitor', async () => {
    const owner = await t.setupOwner();
    const analytics = await owner.request('GET', '/api/analytics');
    assert.deepEqual([analytics.status, analytics.body.forecasts, analytics.body.workers], [200, [], []]);
    assert.equal((await owner.request('GET', '/api/loom?id=1')).body.days.length, 30);
    assert.equal((await owner.request('GET', '/api/wage-slip?id=1')).body.wage, null);
    for (const path of ['analytics', 'loom?id=1', 'wage-slip?id=1']) {
      assert.equal((await fetch(`${t.base}/api/${path}`)).status, 401, path);
    }
  });
});

describe('purchases, attendance, maintenance, theme and backup', () => {
  let t;
  let owner;
  const date = today();
  const post = async (path, body) => {
    const res = await owner.request('POST', `/api/${path}`, body);
    assert.ok(res.status < 300, `${path}: ${res.status} ${res.text}`);
    return res.body;
  };
  const refused = async (path, body, pattern) => {
    const res = await owner.request('POST', `/api/${path}`, body);
    assert.equal(res.status, 409, `${path}: ${res.status} ${res.text}`);
    assert.match(res.body.error.message, pattern);
  };
  const get = async (path) => (await owner.request('GET', `/api/${path}`)).body;
  before(async () => { t = await startApp(); owner = await t.setupOwner(); });
  after(async () => { await t.stop(); });

  it('receives a purchase order in parts and records the payable', async () => {
    const partyId = (await post('parties', { name: 'Spinner', type: 'supplier' })).id;
    const lotId = (await post('lots', { code: 'P1', yarn: 'Cotton', count: '20/1', owner: 'mill', partyId })).id;
    const order = await post('orders', { partyId, date, yarn: 'Cotton', count: '20/1', weight: '100', rate: '500', expected: date });
    await post(`orders/${order.id}/receive`, { lotId, weight: '40', date });
    await refused(`orders/${order.id}/receive`, { lotId, weight: '61', date }, /still due/);
    await post(`orders/${order.id}/receive`, { lotId, weight: '60', date });
    const [saved] = (await get('list/orders')).items;
    assert.deepEqual([saved.status, saved.received_g], ['received', 100_000]);
    const [lot] = (await get('list/lots')).items;
    assert.deepEqual([lot.g, lot.value], [100_000, 5_000_000]);
    const [party] = (await get('list/parties')).items;
    assert.equal(party.payable, 5_000_000);
    await refused(`orders/${order.id}/close`, { reason: 'x y z' }, /received/);
  });

  it('keeps one attendance mark per worker per day', async () => {
    const workerId = (await post('workers', { name: 'Aslam' })).id;
    await post('attendance', { date, rows: [{ workerId, status: 'absent' }] });
    await post('attendance', { date, rows: [{ workerId, status: 'present' }] });
    const [row] = await get(`attendance?date=${date}`);
    assert.deepEqual([row.status, row.present, row.absent], ['present', 1, 0]);
  });

  it('flags due maintenance and schedules the repeat when done', async () => {
    await post('looms', { first: 1, hall: 'A' });
    const loomId = (await get('list/looms')).items[0].id;
    const { id } = await post('maintenance', { loomId, title: 'Oiling', due: date, repeatDays: 30 });
    assert.ok((await get('insights')).some((i) => /Oiling/.test(i.title)));
    await post(`maintenance/${id}/done`, { date, cost: '250' });
    await refused(`maintenance/${id}/done`, { date }, /already done/);
    const tasks = (await get('list/maintenance')).items;
    assert.equal(tasks.length, 2);
    assert.equal(tasks.filter((m) => m.done_on).length, 1);
  });

  it('shares a company theme and gives the owner a real database backup', async () => {
    await post('theme', { accent: '#0f766e', theme: 'dark', side: 'navy', bg: 'weave', density: 'compact', corners: 'round' });
    assert.equal((await get('auth/session')).settings.theme.accent, '#0f766e');
    await refused('theme', { accent: 'redredr', theme: 'dark', side: 'navy', bg: 'weave', density: 'compact', corners: 'round' }, /colour/);
    const backup = await get('backup');
    assert.equal(Buffer.from(backup.data, 'base64').subarray(0, 15).toString(), 'SQLite format 3');
    for (const path of ['backup', 'attendance', 'list/orders']) assert.equal((await fetch(`${t.base}/api/${path}`)).status, 401, path);
  });
});

describe('loom meter readings', () => {
  let t;
  let owner;
  const date = today();
  const ids = {};
  const post = async (path, body) => {
    const res = await owner.request('POST', `/api/${path}`, body);
    assert.ok(res.status < 300, `${path}: ${res.status} ${res.text}`);
    return res.body;
  };
  const refused = async (path, body, pattern) => {
    const res = await owner.request('POST', `/api/${path}`, body);
    assert.equal(res.status, 409, res.text);
    assert.match(res.body.error.message, pattern);
  };
  const items = async (entity) => (await owner.request('GET', `/api/list/${entity}?pageSize=100`)).body.items;
  before(async () => {
    t = await startApp();
    owner = await t.setupOwner();
    const partyId = (await post('parties', { name: 'C', type: 'customer' })).id;
    ids.job = (await post('jobs', { partyId, fabric: 'Grey', planned: '900', rate: '45', due: date })).id;
    await post(`jobs/${ids.job}/status`, { status: 'approved' });
    await post('looms', { first: 1, hall: 'A' });
    ids.loom = (await items('looms'))[0].id;
    ids.worker = (await post('workers', { name: 'W' })).id;
  });
  after(async () => { await t.stop(); });

  it('derives meters from loom start and end readings', async () => {
    const row = (extra) => ({ date, shift: 'night', jobId: ids.job, rows: [{ loomId: ids.loom, workerId: ids.worker, ...extra }] });
    await refused('production', row({}), /Enter meters/);
    await refused('production', row({ startReading: '500' }), /both/);
    await refused('production', row({ startReading: '500', endReading: '400' }), /larger/);
    await refused('production', row({ startReading: '500', endReading: '512.5', meters: '12' }), /do not match/);
    const { ids: made } = await post('production', row({ startReading: '500', endReading: '512.5' }));
    const saved = (await items('production')).find((p) => p.id === made[0]);
    assert.deepEqual([saved.mm, saved.start_mm, saved.end_mm], [12500, 500000, 512500]);
    await post(`production/${made[0]}/cancel`, { reason: 'test entry' });
  });
});
