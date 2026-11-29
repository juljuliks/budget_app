// What came in during a month: a hint for its budget («Пришло за месяц», «В среднем за 6 мес приходило»).
import { getDb } from '../index';
import { Currency, dateKey, ensureRatesLater, makeConverter } from '../fx';
import { BUDGET_CURRENCY, monthRange, parseYm, ymOf } from './months';
import { convertSpending, spendRows, sumBy } from './spend';
import { ymBefore } from './funds';

/**
 * What came in each of `months` (contiguous, any order), in `currency` (each on its day's rate): the deposits in
 * "Пополнение счёта", and each transfer category that brought in more than was sent that month (a person paying back
 * more). Read once over their span, then told apart by month.
 */
async function incomeOf(months: string[], currency: Currency): Promise<Map<string, number>> {
  const sorted = [...months].sort();
  const first = parseYm(sorted[0]);
  const last = parseYm(sorted[sorted.length - 1]);
  const from = monthRange(first.year, first.month)[0];
  const to = monthRange(last.year, last.month)[1];
  const monthOf = (t: number) => {
    const d = new Date(t * 1000);
    return ymOf(d.getFullYear(), d.getMonth());
  };
  const db = await getDb();
  const rows = await db.all<{ amount_minor: number; currency: string; occurred_at: number }>(
    `SELECT amount_minor, currency, occurred_at FROM transactions
      WHERE kind = 'deposit' AND occurred_at >= ? AND occurred_at < ? AND category_id = (SELECT id FROM categories WHERE system = 'topup')`,
    [from, to],
  );
  await ensureRatesLater(rows.filter((r) => r.currency !== currency).map((r) => dateKey(r.occurred_at)));
  const conv = await makeConverter();
  const out = new Map(months.map((m) => [m, 0]));
  const add = (ym: string, v: number) => out.has(ym) && out.set(ym, out.get(ym)! + v);
  for (const r of rows)
    add(monthOf(r.occurred_at), conv(r.amount_minor, r.currency, currency, dateKey(r.occurred_at)) ?? 0);
  const transferIds = new Set(
    (
      await db.all<{ id: number }>(
        'SELECT c.id FROM categories c JOIN category_types ct ON ct.id = c.type_id WHERE ct.is_transfer = 1',
      )
    ).map((c) => c.id),
  );
  const { items } = await convertSpending(
    (await spendRows(from, to)).filter((r) => r.category_id !== null && transferIds.has(r.category_id)),
    currency,
  );
  // a transfer category's net, by month: what came in past what was sent
  const net = sumBy(items, (r) => `${monthOf(r.occurred_at)}|${r.category_id}`);
  for (const [key, v] of net) add(key.slice(0, 7), Math.max(0, -v));
  return out;
}

/** What came in this month, in `currency`: a hint for the amount to distribute («Пришло за месяц»). */
export async function monthIncome(ym: string, currency: Currency = BUDGET_CURRENCY): Promise<number> {
  return (await incomeOf([ym], currency)).get(ym)!;
}

/** What came in a month on average over the 6 months before `ym` (those with anything in); null — none had. */
export async function averageIncome(ym: string, currency: Currency = BUDGET_CURRENCY): Promise<number | null> {
  const months: string[] = [];
  for (let m = ymBefore(ym), i = 0; i < 6; m = ymBefore(m), i++) months.push(m);
  const got = [...(await incomeOf(months, currency)).values()].filter((v) => v > 0);
  return got.length ? Math.round(got.reduce((a, v) => a + v, 0) / got.length) : null;
}
