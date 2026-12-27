# Business rules enforced by the software

No rule is verified against a real factory. The open questions are in BUSINESS_RULES_REGISTER.md.

- Stock cannot go below zero. A return cannot exceed what is still issued. A slip number cannot repeat for the same lot and movement type.
- Mill yarn carries purchase cost and is issued at weighted average cost. Customer-owned yarn has no value in the books and is only usable on that customer's jobs.
- **Note on BR-021:** the register said not to build stock tables until yarn ownership was confirmed. They were built with an owner field that supports both. Confirm which applies before real use.
- Meters: entered directly, or end reading minus start reading. Rejected cannot exceed produced.
- Wages: per meter, on gross or accepted meters as chosen in Settings. Each line rounds half-up to 1 paisa. The most specific approved rate applies; an unclear tie stops the statement.
- A production entry can be paid once. A paid or delivered entry cannot be cancelled.
- Wastage: nothing is calculated until base, percentage and grams per meter are approved.
- Delivery cannot exceed accepted meters. A failed latest inspection blocks delivery.
- Invoices use the job rate, less any discount. Every journal must balance. Posted lines are never edited; corrections are reversals.
- Credit limits are reported, not enforced.
- The same user can create and approve a wage statement if their role has both permissions.
