// A fund made (on its category's page), changed, deleted and put back. Its contribution is a plan item of each month,
// fitted to the month's budget by itself (fundFit.ts): nothing is refused.
import { getDb } from '../index';
import type { Db } from '../types';
import { ONCE, Period } from '../../domain/period';
import { Currency } from '../fx';
import { currentYm } from './months';
import { ownMonth } from './budget';
import { contributionOf, Fund, fundLedger, getFund, refreshFundItems, ymBefore } from './funds';
import { giveBack, putBack, replacedNow } from './fundReplaced';

export type FundInput = {
  target_minor: number;
  currency: Currency;
  due: string;
  start_minor: number;
  /** every N months (a payment "Раз в год" …); none — once */
  period?: Period;
};

/** The fund `input` would make of the category from `ym` (a fund it is already keeps its start, unless deleted). */
async function draftFund(ym: string, categoryId: number, input: FundInput): Promise<Fund> {
  const old = await getFund(categoryId);
  const since = old && !old.closed_ym && old.since_ym < ym ? old.since_ym : ym;
  return {
    category_id: categoryId,
    ...input,
    period: input.period ?? ONCE,
    since_ym: since,
    closed_ym: null,
    released_minor: null,
  };
}

/** The month's contribution `input` would make: what is left to save over the months left, from what it has at the month's start. */
export async function fundContribution(
  ym: string,
  categoryId: number,
  input: FundInput,
  nowYm = currentYm(),
): Promise<number> {
  const fund = await draftFund(ym, categoryId, input);
  const saved = fund.since_ym < ym ? (await fundLedger(fund, ymBefore(ym), nowYm)).balance : fund.start_minor;
  return contributionOf(fund, ym, saved);
}

/**
 * Makes the category a fund (or changes it) from `ym`: its plan item there becomes the fund's contribution, as the
 * month's budget fits it (no question: what is free, then 🔒, the rest in the next months). Made anew after it was
 * deleted: starts over from `ym`. A fund's purchases are planned: "Импульсивные покупки" off.
 */
export async function setFund(ym: string, categoryId: number, input: FundInput, nowYm = currentYm()): Promise<void> {
  const fund = await draftFund(ym, categoryId, input);
  const old = await getFund(categoryId);
  const db = await getDb();
  await db.transaction(async (t) => {
    // made anew: what the category had there is kept (turned off in its month — put back); changed — kept as it was
    const replaced = !old || old.closed_ym ? await replacedNow(t, ym, categoryId) : null;
    await t.run(
      `INSERT INTO funds (category_id, target_minor, currency, due, start_minor, since_ym, closed_ym, released_minor, period, replaced) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)
        ON CONFLICT(category_id) DO UPDATE SET target_minor = excluded.target_minor, currency = excluded.currency, due = excluded.due,
          start_minor = excluded.start_minor, since_ym = excluded.since_ym, closed_ym = NULL, released_minor = NULL, period = excluded.period,
          replaced = CASE WHEN funds.closed_ym IS NULL THEN funds.replaced ELSE excluded.replaced END`,
      [
        categoryId,
        input.target_minor,
        input.currency,
        input.due,
        input.start_minor,
        fund.since_ym,
        fund.period.unit === 'month' ? fund.period.every : null,
        replaced,
      ],
    );
    await t.run("UPDATE categories SET impulse = 0, plan_kind = 'fund' WHERE id = ?", [categoryId]);
    await ownMonth(ym, t);
    await t.run(
      `INSERT INTO plan_items (ym, category_id, limit_minor, kind, currency) VALUES (?, ?, 0, 'fund', ?)
        ON CONFLICT(ym, category_id) DO UPDATE SET kind = 'fund', currency = excluded.currency, pinned = 0`,
      [ym, categoryId, input.currency],
    );
  });
  // this month and the coming ones already planned: counted from the new target and date, fitted again
  const later = await db.all<{ ym: string }>(
    "SELECT ym FROM plan_items WHERE category_id = ? AND kind = 'fund' AND ym >= ? ORDER BY ym DESC LIMIT 1",
    [categoryId, ym],
  );
  await refreshFundItems(later[0]?.ym ?? ym, nowYm);
}

/** What a fund's deletion took: "Отменить" puts it back. */
export type DeletedFund = {
  fund: Fund;
  items: Array<{ ym: string; limit_minor: number; currency: string; taken_minor: number }>;
  released: number;
  /** made in the month it was deleted in: gone, the category as before it (`replaced` — what it had) */
  dropped: { replaced: string | null } | null;
};

/**
 * Deletes the fund in the current month: what it saved up to the month before goes to this month's savings, its
 * spending from this month on is the month's as any category's, its plan items from this month on are removed. Made in
 * this month (or for a coming one): nothing of it is left — the category's plan as it was before it.
 */
export async function deleteFund(categoryId: number, nowYm = currentYm()): Promise<DeletedFund | null> {
  const fund = await getFund(categoryId);
  if (!fund || fund.closed_ym) return null;
  if (madeNow(fund, nowYm)) return dropFund(fund, nowYm);
  const { balance } = await fundLedger({ ...fund, closed_ym: nowYm }, nowYm, nowYm);
  const db = await getDb();
  return db.transaction(async (t) => {
    const items = await t.all<{ ym: string; limit_minor: number; currency: string; taken_minor: number }>(
      'SELECT ym, limit_minor, currency, taken_minor FROM plan_items WHERE category_id = ? AND ym >= ?',
      [categoryId, nowYm],
    );
    // what its contributions took from 🔒 goes back there
    for (const i of items.filter((x) => x.taken_minor > 0)) {
      await t.run('UPDATE plan_months SET locked_minor = locked_minor + ? WHERE ym = ?', [i.taken_minor, i.ym]);
    }
    await t.run('DELETE FROM plan_items WHERE category_id = ? AND ym >= ?', [categoryId, nowYm]);
    await t.run('UPDATE funds SET closed_ym = ?, released_minor = ? WHERE category_id = ?', [
      nowYm,
      balance,
      categoryId,
    ]);
    // no kind of its own any more: added to a plan again — a one-off payment
    await t.run("UPDATE categories SET plan_kind = NULL WHERE id = ? AND plan_kind = 'fund'", [categoryId]);
    return { fund, items, released: balance, dropped: null };
  });
}

/** Made in this month (or for a coming one) — deleted, nothing of it is left; one from a past month's plan has a past. */
export const madeNow = (f: Pick<Fund, 'since_ym'>, ym = currentYm()) => f.since_ym >= ym && f.since_ym >= currentYm();

/** A fund deleted in the month it was made in: its row and items gone, what the category had there put back. */
async function dropFund(fund: Fund, nowYm: string): Promise<DeletedFund> {
  const db = await getDb();
  const id = fund.category_id;
  return db.transaction(async (t) => {
    const items = await t.all<{ ym: string; limit_minor: number; currency: string; taken_minor: number }>(
      'SELECT ym, limit_minor, currency, taken_minor FROM plan_items WHERE category_id = ? AND ym >= ?',
      [id, nowYm],
    );
    for (const i of items.filter((x) => x.taken_minor > 0))
      await t.run('UPDATE plan_months SET locked_minor = locked_minor + ? WHERE ym = ?', [i.taken_minor, i.ym]);
    await t.run('DELETE FROM plan_items WHERE category_id = ? AND ym >= ?', [id, nowYm]);
    const replaced = (await t.get<{ r: string | null }>('SELECT replaced AS r FROM funds WHERE category_id = ?', [id]))
      ?.r;
    await t.run('DELETE FROM funds WHERE category_id = ?', [id]);
    await t.run("UPDATE categories SET plan_kind = NULL WHERE id = ? AND plan_kind = 'fund'", [id]);
    await putBack(t, id, replaced ?? null);
    return { fund, items, released: 0, dropped: { replaced: replaced ?? null } };
  });
}

/** "Отменить" after deleting: the fund and its plan items back as they were. */
export async function restoreFund(d: DeletedFund): Promise<void> {
  const db = await getDb();
  await db.transaction(async (t) => {
    if (d.dropped) await bringBack(t, d.fund, d.dropped.replaced);
    await t.run('UPDATE funds SET closed_ym = NULL, released_minor = NULL WHERE category_id = ?', [d.fund.category_id]);
    await t.run("UPDATE categories SET plan_kind = 'fund' WHERE id = ?", [d.fund.category_id]);
    for (const i of d.items) {
      await t.run(
        "INSERT OR REPLACE INTO plan_items (ym, category_id, limit_minor, kind, currency) VALUES (?, ?, ?, 'fund', ?)",
        [i.ym, d.fund.category_id, i.limit_minor, i.currency],
      );
    }
  });
  // fitted again (🔒 got back what they took)
  const last = d.items.reduce((a, i) => (i.ym > a ? i.ym : a), '');
  if (last) await refreshFundItems(last);
}

/** "Отменить" of dropFund: its row again (what the category had kept), "Импульсивные покупки" off as a fund's. */
async function bringBack(t: Db, f: Fund, replaced: string | null): Promise<void> {
  await t.run(
    `INSERT INTO funds (category_id, target_minor, currency, due, start_minor, since_ym, period, replaced)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      f.category_id,
      f.target_minor,
      f.currency,
      f.due,
      f.start_minor,
      f.since_ym,
      f.period.unit === 'month' ? f.period.every : null,
      replaced,
    ],
  );
  await t.run('UPDATE categories SET impulse = 0 WHERE id = ?', [f.category_id]);
  await giveBack(t, replaced);
}
