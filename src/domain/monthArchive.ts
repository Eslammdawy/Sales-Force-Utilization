import type { ResolvedMonthPair, SalesPairingMode } from '../types/domain.ts';

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export const NO_SALES_OVERRIDE = '__none__';

export function isValidMonthKey(value: string): boolean {
  const trimmed = value.trim();
  if (!/^\d{6}$/.test(trimmed)) return false;
  const monthNum = Number(trimmed.slice(4, 6));
  return monthNum >= 1 && monthNum <= 12;
}

export function formatMonthLabel(yyyymm: string): string {
  const trimmed = yyyymm.trim();
  if (!isValidMonthKey(trimmed)) return trimmed;
  const year = trimmed.slice(0, 4);
  const monthIndex = Number(trimmed.slice(4, 6)) - 1;
  const name = MONTH_NAMES[monthIndex];
  return name ? `${name} ${year}` : trimmed;
}

export function sortMonthsDesc(months: string[]): string[] {
  return Array.from(new Set(months.map((m) => m.trim()).filter(Boolean))).sort(
    (a, b) => b.localeCompare(a),
  );
}

export function resolveActiveMonthPair(
  structureMonths: string[],
  salesMonths: string[],
  selectedStructureMonth: string | null,
  salesMonthOverride: string | null,
): ResolvedMonthPair {
  const sortedStruct = sortMonthsDesc(structureMonths);
  const sortedSales = sortMonthsDesc(salesMonths);
  const latestStruct = sortedStruct[0] ?? null;

  const activeStructureMonth =
    selectedStructureMonth && sortedStruct.includes(selectedStructureMonth)
      ? selectedStructureMonth
      : latestStruct;

  const isLatestStructureMonth =
    activeStructureMonth !== null && activeStructureMonth === latestStruct;

  let activeSalesMonth: string | null = null;
  let salesPairingMode: SalesPairingMode = 'none';

  if (salesMonthOverride === NO_SALES_OVERRIDE) {
    activeSalesMonth = null;
    salesPairingMode = 'none';
  } else if (salesMonthOverride && sortedSales.includes(salesMonthOverride)) {
    activeSalesMonth = salesMonthOverride;
    salesPairingMode = 'override';
  } else if (activeStructureMonth && sortedSales.includes(activeStructureMonth)) {
    activeSalesMonth = activeStructureMonth;
    salesPairingMode = 'exact';
  } else if (sortedSales.length > 0) {
    activeSalesMonth = sortedSales[0] ?? null;
    salesPairingMode = activeSalesMonth ? 'fallback' : 'none';
  }

  const monthMismatch = Boolean(
    activeStructureMonth &&
      activeSalesMonth &&
      activeStructureMonth !== activeSalesMonth,
  );

  return {
    activeStructureMonth,
    activeSalesMonth,
    salesPairingMode,
    isLatestStructureMonth,
    monthMismatch,
  };
}
