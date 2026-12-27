# Security risk register

| ID | Severity | Risk | Action needed |
|---|---|---|---|
| S1 | HIGH | Network use without HTTPS sends passwords in clear text | Put an HTTPS proxy in front; set SECURE_COOKIES=1 |
| S2 | HIGH | No independent security review or penetration test | Get one before real data |
| S3 | HIGH | Backups are unencrypted and only on the same computer | Encrypt and copy elsewhere |
| S4 | MEDIUM | No multi-factor sign-in | Add for owner and accountant |
| S5 | MEDIUM | No separation between preparing and approving wages | Enforce maker-checker |
| S6 | MEDIUM | No owner password recovery | Add an offline recovery command |
| S7 | LOW | Behind a proxy, all users share one address for the sign-in limit | Trust a configured forwarded header |
