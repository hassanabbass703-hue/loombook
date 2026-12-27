const COLUMNS = `u.id, u.username, u.display_name AS displayName, u.role_id AS roleId,
  u.is_active AS isActive, u.must_change_password AS mustChangePassword,
  u.created_at AS createdAt, r.code AS roleCode, r.name AS roleName, r.is_owner AS isOwner`;
const FROM = 'FROM users u JOIN roles r ON r.id = u.role_id';

const now = () => new Date().toISOString();

export const userRepository = {
  count: (db) => db.prepare('SELECT COUNT(*) AS n FROM users').get().n,
  countActive: (db) => db.prepare('SELECT COUNT(*) AS n FROM users WHERE is_active = 1').get().n,
  findById: (db, id) => db.prepare(`SELECT ${COLUMNS} ${FROM} WHERE u.id = ?`).get(id),
  findForLogin: (db, username) => db.prepare('SELECT id, password_hash AS passwordHash, is_active AS isActive FROM users WHERE username = ?').get(username),
  passwordHash: (db, id) => db.prepare('SELECT password_hash AS h FROM users WHERE id = ?').get(id)?.h,
  usernameExists: (db, username) => Boolean(db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)),
  list: (db, { limit, offset }) => db.prepare(`SELECT ${COLUMNS} ${FROM} ORDER BY u.id LIMIT ? OFFSET ?`).all(limit, offset),
  insert(db, user) {
    const at = now();
    return Number(db.prepare(`INSERT INTO users
      (username, display_name, password_hash, role_id, must_change_password, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(user.username, user.displayName, user.passwordHash, user.roleId, user.mustChangePassword ? 1 : 0, at, at)
      .lastInsertRowid);
  },
  updateProfile(db, id, { displayName, roleId, isActive }) {
    db.prepare('UPDATE users SET display_name = ?, role_id = ?, is_active = ?, updated_at = ? WHERE id = ?')
      .run(displayName, roleId, isActive ? 1 : 0, now(), id);
  },
  updatePassword(db, id, hash, mustChange) {
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = ?, updated_at = ? WHERE id = ?')
      .run(hash, mustChange ? 1 : 0, now(), id);
  },
  overrides(db, userId) {
    const rows = db.prepare('SELECT permission_code AS code, allowed FROM user_permissions WHERE user_id = ?').all(userId);
    return Object.fromEntries(rows.map((row) => [row.code, row.allowed === 1]));
  },
  replaceOverrides(db, userId, overrides) {
    db.prepare('DELETE FROM user_permissions WHERE user_id = ?').run(userId);
    const insert = db.prepare('INSERT INTO user_permissions (user_id, permission_code, allowed) VALUES (?, ?, ?)');
    for (const [code, allowed] of Object.entries(overrides)) insert.run(userId, code, allowed ? 1 : 0);
  },
};
