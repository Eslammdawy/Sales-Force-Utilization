import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { buildOrgDataset } from '../../src/domain/buildOrgAndJoin.ts';
import { computeDashboardMetrics } from '../../src/domain/calculateMetrics.ts';
import { buildFullDataQualityWorkbook } from '../../src/domain/excelExportImport.ts';
import {
  parseFFAllocationBuffer,
  parseSalesBuffer,
} from '../../src/domain/parseExcel.ts';
import { decodeSnapshotPayload } from '../../src/remote/snapshotCodec.ts';
import { createGasEnv, FakeSheet } from '../appsScript/gasMock.ts';

function toArrayBuffer(buf: Buffer): ArrayBuffer {
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
}

describe('Excel vs Google Sheets sync parity', () => {
  it('produces identical parsed rows, DataQualityReport, and metrics for numbers, text, dates, percentages, and empties', async () => {
    const ffHeaders = [
      'PositionID', 'BrickID', 'Brick', 'Line', 'Share', 'Date', 'HiringDate',
      'Emp1Code', 'Emp1Name', 'Emp1Username', 'Emp2Name', 'Emp2Username',
      'Emp3Name', 'Emp3Username', 'Emp4Name', 'Emp4Username', 'Emp5Name', 'Emp5Username',
    ];
    const ffRows: unknown[][] = [
      ffHeaders,
      // Date cells (local dates matching Africa/Cairo spreadsheet timezone) + high-precision share
      ['P1', 'B1', 'Brick A', 'Line1', 0.333333333333, new Date(2026, 10, 1), new Date(2024, 0, 15), 1001, 'Rep Alpha', 'rep_1', 'DM One', 'dm_1', 'AM One', 'am_1', 'LM One', 'lm_1', 'BUM One', 'bum_1'],
      // Numeric date + empty hiring date + text share
      ['P2', 'B1', 'Brick A', 'Line1', '0.666666666667', 202611, '', '1002', 'Cairo_Vacant_1', 'rep_2', 'DM One', 'dm_1', 'AM One', 'am_1', 'LM One', 'lm_1', 'BUM One', 'bum_1'],
      // Excluded BUM
      ['P3', 'B2', 'Brick B', 'Line1', 1, 202611, '', '1003', 'Rep Ex', 'rep_3', 'DM Ex', 'dm_ex', 'AM Ex', 'am_ex', 'LM Ex', 'lm_ex', 'BUM_others', 'bum_ex'],
      // Excluded line (Non_Promoted)
      ['P5', 'B4', 'Brick D', 'Non_Promoted', 1, 202611, '', '1005', 'Rep NP', 'rep_np', 'DM One', 'dm_1', 'AM One', 'am_1', 'LM One', 'lm_1', 'BUM One', 'bum_1'],
      // Ignored Unknown/Others employee
      ['P6', 'B5', 'Brick E', 'Line1', 1, 202611, '', '1006', 'Unknown_MR_Line1', 'rep_unk', 'DM One', 'dm_1', 'AM One', 'am_1', 'LM One', 'lm_1', 'BUM One', 'bum_1'],
      // Empty Emp5Name (DM own row)
      ['P4', 'B3', 'Brick C', 'Line1', 1, 202611, 20230610, '1004', 'DM One', 'dm_1', '', '', '', '', '', '', '', ''],
    ];

    const salesHeaders = [
      'L1Name', 'L2Name', 'L3Name', 'L4Name', 'EmployeeCode', 'LineName',
      'BrandName', 'ItemName', 'TargetValue', 'SalesValue', 'LastYearValue', 'Date',
    ];
    const salesRows: unknown[][] = [
      salesHeaders,
      ['Rep Alpha', 'DM One', 'AM One', 'LM One', 1001, 'Line1', 'BrandX', 'Item 1', 1000, 1200, 900, new Date(2026, 10, 1)],
      ['Rep Alpha', 'DM One', 'AM One', 'LM One', '1001', 'Line1', 'BrandX', 'Item 2', 500, -100, 400, 202611],
      ['Ghost', 'L2G', 'L3G', 'LM_Unmapped', '9999', 'Line2', 'BrandY', 'Item Orphan', 300, 250, 200, 202611],
      ['Dummy Rep', 'L2D', 'L3D', 'LM_Dummy', '9998', 'Line2', 'BrandY', 'Item Dummy', 300, 250, 200, 202611],
      ['NP Ghost', 'L2G', 'L3G', 'LM_NP', '8888', 'Non_Promoted', 'BrandN', 'Item NP', 100, 200, 50, 202611],
      ['Unknown_MR_Line1', 'L2G', 'L3G', 'LM_U', '1006', 'Line1', 'BrandU', 'Item U', 100, 50, 0, 202611],
      ['Former Rep', 'L2G', 'L3G', 'LM_F', '7777', 'Line1', 'BrandF', 'Item F', 0, 0, 999, 202611],
    ];

    // 1. Excel path
    const ffWb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(ffWb, XLSX.utils.aoa_to_sheet(ffRows), 'FFAllocation');
    const ffBuf = toArrayBuffer(XLSX.write(ffWb, { type: 'buffer', bookType: 'xlsx' }));

    const salesWb = XLSX.utils.book_new();
    // Use "Sales" sheet name to verify support for both "Raw Data" and "Sales"
    XLSX.utils.book_append_sheet(salesWb, XLSX.utils.aoa_to_sheet(salesRows), 'Sales');
    const salesBuf = toArrayBuffer(XLSX.write(salesWb, { type: 'buffer', bookType: 'xlsx' }));

    const excelFF = parseFFAllocationBuffer(ffBuf);
    const excelSales = parseSalesBuffer(salesBuf);
    const excelDataset = buildOrgDataset(excelFF, excelSales);
    const excelMetrics = computeDashboardMetrics(excelDataset, [], {}, { mode: 'sheet' });

    // 2. Sync path (Apps Script -> gzip+base64 -> snapshotCodec)
    const env = createGasEnv([
      new FakeSheet('FFAllocation', ffRows),
      new FakeSheet('Sales', salesRows),
    ]);
    const ownerKey = (env.context.rotateKey_ as (r: string) => string)('owner');
    const snapRes = env.post({ action: 'snapshot', key: ownerKey });
    expect(snapRes.ok).toBe(true);
    const decoded = await decodeSnapshotPayload(snapRes.data.payload);

    const syncDataset = buildOrgDataset(decoded.ffResult, decoded.salesResult);
    const syncMetrics = computeDashboardMetrics(syncDataset, [], {}, { mode: 'sheet' });

    // Exact parity checks
    expect(decoded.ffResult).toEqual(excelFF);
    expect(decoded.salesResult).toEqual(excelSales);
    expect(syncDataset.dataQuality).toEqual(excelDataset.dataQuality);
    expect(syncMetrics.levelUtilization).toEqual(excelMetrics.levelUtilization);
    expect(syncMetrics.nodeMetricsById).toEqual(excelMetrics.nodeMetricsById);

    // Exact Data Quality Excel export parity
    const excelDqWb = buildFullDataQualityWorkbook(excelDataset.dataQuality);
    const syncDqWb = buildFullDataQualityWorkbook(syncDataset.dataQuality);
    expect(syncDqWb.SheetNames).toEqual(excelDqWb.SheetNames);
    for (const name of excelDqWb.SheetNames) {
      const excelSheetRows = XLSX.utils.sheet_to_json(excelDqWb.Sheets[name]!, { header: 1 });
      const syncSheetRows = XLSX.utils.sheet_to_json(syncDqWb.Sheets[name]!, { header: 1 });
      expect(syncSheetRows).toEqual(excelSheetRows);
    }
  });
});
