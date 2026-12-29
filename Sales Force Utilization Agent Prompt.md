# Project: Sales Force Utilization (SFU)

## Your role
You are a senior React and TypeScript engineer. Build a production-quality web app for a pharma Sales Force Effectiveness (SFE) department in Egypt. It shows the sales organisation as a cascading tree, with vacancy rates and sales achievement at every level, and lets the user record new hires into vacant positions.

Inspect both Excel files yourself before writing code. If anything you find contradicts this brief, stop and tell me.

## Stack
- React 19, TypeScript (strict), Vite
- Tailwind CSS v4 and shadcn/ui
- React Flow (@xyflow/react) with dagre or elkjs for the tree
- Apache ECharts for the large top gauges; a small custom SVG gauge inside tree boxes (hundreds of boxes must stay fast)
- Zustand for state
- SheetJS (install the current version from the official SheetJS CDN, not the outdated npm package), parsing inside a Web Worker
- React Hook Form and Zod for the modal and data validation
- Dexie (IndexedDB) for persistence
- Vitest for data logic, Playwright for one end-to-end test

No backend in version 1. Put all data access behind a repository interface so a backend can be added later.

## Data source 1: FFAllocation (organisation structure)
Sheet `FFAllocation` (about 61,500 rows). Ignore the sheet `vc`.

Columns used: `PositionID, BrickID, Brick, Line, Share, Date, HiringDate, Emp1Name … Emp5Name, Emp1Code, Emp1Username … Emp5Username`.

| Column | Level |
|---|---|
| Emp1Name | Medical Rep |
| Emp2Name | DM |
| Emp3Name | AM |
| Emp4Name | LM |
| Emp5Name | BUM |

Rules, applied in this order:
1. Drop every row where `Emp5Name` is empty. These include manager-position rows where the columns are shifted one level.
2. Drop rows where `Emp5Name` is `BUM_others`, `Mohamrd Amin` or `Khalid Tawfeek` (their whole teams go with them). Match trimmed and case-insensitive, and keep this list in a config file.
3. A position is **vacant** when its name matches `/vac/i`. The CRM spells it many ways: Vacant, vacant, VACANT, Vaccant, Vacent, VACENT, Vacanr, VacantC1_LM.
4. Identify each person or position by `EmpNUsername` (or `Emp1Code` for reps), never by display name.
5. One row is one position-brick allocation, so count distinct positions, never rows.
6. `HiringDate` is a number in YYYYMMDD form. It may be empty.

## Data source 2: Sales achievement
Sheet `Raw Data` (about 23,400 rows, one per rep, product and customer type).

Columns used: `L1Name, EmployeeCode, LineName, BrandName, ItemName, TargetValue, SalesValue, LastYearValue, Date`. The sheet's `L2Name–L4Name` differ from FFAllocation for some reps. FFAllocation is the only source of truth for the hierarchy.

**This file has no brick column.** Achievement arrives per rep territory and is joined to the structure like this, trimmed and case-insensitive:
1. `EmployeeCode` = `Emp1Code`
2. else `EmployeeCode` = `Emp1Username`
3. else `L1Name` = `Emp1Name` **only when** `Emp1Name` is unique (belongs to exactly one rep) and **not vacant**; vacant or ambiguous name-only rows go to the Data Quality panel.

Never count a sales row twice.

## Calculations
- Achievement % = sum(SalesValue) / sum(TargetValue). A manager's figure sums all reps below them. Never average percentages.
- Target of 0 or empty: show "No target", not 0% or infinity.
- Negative sales are returns. Keep them in the sums.
- Utilization (Active %) at a level = active positions / all positions at that level. Always show active, vacant, and total counts (for example, "405 active / 191 vacant / 596 total").
- Gauge colours (all thresholds in config):
  - **Top-row Utilization (Active %) gauges:** below 80% red, 80–90% amber, 90% and above green.
  - **Tree-box Achievement % gauges:** below 90% red, 90% and above green. Scale 0–150%, with the true number printed even when it is higher.

## Layout
Keep it simple and clean.

1. **Header:** title, data month of each file, upload buttons, Line filter, Level filter, search by name, export button.
2. **Top row:** one Utilization (Active %) gauge per level (BUM, LM, AM, DM, Rep), each with active, vacant, and total counts (`<80%` red, `80–90%` amber, `>=90%` green).
3. **Main area:** cascading tree using a **Hybrid TB** layout — BUM → LM → AM → DM cascade top-to-bottom, and Reps stack vertically in a compact column beneath each expanded DM. Start with BUMs only and expand on demand. Include expand all, collapse all, zoom, pan and fit to screen.

Each box shows: name, level, line or lines, vacant or active badge, achievement gauge, target and sales values, and for managers the number of reps and vacancies below them. Vacant boxes look clearly different (dashed border and a text badge, not colour alone).

**Filters**
- Line: multi-select (`FFAllocation.Line` is the single source of truth). Gauges, counts, tree and achievement are all recalculated for the selected lines only. A multi-line LM/BUM covering at least one selected line is counted once at their level, and their rollups sum only the filtered reps beneath them.
- Level: focuses the chosen level. The tree expands down to it and highlights it.

## Hiring modal
- Clicking a box opens the modal. A separate chevron expands or collapses the box.
- **Rep modal:** shows the position, line, manager chain, full allocated bricks list with their share, and achievement by brand.
- **Manager modal:** shows the position, line(s), manager chain, team rollup summary, searchable/paginated allocated bricks list, and aggregated achievement by brand.
- For a vacant position at **any level** (Rep, DM, AM, LM, BUM), a form records: employee name (required), hiring date (required), salary in EGP (positive number), years of experience (0–50).
- After saving, the box becomes active, shows the new name with a "New hire" badge, and all utilization gauges update at once.
- A hire can be edited or removed (returns to vacant), with a confirmation.
- Store hires separately from the imported data, keyed by position username. Re-uploading a new month must not erase them. If a new file shows that position as filled, or no longer contains it, show a conflict panel with per-item actions:
  - Filled in new file: **Accept new file (drop local hire)** or **Keep local override**.
  - Removed from new file: **Remove** or **Keep archived for export**.
- Export the hires to Excel (with an **Include salaries** toggle checked by default for lossless round-trip, plus a confidentiality warning), and import them back.

## Data quality panel
Never drop data silently. Show:
- Sales and target rows that matched no position, with their totals and a download. "Unassigned" values are excluded from the tree but visible here.
- Reps with no sales rows.
- A warning when the two files are from different months.
- Line-brick groups assigned to more than one position, and whether their shares add to 100%.

## Security
- Salaries and names are confidential. Process files in the browser only, with no external calls or analytics.
- Hide salary by default, with a reveal button.
- Never commit the Excel files or exported data to Git. Add `/data` to `.gitignore`.
- Tell me plainly that browser storage is not access control. Multi-user use needs a backend with login and roles.

## Acceptance checks
Write these as tests against the current files (FFAllocation 202612, sales 202611). All lines, no hires recorded:

| Level | Positions | Vacant |
|---|---|---|
| Rep | 596 | 191 (32.0%) |
| DM | 115 | 20 (17.4%) |
| AM | 38 | 22 (57.9%) |
| LM | 21 | 9 (42.9%) |
| BUM | 9 | 0 |

- Allocation rows left after filtering: 10,542.
- Total target in the sales file: about 109,975,000. About 87.8% should match a position.
- Total sales: about 130,080,000. Only about 54.7% should match. Most of the rest sits under `LM_Dummy` (about 42.2M) and `LM1_others` (about 10.2M), and must appear in the data quality panel.

If your numbers differ, investigate and explain before continuing. Do not adjust the logic just to force a match.

## How to work
1. Profile the files and show me a short plan and the data model.
2. Build the parsing and calculation layer with tests. Show me the acceptance results.
3. Build the gauges and tree.
4. Add filters, the hiring modal and persistence.
5. Add the data quality panel and export, then polish: loading, empty and error states, dark mode, keyboard access.

Finish with a README that explains how to run the app and load next month's files.
