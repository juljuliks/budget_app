// The marks over the month's bar (screens/stats/month/model/monthPace.ts): by part of the month, a part's payments in
// one mark — a tap on it names each.
import { BarMark, markIcons, segmentMarks } from '../../src/screens/stats/month/model/monthPace';

const mark = (key: string, at: number, status: BarMark['status']): BarMark => ({
  key,
  at,
  category_id: 1,
  emoji: '🏠',
  name: key,
  day: '2026-11-03',
  minor: 100,
  status,
});

test('the month in 10 parts (≈ 3 days): a part with payments — one mark in its middle, its payments, the worst state', () => {
  // November, 30 days: the 1st–3rd is part 0, the 4th–6th part 1, …, the 28th–30th part 9
  const on = (key: string, d: number, status: BarMark['status'] = 'paid'): BarMark => ({
    ...mark(key, (d - 0.5) / 30, status),
    day: `2026-11-${String(d).padStart(2, '0')}`,
  });
  const shown = segmentMarks([on('a', 1), on('b', 3, 'ahead'), on('c', 4), on('d', 30, 'missed'), on('e', 28)]);
  expect(
    shown.map((m) => ({
      key: m.key,
      at: m.at,
      count: m.count,
      status: m.status,
      members: m.members.map((x) => x.key),
    })),
  ).toEqual([
    { key: 'part-0', at: 0.05, count: 2, status: 'ahead', members: ['a', 'b'] },
    { key: 'part-1', at: 0.15, count: 1, status: 'paid', members: ['c'] },
    { key: 'part-9', at: 0.95, count: 2, status: 'missed', members: ['e', 'd'] },
  ]);
});

test('a month of 31 days: its last day in the last part', () => {
  const d31: BarMark = { ...mark('x', 30.5 / 31, 'paid'), day: '2026-10-31' };
  expect(segmentMarks([d31]).map((m) => m.key)).toEqual(['part-9']);
});

test("a mark's icons: a category's payments one icon (their count, their sum), the largest first, at most 3, +N the rest", () => {
  const pay = (key: string, category_id: number, minor: number, status: BarMark['status'] = 'paid'): BarMark => ({
    ...mark(key, 0.1, status),
    category_id,
    emoji: String(category_id),
    minor,
  });
  const { icons, rest } = markIcons(
    [
      pay('rent', 1, 50000),
      pay('netflix', 2, 3000),
      pay('spotify', 2, 2000, 'ahead'),
      pay('gym', 3, 8000),
      pay('water', 4, 1000),
      pay('phone', 5, 1500),
      pay('cloud', 5, 900),
    ],
    3,
  );
  // subscriptions: 2 payments, 50 ₾, the worse state
  expect(icons.map((i) => [i.emoji, i.count, i.minor, i.status])).toEqual([
    ['1', 1, 50000, 'paid'],
    ['3', 1, 8000, 'paid'],
    ['2', 2, 5000, 'ahead'],
  ]);
  // left out: the phone's two and the water's one
  expect(rest).toBe(3);
});
