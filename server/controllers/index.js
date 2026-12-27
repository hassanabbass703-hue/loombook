// Request/response coordination only: validate, call a service, shape the reply.
import * as v from '../validators/index.js';
import { setSessionCookie } from '../middleware/security.js';

const publicUser = (actor) => ({
  id: actor.id, username: actor.username, displayName: actor.displayName,
  roleCode: actor.roleCode, roleName: actor.roleName, isOwner: Boolean(actor.isOwner),
  mustChangePassword: Boolean(actor.mustChangePassword),
});

export function createControllers({ config, auth, users, roles, system }) {
  const signedIn = (res, token) => {
    setSessionCookie(res, config, token);
    return { ok: true };
  };

  return {
    health: () => ({ status: 'ok' }),

    session({ actor }) {
      const base = { needsSetup: auth.needsSetup(), settings: system.publicSettings() };
      if (!actor) return { ...base, user: null };
      return { ...base, user: publicUser(actor), permissions: [...actor.permissions], csrfToken: actor.csrfToken };
    },

    async setup({ body, res, ip }) {
      const input = v.validate(body, {
        setupToken: v.text(1, 100), companyName: v.text(2, 120), displayName: v.text(2, 80),
        username: v.username, password: v.password,
      });
      return signedIn(res, await auth.setupOwner(input, ip));
    },

    async login({ body, res, ip }) {
      const input = v.validate(body, { username: v.username, password: v.loginPassword });
      return signedIn(res, await auth.login(input, ip));
    },

    logout({ actor, res, ip }) {
      auth.logout(actor, ip);
      setSessionCookie(res, config, null);
      return { ok: true };
    },

    async changePassword({ actor, body, res, ip }) {
      const input = v.validate(body, { currentPassword: v.loginPassword, newPassword: v.password });
      return signedIn(res, await auth.changePassword(actor, input, ip));
    },

    listUsers: ({ query }) => users.list(v.parsePage(query)),

    createUser: ({ actor, body, ip }) => users.create(actor, v.validate(body, {
      username: v.username, displayName: v.text(2, 80), password: v.password, roleId: v.positiveInt,
    }), ip),

    updateUser: ({ actor, body, params, ip }) => users.update(actor, v.parseId(params.id), v.validate(body, {
      displayName: v.optional(v.text(2, 80)), roleId: v.optional(v.positiveInt), isActive: v.optional(v.boolean),
      password: v.optional(v.password), overrides: v.optional(v.overrideMap),
    }), ip),

    listRoles: () => roles.list(),

    setRolePermissions: ({ actor, body, params, ip }) => roles.setPermissions(actor, v.parseId(params.id),
      v.validate(body, { permissions: v.permissionList }).permissions, ip),

    getSettings: () => system.settings(),

    updateSettings({ actor, body, ip }) {
      const changes = v.validate(body, {
        company_name: v.optional(v.text(2, 120)),
        default_language: v.optional(v.oneOf(['en', 'ur'])),
        time_zone: v.optional(v.oneOf(['Asia/Karachi', 'UTC'])),
      });
      return system.updateSettings(actor, changes, ip);
    },

    auditLog({ query }) {
      const action = query.get('action');
      if (action !== null) v.validate({ action }, { action: v.text(1, 60) });
      return system.auditLog({ ...v.parsePage(query), action: action || undefined });
    },

    dashboard: ({ actor }) => system.dashboard(actor),
  };
}
