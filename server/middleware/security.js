import { timingSafeEqual } from 'node:crypto';
import { AppError, forbidden } from '../utils/errors.js';

const BODY_LIMIT = 64 * 1024;

export function setSecurityHeaders(res, config) {
  res.setHeader('Content-Security-Policy', `default-src 'self'; script-src 'self' ${config.scriptHash || ''}; style-src 'self' ${config.styleHash || ''}; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if (config.secureCookies) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
}

/** Rejects unexpected Host headers (blocks DNS rebinding). */
export function checkHost(req, config) {
  const host = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
  if (!config.allowedHosts.includes(host)) throw new AppError(421, 'bad_host', 'This host name is not allowed. See ALLOWED_HOSTS.');
}

/** Browsers send Origin on unsafe requests; it must match the host being called. */
export function checkOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return;
  let host;
  try { host = new URL(origin).host; } catch { throw forbidden('bad_origin', 'Cross-site request blocked.'); }
  if (host !== req.headers.host) throw forbidden('bad_origin', 'Cross-site request blocked.');
}

export function checkCsrf(req, actor) {
  const sent = Buffer.from(String(req.headers['x-csrf-token'] || ''));
  const expected = Buffer.from(actor.csrfToken);
  if (sent.length !== expected.length || !timingSafeEqual(sent, expected)) {
    throw forbidden('bad_csrf', 'Security check failed. Reload the page.');
  }
}

export async function readJson(req, limit = BODY_LIMIT) {
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) {
    throw new AppError(415, 'json_required', 'Send application/json.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new AppError(413, 'too_large', 'Request is too large.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new AppError(400, 'bad_json', 'Request body is not valid JSON.');
  }
}

const COOKIE = 'lb_session';

export function readSessionCookie(req) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === COOKIE) return rest.join('=');
  }
  return null;
}

export function setSessionCookie(res, config, token) {
  const flags = `Path=/; HttpOnly; SameSite=Strict${config.secureCookies ? '; Secure' : ''}`;
  const age = token ? Math.floor(config.sessionMaxMs / 1000) : 0;
  res.setHeader('Set-Cookie', `${COOKIE}=${token || ''}; Max-Age=${age}; ${flags}`);
}
