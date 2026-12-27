# Testing

Run `npm test` or `node --test "tests/**/*.test.js"`. Unit, integration (HTTP) and security tests use temporary databases.

Manual checks done during the build on Linux with Chromium: all 19 pages at 360, 768, 1280 and 1920 px in English and Urdu (no sideways overflow or console errors), dialogs, search, dark theme, offline screen, demo script, backup/restore drill, and timing with 50,000 stock moves. Not done: Windows, Firefox, Safari, real phones, screen reader, load with many users.
