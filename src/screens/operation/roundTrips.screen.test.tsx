// 2.8: there and back by hand — an action on an operation's page (or on several selected in the list) and the action
// that undoes it leave the database as it was (`dbState`), not «Отменить» in the toast (that has its own tests).
// Seed `ops`: SPAR (30 ₾, 🛒 Продукты by the merchant's rule), WOLT (45 ₾, ☕️ Кафе picked by hand, no rule), ZARA (two
// purchases and a refund, 👕 Одежда by the rule), SALARY (a deposit, «Пополнение счёта»).
// covers: screens/operations
import { fireEvent, waitFor } from '@testing-library/react-native';
import { longPress, openApp, screen, tap } from '@tests/app/app';
import { dbState } from '@tests/app/dbState';
import { at, buy, category, ops } from '@tests/e2e/seeds';
import { getDb } from '@/db';
import { splitTransaction } from '@/db/parts';
import { setCategoryImpulse } from '@/db/impulse';

const idOf = async (merchant: string) =>
  (await (
    await getDb()
  ).get<{ id: number }>("SELECT id FROM transactions WHERE raw_merchant = ? AND kind = 'purchase'", [merchant]))!.id;
const parts = async () => (await getDb()).all('SELECT * FROM transaction_parts');

/** On the operation's page: its amount set to `to` (from `from`). */
async function setAmount(from: string, to: string) {
  await tap('Изменить сумму');
  await fireEvent.changeText(await screen.findByDisplayValue(from), to);
  await tap('Сохранить');
  await screen.findByText(`−${Number(to).toFixed(2)} ₾`);
}

/** WOLT (45 ₾, ☕️ Кафе by hand) split: 12 ₾ of it in 👕 Одежда */
async function splitWolt() {
  await tap('WOLT');
  await tap('#tx-category');
  await longPress('👕 Одежда');
  await tap('☕️ Кафе и рестораны');
  await tap('Готово');
  await fireEvent.changeText(await screen.findByLabelText('Сумма: 👕 Одежда'), '12');
  await tap('Сохранить');
  expect(await screen.findByText('Разделена · 2 категории')).toBeTruthy();
}

describe('2.8 there and back', () => {
  test("2.8.3: the category «Для мерчанта» to 🛒 Продукты and back to 👕 Одежда «Для мерчанта» — the merchant's operations and rule as before", async () => {
    await openApp(ops);
    // the rule is written anew (INSERT OR REPLACE): another id, the same merchant and category
    const ignore = ['merchant_rules.id'];
    const before = await dbState({ ignore });
    // the older purchase of ZARA
    await tap('ZARA');
    await tap('#tx-category');
    await tap('🛒 Продукты');
    await tap('Для мерчанта');
    expect(await screen.findByText('Категория «🛒 Продукты» назначена мерчанту «ZARA»')).toBeTruthy();
    await tap('#tx-category');
    await tap('👕 Одежда');
    await tap('Для мерчанта');
    expect(await screen.findByText('Категория «👕 Одежда» назначена мерчанту «ZARA»')).toBeTruthy();
    expect(await dbState({ ignore })).toEqual(before);
  });

  test('2.8.4: the amount 30 → 50 → 30', async () => {
    await openApp(ops);
    const before = await dbState();
    await tap('SPAR');
    await setAmount('30', '50');
    await setAmount('50', '30');
    await waitFor(async () => expect(await dbState()).toEqual(before));
  });

  test("2.8.4: a split operation's amount 30 → 50 → 30 — its parts as they were", async () => {
    await openApp(async () => {
      await ops();
      await splitTransaction(await idOf('SPAR'), await category('Продукты', '🛒'), [
        { category_id: await category('Одежда', '👕'), amount_minor: 1200 },
      ]);
    });
    const before = await dbState();
    expect(await parts()).toHaveLength(1);
    await tap('SPAR');
    await setAmount('30', '50');
    await setAmount('50', '30');
    await waitFor(async () => expect(await dbState()).toEqual(before));
  });

  test('2.8.5: a hand-picked operation split and «Убрать разделение» (confirmed) — as before', async () => {
    await openApp(ops);
    const before = await dbState();
    await splitWolt();
    await tap('Убрать разделение');
    await tap('Убрать');
    expect(await screen.findByTestId('tx-category')).toBeTruthy();
    await waitFor(async () => expect(await parts()).toEqual([]));
    expect(await dbState()).toEqual(before);
  });

  test("2.8.6: «Сменить тип» a refund → «Пополнение» → «Возврат» — back in the merchant's category, following it", async () => {
    await openApp(ops);
    const before = await dbState();
    await tap('Возврат · ZARA');
    await tap('Сменить тип');
    await tap('Пополнение');
    expect(await screen.findByText('Теперь это пополнение')).toBeTruthy();
    await tap('Сменить тип');
    await tap('Возврат');
    expect(await screen.findByText('Теперь это возврат')).toBeTruthy();
    expect(await dbState()).toEqual(before);
  });

  test('2.8.7: a note added and removed', async () => {
    await openApp(ops);
    const before = await dbState();
    await tap('SPAR');
    await tap('＋ Добавить описание');
    await fireEvent.changeText(await screen.findByPlaceholderText('Например, подарок маме'), 'к празднику');
    await tap('Сохранить');
    expect(await screen.findByText('к празднику')).toBeTruthy();
    await tap('Изменить описание');
    await fireEvent.changeText(screen.getByDisplayValue('к празднику'), '');
    await tap('Сохранить');
    expect(await screen.findByText('Описание удалено')).toBeTruthy();
    expect(await dbState()).toEqual(before);
  });

  test('2.8.7: «Импульсивная» with a mood, then taken back; «Обдуманная» and taken back', async () => {
    await openApp(async () => {
      await ops();
      await setCategoryImpulse(await category('Продукты', '🛒'), true);
    });
    const before = await dbState();
    const answer = async () =>
      (await getDb()).get("SELECT impulse, mood FROM transactions WHERE raw_merchant = 'SPAR'");
    await tap('SPAR');
    await tap('Импульсивная');
    await tap('🥱');
    await waitFor(async () => expect(await answer()).toEqual({ impulse: 1, mood: 'bored' }));
    await tap('🥱');
    await waitFor(async () => expect(await answer()).toEqual({ impulse: 1, mood: null }));
    await tap('Импульсивная');
    await waitFor(async () => expect(await answer()).toEqual({ impulse: null, mood: null }));
    await tap('Обдуманная');
    await waitFor(async () => expect(await answer()).toEqual({ impulse: 0, mood: null }));
    await tap('Обдуманная');
    await waitFor(async () => expect(await dbState()).toEqual(before));
  });

  test('2.8.8: selected hand-picked operations given 👕 Одежда «Только для выбранных», then each its own back', async () => {
    // hand-picked against their merchants' rules: SPAR (rule 🛒 Продукты) in ☕️ Кафе, ZARA (rule 👕 Одежда) in 🛒 Продукты
    await openApp(async () => {
      await ops();
      await buy('SPAR', 17, at(2, 10), await category('Кафе и рестораны', '☕️'));
      await buy('ZARA', 19, at(2, 11), await category('Продукты', '🛒'));
    });
    // the long press's hint seen: not the user's data
    const before = await dbState({ ignore: ['app_settings:select_used'] });
    await longPress(/^−17\.00\s₾$/);
    await tap(/^−19\.00\s₾$/);
    await tap('Категория (2)');
    await tap('👕 Одежда');
    await tap('Только для выбранных (2)');
    expect(await screen.findByText(/^Категория «👕 Одежда» назначена: 2 операции/)).toBeTruthy();
    await longPress(/^−17\.00\s₾$/);
    await tap('Категория (1)');
    await tap('☕️ Кафе и рестораны');
    await tap('Только для выбранных (1)');
    expect(await screen.findByText(/^Категория «☕️ Кафе и рестораны» назначена: 1 операция/)).toBeTruthy();
    await longPress(/^−19\.00\s₾$/);
    await tap('Категория (1)');
    await tap('🛒 Продукты');
    await tap('Только для выбранных (1)');
    expect(await screen.findByText(/^Категория «🛒 Продукты» назначена: 1 операция/)).toBeTruthy();
    expect(await dbState({ ignore: ['app_settings:select_used'] })).toEqual(before);
  });

  test("2.8.9: an operation following its merchant given another category by hand, then the merchant's — follows it again", async () => {
    await openApp(ops);
    const before = await dbState();
    await tap('SPAR');
    await tap('#tx-category');
    await tap('☕️ Кафе и рестораны');
    await tap('Только для этой операции');
    await waitFor(async () => expect(await dbState()).not.toEqual(before));
    // «Без категории» on the way: the same
    await tap('#tx-category');
    await tap('⚪️ Без категории');
    await tap('#tx-category');
    await tap('🛒 Продукты');
    await waitFor(async () => expect(await dbState()).toEqual(before));
  });

  test('2.8.10: an operation following its merchant split and «Убрать разделение» — follows it again', async () => {
    await openApp(ops);
    const before = await dbState();
    await tap('SPAR');
    await tap('#tx-category');
    await longPress('👕 Одежда');
    await tap('🛒 Продукты');
    await tap('Готово');
    await fireEvent.changeText(await screen.findByLabelText('Сумма: 👕 Одежда'), '12');
    await tap('Сохранить');
    expect(await screen.findByText('Разделена · 2 категории')).toBeTruthy();
    await tap('Убрать разделение');
    await tap('Убрать');
    await waitFor(async () => expect(await parts()).toEqual([]));
    expect(await dbState()).toEqual(before);
  });

  test("2.8.11: selected, following their merchant, given another category «Только для выбранных», then the merchant's — follow it again", async () => {
    await openApp(ops);
    const before = await dbState({ ignore: ['app_settings:select_used'] });
    await longPress('SPAR');
    await tap('Категория (1)');
    await tap('☕️ Кафе и рестораны');
    await tap('Только для выбранных (1)');
    expect(await screen.findByText(/^Категория «☕️ Кафе и рестораны» назначена: 1 операция/)).toBeTruthy();
    await longPress('SPAR');
    await tap('Категория (1)');
    await tap('🛒 Продукты');
    expect(await screen.findByText(/^Категория «🛒 Продукты» назначена: 1 операция/)).toBeTruthy();
    expect(await dbState({ ignore: ['app_settings:select_used'] })).toEqual(before);
  });

  test('2.8.12: «Сменить тип» a deposit → «Возврат» → «Пополнение» — in «Пополнение счёта» as the bank sent it', async () => {
    await openApp(ops);
    const before = await dbState();
    await tap('Пополнение · SALARY');
    await tap('Сменить тип');
    await tap('Возврат');
    expect(await screen.findByText('Теперь это возврат')).toBeTruthy();
    await tap('Сменить тип');
    await tap('Пополнение');
    expect(await screen.findByText('Теперь это пополнение')).toBeTruthy();
    expect(await dbState()).toEqual(before);
  });
});
