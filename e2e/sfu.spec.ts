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
