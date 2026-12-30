import { EXCLUDED_LINES, IGNORED_EMPLOYEE_NAME_PATTERN, VACANT_PATTERN } from '../config/sfuConfig.ts';
import { isVacantName, normalizeKey } from './buildOrgAndJoin.ts';
import type { DmOwnEntry } from '../remote/snapshotCodec.ts';
import type { RemoteHireRow } from '../remote/sheetsApi.ts';
import type {
  HireRecord,
  ParsedDataset,
  ParseFFResult,
  ParseSalesResult,
} from '../types/domain.ts';

export type LiveHireConflictKind =
  | 'vacant_again'
  | 'different_name'
  | 'missing'
  | 'dm_mismatch';

export interface LiveHireConflict {
  hire: RemoteHireRow;
  kind: LiveHireConflictKind;
  sheetNameNow?: string;
  dmOwnNames?: string[];
}

export function looseName(value: string): string {
  return value.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Cleans a sheet name the exact same way Apps Script Write.js does.
 */
export function cleanSheetName(raw: string): string {
  return raw.replace(/[\x00-\x1F\x7F]/g, '').replace(/\s+/g, ' ').trim();
}

export function validateClientSheetName(raw: string): string | null {
  const cleaned = cleanSheetName(raw);
  if (!cleaned) return 'Sheet name cannot be empty.';
  if (cleaned.length > 120) return 'Sheet name must be at most 120 characters.';
  if (VACANT_PATTERN.test(cleaned)) {
    return 'Sheet name cannot contain "vac" / "vacant".';
  }
  if (/^[=+\-@]/.test(cleaned)) {
    return 'Sheet name cannot start with =, +, -, or @.';
  }
  return null;
}

/**
 * Pre-fills the CRM sheet name by replacing only the vacant word inside the
 * current CRM name (e.g. "Cairo east B_Vacant_C2" -> "Cairo east B_Ahmed Ali_C2").
 */
export function prefillHireName(currentSheetName: string, personName: string): string {
  const cleanPerson = cleanSheetName(personName);
  if (!cleanPerson) return currentSheetName;

  const vacantWordRe = /(?:vacancy|vacant|vac)/i;
  if (vacantWordRe.test(currentSheetName)) {
    return currentSheetName.replace(vacantWordRe, cleanPerson);
  }
  return cleanPerson;
}

const VALID_MONTH_RE = /^\d{6}$/;

function isValidMonth(value: string | null | undefined): value is string {
  return Boolean(value && VALID_MONTH_RE.test(value.trim()));
}

/**
 * Determines whether an active hire from the Hires tab still applies to the
 * current synced data month. When a new month's CRM/Sales data arrives, stale
 * hires from earlier months are ignored so the updated CRM/Sales data wins.
 */
export function isLiveHireActiveForCurrentMonth(
  hire: RemoteHireRow,
  ffMonth: string | null,
  salesMonth: string | null,
  ffDisplayName?: string,
): boolean {
  if (hire.status !== 'active') return false;

  const validFf = isValidMonth(ffMonth) ? ffMonth.trim() : null;
  const validSales = isValidMonth(salesMonth) ? salesMonth.trim() : null;
  let latestDataMonth: string | null = null;
  if (validFf && validSales) {
    latestDataMonth = validFf >= validSales ? validFf : validSales;
  } else {
    latestDataMonth = validFf ?? validSales;
  }

  const hireMonth = isValidMonth(hire.structureMonth)
    ? hire.structureMonth.trim()
    : null;

  if (hireMonth) {
    if (latestDataMonth && latestDataMonth > hireMonth) {
      return false;
    }
    return true;
  }

  // Legacy hire row without structureMonth
  if (validFf && validSales && validSales > validFf) {
    return false;
  }
  if (
    ffDisplayName !== undefined &&
    looseName(ffDisplayName) !== looseName(hire.sheetName)
  ) {
    return false;
  }
  return true;
}

const EXCLUDED_LINE_SET = new Set<string>(EXCLUDED_LINES);

/**
 * Computes Rep usernames whose active current-month hire must be protected from
 * being overwritten by Sales.L1Name (e.g. Sales still saying Vacant this month).
 */
export function computeProtectedHireUsernames(
  ffResult: ParseFFResult | null,
  salesResult: ParseSalesResult | null,
  remoteHires: RemoteHireRow[],
): Set<string> {
  const protectedSet = new Set<string>();
  if (!ffResult || remoteHires.length === 0) return protectedSet;

  const repFfNameByUser = new Map<string, string>();
  for (const row of ffResult.rows) {
    if (EXCLUDED_LINE_SET.has(normalizeKey(row.line))) continue;
    if (
      IGNORED_EMPLOYEE_NAME_PATTERN.test(row.emp1Name) ||
      IGNORED_EMPLOYEE_NAME_PATTERN.test(row.emp2Name) ||
      IGNORED_EMPLOYEE_NAME_PATTERN.test(row.emp3Name) ||
      IGNORED_EMPLOYEE_NAME_PATTERN.test(row.emp4Name) ||
      IGNORED_EMPLOYEE_NAME_PATTERN.test(row.emp5Name) ||
      (row.position && IGNORED_EMPLOYEE_NAME_PATTERN.test(row.position))
    ) {
      continue;
    }
    const key = normalizeKey(row.emp1Username);
    if (key && !repFfNameByUser.has(key)) {
      repFfNameByUser.set(key, row.emp1Name.trim());
    }
  }

  const ffMonth = ffResult.allocationMonth;
  const salesMonth = salesResult?.salesMonth ?? null;

  for (const hire of remoteHires) {
    if (hire.status !== 'active' || hire.level !== 'Rep') continue;
    const key = normalizeKey(hire.positionUsername);
    if (!key) continue;
    const ffName = repFfNameByUser.get(key);
    if (isLiveHireActiveForCurrentMonth(hire, ffMonth, salesMonth, ffName)) {
      protectedSet.add(key);
    }
  }

  return protectedSet;
}

/**
 * Replaces the old filled_in_file rule in live mode.
 * The sheet is the source of truth:
 *  - Stale hires from earlier months are ignored (neither in-sync nor conflict).
 *  - In sync: sheet's current FFAllocation name equals Hires.sheetName (ignoring
 *    case/extra spaces), and for DMs, own rows (if any) agree with Hires.sheetName.
 *  - Conflict: vacant_again, different_name, missing, or dm_mismatch.
 */
export function detectLiveHireConflicts(
  dataset: ParsedDataset,
  dmOwn: Record<string, DmOwnEntry>,
  remoteHires: RemoteHireRow[],
): {
  conflicts: LiveHireConflict[];
  inSyncByUsername: Record<string, HireRecord>;
} {
  const conflicts: LiveHireConflict[] = [];
  const inSyncByUsername: Record<string, HireRecord> = {};
  const ffMonth = dataset.dataQuality.allocationMonth;
  const salesMonth = dataset.dataQuality.salesMonth;

  for (const hire of remoteHires) {
    if (hire.status !== 'active') continue;
    const key = normalizeKey(hire.positionUsername);
    const node = dataset.positionsById[key];
    const actualName = node ? (node.ffDisplayName ?? node.displayName) : undefined;

    if (!isLiveHireActiveForCurrentMonth(hire, ffMonth, salesMonth, actualName)) {
      continue;
    }

    if (!node) {
      conflicts.push({ hire, kind: 'missing' });
      continue;
    }

    const expected = looseName(hire.sheetName);
    const actual = looseName(actualName ?? '');

    if (isVacantName(actualName ?? '')) {
      conflicts.push({
        hire,
        kind: 'vacant_again',
        sheetNameNow: actualName,
      });
      continue;
    }

    if (actual !== expected) {
      conflicts.push({
        hire,
        kind: 'different_name',
        sheetNameNow: actualName,
      });
      continue;
    }

    if (hire.level === 'DM') {
      const own = dmOwn[key];
      if (own && own.names.length > 0) {
        const mismatched = own.names.some((n) => looseName(n) !== expected);
        if (mismatched) {
          conflicts.push({
            hire,
            kind: 'dm_mismatch',
            sheetNameNow: actualName,
            dmOwnNames: own.names,
          });
          continue;
        }
      }
    }

    // In sync: expose badge details (salary stays 0 for viewer / when stripped)
    inSyncByUsername[key] = {
      positionUsername: key,
      level: hire.level,
      employeeName: hire.employeeName,
      hiringDate: hire.hiringDate,
      salaryEgp: hire.salaryEGP ?? 0,
      yearsOfExperience: hire.yearsOfExperience,
      createdAt: hire.createdAt,
      updatedAt: hire.updatedAt,
      archived: false,
    };
  }

  return { conflicts, inSyncByUsername };
}

/**
 * Patches a cached ParseFFResult and dmOwn map in memory after saveHire succeeds
 * on the server without rebuilding the full snapshot.
 */
export function patchLiveSnapshotForHire(
  ffResult: ParseFFResult,
  dmOwn: Record<string, DmOwnEntry>,
  hire: RemoteHireRow,
  writtenHiringDateText?: string,
): { ffResult: ParseFFResult; dmOwn: Record<string, DmOwnEntry> } {
  const targetKey = normalizeKey(hire.positionUsername);
  const dateText = writtenHiringDateText ?? hire.hiringDate.replace(/-/g, '');

  const rows = ffResult.rows.map((row) => {
    if (hire.level === 'Rep' && normalizeKey(row.emp1Username) === targetKey) {
      return { ...row, emp1Name: hire.sheetName, hiringDate: dateText };
    }
    if (hire.level === 'DM' && normalizeKey(row.emp2Username) === targetKey) {
      return { ...row, emp2Name: hire.sheetName };
    }
    return row;
  });

  const nextDmOwn: Record<string, DmOwnEntry> = { ...dmOwn };
  if (hire.level === 'DM' && dmOwn[targetKey]) {
    nextDmOwn[targetKey] = {
      names: [hire.sheetName],
      hiringDates: [dateText],
    };
  }

  return {
    ffResult: { ...ffResult, rows },
    dmOwn: nextDmOwn,
  };
}

/**
 * Patches a cached ParseFFResult and dmOwn map in memory after removeHire succeeds
 * on the server without rebuilding the full snapshot.
 */
export function patchLiveSnapshotForRemove(
  ffResult: ParseFFResult,
  dmOwn: Record<string, DmOwnEntry>,
  hire: RemoteHireRow,
  restored: {
    nameText: string;
    hiringDateText: string;
    ownNameText: string;
    ownHiringDateText: string;
  },
): { ffResult: ParseFFResult; dmOwn: Record<string, DmOwnEntry> } {
  const targetKey = normalizeKey(hire.positionUsername);

  const rows = ffResult.rows.map((row) => {
    if (hire.level === 'Rep' && normalizeKey(row.emp1Username) === targetKey) {
      return { ...row, emp1Name: restored.nameText, hiringDate: restored.hiringDateText };
    }
    if (hire.level === 'DM' && normalizeKey(row.emp2Username) === targetKey) {
      return { ...row, emp2Name: restored.nameText };
    }
    return row;
  });

  const nextDmOwn: Record<string, DmOwnEntry> = { ...dmOwn };
  if (hire.level === 'DM' && dmOwn[targetKey]) {
    nextDmOwn[targetKey] = {
      names: [restored.ownNameText],
      hiringDates: [restored.ownHiringDateText],
    };
  }

  return {
    ffResult: { ...ffResult, rows },
    dmOwn: nextDmOwn,
  };
}
