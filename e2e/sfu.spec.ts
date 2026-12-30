import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import * as XLSX from 'xlsx';

let tempDir = '';
let ffPath = '';
let salesPath = '';

test.beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sfu-e2e-'));
  ffPath = path.join(tempDir, 'FFAllocation_202612.xlsx');
  salesPath = path.join(tempDir, 'Sales_202611.xlsx');

  const ffRows = [
    [
      'PositionID',
      'BrickID',
      'Brick',
      'Line',
      'Share',
      'Date',
      'HiringDate',
      'Emp1Name',
      'Emp2Name',
      'Emp3Name',
      'Emp4Name',
      'Emp5Name',
      'Emp1Code',
      'Emp1Username',
      'Emp2Username',
      'Emp3Username',
      'Emp4Username',
      'Emp5Username',
    ],
    [
      'POS1',
      'B1',
      'Cairo East',
      'LineA',
      0.6,
      202612,
      20240115,
      'Sara Active',
      'DM One',
      'AM One',
      'LM One',
      'BUM One',
      'E001',
      'rep_active_1',
      'dm_1',
      'am_1',
      'lm_1',
      'bum_1',
    ],
    [
      'POS2',
      'B1',
      'Cairo East',
      'LineA',
      0.3,
      202612,
      '',
      'Vacant Rep 1',
      'DM One',
      'AM One',
      'LM One',
      'BUM One',
      'E002',
      'rep_vac_1',
      'dm_1',
      'am_1',
      'lm_1',
      'bum_1',
    ],
  ];
  const ffWb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    ffWb,
    XLSX.utils.aoa_to_sheet(ffRows),
    'FFAllocation',
  );
  fs.writeFileSync(
    ffPath,
    XLSX.write(ffWb, { type: 'buffer', bookType: 'xlsx' }) as Buffer,
  );

  const salesRows = [
    [
      'L1Name',
      'L2Name',
      'L3Name',
      'L4Name',
      'EmployeeCode',
      'LineName',
      'BrandName',
      'ItemName',
      'TargetValue',
      'SalesValue',
      'Date',
    ],
    [
      'Sara Active',
      'DM One',
      'AM One',
      'LM One',
      'E001',
      'LineA',
      'BrandAlpha',
      'AlphaTab',
      100000,
      120000,
      202611,
    ],
    [
      'Dummy Territory',
      'Dummy DM',
      'Dummy AM',
      'LM_Dummy',
      'DUM99',
      'LineA',
      'BrandBeta',
      'BetaTab',
      50000,
      40000,
      202611,
    ],
    [
      'Orphan Territory',
      'Orphan DM',
      'Orphan AM',
      'LM_Unmapped',
      'ORP99',
      'LineA',
      'BrandBeta',
      'BetaTab',
      50000,
      40000,
      202611,
    ],
  ];
  const salesWb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    salesWb,
    XLSX.utils.aoa_to_sheet(salesRows),
    'Raw Data',
  );
  fs.writeFileSync(
    salesPath,
    XLSX.write(salesWb, { type: 'buffer', bookType: 'xlsx' }) as Buffer,
  );
});

test.afterAll(() => {
  if (tempDir && fs.existsSync(tempDir)) {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('end-to-end SFU workflow: upload, hire, DQ, export/import, dark mode', async ({
  page,
}) => {
  await page.goto('/');

  // 1. Empty state renders with favicon & HPG logo
  await expect(
    page.getByText('Load your monthly SFE files to get started'),
  ).toBeVisible();
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute(
    'href',
    '/hpg-logo.jpg',
  );
  await expect(
    page.getByRole('img', { name: 'Hefny Pharma Group logo' }),
  ).toBeVisible();

  // 2. Upload Structure & Sales fixtures
  await page.getByTestId('empty-structure-input').setInputFiles(ffPath);
  await expect(page.getByText('Utilization (Active %) by Level')).toBeVisible();
  await page.getByTestId('header-sales-input').setInputFiles(salesPath);

  // 3. Gauges start collapsed by default; expand to inspect Rep gauge card
  const repCard = page
    .getByTitle('Click to focus Rep level in the tree')
    .filter({ hasText: 'Medical Rep' });
  const repPill = page
    .getByTitle('Click to focus Rep level in the tree')
    .filter({ hasNotText: 'Medical Rep' });
  await expect(repCard).toBeHidden();
  await expect(repPill).toBeVisible();
  await expect(page.getByText('Click a gauge to focus that level')).toHaveCount(0);
  await page.getByRole('button', { name: 'Utilization (Active %) by Level' }).click();
  await expect(repPill).toBeHidden();
  await expect(repCard).toBeVisible();
  await expect(repCard).toContainText('1 active');
  await expect(repCard).toContainText('1 vacant');
  await expect(repCard).toContainText('2 total');
  await expect(page.getByText('Month mismatch')).toBeVisible();

  // 4. Expand all, open Vacant Rep 1, record a new hire
  await page.getByRole('button', { name: 'Expand all' }).click();
  await page.getByText('Vacant Rep 1').click();

  const detailDialog = page.getByRole('dialog', {
    name: /Vacant Rep 1 details/i,
  });
  await expect(detailDialog).toBeVisible();
  await detailDialog.getByLabel(/Employee Name/i).fill('Ahmed Hassan');
  await detailDialog.getByLabel(/Hiring Date/i).fill('2026-12-15');
  await detailDialog.getByLabel(/Years of Experience/i).fill('4');
  await detailDialog.getByLabel(/Monthly Salary/i).fill('25000');
  await detailDialog.getByRole('button', { name: 'Record New Hire' }).click();

  const updatedDialog = page.getByRole('dialog', {
    name: /Ahmed Hassan details/i,
  });
  await expect(updatedDialog).toBeVisible();
  await updatedDialog.getByRole('button', { name: 'Close modal' }).click();

  // Rep gauge updates immediately to 2 active / 0 vacant / 2 total
  await expect(repCard).toContainText('2 active');
  await expect(repCard).toContainText('0 vacant');

  // 5. Inspect Data Quality drawer
  await page.getByRole('button', { name: /Data Quality/i }).click();
  const dqDialog = page.getByRole('dialog', {
    name: 'Data Quality Diagnostics',
  });
  await expect(dqDialog.getByText('Month mismatch detected')).toBeVisible();

  await dqDialog.getByRole('button', { name: /Unmatched Sales/i }).click();
  await expect(dqDialog.getByText('LM_Unmapped')).toBeVisible();
  await expect(dqDialog.getByText('LM_Dummy')).toBeHidden();
  await expect(
    dqDialog.getByText(
      'Unassigned / unmatched sales values are excluded from the org tree rollups and shown here for audit.',
    ),
  ).toBeHidden();

  await dqDialog.getByRole('button', { name: /Reps w\/ No Sales/i }).click();
  await expect(dqDialog.getByText('rep_vac_1')).toBeVisible();

  await dqDialog.getByRole('button', { name: /Shared Bricks/i }).click();
  await expect(dqDialog.getByText(/90\.0%/)).toBeVisible();
  await dqDialog.getByRole('button', { name: 'Close data quality drawer' }).click();

  // 6. Export Hires (.xlsx) with Include salaries checked by default
  await page.getByRole('button', { name: 'Export' }).click();
  const exportDialog = page.getByRole('dialog', { name: 'Export and Import' });
  await expect(exportDialog).toBeVisible();
  const includeSalariesCheckbox = exportDialog.getByLabel(/Include salaries/i);
  await expect(includeSalariesCheckbox).toBeChecked();
  await expect(exportDialog.getByText(/Confidential data:/i)).toBeVisible();

  const downloadPromise = page.waitForEvent('download');
  await exportDialog
    .getByRole('button', { name: /Export Hires \(\.xlsx\)/i })
    .click();
  const download = await downloadPromise;
  const exportedPath = path.join(tempDir, download.suggestedFilename());
  await download.saveAs(exportedPath);
  await exportDialog.getByRole('button', { name: 'Close export modal' }).click();

  // 7. Remove Ahmed Hassan in Local Hires drawer
  await page.getByRole('button', { name: /^Hires/i }).click();
  const hiresDrawer = page.getByRole('dialog', { name: 'Local Hires Registry' });
  await expect(hiresDrawer.getByText('Ahmed Hassan')).toBeVisible();
  await hiresDrawer.getByRole('button', { name: 'Remove' }).click();
  await hiresDrawer.getByRole('button', { name: 'Confirm Remove' }).click();
  await hiresDrawer.getByRole('button', { name: 'Close hires drawer' }).click();

  await expect(repCard).toContainText('1 active');
  await expect(repCard).toContainText('1 vacant');

  // 8. Re-import exported Hires (.xlsx) and verify round-trip restores utilization
  await page.getByRole('button', { name: 'Export' }).click();
  await expect(exportDialog).toBeVisible();
  await exportDialog.getByTestId('import-hires-input').setInputFiles(exportedPath);
  await expect(exportDialog.getByText(/Preview:/i)).toBeVisible();
  await exportDialog
    .getByRole('button', { name: /Confirm Import \(1\)/i })
    .click();
  await expect(exportDialog.getByText(/Imported 1 hire/i)).toBeVisible();
  await exportDialog.getByRole('button', { name: 'Close export modal' }).click();

  await expect(repCard).toContainText('2 active');
  await expect(repCard).toContainText('0 vacant');

  // 9. Toggle Dark Mode and verify persistence across reload (while gauges reset to collapsed)
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);

  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(repCard).toBeHidden();
  await page.getByRole('button', { name: 'Utilization (Active %) by Level' }).click();
  await expect(repCard).toContainText('2 active');
});

test('org tree fullscreen mode supports layered Escape and exit button', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('empty-structure-input').setInputFiles(ffPath);
  await expect(page.getByText('Utilization (Active %) by Level')).toBeVisible();

  const expandAllBtn = page.getByRole('button', { name: 'Expand all' });
  const fullscreenBtn = page.getByRole('button', { name: 'Fullscreen' });
  const exitFullscreenBtn = page.getByRole('button', {
    name: 'Exit fullscreen',
  });
  const fullscreenRoot = page.locator('[data-org-fullscreen="true"]');
  const controls = page.locator('.react-flow__controls');
  const minimap = page.locator('.react-flow__minimap');

  await expandAllBtn.click();
  await fullscreenBtn.click();

  await expect(fullscreenRoot).toBeVisible();
  await expect(expandAllBtn).toBeHidden();
  await expect(exitFullscreenBtn).toBeVisible();
  await expect(controls).toBeVisible();
  await expect(controls.locator('.react-flow__controls-zoomin')).toBeVisible();
  await expect(controls.locator('.react-flow__controls-zoomout')).toBeVisible();
  await expect(controls.locator('.react-flow__controls-fitview')).toBeVisible();
  await expect(minimap).toBeVisible();

  // First Escape closes the modal while staying in fullscreen
  await page.getByText('Vacant Rep 1').click();
  const detailDialog = page.getByRole('dialog', {
    name: /Vacant Rep 1 details/i,
  });
  await expect(detailDialog).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(detailDialog).toBeHidden();
  await expect(fullscreenRoot).toBeVisible();

  // Second Escape exits fullscreen and restores the toolbar
  await page.keyboard.press('Escape');
  await expect(fullscreenRoot).toHaveCount(0);
  await expect(expandAllBtn).toBeVisible();
  await expect(fullscreenBtn).toBeVisible();

  // Re-enter fullscreen and exit using the floating button
  await fullscreenBtn.click();
  await expect(fullscreenRoot).toBeVisible();
  await exitFullscreenBtn.click();
  await expect(fullscreenRoot).toHaveCount(0);
  await expect(expandAllBtn).toBeVisible();
  await expect(fullscreenBtn).toBeVisible();
});

test('primary header stays single-row with Upload dropdown at 1440px and 1100px', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('empty-structure-input').setInputFiles(ffPath);
  await expect(page.getByText('Utilization (Active %) by Level')).toBeVisible();
  await page.getByTestId('header-sales-input').setInputFiles(salesPath);
  await expect(page.getByText('Month mismatch')).toBeVisible();

  // Verify Upload dropdown opens, lists both menu items, and closes on Escape
  const uploadBtn = page.getByRole('button', { name: 'Upload' });
  await uploadBtn.click();
  const uploadMenu = page.getByRole('menu', { name: 'Upload Excel files' });
  await expect(uploadMenu).toBeVisible();
  await expect(
    uploadMenu.getByRole('menuitem', { name: /Upload Structure/i }),
  ).toBeVisible();
  await expect(
    uploadMenu.getByRole('menuitem', { name: /Upload Sales/i }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(uploadMenu).toBeHidden();

  const headerBar = page.getByTestId('header-primary-bar');
  const assertSingleRow = async (expectedWidth: number) => {
    const barBox = await headerBar.boundingBox();
    expect(barBox).not.toBeNull();
    expect(barBox!.height).toBeLessThanOrEqual(52);
    expect(barBox!.width).toBeLessThanOrEqual(expectedWidth + 1);

    const items = [
      headerBar.getByRole('heading', { name: 'Sales Force Utilization' }),
      headerBar.getByText(/^Structure:/),
      headerBar.getByText(/^Sales:/),
      headerBar.getByText('Month mismatch'),
      headerBar.getByRole('button', { name: 'Upload' }),
      headerBar.getByRole('button', { name: /Data Quality/i }),
      headerBar.getByRole('button', { name: /^Hires/i }),
      headerBar.getByRole('button', { name: /Manage Data/i }),
      headerBar.getByRole('button', { name: 'Export' }),
      headerBar.getByRole('button', { name: /Switch to (dark|light) mode/i }),
    ];

    const boxes = await Promise.all(items.map((loc) => loc.boundingBox()));
    const centers = boxes.map((box) => {
      expect(box).not.toBeNull();
      expect(box!.x + box!.width).toBeLessThanOrEqual(barBox!.x + barBox!.width + 1);
      return box!.y + box!.height / 2;
    });

    const minCenter = Math.min(...centers);
    const maxCenter = Math.max(...centers);
    expect(maxCenter - minCenter).toBeLessThanOrEqual(12);

    // Ensure no horizontal overflow on the primary bar
    const overflow = await headerBar.evaluate(
      (el) => el.scrollWidth - el.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  };

  // Default 1440px viewport: all secondary labels visible
  await assertSingleRow(1440);
  await expect(
    headerBar.getByRole('button', { name: /Data Quality/i }),
  ).toHaveCSS('width', /[6-9]\d|\d{3,}/);
  const dqBox1440 = await headerBar
    .getByRole('button', { name: /Data Quality/i })
    .boundingBox();
  const exportBox1440 = await headerBar
    .getByRole('button', { name: 'Export' })
    .boundingBox();
  expect(dqBox1440!.width).toBeGreaterThan(80);
  expect(exportBox1440!.width).toBeGreaterThan(60);

  // Narrower 1100px viewport: single row still holds, secondary labels collapse cleanly
  await page.setViewportSize({ width: 1100, height: 900 });
  await assertSingleRow(1100);
  const dqBox1100 = await headerBar
    .getByRole('button', { name: /Data Quality/i })
    .boundingBox();
  const exportBox1100 = await headerBar
    .getByRole('button', { name: 'Export' })
    .boundingBox();
  expect(dqBox1100!.width).toBeLessThan(65);
  expect(exportBox1100!.width).toBeLessThan(40);

  // Upload dropdown remains unclipped and clickable at 1100px
  await uploadBtn.click();
  await expect(uploadMenu).toBeVisible();
  const menuBox = await uploadMenu.boundingBox();
  expect(menuBox).not.toBeNull();
  expect(menuBox!.height).toBeGreaterThan(60);
  await page.keyboard.press('Escape');

  // Collapsed Data Quality button remains clickable by accessible name at 1100px
  await headerBar.getByRole('button', { name: /Data Quality/i }).click();
  await expect(
    page.getByRole('dialog', { name: 'Data Quality Diagnostics' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Close data quality drawer' }).click();
});

test('sticky upper-left controls, growing canvas scrollbar, pinned minimap, and PNG snapshot', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 620 });
  await page.goto('/');
  await page.getByTestId('empty-structure-input').setInputFiles(ffPath);
  await expect(page.getByText('Utilization (Active %) by Level')).toBeVisible();

  const toolbar = page.getByTestId('org-tree-toolbar');
  const canvas = page.getByTestId('org-tree-canvas');
  const controls = page.locator('.react-flow__controls');
  const minimap = page.locator('.react-flow__minimap');
  const expandAllBtn = page.getByRole('button', { name: 'Expand all' });
  const fullscreenBtn = page.getByRole('button', { name: 'Fullscreen' });
  const snapshotBtn = page.getByRole('button', { name: 'Snapshot' });

  // Upper-left Controls sit near the top-left of the canvas (right below toolbar)
  const toolbarBoxInitial = await toolbar.boundingBox();
  const controlsBoxInitial = await controls.boundingBox();
  expect(toolbarBoxInitial).not.toBeNull();
  expect(controlsBoxInitial).not.toBeNull();
  expect(controlsBoxInitial!.x).toBeLessThan(80);
  expect(controlsBoxInitial!.y).toBeGreaterThanOrEqual(
    toolbarBoxInitial!.y + toolbarBoxInitial!.height - 1,
  );
  expect(controlsBoxInitial!.y).toBeLessThan(310);

  // Measure collapsed canvas height, then expand all levels
  const collapsedCanvasBox = await canvas.boundingBox();
  expect(collapsedCanvasBox).not.toBeNull();

  await expandAllBtn.click();
  await page.waitForTimeout(350);

  const expandedCanvasBox = await canvas.boundingBox();
  expect(expandedCanvasBox).not.toBeNull();
  expect(expandedCanvasBox!.height).toBeGreaterThan(
    collapsedCanvasBox!.height + 200,
  );

  // Scroll the main window down and verify toolbar, Controls, and MiniMap stay pinned
  const maxWindowScroll = await page.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight,
  );
  expect(maxWindowScroll).toBeGreaterThan(200);

  await page.evaluate((y) => window.scrollTo(0, y), Math.min(350, maxWindowScroll));
  await page.waitForTimeout(100);

  const toolbarBoxScrolled = await toolbar.boundingBox();
  const controlsBoxScrolled = await controls.boundingBox();
  const minimapBoxScrolled = await minimap.boundingBox();
  expect(toolbarBoxScrolled!.y).toBeGreaterThanOrEqual(-1);
  expect(toolbarBoxScrolled!.y).toBeLessThanOrEqual(2);
  expect(controlsBoxScrolled!.y).toBeGreaterThanOrEqual(
    toolbarBoxScrolled!.y + toolbarBoxScrolled!.height - 1,
  );
  expect(controlsBoxScrolled!.y).toBeLessThanOrEqual(
    toolbarBoxScrolled!.y + toolbarBoxScrolled!.height + 24,
  );
  expect(minimapBoxScrolled!.y + minimapBoxScrolled!.height).toBeLessThanOrEqual(
    622,
  );
  expect(minimapBoxScrolled!.y + minimapBoxScrolled!.height).toBeGreaterThanOrEqual(
    580,
  );

  // Click Snapshot and verify a valid timestamped PNG download is produced
  const downloadPromise = page.waitForEvent('download');
  await snapshotBtn.click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(
    /^sfu-org-snapshot-\d{4}-\d{2}-\d{2}-\d{6}\.png$/,
  );
  const downloadedPath = await download.path();
  expect(downloadedPath).not.toBeNull();
  const bytes = fs.readFileSync(downloadedPath!);
  expect(bytes.length).toBeGreaterThan(1000);
  // PNG magic header: 0x89 0x50 0x4E 0x47
  expect(bytes[0]).toBe(0x89);
  expect(bytes[1]).toBe(0x50);
  expect(bytes[2]).toBe(0x4e);
  expect(bytes[3]).toBe(0x47);

  // Fullscreen mode should also scroll vertically with pinned Controls, Exit fullscreen, and MiniMap
  await fullscreenBtn.click();
  const fullscreenRoot = page.locator('[data-org-fullscreen="true"]');
  const exitFullscreenBtn = page.getByRole('button', {
    name: 'Exit fullscreen',
  });
  await expect(fullscreenRoot).toBeVisible();

  const maxFsScroll = await fullscreenRoot.evaluate(
    (el) => el.scrollHeight - el.clientHeight,
  );
  expect(maxFsScroll).toBeGreaterThan(200);

  await fullscreenRoot.evaluate(
    (el, y) => el.scrollTo(0, y),
    Math.min(350, maxFsScroll),
  );
  await page.waitForTimeout(100);

  const fsControlsBox = await controls.boundingBox();
  const fsExitBox = await exitFullscreenBtn.boundingBox();
  const fsMinimapBox = await minimap.boundingBox();
  expect(fsControlsBox!.y).toBeGreaterThanOrEqual(0);
  expect(fsControlsBox!.y).toBeLessThanOrEqual(24);
  expect(fsExitBox!.y).toBeGreaterThanOrEqual(0);
  expect(fsExitBox!.y).toBeLessThanOrEqual(24);
  expect(fsMinimapBox!.y + fsMinimapBox!.height).toBeLessThanOrEqual(622);
  expect(fsMinimapBox!.y + fsMinimapBox!.height).toBeGreaterThanOrEqual(580);

  await exitFullscreenBtn.click();
  await expect(fullscreenRoot).toHaveCount(0);
});
