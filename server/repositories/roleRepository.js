export const roleRepository = {
  findById: (db, id) => db.prepare('SELECT id, code, name, is_owner AS isOwner FROM roles WHERE id = ?').get(id),
  findByCode: (db, code) => db.prepare('SELECT id, code, name, is_owner AS isOwner FROM roles WHERE code = ?').get(code),
  list: (db) => db.prepare('SELECT id, code, name, is_owner AS isOwner FROM roles ORDER BY id').all(),
  allPermissions: (db) => db.prepare('SELECT code, module, is_available AS available FROM permissions ORDER BY rowid').all(),
  permissionsOf: (db, roleId) => db.prepare('SELECT permission_code AS code FROM role_permissions WHERE role_id = ?').all(roleId).map((r) => r.code),
  replacePermissions(db, roleId, codes) {
    db.prepare('DELETE FROM role_permissions WHERE role_id = ?').run(roleId);
    const insert = db.prepare('INSERT INTO role_permissions (role_id, permission_code) VALUES (?, ?)');
    for (const code of codes) insert.run(roleId, code);
    db.prepare('UPDATE roles SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), roleId);
  },
  upsertPermission(db, p) {
    db.prepare(`INSERT INTO permissions (code, module, is_available) VALUES (?, ?, ?)
      ON CONFLICT(code) DO UPDATE SET module = excluded.module, is_available = excluded.is_available`)
      .run(p.code, p.module, p.available ? 1 : 0);
  },
  insert(db, role) {
    const at = new Date().toISOString();
    return Number(db.prepare('INSERT INTO roles (code, name, is_owner, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(role.code, role.name, role.isOwner ? 1 : 0, at, at).lastInsertRowid);
  },
};
