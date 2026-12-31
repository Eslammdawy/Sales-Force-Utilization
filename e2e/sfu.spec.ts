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

  // 7. Verify Undo/Remove buttons are absent, edit Ahmed Hassan, and verify drawer
  await page.getByText('Ahmed Hassan').click();
  const ahmedDialog = page.getByRole('dialog', {
    name: /Ahmed Hassan details/i,
  });
  await expect(ahmedDialog).toBeVisible();
  await expect(
    ahmedDialog.getByRole('button', { name: 'Remove Hire' }),
  ).toHaveCount(0);
  await expect(
    ahmedDialog.getByRole('button', { name: 'Undo Hire' }),
  ).toHaveCount(0);

  await ahmedDialog.getByRole('button', { name: 'Edit Hire' }).click();
  await ahmedDialog.getByLabel(/Employee Name/i).fill('Ahmed Edited');
  await ahmedDialog.getByRole('button', { name: 'Save Changes' }).click();
  const editedDialog = page.getByRole('dialog', {
    name: /Ahmed Edited details/i,
  });
  await expect(editedDialog).toBeVisible();
  await editedDialog.getByRole('button', { name: 'Close modal' }).click();

  await page.getByRole('button', { name: /^Hires/i }).click();
  const hiresDrawer = page.getByRole('dialog', { name: 'Local Hires Registry' });
  await expect(hiresDrawer.getByText('Ahmed Edited')).toBeVisible();
  await expect(
    hiresDrawer.getByRole('button', { name: 'Remove', exact: true }),
  ).toHaveCount(0);
  await expect(
    hiresDrawer.getByRole('button', { name: 'Undo', exact: true }),
  ).toHaveCount(0);
  await hiresDrawer.getByRole('button', { name: 'Close hires drawer' }).click();

  // 8. Re-import exported Hires (.xlsx) and verify round-trip restores Ahmed Hassan
  await page.getByRole('button', { name: 'Export' }).click();
  await expect(exportDialog).toBeVisible();
  await exportDialog.getByTestId('import-hires-input').setInputFiles(exportedPath);
  await expect(exportDialog.getByText(/Preview:/i)).toBeVisible();
  await exportDialog
    .getByRole('button', { name: /Confirm Import \(1\)/i })
    .click();
  await expect(exportDialog.getByText(/Imported 1 hire/i)).toBeVisible();
  await exportDialog.getByRole('button', { name: 'Close export modal' }).click();

  await page.getByRole('button', { name: /^Hires/i }).click();
  await expect(hiresDrawer.getByText('Ahmed Hassan')).toBeVisible();
  await hiresDrawer.getByRole('button', { name: 'Close hires drawer' }).click();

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

test('org tree fullscreen mode keeps toolbar, search, line filter, hides breadcrumb, and supports layered Escape', async ({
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
  const toolbar = page.getByTestId('org-tree-toolbar');
  const breadcrumb = page.getByTestId('org-tree-breadcrumb');
  const controls = page.locator('.react-flow__controls');
  const minimap = page.locator('.react-flow__minimap');

  await expect(breadcrumb).toBeVisible();
  await expandAllBtn.click();
  await fullscreenBtn.click();

  await expect(fullscreenRoot).toBeVisible();
  // Toolbar, compact Search, and Line filter stay visible in fullscreen; breadcrumb is hidden
  await expect(toolbar).toBeVisible();
  await expect(expandAllBtn).toBeVisible();
  await expect(breadcrumb).toHaveCount(0);
  await expect(exitFullscreenBtn).toBeVisible();
  await expect(
    toolbar.getByRole('textbox', { name: 'Search position by name' }),
  ).toBeVisible();
  await expect(toolbar.getByRole('button', { name: /All lines/i })).toBeVisible();
  await expect(controls).toBeVisible();
  await expect(controls.locator('.react-flow__controls-zoomin')).toBeVisible();
  await expect(controls.locator('.react-flow__controls-zoomout')).toBeVisible();
  await expect(controls.locator('.react-flow__controls-fitview')).toBeVisible();
  await expect(minimap).toHaveCount(0);

  // First Escape closes the modal while staying in fullscreen
  await page.getByText('Vacant Rep 1').click();
  const detailDialog = page.getByRole('dialog', {
    name: /Vacant Rep 1 details/i,
  });
  await expect(detailDialog).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(detailDialog).toBeHidden();
  await expect(fullscreenRoot).toBeVisible();

  // Second Escape exits fullscreen and restores normal layout
  await page.keyboard.press('Escape');
  await expect(fullscreenRoot).toHaveCount(0);
  await expect(expandAllBtn).toBeVisible();
  await expect(fullscreenBtn).toBeVisible();
  await expect(breadcrumb).toBeVisible();

  // Re-enter fullscreen and exit using the toolbar Exit fullscreen button
  await fullscreenBtn.click();
  await expect(fullscreenRoot).toBeVisible();
  await expect(breadcrumb).toHaveCount(0);
  await exitFullscreenBtn.click();
  await expect(fullscreenRoot).toHaveCount(0);
  await expect(expandAllBtn).toBeVisible();
  await expect(fullscreenBtn).toBeVisible();
  await expect(breadcrumb).toBeVisible();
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

test('fixed-height canvas avoids double scrolling, shows breadcrumb and pinned HUD, and exports whole-branch PNG', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  await page.getByTestId('empty-structure-input').setInputFiles(ffPath);
  await expect(page.getByText('Utilization (Active %) by Level')).toBeVisible();

  const toolbar = page.getByTestId('org-tree-toolbar');
  const breadcrumb = page.getByTestId('org-tree-breadcrumb');
  const canvas = page.getByTestId('org-tree-canvas');
  const controls = page.locator('.react-flow__controls');
  const minimap = page.locator('.react-flow__minimap');
  const expandAllBtn = page.getByRole('button', { name: 'Expand all' });
  const snapshotBtn = page.getByRole('button', { name: 'Snapshot' });

  await expect(toolbar).toBeVisible();
  await expect(breadcrumb).toBeVisible();
  await expect(breadcrumb).toContainText('All BUMs');

  // Breadcrumb sits directly below toolbar and never overlaps canvas
  const toolbarBox = await toolbar.boundingBox();
  const breadcrumbBox = await breadcrumb.boundingBox();
  const canvasBox = await canvas.boundingBox();
  expect(toolbarBox).not.toBeNull();
  expect(breadcrumbBox).not.toBeNull();
  expect(canvasBox).not.toBeNull();
  expect(breadcrumbBox!.y).toBeGreaterThanOrEqual(
    toolbarBox!.y + toolbarBox!.height - 1,
  );
  expect(canvasBox!.y).toBeGreaterThanOrEqual(
    breadcrumbBox!.y + breadcrumbBox!.height - 1,
  );

  // Page does not scroll vertically even after expanding all nodes
  await expandAllBtn.click();
  await page.waitForTimeout(450);

  const pageOverflow1366 = await page.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight,
  );
  expect(pageOverflow1366).toBeLessThanOrEqual(1);

  const canvasBoxExpanded = await canvas.boundingBox();
  expect(canvasBoxExpanded!.height).toBeCloseTo(canvasBox!.height, 0);

  await expect(controls).toBeVisible();
  await expect(minimap).toHaveCount(0);

  // Also check 1920x1080 viewport has zero double scroll
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForTimeout(250);
  const pageOverflow1920 = await page.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight,
  );
  expect(pageOverflow1920).toBeLessThanOrEqual(1);

  // Snapshot exports a valid timestamped PNG with whole open branch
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
  expect(bytes[0]).toBe(0x89);
  expect(bytes[1]).toBe(0x50);
  expect(bytes[2]).toBe(0x4e);
  expect(bytes[3]).toBe(0x47);
});

test('TV mode enlarges toolbar, hides breadcrumb, enforces zoom >= 1.0, and preserves unsaved dialog input on native fullscreen exit', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  await page.getByTestId('empty-structure-input').setInputFiles(ffPath);
  await expect(page.getByText('Utilization (Active %) by Level')).toBeVisible();

  const toolbar = page.getByTestId('org-tree-toolbar');
  const breadcrumb = page.getByTestId('org-tree-breadcrumb');
  const tvBtn = page.getByRole('button', { name: 'TV mode' });
  const fullscreenRoot = page.locator('[data-org-fullscreen="true"]');

  await expect(breadcrumb).toBeVisible();
  const normalToolbarH = (await toolbar.boundingBox())!.height;

  // Enter TV mode
  await tvBtn.click();
  await page.waitForTimeout(450);

  await expect(fullscreenRoot).toBeVisible();
  await expect(tvBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(fullscreenRoot).toHaveAttribute('data-tv-mode', 'true');

  // Toolbar is enlarged and breadcrumb is hidden in TV mode
  const tvToolbarH = (await toolbar.boundingBox())!.height;
  expect(tvToolbarH).toBeGreaterThan(normalToolbarH);
  await expect(breadcrumb).toHaveCount(0);

  // Viewport scale in TV mode is >= 1.0
  const tvZoom = await page.evaluate(() => {
    const vp = document.querySelector('.react-flow__viewport') as HTMLElement | null;
    if (!vp) return 0;
    const match = vp.style.transform.match(/scale\(([\d.]+)\)/);
    return match ? Number(match[1]) : 0;
  });
  expect(tvZoom).toBeGreaterThanOrEqual(0.99);

  // Expand down to Vacant Rep 1 and open the hire dialog with unsaved input
  await page.getByRole('button', { name: 'Expand all' }).click();
  await page.waitForTimeout(400);
  await page.getByText('Vacant Rep 1').click();

  const detailDialog = page.getByRole('dialog', {
    name: /Vacant Rep 1 details/i,
  });
  await expect(detailDialog).toBeVisible();
  const nameInput = detailDialog.getByLabel(/Employee Name/i);
  await nameInput.fill('Unsaved Candidate');

  // Simulate native browser Esc exiting fullscreen while dialog is open
  await page.evaluate(() => {
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => document.documentElement,
    });
    document.dispatchEvent(new Event('fullscreenchange'));
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => null,
    });
    document.dispatchEvent(new Event('fullscreenchange'));
  });

  await page.waitForTimeout(100);

  // Dialog remains open with unsaved input intact while TV mode turns off and breadcrumb returns
  await expect(detailDialog).toBeVisible();
  await expect(nameInput).toHaveValue('Unsaved Candidate');
  await expect(fullscreenRoot).toHaveCount(0);
  await expect(tvBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(breadcrumb).toBeVisible();

  // Close dialog cleanly with Escape now that native fullscreen exit guard has elapsed
  await page.waitForTimeout(250);
  await page.keyboard.press('Escape');
  await expect(detailDialog).toBeHidden();
});

test('single-branch accordion, Shift+Click multi-branch, breadcrumb collapse, and 3-col rep grid', async ({
  page,
}) => {
  const multiDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sfu-e2e-multi-'));
  const multiFfPath = path.join(multiDir, 'FFAllocation_Multi_202612.xlsx');
  try {
    const rows: Array<Array<string | number>> = [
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
    ];
    for (let i = 1; i <= 10; i++) {
      rows.push([
        `P1_${i}`,
        `B1_${i}`,
        `Brick ${i}`,
        'LineA',
        1,
        202612,
        20240115,
        `Alpha Rep ${i}`,
        'DM Alpha',
        'AM Alpha',
        'LM Alpha',
        'BUM Alpha',
        `A${i}`,
        `alpha_rep_${i}`,
        'dm_alpha',
        'am_alpha',
        'lm_alpha',
        'bum_alpha',
      ]);
    }
    rows.push([
      'P2_1',
      'B2_1',
      'Brick Z',
      'LineA',
      1,
      202612,
      20240115,
      'Beta Rep 1',
      'DM Beta',
      'AM Beta',
      'LM Beta',
      'BUM Beta',
      'B1',
      'beta_rep_1',
      'dm_beta',
      'am_beta',
      'lm_beta',
      'bum_beta',
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'FFAllocation');
    fs.writeFileSync(
      multiFfPath,
      XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer,
    );

    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/');
    await page.getByTestId('empty-structure-input').setInputFiles(multiFfPath);
    await expect(page.getByText('BUM Alpha')).toBeVisible();

    const breadcrumb = page.getByTestId('org-tree-breadcrumb');
    await expect(breadcrumb).toContainText('All BUMs');

    // Expand BUM Alpha -> LM Alpha -> AM Alpha -> DM Alpha
    await page.locator('[data-id="bum_alpha"] button[aria-label="Expand team"]').click();
    await expect(breadcrumb).toContainText('BUM Alpha');
    await page.locator('[data-id="lm_alpha"] button[aria-label="Expand team"]').click();
    await expect(breadcrumb).toContainText('LM Alpha');
    await page.locator('[data-id="am_alpha"] button[aria-label="Expand team"]').click();
    await expect(breadcrumb).toContainText('AM Alpha');
    await page.locator('[data-id="dm_alpha"] button[aria-label="Expand team"]').click();
    await expect(breadcrumb).toContainText('DM Alpha');
    await page.waitForTimeout(450);

    // Verify 10 reps under DM Alpha render in 3 columns with zero overlap
    const repBoxes = await page.evaluate(() => {
      const nodes = Array.from(
        document.querySelectorAll('.react-flow__node[data-id^="alpha_rep_"]'),
      );
      return nodes.map((el) => {
        const r = el.getBoundingClientRect();
        return {
          id: el.getAttribute('data-id') ?? '',
          x: Math.round(r.x),
          y: Math.round(r.y),
          w: Math.round(r.width),
          h: Math.round(r.height),
        };
      });
    });
    expect(repBoxes.length).toBeGreaterThanOrEqual(6);
    // Manual Fit zooms out to reveal all 10 reps + sibling BUM Beta
    await page.getByRole('button', { name: 'Fit', exact: true }).click();
    await page.waitForTimeout(450);
    const allRepBoxes = await page.evaluate(() => {
      const nodes = Array.from(
        document.querySelectorAll('.react-flow__node[data-id^="alpha_rep_"]'),
      );
      return nodes.map((el) => {
        const r = el.getBoundingClientRect();
        return {
          id: el.getAttribute('data-id') ?? '',
          x: Math.round(r.x),
          y: Math.round(r.y),
          w: Math.round(r.width),
          h: Math.round(r.height),
        };
      });
    });
    expect(allRepBoxes).toHaveLength(10);
    const distinctCols = new Set(allRepBoxes.map((b) => Math.round(b.x / 10)));
    expect(distinctCols.size).toBe(3);
    for (let i = 0; i < allRepBoxes.length; i++) {
      for (let j = i + 1; j < allRepBoxes.length; j++) {
        const a = allRepBoxes[i]!;
        const b = allRepBoxes[j]!;
        const overlap =
          a.x < b.x + b.w - 1 &&
          a.x + a.w > b.x + 1 &&
          a.y < b.y + b.h - 1 &&
          a.y + a.h > b.y + 1;
        expect(overlap).toBe(false);
      }
    }

    // Normal click on sibling BUM Beta closes BUM Alpha's branch
    await page.locator('[data-id="bum_beta"] button[aria-label="Expand team"]').click();
    await expect(page.locator('[data-id="lm_alpha"]')).toHaveCount(0);
    await expect(page.locator('[data-id="lm_beta"]')).toBeVisible();
    await expect(breadcrumb).toContainText('BUM Beta');

    // Zoom out via Fit so both BUM Alpha and BUM Beta are clickable on screen
    await page.getByRole('button', { name: 'Fit', exact: true }).click();
    await page.waitForTimeout(450);

    // Shift+Click on BUM Alpha opens it alongside BUM Beta
    await page
      .locator('[data-id="bum_alpha"] button[aria-label="Expand team"]')
      .click({ modifiers: ['Shift'] });
    await expect(page.locator('[data-id="lm_alpha"]')).toBeVisible();
    await expect(breadcrumb).toContainText('BUM Alpha');
    await page.getByRole('button', { name: 'Fit', exact: true }).click();
    await page.waitForTimeout(450);
    await expect(page.locator('[data-id="lm_beta"]')).toBeVisible();

    // Clicking "All BUMs" in breadcrumb collapses all
    await breadcrumb.getByRole('button', { name: 'All BUMs' }).click();
    await expect(page.locator('[data-id="lm_alpha"]')).toHaveCount(0);
    await expect(page.locator('[data-id="lm_beta"]')).toHaveCount(0);

    // Search jump opens only the path to DM Alpha and highlights it
    const searchInput = page.getByRole('textbox', { name: 'Search position by name' });
    await searchInput.fill('DM Alpha');
    await page.getByRole('option', { name: /DM Alpha/i }).click();
    await expect(page.locator('[data-id="dm_alpha"]')).toBeVisible();
    await expect(page.locator('[data-id="lm_beta"]')).toHaveCount(0);
  } finally {
    fs.rmSync(multiDir, { recursive: true, force: true });
  }
});
