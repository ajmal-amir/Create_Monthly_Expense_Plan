# Household Expense Planner

A local-first, static budget planner. The browser runs the application without a backend, external scripts or analytics. Node is used for development, testing and building.

## Run locally

Use Node 22 or newer. Run `npm start` and visit http://localhost:8000/. Keep the same host, port and browser profile to access existing records. The development server listens on loopback only. It serves the original defaults from ignored `private/defaults.js` when available. A clean checkout uses generic zero-value categories. Existing saved records take priority.

Run `npm run build` and visit http://localhost:8000/planner/ with the server running to preview the public build. The preview uses a separate database. Changing repository paths creates a different database name. Export before changing URLs or upgrading an existing installation that used a shared database. Restore from the old URL's backup if the new view is empty.

## GitHub Pages

1. Obtain approval before pushing or deploying. Use a dedicated repository rooted at this project. Check `git rev-parse --show-toplevel` before staging anything. Review the file list for private content. Keep the original implementation plan, reference image, local screenshots, receipts and backups out of Git.
2. Run the checks below and inspect `dist/`. The build copies only application assets, checks zero defaults and computes a release-specific service worker cache key. Never deploy the development folder. The development worker uses a fixed key, so unregister it or clear only the application cache when testing local code changes. Clearing site storage also deletes records.
3. After approval, select GitHub Actions under repository Settings → Pages. Manually run “Publish sanitized planner to GitHub Pages” from the reviewed revision. The workflow runs unit tests and uploads only `dist/`. Pushing alone does not trigger publication.
4. Verify the published URL starts with zero amounts in a fresh browser. Use a trusted origin. Other applications on the same origin can access IndexedDB even under different paths. Import a trusted JSON backup through Backup / Export → Restore backup. This replaces all months. Export first.
5. For iPhone use Safari → Share → Add to Home Screen. For Android use Chrome → Install app or Add to Home screen. Launch from the icon online once before restoring data. Check offline reopening and back up before clearing any website data.

## How it works
- Monthly planned amounts stay intact. The Biweekly column shows outstanding amounts for the selected 14-day period. Dashboard expenses and charts show the scheduled plan. The pay-period summary and section balances track what remains.
- Monthly payments count in full on the due day. Days 29–31 use the last day of shorter months when necessary. Custom payments use a separate amount on the chosen day each month. Every-payday payments can use a fixed amount or half the monthly budget. Vehicle Maintenance defaults to half each payday as a savings transfer. Use Edit expense to change the allocation method.
- Household and Food, Fuel, and Parking default to variable budgets. They receive half their monthly budget each payday, rounded to cents, unless a per-period amount is entered. Fuel splits the pay period into two weeks and Parking splits it into 14 days. In Biweekly, expand Allocation details and choose Edit allocations to adjust individual weeks or days for that period. The period total reflects the edits. Monthly budgets and purchases stay unchanged. Choose Restore default amounts and save to undo the edits. Record purchases under the corresponding category in Receipts. Any excess is reported separately and cannot reduce other balances.
- Check a scheduled payment in Biweekly to mark the full payment complete for that period. Uncheck to reverse it. Completion is saved locally and included in JSON backups. Scheduled payments without a due date are listed as unscheduled and excluded until configured, including Car Wash.
- Income uses half the monthly salary. Use ‹ and › to change period.
- Enter any payday in Settings to position the pay periods. Until then they are counted from the 1st of the current month. A period that crosses two months uses each month's own budget, and an edit changes only the month in which that expense is due.
- Expenses saved before due dates existed have none. They stay out of the Biweekly plan, which shows how many are missing and offers Set due dates to fill them in together.
- Both period controls are synchronized. Editing always accepts the complete monthly amount.
- Add Expense creates a planned category. Receipts records actual spending and optionally stores local image/PDF/text attachments of up to 10 MB each.
- In Household and Food, select a store to record a dated grocery purchase. Use **＋ Add store or website** to save a custom shop for all months. Custom stores and optional purchase descriptions are included in JSON backups. Choose any purchase category. Store totals include all categories for the selected pay period. The tracker compares all store purchases with the original Household and Food allocation for that period in both views. In both tabs, the Household and Food header keeps Monthly fixed and shows Every payday as the original period allocation less store purchases in that period, down to zero. Monthly rows show planned amounts with monthly store balances underneath. Biweekly rows show remaining balances after purchases. Purchases outside this group count as actual spending and reduce the corresponding variable balance when applicable. Dashboard totals remain planned amounts. Use the pencil icon on a store card to manage individual purchases for the selected month, or use Receipts. The trash icon hides a store across all months while preserving its receipts and deductions. Restore it under **＋ Add store or website**. The tracker appears when this group contains a row named Groceries.
- Copy to Next Month copies only the income and budget; existing actual expense records on the destination month are preserved.
- Reports distinguish actual recorded monthly spending from planned budget. The charts calculate group totals from the data, not the illustrative percentages from the mockup.
- All data is browser-origin-specific and device-specific; it is not synced with other phones. Clearing browser/site data can delete the database. Export and securely store backups regularly. Backups contain sensitive information and are not encrypted by the app. The app has no access lock; protect the device itself.
- PWA offline support caches the static app after a successful load. Test your own Safari/Android installation and offline behavior before relying on it.

- Open Reports for monthly history. Selecting a new month starts a copy of the nearest previous plan without its actuals. When there is no earlier plan, the app copies the nearest later one, or uses the initial defaults if nothing is saved.
- Use one editing tab at a time. Each save writes the full budget history and attachments. Concurrent edits can overwrite one another. If saving fails, immediately export the in-memory backup before closing.

## Verification

Run the following commands with the matching Chromium browser installed. The development dependency is used only for tests.

```sh
npm ci
npx playwright-core install chromium
npm test
npm run e2e
```

The browser suite uses isolated profiles, runs with local and generic defaults, and writes screenshots to ignored `private/`. When available, run `node --test private/baseline.test.js` for the original budget checks. See [QA notes](QA.md) for scope and remaining device checks.
