# Current state audit: original LoomBook.html

Source of truth: `legacy/LoomBook-original.html` (39 KB, one file, kept untouched). Audited before the platform build by reading the code. No factory records or users were available.

## What it was
A browser-only demo. All data in one `localStorage` key (`loombook-demo-v1`). No server, sign-in, roles or database.

## Findings

| # | Severity | Finding | Where in source | State in platform |
|---|---|---|---|---|
| A1 | CRITICAL | No authentication or authorisation; anyone at the screen can change wages or erase data | no login; `Settings` view | Fixed: sign-in, roles, server checks |
| A2 | CRITICAL | Clearing browser data deletes every record | `KEY`, `load()` | Fixed: SQLite file with backup/restore |
| A3 | CRITICAL | No money ledger: no payments, receivables or balances | absent | Added: double-entry ledger |
| A4 | HIGH | "Restore backup" accepts a file after only a shape check and replaces all data | `Settings` file input | Replaced: checked import with dry run, into an empty system only |
| A5 | HIGH | "Erase all data" wipes records and audit log | `Settings` | Removed |
| A6 | HIGH | Audit log is editable by anyone with browser tools | `db.audit` | Fixed: database triggers block change and delete |
| A7 | HIGH | Two tabs can overwrite each other; only a warning | `storage` listener | Fixed: database transactions |
| A8 | MEDIUM | Wage and wastage amounts use floating point with `Math.round` | `material()`, wage lines | Fixed: integer arithmetic with BigInt |
| A9 | MEDIUM | Urdu covered only part of the labels | `UR` | Extended; server messages still English |
| A10 | LOW | Loom status changes by cycling on each press; easy to change by mistake | `Looms` view | Fixed: chosen from a form, with history |

Business arithmetic in the original (stock never negative, return limit, rate precedence, wage lines) was sound and has been carried over.
