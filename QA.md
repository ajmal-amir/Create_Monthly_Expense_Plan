# Verification record

Local checks on macOS with Node 20.20.1 and Playwright Core 1.65.2 using headless Chromium. The Pages workflow targets Node 22.

## Passed

- Nine public unit tests and six private baseline tests. Coverage includes aggregate half-cent rounding, negative balances, invalid amounts, empty plans, copying across years and malformed backups.
- The original backup validates with all 23 records. Legacy Groceries rows resolve to Household and Food. Legacy Other rows for household supplies, medical and dental, and clothing and school supplies resolve to Household and Food. Remaining Other rows resolve to Family and Savings until explicitly moved.
- Accordion tests cover global and individual toggles, keyboard activation and Escape, expansion preferences after reload and offline restart, counts, empty groups, subtotals, moves, chart changes and unchanged record IDs. An isolated legacy restore verified the linked attachment survived a move.
- Browser runs with private and public defaults. Captures at widths 1500, 1189, 1024, 820, 768, 390, 360 and 320 passed the page, table, KPI, legend and action overflow assertions. Desktop screenshots were visually compared with the reference. The additional month selector and save status take vertical space. Icons and font rendering differ from the artwork. Group percentages use actual plan data.
- Both period selectors, KPI and action entry points, salary changes, category editing, adding, grouping, canceling and removing, zero income, negative remaining, report history, month selection and copying over existing actuals.
- Receipt creation, editing, text attachment download after reload, removal, deletion, unsupported and oversized upload rejection, CSV downloads, malformed backup rejection and JSON restore with attachment recovery.
- IndexedDB blocked on startup, public subpath isolation, offline reload, offline Chromium restart with a persisted income change.
- Static artifact allowlist, zero defaults and spot checks for private identifiers, amounts and filenames. No remote deployment was performed.

## Before production sign-off

- Run the workflow in a dedicated project repository after approval. Verify the live subpath, first installation and upgrade from an earlier service worker.
- Test physical iPhone Safari and Android Chrome installation, standalone reopening offline, touch and keyboard behavior, camera uploads and device file downloads. Chromium viewport tests do not verify these.
- Test valid image and PDF attachments, replacement, large histories, quota exhaustion during writes or restore, and recovery under low device storage. Uploaded types are checked using declared MIME type. Restore only trusted backups.
- Check extreme currency values, long custom labels, accessibility with assistive technologies and browser zoom. Every data combination and confirmation branch has not been exercised.
- Avoid concurrent editors. A full-state save can overwrite another tab's changes. Browser data can be evicted. Store regular backups securely.
