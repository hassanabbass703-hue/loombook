# Changelog

## 0.4.1 (fixes found by attack and screen testing)
- A damaged old-backup file is now refused with a message instead of a server error.
- Very large amounts, gram rates and impossible dates are refused; one could stop the dashboard and reconciliation loading.
- Accountant can now choose workers and looms (wage statements were impossible).
- Store keeper can now choose a job when issuing yarn.
- Purchase orders list only suppliers.
- New attack tests in tests/security/attack.test.js.

## 0.4.0
- Purchase orders: order, receive (adds stock and the amount owed), close.
- Attendance: daily marking with monthly present/absent counts.
- Loom maintenance: tasks with due date, cost and repeat.
- Company-wide look and sign-in line; new two-panel sign-in screen.
- Daily report (copy, WhatsApp, print), loom status chart, more alerts.
- Backup download from Settings (owner).
- Database migration 004 runs automatically.

## 0.3.0
- New visual design; Customize panel: theme, accent colour, sidebar, background, spacing, corners, text size, animation, dashboard widgets (show, hide, order), daily target. Saved per browser.
- Daily briefing, finish-date estimates, Performance page, loom detail view.
- Excel (.xlsx) export of lists, printable invoice and wage slip, keyboard shortcuts.

## 0.2.0
- Added parties, yarn, jobs, looms, production, quality, wages, delivery, invoices, payments, accounting, costing, reconciliation, reports, insights, import, demo database.
- New single-file interface with English/Urdu and light/dark.
- Start scripts.

## 0.1.0
- Server, sign-in, users, roles, settings, audit log, backup.
