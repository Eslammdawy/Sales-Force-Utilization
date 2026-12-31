import type { ParsedDataset } from '../types/domain.ts';
import { normalizeKey } from './buildOrgAndJoin.ts';
import { formatMonthLabel } from './monthArchive.ts';

export type BrickHistoryMetricMode = 'value' | 'units';
export type BrickHistoryScopeMode = 'share' | 'full';

export interface BrickHistoryBrandSeries {
  value: number[];
  units: number[];
}

export interface BrickHistoryResponse {
  found: boolean;
  matchedBrickName: string | null;
  months: string[];
  brands: Record<string, BrickHistoryBrandSeries>;
  historyVersion: string;
  cached?: boolean;
}

export interface BrickHistoryMatrixRow {
  month: string;
  label: string;
  brandAmounts: number[];
  total: number;
}

export interface BrickHistoryMatrix {
  brands: string[];
  rows: BrickHistoryMatrixRow[];
  averageByBrand: number[];
  averageTotal: number;
  loadedMonthCount: number;
  periodLabel: string;
}

/**
 * Derives distinct brands per normalized line key from the active dataset.
 * Prefers explicit Sales.lineName when non-empty; otherwise infers each row's
 * line(s) from the matched rep's FFAllocation lines.
 */
export function getLineBrandsMap(dataset: ParsedDataset): Record<string, string[]> {
  const byLine = new Map<string, Map<string, string>>();

  const addBrand = (rawLine: string, rawBrand: string) => {
    const lineKey = normalizeKey(rawLine);
    const brand = rawBrand.trim();
    const brandKey = normalizeKey(brand);
    if (!lineKey || !brandKey) return;

    let brandMap = byLine.get(lineKey);
    if (!brandMap) {
      brandMap = new Map<string, string>();
      byLine.set(lineKey, brandMap);
    }
    if (!brandMap.has(brandKey)) {
      brandMap.set(brandKey, brand);
    }
  };

  for (const [repId, rows] of Object.entries(dataset.salesByRepId)) {
    const repLines = dataset.positionsById[repId]?.lines ?? [];
    for (const row of rows) {
      if (!row.brandName.trim()) continue;
      if (row.lineName.trim()) {
        addBrand(row.lineName, row.brandName);
      } else {
        for (const line of repLines) {
          addBrand(line, row.brandName);
        }
      }
    }
  }

  for (const row of dataset.dataQuality.unmatchedSalesRows) {
    if (row.lineName.trim() && row.brandName.trim()) {
      addBrand(row.lineName, row.brandName);
    }
  }

  const out: Record<string, string[]> = {};
  for (const [lineKey, brandMap] of byLine.entries()) {
    out[lineKey] = Array.from(brandMap.values()).sort((a, b) =>
      a.localeCompare(b),
    );
  }
  return out;
}

export function getBrandsForLine(dataset: ParsedDataset, line: string): string[] {
  const map = getLineBrandsMap(dataset);
  return map[normalizeKey(line)] ?? [];
}

function toFiniteNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/**
 * Builds the chronological monthly matrix, row Totals, and Monthly average footer.
 * Performs exact floating-point math before display rounding.
 */
export function buildBrickHistoryMatrix(
  response: BrickHistoryResponse,
  requestedBrands: string[],
  share: number,
  metric: BrickHistoryMetricMode,
  scope: BrickHistoryScopeMode,
): BrickHistoryMatrix {
  const brands = requestedBrands.slice();
  const multiplier =
    scope === 'share' ? (Number.isFinite(share) ? share : 0) : 1;

  // Map response brands case-insensitively
  const brandLookup = new Map<string, BrickHistoryBrandSeries>();
  for (const [name, series] of Object.entries(response.brands)) {
    brandLookup.set(normalizeKey(name), series);
  }

  // Sort months ascending while keeping their original index in series arrays
  const indexedMonths = response.months
    .map((month, origIndex) => ({ month: month.trim(), origIndex }))
    .filter((entry) => Boolean(entry.month))
    .sort((a, b) => a.month.localeCompare(b.month));

  const loadedMonthCount = indexedMonths.length;
  const brandSums = new Array<number>(brands.length).fill(0);
  let totalSum = 0;

  const rows: BrickHistoryMatrixRow[] = indexedMonths.map(({ month, origIndex }) => {
    const brandAmounts = new Array<number>(brands.length);
    let rowTotal = 0;

    for (let bi = 0; bi < brands.length; bi++) {
      const series = brandLookup.get(normalizeKey(brands[bi]!));
      const rawArr = series ? (metric === 'value' ? series.value : series.units) : undefined;
      const rawVal = rawArr ? toFiniteNumber(rawArr[origIndex]) : 0;
      const scaled = rawVal * multiplier;
      brandAmounts[bi] = scaled;
      brandSums[bi] = (brandSums[bi] ?? 0) + scaled;
      rowTotal += scaled;
    }

    totalSum += rowTotal;
    return {
      month,
      label: formatMonthLabel(month),
      brandAmounts,
      total: rowTotal,
    };
  });

  const averageByBrand = brandSums.map((sum) =>
    loadedMonthCount > 0 ? sum / loadedMonthCount : 0,
  );
  const averageTotal = loadedMonthCount > 0 ? totalSum / loadedMonthCount : 0;

  const periodLabel =
    loadedMonthCount === 0
      ? 'No months loaded'
      : loadedMonthCount === 1
        ? formatMonthLabel(indexedMonths[0]!.month)
        : `${formatMonthLabel(indexedMonths[0]!.month)} – ${formatMonthLabel(indexedMonths[loadedMonthCount - 1]!.month)}`;

  return {
    brands,
    rows,
    averageByBrand,
    averageTotal,
    loadedMonthCount,
    periodLabel,
  };
}

const wholeNumberFormatter = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 0,
});

const unitsFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

export function formatHistoryValue(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value);
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  return wholeNumberFormatter.format(normalized);
}

export function formatHistoryUnits(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 10) / 10;
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  return unitsFormatter.format(normalized);
}
