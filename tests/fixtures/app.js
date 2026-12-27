// Starts a real server on a free port with a temporary database.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../../server/config/index.js';
import { createApp } from '../../server/app.js';

export const PASSWORD = 'correct-horse-9';
export const NEW_PASSWORD = 'staple-battery-7';

export async function startApp(overrides = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'loombook-'));
  const config = loadConfig({}, { databaseFile: join(dir, 'test.db'), backupDir: join(dir, 'backups'), port: 0, ...overrides });
  const app = createApp(config);
  await new Promise((done) => app.server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${app.server.address().port}`;

  /** A browser-like client that keeps its own cookie and CSRF token. */
  function client() {
    const c = {
      cookie: '', csrf: '',
      async request(method, path, body, headers = {}) {
        const res = await fetch(base + path, {
          method,
          headers: {
            ...(body !== undefined || method !== 'GET' ? { 'content-type': 'application/json' } : {}),
            ...(c.cookie ? { cookie: c.cookie } : {}),
            ...(c.csrf ? { 'x-csrf-token': c.csrf } : {}),
            ...headers,
          },
          body: method === 'GET' ? undefined : (typeof body === 'string' ? body : JSON.stringify(body ?? {})),
        });
        const setCookie = res.headers.get('set-cookie');
        if (setCookie) c.cookie = setCookie.split(';')[0];
        const text = await res.text();
        let json = null;
        try { json = JSON.parse(text); } catch { /* not JSON */ }
        return { status: res.status, body: json, text, headers: res.headers };
      },
      async refresh() {
        const res = await c.request('GET', '/api/auth/session');
        c.csrf = res.body.csrfToken || '';
        return res.body;
      },
      async login(username, password) {
        const res = await c.request('POST', '/api/auth/login', { username, password });
        if (res.status === 200) await c.refresh();
        return res;
      },
    };
    return c;
  }

  async function setupOwner() {
    const owner = client();
    const res = await owner.request('POST', '/api/auth/setup', {
      setupToken: app.auth.setupToken(), companyName: 'Test Mills', displayName: 'Test Owner',
      username: 'owner', password: PASSWORD,
    });
    if (res.status !== 200) throw new Error(`setup failed: ${res.text}`);
    await owner.refresh();
    return owner;
  }

  /** Creates a user with the given role and returns a signed-in client past the forced password change. */
  async function userWithRole(owner, roleCode, username = roleCode) {
    const { roles } = (await owner.request('GET', '/api/roles')).body;
    const created = await owner.request('POST', '/api/users', {
      username, displayName: `User ${username}`, password: PASSWORD, roleId: roles.find((r) => r.code === roleCode).id,
    });
    if (created.status !== 201) throw new Error(`create failed: ${created.text}`);
    const c = client();
    await c.login(username, PASSWORD);
    await c.request('POST', '/api/auth/password', { currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
    await c.refresh();
    c.id = created.body.id;
    return c;
  }

  return {
    app, base, config, dir, client, setupOwner, userWithRole,
    roleId: (code) => app.db.prepare('SELECT id FROM roles WHERE code = ?').get(code).id,
    async stop() { await app.close(); rmSync(dir, { recursive: true, force: true }); },
  };
}
