import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { transaction } from '../database/connection.js';
import { userRepository } from '../repositories/userRepository.js';
import { roleRepository } from '../repositories/roleRepository.js';
import { sessionRepository, attemptRepository } from '../repositories/sessionRepository.js';
import { auditRepository } from '../repositories/auditRepository.js';
import { settingsRepository } from '../repositories/auditRepository.js';
import { hashPassword, verifyPassword } from './passwordService.js';
import { effectivePermissions } from './accessService.js';
import { AppError, conflict, forbidden, invalid } from '../utils/errors.js';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const sameText = (a, b) => timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));
const badCredentials = () => new AppError(401, 'bad_credentials', 'Username or password is incorrect.');

export function createAuthService({ db, config }) {
  // Printed to the server console only; proves the first owner has access to the machine.
  let setupToken = userRepository.count(db) === 0 ? randomBytes(18).toString('base64url') : null;
  // Used so unknown usernames take as long as wrong passwords.
  const dummyHash = hashPassword(randomBytes(16).toString('hex'));

  function createSession(userId) {
    const token = randomBytes(32).toString('base64url');
    const now = Date.now();
    sessionRepository.deleteExpired(db, now);
    sessionRepository.insert(db, {
      tokenHash: sha256(token), userId, csrfToken: randomBytes(32).toString('base64url'),
      now, expiresAt: now + config.sessionMaxMs,
    });
    return token;
  }

  return {
    needsSetup: () => userRepository.count(db) === 0,
    setupToken: () => setupToken,

    async setupOwner(input, ip) {
      if (userRepository.count(db) > 0) throw conflict('setup_done', 'Setup has already been completed.');
      if (!setupToken || !sameText(input.setupToken, setupToken)) {
        throw forbidden('bad_setup_token', 'The setup code is not correct. Read it from the server console.');
      }
      const passwordHash = await hashPassword(input.password);
      const token = transaction(db, () => {
        // Re-checked inside the write lock so two setup requests cannot both win.
        if (userRepository.count(db) > 0) throw conflict('setup_done', 'Setup has already been completed.');
        const id = userRepository.insert(db, {
          username: input.username, displayName: input.displayName, passwordHash,
          roleId: roleRepository.findByCode(db, 'owner').id,
        });
        settingsRepository.set(db, 'company_name', input.companyName, id);
        auditRepository.insert(db, { actorId: id, action: 'setup.owner_created', entityType: 'user', entityId: id, ip });
        return createSession(id);
      });
      setupToken = null;
      return token;
    },

    async login({ username, password }, ip) {
      const key = username.toLowerCase();
      const now = Date.now();
      // The attempt is recorded before the slow hash check so parallel guesses are counted.
      const attemptId = transaction(db, () => {
        const since = now - config.loginWindowMs;
        attemptRepository.prune(db, since);
        if (attemptRepository.countForAccount(db, key, ip, since) >= config.loginMaxPerAccount
          || attemptRepository.countForIp(db, ip, since) >= config.loginMaxPerIp) {
          throw new AppError(429, 'too_many_attempts', 'Too many sign-in attempts. Wait 15 minutes and try again.');
        }
        return attemptRepository.insert(db, key, ip, now);
      });

      const user = userRepository.findForLogin(db, username);
      const matches = await verifyPassword(password, user ? user.passwordHash : await dummyHash);
      // Re-read after the await: the account may have been deactivated or its password changed.
      const current = userRepository.findForLogin(db, username);
      if (!user || !matches || !current?.isActive || current.passwordHash !== user.passwordHash) {
        auditRepository.insert(db, { action: 'auth.login_failed', entityType: 'user', entityId: user?.id, ip });
        throw badCredentials();
      }
      return transaction(db, () => {
        attemptRepository.clearAccount(db, key, ip);
        attemptRepository.delete(db, attemptId);
        auditRepository.insert(db, { actorId: user.id, action: 'auth.login', entityType: 'user', entityId: user.id, ip });
        return createSession(user.id);
      });
    },

    /** Returns the signed-in actor, or null when the token is missing, expired or revoked. */
    authenticate(token) {
      if (!token) return null;
      const tokenHash = sha256(token);
      const session = sessionRepository.find(db, tokenHash);
      if (!session) return null;
      const now = Date.now();
      const user = userRepository.findById(db, session.userId);
      if (now >= session.expiresAt || now - session.lastSeenAt >= config.sessionIdleMs || !user?.isActive) {
        sessionRepository.delete(db, tokenHash);
        return null;
      }
      sessionRepository.touch(db, tokenHash, now);
      return { ...user, permissions: effectivePermissions(db, user), csrfToken: session.csrfToken, tokenHash };
    },

    logout(actor, ip) {
      sessionRepository.delete(db, actor.tokenHash);
      auditRepository.insert(db, { actorId: actor.id, action: 'auth.logout', entityType: 'user', entityId: actor.id, ip });
    },

    /** Ends every session for the user and returns a fresh token for this browser. */
    async changePassword(actor, { currentPassword, newPassword }, ip) {
      // Limits guessing of the current password from a hijacked or unattended session.
      // The colon cannot occur in a username, so this key never collides with sign-in attempts.
      const key = `password:${actor.id}`;
      const now = Date.now();
      transaction(db, () => {
        if (attemptRepository.countForAccount(db, key, ip, now - config.loginWindowMs) >= config.loginMaxPerAccount) {
          throw new AppError(429, 'too_many_attempts', 'Too many attempts. Wait 15 minutes and try again.');
        }
        attemptRepository.insert(db, key, ip, now);
      });
      const before = userRepository.passwordHash(db, actor.id);
      if (!(await verifyPassword(currentPassword, before))) throw invalid({ currentPassword: 'incorrect' });
      attemptRepository.clearAccount(db, key, ip);
      if (currentPassword === newPassword) throw invalid({ newPassword: 'must_differ' });
      const hash = await hashPassword(newPassword);
      return transaction(db, () => {
        if (userRepository.passwordHash(db, actor.id) !== before || !userRepository.findById(db, actor.id).isActive) {
          throw conflict('account_changed', 'Your account changed. Sign in again.');
        }
        userRepository.updatePassword(db, actor.id, hash, false);
        sessionRepository.deleteForUser(db, actor.id);
        auditRepository.insert(db, { actorId: actor.id, action: 'auth.password_changed', entityType: 'user', entityId: actor.id, ip });
        return createSession(actor.id);
      });
    },
  };
}
