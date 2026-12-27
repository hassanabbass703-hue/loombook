export const sessionRepository = {
  insert(db, s) {
    db.prepare('INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(s.tokenHash, s.userId, s.csrfToken, s.now, s.now, s.expiresAt);
  },
  find: (db, tokenHash) => db.prepare('SELECT user_id AS userId, csrf_token AS csrfToken, last_seen_at AS lastSeenAt, expires_at AS expiresAt FROM sessions WHERE token_hash = ?').get(tokenHash),
  touch: (db, tokenHash, now) => db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').run(now, tokenHash),
  delete: (db, tokenHash) => db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash),
  deleteForUser: (db, userId) => db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId),
  deleteExpired: (db, now) => db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now),
};

export const attemptRepository = {
  countForAccount: (db, username, ip, since) => db.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE username = ? AND ip = ? AND attempted_at > ?').get(username, ip, since).n,
  countForIp: (db, ip, since) => db.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ? AND attempted_at > ?').get(ip, since).n,
  insert: (db, username, ip, at) => db.prepare('INSERT INTO login_attempts (username, ip, attempted_at) VALUES (?, ?, ?)').run(username, ip, at).lastInsertRowid,
  delete: (db, id) => db.prepare('DELETE FROM login_attempts WHERE id = ?').run(id),
  clearAccount: (db, username, ip) => db.prepare('DELETE FROM login_attempts WHERE username = ? AND ip = ?').run(username, ip),
  prune: (db, before) => db.prepare('DELETE FROM login_attempts WHERE attempted_at <= ?').run(before),
};
