// 6.7 the rows of the categories with repeating payments in the plan («План»): what each says by its payments; the
// repeating payment's sheet opened through openPayment: what it can't open, another period («Другое…»), once, less in the
// plan. Today: 15 October 2026; the seed `planned`.
// covers: features/recurring-payments
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { openApp, openNextMonth, screen, tap } from '@tests/app/app';
import { buy, category, on, planned } from '@tests/e2e/seeds';
import { getDb } from '@/db';
import { subscriptionsCategoryId } from '@/db/categories';
import { addManualTransaction } from '@/db/transactions';
import { savePayment, startSaving, turnRecurring } from '@/db/recurring';
import { everyMonths, MONTHLY, ONCE } from '@/domain/period';
import { openPayment } from '@/shared/navigation/sheets';

const idOf = async (name: string) =>
  (await (await getDb()).get<{ id: number }>('SELECT id FROM categories WHERE name = ?', [name]))!.id;
const payment = {
  merchant_key: 'X',
  name: 'X',
  amount_minor: 3000,
  currency: 'GEL' as const,
  period: MONTHLY,
  due: null,
};

describe('6.7 the plan: a category with repeating payments', () => {
  test('6.7.14: its payments by name, «копим:» those saved up for; undated — «вручную»; another currency — «(30 $)»; none — «нет платежей»', async () => {
    await openApp(async () => {
      await planned();
      const subs = await subscriptionsCategoryId();
      await savePayment({ ...payment, category_id: subs, merchant_key: 'NETFLIX', name: 'Netflix' });
      await savePayment({ ...payment, category_id: subs, merchant_key: 'SPOTIFY', name: 'Spotify' });
      const home = await idOf('Дом и коммуналка');
      await turnRecurring(home, true);
      await (await getDb()).run('UPDATE categories SET by_merchant = 1 WHERE id = ?', [home]);
      await savePayment({
        ...payment,
        category_id: home,
        merchant_key: 'RENT',
        name: 'RENT',
        amount_minor: 80000,
        due: '2026-11-03',
      });
      await savePayment({
        ...payment,
        category_id: home,
        merchant_key: 'WATER',
        name: 'WATER',
        amount_minor: 2000,
        due: '2026-10-28',
      });
      const gpi = await savePayment({
        ...payment,
        category_id: home,
        merchant_key: 'GPI',
        name: 'GPI',
        amount_minor: 12000,
        period: everyMonths(12),
        due: '2027-03-01',
      });
      await startSaving(gpi, 0);
      const fun = await idOf('Развлечения');
      await turnRecurring(fun, true);
      await savePayment({
        ...payment,
        category_id: fun,
        merchant_key: null,
        name: 'Развлечения',
        currency: 'USD',
        due: '2026-10-20',
      });
      await turnRecurring(await category('Спорт', '🏋️'), true);
    });
    await tap('Статистика');
    await tap('План');
    expect(await screen.findByText('RENT, WATER · копим: GPI')).toBeTruthy();
    expect(screen.getByText('вручную · задайте даты подпискам')).toBeTruthy();
    // its only payment, in dollars without a rate: how often and when; the sum in its own currency
    expect(screen.getByText('каждый месяц · 20 окт, через 5 дней')).toBeTruthy();
    expect(screen.getByText('(30 $)')).toBeTruthy();
    // the amounts hidden: the notes stay
    await tap('Скрыть суммы бюджета');
    expect(screen.queryByText('(30 $)')).toBeNull();
    expect(screen.getByText('RENT, WATER · копим: GPI')).toBeTruthy();
    await tap('Показать суммы бюджета');
    // a coming month: the day without "через"
    await openNextMonth();
    expect(await screen.findByText('каждый месяц · 20 ноя')).toBeTruthy();
  });

  test("6.7.15: one paid once — its day; none this month — the next one's amount and month; no payments at all — said", async () => {
    await openApp(async () => {
      await planned();
      const home = await idOf('Дом и коммуналка');
      await turnRecurring(home, true);
      const fun = await idOf('Развлечения');
      await turnRecurring(fun, true);
      await savePayment({
        ...payment,
        category_id: fun,
        merchant_key: null,
        name: 'Развлечения',
        amount_minor: 30000,
        period: ONCE,
        due: '2026-10-12',
      });
      const ins = await category('Страховка', '🛡');
      await turnRecurring(ins, true);
      await savePayment({
        ...payment,
        category_id: ins,
        merchant_key: null,
        name: 'Страховка',
        amount_minor: 9000,
        period: everyMonths(3),
        due: '2026-11-20',
      });
    });
    await tap('Статистика');
    await tap('План');
    expect(await screen.findByText('один раз · 12 окт')).toBeTruthy();
    expect(screen.getByText('90 ₾ в ноябре')).toBeTruthy();
    expect(screen.getByText('нет платежей')).toBeTruthy();
  });
});

describe("6.7 the repeating payment's sheet from anywhere", () => {
  test('6.7.16: nothing to open — a payment gone or without a category, an operation without a merchant or a category: no sheet', async () => {
    let gone = 0;
    let noMerchant = 0;
    let noCategory = 0;
    await openApp(async () => {
      await planned();
      const orphan = await savePayment({
        ...payment,
        category_id: await subscriptionsCategoryId(),
        merchant_key: 'OLD',
        name: 'Old',
        due: '2026-10-25',
      });
      await (await getDb()).run('UPDATE recurring_payments SET category_id = NULL WHERE id = ?', [orphan]);
      gone = orphan;
      noMerchant = await addManualTransaction({ amount_minor: 500, category_id: await subscriptionsCategoryId() });
      noCategory = await buy('KIOSK', 5, on(14, 9));
    });
    for (const which of [{ id: 999 }, { id: gone }, {}, { txId: noMerchant }, { txId: noCategory }]) {
      await act(() => openPayment(which));
      await waitFor(() => expect(screen.queryByText('Как часто')).toBeNull());
    }
  });

  test('6.7.17: «Другое…» — every N months (1–36); «Один раз» — one charge, no end; less than before — «В план октября −10 ₾»', async () => {
    let id = 0;
    await openApp(async () => {
      await planned();
      id = await savePayment({
        ...payment,
        category_id: await subscriptionsCategoryId(),
        merchant_key: 'NETFLIX',
        name: 'Netflix',
        due: '2026-10-25',
      });
    });
    await act(() => openPayment({ id }));
    expect(await screen.findByText('📺 Netflix')).toBeTruthy();
    await tap('Другое…');
    const months = await screen.findByPlaceholderText('Например, 2');
    await fireEvent.changeText(months, '0');
    await tap('Готово');
    expect(await screen.findByText(/Введите число месяцев, от 1 до 36/)).toBeTruthy();
    await fireEvent.changeText(months, '2');
    await tap('Готово');
    expect(await screen.findByRole('button', { name: 'раз в 2 месяца', selected: true })).toBeTruthy();
    // opened again: the number as it is
    await tap('раз в 2 месяца');
    expect(await screen.findByDisplayValue('2')).toBeTruthy();
    await tap('Отмена');
    await tap('Один раз');
    expect(await screen.findByText('Списание одно: после него в план больше не встанет.')).toBeTruthy();
    expect(screen.getByText('Дата списания')).toBeTruthy();
    expect(screen.queryByText('Дата окончания (необязательно)')).toBeNull();
    await tap('Каждый месяц');
    await fireEvent.changeText(screen.getByLabelText('Сумма'), '20');
    expect(await screen.findByText('В план октября −10 ₾')).toBeTruthy();
  });
});
