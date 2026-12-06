// What a month's plan items carry over to a later one, and the repeating ones followed by the months planned already.
import { getDb } from '../index';
import type { Db } from '../types';
import { currentYm } from './months';
import { countRegularItems, markDays } from './regular';

/** what carrying reads of an item (plan_items and plan_skips alike); the days marked in a month's calendar stay there */
const SKIP_COLUMNS =
  'ym, category_id, limit_minor, pinned, kind, currency, norm_period, until, every, weekdays, unit_minor';
/** all of an item's columns (plan_skips has the same) */
export const PLAN_ITEM_COLUMNS = `${SKIP_COLUMNS}, cap_minor, taken_minor, due, days`;

/**
 * `from`'s items into `to` (those already there are left), by the category's kind: a limit and a regular payment with
 * their amount (and «Как тратите», the payment's times), till "Дата окончания"; a one-off payment — not at all; a fund —
 * while it is open. A category with no kind yet: pinned ones and those with regular payments with their amount, the
 * others empty; a regular payment within the month — only repeated, till its end. One category only: `categoryId`.
 */
export async function carryItems(db: Db, from: string, to: string, categoryId?: number): Promise<void> {
  // "Дата окончания" before this month: not repeated any more
  const ended = `(p.until IS NOT NULL AND p.until < '${to}-01')`;
  const repeats = "coalesce(c.plan_kind IN ('limit', 'regular'), 0)";
  await db.run(
    `INSERT OR IGNORE INTO plan_items (ym, category_id, limit_minor, pinned, kind, currency, norm_period, until, every, weekdays, unit_minor)
      -- a category with regular payments always goes on with its amount (a dated one is counted again right after)
      SELECT ?, p.category_id, CASE WHEN (p.pinned = 1 AND NOT (${ended})) OR c.recurring = 1 OR ${repeats} THEN p.limit_minor ELSE 0 END,
        CASE WHEN ${ended} THEN 0 ELSE p.pinned END, p.kind, p.currency, p.norm_period,
        CASE WHEN ${ended} THEN NULL ELSE p.until END, p.every, p.weekdays, p.unit_minor
      -- out of that month only («Только в этом месяце»): goes on as it was
      FROM (SELECT ${SKIP_COLUMNS} FROM plan_items UNION ALL SELECT ${SKIP_COLUMNS} FROM plan_skips) p
        JOIN categories c ON c.id = p.category_id
      WHERE p.ym = ? AND c.deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM plan_skips k WHERE k.ym = ? AND k.category_id = p.category_id) AND p.category_id IS coalesce(?, p.category_id)
        AND (p.kind != 'fund' OR EXISTS (SELECT 1 FROM funds f WHERE f.category_id = p.category_id AND f.closed_ym IS NULL))
        AND c.plan_kind IS NOT 'oneoff'
        -- a limit or a regular payment by the category's kind: till its end
        AND NOT (${repeats} AND ${ended})
        -- a regular payment within the month goes on only repeated each month (or by the kind), till its end
        AND NOT (p.kind = 'fixed' AND p.every IS NOT NULL AND ((p.pinned = 0 AND NOT ${repeats}) OR ${ended}))`,
    [to, from, to, categoryId ?? null],
  );
  // the regular payments within the month: from their categories' schedules
  await countRegularItems(to, db, categoryId);
}

/** A category's item as the months after it see it: whether it repeats, whether it is a one-off payment. */
export type ItemShape = { repeats: boolean; oneOff: boolean; fund: boolean } | null;

/** The item's shape in `ym` (null — none). */
export async function itemShape(ym: string, categoryId: number, db?: Db): Promise<ItemShape> {
  db ??= await getDb();
  const r = await db.get<{
    pinned: number;
    kind: string;
    every: string | null;
    recurring: number;
    plan_kind: string | null;
  }>(
    `SELECT p.pinned, p.kind, p.every, c.recurring, c.plan_kind FROM plan_items p JOIN categories c ON c.id = p.category_id
      WHERE p.ym = ? AND p.category_id = ?`,
    [ym, categoryId],
  );
  if (!r) return null;
  const fund = r.kind === 'fund';
  // by the category's kind; none yet — by the item
  if (r.plan_kind && !fund) {
    const oneOff = r.plan_kind === 'oneoff';
    return { repeats: r.plan_kind === 'limit' || r.plan_kind === 'regular', oneOff, fund };
  }
  const oneOff = r.kind === 'fixed' && r.every === null && r.recurring !== 1;
  return { repeats: !oneOff && (r.pinned === 1 || r.recurring === 1), oneOff, fund };
}

/**
 * The plan of a month not over yet is what the months after it start from: a repeating item changed in it (its amount,
 * kind, «Как тратите», repeating) is the same in each later month planned already, changed by hand or not; it stopped
 * repeating — carried as to a new month; became a one-off payment or removed — gone from them. Other items there stay
 * as they are; a past month's change doesn't move them. `before` — its shape before the change.
 */
export async function followItem(ym: string, categoryId: number, before: ItemShape, db?: Db): Promise<void> {
  if (ym < currentYm()) return;
  db ??= await getDb();
  const after = await itemShape(ym, categoryId, db);
  // a fund's months are its own (setFund, refreshFundItems)
  if (before?.fund || after?.fund || !(before?.repeats || after?.repeats)) return;
  const later = await db.all<{ ym: string; skipped: number }>(
    `SELECT ym, EXISTS (SELECT 1 FROM plan_skips k WHERE k.ym = m.ym AND k.category_id = ?) AS skipped
      FROM plan_months m WHERE ym > ? ORDER BY ym`,
    [categoryId, ym],
  );
  for (const m of later) {
    // the days marked in that month's calendar stay its own
    const marked = (
      await db.get<{ days: number | null }>('SELECT days FROM plan_items WHERE ym = ? AND category_id = ?', [
        m.ym,
        categoryId,
      ])
    )?.days;
    await db.run('DELETE FROM plan_items WHERE ym = ? AND category_id = ?', [m.ym, categoryId]);
    if (!m.skipped) {
      if (after && !after.oneOff) await carryItems(db, ym, m.ym, categoryId);
      if (marked != null && after && !after.oneOff) await markDays(m.ym, categoryId, marked, db);
      continue;
    }
    // out of that month only: gone on from here — the skip too; else the row kept is the new one
    await db.run('DELETE FROM plan_skips WHERE ym = ? AND category_id = ?', [m.ym, categoryId]);
    if (!after || after.oneOff) continue;
    await carryItems(db, ym, m.ym, categoryId);
    await db.run(
      `INSERT OR REPLACE INTO plan_skips (${PLAN_ITEM_COLUMNS}) SELECT ${PLAN_ITEM_COLUMNS} FROM plan_items WHERE ym = ? AND category_id = ?`,
      [m.ym, categoryId],
    );
    await db.run('DELETE FROM plan_items WHERE ym = ? AND category_id = ?', [m.ym, categoryId]);
  }
}
