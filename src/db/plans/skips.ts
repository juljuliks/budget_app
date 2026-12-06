// A repeating item out of one month's plan only («Только в этом месяце»): its row kept in plan_skips as it was. The
// months after carry it on from there (carryItems), the regular payments don't count it back into that month
// (refreshRecurringItem, countRegularItems), a change in an earlier month follows into it (followItem). Anything put in
// that month's plan for the category again ends it (the trigger plan_skips_end).
import { getDb } from '../index';
import { PLAN_ITEM_COLUMNS as ITEM_COLUMNS, itemShape } from './carry';
import { ownMonth } from './budget';
import { giveBackLocked } from './monthBudget';

/** Does the item go on into the months after (a limit, a regular payment, one repeated by hand; not a fund)? */
export async function itemRepeats(ym: string, categoryId: number): Promise<boolean> {
  const s = await itemShape(ym, categoryId);
  return !!s && s.repeats && !s.fund;
}

/** Out of `ym`'s plan only: the months after keep it. Whether there was an item to take out. */
export async function skipPlanMonth(ym: string, categoryId: number): Promise<boolean> {
  const db = await getDb();
  const done = await db.transaction(async (t) => {
    const n = await t.run(
      `INSERT OR REPLACE INTO plan_skips (${ITEM_COLUMNS}) SELECT ${ITEM_COLUMNS} FROM plan_items WHERE ym = ? AND category_id = ?`,
      [ym, categoryId],
    );
    if (!n.changes) return false;
    await t.run('DELETE FROM plan_items WHERE ym = ? AND category_id = ?', [ym, categoryId]);
    await ownMonth(ym, t);
    return true;
  });
  if (done) await giveBackLocked(ym);
  return done;
}

/** "Отменить" after skipPlanMonth: the item back in its month as it was (the trigger ends the skip). */
export async function unskipPlanMonth(ym: string, categoryId: number): Promise<void> {
  const db = await getDb();
  await db.run(
    `INSERT OR IGNORE INTO plan_items (${ITEM_COLUMNS}) SELECT ${ITEM_COLUMNS} FROM plan_skips WHERE ym = ? AND category_id = ?`,
    [ym, categoryId],
  );
  await db.run('DELETE FROM plan_skips WHERE ym = ? AND category_id = ?', [ym, categoryId]);
}
