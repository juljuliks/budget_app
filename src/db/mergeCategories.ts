import { Every, timesInMonth } from './plans/regularTimes';
import { getDb } from './index';
import { Category, findCategoryByName, isSystemCategory, listCategories } from './categories';
import { currentYm, deleteFund, NormPeriod, planConverter, PlanKind } from './plans';
import { placeholders } from './sql';
import { moveParts } from './parts';
import type { Db } from './types';

/** How a merged category is planned: a limit with its spending pattern, or an obligatory payment. */
/** How the merged item is planned; a regular payment within the month — its days too (`every`, `weekdays`) */
export type MergeRhythm = { kind: PlanKind; norm: NormPeriod; every?: Every | null; weekdays?: number | null };

export class MergeNameTakenError extends Error {
  constructor(public readonly name: string) {
    super(`a category named "${name}" already exists in this section`);
  }
}

type Item = {
  ym: string;
  category_id: number;
  limit_minor: number;
  currency: string;
  kind: PlanKind;
  norm_period: NormPeriod;
  pinned: number;
  every: Every | null;
  weekdays: number | null;
  unit_minor: number | null;
  until: string | null;
};

/**
 * Merges `sourceIds` into `targetId`, history included: every month's operations and plan, the merchants' rules and
 * the usage move to the target, which takes `name` and `typeId`; the sources are removed. A merchant of different
 * categories left with just the target is of one category again. A month's plan amounts are
 * summed (in the target's currency there, else the first one's, at that month's plan rate); `rhythm` — how the merged
 * item is planned — applies to every merged month, else the target's (or the first source's) kind and pattern stay.
 * The emoji is the target's, or (it has none) the first source's that has one.
 */
/** No system category among them, and the name not taken by another category of the section. */
async function checkMergeable(all: number[], name: string, typeId: number | null, targetId: number) {
  const cats = (await listCategories()).filter((c) => all.includes(c.id));
  if (cats.some(isSystemCategory)) throw new Error('a system category cannot be merged');
  const clash = await findCategoryByName(name, typeId, targetId);
  if (clash && !all.includes(clash.id)) throw new MergeNameTakenError(name.trim());
}

export async function mergeCategories(
  targetId: number,
  sourceIds: number[],
  name: string,
  typeId: number | null,
  rhythm: MergeRhythm | null,
) {
  const sources = sourceIds.filter((id) => id !== targetId);
  if (sources.length === 0) return;
  const all = [targetId, ...sources];
  await checkMergeable(all, name, typeId, targetId);

  // the merged ones' funds close (what they saved goes to this month's savings); the target's stays
  for (const s of sources) await deleteFund(s);
  const db = await getDb();
  const marks = placeholders(all.length);
  const items = await db.all<Item>(
    `SELECT ym, category_id, limit_minor, currency, kind, norm_period, pinned, CASE WHEN kind = 'fixed' THEN every END AS every, weekdays, unit_minor, until
      FROM plan_items WHERE category_id IN (${marks}) ORDER BY ym`,
    all,
  );
  // each month's merged item, computed before the transaction (the rates may need loading)
  const merged: Item[] = [];
  for (const ym of [...new Set(items.map((i) => i.ym))]) {
    const month = items.filter((i) => i.ym === ym);
    const own = month.find((i) => i.category_id === targetId) ?? month[0];
    const conv = month.some((i) => i.currency !== own.currency) ? await planConverter(ym) : null;
    // without a rate an amount is taken as it is: better than dropping it from the plan
    const sum = month.reduce(
      (a, i) =>
        a +
        (i.currency === own.currency
          ? i.limit_minor
          : (conv?.(i.limit_minor, i.currency, own.currency) ?? i.limit_minor)),
      0,
    );
    // a regular payment within the month picked: the one with those days keeps them and its amount each time (its
    // item the times by it, not the sum); another rhythm — none
    const regular = rhythm
      ? rhythm.every
        ? month.find((i) => i.every === rhythm.every && (i.weekdays ?? 0) === (rhythm.weekdays ?? 0))
        : undefined
      : own.every
        ? own
        : undefined;
    merged.push({
      ym,
      category_id: targetId,
      currency: regular?.currency ?? own.currency,
      limit_minor: regular?.every
        ? (regular.unit_minor ?? 0) * timesInMonth(ym, regular.every, regular.weekdays ?? 0, regular.until)
        : Math.round(sum),
      kind: rhythm?.kind ?? own.kind,
      norm_period: rhythm?.norm ?? own.norm_period,
      pinned: month.some((i) => i.pinned) ? 1 : 0,
      every: regular?.every ?? null,
      weekdays: regular?.weekdays ?? null,
      unit_minor: regular?.unit_minor ?? null,
      until: regular?.until ?? null,
    });
  }

  const emoji = await mergedEmoji(db, all);

  const sourceMarks = placeholders(sources.length);
  await db.transaction(async (tx) => {
    await tx.run(`UPDATE transactions SET category_id = ? WHERE category_id IN (${sourceMarks})`, [
      targetId,
      ...sources,
    ]);
    await moveParts(tx, sources, targetId);
    await tx.run(`UPDATE merchant_rules SET category_id = ? WHERE category_id IN (${sourceMarks})`, [
      targetId,
      ...sources,
    ]);
    // repeating payments go along: the merged one has them if any had
    await tx.run(`UPDATE recurring_payments SET category_id = ? WHERE category_id IN (${sourceMarks})`, [
      targetId,
      ...sources,
    ]);
    await tx.run(
      `UPDATE categories SET recurring = 1 WHERE id = ? AND EXISTS (SELECT 1 FROM categories WHERE recurring = 1 AND id IN (${sourceMarks}))`,
      [targetId, ...sources],
    );
    await tx.run(`UPDATE OR IGNORE merchant_categories SET category_id = ? WHERE category_id IN (${sourceMarks})`, [
      targetId,
      ...sources,
    ]);
    await tx.run(`DELETE FROM merchant_categories WHERE category_id IN (${sourceMarks})`, sources);
    // a merchant of different categories all merged into one: of that one category again — new operations go there
    const single = await tx.all<{ k: string }>(
      `SELECT m.merchant_key AS k FROM mixed_merchants m JOIN merchant_categories c ON c.merchant_key = m.merchant_key
        GROUP BY m.merchant_key HAVING count(*) = 1 AND max(c.category_id) = ?`,
      [targetId],
    );
    for (const { k } of single) {
      await tx.run('DELETE FROM mixed_merchants WHERE merchant_key = ?', [k]);
      await tx.run(
        "INSERT OR REPLACE INTO merchant_rules (match_type, pattern, category_id, created_at) VALUES ('exact', ?, ?, ?)",
        [k, targetId, Math.floor(Date.now() / 1000)],
      );
    }
    await tx.run(`DELETE FROM plan_items WHERE category_id IN (${marks})`, all);
    for (const m of merged) {
      await tx.run(
        'INSERT INTO plan_items (ym, category_id, limit_minor, currency, kind, norm_period, pinned, every, weekdays, unit_minor, until) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          m.ym,
          m.category_id,
          m.limit_minor,
          m.currency,
          m.kind,
          m.norm_period,
          m.pinned,
          m.every,
          m.weekdays,
          m.unit_minor,
          m.until,
        ],
      );
    }
    await moveUsage(tx, all, targetId);
    const own = [name.trim(), typeId, emoji, targetId];
    await tx.run('UPDATE categories SET name = ?, type_id = ?, emoji = ? WHERE id = ?', own);
    // nothing refers to them any more: gone, not just hidden
    await tx.run(`DELETE FROM categories WHERE id IN (${sourceMarks})`, sources);
  });
}

/** The target's emoji; without one (a category made from an operation) — the first of the others' that has one. */
async function mergedEmoji(db: Db, all: number[]) {
  const emojis = await db.all<{ id: number; emoji: string | null }>(
    `SELECT id, emoji FROM categories WHERE id IN (${placeholders(all.length)})`,
    all,
  );
  return all.map((id) => emojis.find((c) => c.id === id)?.emoji?.trim()).find(Boolean) ?? null;
}

/** How often they were picked, added up on the target (the order of the pickers). */
async function moveUsage(tx: Db, all: number[], targetId: number) {
  const marks = placeholders(all.length);
  const usage = await tx.get<{ n: number }>(
    `SELECT coalesce(sum(usage_count), 0) AS n FROM category_usage WHERE category_id IN (${marks})`,
    all,
  );
  await tx.run(`DELETE FROM category_usage WHERE category_id IN (${marks})`, all);
  await tx.run('INSERT INTO category_usage (category_id, usage_count) VALUES (?, ?)', [targetId, usage?.n ?? 0]);
}

/** What the merge sheet offers: the categories' this-month plan items (kind, pattern, amount in its currency). */
export async function mergePlanPreview(ids: number[], ym = currentYm()) {
  if (ids.length === 0) return [];
  const db = await getDb();
  return db.all<{
    category_id: number;
    limit_minor: number;
    currency: string;
    kind: PlanKind;
    norm_period: NormPeriod;
    every: Every | null;
    weekdays: number | null;
  }>(
    `SELECT category_id, limit_minor, currency, kind, norm_period, CASE WHEN kind = 'fixed' THEN every END AS every, weekdays
      FROM plan_items WHERE ym = ? AND category_id IN (${placeholders(ids.length)})`,
    [ym, ...ids],
  );
}

/** "Кафе & Рестораны": the default name of a merge, in the order picked. */
export function mergedName(cats: Pick<Category, 'name'>[]): string {
  return cats.map((c) => c.name.trim()).join(' & ');
}
