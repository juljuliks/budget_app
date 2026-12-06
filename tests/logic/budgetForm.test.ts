// The budget sheet's «ОТЛОЖИТЬ СРАЗУ» of the amount being typed (screens/stats/plan/model/budgetForm.ts).
import { lockedOfForm, lockedStart } from '../../src/screens/stats/plan/model/budgetForm';
import { parsePct } from '../../src/shared/lib/lockedInput';
import type { PlanBudget } from '../../src/db/plans';

const budget = (b: Partial<PlanBudget>): PlanBudget => ({
  amount_minor: 200000,
  currency: 'USD',
  unplanned_pct: 0,
  unplanned_minor: null,
  unplanned_cover_minor: 0,
  locked_minor: 30000,
  locked_pct: 15,
  locked_taken_minor: 0,
  locked_funds_minor: 0,
  plannable_minor: 170000,
  to_savings: true,
  carry: null,
  ...b,
});

test('a %: of the amount typed, less what was taken; by whom', () => {
  expect(lockedOfForm(budget({}), 'pct', '15', 300000)).toEqual({
    kind: 'pct',
    pct: 15,
    full: 45000,
    taken: 0,
    funds: true,
    locked: 45000,
  });
  expect(
    lockedOfForm(budget({ locked_taken_minor: 3500, locked_funds_minor: 3500 }), 'pct', '15', 200000),
  ).toMatchObject({
    full: 30000,
    taken: 3500,
    funds: true,
    locked: 26500,
  });
  expect(lockedOfForm(budget({ locked_taken_minor: 3500, locked_funds_minor: 0 }), 'pct', '15', 200000)).toMatchObject({
    funds: false,
  });
  // more taken than the % gives: nothing left, taken — as far as the % has it (0% — nothing taken)
  expect(lockedOfForm(budget({ locked_taken_minor: 40000 }), 'pct', '15', 200000)).toMatchObject({
    locked: 0,
    taken: 30000,
  });
  expect(lockedOfForm(budget({ locked_taken_minor: 40000 }), 'pct', '0', 200000)).toMatchObject({
    locked: 0,
    taken: 0,
  });
  // any whole %, not only the settings' stops
  expect(lockedOfForm(budget({}), 'pct', '7', 200000)).toMatchObject({ pct: 7, locked: 14000 });
});

test('an amount: exactly it; nothing typed or no number — not set', () => {
  expect(lockedOfForm(budget({}), 'amount', '123.45', 300000)).toEqual({ kind: 'amount', locked: 12345 });
  expect(lockedOfForm(budget({}), 'amount', '', 300000)).toEqual({ kind: 'none', locked: 0 });
  expect(lockedOfForm(budget({}), 'pct', '', 300000)).toEqual({ kind: 'none', locked: 0 });
  expect(lockedOfForm(budget({}), 'pct', '101', 300000)).toEqual({ kind: 'none', locked: 0 });
});

test("the sheet opened: the month's own % or amount; no budget yet — the settings' %", () => {
  expect(lockedStart(budget({}), { kind: 'pct', pct: 10 })).toEqual({ lockedMode: 'pct', locked: '15' });
  expect(lockedStart(budget({ locked_pct: null, locked_minor: 50000 }), { kind: 'pct', pct: 10 })).toEqual({
    lockedMode: 'amount',
    locked: '500',
  });
  expect(lockedStart(budget({ locked_pct: null, locked_minor: 0 }), { kind: 'pct', pct: 10 })).toEqual({
    lockedMode: 'pct',
    locked: '',
  });
  expect(lockedStart(null, { kind: 'pct', pct: 10 })).toEqual({ lockedMode: 'pct', locked: '10' });
  expect(lockedStart(null, { kind: 'amount', minor: 30000, currency: 'GEL' })).toEqual({
    lockedMode: 'amount',
    locked: '300',
  });
  expect(lockedStart(null, null)).toEqual({ lockedMode: 'pct', locked: '' });
});

test('a %: whole, 0…100', () => {
  expect([parsePct('0'), parsePct('100'), parsePct(' 7 '), parsePct('7.5'), parsePct('101'), parsePct('')]).toEqual([
    0,
    100,
    7,
    null,
    null,
    null,
  ]);
});
