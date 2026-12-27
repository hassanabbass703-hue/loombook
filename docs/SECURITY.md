# Security

See THREAT_MODEL.md and SECURITY_RISK_REGISTER.md. By default the server listens only on 127.0.0.1. To allow other computers set `HOST` and `ALLOWED_HOSTS`, and read DEPLOYMENT.md first.

## Attack tests (tests/security/attack.test.js)
Every route is tried signed out, with each default role, with a missing or wrong CSRF token, a foreign origin and junk input. Also: path traversal, parallel stock changes, session ending, sign-in lockout and security headers.
These tests were written by the same author as the code. They are not an independent penetration test.

Not covered or not provided: HTTPS (needed before use over a network; see DEPLOYMENT.md), encrypted database and backups, two-step sign-in, protection from someone with access to the server computer.
