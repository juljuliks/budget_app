// A category's kind in the plan ("В плане" on its page): what its item is and what a new month gets of it.
import { getDb } from '../index';
import type { Db } from '../types';
import { currentYm } from './months';
import { followItem, itemShape } from './carry';

/**
 * What the category is in the plan («В плане» on its page: «Каждый месяц» / «Копилка» / «Не выбрано»). Every month —
 * 'limit' (its amount and «Как тратите» go on to the next month) or 'regular' (by its schedule or its payments): which
 * one, the plan's sheet says; 'fund' — a fund's contribution; 'oneoff' — «Не выбрано»: not carried, added to a month's
 * plan when needed (a one-off payment or a limit of that month). null — never set (added to a plan: as its item says).
 */
export type CategoryPlanKind = 'limit' | 'regular' | 'oneoff' | 'fund';

export async function categoryPlanKind(categoryId: number, db?: Db): Promise<CategoryPlanKind | null> {
  db ??= await getDb();
  return (
    (await db.get<{ k: CategoryPlanKind | null }>('SELECT plan_kind AS k FROM categories WHERE id = ?', [categoryId]))
      ?.k ?? null
  );
}

/**
 * The category's kind follows its item in `ym` written just now (a month not over yet): a limit, a payment within the
 * month or with repeating payments ('regular'), another payment ('oneoff'), a fund's; «Не выбрано» with a limit stays
 * so (a limit of that month only). «📺 Подписки» has none. As setCategoryPlanKind: not a regular payment — no schedule;
 * a regular payment — no «Импульсивные покупки».
 */
export async function kindFromItem(ym: string, categoryId: number, db: Db): Promise<void> {
  if (ym < currentYm()) return;
  await db.run(
    `UPDATE categories SET plan_kind = (
        SELECT CASE WHEN p.kind = 'limit' THEN 'limit' WHEN p.kind = 'fund' THEN 'fund'
          WHEN p.kind = 'subs' OR p.every IS NOT NULL OR categories.recurring = 1 THEN 'regular' ELSE 'oneoff' END
        FROM plan_items p WHERE p.ym = ? AND p.category_id = categories.id)
      WHERE id = ? AND system IS NULL AND EXISTS (SELECT 1 FROM plan_items WHERE ym = ? AND category_id = ?)
        -- «Не выбрано» with a limit: that month's only
        AND NOT (coalesce(plan_kind, '') = 'oneoff'
          AND (SELECT p.kind FROM plan_items p WHERE p.ym = ? AND p.category_id = categories.id) = 'limit')`,
    [ym, categoryId, ym, categoryId, ym],
  );
  await db.run(
    "DELETE FROM category_schedules WHERE category_id = ? AND (SELECT plan_kind FROM categories WHERE id = ?) IS NOT 'regular'",
    [categoryId, categoryId],
  );
  await db.run("UPDATE categories SET impulse = 0 WHERE id = ? AND plan_kind = 'regular'", [categoryId]);
}

/**
 * Sets the category's kind. Every month as a limit — its item in this month and in the coming months planned already
 * becomes a limit; «Не выбрано» ('oneoff') — this month's stays as it is, gone from the later months (followItem); the
 * past months keep theirs. A regular payment or a fund asks no questions of its own "Импульсивные покупки": they are off.
 * The payments and the fund themselves are their own writes (recurring-payments, fund).
 */
export async function setCategoryPlanKind(
  categoryId: number,
  kind: CategoryPlanKind | null,
  nowYm = currentYm(),
): Promise<void> {
  const db = await getDb();
  await db.transaction(async (t) => {
    const months = await t.all<{ ym: string }>(
      "SELECT ym FROM plan_items WHERE category_id = ? AND ym >= ? AND kind IN ('limit', 'fixed') ORDER BY ym",
      [categoryId, nowYm],
    );
    const first = months[0]?.ym;
    // what the later months saw before the change
    const before = first ? await itemShape(first, categoryId, t) : null;
    await t.run('UPDATE categories SET plan_kind = ? WHERE id = ? AND system IS NULL', [kind, categoryId]);
    if (kind === 'regular' || kind === 'fund')
      await t.run('UPDATE categories SET impulse = 0 WHERE id = ?', [categoryId]);
    // no longer a regular payment within the month: its schedule gone (the items become the kind asked below)
    if (kind !== 'regular') await t.run('DELETE FROM category_schedules WHERE category_id = ?', [categoryId]);
    if ((kind !== 'limit' && kind !== 'oneoff') || !first) return;
    // «Не выбрано»: this month's item stays as it is (a limit or a payment of this month only), gone from the later ones
    if (kind === 'limit')
      await t.run(
        "UPDATE plan_items SET kind = 'limit', every = NULL, weekdays = NULL, unit_minor = NULL, days = NULL WHERE category_id = ? AND ym >= ? AND kind IN ('limit', 'fixed')",
        [categoryId, nowYm],
      );
    await followItem(first, categoryId, before, t);
  });
}
