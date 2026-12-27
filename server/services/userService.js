import { transaction } from '../database/connection.js';
import { userRepository } from '../repositories/userRepository.js';
import { roleRepository } from '../repositories/roleRepository.js';
import { sessionRepository } from '../repositories/sessionRepository.js';
import { auditRepository } from '../repositories/auditRepository.js';
import { hashPassword } from './passwordService.js';
import { effectivePermissions, assertCovers } from './accessService.js';
import { conflict, forbidden, invalid, notFound } from '../utils/errors.js';

export function createUserService({ db }) {
  function requireRole(actor, roleId) {
    const role = roleRepository.findById(db, roleId);
    if (!role) throw invalid({ roleId: 'choice' });
    if (role.isOwner && !actor.isOwner) throw forbidden('privilege_escalation', 'Only an owner can assign the owner role.');
    assertCovers(actor, roleRepository.permissionsOf(db, role.id));
    return role;
  }

  // The actor may have lost access while a password was being hashed.
  function freshActor(actor) {
    const user = userRepository.findById(db, actor.id);
    const permissions = user?.isActive ? effectivePermissions(db, user) : new Set();
    if (!permissions.has('users.manage')) throw forbidden();
    return { ...user, permissions };
  }

  const withAccess = (user) => ({ ...user, overrides: userRepository.overrides(db, user.id) });

  return {
    list({ page, pageSize }) {
      const items = userRepository.list(db, { limit: pageSize, offset: (page - 1) * pageSize }).map(withAccess);
      return { items, page, pageSize, total: userRepository.count(db) };
    },

    async create(actor, input, ip) {
      const passwordHash = await hashPassword(input.password);
      return transaction(db, () => {
        const current = freshActor(actor);
        requireRole(current, input.roleId);
        if (userRepository.usernameExists(db, input.username)) throw conflict('username_taken', 'That username is already in use.');
        const id = userRepository.insert(db, { ...input, passwordHash, mustChangePassword: true });
        auditRepository.insert(db, { actorId: actor.id, action: 'user.created', entityType: 'user', entityId: id, details: { username: input.username, roleId: input.roleId }, ip });
        return withAccess(userRepository.findById(db, id));
      });
    },

    async update(actor, id, input, ip) {
      const passwordHash = input.password ? await hashPassword(input.password) : null;
      return transaction(db, () => {
        const current = freshActor(actor);
        const target = userRepository.findById(db, id);
        if (!target) throw notFound();
        if (id === current.id) throw forbidden('self_edit', 'You cannot change your own access here. Use Change password for your password.');
        if (target.isOwner && !current.isOwner) throw forbidden('privilege_escalation', 'Only an owner can change an owner account.');
        assertCovers(current, effectivePermissions(db, target));

        const next = {
          displayName: input.displayName ?? target.displayName,
          roleId: input.roleId ?? target.roleId,
          isActive: input.isActive ?? Boolean(target.isActive),
        };
        if (input.roleId !== undefined) requireRole(current, input.roleId);
        if (input.overrides !== undefined) {
          const before = userRepository.overrides(db, id);
          const changed = Object.keys({ ...before, ...input.overrides }).filter((c) => before[c] !== input.overrides[c]);
          assertCovers(current, changed);
          userRepository.replaceOverrides(db, id, input.overrides);
        }
        userRepository.updateProfile(db, id, next);
        if (passwordHash) userRepository.updatePassword(db, id, passwordHash, true);

        const updated = userRepository.findById(db, id);
        // Also guards against removing access the actor could not grant (role change, deny override).
        assertCovers(current, effectivePermissions(db, updated));
        if (passwordHash || !next.isActive) sessionRepository.deleteForUser(db, id);
        auditRepository.insert(db, {
          actorId: actor.id, action: 'user.updated', entityType: 'user', entityId: id, ip,
          details: {
            before: { roleId: target.roleId, isActive: Boolean(target.isActive), displayName: target.displayName },
            after: next, overrides: input.overrides, passwordReset: Boolean(passwordHash),
          },
        });
        return withAccess(updated);
      });
    },
  };
}
