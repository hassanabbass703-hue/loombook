import { transaction } from '../database/connection.js';
import { roleRepository } from '../repositories/roleRepository.js';
import { auditRepository } from '../repositories/auditRepository.js';
import { PERMISSIONS, DEFAULT_ROLES } from '../config/permissions.js';
import { assertCovers } from './accessService.js';
import { forbidden, notFound } from '../utils/errors.js';

/** Registers permissions and creates missing default roles. Never overwrites edited roles. */
export function ensureDefaults(db) {
  transaction(db, () => {
    for (const permission of PERMISSIONS) roleRepository.upsertPermission(db, permission);
    for (const role of DEFAULT_ROLES) {
      if (roleRepository.findByCode(db, role.code)) continue;
      const id = roleRepository.insert(db, role);
      roleRepository.replacePermissions(db, id, role.permissions);
    }
  });
}

export function createRoleService({ db }) {
  return {
    list: () => ({
      roles: roleRepository.list(db).map((role) => ({ ...role, permissions: roleRepository.permissionsOf(db, role.id) })),
      permissions: roleRepository.allPermissions(db),
    }),

    setPermissions(actor, roleId, codes, ip) {
      return transaction(db, () => {
        const role = roleRepository.findById(db, roleId);
        if (!role) throw notFound();
        if (role.isOwner) throw forbidden('owner_role_fixed', 'The owner role always has every permission.');
        if (!actor.isOwner && role.id === actor.roleId) throw forbidden('self_edit', 'You cannot change your own role.');
        const before = roleRepository.permissionsOf(db, roleId);
        const added = codes.filter((c) => !before.includes(c));
        const removed = before.filter((c) => !codes.includes(c));
        assertCovers(actor, [...added, ...removed]);
        roleRepository.replacePermissions(db, roleId, codes);
        auditRepository.insert(db, { actorId: actor.id, action: 'role.permissions_changed', entityType: 'role', entityId: roleId, details: { added, removed }, ip });
        return { ...role, permissions: codes };
      });
    },
  };
}
