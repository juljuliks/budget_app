// How many times a regular payment within the month comes in a month (pure: the plan's sheet counts it as it is typed):
// by its schedule, or on the days marked in that month's calendar («Отметить в календаре»).

export type Every = 'day' | 'week';

/** Monday — bit 0 … Sunday — bit 6. */
const weekdayBit = (d: Date) => 1 << ((d.getDay() + 6) % 7);

/** The month's days marked (bit d − 1 for day d) as 'YYYY-MM-DD'. */
export const markedDays = (ym: string, days: number) =>
  Array.from({ length: 31 }, (_, i) => i + 1)
    .filter((d) => days & (1 << (d - 1)))
    .map((d) => `${ym}-${String(d).padStart(2, '0')}`);

/** The days ('YYYY-MM-DD') as the month's bits (bit d − 1 for day d). */
export const daysBits = (days: string[]) => days.reduce((a, d) => a | (1 << (Number(d.slice(8)) - 1)), 0);

/**
 * Its days in `ym` ('YYYY-MM-DD'): every day, or the `weekdays` (bits); `days` — the ones marked in the month's calendar
 * instead (null — by the schedule); none after `until` ('YYYY-MM-DD').
 */
export function regularDays(
  ym: string,
  every: Every,
  weekdays: number,
  until?: string | null,
  days?: number | null,
): string[] {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  const out: string[] = [];
  for (let d = 1; d <= last; d++) {
    const day = `${ym}-${String(d).padStart(2, '0')}`;
    if (until && day > until) break;
    const on = days != null ? days & (1 << (d - 1)) : every === 'day' || weekdays & weekdayBit(new Date(y, m - 1, d));
    if (on) out.push(day);
  }
  return out;
}

/** How many of its days `ym` has (regularDays). */
export function timesInMonth(
  ym: string,
  every: Every,
  weekdays: number,
  until?: string | null,
  days?: number | null,
): number {
  return regularDays(ym, every, weekdays, until, days).length;
}
