// SQL access for operations. Table and column names come from code, never from requests.
const cache = new WeakMap();

export function createStore(db) {
  if (cache.has(db)) return cache.get(db);
  const statements = new Map();
  const prepare = (sql) => {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql));
    return statements.get(sql);
  };
  const store = {
    get: (sql, ...p) => prepare(sql).get(...p),
    all: (sql, ...p) => prepare(sql).all(...p),
    run: (sql, ...p) => prepare(sql).run(...p),
    value: (sql, ...p) => Object.values(prepare(sql).get(...p) || { v: 0 })[0] ?? 0,
    byId: (table, id) => prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id),
    insert(table, row) {
      const keys = Object.keys(row);
      return Number(prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
        .run(...keys.map((k) => row[k])).lastInsertRowid);
    },
    set(table, id, row) {
      const keys = Object.keys(row);
      prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(',')} WHERE id = ?`).run(...keys.map((k) => row[k]), id);
    },
    /** Next document number. Must run inside a transaction. */
    next(name) {
      return prepare(`INSERT INTO sequences (name, value) VALUES (?, 1)
        ON CONFLICT(name) DO UPDATE SET value = value + 1 RETURNING value`).get(name).value;
    },
  };
  cache.set(db, store);
  return store;
}
