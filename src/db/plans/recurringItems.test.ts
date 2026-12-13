// A month's repeating payments as the plan counts them (db/plans/recurringItems.ts): the plan's currency, a charge
// without a rate, the next charge after a coming month, the items counted again, what saving a payment does to the plan.
import { freshDb } from '@tests/helpers';
import { getDb } from '@/db';
import { subscriptionsCategoryId } from '@/db/categories';
import { listPlan, monthPayments, planEffect, refreshRecurringItem, setPlanBudget } from '@/db/plans';
import { savePayment } from '@/db/recurring';
import { everyMonths, MONTHLY, ONCE } from '@/domain/period';

let n = 0;
const at = (s: string) => Math.floor(new Date(s).getTime() / 1000);
async function charge(merchant: string, amount: number, when: string) {
  n++;
  await (
    await getDb()
  ).run(
    `INSERT INTO transactions (bank, kind, amount_minor, currency, raw_merchant, merchant_key, category_id, category_source, occurred_at, raw_sms, sms_hash)
      VALUES ('tbc', 'purchase', ?, 'GEL', ?, ?, ?, 'user', ?, ?, ?)`,
    [amount, merchant, merchant, await subscriptionsCategoryId(), at(when), `sms ${n}`, `h${n}`],
  );
}
const NETFLIX = {
  merchant_key: 'NETFLIX',
  name: 'Netflix',
  amount_minor: 3000,
  currency: 'GEL' as const,
  period: MONTHLY,
};

beforeEach(async () => {
  jest.useFakeTimers({ now: new Date('2026-10-18T12:00:00'), advanceTimers: true });
  await freshDb();
  await setPlanBudget('2026-10', 500000, 'GEL');
});
afterEach(() => jest.useRealTimers());

test("in the plan's currency when none is given; a charge in a currency without a rate isn't summed", async () => {
  await savePayment({ ...NETFLIX, currency: 'USD', due: '2026-10-25' });
  const m = await monthPayments('2026-10');
  expect(m.currency).toBe('GEL');
  expect(m.charges.map((c) => [c.day, c.converted_minor])).toEqual([['2026-10-25', null]]);
  expect(m.total_minor).toBe(0);
});

test('a coming month without its charge: the first one after it — none past its end, none for a one-off one done', async () => {
  // monthly till 10 November: November has none, December's is past its end
  await savePayment({ ...NETFLIX, due: '2026-10-25', until: '2026-11-10' });
  // once on 5 October, paid
  await savePayment({ ...NETFLIX, merchant_key: 'GPI', name: 'GPI', period: ONCE, due: '2026-10-05' });
  await charge('GPI', 3000, '2026-10-05T10:00:00');
  // once on 25 October, not yet: nothing after November
  await savePayment({ ...NETFLIX, merchant_key: 'TICKET', name: 'Ticket', period: ONCE, due: '2026-10-25' });
  // every 3 months from 5 January: the next one, after November
  await savePayment({ ...NETFLIX, merchant_key: 'ICLOUD', name: 'iCloud', period: everyMonths(3), due: '2027-01-05' });
  const nov = await monthPayments('2026-11', 'GEL');
  expect(nov.charges).toEqual([]);
  expect(nov.later.map((l) => [l.sub.name, l.next])).toEqual([['iCloud', '2027-01-05']]);
});

test('counted again: not a past month, not a month without a plan', async () => {
  await savePayment({ ...NETFLIX, due: '2026-10-25' });
  const subs = await subscriptionsCategoryId();
  const item = async (ym: string) => (await listPlan(ym)).find((i) => i.category_id === subs)?.limit_minor;
  expect(await item('2026-10')).toBe(3000);
  await (await getDb()).run("UPDATE plan_items SET limit_minor = 1 WHERE ym = '2026-10'");
  await refreshRecurringItem('2026-10', '2026-11');
  expect(await item('2026-10')).toBe(1);
  await refreshRecurringItem('2026-12');
  expect(await (await getDb()).get("SELECT count(*) AS n FROM plan_items WHERE ym = '2026-12'")).toEqual({ n: 0 });
});

test("what saving does to the plan: a payment it doesn't know — a new one; the category of the one changed; a one-off one past — this month", async () => {
  const id = await savePayment({ ...NETFLIX, due: '2026-10-25' });
  const draft = { merchant_key: 'NETFLIX', amount_minor: 4500, currency: 'GEL' as const, period: MONTHLY };
  // its own category taken from the payment changed: +15 ₾
  expect(await planEffect({ ...draft, due: '2026-10-25' }, id)).toMatchObject({
    ym: '2026-10',
    delta_minor: 1500,
    after_minor: 4500,
  });
  // an id it doesn't know: all of it
  expect(await planEffect({ ...draft, due: '2026-10-25' }, 999)).toMatchObject({ delta_minor: 4500 });
  // once on 1 September, never paid: this month, nothing charged in it
  expect(await planEffect({ ...draft, period: ONCE, due: '2026-09-01' })).toMatchObject({
    ym: '2026-10',
    after_minor: 0,
  });
  // in a currency without a rate: nothing to count
  expect(await planEffect({ ...draft, currency: 'USD', due: '2026-10-25' })).toMatchObject({ after_minor: 0 });
});
