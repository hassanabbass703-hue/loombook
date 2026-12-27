import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openDatabase, migrate, transaction } from './database/connection.js';
import { ensureDefaults, createRoleService } from './services/roleService.js';
import { createAuthService } from './services/authService.js';
import { createUserService } from './services/userService.js';
import { createSystemService } from './services/systemService.js';
import { createControllers } from './controllers/index.js';
import { matchRoute } from './routes/index.js';
import { OPERATIONS, runOperation } from './controllers/operations.js';
import { createStore } from './repositories/store.js';
import { DryRun } from './services/importService.js';
import { serveStatic } from './utils/static.js';
import * as security from './middleware/security.js';
import { AppError, forbidden, notFound, unauthenticated } from './utils/errors.js';

export function createApp(config) {
  const db = openDatabase(config.databaseFile);
  migrate(db, config.migrationsDir);
  ensureDefaults(db);
  const store = createStore(db);
  const operations = new Map(OPERATIONS.map((op) => [op.handler, op]));
  // The interface is one HTML file; only its own inline script and style may run.
  const page = readFileSync(join(config.publicDir, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
  const hash = (tag) => {
    const body = page.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`))[1];
    return `'sha256-${createHash('sha256').update(body).digest('base64')}'`;
  };
  config = { ...config, scriptHash: hash('script'), styleHash: hash('style') };

  /**
   * Business operations: one transaction per change. A repeated Idempotency-Key from the
   * same user returns the first result instead of doing the work twice.
   */
  function operate(route, actor, req, input) {
    const ctx = { db, store, config, actor, ip: req.socket.remoteAddress || 'unknown' };
    const run = () => runOperation(operations.get(route.handler), ctx, input);
    if (!route.tx) return run();
    const key = String(req.headers['idempotency-key'] || '').slice(0, 80);
    const requestHash = createHash('sha256').update(`${req.url}\n${JSON.stringify(input.body)}`).digest('hex');
    try {
      return transaction(db, () => {
        if (key) {
          const seen = store.get('SELECT request_hash AS h, response FROM idempotency WHERE user_id = ? AND key = ?', actor.id, key);
          if (seen) {
            if (seen.h !== requestHash) throw new AppError(409, 'key_reused', 'This request key was already used for something else.');
            return JSON.parse(seen.response);
          }
        }
        const result = run();
        if (key) store.insert('idempotency', { user_id: actor.id, key, request_hash: requestHash, response: JSON.stringify(result), at: new Date().toISOString() });
        return result;
      });
    } catch (error) {
      if (error instanceof DryRun) return error.report;
      // Last line of defence: a database constraint refused the change.
      if (error.code === 'ERR_SQLITE_ERROR' && /constraint/i.test(error.message)) throw new AppError(409, 'business_rule', 'The database refused this change because it conflicts with existing records.');
      throw error;
    }
  }

  const auth = createAuthService({ db, config });
  const controllers = createControllers({
    config, auth,
    users: createUserService({ db }),
    roles: createRoleService({ db }),
    system: createSystemService({ db }),
  });

  const sendJson = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  // Large bodies are accepted only from a signed-in user.
  const actorMayUpload = (req) => Boolean(auth.authenticate(security.readSessionCookie(req)));

  async function handleApi(req, res, url) {
    const { route, params, pathExists } = matchRoute(req.method, url.pathname);
    if (!route) throw pathExists ? new AppError(405, 'method_not_allowed', 'Method not allowed.') : notFound();

    const unsafe = req.method !== 'GET';
    if (unsafe) security.checkOrigin(req);
    // Read the body before authenticating, so access is judged when the action runs.
    const body = unsafe && route.path !== '/api/auth/logout' ? await security.readJson(req, actorMayUpload(req) ? route.bodyLimit : undefined) : undefined;
    const actor = auth.authenticate(security.readSessionCookie(req));

    if (route.access !== 'public') {
      if (!actor) throw unauthenticated();
      if (unsafe) security.checkCsrf(req, actor);
      if (actor.mustChangePassword && !route.allowBeforePasswordChange) {
        throw forbidden('password_change_required', 'Change your password before continuing.');
      }
      if (route.access !== 'session' && !actor.permissions.has(route.access)) throw forbidden();
    }

    const result = route.operation
      ? await operate(route, actor, req, { body, params, query: url.searchParams })
      : await controllers[route.handler]({ actor, body, params, query: url.searchParams, res, ip: req.socket.remoteAddress || 'unknown' });
    sendJson(res, route.status || 200, result);
  }

  const server = createServer(async (req, res) => {
    try {
      security.setSecurityHeaders(res, config);
      security.checkHost(req, config);
      let url;
      try { url = new URL(req.url, 'http://internal'); } catch { throw new AppError(400, 'bad_request', 'Malformed request.'); }
      if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
      if (['GET', 'HEAD'].includes(req.method) && await serveStatic(req, res, config.publicDir, url.pathname)) return;
      throw notFound();
    } catch (error) {
      if (res.headersSent) return res.destroy();
      if (error instanceof AppError) {
        // An unread body would otherwise be parsed as the next request.
        if (!req.complete) res.setHeader('Connection', 'close');
        return sendJson(res, error.status, { error: { code: error.code, message: error.message, fields: error.fields } });
      }
      // Log the error only; request bodies and cookies are never logged.
      console.error(new Date().toISOString(), req.method, error.stack || error);
      sendJson(res, 500, { error: { code: 'server_error', message: 'Something went wrong. The action was not completed.' } });
    }
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;

  return {
    server, db, auth,
    async close() {
      if (server.listening) {
        server.closeAllConnections();
        await new Promise((done) => server.close(done));
      }
      db.close();
    },
  };
}
