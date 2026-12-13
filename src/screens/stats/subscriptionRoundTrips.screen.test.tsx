// 6.7.18–6.7.22 A subscription changed in its sheet and changed back by hand: the database as before (`dbState`). Today:
// 15 October 2026; the seed `planned` (budget 3 000 ₾, «📺 Подписки» 30 ₾) and the subscription Netflix (NETFLIX.COM) 30 ₾
// every month, charged on the 10th, the next 10 November; a year one Spotify 120 ₾ next 25 August 2027.
// covers: features/recurring-payments
import { fireEvent } from '@testing-library/react-native';
import { openApp, openPlanOf, screen, tap } from '@tests/app/app';
import { dbState } from '@tests/app/dbState';
import { buy, on, planned } from '@tests/e2e/seeds';
import { getDb } from '@/db';
import { subscriptionsCategoryId } from '@/db/categories';
import { savePayment, startSaving } from '@/db/recurring';
import { everyMonths, MONTHLY } from '@/domain/period';

async function seed() {
  await planned();
  await buy('NETFLIX.COM', 30, on(10, 10), await subscriptionsCategoryId());
  await buy('SPOTIFY', 120, on(25, 10, 2), await subscriptionsCategoryId());
  await savePayment({
    merchant_key: 'NETFLIX.COM',
    name: 'Netflix',
    amount_minor: 3000,
    currency: 'GEL',
    period: MONTHLY,
    due: '2026-11-10',
  });
  await savePayment({
    merchant_key: 'SPOTIFY',
    name: 'Spotify',
    amount_minor: 12000,
    currency: 'GEL',
    period: everyMonths(12),
    due: '2027-08-25',
  });
}

/** The plan's «📺 Подписки» → the subscription's sheet. */
async function openSubscription(name: string) {
  await tap('Статистика');
  await openPlanOf('📺 Подписки');
  await tap(`Подписка: ${name}`);
}

/** «Сохранить» in the subscription's sheet: its toast, then its sheet again. */
async function saveAndReopen(name: string, toast: string | RegExp) {
  await tap('Сохранить');
  expect(await screen.findByText(toast)).toBeTruthy();
  await tap(`Подписка: ${name}`);
}

/** The next charge's calendar: a day of it (the months forward until it shows). */
async function pickDue(day: string) {
  await tap('Изменить дату');
  for (let n = 0; n < 12 && !screen.queryByTestId(`day-${day}`); n++) await tap('›');
  await tap(`#day-${day}`);
  await tap('Выбрать');
}

// the long press's menu («План») marks its hint seen: not the user's data
const IGNORE = { ignore: ['app_settings:row_menu_used'] };

const payments = async () =>
  (await getDb()).all('SELECT name, amount_minor, period_months, period_unit, due FROM recurring_payments ORDER BY id');

describe('6.7 round trips: a subscription changed and changed back', () => {
  test('6.7.18: the price 30 → 35 ₾ saved, then 30 again — the database as before', async () => {
    await openApp(seed);
    const before = await dbState(IGNORE);
    await openSubscription('Netflix');
    await fireEvent.changeText(await screen.findByLabelText('Сумма'), '35');
    await saveAndReopen('Netflix', 'Netflix — следующее списание 10 ноября');
    expect((await payments())[0]).toMatchObject({ amount_minor: 3500 });
    await fireEvent.changeText(await screen.findByLabelText('Сумма'), '30');
    await tap('Сохранить');
    expect(await screen.findByText('Netflix — следующее списание 10 ноября')).toBeTruthy();
    expect(await dbState(IGNORE)).toEqual(before);
  });

  test('6.7.19: every month → every week, then every month again — the next charge 10 November as before', async () => {
    await openApp(seed);
    const before = await dbState(IGNORE);
    await openSubscription('Netflix');
    await tap('Каждую неделю');
    expect(await screen.findByText(/^17 октября 2026/)).toBeTruthy();
    await saveAndReopen('Netflix', 'Netflix — следующее списание 17 октября');
    expect((await payments())[0]).toMatchObject({ period_unit: 'week', due: '2026-10-17' });
    await tap('Каждый месяц');
    expect(await screen.findByText(/^10 ноября 2026/)).toBeTruthy();
    await tap('Сохранить');
    expect(await screen.findByText('Netflix — следующее списание 10 ноября')).toBeTruthy();
    expect(await dbState(IGNORE)).toEqual(before);
  });

  test('6.7.19: every month → once a year (not saved up for), then every month again — as before', async () => {
    await openApp(seed);
    const before = await dbState(IGNORE);
    await openSubscription('Netflix');
    await tap('Раз в год');
    expect(await screen.findByText(/^10 октября 2027/)).toBeTruthy();
    // an existing one: not saved up for unless picked
    await tap('Нет, весь платёж в октябре 2027');
    await saveAndReopen('Netflix', 'Netflix — следующее списание 10 октября');
    expect((await payments())[0]).toMatchObject({ period_months: 12, due: '2027-10-10' });
    await tap('Каждый месяц');
    expect(await screen.findByText(/^10 ноября 2026/)).toBeTruthy();
    await tap('Сохранить');
    expect(await screen.findByText('Netflix — следующее списание 10 ноября')).toBeTruthy();
    expect(await dbState(IGNORE)).toEqual(before);
  });

  test('6.7.20: the next charge 10 → 20 November, then 10 November again — as before', async () => {
    await openApp(seed);
    const before = await dbState(IGNORE);
    await openSubscription('Netflix');
    await pickDue('2026-11-20');
    expect(await screen.findByText(/^20 ноября 2026/)).toBeTruthy();
    await tap('Сохранить');
    expect(await screen.findByText('Netflix — следующее списание 20 ноября')).toBeTruthy();
    // its 10 October charge is not the one before 20 November: no charges in October, Netflix among the coming ones
    expect(await screen.findByText('Нет списаний в октябре')).toBeTruthy();
    await tap('Перейти: Предстоящие подписки ›');
    await tap('Подписка: Netflix');
    expect((await payments())[0]).toMatchObject({ due: '2026-11-20' });
    await pickDue('2026-11-10');
    expect(await screen.findByText(/^10 ноября 2026/)).toBeTruthy();
    await tap('Сохранить');
    expect(await screen.findByText('Netflix — следующее списание 10 ноября')).toBeTruthy();
    expect(await dbState(IGNORE)).toEqual(before);
  });

  test('6.7.21: a year one saved up for: «Нет» (nothing saved yet), then «Да» again — as before', async () => {
    await openApp(async () => {
      await seed();
      // saved up for since this month, nothing in it yet: «Нет» drops the saving, «Да» starts it again
      const db = await getDb();
      await startSaving(
        (await db.get<{ id: number }>("SELECT id FROM recurring_payments WHERE name = 'Spotify'"))!.id,
        0,
      );
    });
    const before = await dbState(IGNORE);
    await tap('Статистика');
    await tap('📺 Предстоящие подписки');
    await tap('Подписка: Spotify');
    await tap('Нет, весь платёж в августе 2027');
    await tap('Сохранить');
    expect(await screen.findByText('Spotify — следующее списание 25 августа')).toBeTruthy();
    expect(await (await getDb()).all('SELECT * FROM payment_savings')).toEqual([]);
    // not saved up for: among the coming ones of «📺 Подписки» in the plan
    await openPlanOf('📺 Подписки');
    await tap('Перейти: Предстоящие подписки ›');
    await tap('Подписка: Spotify');
    await tap('Да, каждый месяц');
    expect(await screen.findByText(/^Да, по .* в месяц$/)).toBeTruthy();
    await tap('Сохранить');
    expect(await screen.findByText('Spotify — следующее списание 25 августа')).toBeTruthy();
    expect(await dbState(IGNORE)).toEqual(before);
  });

  test("6.7.22: a year one with something saved: «Нет» (it goes to October's savings), then «Да» again — as before", async () => {
    await openApp(async () => {
      await seed();
      // saved up for since September, «Уже отложено» 10 ₾: turned off, it goes to October's savings
      const db = await getDb();
      const id = (await db.get<{ id: number }>("SELECT id FROM recurring_payments WHERE name = 'Spotify'"))!.id;
      await startSaving(id, 1000, '2026-09');
    });
    const before = await dbState(IGNORE);
    await tap('Статистика');
    await tap('📺 Предстоящие подписки');
    await tap('Подписка: Spotify');
    await tap('Нет, весь платёж в августе 2027');
    await tap('Сохранить');
    await tap('Не откладывать');
    expect(await screen.findByText(/^Spotify — без откладывания, .* в сбережениях октября$/)).toBeTruthy();
    await openPlanOf('📺 Подписки');
    await tap('Перейти: Предстоящие подписки ›');
    await tap('Подписка: Spotify');
    await tap('Да, каждый месяц');
    // what it had, not «Уже отложено» again: it is back, not counted twice
    expect(await screen.findByText(/^Отложено 20.₾ из 120.₾\.$/)).toBeTruthy();
    expect(screen.queryByLabelText('Уже отложено')).toBeNull();
    await tap('Сохранить');
    expect(await screen.findByText('Spotify — следующее списание 25 августа')).toBeTruthy();
    expect(await dbState(IGNORE)).toEqual(before);
  });
});
