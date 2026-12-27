// Shared rules: exact arithmetic, business errors, journal posting and audit.
import { AppError } from '../utils/errors.js';
import { auditRepository } from '../repositories/auditRepository.js';

export const rule = (message) => new AppError(409, 'business_rule', message);
export const now = () => new Date().toISOString();

/** Factory business day. */
export const today = (timeZone = 'Asia/Karachi') => new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());

/** round(a * b / c), half away from zero, without floating point error. */
export function mulDiv(a, b, c) {
  const n = BigInt(a) * BigInt(b);
  const d = BigInt(c);
  const negative = (n < 0n) !== (d < 0n);
  const abs = (x) => (x < 0n ? -x : x);
  const q = (abs(n) * 2n + abs(d)) / (abs(d) * 2n);
  const result = Number(negative ? -q : q);
  if (!Number.isSafeInteger(result)) throw rule('The amount is too large.');
  return result;
}

export function required(row, what) {
  if (!row) throw rule(`${what} was not found.`);
  return row;
}

export const audit = (ctx, action, entityType, entityId, details) => auditRepository.insert(ctx.db, {
  actorId: ctx.actor.id, action, entityType, entityId, details, ip: ctx.ip,
});

/**
 * Posts a balanced journal. Lines are [account, amount, {party_id, job_id}] where a positive
 * amount is a debit and a negative amount a credit. Zero lines are dropped.
 */
export function post(ctx, { date, memo, source, sourceId, reversalOf = null }, lines) {
  const used = lines.filter(([, amount]) => amount !== 0);
  if (!used.length) return null;
  if (used.reduce((sum, [, amount]) => sum + amount, 0) !== 0) throw new Error(`Unbalanced journal: ${memo}`);
  const id = ctx.store.insert('journals', {
    date, memo, source_type: source, source_id: sourceId, reversal_of: reversalOf, created_by: ctx.actor.id, created_at: now(),
  });
  for (const [account, amount, tags = {}] of used) {
    ctx.store.insert('journal_lines', {
      journal_id: id, account, party_id: tags.party_id ?? null, job_id: tags.job_id ?? null,
      debit_paisa: amount > 0 ? amount : 0, credit_paisa: amount < 0 ? -amount : 0,
    });
  }
  return id;
}

/** Corrections never edit a posted journal; they post its mirror image. */
export function reverse(ctx, source, sourceId, date, memo) {
  const journals = ctx.store.all(`SELECT * FROM journals WHERE source_type = ? AND source_id = ? AND reversal_of IS NULL
    AND id NOT IN (SELECT reversal_of FROM journals WHERE reversal_of IS NOT NULL)`, source, sourceId);
  for (const journal of journals) {
    const lines = ctx.store.all('SELECT * FROM journal_lines WHERE journal_id = ?', journal.id)
      .map((l) => [l.account, l.credit_paisa - l.debit_paisa, { party_id: l.party_id, job_id: l.job_id }]);
    post(ctx, { date, memo, source, sourceId, reversalOf: journal.id }, lines);
  }
  return journals.length;
}

/** Debit-minus-credit balance of an account, optionally for one party or job. */
export function balance(store, account, column, id) {
  return column
    ? store.value(`SELECT COALESCE(SUM(debit_paisa - credit_paisa), 0) FROM journal_lines WHERE account = ? AND ${column} = ?`, account, id)
    : store.value('SELECT COALESCE(SUM(debit_paisa - credit_paisa), 0) FROM journal_lines WHERE account = ?', account);
}

export const businessRules = (store) => {
  const all = Object.fromEntries(store.all("SELECT key, value FROM settings WHERE key LIKE 'rule.%'").map((r) => [r.key.slice(5), r.value]));
  return {
    payBasis: all.payBasis || '', wasteBase: all.wasteBase || '', wasteBp: all.wasteBp === undefined ? null : Number(all.wasteBp),
    gramsPerM: all.gramsPerM ? Number(all.gramsPerM) : null, approved: all.approved === '1',
  };
};
