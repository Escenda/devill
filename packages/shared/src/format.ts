import dayjs from 'dayjs';
import { type Break, type ItemTaxOverride, type TaxMode } from './types';

export function taxLabel(
  override: ItemTaxOverride,
  globalMode: TaxMode,
  opts?: { globalText?: string }
): string {
  if (override === 'none') return '非課税';
  if (override === 'exclusive') return '外税';
  if (override === 'inclusive') return '内税';
  const tag = opts?.globalText ?? '全体';
  return globalMode === 'inclusive' ? `内税(${tag})` : `外税(${tag})`;
}

export function formatCurrency(value: number, symbol: string, fractionDigits = 0): string {
  const n = Number(value || 0);
  return `${symbol}${n.toLocaleString('ja-JP', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  })}`;
}

export function formatBreaks(breaks: Break[] | undefined, separator = ' / '): string {
  const arr = breaks ?? [];
  return arr.map((b) => `${b.start}-${b.end}`).join(separator);
}

export function formatDate(input: string | number | Date, pattern = 'YYYY-MM-DD'): string {
  return dayjs(input).format(pattern);
}

export function formatMinutesHM(min: number): string {
  const m = Math.max(0, Math.round(min || 0));
  const h = Math.floor(m / 60);
  const mm = String(m % 60).padStart(2, '0');
  return `${h}:${mm}`;
}
