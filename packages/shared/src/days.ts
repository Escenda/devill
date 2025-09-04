import dayjs from 'dayjs';
import type { Break, DayRow } from './types';

export function genDays(year: number, month: number): DayRow[] {
  const first = dayjs(`${year}-${String(month).padStart(2, '0')}-01`);
  const days = first.daysInMonth();
  const rows: DayRow[] = [];
  for (let d = 1; d <= days; d++) {
    const date = first.date(d).format('YYYY-MM-DD');
    rows.push({ date, start: '', end: '', breaks: [], note: '' });
  }
  return rows;
}

export function updateDay(rows: DayRow[], index: number, patch: Partial<DayRow>): DayRow[] {
  const next = [...rows];
  next[index] = { ...next[index], ...patch };
  return next;
}

export function updateBreak(
  rows: DayRow[],
  dayIndex: number,
  breakIndex: number,
  patch: Partial<Break>
): DayRow[] {
  const next = [...rows];
  const breaks = [...(next[dayIndex].breaks || [])];
  breaks[breakIndex] = { ...breaks[breakIndex], ...patch };
  next[dayIndex] = { ...next[dayIndex], breaks };
  return next;
}

export function addBreak(rows: DayRow[], dayIndex: number, initial?: Break): DayRow[] {
  const next = [...rows];
  const breaks = [...(next[dayIndex].breaks || [])];
  breaks.push(initial ?? { start: '', end: '' });
  next[dayIndex] = { ...next[dayIndex], breaks };
  return next;
}

export function removeBreak(rows: DayRow[], dayIndex: number, breakIndex: number): DayRow[] {
  const next = [...rows];
  const breaks = [...(next[dayIndex].breaks || [])];
  breaks.splice(breakIndex, 1);
  next[dayIndex] = { ...next[dayIndex], breaks };
  return next;
}
