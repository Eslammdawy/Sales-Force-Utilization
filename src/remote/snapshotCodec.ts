import type {
  AllocationRow,
  ParseFFResult,
  ParseSalesResult,
  SalesRow,
} from '../types/domain.ts';

export interface DmOwnEntry {
  names: string[];
  hiringDates: string[];
}

export interface SnapshotV1 {
  schema: 1;
  version: string;
  builtAt: string;
  timeZone: string;
  dict: string[];
  ff: {
    sheetName: string;
    allocationMonth: string | null;
    rawRowCount: number;
    droppedEmptyEmp5Count: number;
    droppedExcludedBumCounts: Record<string, number>;
    rowCount: number;
    cols: {
      positionId: number[];
      position?: number[];
      brickId: number[];
      brick: number[];
      line: number[];
      share: number[];
      date: number[];
      hiringDate: number[];
      emp1Code: number[];
      emp1Name: number[];
      emp1Username: number[];
      emp2Name: number[];
      emp2Username: number[];
      emp3Name: number[];
      emp3Username: number[];
      emp4Name: number[];
      emp4Username: number[];
      emp5Name: number[];
      emp5Username: number[];
    };
  };
  sales: {
    sheetName: string;
    salesMonth: string | null;
    rawRowCount: number;
    rowCount: number;
    cols: {
      l1Name: number[];
      l2Name: number[];
      l3Name: number[];
      l4Name: number[];
      l5Name?: number[];
      l1PosName?: number[];
      l2PosName?: number[];
      employeeCode?: number[];
      lineName?: number[];
      brandName: number[];
      itemName: number[];
      targetValue: number[];
      salesValue: number[];
      lastYearValue?: number[];
      date: number[];
    };
  } | null;
  dmOwn: Record<string, DmOwnEntry>;
  dmPosMap?: Record<string, string>;
}

export interface DecodedSnapshot {
  version: string;
  builtAt: string;
  timeZone: string;
  ffResult: ParseFFResult;
  salesResult: ParseSalesResult | null;
  dmOwn: Record<string, DmOwnEntry>;
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function gunzipToString(compressed: Uint8Array): Promise<string> {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('This browser does not support gzip decompression (DecompressionStream).');
  }
  const stream = new Blob([compressed as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

export function decodeSnapshotObject(snap: SnapshotV1): DecodedSnapshot {
  if (!snap || snap.schema !== 1 || !Array.isArray(snap.dict)) {
    throw new Error('Unsupported or corrupted snapshot payload.');
  }

  const d = snap.dict;
  const str = (col: number[] | undefined, i: number): string =>
    col ? (d[col[i] ?? 0] ?? '') : '';

  const fc = snap.ff.cols;
  const ffRows: AllocationRow[] = new Array(snap.ff.rowCount);
  for (let i = 0; i < snap.ff.rowCount; i++) {
    ffRows[i] = {
      positionId: str(fc.positionId, i),
      position: fc.position ? str(fc.position, i) : '',
      brickId: str(fc.brickId, i),
      brick: str(fc.brick, i),
      line: str(fc.line, i),
      share: fc.share[i] ?? 0,
      date: str(fc.date, i),
      hiringDate: str(fc.hiringDate, i),
      emp1Code: str(fc.emp1Code, i),
      emp1Name: str(fc.emp1Name, i),
      emp1Username: str(fc.emp1Username, i),
      emp2Name: str(fc.emp2Name, i),
      emp2Username: str(fc.emp2Username, i),
      emp3Name: str(fc.emp3Name, i),
      emp3Username: str(fc.emp3Username, i),
      emp4Name: str(fc.emp4Name, i),
      emp4Username: str(fc.emp4Username, i),
      emp5Name: str(fc.emp5Name, i),
      emp5Username: str(fc.emp5Username, i),
    };
  }

  const ffResult: ParseFFResult = {
    rows: ffRows,
    allocationMonth: snap.ff.allocationMonth,
    rawRowCount: snap.ff.rawRowCount,
    droppedEmptyEmp5Count: snap.ff.droppedEmptyEmp5Count,
    droppedExcludedBumCounts: snap.ff.droppedExcludedBumCounts ?? {},
    dmUsernameByPosition: snap.dmPosMap ?? {},
  };

  let salesResult: ParseSalesResult | null = null;
  if (snap.sales) {
    const sc = snap.sales.cols;
    const sRows: SalesRow[] = new Array(snap.sales.rowCount);
    for (let i = 0; i < snap.sales.rowCount; i++) {
      sRows[i] = {
        l1Name: str(sc.l1Name, i),
        l2Name: str(sc.l2Name, i),
        l3Name: str(sc.l3Name, i),
        l4Name: str(sc.l4Name, i),
        l5Name: str(sc.l5Name, i),
        l1PosName: str(sc.l1PosName, i),
        l2PosName: str(sc.l2PosName, i),
        employeeCode: str(sc.employeeCode, i),
        lineName: str(sc.lineName, i),
        brandName: str(sc.brandName, i),
        itemName: str(sc.itemName, i),
        targetValue: sc.targetValue[i] ?? 0,
        salesValue: sc.salesValue[i] ?? 0,
        lastYearValue: sc.lastYearValue ? (sc.lastYearValue[i] ?? 0) : 0,
        date: str(sc.date, i),
      };
    }
    salesResult = {
      rows: sRows,
      salesMonth: snap.sales.salesMonth,
      rawRowCount: snap.sales.rawRowCount,
    };
  }

  return {
    version: snap.version,
    builtAt: snap.builtAt,
    timeZone: snap.timeZone,
    ffResult,
    salesResult,
    dmOwn: snap.dmOwn ?? {},
  };
}

export async function decodeSnapshotPayload(base64Payload: string): Promise<DecodedSnapshot> {
  const bytes = base64ToBytes(base64Payload);
  const json = await gunzipToString(bytes);
  const parsed = JSON.parse(json) as SnapshotV1;
  return decodeSnapshotObject(parsed);
}
