import { OPERATIONS } from '../controllers/operations.js';

// Every route states its access rule. There is no default:
//   access: 'public' | 'session' (any signed-in user) | a permission code
export const ROUTES = [
  { method: 'GET', path: '/api/health', access: 'public', handler: 'health' },
  { method: 'GET', path: '/api/auth/session', access: 'public', handler: 'session' },
  { method: 'POST', path: '/api/auth/setup', access: 'public', handler: 'setup' },
  { method: 'POST', path: '/api/auth/login', access: 'public', handler: 'login' },
  { method: 'POST', path: '/api/auth/logout', access: 'session', handler: 'logout', allowBeforePasswordChange: true },
  { method: 'POST', path: '/api/auth/password', access: 'session', handler: 'changePassword', allowBeforePasswordChange: true },
  { method: 'GET', path: '/api/dashboard', access: 'dashboard.view', handler: 'dashboard' },
  { method: 'GET', path: '/api/users', access: 'users.view', handler: 'listUsers' },
  { method: 'POST', path: '/api/users', access: 'users.manage', handler: 'createUser', status: 201 },
  { method: 'PATCH', path: '/api/users/:id', access: 'users.manage', handler: 'updateUser' },
  { method: 'GET', path: '/api/roles', access: 'users.view', handler: 'listRoles' },
  { method: 'PUT', path: '/api/roles/:id/permissions', access: 'roles.manage', handler: 'setRolePermissions' },
  { method: 'GET', path: '/api/settings', access: 'settings.view', handler: 'getSettings' },
  { method: 'PATCH', path: '/api/settings', access: 'settings.manage', handler: 'updateSettings' },
  { method: 'GET', path: '/api/audit', access: 'audit.view', handler: 'auditLog' },
];

for (const { method, path, access, handler, status, tx, bodyLimit } of OPERATIONS) {
  ROUTES.push({ method, path, access, handler, status, tx, bodyLimit, operation: true });
}

const compiled = ROUTES.map((route) => ({
  ...route,
  pattern: new RegExp(`^${route.path.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`),
}));

export function matchRoute(method, pathname) {
  let pathExists = false;
  for (const route of compiled) {
    const match = route.pattern.exec(pathname);
    if (!match) continue;
    pathExists = true;
    if (route.method === method) return { route, params: { ...match.groups } };
  }
  return { route: null, pathExists };
}
