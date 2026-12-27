# Threat model

**Assets:** wage and money records, party details, user passwords, backups.
**Trust boundaries:** (1) browser to server over the office network; (2) server to database file; (3) people with access to the server computer; (4) imported files.

| Threat | Control | Remaining risk |
|---|---|---|
| Password guessing | scrypt; 5 tries per account and 20 per address in 15 minutes | No MFA |
| Session theft | HttpOnly, SameSite=Strict cookie; 30 min idle, 12 h maximum | Plain HTTP on a network exposes it; use an HTTPS proxy |
| Cross-site request | CSRF token and Origin check | |
| Script injection | Text is set as text, not HTML; CSP with script and style hashes | |
| DNS rebinding | Host header allow-list | |
| User exceeds role | Permission checked on the server for every route | Role design is provisional |
| Double submit | Idempotency keys; duplicate rules | |
| Editing history | Triggers block change or delete | Anyone with the database file can bypass |
| Malicious import | Size limit, checks, one transaction | |
| CSV formula injection | Leading `= + - @` neutralised | |
| Stolen backup | none | Backups are not encrypted |
