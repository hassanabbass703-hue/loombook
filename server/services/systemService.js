// Settings, audit history and the dashboard summary.
import { transaction } from '../database/connection.js';
import { auditRepository, settingsRepository } from '../repositories/auditRepository.js';
import { userRepository } from '../repositories/userRepository.js';

const DEFAULTS = { company_name: '', default_language: 'en', time_zone: 'Asia/Karachi' };

export function createSystemService({ db }) {
  const settings = () => ({ ...DEFAULTS, ...settingsRepository.all(db) });

  return {
    settings,
    publicSettings() {
      const all = settings();
      let theme = null;
      try { theme = all.theme ? JSON.parse(all.theme) : null; } catch { /* ignore a damaged value */ }
      return { theme, companyName: all.company_name, defaultLanguage: all.default_language, timeZone: all.time_zone };
    },
    updateSettings(actor, changes, ip) {
      transaction(db, () => {
        const before = settings();
        for (const [key, value] of Object.entries(changes)) settingsRepository.set(db, key, value, actor.id);
        auditRepository.insert(db, { actorId: actor.id, action: 'settings.updated', entityType: 'settings', details: { before, changes }, ip });
      });
      return settings();
    },
    auditLog({ action, page, pageSize }) {
      return {
        items: auditRepository.list(db, { action, limit: pageSize, offset: (page - 1) * pageSize })
          .map((row) => ({ ...row, details: row.details ? JSON.parse(row.details) : null })),
        page, pageSize, total: auditRepository.count(db, action),
      };
    },
    /** Only figures that exist in the database. Operational cards arrive with their modules. */
    dashboard(actor) {
      return {
        activeUsers: actor.permissions.has('users.view') ? userRepository.countActive(db) : null,
        recentActivity: actor.permissions.has('audit.view')
          ? auditRepository.list(db, { limit: 8, offset: 0 }).map(({ id, occurredAt, action, actor: who }) => ({ id, occurredAt, action, actor: who }))
          : null,
      };
    },
  };
}
