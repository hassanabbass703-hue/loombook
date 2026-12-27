# Architecture decision records

## ADR-1 Keep Node.js built-ins and SQLite (not Next.js, NestJS, PostgreSQL)
The directive recommends the larger stack. An earlier specification forbade npm packages, and a tested foundation already existed. Result: no install step, runs on one office computer. Cost: no horizontal scaling, one writer, no ready-made component library. Revisit if several companies or sites must share one server.

## ADR-2 One HTML interface served by the server
Requested as a single file. It needs the server for data; opened directly it only shows start instructions.

## ADR-3 Single company per installation
Multi-company and branches are not built. Separate companies use separate installations and databases, so their data cannot mix inside the software.

## ADR-4 Integer units and a double-entry ledger
Grams, millimetres, paisa; BigInt for multiplication and division. Posted journal lines are protected by triggers.

## ADR-5 Rule-based insights, no AI model
Answers come from fixed queries over records and say whether they are facts or estimates. No forecasts are invented.

## ADR-6 Demo data in a separate database
`scripts/demo.js` builds `database/data/demo.db`. Real data is never mixed with sample data.
