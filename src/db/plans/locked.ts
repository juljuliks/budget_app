// «🔒 Отложить сразу»: a % of the month's budget, set in the settings (Настройки → Бюджет). Each month keeps its own %
// (plan_months.locked_pct; null — an amount of its own: a past month, or no % set) and what was taken from 🔒 this month
// (locked_taken_minor — for the plan and the repeating payments; a fund's share is its item's taken_minor). Its 🔒
// (locked_minor) is the % of the budget less what was taken.
import { getDb } from '../index';
import type { Db } from '../types';
import { getSetting } from '../settings';
import { type Converter, dateKey } from '../fx';

export const LOCKED_PCT_KEY = 'locked_pct';
/** an amount instead of the % ("12345:GEL", minor units and the currency); one of the two is set */
export const LOCKED_AMOUNT_KEY = 'locked_amount';

/** «🔒 Отложить сразу» in the settings: a % of each month's budget or an amount (in its currency); null — not set. */
export type LockedSetting = { kind: 'pct'; pct: number } | { kind: 'amount'; minor: number; currency: string } | null;

/** The settings' amount; null — none (a % or nothing). */
export async function lockedAmountSetting(db?: Db): Promise<{ minor: number; currency: string } | null> {
  const v = await getSetting(LOCKED_AMOUNT_KEY, db);
  const m = v ? /^(\d+):([A-Z]{3})$/.exec(v) : null;
  return m ? { minor: Number(m[1]), currency: m[2] } : null;
}

export async function lockedSetting(db?: Db): Promise<LockedSetting> {
  const amount = await lockedAmountSetting(db);
  if (amount) return { kind: 'amount', ...amount };
  const pct = await lockedPctSetting(db);
  return pct === null ? null : { kind: 'pct', pct };
}

/**
 * 🔒 typed in a month's budget (✏️): its own (true) unless it is the settings' — a new value in the settings leaves its
 * own; null — not typed.
 */
export async function ownLocked(currency: string, minor?: number, pct?: number): Promise<boolean | null> {
  if (minor === undefined && pct === undefined) return null;
  const s = await lockedSetting();
  if (minor !== undefined) return !(s?.kind === 'amount' && s.minor === minor && s.currency === currency);
  return !(s?.kind === 'pct' && s.pct === pct);
}

/** The % set in the settings; null — not set (not the same as 0%). */
export async function lockedPctSetting(db?: Db): Promise<number | null> {
  const v = await getSetting(LOCKED_PCT_KEY, db);
  const n = v === null || v === '' ? NaN : Number(v);
  return Number.isFinite(n) ? n : null;
}

/** 🔒 of `budget` at `pct`%. */
export const lockedByPct = (budget: number, pct: number) => Math.round((budget * pct) / 100);

/** What the month's funds took from 🔒 this month, in the budget's currency. */
export async function fundsTaken(ym: string, db: Db): Promise<number> {
  return (
    (
      await db.get<{ t: number | null }>(
        "SELECT sum(taken_minor) AS t FROM plan_items WHERE ym = ? AND kind = 'fund'",
        [ym],
      )
    )?.t ?? 0
  );
}

/**
 * The month's 🔒 by its %: the % of its budget less what was taken this month (the funds' too). What the plan took is
 * kept as far as the new % has it: a lower % (0 — nothing) takes it down too, so nothing past the % comes back to 🔒
 * later. A month without a % or a budget keeps what it has. Returns the new 🔒 (null — not by a %).
 */
export async function relockMonth(ym: string, db?: Db): Promise<number | null> {
  db ??= await getDb();
  const m = await db.get<{ budget: number | null; pct: number | null; taken: number }>(
    'SELECT budget_minor AS budget, locked_pct AS pct, locked_taken_minor AS taken FROM plan_months WHERE ym = ?',
    [ym],
  );
  if (!m || m.budget === null || m.pct === null) return null;
  const left = Math.max(0, lockedByPct(m.budget, m.pct) - (await fundsTaken(ym, db)));
  const taken = Math.min(m.taken, left);
  const locked = left - taken;
  await db.run('UPDATE plan_months SET locked_minor = ?, locked_taken_minor = ? WHERE ym = ?', [locked, taken, ym]);
  return locked;
}

/** A month made with the settings' amount: it is locked, in the month's budget currency by today's rate (none — as it is). */
export async function lockAmount(ym: string, db: Db, amount: { minor: number; currency: string }, conv: Converter) {
  const m = await db.get<{ b: number | null; c: string }>(
    'SELECT budget_minor AS b, budget_currency AS c FROM plan_months WHERE ym = ?',
    [ym],
  );
  const locked =
    m && m.b !== null ? (conv(amount.minor, amount.currency, m.c, dateKey(Date.now() / 1000)) ?? amount.minor) : 0;
  await db.run('UPDATE plan_months SET locked_pct = NULL, locked_minor = ? WHERE ym = ?', [Math.round(locked), ym]);
}
