import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, migrate, transaction } from '../../server/database/connection.js';
import { createBackup, restoreBackup, verifyDatabaseFile } from '../../server/services/backupService.js';
import { ensureDefaults } from '../../server/services/roleService.js';
import { loadConfig, ROOT } from '../../server/config/index.js';

const { migrationsDir } = loadConfig({});
const temp = () => mkdtempSync(join(tmpdir(), 'loombook-db-'));

describe('database foundation', () => {
  it('applies migrations once and refuses an edited migration', () => {
    const dir = temp();
    writeFileSync(join(dir, '001.sql'), 'CREATE TABLE a (id INTEGER PRIMARY KEY);');
    const db = openDatabase(':memory:');
    assert.deepEqual(migrate(db, dir), ['001.sql']);
    assert.deepEqual(migrate(db, dir), []);
    writeFileSync(join(dir, '001.sql'), 'CREATE TABLE a (id INTEGER PRIMARY KEY, b TEXT);');
    assert.throws(() => migrate(db, dir), /modified/);
    db.close();
    rmSync(dir, { recursive: true });
  });

  it('rolls back a failed migration completely', () => {
    const dir = temp();
    writeFileSync(join(dir, '001.sql'), 'CREATE TABLE a (id INTEGER); THIS IS NOT SQL;');
    const db = openDatabase(':memory:');
    assert.throws(() => migrate(db, dir));
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'a'").get().n, 0);
    db.close();
    rmSync(dir, { recursive: true });
  });

  it('rolls back a failed transaction and rejects async callbacks', () => {
    const db = openDatabase(':memory:');
    db.exec('CREATE TABLE a (n INTEGER)');
    assert.throws(() => transaction(db, () => { db.exec('INSERT INTO a VALUES (1)'); throw new Error('stop'); }), /stop/);
    assert.throws(() => transaction(db, async () => {}), /synchronous/);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM a').get().n, 0);
    db.close();
  });

  it('enforces foreign keys and keeps edited roles on restart', () => {
    const db = openDatabase(':memory:');
    migrate(db, migrationsDir);
    ensureDefaults(db);
    assert.throws(() => db.exec("INSERT INTO users (username, display_name, password_hash, role_id, created_at, updated_at) VALUES ('a','a','a',999,'a','a')"), /FOREIGN KEY/);
    db.exec("DELETE FROM role_permissions WHERE role_id = (SELECT id FROM roles WHERE code = 'manager')");
    ensureDefaults(db);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM role_permissions rp JOIN roles r ON r.id = rp.role_id WHERE r.code = 'manager'").get().n, 0);
    db.close();
  });

  it('backs up, restores the same data, and refuses invalid files', async () => {
    const dir = temp();
    const file = join(dir, 'live.db');
    let db = openDatabase(file);
    migrate(db, migrationsDir);
    ensureDefaults(db);
    const setName = (name) => db.prepare("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('company_name', ?, 'now')").run(name);
    setName('Before backup');
    const copy = await createBackup(file, join(dir, 'backups'));
    setName('After backup');
    db.close();

    const running = openDatabase(file);
    running.prepare('SELECT COUNT(*) FROM users').get();
    assert.throws(() => restoreBackup(copy, file), /in use/);
    running.close();

    const previous = restoreBackup(copy, file);
    db = openDatabase(file);
    assert.equal(db.prepare('SELECT value FROM settings').get().value, 'Before backup');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM roles').get().n, 5);
    db.close();
    verifyDatabaseFile(previous);

    const junk = join(dir, 'junk.db');
    writeFileSync(junk, 'this is not a database');
    assert.throws(() => restoreBackup(junk, file), /Invalid backup/);
    const truncated = join(dir, 'truncated.db');
    writeFileSync(truncated, readFileSync(copy).subarray(0, 5000));
    assert.throws(() => verifyDatabaseFile(truncated), /Invalid backup/);
    verifyDatabaseFile(file);
    rmSync(dir, { recursive: true });
  });
});

describe('project rules', () => {
  const files = (dir) => readdirSync(join(ROOT, dir), { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => join(ROOT, dir, f));
  const page = readFileSync(join(ROOT, 'public', 'index.html'), 'utf8');

  it('imports only Node built-ins and local files', () => {
    for (const file of [...files('server'), ...files('scripts'), join(ROOT, 'server.js')]) {
      for (const [, name] of readFileSync(file, 'utf8').matchAll(/from\s+'([^']+)'/g)) {
        assert.ok(name.startsWith('node:') || name.startsWith('.'), `${file}: ${name}`);
      }
    }
  });

  it('ships one self-contained page that never builds HTML from strings', () => {
    assert.ok(!/\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML\(/.test(page));
    assert.ok(!/<script[^>]+src=|<link[^>]+href=/.test(page), 'no external files');
    assert.ok(!/\sstyle="/.test(page), 'inline style attributes are blocked by the security policy');
  });
});
