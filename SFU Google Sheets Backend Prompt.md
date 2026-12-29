# Task: use Google Sheets as the backend of Sales Force Utilization

## Context
Repo: https://github.com/Eslammdawy/Sales-Force-Utilization. It is a working React 19 + TypeScript app that reads two Excel files, keeps data and hires in IndexedDB (Dexie), and has tests. Read the code first and keep the existing calculations, UI and tests working. All persistence goes through `SfuRepository` (`src/repositories/types.ts`).

The backend is a Google Sheet (I will give you access; never write its URL or ID into the repo) with two tabs:
- `FFAllocation`: about 65,500 rows, 32 columns (including `Emp6Name`, `Emp6Username`, which you can ignore)
- `Sales`: about 23,400 rows, 20 columns. The Excel upload calls this sheet `Raw Data`, so support both names.

## Goals
1. The app loads from the Google Sheet by default.
2. I can still upload Excel files for a temporary view.
3. When a vacant Rep or DM is hired, saving in the app replaces the name in the sheet.
4. The Apps Script is small, clean and fast.

Before coding, show me your plan and the API contract.

## Backend: Apps Script
Container-bound script, kept in the repo under `apps-script/` and deployed with `clasp`. Split it into small files (router, read, write). No libraries, no spreadsheet ID in code.

### Endpoints
One web app with `doPost`. The client sends a JSON string as `Content-Type: text/plain` to avoid a CORS preflight. Every response is `{ ok, data }` or `{ ok: false, error: { code, message } }`.

| Action | Returns |
|---|---|
| `version` | Current data version and month. Must not read the data tabs. |
| `snapshot` | Compact structure and sales data |
| `hires` | Rows of the `Hires` tab |
| `saveHire` | Writes a hire |
| `removeHire` | Restores the previous vacant name |

### Performance rules
- Call `getValues()` once per tab, on only the columns needed. No cell-by-cell reads or writes.
- Do the filtering on the server, with the same rules as `parseExcel.ts`.
- Aggregate `Sales` by `EmployeeCode, L1Name, L4Name, LineName, BrandName`, summing `TargetValue, SalesValue, LastYearValue`. This cuts about 23,400 rows to about 5,600.
- Send columns as arrays with dictionary-encoded strings. Expected size is under 1 MB of JSON for both tabs.
- Aggregation changes row counts, so send the raw counts and the negative-sales count and total separately for the Data Quality panel.
- Cache the built snapshot, gzipped and split into chunks under the `CacheService` 100 KB limit, keyed by data version. If any chunk is missing, rebuild.
- Bump the version after app writes, on manual edits (`onEdit`), on imports or structural changes (installable `onChange`), and from a sheet menu item "SFU → Publish new data" for monthly refreshes. That item also prebuilds the cache.

## Access (single user, no sign-in)
I am the only user. Do **not** build Google Sign-In, a users list or roles.
- The Apps Script URL works for anyone who has it, so protect it with one long random access key stored in Script Properties.
- The app asks for the key once, keeps it in this browser, and sends it in the body of every request. A wrong or missing key returns `UNAUTHORIZED` and no data.
- Never put the key in the code, the build, `.env` or the repo.
- Add a "Forget key" button.
- Deploy as "Execute as me", access "Anyone". The web app URL goes in `.env` (with `.env.example`).

Give me the exact steps to create the key and deploy.

## Writing a hire (Rep and DM only)
AM, LM and BUM stay read-only in the sheet.

The request carries: `positionUsername, level, expectedCurrentName, newName, hiringDate, salary, yearsOfExperience`.

1. Take `LockService.getScriptLock()`.
2. Check that the current name still equals `expectedCurrentName` and is vacant (`/vac/i`). Otherwise return `CONFLICT` with the current name.
3. **Rep:** update `Emp1Name` and `HiringDate` (YYYYMMDD) on every row where `Emp1Username` matches.
4. **DM:** update `Emp2Name` on every row where `Emp2Username` matches, **and** `Emp1Name` and `HiringDate` on the DM's own position rows where `Emp1Username` matches. These own rows have an empty `Emp5Name`, so do not filter them out when writing.
5. Never change usernames or codes. They are the keys that join sales and hierarchy.
6. Batch the writes (`getRangeList(...).setValue(...)`), then bump the version.
7. Record the hire in the `Hires` tab.

Reject names that are empty, match `/vac/i`, or start with `= + - @`.

**Name format:** CRM names include territory and line, for example `Cairo east B_Vacant_C2`. Pre-fill the new name by replacing only the vacant word (`Cairo east B_<hire name>_C2`), show a preview, and let me edit it before saving.

### `Hires` tab (the script creates it)
`positionUsername, level, employeeName, sheetName, previousName, hiringDate, salaryEGP, yearsOfExperience, status, updatedAt`

Salary lives here, one row per position. Do **not** add a salary column to `FFAllocation`: it would repeat on every brick row, be visible to anyone opening that tab, and be lost when next month's data is pasted.

After a monthly refresh, compare `Hires` with `FFAllocation`. If a hired position shows vacant again or has a different name, list the conflict and let me choose: apply again or close the hire. Never overwrite automatically. Reuse the existing conflict modal.

## Frontend
- Add a Google Sheets implementation for remote data. Keep Dexie as the offline cache.
- On start: show cached data immediately, call `version`, and download the snapshot only if it changed.
- Show the data month, "Last synced", a Refresh button, and clear offline and error states. Recheck the version when the window regains focus.
- Never cache salaries in IndexedDB.
- A save shows progress and updates the UI only after the server confirms. No offline write queue.
- **Excel upload = preview mode.** It is held in memory only, never writes to the sheet, shows a clear banner, disables hiring, and has "Back to live data".
- Offer a one-time, confirmed migration of hires already saved in the browser.

## Security and repo hygiene
- The repo must not contain real data, the sheet URL, tokens or employee names. Use synthetic fixtures in tests.
- Update the README, including the statement that no data leaves the device, which will no longer be true.

## Acceptance checks
Current sheet (month 202611 for both tabs), before any hire:

| Level | Positions | Vacant |
|---|---|---|
| Rep | 593 | 193 |
| DM | 117 | 31 |
| AM | 38 | 17 |
| LM | 23 | 10 |
| BUM | 9 | 0 |

- 10,623 allocation rows remain after filtering.
- The same data gives identical counts and achievement through sync and through Excel upload.
- The existing acceptance tests target an older file. Keep them as they are, and add separate tests for the sync path.
- Hiring a test Rep and a test DM changes only the intended cells. Removing each restores them exactly. Test this on a **copy** of the sheet, never the live one.
- Saving from an out-of-date screen, after the name changed in the sheet, returns `CONFLICT`.
- A request with a wrong or missing key gets no data.
- Report measured times for `version`, a cached `snapshot`, a rebuilt `snapshot` and `saveHire`. Targets: under 2s, 4s, 20s and 5s. If Apps Script cannot meet them, tell me and propose a fix.
