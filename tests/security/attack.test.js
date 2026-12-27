// Attacks every route: signed out, wrong role, forged requests, junk input and races.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { startApp, PASSWORD, NEW_PASSWORD } from '../fixtures/app.js';
import { ROUTES } from '../../server/routes/index.js';
import { DEFAULT_ROLES } from '../../server/config/permissions.js';
import { OPERATIONS } from '../../server/controllers/operations.js';
import { today } from '../../server/services/core.js';

const url = (route, id = 1) => route.path.replace(/:\w+/g, id);
const JUNK = [
  null, [], 1, 'text', {}, { a: 1 }, { __proto__x: 1 }, '{"__proto__":{"admin":true}}', '{"constructor":{"prototype":{"x":1}}}',
  { id: -1, name: 'x'.repeat(5000) }, { date: '2026-13-45', weight: '1e9', amount: '-5', rows: 'no' },
  { rows: [null] }, { rows: [1, 2] }, { rows: [[]] }, { partyId: '1 OR 1=1', lotId: {}, jobId: [], active: 'yes' },
  { data: { v: 1 }, dryRun: true }, { permissions: ['*'] }, { overrides: { '__proto__': true } }, '{"broken', '[' .repeat(20000),
];

describe('attack tests on every route', () => {
  let t;
  let owner;
  const people = {};
  before(async () => {
    t = await startApp({ loginMaxPerIp: 1000 });
    owner = await t.setupOwner();
    for (const role of DEFAULT_ROLES.filter((r) => !r.isOwner)) people[role.code] = await t.userWithRole(owner, role.code);
    const post = (path, body) => owner.request('POST', `/api/${path}`, body);
    await post('parties', { name: 'Cust', type: 'customer' });
    await post('parties', { name: 'Supp', type: 'supplier' });
    await post('lots', { code: 'L1', yarn: 'Cotton', count: '30', owner: 'mill', partyId: 2 });
    await post('moves', { type: 'receipt', date: today(), lotId: 1, weight: '100', cost: '5000' });
    await post('workers', { name: 'Ali' });
    await post('looms', { first: 1, last: 2, hall: 'A' });
  });
  after(async () => { await t.stop(); });

  it('refuses every private route to a signed-out visitor', async () => {
    const anon = t.client();
    for (const route of ROUTES.filter((r) => r.access !== 'public')) {
      const res = await anon.request(route.method, url(route), {});
      assert.equal(res.status, 401, `${route.method} ${route.path} -> ${res.status}`);
    }
  });

  it('gives each role only what its permissions allow', async () => {
    for (const [code, person] of Object.entries(people)) {
      const { permissions } = (await person.request('GET', '/api/auth/session')).body;
      for (const route of ROUTES.filter((r) => !['public', 'session'].includes(r.access) && !permissions.includes(r.access))) {
        const res = await person.request(route.method, url(route), {});
        assert.equal(res.status, 403, `${code} ${route.method} ${route.path} -> ${res.status}`);
      }
    }
  });

  it('blocks forged requests: no token, wrong token, foreign origin, foreign host', async () => {
    for (const route of ROUTES.filter((r) => r.method !== 'GET' && r.access !== 'public')) {
      for (const headers of [{ 'x-csrf-token': '' }, { 'x-csrf-token': 'x'.repeat(43) }, { origin: 'http://evil.example' }, { origin: 'null' }]) {
        const res = await owner.request(route.method, url(route), {}, headers);
        assert.equal(res.status, 403, `${route.path} ${JSON.stringify(headers)} -> ${res.status}`);
      }
    }
    const status = await new Promise((done, fail) => {
      const req = request(`${t.base}/api/health`, { headers: { host: 'evil.example' } }, (res) => { res.resume(); done(res.statusCode); });
      req.on('error', fail); req.end();
    });
    assert.equal(status, 421);
  });

  it('never crashes on junk input', async () => {
    for (const route of ROUTES.filter((r) => r.method !== 'GET' && !['/api/auth/logout', '/api/auth/password'].includes(r.path))) {
      for (const id of ['1', '999999999', '0', '-1', 'abc', '1;DROP%20TABLE%20users', '%00', '9'.repeat(40)]) {
        for (const body of route.path.includes(':') ? [{}, { reason: 'r', date: today() }] : JUNK) {
          const res = await owner.request(route.method, url(route, id), body);
          assert.ok(res.status < 500, `${route.method} ${url(route, id)} ${JSON.stringify(body)?.slice(0, 80)} -> ${res.status} ${res.text}`);
          if (!route.path.includes(':')) break;
        }
        if (!route.path.includes(':')) break;
      }
      if (!route.path.includes(':')) {
        for (const body of JUNK) {
          const res = await owner.request(route.method, route.path, body);
          assert.ok(res.status < 500, `${route.method} ${route.path} ${JSON.stringify(body)?.slice(0, 80)} -> ${res.status}`);
        }
      }
    }
    const queries = ['', '?page=-1', '?page=abc', '?pageSize=100000', "?q=' OR 1=1 --", '?q=%00%25_', '?id=abc', '?id=999999', '?date=xx', '?from=1&to=2', '?action=' + 'a'.repeat(500), '?page=1000000&pageSize=100'];
    for (const route of ROUTES.filter((r) => r.method === 'GET')) {
      for (const query of queries) {
        const res = await owner.request('GET', url(route) + query);
        assert.ok(res.status < 500, `GET ${route.path}${query} -> ${res.status} ${res.text}`);
      }
    }
  });

  it('never crashes when single fields of real forms are hostile', async () => {
    const good = (key) => (/date|due|from|to|expected/.test(key) ? today() : /Id$/.test(key) ? 1 : key === 'rows' ? [{ loomId: 1, workerId: 1, status: 'present', meters: '1' }] : key === 'data' ? {} : /active|approved|dryRun/.test(key) ? true : '1');
    const bad = ['', ' ', 'x', '0', '-1', '99999999999999999999', '9999999999.999', 1e308, -1, 0, 9007199254740991, null, true, [], [null], {}, '2999-01-01', '0000-00-00', '\u0000', 'a'.repeat(10000)];
    for (const op of OPERATIONS.filter((o) => o.method === 'POST')) {
      for (const key of Object.keys(op.schema)) {
        for (const value of bad) {
          const body = Object.fromEntries(Object.keys(op.schema).map((k) => [k, good(k)]));
          body[key] = value;
          const res = await owner.request('POST', url(op), body);
          assert.ok(res.status < 500, `${op.path} ${key}=${JSON.stringify(value)?.slice(0, 40)} -> ${res.status} ${res.text}`);
        }
      }
    }
  });

  it('refuses damaged import files without crashing', async () => {
    const fresh = await startApp();
    const boss = await fresh.setupOwner();
    try {
    const empty = { v: 1, parties: [], lots: [], moves: [], looms: [], workers: [], jobs: [], prod: [], rates: [], wages: [], recons: [] };
    for (const key of Object.keys(empty).filter((k) => k !== 'v')) {
      for (const row of [null, 1, 'x', [], {}, { id: 1 }, { id: {}, name: [], status: 5, lines: 3 }]) {
        const res = await boss.request('POST', '/api/import', { data: { ...empty, [key]: [row] }, dryRun: false });
        const count = fresh.app.db.prepare('SELECT COUNT(*) AS n FROM parties').get().n;
        assert.ok(res.status < 500, `import ${key} ${JSON.stringify(row)} -> ${res.status}`);
        assert.notEqual(res.status, 200, `damaged ${key} row ${JSON.stringify(row)} was accepted (${count})`);
      }
    }
    } finally { await fresh.stop(); }
  });

  it('keeps hostile text as plain text', async () => {
    const names = ["Robert'); DROP TABLE parties;--", '<img src=x onerror=alert(1)>', '=HYPERLINK("http://evil")'];
    for (const name of names) assert.equal((await owner.request('POST', '/api/parties', { name, type: 'other' })).status, 201);
    const { items } = (await owner.request('GET', '/api/list/parties?pageSize=100')).body;
    for (const name of names) assert.ok(items.some((p) => p.name === name), name);
    assert.equal(t.app.db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 5);
  });

  it('does not serve files outside the public folder', async () => {
    for (const path of ['/../server.js', '/..%2fserver.js', '/%2e%2e/%2e%2e/package.json', '/%2e%2e%5cserver.js', '/database/data/loombook.db', '/.env', '//etc/passwd', '/%ff', '/index.html%00.db']) {
      const res = await new Promise((done, fail) => {
        const u = new URL(t.base);
        const req = request({ host: u.hostname, port: u.port, path }, (r) => { let text = ''; r.on('data', (c) => { text += c; }); r.on('end', () => done({ status: r.statusCode, text })); });
        req.on('error', fail); req.end();
      });
      assert.ok(res.status === 404 || res.status === 400, `${path} -> ${res.status}`);
    }
  });

  it('rejects oversized bodies and refuses to double-spend under parallel requests', async () => {
    const big = JSON.stringify({ username: 'owner', password: 'x'.repeat(100_000) });
    assert.equal((await t.client().request('POST', '/api/auth/login', big)).status, 413);
    const issue = await Promise.all(Array.from({ length: 10 }, () => owner.request('POST', '/api/adjustments', { date: today(), lotId: 1, weight: '-30', note: 'race' })));
    assert.equal(issue.filter((r) => r.status === 201).length, 3, 'only as much as is in stock');
  });

  it('ends sessions on logout, password change and deactivation', async () => {
    const a = t.client();
    await a.login('supervisor', NEW_PASSWORD);
    const stolen = a.cookie;
    await a.request('POST', '/api/auth/logout');
    const thief = t.client();
    thief.cookie = stolen;
    assert.equal((await thief.request('GET', '/api/list/looms')).status, 401);

    const b = t.client();
    const c = t.client();
    await b.login('supervisor', NEW_PASSWORD);
    await c.login('supervisor', NEW_PASSWORD);
    assert.equal((await b.request('POST', '/api/auth/password', { currentPassword: NEW_PASSWORD, newPassword: PASSWORD })).status, 200);
    assert.equal((await c.request('GET', '/api/list/looms')).status, 401);

    await owner.request('PATCH', `/api/users/${people.accountant.id}`, { isActive: false });
    assert.equal((await people.accountant.request('GET', '/api/list/parties')).status, 401);
  });

  it('locks an account after repeated wrong passwords, even in parallel', async () => {
    const tries = await Promise.all(Array.from({ length: 12 }, () => t.client().request('POST', '/api/auth/login', { username: 'manager', password: 'wrong-password' })));
    assert.equal(tries.filter((r) => r.status === 401).length, 5);
    assert.equal(tries.filter((r) => r.status === 429).length, 7);
    assert.equal((await t.client().request('POST', '/api/auth/login', { username: 'manager', password: NEW_PASSWORD })).status, 429);
  });

  it('sends protective headers and never leaks password data', async () => {
    const res = await owner.request('GET', '/api/users');
    assert.doesNotMatch(res.text, /scrypt|password_hash|passwordHash/);
    assert.doesNotMatch((await owner.request('GET', '/api/audit?pageSize=100')).text, new RegExp(`${PASSWORD}|${NEW_PASSWORD}|scrypt`));
    const page = await owner.request('GET', '/');
    assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
    assert.doesNotMatch(page.headers.get('content-security-policy'), /unsafe/);
    assert.equal(page.headers.get('x-frame-options'), 'DENY');
    assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
    assert.match((await owner.request('GET', '/api/users')).headers.get('cache-control'), /no-store/);
  });
});

describe('typing mistakes cannot break the screens', () => {
  let t;
  let owner;
  before(async () => { t = await startApp(); owner = await t.setupOwner(); });
  after(async () => { await t.stop(); });

  it('rejects impossible amounts and dates, and every screen loads at the limits', async () => {
    const d = today();
    const post = async (path, body) => (await owner.request('POST', `/api/${path}`, body)).status;
    await post('parties', { name: 'C', type: 'customer' });
    await post('parties', { name: 'S', type: 'supplier' });
    await post('looms', { first: 1, hall: 'A' });
    await post('workers', { name: 'W' });
    await post('lots', { code: 'L', yarn: 'Y', count: '1', owner: 'mill', partyId: 2 });
    assert.equal(await post('moves', { type: 'receipt', date: d, lotId: 1, weight: '9999999999', cost: '1' }), 422);
    assert.equal(await post('rules', { payBasis: 'gross', wasteBase: 'consumed', wastePercent: '1', gramsPerMeter: '999999999', approved: true }), 422);
    assert.equal(await post('maintenance', { loomId: 1, title: 'x', due: d, repeatDays: 999999999 }), 422);
    assert.equal(await post('maintenance', { loomId: 1, title: 'x', due: '0001-01-01' }), 422);
    // The largest values that are accepted must still calculate.
    assert.equal(await post('moves', { type: 'receipt', date: d, lotId: 1, weight: '10000000', cost: '9999999999' }), 201);
    assert.equal(await post('jobs', { partyId: 1, fabric: 'F', planned: '10000000', rate: '1000000', due: d }), 201);
    await post('jobs/1/status', { status: 'approved' });
    await post('moves', { type: 'issue', date: d, lotId: 1, jobId: 1, weight: '10000000' });
    assert.equal(await post('production', { date: d, shift: 'day', jobId: 1, rows: [{ loomId: 1, workerId: 1, meters: '100000' }] }), 201);
    await post('rules', { payBasis: 'gross', wasteBase: 'consumed', wastePercent: '100', gramsPerMeter: '10000', approved: true });
    await post('rates', { rate: '1000000', from: '2000-01-01' });
    await post('rates/1/approve', {});
    assert.equal(await post('wages', { workerId: 1, from: d, to: d }), 201);
    await post('inspections', { jobId: 1, date: d, grade: 'A', result: 'passed' });
    assert.equal(await post('deliveries', { jobId: 1, date: d, meters: '100000' }), 201);
    assert.equal(await post('deliveries/1/invoice', {}), 201);
    for (const path of ['dashboard', 'overview', 'statements', 'insights', 'analytics', `report?from=2000-01-01&to=${d}`, 'list/recons', 'list/jobs', 'list/parties', 'list/journals']) {
      const res = await owner.request('GET', `/api/${path}`);
      assert.equal(res.status, 200, `${path}: ${res.text}`);
    }
  });
});

describe('each default role can fill in its own forms', () => {
  let t;
  let owner;
  before(async () => { t = await startApp(); owner = await t.setupOwner(); });
  after(async () => { await t.stop(); });

  it('gives the accountant workers and looms, and the store keeper jobs', async () => {
    const post = (path, body) => owner.request('POST', `/api/${path}`, body);
    await post('parties', { name: 'C', type: 'customer' });
    await post('looms', { first: 1, hall: 'A' });
    await post('workers', { name: 'W' });
    await post('jobs', { partyId: 1, fabric: 'F', planned: '10', rate: '1', due: today() });
    const options = async (role) => (await (await t.userWithRole(owner, role)).request('GET', '/api/options')).body;
    const accountant = await options('accountant');
    assert.equal(accountant.workers.length, 1);
    assert.equal(accountant.looms.length, 1);
    const keeper = await options('store_keeper');
    assert.equal(keeper.jobs.length, 1);
    assert.equal(keeper.workers.length, 0);
    assert.deepEqual(Object.keys(keeper.jobs[0]).sort(), ['fabric', 'id', 'no', 'status']);
  });
});
