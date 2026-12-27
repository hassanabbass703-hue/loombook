# Acceptance criteria

| Check | Evidence |
|---|---|
| 18-step chain from job to audit history | `tests/integration/chain.test.js` |
| 9,000 m x Rs 45 - Rs 150,000 = Rs 255,000 | chain test |
| 850 m x Rs 12 - Rs 2,000 = Rs 8,200 | chain test |
| Reconciliation 900 / 60 / 27 / 33 kg | chain test |
| Retry saves once; bulk entry is all or nothing | chain test |
| Permissions enforced by the server | `tests/security/` |
| Backup and restore returns old data | unit test and a manual drill on demo data |

## Still required before real use (not done)
- [ ] One real purchase, production and sale followed through by the factory
- [ ] Wages and balances checked by an accountant by hand
- [ ] Backup restore tried on the factory's own computer
- [ ] Real textile staff test and approve
- [ ] Independent code and security review
- [ ] Test on Windows
