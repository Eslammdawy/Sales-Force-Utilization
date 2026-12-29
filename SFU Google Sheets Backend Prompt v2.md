# Task: use Google Sheets as the backend of Sales Force Utilization (v2)

## Context
Repo: https://github.com/Eslammdawy/Sales-Force-Utilization. It is a working React 19 + TypeScript app. It reads two Excel files, keeps data and hires in IndexedDB (Dexie), and has tests. Read the code first, and keep the existing calculations, UI and tests working. All persistence goes through `SfuRepository` (`src/repositories/types.ts`).

The backend is a Google Sheet owned by a personal Gmail account. I am the only person with access to the file. I will give you access. Never write its URL or ID into the repo. It has two data tabs:
- `FFAllocation`: about 65,500 rows and 32 columns. Ignore `Emp6Name` and `Emp6Username`.
- `Sales`: about 23,400 rows and 20 columns. The Excel upload calls this sheet `Raw Data`, so support both names.

## Goals
1. The app loads from the Google Sheet by default.
2. I can still upload Excel files for a temporary preview.
3. When a vacant Rep or DM is hired, saving in the app writes the new name into the sheet. Undo is exact.
4. My manager can view the data with a read-only key. He cannot hire and never sees salaries.
5. The Apps Script is small, clean and fast.

Before coding, show me your plan and the API contract.

---

## Backend: Apps Script
A container-bound script, kept in the repo under `apps-script/` and deployed with `clasp`. Split it into small files (router, auth, read, write, cache, menu). No libraries, and no spreadsheet ID in the code.

### Transport
One web app with `doPost`. The client sends a JSON string as `Content-Type: text/plain` to avoid a CORS preflight. Every response is `{ ok: true, data }` or `{ ok: false, error: { code, message, field? } }`.
Error codes: `UNAUTHORIZED`, `FORBIDDEN`, `VALIDATION_ERROR`, `CONFLICT`, `NOT_FOUND`, `SERVER_ERROR`.

### Endpoints
| Action | Role | Returns |
|---|---|---|
| `version` | owner, viewer | `{ version, allocationMonth, salesMonth, role }`. Reads only Script Properties. Must not read the data tabs. |
| `snapshot` | owner, viewer | The gzipped snapshot, base64-encoded (see below). Never contains salaries. |
| `hires` | owner, viewer | Rows from `Hires`. The owner gets every field. The viewer gets them **without** salary or the undo columns. |
| `saveHire` | owner only | Writes a hire. |
| `removeHire` | owner only | Undoes a hire exactly. |
| `closeHire` | owner only | Marks a hire `closed` and leaves `FFAllocation` untouched. |

### Snapshot content
- **FFAllocation:** apply the same filter rules as `parseExcel.ts` on the server: drop rows with an empty `Emp5Name` and drop `EXCLUDED_BUM_NAMES`. Send the kept rows with only the columns the Excel parser reads. Also send `rawRowCount`, `droppedEmptyEmp5Count`, `droppedExcludedBumCounts` and the dominant `Date`.
- **Sales:** send **all raw rows**, not grouped, with every column the Excel parser reads (`L1Name`, `L2Name`, `L3Name`, `L4Name`, `EmployeeCode`, `LineName`, `BrandName`, `ItemName`, `TargetValue`, `SalesValue`, `LastYearValue`, `Date`).
- **No matching on the server.** The client rebuilds `ParseFFResult` and `ParseSalesResult` and runs the existing `buildOrgDataset` and Data Quality code, so sync and Excel share one code path.
- Encoding: columns as arrays, with dictionary-encoded strings. Expect about 1.6 MB of JSON before compression for both tabs. Gzip it with `Utilities.gzip` and base64-encode it. The browser decompresses it with `DecompressionStream('gzip')`. Measure and report the real sizes.

### Cell normalization (one shared function)
Read with `getValues()` and normalize so the output equals `cellToString` and `cellToNumber` in `parseExcel.ts`:
- Use the **spreadsheet** time zone (`getSpreadsheetTimeZone()`).
- Format by column. A `Date` object becomes `YYYYMM` in `Date` and `YYYYMMDD` in `HiringDate`.
- Write whole numbers without decimals or scientific notation. Read codes and usernames as text, with no `.0`.
- Keep `Share` at full precision. No rounding.
- Empty cells become `''` and number cells become `0`, exactly as the Excel parser does.
- Add a parity test against the Excel parser covering numbers, text, date cells, percentages and empty cells. If date cells differ, fix **both** paths to use the same rule.

### Performance rules
- Call `getValues()` once per tab, on only the needed columns. No reading or writing cell by cell.
- **Two-level cache, no time-based trigger:**
  1. Read from `CacheService` first (gzipped chunks under 100 KB, keyed by version). If any chunk is missing, treat it as a miss.
  2. On a miss, load the gzipped snapshot from **one private Drive file**. Overwrite this file in place and keep its ID in Script Properties. If its version matches, refill the cache.
  3. Rebuild from the sheet only if the Drive file is missing or its version is old.
- **Version race:** read the version before building. If it changed by the time the build finishes, don't store the build under the old version. Return it, but don't cache it.
- Version bumps:
  - After app writes, bump the version and rebuild both copies. A save counts as successful once the sheet and `Hires` are written. If the cache rebuild then fails, log it and don't report the save as failed.
  - Simple `onEdit` only bumps the version, because it can't write to Drive. Installable `onChange` (imports, structural changes) bumps the version too.
  - The menu item **"SFU → Publish new data"** (monthly refresh) bumps the version, rebuilds both copies, and saves `allocationMonth` and `salesMonth` to Script Properties so `version` can return them.
- Keep salaries out of the snapshot, the cache and the Drive file.

---

## Access: two keys, no sign-in
Do **not** build Google Sign-In, a users list or roles beyond these two keys.
- **Owner key** (me): full access. **Viewer key** (my manager): read-only.
- Store only **SHA-256 hashes** in Script Properties as `OWNER_KEY_HASH` and `VIEWER_KEY_HASH`, and compare them in constant time. **A missing hash denies access.**
- Generate keys from several `Utilities.getUuid()` values, at least 128 bits of randomness each. Never use `Math.random()`.
- Sheet menu items, each with a confirmation:
  - "Rotate owner key"
  - "Rotate viewer key"
  - "Revoke viewer access" (deletes the viewer hash without issuing a new one)

  Show a new key **once**, in a dialog. Never write it to a cell, a log or the repo.
- The server enforces the role. The viewer gets `FORBIDDEN` on `saveHire`, `removeHire` and `closeHire`, and never receives salaries.
- The app asks for the key once, keeps it in `localStorage`, and sends it in the body of every request. A wrong or missing key returns `UNAUTHORIZED` and no data. When it gets `UNAUTHORIZED`, the app clears the stored key **and all cached data**.
- Add a "Forget key" button. It also clears the cache.
- In viewer mode the app hides all hiring controls and salary fields.
- Never put a key in the code, the build, `.env` or the repo.
- Deploy as "Execute as me", access "Anyone".

Give me the exact steps to generate the keys and deploy.

---

## Writing a hire (Rep and DM only)
AM, LM and BUM stay read-only.

Request: `positionUsername, level, expectedCurrentName, newName, hiringDate, salary, yearsOfExperience`.

### Validation (return `VALIDATION_ERROR` with `field` and write nothing)
- **Level is worked out on the server** from the kept rows across all five username columns, ignoring case and extra spaces. Rep: it appears as `Emp1Username`. DM: it appears as `Emp2Username`. If a username appears at more than one level, reject it. AM, LM, BUM and unknown usernames are rejected. If the client's `level` disagrees, reject the request.
- `expectedCurrentName` is required.
- `newName`: trim it, remove control characters and repeated spaces, and allow at most 120 characters. Reject it if it is empty, matches `/vac/i`, or starts with `= + - @`.
- `hiringDate` must be a real calendar date, not after today in the spreadsheet time zone.
- `salary` must be a finite number above 0. `yearsOfExperience` must be between 0 and 50.
- Allow only **one active hire per position**.

### Steps
1. Take `LockService.getScriptLock()`.
2. Find the target rows:
   - **Rep:** every row where `Emp1Username` matches.
   - **DM:** every row where `Emp2Username` matches, **plus** the DM's own rows where `Emp1Username` matches. These own rows have an empty `Emp5Name`, so search them only after the level is confirmed, and don't filter them out.
3. Check that all target rows hold the **same** name, which equals `expectedCurrentName` and is vacant (`/vac/i`), and the same hiring date. Otherwise return `CONFLICT` with the current values and change nothing.
4. Save the undo values in `Hires`: `previousName` and `previousHiringDate`, plus `previousOwnName` and `previousOwnHiringDate` for a DM. Store empty values as empty.
5. Write:
   - **Rep:** `Emp1Name` and `HiringDate` on the Rep rows.
   - **DM:** `Emp2Name` on the rows below the DM, and `Emp1Name` and `HiringDate` on the DM's own rows.

   Write `HiringDate` in the type the column already uses. If there is nothing to detect from, write a `YYYYMMDD` number.
6. Never change usernames or codes. They join sales to the hierarchy.
7. Batch the writes (`getRangeList(...).setValue(...)`), append the `Hires` row, then bump the version.

### `removeHire` (undo a mistake)
- It needs the owner key and reads the level and target rows from `Hires`, not from the client.
- Every target row must still show the hired name **and** the hiring date the app wrote. Otherwise return `CONFLICT`.
- Restore every original value with its original type. Empty values go back as empty cells, never as `0` or `''` text. Set `status=removed` and keep the row. Hiring again later adds a new row.

### `closeHire`
Use it when new monthly data already includes the change. Set `status=closed` and leave `FFAllocation` untouched.

### Name format
CRM names include territory and line, for example `Cairo east B_Vacant_C2`. Pre-fill the new name by replacing only the vacant word (`Cairo east B_<hire name>_C2`), show a preview, and let me edit it before saving.

### `Hires` tab (the script creates it)
`hireId, positionUsername, level, employeeName, sheetName, previousName, previousHiringDate, previousOwnName, previousOwnHiringDate, writtenHiringDate, hiringDate, salaryEGP, yearsOfExperience, status (active|removed|closed), createdAt, updatedAt`

Hide the undo columns to keep the tab tidy (not for security). Salary is stored only here. Do **not** add a salary column to `FFAllocation`, because it would be lost when next month's data is pasted.

---

## Hire state and conflicts (replaces the old `filled_in_file` rule)
The sheet is the source of truth. Replace `detectHireConflicts` for live mode:
- **In sync:** the sheet's current name equals `Hires.sheetName`, ignoring case and extra spaces. Show the "New hire" badge with details from `Hires`.
- **Conflict:** the position shows vacant again, has a different name, or is no longer in the sheet. For DMs, check both the rows below the DM and the DM's own rows. If they disagree, treat it as a conflict.
- Reuse the existing conflict modal. Options: **Apply again** (a new `saveHire`), **Close hire**, or ignore for now. Never overwrite automatically.
- Hires no longer sit on top of the file data in live mode.
- Don't run hire conflict checks on Excel previews.

---

## Frontend
- Add a Google Sheets implementation for remote data. Keep Dexie **only as a cache of the latest synced snapshot**.
- On start: show cached data immediately, call `version`, and download the snapshot only if it changed. Recheck when the window regains focus.
- Show the data month, "Last synced", a Refresh button, and clear offline and error states. Warn if `FFAllocation` and `Sales` are from different months.
- Client timeouts with clear messages: `version` 15 s, `snapshot` 60 s, `saveHire` 30 s. After a save times out, refresh `hires` before allowing a retry, because the write may have succeeded.
- Never cache salaries in IndexedDB.
- A save shows progress and updates the UI only after the server confirms. No offline write queue.
- **Month archive:** in live mode, hide the month picker and sales pairing controls. Don't silently delete months already saved in IndexedDB. Offer to export them first. Keep the archive code and its tests, and list any code that is no longer reachable.
- **Excel upload = preview mode.** It is held in memory only. It never writes to the sheet, the archive or the live cache. It shows a clear banner, disables hiring and conflict checks, and has "Back to live data".
- **Migrating old local hires:** a one-time, confirmed migration. Each hire goes through `saveHire`, and any `CONFLICT` is shown to me. Afterwards, delete the local hires, including salaries, from IndexedDB and stop applying them on top of the data.

## Build and deployment
- I deploy by uploading `dist/` to EdgeOne by hand.
- `npm run build` produces a complete static site. The web app URL comes from `.env.production.local`, which stays out of Git. Provide `.env.example`.
- Turn off source maps. Add a build check that fails if `dist/` contains a key, the sheet ID or real data.
- Add the deployment steps to the README.

## Security and repo hygiene
- The repo must not contain real data, the sheet URL or ID, keys, or employee names. Use synthetic fixtures in tests.
- Update the README, including the old statement that no data leaves the device, which is no longer true.

---

## Acceptance checks
Current sheet (month 202611 for both tabs), before any hire:

| Level | Positions | Vacant |
|---|---|---|
| Rep | 593 | 193 |
| DM | 117 | 31 |
| AM | 38 | 17 |
| LM | 23 | 10 |
| BUM | 9 | 0 |

- 10,623 allocation rows remain after filtering, and about 23,400 raw sales rows are received.
- The same data gives **identical** results through sync and through Excel upload: level counts, achievement, `matchCounts`, unmatched rows (with `ItemName`) and the Data Quality export.
- Cell normalization parity tests pass.
- The existing acceptance tests target an older file. Keep them as they are, and add separate tests for the sync path.
- On a **copy** of the sheet, never the live one:
  - Hiring a test Rep and a test DM changes only the intended cells. Removing each restores them exactly, including empty cells and value types.
  - Saving from an out-of-date screen, after the name changed in the sheet, returns `CONFLICT`. So does removing a hire after the cells were edited by hand.
  - Target rows with mixed names or dates return `CONFLICT` and change nothing.
- Keys:
  - A wrong or missing key gets no data.
  - The viewer key gets `FORBIDDEN` on writes, and no salaries appear in any response.
  - The old viewer key fails immediately after rotation or revocation.
  - Missing hashes deny everyone.
- `dist/` contains no keys, sheet ID or real data.
- Report measured times and sizes. Targets:

  | Measurement | Target |
  |---|---|
  | `version` | under 2 s |
  | Cached `snapshot` | under 4 s |
  | `snapshot` from the Drive file | under 6 s |
  | Full rebuild | under 20 s |
  | `saveHire` | under 5 s |

  Also report the JSON and gzipped snapshot sizes. If Apps Script cannot meet a target, tell me and propose a fix.
