// What a category had in its month's plan before a fund was made there (funds.replaced): the fund turned off in the
// month it was made in puts it back, as if there had been no fund; "Отменить" takes it away again.
import type { Db, SqlParam } from '../types';

type Replaced = {
  /** its plan item of the month the fund was made in (none — not in that month's plan) */
  item: Record<string, SqlParam> | null;
  /** "Импульсивные покупки" (a fund turns them off) */
  impulse: number;
  plan_kind: string | null;
};

/** What the category has now in `ym`'s plan, before the fund is made there (stored with the fund). */
export async function replacedNow(t: Db, ym: string, categoryId: number): Promise<string> {
  const item = await t.get<Record<string, SqlParam>>('SELECT * FROM plan_items WHERE ym = ? AND category_id = ?', [
    ym,
    categoryId,
  ]);
  const c = (await t.get<{ impulse: number; plan_kind: string | null }>(
    'SELECT impulse, plan_kind FROM categories WHERE id = ?',
    [categoryId],
  ))!;
  const r: Replaced = { item: item ?? null, impulse: c.impulse, plan_kind: c.plan_kind };
  return JSON.stringify(r);
}

/** The category as before the fund (its plan item, what it took from 🔒 taken again); null — nothing stored. */
export async function putBack(t: Db, categoryId: number, replaced: string | null): Promise<void> {
  if (!replaced) return;
  const r = JSON.parse(replaced) as Replaced;
  await t.run('UPDATE categories SET impulse = ?, plan_kind = ? WHERE id = ?', [r.impulse, r.plan_kind, categoryId]);
  if (!r.item) return;
  const cols = Object.keys(r.item);
  await t.run(
    `INSERT OR REPLACE INTO plan_items (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
    cols.map((c) => r.item![c]),
  );
  const taken = Number(r.item.taken_minor);
  if (taken > 0) await t.run('UPDATE plan_months SET locked_minor = locked_minor - ? WHERE ym = ?', [taken, r.item.ym]);
}

/** "Отменить" of putBack: what its plan item took from 🔒 is 🔒's again (the fund's item takes its place). */
export async function giveBack(t: Db, replaced: string | null): Promise<void> {
  const item = replaced ? (JSON.parse(replaced) as Replaced).item : null;
  const taken = Number(item?.taken_minor ?? 0);
  if (item && taken > 0)
    await t.run('UPDATE plan_months SET locked_minor = locked_minor + ? WHERE ym = ?', [taken, item.ym]);
}
