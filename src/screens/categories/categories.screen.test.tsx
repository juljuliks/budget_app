// 4: the categories — the list, creating and changing one, the sections, merging, deleting.
// covers: screens/category, features/category-kind, features/category-types, entities/category
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import notifee from '@notifee/react-native';
import SmsBackgroundTask from '@/native/SmsBackgroundTask';
import { navigationRef } from '@/shared/navigation/navigation';
import {
  longPress,
  openApp,
  rowOf,
  screen,
  tap,
  texts,
  toggleSwitch,
  backToTabs,
  back,
  openMenu,
} from '@tests/app/app';
import { base, category, ops } from '@tests/e2e/seeds';
import { setPlanAmount } from '@/db/plans';
import { getDb } from '@/db';

const q = async <T,>(sql: string, p: unknown[] = []) => (await getDb()).all<T>(sql, p as never);
const cat = async (name: string) =>
  (
    await q<{ id: number; deleted_at: number | null; emoji: string | null; type_id: number | null }>(
      'SELECT id, deleted_at, emoji, type_id FROM categories WHERE name = ?',
      [name],
    )
  )[0];

type Node = ReturnType<typeof screen.getByText>;
const fill = (n: Node) => StyleSheet.flatten(n.props.style)?.backgroundColor as string | undefined;
/** the color circles offered on a category's page (not "Авто", not "+") */
const swatches = () => screen.getAllByLabelText(/^Цвет \d+ из \d+$/);
const swatchColor = (n: Node) => fill(n.children[0] as Node);
/** the dot before a category's name in the list */
const dotOf = (name: string) => {
  const walk = (n: Node | string): string | undefined =>
    typeof n === 'string' ? undefined : (n.type === 'View' && fill(n)) || n.children.map(walk).find(Boolean);
  return walk(rowOf(name));
};

async function openCategories(seed = ops) {
  await openApp(seed);
  await openMenu('Категории');
  await screen.findByText('Разделы');
}

describe('4.1–4.2 the list; creating and changing a category', () => {
  beforeEach(() => openCategories());

  test('by section; "Разделы" on top', async () => {
    const all = texts();
    expect(all).toContain('Переводы');
    expect(all).toContain('Без раздела');
    expect(all).toContain('🛒 Продукты');
    expect(all.indexOf('Разделы')).toBeLessThan(all.indexOf('🛒 Продукты'));
  });

  test('search under "Разделы": a name, empty sections hidden, nothing found', async () => {
    await fireEvent.changeText(screen.getByPlaceholderText('Найти категорию'), 'одеж');
    expect(await screen.findByText('👕 Одежда')).toBeTruthy();
    expect(screen.queryByText('🛒 Продукты')).toBeNull();
    expect(screen.queryByText('🔁 Между своими картами')).toBeNull();
    await fireEvent.changeText(screen.getByPlaceholderText('Найти категорию'), 'ыыы');
    expect(await screen.findByText('Не найдено.')).toBeTruthy();
  });

  test('a new one: the name required, the preview, created at the end of the list', async () => {
    await tap('Новая категория');
    expect(await screen.findByText('Новая категория')).toBeTruthy();
    await tap('Создать');
    expect(await screen.findByText(/Введите название$/)).toBeTruthy();
    await fireEvent.changeText(screen.getByPlaceholderText('Например, Спорт'), 'Спорт');
    expect(screen.getByText('Будет выглядеть так: Спорт')).toBeTruthy();
    await tap('Выбрать эмодзи');
    await tap(/^⚽/);
    expect(await screen.findByText(/^Будет выглядеть так: ⚽️? Спорт$/)).toBeTruthy();
    await tap('Создать');
    expect(await screen.findByText(/^Категория «⚽️? Спорт» создана$/)).toBeTruthy();
    expect(await screen.findByText(/^⚽️? Спорт$/)).toBeTruthy();
    expect((await cat('Спорт')).emoji).toMatch(/^⚽/);
  });

  test('the same name in the same section: refused, any case', async () => {
    await tap('Новая категория');
    await fireEvent.changeText(await screen.findByPlaceholderText('Например, Спорт'), 'продукты');
    await tap('Создать');
    expect(await screen.findByText(/Такая категория уже есть$/)).toBeTruthy();
  });

  test('changing one: its operations, then the new name everywhere', async () => {
    await tap('🛒 Продукты');
    expect(await screen.findByText('61 операция · 384.00 ₾ ›')).toBeTruthy();
    expect(screen.getByText('Последние операции')).toBeTruthy();
    expect(screen.getByText('Показать все ›')).toBeTruthy();
    await fireEvent.changeText(screen.getByDisplayValue('Продукты'), 'Еда');
    await tap('Сохранить');
    expect(await screen.findByText('Категория «🛒 Еда» сохранена')).toBeTruthy();
    expect(await screen.findByText('🛒 Еда')).toBeTruthy();
    await backToTabs();
    expect((await screen.findAllByText(/^🛒 Еда · /)).length).toBeGreaterThan(0);
  });

  test('no emoji', async () => {
    await tap('🛒 Продукты');
    await tap('Убрать эмодзи');
    await tap('Сохранить');
    expect(await screen.findByText('Категория «Продукты» сохранена')).toBeTruthy();
    expect((await cat('Продукты')).emoji).toBeNull();
  });

  test('4.2.5: the color — the free ones offered, saved; "Авто" — none of its own (its section\'s shades)', async () => {
    await tap('🛒 Продукты');
    const offered = await waitFor(() => swatches().map(swatchColor));
    expect(offered.length).toBeGreaterThan(1);
    await tap(swatches()[1]);
    await tap('Сохранить');
    await screen.findByText('Категория «🛒 Продукты» сохранена');
    expect((await q<{ color: string }>("SELECT color FROM categories WHERE name = 'Продукты'"))[0].color).toBe(
      offered[1],
    );
    expect(dotOf('🛒 Продукты')).toBe(offered[1]);
    // another category: the one taken by Продукты isn't offered
    await tap('👕 Одежда');
    await waitFor(() => expect(swatches().map(swatchColor)).not.toContain(offered[1]));
    // "Авто": no color of its own — the shades of its section
    await tap(swatches()[0]);
    await tap('Сохранить');
    await screen.findByText('Категория «👕 Одежда» сохранена');
    await tap('👕 Одежда');
    await waitFor(() => expect(swatches().some((n) => n.props.accessibilityState?.selected)).toBe(true));
    await tap('Цвет автоматически');
    expect(screen.getByLabelText('Цвет автоматически').props.accessibilityState).toMatchObject({ selected: true });
    expect(swatches().some((n) => n.props.accessibilityState?.selected)).toBe(false);
    await tap('Сохранить');
    await screen.findByText('Категория «👕 Одежда» сохранена');
    expect(
      (await q<{ color: string | null }>("SELECT color FROM categories WHERE name = 'Одежда'"))[0].color,
    ).toBeNull();
  });

  test("4.2.5a: «Свой цвет» — the picker's color among the swatches, picked; «Новый раздел» made on its page — picked; saved", async () => {
    await tap('👕 Одежда');
    await tap('Свой цвет');
    await tap('Выбрать');
    // not one of those offered: first among them, picked
    await waitFor(() => expect(swatches()[0].props.accessibilityState).toMatchObject({ selected: true }));
    const own = swatchColor(swatches()[0]);
    await tap('Новый раздел');
    await fireEvent.changeText(await screen.findByPlaceholderText('Например, Хобби'), 'Гардероб');
    await tap('Создать');
    expect(await screen.findByText('Раздел «Гардероб» создан')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Гардероб', selected: true })).toBeTruthy());
    await tap('Сохранить');
    await screen.findByText(/^Категория «.*Одежда» сохранена$/);
    expect(
      await q(
        "SELECT c.color, t.name FROM categories c JOIN category_types t ON t.id = c.type_id WHERE c.name = 'Одежда'",
      ),
    ).toEqual([{ color: own, name: 'Гардероб' }]);
  });

  test('4.2.11 "Показать операции": the operations of it; back returns here', async () => {
    await tap('👕 Одежда');
    await tap(/^\d+ операци.* ›$/);
    expect(await screen.findByText('Категория · 1')).toBeTruthy();
    expect(screen.getByText('Возврат · ZARA')).toBeTruthy();
    expect(screen.queryByText('SPAR')).toBeNull();
    await tap('Назад');
    // its page again, over the categories
    expect(await screen.findByDisplayValue('Одежда')).toBeTruthy();
    await back();
    expect(await screen.findByText('Разделы')).toBeTruthy();
  });

  test('"Подписки": a system one — what it is for, its name stays, can\'t be deleted; no switches (subscriptions only there)', async () => {
    await tap('📺 Подписки');
    expect(await screen.findByText(/^Системная категория: подписки/)).toBeTruthy();
    expect(screen.getByDisplayValue('Подписки').props.editable).toBe(false);
    expect(screen.queryByText('Удалить категорию')).toBeNull();
    expect(screen.queryByLabelText('Подписки')).toBeNull();
    expect(screen.queryByText('Импульсивные покупки')).toBeNull();
  });

  test('"Пополнение счёта": a system one too — what it is for, can\'t be deleted', async () => {
    await tap('💳 Пополнение счёта');
    expect(await screen.findByText(/^Системная категория: сюда попадают все пополнения карты/)).toBeTruthy();
    // no "Подписки" for a system one
    expect(screen.queryByLabelText('Подписки')).toBeNull();
    expect(screen.getByDisplayValue('Пополнение счёта').props.editable).toBe(false);
    expect(screen.queryByText('Удалить категорию')).toBeNull();
  });

  test('4.2.13: «В плане» in the creation sheet: the kind is saved right after; «Не выбрано» — none', async () => {
    await tap('Новая категория');
    expect(await screen.findByText('В плане')).toBeTruthy();
    expect(screen.getByText('Каждый месяц')).toBeTruthy();
    expect(screen.getByRole('radio', { name: /Не выбрано/, checked: true })).toBeTruthy();
    await tap('Копилка');
    await fireEvent.changeText(screen.getByPlaceholderText('Например, Спорт'), 'Новые горы');
    await tap('Создать');
    expect(await screen.findByText(/^Категория «Новые горы» создана$/)).toBeTruthy();
    await tap('Новые горы');
    expect(await screen.findByText('Копилка')).toBeTruthy();
    // plan_kind saved to DB: Копилка selected (no «Настроить» — it shows only on a kind change)
    const row = await (
      await getDb()
    ).get<{ plan_kind: string }>('SELECT plan_kind FROM categories WHERE name = ?', ['Новые горы']);
    expect(row?.plan_kind).toBe('fund');
  });
});

test('4.3: deleting a section: its categories stay without one', async () => {
  await openCategories(async () => {
    await ops();
    const db = await getDb();
    const { lastInsertRowid: t } = await db.run("INSERT INTO category_types (name, sort_order) VALUES ('Хобби', 5)");
    await db.run("UPDATE categories SET type_id = ? WHERE name IN ('Развлечения', 'Путешествия')", [t]);
  });
  expect(screen.getByText('Хобби')).toBeTruthy();
  await tap('Разделы');
  await tap('Удалить: Хобби');
  expect(await screen.findByText('Удалить раздел «Хобби»?')).toBeTruthy();
  expect(screen.getByText('2 категории останутся без раздела.')).toBeTruthy();
  await tap('Удалить');
  expect(await screen.findByText('Раздел «Хобби» удалён')).toBeTruthy();
  expect((await cat('Развлечения')).type_id).toBeNull();
});

test("4.3.6: a section's palette — its categories without a color of their own take its shades; one with its own keeps it", async () => {
  await openCategories(async () => {
    await ops();
    const db = await getDb();
    const { lastInsertRowid: t } = await db.run("INSERT INTO category_types (name, sort_order) VALUES ('Хобби', 5)");
    await db.run("UPDATE categories SET type_id = ? WHERE name IN ('Развлечения', 'Путешествия')", [t]);
    await db.run("UPDATE categories SET color = '#123456' WHERE name = 'Путешествия'");
  });
  const before = dotOf('🎮 Развлечения');
  expect(dotOf('✈️ Путешествия')).toBe('#123456');
  await tap('Разделы');
  await tap('Хобби');
  const other = await waitFor(() => {
    const free = screen.getAllByLabelText(/^Палитра /).find((n) => !n.props.accessibilityState?.selected);
    if (!free) throw new Error('no other palette');
    return free;
  });
  await tap(other);
  await tap('Сохранить');
  await waitFor(() => expect(dotOf('🎮 Развлечения')).not.toBe(before));
  expect(dotOf('✈️ Путешествия')).toBe('#123456');
});

describe('4.3 the sections', () => {
  beforeEach(async () => {
    await openCategories();
    await tap('Разделы');
    await screen.findByText('Эти категории предлагаются для переводов');
  });

  test('a new one; its name taken', async () => {
    await tap('Новый раздел');
    await fireEvent.changeText(await screen.findByPlaceholderText('Например, Хобби'), 'Хобби');
    await tap('Создать');
    expect(await screen.findByText('Раздел «Хобби» создан')).toBeTruthy();
    // the first one's sheet gone (sliding away it still has its field)
    await waitFor(() => expect(screen.queryByPlaceholderText('Например, Хобби')).toBeNull());
    await tap('Новый раздел');
    await fireEvent.changeText(await screen.findByPlaceholderText('Например, Хобби'), 'хобби');
    await tap('Создать');
    expect(await screen.findByText(/Такой раздел уже есть/)).toBeTruthy();
  });

  test('"Переводы" can\'t be deleted', async () => {
    await tap('Удалить: Переводы');
    expect(await screen.findByText('Системный раздел')).toBeTruthy();
    expect(
      screen.getByText(
        '«Переводы» нельзя удалить: из него приложение предлагает категории для переводов. Переименовать можно.',
      ),
    ).toBeTruthy();
  });
});

describe('4.4 merging', () => {
  beforeEach(() => openCategories(base));

  test('picking: a long press, a system one not, "Объединить" from two', async () => {
    // «＋» (a new category) at the bottom, none in the header; gone while picking
    expect(screen.getByLabelText('Новая категория')).toBeTruthy();
    expect(screen.queryByText('Создать')).toBeNull();
    await longPress('👕 Одежда');
    expect(await screen.findByText('Выбрано: 1')).toBeTruthy();
    expect(screen.queryByLabelText('Новая категория')).toBeNull();
    expect(screen.queryByText('Объединить (1)')).toBeNull();
    await tap('💳 Пополнение счёта');
    expect(screen.getByText('Выбрано: 1')).toBeTruthy();
    await tap('💻 Техника');
    expect(await screen.findByText('Объединить (2)')).toBeTruthy();
    await tap('Отмена');
    expect(await screen.findByText('Разделы')).toBeTruthy();
  });

  test('two into one: the name, the history and the plans together', async () => {
    await longPress('🛍️ Покупки');
    await tap('👕 Одежда');
    await tap('Объединить (2)');
    expect(await screen.findByText('Объединить 2 категории')).toBeTruthy();
    expect(screen.getByDisplayValue('Покупки & Одежда')).toBeTruthy();
    await tap('Объединить');
    expect(await screen.findByText('Категории объединены в «Покупки & Одежда»')).toBeTruthy();
    const merged = await cat('Покупки & Одежда');
    expect(await cat('Одежда')).toBeUndefined();
    expect(
      (
        await q<{ n: number }>(
          "SELECT count(*) AS n FROM transactions WHERE merchant_key IN ('ZARA', 'HM', 'APPLE', 'WOLT') AND category_id = ?",
          [merged.id],
        )
      )[0].n,
    ).toBe(6);
    expect((await q<{ c: number }>("SELECT category_id AS c FROM merchant_rules WHERE pattern = 'ZARA'"))[0].c).toBe(
      merged.id,
    );
  });

  test('a name taken in that section: refused', async () => {
    await longPress('🛍️ Покупки');
    await tap('👕 Одежда');
    await tap('Объединить (2)');
    await fireEvent.changeText(await screen.findByDisplayValue('Покупки & Одежда'), 'Продукты');
    await tap('Объединить');
    expect(await screen.findByText(/Категория «Продукты» в этом разделе уже есть$/)).toBeTruthy();
  });
});

describe('4.5 deleting', () => {
  beforeEach(() => openCategories(base));

  test("no operations this month: what stays, then it's gone", async () => {
    await tap('📦 Пустая');
    await tap('Удалить категорию');
    expect(await screen.findByText('Удалить категорию «📦 Пустая»?')).toBeTruthy();
    expect(
      screen.getByText(
        /^В этом месяце операций в ней нет\. 1 операция на 40\.00 ₾ прошлых месяцев останется в «📦 Пустая» — история и отчёты не изменятся\. Мерчант OLDSHOP останется без категории\.$/,
      ),
    ).toBeTruthy();
    await tap('Удалить');
    expect(await screen.findByText('Категория «📦 Пустая» удалена')).toBeTruthy();
    expect((await cat('Пустая')).deleted_at).not.toBeNull();
    await waitFor(() => expect(screen.queryByText('📦 Пустая')).toBeNull());
  });

  test('one operation this month: no sorting out', async () => {
    await tap('🛒 Продукты');
    await tap('Удалить категорию');
    expect(
      await screen.findByText(
        /^В этом месяце в «🛒 Продукты» 1 операция на 25\.00 ₾\. Перед удалением её нужно перенести в другую категорию\.$/,
      ),
    ).toBeTruthy();
    expect(screen.getByText('Перенести в другую категорию')).toBeTruthy();
    expect(screen.queryByText('Разложить по разным категориям')).toBeNull();
  });

  test('all to none: they stay without a category; the merchants lose it', async () => {
    await tap('🛍️ Покупки');
    await tap('Удалить категорию');
    expect(await screen.findByText(/перенести — в одну категорию или разложить по нескольким\.$/)).toBeTruthy();
    await tap('Перенести всё в одну категорию');
    expect(await screen.findByText('Куда перенести 4 операции')).toBeTruthy();
    await tap('⚪️ Без категории');
    await tap('Сохранить');
    expect(await screen.findByText('Удалить «🛍️ Покупки»?')).toBeTruthy();
    expect(screen.getByText(/^• 4 операции на 360\.00 ₾ этого месяца останутся без категории\./)).toBeTruthy();
    expect(screen.getByText(/новые операции придётся размечать вручную/)).toBeTruthy();
    expect(screen.getByText(/• План «🛍️ Покупки» на этот месяц удалится\.$/)).toBeTruthy();
    await tap('Удалить');
    expect(await screen.findByText('Категория «🛍️ Покупки» удалена')).toBeTruthy();
    expect(
      (await q<{ n: number }>("SELECT count(*) AS n FROM merchant_rules WHERE pattern IN ('ZARA', 'HM', 'APPLE')"))[0]
        .n,
    ).toBe(0);
  });

  describe('sorting out', () => {
    async function start() {
      await tap('🛍️ Покупки');
      await tap('Удалить категорию');
      await tap('Разложить по разным категориям');
      expect(await screen.findByText(/^Удаление «🛍️ Покупки»: осталось 4 операции на 360\.00 ₾$/)).toBeTruthy();
    }
    test('locked to the category and this month: no category filter, no deleting, dates within the month', async () => {
      await start();
      expect(screen.getByText('По мерчантам')).toBeTruthy();
      expect(screen.queryByText('Применено фильтров: 2')).toBeNull();
      await tap('ZARA');
      expect(screen.getByText('Категория (1)')).toBeTruthy();
      expect(screen.queryByText('Удалить (1)')).toBeNull();
      // the selection's "Отмена" isn't there: the banner's "Отменить" leaves
      await waitFor(() => expect(screen.queryByText('Отмена')).toBeNull());
    });
    test('any way out asks: the tab bar, the gear', async () => {
      await start();
      await tap('Статистика');
      expect(await screen.findByText('Прервать удаление «🛍️ Покупки»?')).toBeTruthy();
      await tap('Продолжить');
      expect(screen.getByText(/^Удаление «🛍️ Покупки»/)).toBeTruthy();
      await openMenu('Настройки');
      expect(await screen.findByText('Прервать удаление «🛍️ Покупки»?')).toBeTruthy();
      await tap('Прервать');
      expect(await screen.findByText('Валюта')).toBeTruthy();
      expect((await cat('Покупки')).deleted_at).toBeNull();
    });
  });
});

test('4.4.2: merging categories planned differently: how to plan the merged one', async () => {
  await openCategories(async () => {
    await base();
    await setPlanAmount('2026-10', await category('Одежда', '👕'), 20000, 'fixed', 'GEL', 'month');
  });
  await longPress('🛍️ Покупки');
  await tap('👕 Одежда');
  await tap('Объединить (2)');
  expect(await screen.findByText('Суммы складываются: 700 ₾')).toBeTruthy();
  expect(screen.getByText('Категории запланированы по-разному — как планировать объединённую:')).toBeTruthy();
  expect(screen.getByText('Лимит · каждый день')).toBeTruthy();
  expect(screen.getByText('как «Покупки»')).toBeTruthy();
  expect(screen.getByText('как «Одежда»')).toBeTruthy();
  await tap('Разовый платёж');
  await tap('Объединить');
  expect(await screen.findByText('Категории объединены в «Покупки & Одежда»')).toBeTruthy();
  expect(
    await q(
      "SELECT p.limit_minor AS a, p.kind FROM plan_items p JOIN categories c ON c.id = p.category_id WHERE c.name = 'Покупки & Одежда' AND p.ym = '2026-10'",
    ),
  ).toEqual([{ a: 70000, kind: 'fixed' }]);
});

test("4.4.3: merchants of different categories — merged in their lists; all of a merchant's merged: it asks no more", async () => {
  await openCategories(async () => {
    await base();
    const db = await getDb();
    const id = async (name: string) =>
      (await db.get<{ id: number }>('SELECT id FROM categories WHERE name = ?', [name]))!.id;
    // DELIVERY: "Покупки" or "Одежда"; MARKETX: "Одежда" or "Техника"
    await db.run("INSERT INTO mixed_merchants (merchant_key, created_at) VALUES ('DELIVERY', 0), ('MARKETX', 0)");
    for (const [k, c] of [
      ['DELIVERY', 'Покупки'],
      ['DELIVERY', 'Одежда'],
      ['MARKETX', 'Одежда'],
      ['MARKETX', 'Техника'],
    ]) {
      await db.run('INSERT INTO merchant_categories (merchant_key, category_id) VALUES (?, ?)', [k, await id(c)]);
    }
  });
  await longPress('🛍️ Покупки');
  await tap('👕 Одежда');
  await tap('Объединить (2)');
  await tap('Объединить');
  expect(await screen.findByText('Категории объединены в «Покупки & Одежда»')).toBeTruthy();
  const merged = (await cat('Покупки & Одежда')).id;
  const display = notifee.displayNotification as jest.Mock;
  display.mockClear();
  const sms = async (merchant: string) =>
    await act(() =>
      SmsBackgroundTask({
        sender: 'TBC',
        body: `12.00GEL\n(*1234)\n${merchant}\n15/10/2026 11:30`,
        timestamp: Date.now(),
      }),
    );

  // DELIVERY: nothing to pick from — straight into the merged one, no question
  await sms('DELIVERY');
  expect(
    (await q<{ c: number }>("SELECT category_id AS c FROM transactions WHERE merchant_key = 'DELIVERY'"))[0].c,
  ).toBe(merged);
  // no "Покупка — 12.00 ₾" with the categories to pick (its limit's warning may come)
  const asks = () => display.mock.calls.filter(([x]) => String(x.id).startsWith('tx_')).map(([x]) => x);
  expect(asks()).toEqual([]);
  // MARKETX: still two — the operation gets the primary one, and the notification still asks, both on the buttons
  await sms('MARKETX');
  const primary = (
    await q<{ c: number }>(
      "SELECT category_id AS c FROM merchant_categories WHERE merchant_key = 'MARKETX' ORDER BY position, category_id LIMIT 1",
    )
  )[0].c;
  expect(
    (await q<{ c: number | null }>("SELECT category_id AS c FROM transactions WHERE merchant_key = 'MARKETX'"))[0].c,
  ).toBe(primary);
  await waitFor(() => expect(asks()).toHaveLength(1));
  const [n] = asks();
  expect(
    n.android.actions
      .map((a: { title: string }) => a.title)
      .slice(0, 2)
      .sort(),
  ).toEqual(['💻 Техника', '🛍️ Покупки & Одежда'].sort());
});

test('4.5.9: a deleted category in the history — its past spending in the stats, «(удалена)» in the filter, not carried into the next plan', async () => {
  await openCategories(async () => {
    await base();
    const { currentYm } = require('@/db/plans');
    await setPlanAmount(currentYm(), (await cat('Пустая')).id, 10000);
  });
  await tap('📦 Пустая');
  await tap('Удалить категорию');
  await tap('Удалить');
  expect(await screen.findByText('Категория «📦 Пустая» удалена')).toBeTruthy();
  await backToTabs();
  // OLDSHOP's of two months ago stays in it
  await tap('#filter-category');
  expect(await screen.findByText('📦 Пустая (удалена)')).toBeTruthy();
  await tap('Закрыть');
  await tap('Статистика');
  await tap('Предыдущий месяц');
  await tap('Предыдущий месяц');
  const stats = () => within(screen.getByTestId('month-stats'));
  await screen.findByText('Август 2026');
  await waitFor(() => expect(stats().getAllByText('📦 Пустая').length).toBeGreaterThan(0));
  expect(stats().getByText('40 ₾')).toBeTruthy();
  // the plan goes on into the next month without it
  for (let i = 0; i < 3; i++) await tap('Следующий месяц');
  await screen.findByText('Ноябрь 2026');
  await waitFor(() => expect(stats().getAllByText('🛍️ Покупки').length).toBeGreaterThan(0));
  expect(stats().queryByText('📦 Пустая')).toBeNull();
});
