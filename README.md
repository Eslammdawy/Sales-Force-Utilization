# Sales Force Utilization (SFU)

A browser-local web application for a pharmaceutical Sales Force Effectiveness (SFE) department in Egypt. It visualises the sales hierarchy (`BUM → LM → AM → DM → Rep`) as a cascading interactive tree with utilization gauges, achievement rollups, local hire tracking, data quality auditing, and Excel export/import round-tripping.

## Privacy & Security Notice

- **Zero backend / local-only processing:** Excel parsing runs inside a Web Worker in your browser (SheetJS). Snapshots and local hires are persisted only in your browser's IndexedDB (`Dexie`). No data leaves your device.
- **Confidential data protection:** Salaries are masked by default with per-item reveal toggles, and `/data`, `/Data`, `*.xlsx`, and `*.xls` are excluded in `.gitignore`. Never commit Excel workbooks or exported hire files to Git.
- **Important limitation:** **Browser storage (IndexedDB) is not access control.** Anyone with access to the same browser profile can inspect stored data. Multi-user or enterprise deployment requires a backend with authentication and role-based access control (RBAC).

---

## Tech Stack

- **UI:** React 19, TypeScript (strict), Vite, Tailwind CSS v4 (with Light / Dark mode)
- **Visualisation:** React Flow (`@xyflow/react`) + `@dagrejs/dagre` (Hybrid TB layout), Apache ECharts (top utilization gauges), lightweight custom SVG mini gauges (tree cards)
- **State & Persistence:** Zustand, Dexie (IndexedDB) behind the `SfuRepository` interface
- **Parsing & Validation:** SheetJS (`xlsx` from official SheetJS CDN) in a Web Worker, React Hook Form + Zod
- **Testing:** Vitest (unit & acceptance tests), Playwright (end-to-end test)

---

## Getting Started

```bash
npm install
npm run dev
```

### Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start local Vite development server |
| `npm run typecheck` | Run TypeScript strict type checking (`tsc --noEmit`) |
| `npm run build` | Type-check and build production bundle into `dist/` |
| `npm test` | Run Vitest unit & acceptance test suites |
| `npm run test:e2e` | Run Playwright end-to-end test with synthetic fixtures |

---

## Monthly Data Workflow

### 1. First-Time Setup
On an empty workspace, drag and drop or upload both Excel workbooks:
1. **Structure (`FFAllocation`):** Must contain sheet `FFAllocation` with required columns (`PositionID, BrickID, Brick, Line, Share, Date, HiringDate, Emp1Name..Emp5Name, Emp1Code, Emp1Username..Emp5Username`).
   - Automatically drops rows with empty `Emp5Name` and excluded BUMs configured in `src/config/sfuConfig.ts` (`BUM_others`, `Mohamrd Amin`, `Khalid Tawfeek`).
   - Detects vacancies using `/vac/i` and counts distinct positions by `EmpNUsername`.
2. **Sales Achievement (`Raw Data`):** Must contain sheet `Raw Data` with required columns (`L1Name, EmployeeCode, LineName, BrandName, ItemName, TargetValue, SalesValue, LastYearValue, Date`).
   - Joins sales rows to `FFAllocation` strictly once in order: `Emp1Code` → `Emp1Username` → unique non-vacant `Emp1Name`. Unmatched rows are never dropped silently — they are reported in **Data Quality**.

### 2. Loading Next Month's Files
Use **Upload Structure** and **Upload Sales** in the header bar at any time:
- Workbooks are archived by `YYYYMM` month key inside IndexedDB.
- Use the **Month** selector in the filter bar to switch between current and archived historical months (historical months are read-only for hires).
- Use the **Sales pair** selector to override automatic month pairing if needed.
- Local hires are stored separately from Excel snapshots, keyed by normalized `positionUsername`. Re-uploading a new month **never erases** them.
- If a new structure file shows a locally hired position as:
  - **Filled in new file:** Choose **Accept new file (drop local hire)** or **Keep local override**.
  - **Removed from file:** Choose **Remove** or **Keep archived for export**.

---

## Data Quality Panel

Click **Data Quality** in the header to open the 4-tab slide-over drawer:
1. **Overview:** Month mismatch warning, FFAllocation filtering breakdown, excluded BUM counts, zero-share rows, sales join rule counts, target/sales match percentages, negative sales (returns), and line alignment mismatches.
2. **Unmatched Sales:** L4/fallback group summary (e.g., `LM_Dummy`, `LM1_others`) + searchable paginated raw unmatched rows. Includes **Download Unmatched Sales (.xlsx)** (2 sheets: `L4 Summary` + `Unmatched Rows`).
3. **Reps w/ No Sales:** Filterable list of reps with zero matched sales rows, with **View in tree** links.
4. **Shared Bricks:** Line-brick groups assigned to more than one position, highlighting groups where share sums do not equal 100%, with clickable **View** links.

Use **Download Full DQ Report (.xlsx)** in the drawer header to export all 4 sheets (`Overview`, `Unmatched Sales`, `Reps No Sales`, `Shared Bricks`).

---

## Export & Import

Click **Export** in the header (or **Export / Import** inside the **Hires** drawer):
- **Export Hires (`.xlsx`):**
  - **Include salaries** toggle is checked by default for lossless round-trips and displays a confidentiality warning. Unchecking it omits the `salaryEgp` column completely.
  - **Include archived hires** toggle controls whether archived hires are included.
- **Import Hires (`.xlsx`):**
  - Opens a preview panel with **Merge** (default) vs **Replace All** mode, per-row validation errors, and duplicate username detection.
  - Smart redacted-salary handling: when importing a file exported without `salaryEgp`, existing local hires retain their stored salary while brand-new hires missing a salary are flagged and skipped.
- **Export Utilization Snapshot (`.xlsx`):**
  - Exports the 5-level summary and position-level metrics respecting the active **Line** filter.

---

## Keyboard Shortcuts & Accessibility

- `/` — Focus the position search bar (when no dialog is open).
- `Tab` / `Shift+Tab` — Trapped inside open modals and drawers; focus returns to the trigger on close.
- `Escape` — Close active modal, drawer, or dropdown.
- `Enter` / `Space` on a focused org tree node — Open the position detail modal.
- `E` on a focused org tree node — Expand or collapse that manager's team.
- **Dark Mode:** Use the Sun / Moon toggle in the header. Theme preference is persisted in `localStorage` and applied immediately before first paint to prevent flashing.

---

## Architecture Overview

```text
src/
├── config/sfuConfig.ts          # Excluded BUMs, thresholds, required sheets/columns
├── domain/                      # Pure calculation, parsing, layout & Excel export/import logic
├── hooks/useDialogA11y.ts       # Focus trap, Escape close, and focus restore hook
├── repositories/                # SfuRepository interface + Dexie IndexedDB implementation
├── store/sfuStore.ts            # Zustand state & orchestration
├── workers/                     # Web Worker Excel parser + typed client
└── components/                  # Header, gauges, React Flow tree, modals, drawers, ErrorBoundary
e2e/sfu.spec.ts                  # Playwright end-to-end test using synthetic temp .xlsx files
tests/                           # Vitest unit, layout, phase, and acceptance tests
```

All persistence calls go through `src/repositories/types.ts` (`SfuRepository`), so replacing IndexedDB with a REST/GraphQL backend later requires only implementing that interface.
# Sales-Force-Utilization
