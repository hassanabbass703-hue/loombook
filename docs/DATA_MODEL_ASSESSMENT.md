# Data model assessment

**Good:** foreign keys on; STRICT tables; append-only stock moves, journal lines and audit log; wage lines keep the rate used; idempotency table.

**Weak or missing:**
- No company or branch column: adding multi-company later means a migration of most tables.
- No unit table: kg and m only; maund, bag and thaan are not supported.
- No tax fields.
- Settled reconciliations are stored as JSON.
- Imported stock has zero value, so cost reports on imported jobs are low until opening values are entered.
- No closed periods: back-dated entries are possible.
