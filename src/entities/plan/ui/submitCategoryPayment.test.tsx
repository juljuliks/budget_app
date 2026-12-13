// The category's own payment saved from the plan's sheet (entities/plan/ui/submitCategoryPayment.ts): within what is
// free — saved; past it — "Вычесть из сбережений?" / "Месяц уйдёт в минус"; a saving with money turned off — asked first.
// Today: Thursday 15 October 2026 (tests/app/setup.ts).
import { freshDb } from '@tests/helpers';
import { getDb } from '@/db';
import { createCategory } from '@/db/categories';
import { setLockedAmount, setPlanBudget } from '@/db/plans';
import { categoryPayment } from '@/db/recurring';
import { everyMonths, MONTHLY } from '@/domain/period';
import { sheetAlert, type SheetButton } from '@/shared/ui/sheetAlert';
import { submitCategoryPayment } from './submitCategoryPayment';

jest.mock('@/shared/ui/sheetAlert', () => ({ sheetAlert: jest.fn() }));
const asked = jest.mocked(sheetAlert);
/** The question asked last: its title, and a tap on its button `text`. */
const question = () => {
  const [title, , buttons] = asked.mock.calls[asked.mock.calls.length - 1];
  return { title, tap: (text: string) => (buttons as SheetButton[]).find((b) => b.text === text)!.onPress!() };
};
const settle = () => new Promise((r) => setTimeout(r, 50));
const item = async (ym: string, id: number) =>
  (await getDb()).get<{ limit_minor: number }>('SELECT limit_minor FROM plan_items WHERE ym = ? AND category_id = ?', [
    ym,
    id,
  ]);

let id: number;
let target: { category_id: number; label: string; limit_minor: number; currency: 'GEL' };
const saved = jest.fn(async (_taken?: string) => {});
const onClose = jest.fn();
const free = { minor: 70000, currency: 'GEL' as const };
const monthly = { currency: 'GEL' as const, period: MONTHLY, until: null };

beforeEach(async () => {
  asked.mockClear();
  saved.mockClear();
  onClose.mockClear();
  await freshDb();
  await setPlanBudget('2026-10', 100000, 'GEL');
  await setLockedAmount(30000, 'GEL');
  id = await createCategory('Аренда', '🏠');
  target = { category_id: id, label: '🏠 Аренда', limit_minor: 0, currency: 'GEL' };
});

test('within what is free: saved, no question', async () => {
  expect(
    await submitCategoryPayment(
      '2026-10',
      target,
      { ...monthly, amount_minor: 20000, due: null },
      true,
      saved,
      onClose,
      free,
    ),
  ).toBeNull();
  expect(asked).not.toHaveBeenCalled();
  expect(saved).toHaveBeenCalledWith(undefined);
  expect(await item('2026-10', id)).toEqual({ limit_minor: 20000 });
});

test('not in the plan yet, past what is free: said how much it can be', async () => {
  expect(
    await submitCategoryPayment(
      '2026-10',
      target,
      { ...monthly, amount_minor: 80000, due: null },
      true,
      saved,
      onClose,
      free,
    ),
  ).toBe('Больше бюджета месяца: можно запланировать до 700\u00a0₾');
  expect(saved).not.toHaveBeenCalled();
  expect(
    await submitCategoryPayment(
      '2026-10',
      target,
      { ...monthly, amount_minor: 80000, due: null },
      true,
      saved,
      onClose,
      null,
    ),
  ).toBe('Больше бюджета месяца: можно запланировать до 0');
});

test('without a day, past what is free: taken from 🔒 when asked; more than 🔒 has — the month over its budget', async () => {
  // in the plan already
  await submitCategoryPayment(
    '2026-10',
    target,
    { ...monthly, amount_minor: 20000, due: null },
    true,
    saved,
    onClose,
    free,
  );
  saved.mockClear();
  const r = await submitCategoryPayment(
    '2026-10',
    target,
    { ...monthly, amount_minor: 80000, due: null },
    true,
    saved,
    onClose,
    free,
  );
  expect(r).toBe(false);
  expect(question().title).toBe('Вычесть из сбережений?');
  question().tap('Вычесть и добавить');
  await settle();
  expect(await item('2026-10', id)).toEqual({ limit_minor: 80000 });
  expect(saved).toHaveBeenCalledWith('из 🔒 вычтено 100\u00a0₾');
  expect(onClose).toHaveBeenCalled();
  // more again: 🔒 has none left — over the budget
  await submitCategoryPayment(
    '2026-10',
    target,
    { ...monthly, amount_minor: 150000, due: null },
    false,
    saved,
    onClose,
    free,
  );
  expect(question().title).toBe('Месяц уйдёт в минус');
  question().tap('Всё равно сохранить');
  await settle();
  expect(await item('2026-10', id)).toEqual({ limit_minor: 150000 });
});

test("with a day this month, past what is free: 🔒 taken first, then counted from its charge; a coming month's — not asked", async () => {
  await submitCategoryPayment(
    '2026-10',
    target,
    { ...monthly, amount_minor: 80000, due: '2026-10-25' },
    true,
    saved,
    onClose,
    free,
  );
  expect(question().title).toBe('Вычесть из сбережений?');
  question().tap('Вычесть и добавить');
  await settle();
  expect(await categoryPayment(id)).toMatchObject({ amount_minor: 80000, due: '2026-10-25' });
  expect(onClose).toHaveBeenCalled();
  asked.mockClear();
  expect(
    await submitCategoryPayment(
      '2026-11',
      target,
      { ...monthly, amount_minor: 90000, due: '2026-11-25' },
      false,
      saved,
      onClose,
      free,
    ),
  ).toBeNull();
  expect(asked).not.toHaveBeenCalled();
});

test('a saving with money turned off: asked first; «Не откладывать» saves it and closes the sheet', async () => {
  const yearly = {
    currency: 'GEL' as const,
    period: everyMonths(12),
    until: null,
    amount_minor: 12000,
    due: '2027-03-01',
  };
  const saving = { on: false, start: 0, had: true, balance: 3000, contribution: 0 };
  expect(await submitCategoryPayment('2026-10', target, { ...yearly, saving }, false, saved, onClose, free)).toBe(
    false,
  );
  expect(question().title).toBe('Не откладывать на «🏠 Аренда»?');
  expect(saved).not.toHaveBeenCalled();
  question().tap('Не откладывать');
  await settle();
  expect(await categoryPayment(id)).toMatchObject({ amount_minor: 12000, period: everyMonths(12) });
  expect(saved).toHaveBeenCalled();
  expect(onClose).toHaveBeenCalled();
});
