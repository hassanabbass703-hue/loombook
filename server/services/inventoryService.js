import { rule, now, mulDiv, required, audit, post, today } from './core.js';

export const lotStock = (store, lotId) => store.get('SELECT COALESCE(SUM(g),0) AS g, COALESCE(SUM(value_paisa),0) AS value FROM moves WHERE lot_id = ?', lotId);

export function createParty(ctx, input) {
  const key = input.name.toLowerCase().replace(/\s+/g, ' ');
  if (ctx.store.get('SELECT 1 FROM parties WHERE name_key = ?', key)) throw rule('A party with this name already exists.');
  const id = ctx.store.insert('parties', {
    name: input.name, name_key: key, type: input.type, phone: input.phone || '', address: input.address || '',
    terms: input.terms || '', credit_limit_paisa: input.creditLimit || 0, created_at: now(),
  });
  audit(ctx, 'party.created', 'party', id, { name: input.name });
  return { id };
}

export function setPartyActive(ctx, id, { active }) {
  required(ctx.store.byId('parties', id), 'Party');
  ctx.store.set('parties', id, { active: active ? 1 : 0 });
  audit(ctx, 'party.status', 'party', id, { active });
  return { id };
}

export function createLot(ctx, input) {
  if (ctx.store.get('SELECT 1 FROM lots WHERE code = ?', input.code)) throw rule('This lot code is already used.');
  if (input.owner === 'customer' && !input.partyId) throw rule('Choose the customer who owns this yarn.');
  if (input.partyId) required(ctx.store.byId('parties', input.partyId), 'Party');
  const id = ctx.store.insert('lots', {
    code: input.code, yarn: input.yarn, count: input.count, owner: input.owner, party_id: input.partyId || null,
    location: input.location || '', reorder_g: input.reorder || 0, created_at: now(),
  });
  audit(ctx, 'lot.created', 'lot', id, { code: input.code });
  return { id };
}

/** The only way stock changes. Values use the weighted average cost of the lot. */
export function moveStock(ctx, input) {
  const { store } = ctx;
  const lot = required(store.byId('lots', input.lotId), 'Lot');
  if (input.date > today()) throw rule('The date cannot be in the future.');
  const stock = lotStock(store, lot.id);
  const millYarn = lot.owner === 'mill';
  let job = null;
  let g = input.weight;
  let value = 0;

  if (input.type !== 'adjust' && g < 0) throw rule('Weight must be more than zero.');
  if (input.type === 'issue' || input.type === 'return') {
    job = required(input.jobId && store.byId('jobs', input.jobId), 'Job');
    if (!['approved', 'in_progress', 'completed'].includes(job.status)) throw rule(`Job ${job.no} is ${job.status}. Yarn cannot move.`);
    if (!millYarn && lot.party_id !== job.party_id) throw rule("Customer-owned yarn can only be used on that customer's jobs.");
  }

  if (input.type === 'receipt') {
    if (millYarn) {
      if (input.cost === undefined) throw rule('Enter the total purchase cost (0 if unknown).');
      value = input.cost;
    }
  } else if (input.type === 'issue') {
    if (g > stock.g) throw rule(`Not enough stock. Available: ${stock.g / 1000} kg.`);
    value = -(millYarn && stock.g ? mulDiv(stock.value, g, stock.g) : 0);
    g = -g;
  } else if (input.type === 'return') {
    const out = store.get('SELECT COALESCE(-SUM(g),0) AS g, COALESCE(-SUM(value_paisa),0) AS value FROM moves WHERE lot_id = ? AND job_id = ?', lot.id, job.id);
    if (g > out.g) throw rule(`Return exceeds what is still issued (${out.g / 1000} kg).`);
    value = millYarn ? mulDiv(out.value, g, out.g) : 0;
  } else {
    if (!input.note) throw rule('An adjustment needs a reason.');
    if (stock.g + g < 0) throw rule(`Not enough stock. Available: ${stock.g / 1000} kg.`);
    value = millYarn && stock.g ? mulDiv(stock.value, g, stock.g) : 0;
  }
  if (input.ref && store.get('SELECT 1 FROM moves WHERE lot_id = ? AND type = ? AND ref = ?', lot.id, input.type, input.ref)) {
    throw rule('This slip number is already recorded for this lot.');
  }

  const id = store.insert('moves', {
    date: input.date, lot_id: lot.id, type: input.type, g, value_paisa: value, job_id: job?.id ?? null,
    ref: input.ref || '', note: input.note || '', created_by: ctx.actor.id, created_at: now(),
  });
  const entry = { date: input.date, memo: `Yarn ${input.type} ${lot.code}`, source: 'move', sourceId: id };
  if (input.type === 'receipt') {
    // A purchase from a supplier creates a payable; stock with no supplier is opening stock.
    const supplier = lot.party_id;
    post(ctx, entry, [['1200', value], [supplier ? '2000' : '3000', -value, { party_id: supplier }]]);
  } else if (input.type === 'adjust') {
    post(ctx, entry, [['1200', value], ['5100', -value]]);
  } else {
    post(ctx, entry, [['1200', value], ['1210', -value, { job_id: job.id }]]);
    if (input.type === 'issue' && job.status === 'approved') store.set('jobs', job.id, { status: 'in_progress' });
  }
  audit(ctx, `stock.${input.type}`, 'move', id, { lot: lot.code, grams: g });
  return { id };
}
