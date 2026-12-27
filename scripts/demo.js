// Builds a SEPARATE demo database with invented data, using the real business rules.
// It never touches your real database. Usage: node scripts/demo.js
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig, ROOT } from '../server/config/index.js';
import { openDatabase, migrate, transaction } from '../server/database/connection.js';
import { ensureDefaults } from '../server/services/roleService.js';
import { hashPassword } from '../server/services/passwordService.js';
import { userRepository } from '../server/repositories/userRepository.js';
import { roleRepository } from '../server/repositories/roleRepository.js';
import { settingsRepository } from '../server/repositories/auditRepository.js';
import { createStore } from '../server/repositories/store.js';
import * as inv from '../server/services/inventoryService.js';
import * as prod from '../server/services/productionService.js';
import * as fin from '../server/services/financeService.js';
import * as ops from '../server/services/operationsService.js';
import { today } from '../server/services/core.js';
import { randomBytes } from 'node:crypto';

export const DEMO_DB = join(ROOT, 'database', 'data', 'demo.db');

export async function buildDemo(file = DEMO_DB, password = `demo-${randomBytes(6).toString('base64url')}`) {
  for (const suffix of ['', '-wal', '-shm']) rmSync(file + suffix, { force: true });
  const db = openDatabase(file);
  migrate(db, loadConfig().migrationsDir);
  ensureDefaults(db);
  const passwordHash = await hashPassword(password);
  const store = createStore(db);
  const day = (n) => new Date(Date.parse(`${today()}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

  transaction(db, () => {
    const userId = userRepository.insert(db, { username: 'demo', displayName: 'Demo Owner', passwordHash, roleId: roleRepository.findByCode(db, 'owner').id });
    settingsRepository.set(db, 'company_name', 'DEMO Mills (sample data)', userId);
    const ctx = { db, store, actor: { id: userId, permissions: new Set() }, ip: 'demo' };
    const customer = inv.createParty(ctx, { name: 'Sample Fabrics Co', type: 'customer', creditLimit: 500_000_00 }).id;
    const supplier = inv.createParty(ctx, { name: 'Sample Yarn Traders', type: 'supplier' }).id;
    const lot = (code, yarn, count, location) => inv.createLot(ctx, { code, yarn, count, owner: 'mill', partyId: supplier, location, reorder: 500_000 }).id;
    const lotA = lot('LOT-4012', 'Cotton', '20/1', 'Store A');
    const lotB = lot('LOT-4015', 'Poly blend', '30/1', 'Store B');
    inv.moveStock(ctx, { type: 'receipt', date: day(-20), lotId: lotA, weight: 15_000_000, cost: 9_000_000_00 });
    inv.moveStock(ctx, { type: 'receipt', date: day(-20), lotId: lotB, weight: 3_000_000, cost: 1_650_000_00 });
    fin.saveRules(ctx, { payBasis: 'accepted', wasteBase: 'consumed', wastePercent: 300, gramsPerMeter: 100, approved: true });
    prod.createLooms(ctx, { first: 1, last: 24, hall: 'Shed A' });
    prod.createLooms(ctx, { first: 25, last: 48, hall: 'Shed B' });
    const workers = ['Worker A', 'Worker B', 'Worker C', 'Worker D'].map((name) => prod.createWorker(ctx, { name }).id);
    const job = (fabric, planned, due, yarnKg, lotId) => {
      const { id } = prod.createJob(ctx, { partyId: customer, fabric, planned, requiredYarn: yarnKg, rate: 75_00, estimatedCost: 800_000_00, due });
      prod.changeJobStatus(ctx, id, { status: 'approved' });
      inv.moveStock(ctx, { type: 'issue', date: day(-13), lotId, jobId: id, weight: yarnKg });
      return id;
    };
    const jobs = [job('20s cotton twill', 30_000_000, day(10), 2_600_000, lotA), job('Canvas', 9_000_000, day(3), 960_000, lotA), job('Voile', 12_000_000, day(20), 2_100_000, lotB)];
    for (let d = -13; d <= 0; d += 1) {
      jobs.forEach((jobId, j) => prod.recordProduction(ctx, {
        date: day(d), shift: 'day', jobId,
        rows: Array.from({ length: 8 }, (_, i) => ({ loomId: j * 16 + i + 1, workerId: workers[(i + j) % 4], meters: 75_000 + ((i + d + 20) % 5) * 4_000, rejected: (i + d + 20) % 7 === 0 ? 3_000 : 0 })),
      }));
    }
    for (const loom of store.all('SELECT id FROM looms')) {
      const status = loom.id % 16 === 0 ? 'maintenance' : loom.id % 11 === 0 ? 'idle' : 'running';
      if (status !== 'idle') prod.setLoomStatus(ctx, loom.id, { status, note: status === 'maintenance' ? 'Sample: beam repair' : '' });
    }
    prod.inspect(ctx, { jobId: jobs[0], date: today(), grade: 'A', result: 'passed' });
    const delivery = prod.deliver(ctx, { jobId: jobs[0], date: today(), meters: 6_000_000 }).id;
    const invoice = fin.invoiceDelivery(ctx, delivery, {});
    fin.recordPayment(ctx, { partyId: customer, date: today(), amount: Math.round(invoice.total / 2), account: '1010', direction: 'in' });
    const rate = fin.createRate(ctx, { rate: 12_00, from: day(-30) }).id;
    fin.approveRate(ctx, rate);
    const wage = fin.createWage(ctx, { workerId: workers[0], from: day(-13), to: day(-7) }).id;
    fin.approveWage(ctx, wage);
    const order = ops.createOrder(ctx, { partyId: supplier, date: day(-12), yarn: 'Cotton', count: '20/1', weight: 5_000_000, rate: 600_00, expected: day(-2), note: 'Sample order' }).id;
    ops.receiveOrder(ctx, order, { lotId: lotA, weight: 2_000_000, date: day(-6) });
    ops.createOrder(ctx, { partyId: supplier, date: day(-3), yarn: 'Poly blend', count: '30/1', weight: 1_500_000, rate: 550_00, expected: day(5) });
    ops.scheduleMaintenance(ctx, { loomId: 16, title: 'Beam repair', due: day(-1) });
    ops.scheduleMaintenance(ctx, { loomId: 5, title: 'Oil and clean', due: day(4), repeatDays: 14 });
    ops.markAttendance(ctx, { date: day(-1), rows: workers.map((workerId, i) => ({ workerId, status: i === 3 ? 'absent' : 'present' })) });
  });
  db.close();
  return { file, username: 'demo', password };
}

if (process.argv[1]?.endsWith('demo.js')) {
  const demo = await buildDemo();
  console.log(`Demo database ready.\nUsername: ${demo.username}\nPassword: ${demo.password}\n`);
  process.env.DB_FILE = demo.file;
  await import('../server.js');
}
