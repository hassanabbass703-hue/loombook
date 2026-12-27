import { invalid } from '../utils/errors.js';
import { PERMISSIONS } from '../config/permissions.js';

const KNOWN_PERMISSIONS = new Set(PERMISSIONS.map((p) => p.code));

/** Checks an object against {field: rule}. Unknown fields are rejected. */
export function validate(input, schema) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid({ body: 'object_required' });
  const errors = Object.create(null);
  const output = {};
  for (const key of Object.keys(input)) {
    if (!Object.hasOwn(schema, key)) errors[key] = 'unknown_field';
  }
  for (const [key, rule] of Object.entries(schema)) {
    const value = Object.hasOwn(input, key) ? input[key] : undefined;
    if (value === undefined) {
      if (!rule.optional) errors[key] = 'required';
      continue;
    }
    const error = rule.check(value);
    if (error) errors[key] = error;
    else output[key] = rule.clean ? rule.clean(value) : value;
  }
  if (Object.keys(errors).length) throw invalid(errors);
  return output;
}

export const optional = (rule) => ({ ...rule, optional: true });

export const text = (min, max) => ({
  check: (v) => (typeof v === 'string' && v.trim().length >= min && v.trim().length <= max ? null : 'length'),
  clean: (v) => v.trim(),
});

export const username = {
  check: (v) => (typeof v === 'string' && /^[A-Za-z0-9._-]{3,32}$/.test(v) ? null : 'username'),
};

export const password = {
  check: (v) => (typeof v === 'string' && v.length >= 10 && v.length <= 128 ? null : 'password_length'),
};

// Login only bounds the size; strength rules apply when a password is set.
export const loginPassword = {
  check: (v) => (typeof v === 'string' && v.length >= 1 && v.length <= 128 ? null : 'required'),
};

export const boolean = { check: (v) => (typeof v === 'boolean' ? null : 'boolean') };
export const positiveInt = { check: (v) => (Number.isSafeInteger(v) && v > 0 ? null : 'positive_integer') };
export const intUpTo = (max) => ({ check: (v) => (Number.isSafeInteger(v) && v > 0 && v <= max ? null : 'positive_integer') });
export const oneOf = (values) => ({ check: (v) => (values.includes(v) ? null : 'choice') });

export const permissionList = {
  check: (v) => (Array.isArray(v) && v.every((c) => KNOWN_PERMISSIONS.has(c)) ? null : 'permission'),
  clean: (v) => [...new Set(v)],
};

export const overrideMap = {
  check: (v) => (v && typeof v === 'object' && !Array.isArray(v)
    && Object.entries(v).every(([code, allowed]) => KNOWN_PERMISSIONS.has(code) && typeof allowed === 'boolean') ? null : 'permission'),
};

/** Exact decimal text to a scaled integer: decimal(3) turns "1.25" into 1250. */
export function decimal(places, { zero = false, negative = false, max = Number.MAX_SAFE_INTEGER } = {}) {
  const parse = (value) => {
    const m = String(value).trim().match(/^(-)?(\d{1,10})(?:\.(\d*))?$/);
    if (!m || (m[3] || '').length > places || (m[1] && !negative)) return null;
    const n = Number(m[2]) * 10 ** places + Number((m[3] || '').padEnd(places, '0') || 0);
    if (!Number.isSafeInteger(n) || n > max || (n === 0 && !zero)) return null;
    return m[1] ? -n : n;
  };
  return { check: (v) => (typeof v === 'string' && parse(v) !== null ? null : 'number'), clean: parse };
}

export const date = {
  check: (v) => (typeof v === 'string' && /^(20\d{2}|2100)-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toJSON()?.startsWith(v) ? null : 'date'),
};
export const object = { check: (v) => (v && typeof v === 'object' && !Array.isArray(v) ? null : 'object_required') };

export const rows = (schema) => ({
  check: (v) => (Array.isArray(v) && v.length >= 1 && v.length <= 500 ? null : 'rows'),
  clean: (v) => v.map((row) => validate(row, schema)),
});

export function parseId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw invalid({ id: 'positive_integer' });
  return id;
}

export function parsePage(query) {
  const read = (name, fallback, max) => {
    const raw = query.get(name);
    if (raw === null) return fallback;
    const n = Number(raw);
    if (!Number.isSafeInteger(n) || n < 1 || n > max) throw invalid({ [name]: 'range' });
    return n;
  };
  return { page: read('page', 1, 1_000_000), pageSize: read('pageSize', 25, 100) };
}
