# Business discovery (Stage 0)

> Written before the build. Stage numbers refer to the first plan; current state is in PROJECT_STATUS.md.

## What is known

All of this comes from the specification. None of it has been checked against factory records.

| Item | Value |
|---|---|
| Industry | Textile / power loom |
| First market | Faisalabad, Pakistan |
| Looms | About 100–300 |
| Wastage | Percentage-based; base unknown |
| Wages | Per meter; rate structure unknown |

## Contradictions and gaps found in the specification

1. A single HTML file was first requested, but the specification needs a Node.js server and SQLite. Resolved: Node.js + SQLite, built in stages.
2. The dashboard asks for receivables, payables and pending orders, but Version 1 excludes sales and accounting. These cards wait for Stage 6.
3. The test list includes sales, accounting and customization, which belong to Stages 6 and 7. Their tests arrive with those modules.
4. The order timeline and profit per order need sales, dispatch and accounting (Stage 6).
5. Loom maintenance history is listed, but maintenance is a later release (Stage 6).
6. Urdu is a design requirement and also appears in Stage 7. Urdu and right-to-left support start in Stage 1 to avoid rework.
7. The public website is requested in section 11 and listed as a later release. Planned for Stage 7.
8. The suggested structure has three HTML pages. This build uses one page with ES modules, so layout and permissions live in one place.

## The supplied test scenarios

These check arithmetic only. They do not define factory rules.

- **Job work:** 1,000 kg issued − 900 kg reference consumption − 40 kg returned = 60 kg difference. A 3% allowance would be 27 kg of consumed yarn (33 kg left unexplained) or 30 kg of issued yarn (30 kg left). The base changes the answer, so BR-001 must be settled.
- **Wages:** 850 × Rs 12 = Rs 10,200. Rs 8,200 results only if the Rs 2,000 adjustment is a deduction.
- **Sales:** 9,000 × Rs 45 = Rs 405,000; less Rs 150,000 = Rs 255,000.

## Documents to collect (anonymised)

Yarn register, yarn issue slip, job-work challan, gate pass, daily production sheet, loom register, worker wage sheet, fabric receiving document, sales invoice. Remove identity card numbers, phone numbers and personal details first.

## Questions, in order of importance

Ask one at a time.

1. **In job work, is the yarn owned by the mill, by the customer, or both?** It decides the Stage 2 stock design.
2. On what quantity is the wastage percentage calculated?
3. What decides a worker's per-meter rate, and are rejected meters paid?
