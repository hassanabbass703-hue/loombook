// [code, available in this build]. Unavailable codes belong to later stages:
// they can be assigned now and take effect when the module ships.
const AVAILABLE = [
  'dashboard.view', 'users.view', 'users.manage', 'roles.manage',
  'settings.view', 'settings.manage', 'audit.view', 'data.import',
  'quality.record', 'sales.manage', 'wages.approve',
  'parties.view', 'parties.manage',
  'inventory.view', 'inventory.manage', 'inventory.adjust',
  'jobs.view', 'jobs.manage', 'jobs.approve',
  'looms.view', 'looms.manage',
  'production.view', 'production.record', 'production.correct',
  'workers.view', 'workers.manage',
  'wages.view', 'wages.manage', 'wages.rates_approve',
  'reports.view',
  'accounting.view', 'accounting.post',
  'backup.download',
];
const PLANNED = [];

export const PERMISSIONS = [
  ...AVAILABLE.map((code) => ({ code, module: code.split('.')[0], available: true })),
  ...PLANNED.map((code) => ({ code, module: code.split('.')[0], available: false })),
];

const views = PERMISSIONS.filter((p) => p.code.endsWith('.view') && !['users.view', 'audit.view', 'accounting.view', 'wages.view', 'settings.view'].includes(p.code))
  .map((p) => p.code);

// PROVISIONAL starting templates (rule BR-012). The owner can edit every non-owner role.
export const DEFAULT_ROLES = [
  { code: 'owner', name: 'Owner', isOwner: true, permissions: [] },
  { code: 'manager', name: 'Manager', permissions: [...views, 'users.view', 'settings.view', 'audit.view', 'wages.view', 'parties.manage', 'inventory.manage', 'jobs.manage', 'jobs.approve', 'looms.manage', 'production.record', 'production.correct', 'workers.manage', 'quality.record', 'sales.manage', 'wages.approve', 'wages.manage', 'inventory.adjust'] },
  { code: 'accountant', name: 'Accountant', permissions: ['dashboard.view', 'parties.view', 'wages.view', 'reports.view', 'accounting.view', 'accounting.post', 'jobs.view', 'wages.manage', 'sales.manage'] },
  { code: 'store_keeper', name: 'Store Keeper', permissions: ['dashboard.view', 'parties.view', 'inventory.view', 'inventory.manage'] },
  { code: 'supervisor', name: 'Supervisor', permissions: ['dashboard.view', 'looms.view', 'jobs.view', 'workers.view', 'production.view', 'production.record', 'quality.record'] },
];
