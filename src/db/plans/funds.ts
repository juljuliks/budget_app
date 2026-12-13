// "Копилки": a category saved up for — how much by when (on its page). Every month with a plan puts a contribution in it
// (its plan item, kind 'fund', added by itself): what is left to save over the months left, in whole units — as the
// month's budget fits it: what is free in the plan first, then "🔒 Отложить сразу" (part of it too), what still doesn't
// fit is put in the next months (cap_minor, taken_minor; no question asked). Its spending is taken from what is saved;
// spending past it is the month's (a shortage, over the plan). A past month's contribution is what its close said went in
// ("Итоги месяца", fund_confirms; no answer — nothing); the current one and the coming ones are counted again as the
// spending changes. Deleted: what was saved goes to that month's savings. One that repeats (`period`: a payment "Раз в
// год" …) saves for each charge in turn: its `due` moves on by the period once the charge's month is over.
import { getDb } from '../index';
import { everyMonths, ONCE, Period } from '../../domain/period';
import type { Db } from '../types';
import { Currency } from '../fx';
import { asCurrency, currentYm, monthRange, monthStart, parseYm, ymOf } from './months';
import { convertSpending, spendRows } from './spend';
import { fitFunds } from './fundFit';

export type Fund = {
  category_id: number;
  /** how much to save, in `currency` */
  target_minor: number;
  currency: Currency;
  /** by when, 'YYYY-MM-DD'; one that repeats — its next charge (its month not over yet) */
  due: string;
  /** once, or every N months (its charge, saved up for each time) */
  period: Period;
  /** saved before the app (Уже отложено) */
  start_minor: number;
  /** the month it was made in: its contributions and spending count from it */
  since_ym: string;
  /** deleted in this month: counts up to the month before it */
  closed_ym: string | null;
  /** what was saved when deleted: that month's savings */
  released_minor: number | null;
};

/** A month of a fund: its contribution, what was spent from it, what the spending took past what was saved. */
export type FundMonth = {
  ym: string;
  contribution: number;
  spent: number;
  shortage: number;
  start: number;
  end: number;
};

export type FundLedger = {
  fund: Fund;
  months: FundMonth[];
  balance: number;
  /** each operation's (its part's) spending from it: what the fund had before and after it */
  byTx: Map<number, { before: number; after: number }>;
};

const nextYm = (ym: string) => {
  const { year, month } = parseYm(ym);
  return ymOf(year, month + 1);
};

/** Months from `from` to `to` inclusive (0 if `to` is before). */
export function monthsBetween(from: string, to: string): number {
  const a = parseYm(from);
  const b = parseYm(to);
  return Math.max(0, (b.year - a.year) * 12 + (b.month - a.month) + 1);
}

/** `day` moved by `months`; a day past the month's end is its last day. */
function plusMonths(day: string, months: number): string {
  const first = new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1 + months, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const y = first.getFullYear();
  const m = String(first.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}-${String(Math.min(Number(day.slice(8)), last)).padStart(2, '0')}`;
}

/** The charge a fund saves for in `ym`: its date; one that repeats — the first of its charges in `ym` or after. */
export function dueIn(fund: Pick<Fund, 'due'> & { period?: Period }, ym: string): string {
  const p = fund.period;
  let due = fund.due;
  for (let k = 1; p && p.unit === 'month' && due.slice(0, 7) < ym; k++) due = plusMonths(fund.due, p.every * k);
  return due;
}

/** A month's contribution: what is left to save over the months left (with the due month), rounded up to whole units. */
export function contributionOf(
  fund: Pick<Fund, 'target_minor' | 'due'> & { period?: Period },
  ym: string,
  saved: number,
): number {
  const left = monthsBetween(ym, dueIn(fund, ym).slice(0, 7));
  if (left === 0) return 0;
  const need = Math.max(0, fund.target_minor - saved);
  return Math.ceil(need / left / 100) * 100;
}

/** `period`: the months between its charges; null — once */
type FundRow = Omit<Fund, 'currency' | 'period'> & { currency: string; period: number | null };
/** one that repeats: its next charge as of now */
const asFund = (r: FundRow): Fund => {
  const period = r.period && r.period > 0 ? everyMonths(r.period) : ONCE;
  return { ...r, period, due: dueIn({ due: r.due, period }, currentYm()), currency: asCurrency(r.currency) };
};

export async function getFund(categoryId: number, db?: Db): Promise<Fund | null> {
  db ??= await getDb();
  const r = await db.get<FundRow>('SELECT * FROM funds WHERE category_id = ?', [categoryId]);
  return r ? asFund(r) : null;
}

/** The funds that count in `ym`: made by then, not deleted before or in it. */
export async function activeFunds(ym: string, db?: Db): Promise<Fund[]> {
  db ??= await getDb();
  const rows = await db.all<FundRow>(
    'SELECT * FROM funds WHERE since_ym <= ? AND (closed_ym IS NULL OR closed_ym > ?)',
    [ym, ym],
  );
  return rows.map(asFund);
}

/** Every fund ever made (deleted ones too): the history counts their months. */
export async function allFunds(): Promise<Fund[]> {
  return (await (await getDb()).all<FundRow>('SELECT * FROM funds')).map(asFund);
}

/**
 * The fund month by month from its start up to `until` (the current month by default; a deleted one: the month before
 * it was deleted). A past month's contribution is what its close confirmed went in (none yet: nothing); the current
 * one's and the coming ones' are counted from what is saved at their start. A month without a plan item puts nothing in.
 */
export async function fundLedger(fund: Fund, until = currentYm(), nowYm = currentYm()): Promise<FundLedger> {
  const db = await getDb();
  const last = fund.closed_ym && fund.closed_ym <= until ? ymBefore(fund.closed_ym) : until;
  // a month's item: what of the contribution fitted its budget (null — all of it)
  const items = new Map(
    (
      await db.all<{ ym: string; cap_minor: number | null }>(
        "SELECT ym, cap_minor FROM plan_items WHERE category_id = ? AND kind = 'fund' AND ym >= ? AND ym <= ?",
        [fund.category_id, fund.since_ym, last],
      )
    ).map((r) => [r.ym, r.cap_minor]),
  );
  const confirmed = new Map(
    (
      await db.all<{ ym: string; saved_minor: number }>(
        'SELECT ym, saved_minor FROM fund_confirms WHERE category_id = ? AND ym >= ? AND ym <= ?',
        [fund.category_id, fund.since_ym, last],
      )
    ).map((r) => [r.ym, r.saved_minor]),
  );
  const { year: ly, month: lm } = parseYm(last);
  const rows =
    last < fund.since_ym
      ? []
      : await spendRows(monthStart(fund.since_ym), monthRange(ly, lm)[1], { categories: [fund.category_id] });
  const { items: spent } = await convertSpending(
    rows.filter((r) => r.category_id === fund.category_id),
    fund.currency,
  );
  spent.sort((a, b) => a.row.occurred_at - b.row.occurred_at);

  const months: FundMonth[] = [];
  const byTx = new Map<number, { before: number; after: number }>();
  let balance = fund.start_minor;
  let i = 0;
  for (let ym = fund.since_ym; ym <= last; ym = nextYm(ym)) {
    const start = balance;
    const cap = items.get(ym);
    const asked = cap === undefined ? 0 : contributionOf(fund, ym, balance);
    const contribution =
      ym < nowYm ? (confirmed.get(ym) ?? 0) : cap === null || cap === undefined ? asked : Math.min(asked, cap);
    balance += contribution;
    const [, end] = monthRange(parseYm(ym).year, parseYm(ym).month);
    let out = 0;
    let shortage = 0;
    for (; i < spent.length && spent[i].row.occurred_at < end; i++) {
      const v = spent[i].value;
      const before = balance;
      out += v;
      // a refund puts back; spending past what is saved is the month's
      if (v > balance) {
        shortage += v - balance;
        balance = 0;
      } else balance -= v;
      byTx.set(spent[i].row.id, { before, after: balance });
    }
    months.push({ ym, contribution, spent: out, shortage, start, end: balance });
  }
  return { fund, months, balance, byTx };
}

export const ymBefore = (ym: string) => {
  const { year, month } = parseYm(ym);
  return ymOf(year, month - 1);
};

/**
 * The current and the coming months' contributions as the ledger counts them now (the spending changed what is left to
 * save), each fitted to its month's budget (fundFit.ts). A fund is in each of them, as a repeating payment (also one
 * made after the month was planned). Past months are left as they were.
 */
export function refreshFundItems(ym: string, nowYm = currentYm()): Promise<void> {
  // one at a time: the screens refresh together, and a fit gives 🔒 back before taking from it again
  const run = refreshing.then(() => refreshNow(ym, nowYm));
  refreshing = run.catch(() => {});
  return run;
}

let refreshing: Promise<void> = Promise.resolve();

async function refreshNow(ym: string, nowYm: string): Promise<void> {
  if (ym < nowYm) return;
  const db = await getDb();
  const funds = await activeFunds(ym, db);
  if (!funds.length) return;
  for (const fund of funds) {
    await db.run(
      `INSERT OR IGNORE INTO plan_items (ym, category_id, limit_minor, kind, currency)
        SELECT ?, id, 0, 'fund', ? FROM categories WHERE id = ? AND deleted_at IS NULL`,
      [ym, fund.currency, fund.category_id],
    );
  }
  for (let m = nowYm; m <= ym; m = nextYm(m)) await fitFunds(m, nowYm);
}

/** An operation in a fund's category: the fund's name and what it had before and after it; null — not a fund's. */
export async function fundOfTransaction(
  txId: number,
  categoryId: number | null,
  occurredAt: number,
): Promise<{ before: number; after: number; currency: Currency } | null> {
  if (categoryId === null) return null;
  const fund = await getFund(categoryId);
  const d = new Date(occurredAt * 1000);
  const ym = ymOf(d.getFullYear(), d.getMonth());
  if (!fund || ym < fund.since_ym || (fund.closed_ym && ym >= fund.closed_ym)) return null;
  const at = (await fundLedger(fund, ym)).byTx.get(txId);
  return at ? { ...at, currency: fund.currency } : null;
}
