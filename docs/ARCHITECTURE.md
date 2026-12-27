# Architecture

```
Browser: public/index.html (one file: design tokens, English/Urdu, pages)
   | HTTP JSON, same origin
server.js -> server/app.js  (host check, security headers, session, CSRF, permission, transaction, idempotency)
   -> routes/ + controllers/operations.js  (one table: path, permission, input schema, service)
   -> services/  (inventory, production, finance, insight, import, auth, users, roles, backup)
   -> repositories/store.js -> SQLite (database/migrations/)
```
- Business rules live only in services. The interface never decides permissions or totals.
- Balances are derived from append-only ledgers (stock moves, journal lines).
- Every change is one `BEGIN IMMEDIATE` transaction.
- One company per installation. One server process per database.
- Lists are filtered and paged in the server's memory (see TECHNICAL_DEBT_REGISTER.md).
