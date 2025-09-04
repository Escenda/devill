import dayjs from 'dayjs';

export function addDays(input: string | number | Date, days: number): Date {
  return dayjs(input)
    .add(days || 0, 'day')
    .toDate();
}

export function toISO(input: string | number | Date): string {
  return dayjs(input).toDate().toISOString();
}
