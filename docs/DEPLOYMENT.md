# Deployment

Needs Node.js 24 or newer. No `npm install`.

- Single computer: `start.bat` (Windows) or `sh start.sh`. The first run prints a setup code.
- Office network: `HOST=0.0.0.0 ALLOWED_HOSTS=192.168.1.10 node server.js`, behind an HTTPS reverse proxy, with `SECURE_COOKIES=1`. Do not expose to the internet.
- Settings: `PORT`, `DB_FILE`, `BACKUP_DIR`.

## Backup and restore
- `node scripts/db-tool.js backup` (safe while running; files go to `database/backups/`). Copy them to another drive daily.
- `node scripts/db-tool.js verify <file>`
- Stop the server, then `node scripts/db-tool.js restore <file>`. The previous database is kept beside it.

## Upgrade
Back up, replace program files, keep `database/data`, start. Migrations run automatically.

## Moving from the old LoomBook.html
In the old file: Settings, Download backup. In the new system, while it is still empty: Settings, Import; run "Check only" first. Stock arrives without purchase cost; set business rules again.
