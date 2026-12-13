// A new % of «🔒 Отложить сразу» in the settings: the months it applies to counted anew.
import { getDb } from '../index';
import { setSetting } from '../settings';
import { currentYm } from './months';
import { plannedTotal, storedBudget } from './budget';
import { refreshFundItems } from './funds';
import { dateKey, makeConverter, type Currency } from '../fx';
import { LOCKED_AMOUNT_KEY, LOCKED_PCT_KEY, relockMonth } from './locked';

/**
 * Saves the % and applies it at once to the current and coming months and to the past ones not closed yet («Итоги
 * месяца» not done; a closed one keeps the % it had; so does one with its own, ✏️ in its budget). What is set aside in
 * all doesn't change, only how it is split: less — the rest goes to «Сэкономлено»; more — 🔒 grows by what is free in
 * the plan, never past it (the plan stays in the budget).
 */
export async function setLockedPct(pct: number, nowYm = currentYm()): Promise<void> {
  const db = await getDb();
  const months = await settingMonths(nowYm);
  await db.transaction(async (t) => {
    await setSetting(LOCKED_PCT_KEY, String(pct), t);
    await setSetting(LOCKED_AMOUNT_KEY, '', t);
    for (const ym of months) {
      await t.run('UPDATE plan_months SET locked_pct = ? WHERE ym = ?', [pct, ym]);
      // the funds are fitted again below: what they took is 🔒's again
      if (ym >= nowYm) await t.run("UPDATE plan_items SET taken_minor = 0 WHERE ym = ? AND kind = 'fund'", [ym]);
      await relockMonth(ym, t);
    }
  });
  for (const ym of months) {
    // the funds fit anew: what is free first, then 🔒
    if (ym >= nowYm) await refreshFundItems(ym, nowYm);
    await fitIntoBudget(ym);
  }
}

/**
 * The months a change in the settings applies to: the current and coming ones, the past ones not closed — but not one
 * with a 🔒 of its own (✏️ in its budget).
 */
async function settingMonths(nowYm: string): Promise<string[]> {
  const db = await getDb();
  return (
    await db.all<{ ym: string }>(
      `SELECT ym FROM plan_months WHERE (ym >= ? OR ym NOT IN (SELECT ym FROM month_closes WHERE closed_at IS NOT NULL))
        AND locked_own = 0 ORDER BY ym`,
      [nowYm],
    )
  ).map((m) => m.ym);
}

/**
 * An amount instead of a % in the settings: each of those months locks it (in its budget's currency, by today's rate;
 * none — as it is), nothing taken from it; never past what the plan leaves.
 */
export async function setLockedAmount(minor: number, currency: Currency, nowYm = currentYm()): Promise<void> {
  const db = await getDb();
  const months = await settingMonths(nowYm);
  const conv = await makeConverter();
  const today = dateKey(Date.now() / 1000);
  const budgets = new Map(
    (
      await db.all<{ ym: string; b: number | null; c: string }>(
        'SELECT ym, budget_minor AS b, budget_currency AS c FROM plan_months',
      )
    ).map((r) => [r.ym, r]),
  );
  await db.transaction(async (t) => {
    await setSetting(LOCKED_AMOUNT_KEY, `${Math.max(0, Math.round(minor))}:${currency}`, t);
    await setSetting(LOCKED_PCT_KEY, '', t);
    for (const ym of months) {
      const b = budgets.get(ym);
      const locked = !b || b.b === null ? 0 : (conv(minor, currency, b.c, today) ?? minor);
      await t.run('UPDATE plan_months SET locked_pct = NULL, locked_minor = ?, locked_taken_minor = 0 WHERE ym = ?', [
        Math.max(0, Math.round(locked)),
        ym,
      ]);
      if (ym >= nowYm) await t.run("UPDATE plan_items SET taken_minor = 0 WHERE ym = ? AND kind = 'fund'", [ym]);
    }
  });
  for (const ym of months) {
    if (ym >= nowYm) await refreshFundItems(ym, nowYm);
    await fitIntoBudget(ym);
  }
}

/** 🔒 no more than the plan leaves: what is planned past the budget comes off it. */
async function fitIntoBudget(ym: string): Promise<void> {
  const budget = await storedBudget(ym);
  if (!budget || budget.locked_minor <= 0) return;
  const over = (await plannedTotal(ym, undefined, budget.currency)) - budget.plannable_minor;
  if (over <= 0) return;
  const db = await getDb();
  await db.run('UPDATE plan_months SET locked_minor = ? WHERE ym = ?', [Math.max(0, budget.locked_minor - over), ym]);
}
