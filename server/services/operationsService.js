// Purchase orders, attendance and loom maintenance.
import { rule, now, today, mulDiv, audit, required } from './core.js';
import { moveStock } from './inventoryService.js';

const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export function createOrder(ctx, input) {
  const { store } = ctx;
  const party = required(store.byId('parties', input.partyId), 'Supplier');
  if (!party.active || !['supplier', 'both'].includes(party.type)) throw rule('Choose an active supplier.');
  if (input.date > today()) throw rule('The date cannot be in the future.');
  if (input.expected < input.date) throw rule('The expected date is before the order date.');
  const no = `PO-${String(store.next('po')).padStart(4, '0')}`;
  const id = store.insert('purchase_orders', {
    no, date: input.date, party_id: party.id, yarn: input.yarn, count: input.count, ordered_g: input.weight,
    rate_paisa: input.rate, expected: input.expected, note: input.note || '', created_by: ctx.actor.id, created_at: now(),
  });
  audit(ctx, 'purchase_order.created', 'purchase_order', id, { no });
  return { id, no };
}

/** Receiving against an order is an ordinary stock receipt, so the ledger and payable stay correct. */
export function receiveOrder(ctx, id, { lotId, weight, date, ref }) {
  const { store } = ctx;
  const order = required(store.byId('purchase_orders', id), 'Purchase order');
  if (order.status !== 'open') throw rule(`Order ${order.no} is ${order.status}.`);
  const lot = required(store.byId('lots', lotId), 'Lot');
  if (lot.owner !== 'mill') throw rule('A purchase can only go into mill yarn.');
  if (lot.party_id !== order.party_id) throw rule("Choose a lot of this order's supplier.");
  if (weight <= 0 || weight > order.ordered_g - order.received_g) throw rule(`Only ${(order.ordered_g - order.received_g) / 1000} kg is still due on this order.`);
  if (date < order.date) throw rule('The receipt is dated before the order.');
  const move = moveStock(ctx, { type: 'receipt', date, lotId, weight, cost: mulDiv(weight, order.rate_paisa, 1000), ref: ref || `${order.no}/${order.received_g}`, note: order.no });
  const received = order.received_g + weight;
  store.set('purchase_orders', id, { received_g: received, status: received === order.ordered_g ? 'received' : 'open' });
  audit(ctx, 'purchase_order.received', 'purchase_order', id, { weight });
  return { id, move: move.id };
}

/** Ends an open order: cancelled if nothing arrived, otherwise closed short. */
export function closeOrder(ctx, id, { reason }) {
  const order = required(ctx.store.byId('purchase_orders', id), 'Purchase order');
  if (order.status !== 'open') throw rule(`Order ${order.no} is ${order.status}.`);
  const status = order.received_g ? 'closed' : 'cancelled';
  ctx.store.set('purchase_orders', id, { status, note: reason });
  audit(ctx, `purchase_order.${status}`, 'purchase_order', id, { reason });
  return { id, status };
}

/** One record per worker per day; marking again corrects it and is audited. */
export function markAttendance(ctx, { date, rows }) {
  const { store } = ctx;
  if (date > today()) throw rule('The date cannot be in the future.');
  for (const row of rows) {
    required(store.byId('workers', row.workerId), 'Worker');
    store.run(`INSERT INTO attendance (date, worker_id, status, marked_by, marked_at) VALUES (?,?,?,?,?)
      ON CONFLICT(date, worker_id) DO UPDATE SET status = excluded.status, marked_by = excluded.marked_by, marked_at = excluded.marked_at`,
    date, row.workerId, row.status, ctx.actor.id, now());
  }
  audit(ctx, 'attendance.marked', 'attendance', date, { rows });
  return { date, count: rows.length };
}

export function scheduleMaintenance(ctx, { loomId, title, due, repeatDays }) {
  required(ctx.store.byId('looms', loomId), 'Loom');
  const id = ctx.store.insert('maintenance', { loom_id: loomId, title, due, repeat_days: repeatDays ?? null, created_at: now() });
  audit(ctx, 'maintenance.scheduled', 'maintenance', id, { loomId, title, due });
  return { id };
}

/** Records the work done. A repeating task creates its next due date. Cost is informational, not posted to accounts. */
export function completeMaintenance(ctx, id, { date, cost, note }) {
  const task = required(ctx.store.byId('maintenance', id), 'Maintenance task');
  if (task.done_on) throw rule('This task is already done.');
  if (date > today()) throw rule('The date cannot be in the future.');
  ctx.store.set('maintenance', id, { done_on: date, cost_paisa: cost ?? null, note: note || '' });
  if (task.repeat_days) ctx.store.insert('maintenance', { loom_id: task.loom_id, title: task.title, due: addDays(date, task.repeat_days), repeat_days: task.repeat_days, created_at: now() });
  audit(ctx, 'maintenance.done', 'maintenance', id, { date });
  return { id };
}

export const attendanceFor = (store, date) => store.all(`SELECT w.id, w.name, w.category, a.status,
  (SELECT COUNT(*) FROM attendance m WHERE m.worker_id = w.id AND m.status = 'present' AND substr(m.date,1,7) = substr(?,1,7)) AS present,
  (SELECT COUNT(*) FROM attendance m WHERE m.worker_id = w.id AND m.status = 'absent' AND substr(m.date,1,7) = substr(?,1,7)) AS absent
  FROM workers w LEFT JOIN attendance a ON a.worker_id = w.id AND a.date = ? WHERE w.active = 1 ORDER BY w.name`, date, date, date);
