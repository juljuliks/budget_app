// A new operation's day (features/add-transaction).
import { dayLabel } from './dayLabel';

const now = new Date(2026, 9, 15, 12);

test("a new operation's day: today, yesterday, a date, another year", () => {
  expect(dayLabel('2026-10-15', now)).toBe('Сегодня, 15 октября');
  expect(dayLabel('2026-10-14', now)).toBe('Вчера, 14 октября');
  expect(dayLabel('2026-09-28', now)).toBe('28 сентября');
  expect(dayLabel('2025-09-28', now)).toBe('28 сентября 2025');
});
