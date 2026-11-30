// The month's budget as the screens read it: what the plan took from «🔒 Отложить сразу» and no longer needs comes back.
import { getDb } from '../index';
import { currentYm } from './months';
import type { PlanBudget } from './types';
import { ensureMonthPlan, plannedTotal, storedBudget } from './budget';

/** The month's amount to distribute; null = not set (no cap, no percentages). */
export async function getPlanBudget(ym: string): Promise<PlanBudget | null> {
  await ensureMonthPlan(ym);
  const budget = await storedBudget(ym);
  // what the plan took from 🔒 and no longer needs is back, however its item went (a category deleted or merged, a
  // repeating payment or a fund off, a version before this); a past month is history
  return ym >= currentYm() && (await giveBackLocked(ym, budget)) ? storedBudget(ym) : budget;
}

/**
 * What the plan took from «🔒 Отложить сразу» this month comes back as far as the plan no longer needs it (an amount
 * lowered, an item out of the plan). `budget` — the month's, read already. Whether anything came back.
 */
export async function giveBackLocked(ym: string, budget?: PlanBudget | null): Promise<boolean> {
  const db = await getDb();
  if (budget === undefined) {
    const m = await db.get<{ t: number }>('SELECT locked_taken_minor AS t FROM plan_months WHERE ym = ?', [ym]);
    budget = m && m.t > 0 ? await storedBudget(ym) : null;
  }
  // the plan's own: the funds' share is their items', fitted anew by themselves
  const taken = budget ? budget.locked_taken_minor - budget.locked_funds_minor : 0;
  if (!budget || taken <= 0) return false;
  const back = Math.min(taken, budget.plannable_minor - (await plannedTotal(ym, undefined, budget.currency)));
  if (back <= 0) return false;
  // never more than is taken: screens reading it at once give it back once
  await db.run(
    `UPDATE plan_months SET locked_minor = locked_minor + min(?, locked_taken_minor),
      locked_taken_minor = locked_taken_minor - min(?, locked_taken_minor) WHERE ym = ?`,
    [back, back, ym],
  );
  return true;
}
