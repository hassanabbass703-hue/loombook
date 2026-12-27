# Business rules register

Statuses: VERIFIED (factory evidence), PROVISIONAL, CONFIGURABLE, UNKNOWN. **No rule is VERIFIED**: no factory evidence has been supplied.

## BR-001: UNKNOWN

1. **Unknown / rule:** Wastage calculation base
2. **Why it matters:** Changes every settlement
3. **Information required:** Factory statement plus a settled example: consumed, issued, production or other
4. **Depends on it:** Reconciliation
5. **Safe temporary behaviour:** Show raw differences only
6. **Before it becomes active:** Owner approves the base; rule versioned

## BR-002: UNKNOWN

1. **Unknown / rule:** Wastage percentage (3% is only a test figure) and whether it varies by yarn or fabric
2. **Why it matters:** Sets the allowed loss
3. **Information required:** Rate table from the factory
4. **Depends on it:** Reconciliation
5. **Safe temporary behaviour:** No allowance applied
6. **Before it becomes active:** Owner approves values with effective date

## BR-003: UNKNOWN

1. **Unknown / rule:** Yarn consumption per meter (0.100 kg is only a test figure)
2. **Why it matters:** Needed to estimate consumption
3. **Information required:** Measured consumption by fabric construction
4. **Depends on it:** Reconciliation, costing
5. **Safe temporary behaviour:** Do not calculate consumption
6. **Before it becomes active:** Approved value per fabric type

## BR-004: UNKNOWN

1. **Unknown / rule:** Wage rate structure
2. **Why it matters:** Sets pay
3. **Information required:** Recent wage sheets (names removed)
4. **Depends on it:** Wage engine
5. **Safe temporary behaviour:** No wage statements
6. **Before it becomes active:** Approved rate rules and precedence

## BR-005: UNKNOWN

1. **Unknown / rule:** Payable meters: gross, accepted or other
2. **Why it matters:** Rejections may or may not reduce pay
3. **Information required:** Factory practice with an example
4. **Depends on it:** Wages, quality
5. **Safe temporary behaviour:** Record both, pay nothing automatically
6. **Before it becomes active:** Owner approves basis

## BR-006: UNKNOWN

1. **Unknown / rule:** Meaning of a wage adjustment. The Rs 2,000 example only works as a deduction
2. **Why it matters:** Sign error changes pay by twice the amount
3. **Information required:** Types of bonus, deduction, advance
4. **Depends on it:** Wages
5. **Safe temporary behaviour:** Store type and direction explicitly
6. **Before it becomes active:** Types approved

## BR-007: CONFIGURABLE

1. **Unknown / rule:** Negative stock
2. **Why it matters:** Protects stock accuracy
3. **Information required:** Whether back-dated receipts happen
4. **Depends on it:** Inventory
5. **Safe temporary behaviour:** Refuse negative stock
6. **Before it becomes active:** Explicit policy change, audited

## BR-008: PROVISIONAL

1. **Unknown / rule:** Wage method is per meter (stated in the specification)
2. **Why it matters:** Core of wage design
3. **Information required:** Confirmation by factory document
4. **Depends on it:** Wages
5. **Safe temporary behaviour:** Design around per meter
6. **Before it becomes active:** Seen on a real wage sheet

## BR-009: PROVISIONAL

1. **Unknown / rule:** Rounding: half-up to 1 paisa per wage line
2. **Why it matters:** Totals must reproduce
3. **Information required:** Whether the factory rounds to rupees, and when
4. **Depends on it:** Wages, sales
5. **Safe temporary behaviour:** No money calculated yet
6. **Before it becomes active:** Factory confirms

## BR-010: PROVISIONAL

1. **Unknown / rule:** Internal units: grams, millimetres, paisa (integers)
2. **Why it matters:** Avoid floating point errors
3. **Information required:** Meter counter precision; maund or bag units in use
4. **Depends on it:** All quantities
5. **Safe temporary behaviour:** Use these; show kg, m, Rs
6. **Before it becomes active:** Confirm display units

## BR-011: UNKNOWN

1. **Unknown / rule:** Shift count, hours and night shift date
2. **Why it matters:** Affects production date and wages
3. **Information required:** Duty roster
4. **Depends on it:** Production, closing
5. **Safe temporary behaviour:** No shift logic yet
6. **Before it becomes active:** Shift table approved

## BR-012: PROVISIONAL

1. **Unknown / rule:** Default permissions of the five roles
2. **Why it matters:** Controls who can do what
3. **Information required:** Real job duties
4. **Depends on it:** Access control
5. **Safe temporary behaviour:** Editable templates
6. **Before it becomes active:** Owner reviews Roles page

## BR-013: PROVISIONAL

1. **Unknown / rule:** Sessions end after 30 minutes idle or 12 hours
2. **Why it matters:** Shared computers
3. **Information required:** Factory preference
4. **Depends on it:** Sign-in
5. **Safe temporary behaviour:** Keep defaults
6. **Before it becomes active:** Owner confirms

## BR-014: PROVISIONAL

1. **Unknown / rule:** Passwords need 10 or more characters
2. **Why it matters:** Account safety
3. **Information required:** Factory preference
4. **Depends on it:** Users
5. **Safe temporary behaviour:** Keep
6. **Before it becomes active:** Owner confirms

## BR-015: CONFIGURABLE

1. **Unknown / rule:** Time zone (default Asia/Karachi)
2. **Why it matters:** Dates on records
3. **Information required:** None
4. **Depends on it:** Display
5. **Safe temporary behaviour:** Store UTC
6. **Before it becomes active:** Set in Settings

## BR-016: CONFIGURABLE

1. **Unknown / rule:** Interface language
2. **Why it matters:** Staff comfort
3. **Information required:** None
4. **Depends on it:** UI
5. **Safe temporary behaviour:** English default
6. **Before it becomes active:** Set in Settings or per browser

## BR-017: UNKNOWN

1. **Unknown / rule:** Opening balance sign and cut-over date for parties
2. **Why it matters:** Wrong sign reverses who owes whom
3. **Information required:** Closing balances from current books
4. **Depends on it:** Parties, accounting
5. **Safe temporary behaviour:** Enter debit/credit explicitly
6. **Before it becomes active:** Accountant sign-off

## BR-018: UNKNOWN

1. **Unknown / rule:** Who may correct production, and until when
2. **Why it matters:** Prevents manipulation
3. **Information required:** Current practice
4. **Depends on it:** Production
5. **Safe temporary behaviour:** Permission plus audit, never overwrite
6. **Before it becomes active:** Owner approves window

## BR-019: UNKNOWN

1. **Unknown / rule:** When a day closes and who reopens it
2. **Why it matters:** Stable daily totals
3. **Information required:** Current closing routine
4. **Depends on it:** Daily closing
5. **Safe temporary behaviour:** No closing yet
6. **Before it becomes active:** Approved routine

## BR-020: UNKNOWN

1. **Unknown / rule:** Quality grades and rejection criteria
2. **Why it matters:** Affects billing and possibly pay
3. **Information required:** Inspection sheet
4. **Depends on it:** Quality, production
5. **Safe temporary behaviour:** Record rejected meters and reason
6. **Before it becomes active:** Grades approved

## BR-021: UNKNOWN

1. **Unknown / rule:** In job work, who owns the yarn: the mill or the customer
2. **Why it matters:** Customer yarn must not be counted as mill stock
3. **Information required:** Which job-work arrangements the factory runs
4. **Depends on it:** Inventory, job work, accounting
5. **Safe temporary behaviour:** Do not build stock tables until answered
6. **Before it becomes active:** Answer before Stage 2

## BR-022: UNKNOWN

1. **Unknown / rule:** Price billing period and currency; is Lite really $5 (100 times below Small)
2. **Why it matters:** Public price errors cost sales and trust
3. **Information required:** Owner decision
4. **Depends on it:** Website
5. **Safe temporary behaviour:** Publish no price
6. **Before it becomes active:** Written confirmation
