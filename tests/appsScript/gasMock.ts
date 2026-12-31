import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';

const APPS_SCRIPT_DIR = path.resolve(process.cwd(), 'apps-script');
const SCRIPT_FILES = [
  'Config.js',
  'Normalize.js',
  'Hires.js',
  'Snapshot.js',
  'Cache.js',
  'Write.js',
  'History.js',
  'Router.js',
  'Menu.js',
];

function parseA1(a1: string): { row0: number; col0: number } {
  const m = /^([A-Z]+)(\d+)$/.exec(a1.trim().toUpperCase());
  if (!m) throw new Error(`Invalid A1 ref: ${a1}`);
  const letters = m[1]!;
  let col1 = 0;
  for (let i = 0; i < letters.length; i++) {
    col1 = col1 * 26 + (letters.charCodeAt(i) - 64);
  }
  return { col0: col1 - 1, row0: Number(m[2]) - 1 };
}

function stripLeadingApostrophe(val: unknown): unknown {
  if (typeof val === 'string' && val.startsWith("'")) {
    return val.slice(1);
  }
  return val;
}

export class FakeSheet {
  name: string;
  data: unknown[][];
  hiddenColumns: number[] = [];
  frozenRows = 0;
  readCount = 0;
  writeCount = 0;

  constructor(name: string, data: unknown[][]) {
    this.name = name;
    this.data = data.map((row) => row.slice());
  }

  getName(): string {
    return this.name;
  }

  getLastRow(): number {
    for (let r = this.data.length - 1; r >= 0; r--) {
      const row = this.data[r] ?? [];
      if (row.some((c) => c !== '' && c !== null && c !== undefined)) {
        return r + 1;
      }
    }
    return 0;
  }

  getLastColumn(): number {
    let max = 0;
    for (const row of this.data) {
      for (let c = row.length - 1; c >= 0; c--) {
        if (row[c] !== '' && row[c] !== null && row[c] !== undefined) {
          if (c + 1 > max) max = c + 1;
          break;
        }
      }
    }
    return max;
  }

  setFrozenRows(n: number): void {
    this.frozenRows = n;
  }

  hideColumns(col1: number): void {
    if (!this.hiddenColumns.includes(col1)) this.hiddenColumns.push(col1);
  }

  private ensureSize(row0: number, col0: number): void {
    while (this.data.length <= row0) this.data.push([]);
    const row = this.data[row0]!;
    while (row.length <= col0) row.push('');
  }

  getRange(row1: number, col1: number, numRows = 1, numCols = 1) {
    const sheet = this;
    return {
      getValues(): unknown[][] {
        sheet.readCount++;
        const out: unknown[][] = [];
        for (let r = 0; r < numRows; r++) {
          const rowOut: unknown[] = [];
          const src = sheet.data[row1 - 1 + r] ?? [];
          for (let c = 0; c < numCols; c++) {
            const val = src[col1 - 1 + c];
            rowOut.push(val === undefined ? '' : val instanceof Date ? new Date(val.getTime()) : val);
          }
          out.push(rowOut);
        }
        return out;
      },
      setValues(values: unknown[][]): void {
        sheet.writeCount++;
        for (let r = 0; r < values.length; r++) {
          const rowVals = values[r]!;
          for (let c = 0; c < rowVals.length; c++) {
            sheet.ensureSize(row1 - 1 + r, col1 - 1 + c);
            sheet.data[row1 - 1 + r]![col1 - 1 + c] = stripLeadingApostrophe(rowVals[c]);
          }
        }
      },
      setValue(val: unknown): void {
        sheet.writeCount++;
        const clean = stripLeadingApostrophe(val);
        for (let r = 0; r < numRows; r++) {
          for (let c = 0; c < numCols; c++) {
            sheet.ensureSize(row1 - 1 + r, col1 - 1 + c);
            sheet.data[row1 - 1 + r]![col1 - 1 + c] =
              clean instanceof Date ? new Date(clean.getTime()) : clean;
          }
        }
      },
      clearContent(): void {
        sheet.writeCount++;
        for (let r = 0; r < numRows; r++) {
          for (let c = 0; c < numCols; c++) {
            if (sheet.data[row1 - 1 + r]) {
              sheet.data[row1 - 1 + r]![col1 - 1 + c] = '';
            }
          }
        }
      },
      getSheet(): FakeSheet {
        return sheet;
      },
    };
  }

  getRangeList(a1List: string[]) {
    const sheet = this;
    return {
      setValue(val: unknown): void {
        sheet.writeCount++;
        const clean = stripLeadingApostrophe(val);
        for (const a1 of a1List) {
          const { row0, col0 } = parseA1(a1);
          sheet.ensureSize(row0, col0);
          sheet.data[row0]![col0] = clean instanceof Date ? new Date(clean.getTime()) : clean;
        }
      },
      clearContent(): void {
        sheet.writeCount++;
        for (const a1 of a1List) {
          const { row0, col0 } = parseA1(a1);
          if (sheet.data[row0]) sheet.data[row0]![col0] = '';
        }
      },
    };
  }

  clearContents(): void {
    this.writeCount++;
    this.data = [];
  }

  snapshotExact(): string[][] {
    return this.data.map((row) =>
      row.map((v) => {
        if (v === '' || v === null || v === undefined) return 'E:';
        if (v instanceof Date) return `D:${v.toISOString()}`;
        return `${typeof v}:${String(v)}`;
      }),
    );
  }
}

export class FakeSpreadsheet {
  sheets = new Map<string, FakeSheet>();
  timeZone: string;

  constructor(sheets: FakeSheet[], timeZone = 'Africa/Cairo') {
    this.timeZone = timeZone;
    for (const s of sheets) this.sheets.set(s.name, s);
  }

  getSpreadsheetTimeZone(): string {
    return this.timeZone;
  }

  getSheetByName(name: string): FakeSheet | null {
    return this.sheets.get(name) ?? null;
  }

  insertSheet(name: string): FakeSheet {
    const s = new FakeSheet(name, []);
    this.sheets.set(name, s);
    return s;
  }
}

function formatDateInTz(date: Date, timeZone: string, pattern: string): string {
  const dtf = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour12: false,
  });
  const parts = dtf.formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const yyyy = get('year');
  const MM = get('month');
  const dd = get('day');
  if (pattern === 'yyyy-MM-dd') return `${yyyy}-${MM}-${dd}`;
  if (pattern === 'yyyyMM') return `${yyyy}${MM}`;
  if (pattern === 'yyyyMMdd') return `${yyyy}${MM}${dd}`;
  throw new Error(`Unsupported formatDate pattern in fake: ${pattern}`);
}

export interface GasEnv {
  context: Record<string, unknown>;
  ss: FakeSpreadsheet;
  extraSpreadsheets: Map<string, FakeSpreadsheet>;
  props: Map<string, string>;
  cache: Map<string, string>;
  driveFiles: Map<string, { name: string; content: string }>;
  failDriveWrites: boolean;
  onBeforeBuildSnapshot?: () => void;
  post: (body: unknown) => { ok: boolean; data?: any; error?: { code: string; message: string; field?: string; current?: unknown } };
  sha256: (text: string) => string;
}

export function createGasEnv(
  sheets: FakeSheet[],
  timeZone = 'Africa/Cairo',
  extraSpreadsheets?: Record<string, FakeSpreadsheet>,
): GasEnv {
  const ss = new FakeSpreadsheet(sheets, timeZone);
  const extraMap = new Map<string, FakeSpreadsheet>(
    extraSpreadsheets ? Object.entries(extraSpreadsheets) : [],
  );
  const props = new Map<string, string>();
  const cache = new Map<string, string>();
  const driveFiles = new Map<string, { name: string; content: string }>();
  let driveSeq = 1;
  let locked = false;

  const env: GasEnv = {
    context: {},
    ss,
    extraSpreadsheets: extraMap,
    props,
    cache,
    driveFiles,
    failDriveWrites: false,
    post: (body) => {
      const doPost = env.context.doPost as (e: unknown) => { getContent: () => string };
      const resp = doPost({
        postData: {
          contents: typeof body === 'string' ? body : JSON.stringify(body),
        },
      });
      return JSON.parse(resp.getContent());
    },
    sha256: (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex'),
  };

  const sandbox: Record<string, unknown> = {
    console,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    isFinite,
    isNaN,
    parseInt,
    parseFloat,
    MimeType: { PLAIN_TEXT: 'text/plain' },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ss,
      openById: (id: string) => {
        const found = extraMap.get(id);
        if (!found) throw new Error(`Spreadsheet not found: ${id}`);
        return found;
      },
      flush: () => {},
      getUi: () => {
        throw new Error('UI not available in unit tests');
      },
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k: string) => props.get(k) ?? null,
        setProperty: (k: string, v: string) => {
          props.set(k, String(v));
        },
        deleteProperty: (k: string) => {
          props.delete(k);
        },
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k: string) => cache.get(k) ?? null,
        put: (k: string, v: string) => {
          if (Buffer.byteLength(v, 'utf8') > 100 * 1024) {
            throw new Error(`Cache value exceeds 100 KB limit for key ${k}`);
          }
          cache.set(k, v);
        },
        getAll: (keys: string[]) => {
          const out: Record<string, string> = {};
          for (const k of keys) {
            if (cache.has(k)) out[k] = cache.get(k)!;
          }
          return out;
        },
        putAll: (map: Record<string, string>) => {
          for (const [k, v] of Object.entries(map)) {
            if (Buffer.byteLength(v, 'utf8') > 100 * 1024) {
              throw new Error(`Cache value exceeds 100 KB limit for key ${k}`);
            }
            cache.set(k, v);
          }
        },
        remove: (k: string) => {
          cache.delete(k);
        },
      }),
    },
    DriveApp: {
      createFile: (name: string, content: string) => {
        if (env.failDriveWrites) throw new Error('Simulated Drive failure');
        const id = `drive_${driveSeq++}`;
        driveFiles.set(id, { name, content });
        return {
          getId: () => id,
          setContent: (next: string) => {
            if (env.failDriveWrites) throw new Error('Simulated Drive failure');
            driveFiles.set(id, { name, content: next });
          },
          getBlob: () => ({
            getDataAsString: () => driveFiles.get(id)?.content ?? '',
          }),
        };
      },
      getFileById: (id: string) => {
        if (!driveFiles.has(id)) throw new Error(`File not found: ${id}`);
        return {
          getId: () => id,
          setContent: (next: string) => {
            if (env.failDriveWrites) throw new Error('Simulated Drive failure');
            const f = driveFiles.get(id)!;
            f.content = next;
          },
          getBlob: () => ({
            getDataAsString: () => driveFiles.get(id)?.content ?? '',
          }),
        };
      },
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      computeDigest: (_alg: string, text: string) => {
        const buf = crypto.createHash('sha256').update(text, 'utf8').digest();
        return Array.from(buf).map((b) => (b > 127 ? b - 256 : b));
      },
      getUuid: () => crypto.randomUUID(),
      formatDate: formatDateInTz,
      newBlob: (data: string | number[], contentType?: string, name?: string) => {
        const buf =
          typeof data === 'string'
            ? Buffer.from(data, 'utf8')
            : Buffer.from(data.map((b) => (b < 0 ? b + 256 : b)));
        return {
          getBytes: () => Array.from(buf).map((b) => (b > 127 ? b - 256 : b)),
          getDataAsString: () => buf.toString('utf8'),
          getContentType: () => contentType ?? 'application/octet-stream',
          getName: () => name ?? 'blob',
          _buf: buf,
        };
      },
      gzip: (blob: { _buf: Buffer }) => {
        const gz = zlib.gzipSync(blob._buf);
        return {
          getBytes: () => Array.from(gz).map((b) => (b > 127 ? b - 256 : b)),
          _buf: gz,
        };
      },
      base64Encode: (bytes: number[]) => {
        const buf = Buffer.from(bytes.map((b) => (b < 0 ? b + 256 : b)));
        return buf.toString('base64');
      },
      base64Decode: (b64: string) => {
        const buf = Buffer.from(b64, 'base64');
        return Array.from(buf).map((b) => (b > 127 ? b - 256 : b));
      },
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => {
          if (locked) return false;
          locked = true;
          return true;
        },
        releaseLock: () => {
          locked = false;
        },
      }),
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (content: string) => ({
        setMimeType: () => ({ getContent: () => content }),
        getContent: () => content,
      }),
    },
  };

  vm.createContext(sandbox);
  for (const file of SCRIPT_FILES) {
    const code = fs.readFileSync(path.join(APPS_SCRIPT_DIR, file), 'utf8');
    vm.runInContext(code, sandbox, { filename: file });
  }

  // Wrap buildSnapshotData_ to support version-race testing
  const origBuild = sandbox.buildSnapshotData_ as (...args: unknown[]) => unknown;
  sandbox.buildSnapshotData_ = (...args: unknown[]) => {
    const res = origBuild(...args);
    env.onBeforeBuildSnapshot?.();
    return res;
  };

  env.context = sandbox;
  return env;
}
