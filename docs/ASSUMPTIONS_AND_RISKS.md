# Assumptions and risks

## Assumptions

- One factory site, one server computer, browsers on the same local network.
- One server process uses the database file.
- The server's clock is correct.
- See the Business Rules Register for business assumptions.

## High-risk engineering decisions

| Decision | Choice | Risk that remains |
|---|---|---|
| SQLite single writer | Short `BEGIN IMMEDIATE` transactions; synchronous API | A long query blocks every request. Measure with real use. |
| Stock balance | Append-only movement ledger; balances derived | Lists page in memory |
| Historical calculations | Wage lines and settlements store the rate and rule used | Check against real sheets |
| Units | Integer grams, millimetres, paisa | Factory may use other display units |
| Audit | Append-only triggers | A person with file access can still alter the database |
| HTTPS | Reverse proxy in front of Node | Misconfiguration exposes passwords on the network |

## Project risks

| Risk | Impact | Response |
|---|---|---|
| Unknown wastage and wage rules | Wrong money | No settlement until approved |
| Workflow not observed in a real factory | Rework | Visit and collect documents before a pilot |
| Power cuts | Lost last action, stopped work | `synchronous=FULL`, UPS, daily backups |
| Low computer familiarity | Poor data | Urdu, short forms, bulk grid, training |
| Owner forgets password | Locked out | No recovery tool yet |
| Scope size | Nothing finished | Roadmap priorities |

## What cannot be guaranteed

- That the software matches any factory's practice.
- That there are no defects or security holes.
- Performance targets, until measured with realistic data.
- Offline working or full payroll; accounting is basic.
- Legal or tax compliance in Pakistan; it has not been reviewed.

## Plan
See PRODUCT_ROADMAP.md.
