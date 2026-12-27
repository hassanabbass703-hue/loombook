// The single place that decides what a user may do.
import { roleRepository } from '../repositories/roleRepository.js';
import { userRepository } from '../repositories/userRepository.js';
import { forbidden } from '../utils/errors.js';

export function effectivePermissions(db, user) {
  if (user.isOwner) return new Set(roleRepository.allPermissions(db).map((p) => p.code));
  const granted = new Set(roleRepository.permissionsOf(db, user.roleId));
  for (const [code, allowed] of Object.entries(userRepository.overrides(db, user.id))) {
    if (allowed) granted.add(code); else granted.delete(code);
  }
  return granted;
}

/** A non-owner may only hand out or act on permissions they already hold. */
export function assertCovers(actor, codes) {
  if (actor.isOwner) return;
  for (const code of codes) {
    if (!actor.permissions.has(code)) {
      throw forbidden('privilege_escalation', 'You cannot manage access that is higher than your own.');
    }
  }
}
