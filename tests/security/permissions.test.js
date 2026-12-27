import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { startApp, PASSWORD } from '../fixtures/app.js';
import { ROUTES } from '../../server/routes/index.js';

describe('authorization is enforced by the server', () => {
  let t;
  let owner;
  let keeper;
  let manager;
  before(async () => {
    t = await startApp();
    owner = await t.setupOwner();
    keeper = await t.userWithRole(owner, 'store_keeper');
    manager = await t.userWithRole(owner, 'manager');
  });
  after(async () => { await t.stop(); });

  const concrete = (path) => path.replace(':id', '1');

  it('refuses every non-public route without a session', async () => {
    for (const route of ROUTES.filter((r) => r.access !== 'public')) {
      const res = await t.client().request(route.method, concrete(route.path), route.method === 'GET' ? undefined : {});
      assert.equal(res.status, 401, `${route.method} ${route.path}`);
    }
  });

  it('every route declares an access rule', () => {
    for (const route of ROUTES) assert.ok(route.access, route.path);
  });

  it('refuses a Store Keeper calling administration APIs directly', async () => {
    const calls = [
      ['GET', '/api/users'], ['POST', '/api/users'], ['PATCH', '/api/users/1'], ['GET', '/api/roles'],
      ['PUT', '/api/roles/2/permissions'], ['GET', '/api/settings'], ['PATCH', '/api/settings'], ['GET', '/api/audit'],
    ];
    for (const [method, path] of calls) {
      assert.equal((await keeper.request(method, path)).status, 403, `${method} ${path}`);
    }
  });

  it('ignores a role claimed by the client', async () => {
    const res = await keeper.request('GET', '/api/users', undefined, { 'x-role': 'owner' });
    assert.equal(res.status, 403);
  });

  it('applies individual grant and deny exceptions immediately', async () => {
    await owner.request('PATCH', `/api/users/${keeper.id}`, { overrides: { 'audit.view': true, 'dashboard.view': false } });
    assert.equal((await keeper.request('GET', '/api/audit')).status, 200);
    assert.equal((await keeper.request('GET', '/api/dashboard')).status, 403);
    await owner.request('PATCH', `/api/users/${keeper.id}`, { overrides: {} });
    assert.equal((await keeper.request('GET', '/api/audit')).status, 403);
  });

  it('stops a delegated user manager from raising anyone above themselves', async () => {
    await owner.request('PATCH', `/api/users/${manager.id}`, { overrides: { 'users.manage': true, 'roles.manage': true } });
    const create = await manager.request('POST', '/api/users', { username: 'sneaky', displayName: 'Sneaky', password: PASSWORD, roleId: t.roleId('owner') });
    assert.equal(create.status, 403);
    const grant = await manager.request('PATCH', `/api/users/${keeper.id}`, { overrides: { 'accounting.post': true } });
    assert.equal(grant.body.error.code, 'privilege_escalation');
    const role = await manager.request('PUT', `/api/roles/${t.roleId('supervisor')}/permissions`, { permissions: ['accounting.post'] });
    assert.equal(role.body.error.code, 'privilege_escalation');
    const own = await manager.request('PUT', `/api/roles/${t.roleId('manager')}/permissions`, { permissions: [] });
    assert.equal(own.body.error.code, 'self_edit');
    const ownerReset = await manager.request('PATCH', '/api/users/1', { password: 'taken-over-123' });
    assert.equal(ownerReset.status, 403);
  });

  it('protects the owner role and self-editing', async () => {
    assert.equal((await owner.request('PUT', `/api/roles/${t.roleId('owner')}/permissions`, { permissions: [] })).status, 403);
    assert.equal((await owner.request('PATCH', '/api/users/1', { isActive: false })).body.error.code, 'self_edit');
  });

  it('requires a CSRF token and a same-site origin for changes', async () => {
    const noToken = await owner.request('PATCH', '/api/settings', { company_name: 'X Mills' }, { 'x-csrf-token': 'bad' });
    assert.equal(noToken.body.error.code, 'bad_csrf');
    const foreign = await owner.request('PATCH', '/api/settings', { company_name: 'X Mills' }, { origin: 'http://evil.example' });
    assert.equal(foreign.body.error.code, 'bad_origin');
    const form = await owner.request('PATCH', '/api/settings', 'company_name=X', { 'content-type': 'application/x-www-form-urlencoded' });
    assert.equal(form.status, 415);
  });

  it('rejects unknown fields, bad values, bad JSON and oversized bodies', async () => {
    const unknown = await owner.request('PATCH', `/api/users/${keeper.id}`, { isOwner: true });
    assert.equal(unknown.body.error.fields.isOwner, 'unknown_field');
    assert.equal((await owner.request('PATCH', '/api/users/abc', {})).status, 422);
    assert.equal((await owner.request('PATCH', '/api/settings', '{oops')).status, 400);
    assert.equal((await owner.request('PATCH', '/api/settings', JSON.stringify({ company_name: 'a'.repeat(70000) }))).status, 413);
    assert.equal((await owner.request('GET', '/api/audit?pageSize=100000')).status, 422);
  });

  it('treats SQL text as data', async () => {
    const res = await owner.request('PATCH', '/api/settings', { company_name: "x'); DROP TABLE users;--" });
    assert.equal(res.status, 200);
    assert.ok(t.app.db.prepare('SELECT COUNT(*) AS n FROM users').get().n >= 3);
    assert.equal((await owner.request('GET', "/api/audit?action=' OR 1=1 --")).body.total, 0);
  });

  it('serves only public files and sends security headers', async () => {
    const page = await t.client().request('GET', '/');
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
    for (const path of ['/../server.js', '/%2e%2e/server.js', '/..%2fserver.js', '/..%5cserver.js', '/database/data/loombook.db', '/%00']) {
      // Raw socket: fetch would normalise the path before sending it.
      const { port } = t.app.server.address();
      const reply = await new Promise((done) => {
        let data = '';
        const socket = connect(port, '127.0.0.1', () => socket.write(`GET ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n`));
        socket.on('data', (chunk) => { data += chunk; });
        socket.on('end', () => done(data));
      });
      assert.match(reply, /^HTTP\/1\.1 404/, path);
      assert.ok(!reply.includes('createApp'), path);
    }
  });

  it('rejects unexpected Host headers', async () => {
    const { port } = t.app.server.address();
    const reply = await new Promise((done) => {
      let data = '';
      const socket = connect(port, '127.0.0.1', () => socket.write('GET / HTTP/1.1\r\nHost: evil.example\r\nConnection: close\r\n\r\n'));
      socket.on('data', (chunk) => { data += chunk; });
      socket.on('end', () => done(data));
    });
    assert.match(reply, /^HTTP\/1\.1 421/);
  });

  it('limits guessing of the current password inside a session', async () => {
    const c = await t.userWithRole(owner, 'supervisor');
    const statuses = [];
    for (let i = 0; i < 7; i += 1) {
      statuses.push((await c.request('POST', '/api/auth/password', { currentPassword: `wrong-guess-${i}`, newPassword: 'another-pass-1' })).status);
    }
    assert.deepEqual(statuses, [422, 422, 422, 422, 422, 429, 429]);
  });

  it('answers a malformed request target with 400', async () => {
    const reply = await new Promise((done) => {
      let data = '';
      const socket = connect(t.app.server.address().port, '127.0.0.1', () => socket.write('GET //[ HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n'));
      socket.on('data', (chunk) => { data += chunk; });
      socket.on('end', () => done(data));
    });
    assert.match(reply, /^HTTP\/1\.1 400/);
  });

  it('records changes in an audit log that cannot be edited or deleted', async () => {
    const res = await owner.request('GET', '/api/audit?action=settings.updated');
    assert.ok(res.body.total >= 1);
    assert.equal(res.body.items[0].actor, 'owner');
    assert.throws(() => t.app.db.exec('DELETE FROM audit_log'), /append-only/);
    assert.throws(() => t.app.db.exec("UPDATE audit_log SET action = 'x'"), /append-only/);
    const everything = JSON.stringify(t.app.db.prepare('SELECT details FROM audit_log').all());
    assert.ok(!everything.includes(PASSWORD));
    assert.ok(!everything.includes('scrypt$'));
  });
});
