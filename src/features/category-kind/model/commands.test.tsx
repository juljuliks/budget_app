// «В плане» saved (features/category-kind/model/commands.ts): the kind, its regular payments off, the amount kept from
// the latest month; a write that failed — said, nothing kept. Today: Thursday 15 October 2026 (tests/app/setup.ts).
import { freshDb } from '@tests/helpers';
import { getDb } from '@/db';
import { createCategory } from '@/db/categories';
import { setPlanBudget } from '@/db/plans';
import { savePayment } from '@/db/recurring';
import { everyMonths, MONTHLY } from '@/domain/period';
import { keepLastAmount, leaveRegular, saveCategoryKind, setNewCategoryKind } from './commands';

const run = async (sql: string, args: unknown[] = []) => (await getDb()).run(sql, args as never);
const kindOf = async (id: number) =>
  (await (await getDb()).get<{ k: string | null }>('SELECT plan_kind AS k FROM categories WHERE id = ?', [id]))?.k;
const item = (ym: string, id: number) =>
  getDb().then((db) =>
    db.get('SELECT limit_minor, kind, currency FROM plan_items WHERE ym = ? AND category_id = ?', [ym, id]),
  );
/** The categories unreadable (the database "fails"); what the app logs meanwhile is expected. */
async function breakCategories() {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  await run('PRAGMA legacy_alter_table = ON');
  await run('ALTER TABLE categories RENAME TO categories_off');
}

let id: number;
beforeEach(async () => {
  await freshDb();
  await setPlanBudget('2026-10', 500000, 'GEL');
  id = await createCategory('Спорт', '🏋️');
});

test('the kind saved; a write that failed — said, false', async () => {
  expect(await saveCategoryKind(id, 'limit', '🏋️ Спорт')).toBe(true);
  expect(await kindOf(id)).toBe('limit');
  await setNewCategoryKind(id, 'oneoff');
  expect(await kindOf(id)).toBe('oneoff');
  await breakCategories();
  expect(await saveCategoryKind(id, 'limit', '🏋️ Спорт')).toBe(false);
  await setNewCategoryKind(id, 'limit');
  expect(console.error).toHaveBeenCalledWith('save category kind failed', expect.anything());
  expect(console.error).toHaveBeenCalledWith('set new category kind failed', expect.anything());
});

test('leaving a regular payment: nothing to turn off without payments; a failure keeps them', async () => {
  expect(await leaveRegular(id, false)).toBe(true);
  await breakCategories();
  expect(await leaveRegular(id, true)).toBe(false);
  expect(console.error).toHaveBeenCalledWith('turn off recurring failed', expect.anything());
});

describe('the amount kept when the kind is saved', () => {
  test('no category, a fund — nothing to ask; a one-off payment, none chosen — asked', async () => {
    expect(await keepLastAmount(9999)).toBe(true);
    await run("UPDATE categories SET plan_kind = 'fund' WHERE id = ?", [id]);
    expect(await keepLastAmount(id)).toBe(true);
    await run("UPDATE categories SET plan_kind = 'oneoff' WHERE id = ?", [id]);
    expect(await keepLastAmount(id)).toBe(false);
    await run('UPDATE categories SET plan_kind = NULL WHERE id = ?', [id]);
    expect(await keepLastAmount(id)).toBe(false);
  });

  test('a regular payment: within the month — its amount each time; rarer than monthly — on the category', async () => {
    await run("UPDATE categories SET plan_kind = 'regular' WHERE id = ?", [id]);
    await run(
      "INSERT INTO category_schedules (category_id, every, weekdays, unit_minor, currency) VALUES (?, 'day', 0, 0, 'GEL')",
      [id],
    );
    expect(await keepLastAmount(id)).toBe(false);
    await run('UPDATE category_schedules SET unit_minor = 500');
    expect(await keepLastAmount(id)).toBe(true);
    await run('DELETE FROM category_schedules');
    const own = { category_id: id, merchant_key: null, name: 'Спорт', amount_minor: 60000, currency: 'GEL' as const };
    await savePayment({ ...own, period: everyMonths(12), due: '2027-03-01' });
    expect(await keepLastAmount(id)).toBe(true);
  });

  test("this month's amount there — kept; else the latest month's put in: a limit as a limit, a payment as a fixed one", async () => {
    await run("UPDATE categories SET plan_kind = 'limit' WHERE id = ?", [id]);
    // nothing planned before: asked
    expect(await keepLastAmount(id)).toBe(false);
    await run(
      "INSERT INTO plan_items (ym, category_id, limit_minor, kind, currency) VALUES ('2026-09', ?, 30000, 'limit', 'GEL')",
      [id],
    );
    expect(await keepLastAmount(id)).toBe(true);
    expect(await item('2026-10', id)).toEqual({ limit_minor: 30000, kind: 'limit', currency: 'GEL' });
    // there already: kept as it is
    expect(await keepLastAmount(id)).toBe(true);
    // a monthly payment of its own, this month's item without an amount: its kind stays
    const rent = await createCategory('Аренда', '🏠');
    await run("UPDATE categories SET plan_kind = 'regular' WHERE id = ?", [rent]);
    const own = {
      category_id: rent,
      merchant_key: null,
      name: 'Аренда',
      amount_minor: 90000,
      currency: 'GEL' as const,
    };
    await savePayment({ ...own, period: MONTHLY, due: null });
    await run(
      "INSERT INTO plan_items (ym, category_id, limit_minor, kind, currency) VALUES ('2026-08', ?, 90000, 'fixed', 'GEL')",
      [rent],
    );
    await run("UPDATE plan_items SET limit_minor = 0 WHERE ym = '2026-10' AND category_id = ?", [rent]);
    expect(await keepLastAmount(rent)).toBe(true);
    expect(await item('2026-10', rent)).toMatchObject({ limit_minor: 90000 });
    // none in this month's plan: a fixed one
    const club = await createCategory('Клуб', '🎾');
    await run("UPDATE categories SET plan_kind = 'regular' WHERE id = ?", [club]);
    await run(
      "INSERT INTO plan_items (ym, category_id, limit_minor, kind, currency) VALUES ('2026-09', ?, 8000, 'fixed', 'GEL')",
      [club],
    );
    expect(await keepLastAmount(club)).toBe(true);
    expect(await item('2026-10', club)).toEqual({ limit_minor: 8000, kind: 'fixed', currency: 'GEL' });
  });

  test("the latest month's amount past this month's budget: not put in, asked in the sheet", async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    await run("UPDATE categories SET plan_kind = 'limit' WHERE id = ?", [id]);
    await run(
      "INSERT INTO plan_items (ym, category_id, limit_minor, kind, currency) VALUES ('2026-09', ?, 900000, 'limit', 'GEL')",
      [id],
    );
    expect(await keepLastAmount(id)).toBe(false);
    expect(await item('2026-10', id)).toBeUndefined();
    expect(console.error).toHaveBeenCalledWith('keep last amount failed', expect.anything());
  });
});
