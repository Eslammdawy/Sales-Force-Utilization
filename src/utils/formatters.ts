import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function formatCompactNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);

  if (abs >= 1_000_000_000) {
    return `${sign}${(abs / 1_000_000_000).toFixed(2).replace(/\.?0+$/, '')}B`;
  }
  if (abs >= 1_000_000) {
    const decimals = abs >= 100_000_000 ? 0 : 1;
    return `${sign}${(abs / 1_000_000).toFixed(decimals).replace(/\.0$/, '')}M`;
  }
  if (abs >= 1_000) {
    const decimals = abs >= 100_000 ? 0 : 1;
    return `${sign}${(abs / 1_000).toFixed(decimals).replace(/\.0$/, '')}K`;
  }
  return `${sign}${Math.round(abs).toString()}`;
}

const egpFormatter = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 0,
});

export function formatExactEgp(value: number): string {
  if (!Number.isFinite(value)) return '0 EGP';
  return `${egpFormatter.format(Math.round(value))} EGP`;
}

export function formatPercent(value: number | null, digits = 1): string {
  if (value === null || !Number.isFinite(value)) return 'No target';
  return `${value.toFixed(digits)}%`;
}

export function formatRelativeTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const MONTH_SHORT_NAMES = [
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

export function formatDateDisplay(value?: string): string {
  if (!value) return '—';
  const trimmed = value.trim();
  if (!trimmed) return '—';

  let year: number;
  let month: number;
  let day: number;

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  const compactMatch = /^(\d{4})(\d{2})(\d{2})$/.exec(trimmed);
  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else if (compactMatch) {
    year = Number(compactMatch[1]);
    month = Number(compactMatch[2]);
    day = Number(compactMatch[3]);
  } else {
    return '—';
  }

  if (month < 1 || month > 12 || day < 1 || day > 31) return '—';
  const monthLabel = MONTH_SHORT_NAMES[month - 1];
  return `${String(day).padStart(2, '0')} ${monthLabel} ${year}`;
}

export function normalizeDateForInput(value?: string): string {
  if (!value) return '';
  const trimmed = value.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  const compactMatch = /^(\d{4})(\d{2})(\d{2})$/.exec(trimmed);
  if (compactMatch) return `${compactMatch[1]}-${compactMatch[2]}-${compactMatch[3]}`;
  return '';
}

export function formatSharePercent(share: number): string {
  if (!Number.isFinite(share)) return '0%';
  const pct = share * 100;
  if (Math.abs(pct - Math.round(pct)) < 1e-6) {
    return `${Math.round(pct)}%`;
  }
  return `${pct.toFixed(1).replace(/\.0$/, '')}%`;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
