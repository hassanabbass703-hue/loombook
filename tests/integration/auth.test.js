import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, PASSWORD, NEW_PASSWORD } from '../fixtures/app.js';

describe('first-time setup, sign-in and sessions', () => {
  let t;
  let owner;
  before(async () => { t = await startApp(); });
  after(async () => { await t.stop(); });

  const ownerForm = (extra) => ({ companyName: 'Test Mills', displayName: 'Owner', username: 'owner', password: PASSWORD, ...extra });

  it('rejects setup without the console code', async () => {
    const res = await t.client().request('POST', '/api/auth/setup', ownerForm({ setupToken: 'wrong' }));
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'bad_setup_token');
  });

  it('creates exactly one owner when two setup requests race', async () => {
    const setupToken = t.app.auth.setupToken();
    const results = await Promise.all(['owner', 'intruder'].map((username) =>
      t.client().request('POST', '/api/auth/setup', ownerForm({ setupToken, username }))));
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    assert.equal(t.app.db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
  });

  it('stores a salted scrypt hash and only a hash of the session token', async () => {
    const username = t.app.db.prepare('SELECT username FROM users').get().username;
    owner = t.client();
    const res = await owner.login(username, PASSWORD);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
    const { password_hash: hash } = t.app.db.prepare('SELECT password_hash FROM users').get();
    assert.match(hash, /^scrypt\$32768\$8\$1\$/);
    assert.ok(!hash.includes(PASSWORD));
    const token = owner.cookie.split('=')[1];
    assert.equal(t.app.db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE token_hash = ?').get(token).n, 0);
    owner.username = username;
  });

  it('logout invalidates the session on the server', async () => {
    const c = t.client();
    await c.login(owner.username, PASSWORD);
    const stolen = c.cookie;
    assert.equal((await c.request('POST', '/api/auth/logout')).status, 200);
    c.cookie = stolen;
    assert.equal((await c.request('GET', '/api/dashboard')).status, 401);
  });

  it('expires idle and over-age sessions', async () => {
    for (const column of ['last_seen_at', 'expires_at']) {
      const c = t.client();
      await c.login(owner.username, PASSWORD);
      t.app.db.prepare(`UPDATE sessions SET ${column} = 0`).run();
      assert.equal((await c.request('GET', '/api/dashboard')).status, 401, column);
    }
  });

  it('forces a new user to change the temporary password, on the server', async () => {
    await owner.login(owner.username, PASSWORD);
    await owner.request('POST', '/api/users', { username: 'fresh', displayName: 'Fresh User', password: PASSWORD, roleId: t.roleId('manager') });
    const c = t.client();
    await c.login('fresh', PASSWORD);
    const blocked = await c.request('GET', '/api/dashboard');
    assert.equal(blocked.body.error.code, 'password_change_required');
    const changed = await c.request('POST', '/api/auth/password', { currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
    assert.equal(changed.status, 200);
    await c.refresh();
    assert.equal((await c.request('GET', '/api/dashboard')).status, 200);
  });

  it('password change ends other sessions of the same user', async () => {
    const [a, b] = [t.client(), t.client()];
    await a.login('fresh', NEW_PASSWORD);
    await b.login('fresh', NEW_PASSWORD);
    await a.request('POST', '/api/auth/password', { currentPassword: NEW_PASSWORD, newPassword: 'third-password-3' });
    assert.equal((await b.request('GET', '/api/dashboard')).status, 401);
    assert.equal((await a.request('GET', '/api/dashboard')).status, 200);
  });

  it('deactivation ends sessions and blocks sign-in', async () => {
    const c = t.client();
    await c.login('fresh', 'third-password-3');
    const { id } = t.app.db.prepare("SELECT id FROM users WHERE username = 'fresh'").get();
    assert.equal((await owner.request('PATCH', `/api/users/${id}`, { isActive: false })).status, 200);
    assert.equal((await c.request('GET', '/api/dashboard')).status, 401);
    assert.equal((await t.client().login('fresh', 'third-password-3')).status, 401);
    await owner.request('PATCH', `/api/users/${id}`, { isActive: true });
    assert.equal((await t.client().login('fresh', 'third-password-3')).status, 200);
  });

  it('limits repeated and parallel failed sign-ins', async () => {
    const results = await Promise.all(Array.from({ length: 12 }, () => t.client().login('nobody', 'wrong-password')));
    const statuses = results.map((r) => r.status);
    assert.equal(statuses.filter((s) => s === 401).length, 5);
    assert.equal(statuses.filter((s) => s === 429).length, 7);
  });

  it('gives the same answer for unknown users and wrong passwords', async () => {
    const unknown = await t.client().login('ghost', 'wrong-password');
    const wrong = await t.client().login(owner.username, 'wrong-password');
    assert.deepEqual(unknown.body, wrong.body);
  });
});
