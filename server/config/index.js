import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));

export function loadConfig(env = process.env, overrides = {}) {
  const host = env.HOST || '127.0.0.1';
  const config = {
    host,
    port: Number(env.PORT || 3000),
    databaseFile: resolve(ROOT, env.DB_FILE || join('database', 'data', 'loombook.db')),
    migrationsDir: join(ROOT, 'database', 'migrations'),
    publicDir: join(ROOT, 'public'),
    backupDir: resolve(ROOT, env.BACKUP_DIR || join('database', 'backups')),
    secureCookies: env.SECURE_COOKIES === '1',
    // Host names the server answers to. Required when HOST is not loopback.
    allowedHosts: (env.ALLOWED_HOSTS || 'localhost,127.0.0.1,[::1]').split(',').map((h) => h.trim().toLowerCase()),
    sessionIdleMs: 30 * 60 * 1000,
    sessionMaxMs: 12 * 60 * 60 * 1000,
    loginWindowMs: 15 * 60 * 1000,
    loginMaxPerAccount: 5,
    loginMaxPerIp: 20,
    ...overrides,
  };
  if (!Number.isInteger(config.port) || config.port < 0 || config.port > 65535) {
    throw new Error('PORT must be an integer between 0 and 65535');
  }
  return config;
}
