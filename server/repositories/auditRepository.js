export const auditRepository = {
  insert(db, e) {
    db.prepare('INSERT INTO audit_log (occurred_at, actor_user_id, action, entity_type, entity_id, details, ip) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(new Date().toISOString(), e.actorId ?? null, e.action, e.entityType,
        e.entityId == null ? null : String(e.entityId),
        e.details ? JSON.stringify(e.details) : null, e.ip ?? null);
  },
  count: (db, action) => (action
    ? db.prepare('SELECT COUNT(*) AS n FROM audit_log WHERE action = ?').get(action)
    : db.prepare('SELECT COUNT(*) AS n FROM audit_log').get()).n,
  list(db, { action, limit, offset }) {
    const where = action ? 'WHERE a.action = ?' : '';
    const params = action ? [action, limit, offset] : [limit, offset];
    return db.prepare(`SELECT a.id, a.occurred_at AS occurredAt, a.action, a.entity_type AS entityType,
        a.entity_id AS entityId, a.details, a.ip, u.username AS actor
      FROM audit_log a LEFT JOIN users u ON u.id = a.actor_user_id
      ${where} ORDER BY a.id DESC LIMIT ? OFFSET ?`).all(...params);
  },
};

export const settingsRepository = {
  all: (db) => Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value])),
  set(db, key, value, userId) {
    db.prepare(`INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
      .run(key, value, new Date().toISOString(), userId ?? null);
  },
};
