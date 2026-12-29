# Sales Force Utilization (SFU)

A React 19 + TypeScript web application for a pharmaceutical Sales Force Effectiveness (SFE) department in Egypt. It visualises the sales hierarchy (`BUM → LM → AM → DM → Rep`) as an interactive cascading tree with utilization gauges, achievement rollups, live hiring, data quality auditing, and Excel export.

The app supports a **Google Sheets + Apps Script** live backend (default when `VITE_SFU_API_URL` is configured) with two hashed access keys (`owner` and read-only `viewer`), while keeping **Excel upload as an in-memory preview mode**. When `VITE_SFU_API_URL` is unset (e.g. local dev / E2E tests), it runs in the original browser-local archive mode.

## Privacy & Security Notice

- **Data leaves the device in live mode:** In live mode, the browser communicates with your container-bound Google Apps Script web app over HTTPS (`POST` with `Content-Type: text/plain` to avoid CORS preflight). Structure and sales data are read from your private Google Sheet, compressed with gzip, cached in Apps Script (`CacheService` + a private Drive file), and cached locally in IndexedDB for fast offline display.
- **Salaries are never cached in IndexedDB:** Salaries live only in the `Hires` tab of your private Google Sheet. They are fetched into memory only when authenticated with the **owner** key and are **never** stored in the snapshot, CacheService, Drive cache, IndexedDB, or returned to **viewer** keys.
- **Access keys:** Keys are stored **only as SHA-256 hashes** in Script Properties (`OWNER_KEY_HASH`, `VIEWER_KEY_HASH`) and compared in constant time. Missing hashes deny everyone. Never put keys, spreadsheet IDs, or real employee data in `.env` files, source code, or Git.
- **Single-sheet access assumption:** The `Hires` tab (including salaries) sits in the same spreadsheet as `FFAllocation` and `Sales`. Keep the Google Sheet private to the owner only; share only the deployed web app URL + **viewer** key with managers.

---

## Tech Stack

- **Frontend:** React 19, TypeScript (strict), Vite (`build.sourcemap: false`), Tailwind CSS v4 (Light / Dark mode), React Flow (`@xyflow/react`), `@dagrejs/dagre`, Apache ECharts, Zustand, Dexie (IndexedDB), SheetJS (`xlsx`) in a Web Worker, React Hook Form + Zod
- **Backend:** Container-bound Google Apps Script (`apps-script/`, V8 runtime, deployed with `clasp`, zero external libraries)
- **Testing:** Vitest (unit, acceptance, `node:vm` Apps Script runtime, and Excel-vs-Sync parity tests), Playwright (E2E)

---

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start local Vite dev server |
| `npm run typecheck` | Run strict TypeScript check (`tsc --noEmit`) |
| `npm run build` | Type-check, build `dist/` (no source maps), and run `scripts/check-dist.mjs` |
| `npm test` | Run Vitest suites (including existing acceptance tests, Apps Script tests, and parity tests) |
| `npm run test:e2e` | Run Playwright end-to-end test with synthetic fixtures |

---

## Setup & Deployment Guide (Google Sheets Backend)

### 1. Install `clasp` and test on a copy first
```bash
npm install -g @google/clasp
clasp login
```
1. Make a **copy** of your Google Sheet in Google Drive (never test writes on the live sheet).
2. On the copy, open **Extensions → Apps Script**, copy the Script ID from **Project Settings**.
3. Copy `apps-script/.clasp.json.example` to `.clasp.json` at the project root (git-ignored) and paste the copy's Script ID.
4. Push the code:
   ```bash
   clasp push
   ```
5. In the Apps Script editor on the **copy**, open **Project Settings → Script Properties** and add `IS_TEST_COPY` = `true`.

### 2. Deploy the web app
1. In the Apps Script editor: **Deploy → New deployment → Web app**.
2. Set **Execute as**: `Me`.
3. Set **Who has access**: `Anyone`.
4. Copy the generated Web App URL (ends with `/exec`). Do **not** commit it.

### 3. Generate access keys & publish data
Reload the Google Sheet so the **SFU** menu appears:
1. **SFU → Rotate owner key** — confirm, copy the key shown once (starts with `sfuo_`).
2. **SFU → Rotate viewer key** — confirm, copy the key shown once (starts with `sfuv_`) to share with your manager.
3. **SFU → Install onChange trigger** — keeps the version updated on imports and structural edits.
4. **SFU → Publish new data** — bumps the version, records `allocationMonth`/`salesMonth`, and prebuilds both `CacheService` and the private Drive cache file.

To cut your manager's access immediately without changing yours:
- **SFU → Revoke viewer access** (deletes `VIEWER_KEY_HASH`), or **SFU → Rotate viewer key** (invalidates the old key and issues a new one).

### 4. Verify on the copy
1. Run **SFU → Run copy self-test** on the copy. It hires one vacant Rep and one vacant DM, checks that **only** the intended cells changed, undoes both, and confirms the entire `FFAllocation` tab matches byte-for-byte. (Refuses to run without `IS_TEST_COPY=true`.)
2. Measure timings and security checks from your terminal:
   ```powershell
   $env:SFU_API_URL = "https://script.google.com/macros/s/.../exec"
   $env:SFU_OWNER_KEY = "sfuo_..."
   $env:SFU_VIEWER_KEY = "sfuv_..."
   node scripts/measure.mjs
   ```
   Optional write round-trip (only on the copy):
   ```powershell
   node scripts/measure.mjs --test-write --username=rep_xxx --level=Rep --current="..._Vacant_..."
   ```

### 5. Deploy to the live sheet
1. Point `.clasp.json` (at the project root) to the **live** sheet's container-bound Script ID and run `clasp push`. Do **not** set `IS_TEST_COPY` on the live sheet.
2. Deploy as Web app (**Execute as: Me**, **Who has access: Anyone**).
3. Run **SFU → Rotate owner key**, **SFU → Rotate viewer key**, **SFU → Install onChange trigger**, and **SFU → Publish new data**.

### 6. Build and upload to EdgeOne
1. Copy `.env.example` to `.env.production.local` (git-ignored) and set `VITE_SFU_API_URL` to your live `/exec` URL.
2. Optionally set `$env:SFU_SHEET_ID = "..."` so `scripts/check-dist.mjs` verifies the sheet ID never leaked into the bundle.
3. Build and verify:
   ```bash
   npm run build
   ```
   `scripts/check-dist.mjs` fails the build if `dist/` contains any `.map` file, access key pattern, `SFU_SHEET_ID`, or real names sampled from local `Data/*.xlsx`.
4. Upload the contents of `dist/` manually to EdgeOne.

---

## Apps Script Architecture (`apps-script/`)

- `Config.js` — sheet/column definitions mirroring `src/config/sfuConfig.ts`
- `Normalize.js` — cell normalization mirroring `src/domain/parseExcel.ts` (uses spreadsheet time zone)
- `Auth.js` — SHA-256 key hashing, constant-time compare, key rotation & viewer revocation
- `Hires.js` — creates and reads the `Hires` tab (with hidden undo columns; stripped for viewer)
- `Snapshot.js` — column reads, FF filtering, raw Sales (no grouping), dictionary + gzip + base64
- `Cache.js` — L1 `CacheService` chunks (< 100 KB) + L2 private Drive file + version-race guard
- `Write.js` — `saveHire`, `removeHire`, `closeHire` (server-side level inference, lock, exact undo)
- `Router.js` — `doPost` router, JSON envelope, role enforcement
- `Menu.js` — `"SFU"` menu, `onEdit`, installable `onChange`, Publish, key dialogs, copy self-test

---

## Live Mode vs Excel Preview

- **Live mode:** Shows the single current month from Google Sheets, last synced time, Refresh, Forget key, and offline/error status. Rechecks the version on window focus. Only **Rep** and **DM** positions can be hired in Google Sheets (`AM`, `LM`, `BUM` are read-only).
- **Excel preview mode:** Uploading an Excel file in live mode parses it in memory only, displays a prominent banner with **Back to live data**, disables hiring and conflict checks, and never touches Google Sheets or IndexedDB.
- **Hire conflicts:** Live mode replaces the old `filled_in_file` rule. A hire is in sync when the sheet's name equals `Hires.sheetName` (ignoring case/extra spaces; for DMs, own rows must also agree). Conflicts (`vacant_again`, `different_name`, `missing`, `dm_mismatch`) let the owner choose **Apply again**, **Close hire**, or **Resolve Later**.
- **Legacy local data:** If an owner previously stored hires or archived months in IndexedDB, a one-time modal offers to migrate hires through `saveHire` (removing them locally once confirmed) and export archived months before deleting them.

### Unreachable / Legacy Archive Code (kept for local mode & existing tests)
The following remain in the codebase so `tests/phase*.test.ts`, `tests/acceptance.test.ts`, and `e2e/sfu.spec.ts` continue working unchanged, though they are hidden/unused in live Google Sheets mode:
- `src/domain/monthArchive.ts` (month picker & sales pairing override)
- `src/components/DataManagerPopover.tsx` (per-month snapshot deletion UI)
- `src/components/UploadConfirmModal.tsx` (archive month confirmation UI)
- `detectHireConflicts` in `src/domain/calculateMetrics.ts` (old `filled_in_file` rule; replaced by `detectLiveHireConflicts` in `src/domain/liveHires.ts` for live mode)
- `structureSnapshots` / `salesSnapshots` / `hires` Dexie tables (used only when `VITE_SFU_API_URL` is unset or for one-time migration)

---

## Keyboard Shortcuts & Accessibility

- `/` — Focus position search bar
- `Tab` / `Shift+Tab` — Trapped inside modals and drawers
- `Escape` — Close active modal, drawer, or dropdown
- `Enter` / `Space` on a tree node — Open position detail modal
- `E` on a tree node — Expand or collapse team
