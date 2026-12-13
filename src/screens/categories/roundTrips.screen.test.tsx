// 4.6: round trips on the categories — a change made through the interface and undone by hand (not «Отменить») leaves
// the database as it was: a category's name, emoji, section, color; a section's name (its palette as it was).
// Seed: `ops` plus two sections: «Хобби» (Развлечения, Путешествия; no palette of its own — the shades by its place) and
// «Отдых» (empty; its palette picked, orange).
// covers: screens/category, features/category-types, entities/category
import { fireEvent, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { openApp, screen, tap, openMenu } from '@tests/app/app';
import { dbState } from '@tests/app/dbState';
import { ops } from '@tests/e2e/seeds';
import { getDb } from '@/db';

type Node = ReturnType<typeof screen.getByText>;
/** the color circles offered on a category's page (not "Авто", not "+") */
const swatches = () => screen.getAllByLabelText(/^Цвет \d+ из \d+$/);
const swatchColor = (n: Node) => StyleSheet.flatten((n.children[0] as Node).props.style)?.backgroundColor as string;
const picked = () => swatchColor(swatches().find((n) => n.props.accessibilityState?.selected)!);

beforeEach(async () => {
  await openApp(async () => {
    await ops();
    const db = await getDb();
    const { lastInsertRowid: hobby } = await db.run(
      "INSERT INTO category_types (name, sort_order) VALUES ('Хобби', 5)",
    );
    await db.run("INSERT INTO category_types (name, sort_order, palette) VALUES ('Отдых', 6, 'orange')");
    await db.run("UPDATE categories SET type_id = ? WHERE name IN ('Развлечения', 'Путешествия')", [hobby]);
  });
  await openMenu('Категории');
  await screen.findByText('Разделы');
});

/** The category's page (by its label in the list), loaded: its name in the field. */
async function openCategory(label: string, name: string) {
  await tap(label);
  await screen.findByDisplayValue(name);
}

/** «Сохранить» on its page: back on the list. */
async function save(label: string) {
  await tap('Сохранить');
  expect(await screen.findByText(`Категория «${label}» сохранена`)).toBeTruthy();
  await screen.findByText('Разделы');
}

/** The emoji picker: found by a word, picked. */
async function pickEmoji(word: string, emoji: string) {
  await tap(/^(Выбрать эмодзи|Эмодзи .+, изменить)$/);
  await fireEvent.changeText(await screen.findByPlaceholderText('Поиск: кофе, coffee…'), word);
  await tap(emoji);
}

describe('4.6 round trips', () => {
  test('4.6.1: renamed and renamed back — as it was', async () => {
    const before = await dbState();
    await openCategory('🛒 Продукты', 'Продукты');
    await fireEvent.changeText(screen.getByDisplayValue('Продукты'), 'Еда');
    await save('🛒 Еда');
    await openCategory('🛒 Еда', 'Еда');
    await fireEvent.changeText(screen.getByDisplayValue('Еда'), 'Продукты');
    await save('🛒 Продукты');
    expect(await dbState()).toEqual(before);
  });

  test('4.6.2: the emoji changed and back — as it was', async () => {
    const before = await dbState();
    await openCategory('🛒 Продукты', 'Продукты');
    await pickEmoji('футбол', '⚽️');
    await save('⚽️ Продукты');
    await openCategory('⚽️ Продукты', 'Продукты');
    await pickEmoji('тележка', '🛒');
    await save('🛒 Продукты');
    expect(await dbState()).toEqual(before);
  });

  test('4.6.3: the emoji removed and picked again — as it was', async () => {
    const before = await dbState();
    await openCategory('🛒 Продукты', 'Продукты');
    await tap('Убрать эмодзи');
    await save('Продукты');
    await openCategory('Продукты', 'Продукты');
    await pickEmoji('тележка', '🛒');
    await save('🛒 Продукты');
    expect(await dbState()).toEqual(before);
  });

  test('4.6.4: moved to another section and back — as it was', async () => {
    const before = await dbState();
    await openCategory('🎮 Развлечения', 'Развлечения');
    await tap('Отдых');
    await save('🎮 Развлечения');
    await openCategory('🎮 Развлечения', 'Развлечения');
    await tap('Хобби');
    await save('🎮 Развлечения');
    expect(await dbState()).toEqual(before);
  });

  test('4.6.5: out of its section («Без раздела») and back; into one and back — as it was', async () => {
    const before = await dbState();
    await openCategory('🎮 Развлечения', 'Развлечения');
    await tap('Без раздела');
    await save('🎮 Развлечения');
    await openCategory('🎮 Развлечения', 'Развлечения');
    await tap('Хобби');
    await save('🎮 Развлечения');
    // one without a section into one and back
    await openCategory('🛒 Продукты', 'Продукты');
    await tap('Отдых');
    await save('🛒 Продукты');
    await openCategory('🛒 Продукты', 'Продукты');
    await tap('Без раздела');
    await save('🛒 Продукты');
    expect(await dbState()).toEqual(before);
  });

  test('4.6.6: a color of its own changed to another and back — as it was', async () => {
    // a color of its own first (one of those offered), then the round trip from it
    await openCategory('🛒 Продукты', 'Продукты');
    const own = await waitFor(() => swatchColor(swatches()[0]));
    await tap(swatches()[0]);
    await save('🛒 Продукты');
    const before = await dbState();
    await openCategory('🛒 Продукты', 'Продукты');
    const other = swatches().find((n) => swatchColor(n) !== own)!;
    await tap(other);
    await save('🛒 Продукты');
    await openCategory('🛒 Продукты', 'Продукты');
    await tap(swatches().find((n) => swatchColor(n) === own)!);
    expect(picked()).toBe(own);
    await save('🛒 Продукты');
    expect(await dbState()).toEqual(before);
  });

  test('4.6.7: a section renamed and back — as it was', async () => {
    const before = await dbState();
    await tap('Разделы');
    await tap('Отдых');
    await fireEvent.changeText(await screen.findByDisplayValue('Отдых'), 'Отпуск');
    await tap('Сохранить');
    expect(await screen.findByText('Раздел «Отпуск» сохранён')).toBeTruthy();
    await waitFor(() => expect(screen.queryByDisplayValue('Отпуск')).toBeNull());
    await tap('Отпуск');
    await fireEvent.changeText(await screen.findByDisplayValue('Отпуск'), 'Отдых');
    await tap('Сохранить');
    expect(await screen.findByText('Раздел «Отдых» сохранён')).toBeTruthy();
    expect(await dbState()).toEqual(before);
  });

  test('4.6.8: a section without a palette of its own renamed and back — still none (the shades by its place)', async () => {
    const before = await dbState();
    await tap('Разделы');
    await tap('Хобби');
    await fireEvent.changeText(await screen.findByDisplayValue('Хобби'), 'Увлечения');
    await tap('Сохранить');
    expect(await screen.findByText('Раздел «Увлечения» сохранён')).toBeTruthy();
    await waitFor(() => expect(screen.queryByDisplayValue('Увлечения')).toBeNull());
    await tap('Увлечения');
    await fireEvent.changeText(await screen.findByDisplayValue('Увлечения'), 'Хобби');
    await tap('Сохранить');
    expect(await screen.findByText('Раздел «Хобби» сохранён')).toBeTruthy();
    expect(await dbState()).toEqual(before);
  });

  test('4.6.9: a color of its own picked, then «Авто» — none of its own again, as it was', async () => {
    const before = await dbState();
    await openCategory('🛒 Продукты', 'Продукты');
    await tap(swatches()[0]);
    await save('🛒 Продукты');
    await openCategory('🛒 Продукты', 'Продукты');
    await tap('Цвет автоматически');
    await save('🛒 Продукты');
    expect(await dbState()).toEqual(before);
  });
});
