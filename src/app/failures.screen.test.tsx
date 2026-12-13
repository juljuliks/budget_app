// 9.10: a load that failed — "Не удалось загрузить" and "Повторить" instead of a spinner forever; an operation that's
// gone. Today: Thursday 15 October 2026 (setup.ts).
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { openApp, screen, tap, openHistoryPage, openMenu } from '@tests/app/app';
import { ops, planned } from '@tests/e2e/seeds';
import { getDb } from '@/db';
import { openTransaction } from '@/shared/navigation/navigation';

/**
 * A table unreadable until `fix` (the database "fails"); what the app logs meanwhile is expected. Legacy renaming: the
 * views over it (spend_parts) keep the old name, so they fail too.
 */
async function breakTable(table: string) {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  const rename = async (from: string, to: string) => {
    const db = await getDb();
    await db.run('PRAGMA legacy_alter_table = ON');
    await db.run(`ALTER TABLE ${from} RENAME TO ${to}`);
    await db.run('PRAGMA legacy_alter_table = OFF');
  };
  await rename(table, `${table}_off`);
  return () => rename(`${table}_off`, table);
}
const breakOperations = () => breakTable('transactions');

test('9.10.1: the stats failed to load: said, and "Повторить" loads them', async () => {
  await openApp(planned);
  const fix = await breakOperations();
  await tap('Статистика');
  expect(await screen.findByText('Не удалось загрузить')).toBeTruthy();
  expect(console.error).toHaveBeenCalledWith('load stats failed', expect.anything());
  await fix();
  await tap('Повторить');
  expect(await screen.findByText(/^из 2.460.₾$/)).toBeTruthy();
  expect(screen.queryByText('Не удалось загрузить')).toBeNull();
});

test('9.10.2: the history failed to load: the same', async () => {
  await openApp(planned);
  await tap('Статистика');
  await screen.findByText(/^из 2.460.₾$/);
  const fix = await breakOperations();
  await openHistoryPage();
  expect(await screen.findByText('Не удалось загрузить')).toBeTruthy();
  await fix();
  await tap('Повторить');
  expect(await screen.findByText('Сентябрь 2026')).toBeTruthy();
});

test('9.10.3: an operation that is gone (an old notification): "Операция не найдена"', async () => {
  await openApp(ops);
  await act(() => openTransaction(999999));
  expect(await screen.findByText('Операция не найдена: возможно, её удалили.')).toBeTruthy();
});

test("9.10.4: a setting that didn't save: said in a red toast, the switch back as it was", async () => {
  await openApp(ops);
  await openMenu('Настройки');
  await screen.findByText('Уведомлять о лимитах');
  jest.spyOn(console, 'error').mockImplementation(() => {});
  await (await getDb()).run('ALTER TABLE app_settings RENAME TO app_settings_off');
  const sw = screen.getByLabelText('Уведомлять о лимитах');
  await fireEvent(sw, 'valueChange', false);
  expect(await screen.findByText('⚠️  Не удалось сохранить')).toBeTruthy();
  expect(screen.getByLabelText('Уведомлять о лимитах').props.value).toBe(true);
  await (await getDb()).run('ALTER TABLE app_settings_off RENAME TO app_settings');
});

test('9.10.5: the categories failed to load: not "Категорий нет", but "Повторить"', async () => {
  await openApp(ops);
  const fix = await breakTable('categories');
  await openMenu('Категории');
  expect(await screen.findByText('Не удалось загрузить')).toBeTruthy();
  expect(screen.queryByText('Категорий нет. Нажмите «＋».')).toBeNull();
  await fix();
  await tap('Повторить');
  expect(await screen.findByText('🛒 Продукты')).toBeTruthy();
});

test('9.10.6: the merchants failed to load: not "Мерчанты появятся…", but "Повторить"', async () => {
  await openApp(ops);
  const fix = await breakOperations();
  await openMenu('Мерчанты');
  expect(await screen.findByText('Не удалось загрузить')).toBeTruthy();
  expect(screen.queryByText('Мерчанты появятся после первых покупок.')).toBeNull();
  await fix();
  await tap('Повторить');
  expect(await screen.findByText('SPAR')).toBeTruthy();
});

test('9.10.7: a category\'s page failed to load: said, and "Повторить" loads it', async () => {
  await openApp(ops);
  await openMenu('Категории');
  await screen.findByText('🛒 Продукты');
  const fix = await breakOperations();
  await tap('🛒 Продукты');
  expect(await screen.findByText('Не удалось загрузить')).toBeTruthy();
  await fix();
  await tap('Повторить');
  await waitFor(() => expect(screen.queryByText('Не удалось загрузить')).toBeNull());
  expect(await screen.findByDisplayValue('Продукты')).toBeTruthy();
});

test("9.10.8: a merchant's page failed to load: the same", async () => {
  await openApp(ops);
  await openMenu('Мерчанты');
  await screen.findByText('SPAR');
  const fix = await breakOperations();
  await tap('SPAR');
  expect(await screen.findByText('Не удалось загрузить')).toBeTruthy();
  await fix();
  await tap('Повторить');
  await waitFor(() => expect(screen.queryByText('Не удалось загрузить')).toBeNull());
});

test("9.8: an operation that couldn't be deleted — «Не удалось удалить», it stays as it was", async () => {
  await openApp(ops);
  await tap('SPAR');
  await screen.findByText('Удалить операцию');
  jest.spyOn(console, 'error').mockImplementation(() => {});
  const db = await getDb();
  // the database refuses to delete
  await db.run("CREATE TRIGGER no_delete BEFORE DELETE ON transactions BEGIN SELECT RAISE(ABORT, 'refused'); END");
  await tap('Удалить операцию');
  await tap('Удалить');
  expect(await screen.findByText('⚠️  Не удалось удалить')).toBeTruthy();
  expect(screen.queryByText('Операция удалена')).toBeNull();
  expect((await db.get<{ n: number }>("SELECT count(*) AS n FROM transactions WHERE raw_merchant = 'SPAR'"))!.n).toBe(
    1,
  );
  await db.run('DROP TRIGGER no_delete');
});
