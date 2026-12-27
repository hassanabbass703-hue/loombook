# Feature inventory: original to platform

Data structures are the original `localStorage` arrays and the SQLite tables that replace them. Tests are in `tests/`.

| Feature | Original source | Purpose | Inputs | Outputs | Depends on | Data (old → new) | Known issues before | Validation | Migration | Test |
|---|---|---|---|---|---|---|---|---|---|---|
| Parties | `VIEWS.Parties` | Customers and suppliers | name, phone, type, address, terms | list, active flag | none | parties → parties | no balances | unique name | type names mapped | chain: step 1 |
| Yarn lots | `VIEWS['Yarn stock']` | Lot register | code, yarn, count, owner, party, location, reorder | lot balances | parties | lots → lots | none found | unique code; customer yarn needs owner | yes, without cost | chain: step 2 |
| Stock movements | `move()` | Receipt, issue, return, adjust | type, date, lot, job, kg, slip, reason | ledger | lots, jobs | moves → moves | no cost | no negative stock; return limit; unique slip; adjust needs reason | yes, value 0 | chain: step 2 |
| Looms | `VIEWS.Looms` | Loom register and floor board | number range, hall, group, status | floor board | none | looms → looms, loom_events | accidental status change | unique number | stopped → idle | chain: step 3 |
| Workers | `VIEWS.Workers` | Worker register | name, category | list | none | workers → workers | none found | name required | yes | chain: step 3 |
| Jobs | `VIEWS.Jobs`, `FLOW` | Job work orders | party, fabric, meters (+ rate, due date, yarn, estimate now) | job list, progress | parties | jobs → jobs | no rate or due date | allowed status steps | status mapped, rate 0 | chain: step 1 |
| Production, single and bulk | `addProduction()` | Daily meters | date, shift, loom, job, worker, meters or start/end readings, rejected | entries | looms, jobs, workers | prod → production | none found | duplicate, future date, rejected ≤ meters, readings match, all-or-nothing | yes, with readings | chain: steps 4-5; readings test |
| Cancel production | `Production` view | Correction | reason | marked cancelled | wages | prod.void → void_reason | none found | not if on wage statement, delivered or settled | yes | chain |
| Wage rates | `rateFor()` | Per-meter rates | rate, date, worker/loom/job/fabric | approved rate | workers | rates → rates | none found | most specific wins; a tie blocks payment | yes | chain: wages |
| Wage statements | `Wages` view | Pay calculation | worker, period, bonus/deduction | draft, approved, paid | rates, production | wages → wages, wage_lines | floating point | basis confirmed; no double payment | yes, amounts re-checked | chain: 850 m case |
| Reconciliation | `material()` | Yarn difference | rule, job | difference, allowance | rules | recons → recons | floating point | settle only under approved rule | yes | chain: 900 kg case |
| Reports and CSV | `Reports` view | Period production | from, to | by loom, worker, job; CSV; print | production | derived | none found | date range | not needed | chain: reports |
| Dashboard | `VIEWS.Dashboard` | Daily view | none | KPIs, alerts | all | derived | no drill-down | none | not needed | chain: dashboard |
| Settings and rules | `Settings` view | Factory name and rules | pay basis, wastage rule | stored rules | none | rules → settings | none found | full rule before approval | not imported (set again) | chain |
| Audit log | `Audit log` view | History | automatic | list | all | audit → audit_log | editable | append-only | not imported | chain |
| Backup and restore | `Settings` | Safety | file | file | none | JSON → database file | see A4 | integrity check | `scripts/db-tool.js` | unit: backup |
| Sample data | `loadSample()` | Demo | button | demo records | all | flag → separate `demo.db` | mixed with real storage | separate database | refused by import | manual run |
| English/Urdu, light/dark | `t()`, `theme` | Comfort | toggle | UI | none | localStorage | partial Urdu | none | n/a | browser check |

## Changed behaviour (please check these)
- Job statuses "Material Issued", "In Production" and "Partially Completed" are now one status, `in_progress`. "Under Reconciliation" is now `completed`; settling is a separate action.
- "Today by loom/worker" and "Recent activity" moved from the dashboard to Reports and Audit log. Loom cards show today's meters.
- "Download backup" is now a command (`node scripts/db-tool.js backup`), not a button.
- "Erase all data" was removed on purpose.
