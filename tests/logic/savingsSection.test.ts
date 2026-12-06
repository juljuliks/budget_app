// The stats' «Сбережения» (screens/stats/month/model/savingsSection): this month's parts as they go, the overspend's
// order, a month over by its "Итоги".
import { planView } from '../../src/screens/stats/plan/model/planView';
import { currentSavings, pastSavings } from '../../src/screens/stats/month/model/savingsSection';
import { currentYm } from '../../src/db/plans';
import type { PlanBudget, PlanItem } from '../../src/db/plans';

const money = (minor: number) => `${minor / 100} ₾`;
const item = (p: Partial<PlanItem>): PlanItem => ({
  category_id: 1,
  name: 'Еда',
  emoji: '🛒',
  type_id: 1,
  type_name: 'Жизнь',
  limit_minor: 40000,
  currency: 'GEL',
  converted_minor: 40000,
  kind: 'limit',
  norm_period: 'week',
  pinned: false,
  previous_minor: null,
  until: null,
  every: null,
  weekdays: null,
  unit_minor: null,
  ...p,
});

test('«Сбережения» this month: 💰, 🔒, then the farthest fund, then the savings from before', () => {
  const b = {
    amount_minor: 100000,
    currency: 'GEL',
    unplanned_pct: 0,
    to_savings: false,
    locked_minor: 10000,
    unplanned_minor: null,
    carry: null,
  } as PlanBudget;
  const fund = item({
    category_id: 2,
    name: 'Отпуск',
    emoji: '🏖',
    kind: 'fund',
    converted_minor: 20000,
    limit_minor: 20000,
    fund: { target_minor: 300000, due: '2027-07-31', saved_minor: 0, start_minor: 0 },
  });
  // plan 600 + fund 200 + 🔒 100: 💰 100; spent 1 000 on the plan (400 over): 💰 100 (just less saved — no overspend
  // of it), 🔒 100, the fund 200
  const p = planView({
    ym: currentYm(),
    currency: 'GEL',
    items: [item({ converted_minor: 60000, limit_minor: 60000 }), fund],
    budget: b,
    toShown: (m) => m,
    fromShown: (m) => m,
    income: 0,
    unplannedSpentMinor: 0,
    spentBy: { byCategory: new Map([[1, 100000]]), total: 100000 },
    hidden: false,
  });
  const s = currentSavings(p, money, false)!;
  expect(s.parts.map((x) => [x.name, x.plan, x.now, x.status.text])).toEqual([
    ['🔒 Отложено сразу', 10000, 0, 'Перерасход взял 100 ₾'],
    ['🏖 Отпуск', 20000, 0, 'Перерасход взял 200 ₾ — следующие взносы станут больше'],
    ['💰 Сэкономлено', 0, 0, 'не запланировано — решите в итогах месяца'],
  ]);
  expect(s).toMatchObject({
    plan: 30000,
    planned: 40000,
    now: 0,
    past: 0,
    caption: 'К концу месяца, если дальше тратить по плану',
  });
});

test('«Сбережения» this month, the overspend within 💰: 💰 less, no word of overspend; 🔒 as planned', () => {
  const b = {
    amount_minor: 100000,
    currency: 'GEL',
    unplanned_pct: 0,
    to_savings: false,
    locked_minor: 10000,
    unplanned_minor: null,
    carry: null,
  } as PlanBudget;
  // plan 600 + 🔒 100: 💰 300; spent 700 on the plan (100 over): 💰 200
  const p = planView({
    ym: currentYm(),
    currency: 'GEL',
    items: [item({ converted_minor: 60000, limit_minor: 60000 })],
    budget: b,
    toShown: (m) => m,
    fromShown: (m) => m,
    income: 0,
    unplannedSpentMinor: 0,
    spentBy: { byCategory: new Map([[1, 70000]]), total: 70000 },
    hidden: false,
  });
  const s = currentSavings(p, money, false)!;
  expect(s.parts.map((x) => [x.name, x.plan, x.now, x.status.text])).toEqual([
    ['🔒 Отложено сразу', 10000, 10000, '✓ отложено в начале месяца'],
    ['💰 Сэкономлено', 20000, 20000, 'не запланировано — решите в итогах месяца'],
  ]);
  expect(s).toMatchObject({ plan: 30000, planned: 40000, now: 30000 });
});

test('«Сбережения» of a month to come: as planned, 🔒 «отложится в начале месяца», no caption', () => {
  const [y, m] = currentYm().split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  const p = planView({
    ym: next,
    currency: 'GEL',
    items: [item({ converted_minor: 60000, limit_minor: 60000 })],
    budget: {
      amount_minor: 100000,
      currency: 'GEL',
      unplanned_pct: 0,
      to_savings: false,
      locked_minor: 10000,
      unplanned_minor: null,
      carry: null,
    } as PlanBudget,
    toShown: (m) => m,
    fromShown: (m) => m,
    income: 0,
    unplannedSpentMinor: 0,
    spentBy: { byCategory: new Map(), total: 0 },
    hidden: false,
  });
  const s = currentSavings(p, money, false, next)!;
  expect(s.parts.map((x) => [x.name, x.now, x.status.text])).toEqual([
    ['🔒 Отложено сразу', 10000, 'отложится в начале месяца'],
    ['💰 Сэкономлено', 30000, 'не запланировано — решите в итогах месяца'],
  ]);
  expect(s.caption).toBeNull();
});

test('«Сбережения» of a month over: what "Итоги" laid out; not done — "?", "Подвести итоги ›"; the leftover moved on — not in it', () => {
  const fact = {
    closed: true,
    locked: { plan: 30000, fact: 20000 },
    rest: { plan: 10000, fact: 15000, choice: 'savings' as const },
    funds: [{ category_id: 2, name: 'Отпуск', emoji: '🏖', plan: 5000, fact: 5000 }],
    plan: 45000,
    fact: 40000,
    fundsPlanned: 5000,
  };
  const s = pastSavings(fact, '2026-09', money, false)!;
  expect(s.parts.map((x) => [x.name, x.now, x.status.text])).toEqual([
    ['🔒 Отложено сразу', 20000, 'отложено меньше на 100 ₾'],
    ['🏖 Отпуск', 5000, '✓ отложено'],
    ['💰 Сэкономлено', 15000, '✓ отложено'],
  ]);
  // 💰 is what was left: its plan is it, the section's planned as "Итоги" said
  expect(s).toMatchObject({ plan: 50000, planned: 45000 });
  expect(s.closeYm).toBeNull();
  const open = pastSavings(
    {
      ...fact,
      closed: false,
      fact: null,
      locked: { plan: 30000, fact: null },
      rest: { plan: 10000, fact: null, choice: 'next' },
    },
    '2026-09',
    money,
    false,
  )!;
  expect(open).toMatchObject({ now: null, closeYm: '2026-09' });
  expect(open.parts.map((x) => x.name)).toEqual(['🔒 Отложено сразу', '🏖 Отпуск']);
});
