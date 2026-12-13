// 3.4: round trips on a merchant's page — a change made through the interface and undone by hand (not «Отменить») leaves
// the database as it was: its category and the operations that follow it; of different categories — their order, their list.
// Seed: `ops` (ZARA follows «👕 Одежда»: its 2 purchases and the refund by its rule; SPAR — «🛒 Продукты») plus GLOVO of
// different categories («☕️ Кафе и рестораны» the primary one, «🛒 Продукты»), its one operation without a category.
// covers: screens/merchant, features/merchant-card
import { fireEvent, waitFor, within } from '@testing-library/react-native';
import { longPress, openApp, rowOf, screen, tap, openMenu } from '@tests/app/app';
import { dbState } from '@tests/app/dbState';
import { ops } from '@tests/e2e/seeds';
import { getDb } from '@/db';

beforeEach(async () => {
  await openApp(async () => {
    await ops();
    const db = await getDb();
    await db.run("INSERT INTO mixed_merchants (merchant_key, created_at) VALUES ('GLOVO', 0)");
    await db.run(`INSERT INTO merchant_categories (merchant_key, category_id, position)
      SELECT 'GLOVO', id, CASE name WHEN 'Кафе и рестораны' THEN 0 ELSE 1 END FROM categories WHERE name IN ('Кафе и рестораны', 'Продукты')`);
  });
  await openMenu('Мерчанты');
  await screen.findByPlaceholderText('Найти мерчанта');
});

/** A merchant's page, loaded. */
async function openMerchant(name: string) {
  await tap(name);
  await screen.findByText('Удалить мерчанта');
}

/** «Сменить» → one category. */
async function changeTo(label: string) {
  await tap('Сменить');
  await tap(label);
}

// a rule written anew gets a new id (INSERT OR REPLACE): which rule, not its number, is the merchant's data
const RULE_ID = ['merchant_rules.id'];

describe('3.4 round trips', () => {
  test('3.4.1: its category A → B → A, the past operations with it — as it was (their category_source too)', async () => {
    const before = await dbState({ ignore: RULE_ID });
    await openMerchant('ZARA');
    await changeTo('☕️ Кафе и рестораны');
    await tap('Сохранить');
    expect(await screen.findByText('Категория «☕️ Кафе и рестораны» для «ZARA»')).toBeTruthy();
    await tap('☕️ Кафе и рестораны');
    expect(await screen.findByText('Категория «☕️ Кафе и рестораны» назначена мерчанту «ZARA»')).toBeTruthy();
    await openMerchant('ZARA');
    await changeTo('👕 Одежда');
    await tap('Сохранить');
    expect(await screen.findByText('Категория «👕 Одежда» для «ZARA»')).toBeTruthy();
    await tap('👕 Одежда');
    expect(await screen.findByText('Категория «👕 Одежда» назначена мерчанту «ZARA»')).toBeTruthy();
    expect(await dbState({ ignore: RULE_ID })).toEqual(before);
  });

  test('3.4.2: its category → «Без категории» → back, the past operations with it — as it was', async () => {
    const before = await dbState({ ignore: RULE_ID });
    await openMerchant('SPAR');
    await changeTo('⚪️ Без категории');
    await tap('Сохранить');
    expect(await screen.findByText('Без категории для «SPAR»')).toBeTruthy();
    await tap('⚪️ Без категории');
    expect(await screen.findByText('Новые операции «SPAR» будут приходить без категории')).toBeTruthy();
    await openMerchant('SPAR');
    // its first category again: no question
    await changeTo('🛒 Продукты');
    await tap('Сохранить');
    expect(await screen.findByText('Категория «🛒 Продукты» назначена мерчанту «SPAR»')).toBeTruthy();
    expect(await dbState({ ignore: RULE_ID })).toEqual(before);
  });

  test('3.4.3: the primary category swapped and back — as it was', async () => {
    const before = await dbState();
    const up = async (label: string) => {
      await openMerchant('GLOVO');
      await longPress(label);
      await screen.findByText('Перетащите. Первая — основная категория.');
      await fireEvent(rowOf(label), 'responderRelease', { nativeEvent: {} }, { dy: -60 });
      await tap('Готово');
      await tap('Сохранить');
      await tap('Продолжить');
      expect(await screen.findByText('«GLOVO»: разные категории')).toBeTruthy();
    };
    await up('🛒 Продукты');
    await up('☕️ Кафе и рестораны');
    expect(await dbState()).toEqual(before);
  });

  test('3.4.4: a category added to its list and taken off — as it was', async () => {
    const before = await dbState();
    await openMerchant('GLOVO');
    await tap('Добавить');
    await tap('👕 Одежда');
    await tap('Сохранить');
    await tap('Продолжить');
    expect(await screen.findByText('«GLOVO»: разные категории')).toBeTruthy();
    await openMerchant('GLOVO');
    await tap(within(rowOf('👕 Одежда')).getByLabelText('Удалить: 👕 Одежда'));
    await tap('Сохранить');
    await tap('Продолжить');
    expect(await screen.findByText('«GLOVO»: разные категории')).toBeTruthy();
    expect(await dbState()).toEqual(before);
  });

  test('3.4.5: «Разные категории» on (👕 Одежда, 🛒 Продукты), then one category 👕 Одежда again — as it was, its operations follow it', async () => {
    const before = await dbState({ ignore: RULE_ID });
    await openMerchant('ZARA');
    await tap('Сменить');
    await longPress('👕 Одежда');
    await tap('🛒 Продукты');
    await tap('Готово');
    await tap('Сохранить');
    await tap('Продолжить');
    expect(await screen.findByText('«ZARA»: разные категории')).toBeTruthy();
    await openMerchant('ZARA');
    await tap(within(rowOf('🛒 Продукты')).getByLabelText('Удалить: 🛒 Продукты'));
    await tap('Сохранить');
    expect(
      await screen.findByText('Новые операции мерчанта будут получать её автоматически. Разные категории выключатся.'),
    ).toBeTruthy();
    await tap('Продолжить');
    await waitFor(async () =>
      expect(await (await getDb()).all('SELECT 1 FROM mixed_merchants WHERE merchant_key = ?', ['ZARA'])).toEqual([]),
    );
    expect(await dbState({ ignore: RULE_ID })).toEqual(before);
  });
});
