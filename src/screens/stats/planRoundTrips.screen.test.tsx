// 6.9 the plan's round trips: an action on a month's plan (a category's amount and kind, its rhythm, the month's budget
// and 🔒, a fund's settings) and its way back by hand leave the database as it was. Today: 15 October 2026; the seed
// `planned` — a budget of 3 000 ₾ (10% 🔒), Продукты a limit per day (620), Одежда per month (400), Дом a one-off
// payment (800); `lateFund` — Одежда a fund of 4 000 ₾ by 31 December. Each action is checked to change the database
// first (`changed`), so a step that saved nothing can't pass.
// covers: features/category-kind, features/fund, screens/category
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { backToTabs, openApp, openBudget, openMenu, openPlanOf, screen, tap } from '@tests/app/app';
import { dbState } from '@tests/app/dbState';
import { lateFund, planned } from '@tests/e2e/seeds';

/** The long press's hint seen on the way (a category's «План» in the stats): not the user's data. */
const HINTS = ['app_settings:row_menu_used'];
const state = () => dbState({ ignore: HINTS });
/** The action saved something: the database is not as `before` (else its way back proves nothing). */
const changed = async (before: Awaited<ReturnType<typeof state>>) =>
  waitFor(async () => expect(await state()).not.toEqual(before));

async function openPlan(seed = planned) {
  await openApp(seed);
  await tap('Статистика');
  await screen.findByLabelText('Добавить в план');
}

/** The plan's sheet of a category saved: its toast, then the sheet gone (before it is opened again). */
async function saved(label: string) {
  await tap('Сохранить');
  // «…, регулярные платежи выключены» when it leaves its payment
  expect((await screen.findAllByText(new RegExp(`^План «${label}» сохранён`))).length).toBeGreaterThan(0);
  await waitFor(() => expect(screen.queryByText('Удалить из плана')).toBeNull());
}

/** A regular payment within the month in the open sheet: every week on Monday and Thursday, `amount` each time. */
async function weeklyOn(was: string, amount: string) {
  await kind(/^Регулярный платёж/);
  await tap('Каждую неделю');
  for (const day of ['пн', 'чт']) if (!screen.queryByRole('button', { name: day, selected: true })) await tap(day);
  await fireEvent.changeText(screen.getByDisplayValue(was), amount);
}

/** «👕 Одежда» a regular payment every Monday and Thursday, 20 ₾ each time (from a limit of 400). */
async function weeklyClothes() {
  await openPlanOf('👕 Одежда');
  await weeklyOn('400', '20');
  await saved('👕 Одежда');
}

/** The calendar of the topmost date field: to `day`'s month (forward, then back), the day picked. */
async function pickDay(day: string) {
  for (let n = 0; n < 4 && !screen.queryByTestId(`day-${day}`); n++) await tap('›');
  for (let n = 0; n < 8 && !screen.queryByTestId(`day-${day}`); n++) await tap('‹');
  await tap(`#day-${day}`);
  await tap('Выбрать');
}

/** A category's page from the menu's «Категории». */
async function openCategoryPage(label: string) {
  await openMenu('Категории');
  await tap(label);
  await screen.findByText('В плане');
}

/** A limit's «Как тратите» picked: its radio by the start of its title. */
const rhythm = async (title: RegExp) => tap(await screen.findByRole('radio', { name: title }));
const kind = async (name: RegExp) => tap(await screen.findByRole('radio', { name }));

/** «🔒 Отложить сразу»'s slider of the topmost open sheet one stop up or down. */
async function lockedStep(actionName: 'increment' | 'decrement') {
  const sheets = screen.queryAllByTestId('open-sheet');
  const root = sheets[sheets.length - 1];
  const [slider] = root.queryAll(
    (n) =>
      n.props.accessibilityRole === 'adjustable' &&
      /%$/.test(String((n.props.accessibilityValue as { text?: string })?.text)),
  );
  await act(async () => {
    await fireEvent(slider, 'accessibilityAction', { nativeEvent: { actionName } });
  });
}

describe('6.9 Возврат', () => {
  test('6.9.1: a limit 620 → 700 → 620 — as it was', async () => {
    await openPlan();
    const before = await state();
    await openPlanOf('🛒 Продукты');
    await fireEvent.changeText(await screen.findByDisplayValue('620'), '700');
    await saved('🛒 Продукты');
    await changed(before);
    await openPlanOf('🛒 Продукты');
    await fireEvent.changeText(await screen.findByDisplayValue('700'), '620');
    await tap('Сохранить');
    // cut while the spending outside the plan is past its share: what it frees — to savings, as before
    await tap('В сбережения');
    await waitFor(() => expect(screen.queryByText('Покрыть перерасход вне плана?')).toBeNull());
    expect(await state()).toEqual(before);
  });

  test("6.9.2: a limit's rhythm day → week → day, and month → day → month — as it was", async () => {
    await openPlan();
    const before = await state();
    for (const [label, was, other] of [
      ['🛒 Продукты', /^Каждый день/, /^Раз в неделю/],
      ['👕 Одежда', /^Крупно, раз в месяц/, /^Каждый день/],
    ] as const) {
      await openPlanOf(label);
      await rhythm(other);
      await saved(label);
      await changed(before);
      await openPlanOf(label);
      await rhythm(was);
      await saved(label);
      expect(await state()).toEqual(before);
    }
  });

  test('6.9.3: a limit → «Разовый платёж» → the limit with its rhythm — as it was', async () => {
    await openPlan();
    const before = await state();
    await openPlanOf('👕 Одежда');
    await kind(/^Разовый платёж/);
    await saved('👕 Одежда');
    await changed(before);
    await openPlanOf('👕 Одежда');
    await kind(/^Траты с лимитом/);
    await rhythm(/^Крупно, раз в месяц/);
    await saved('👕 Одежда');
    expect(await state()).toEqual(before);
  });

  test('6.9.4: a regular payment within the month → a limit → the same payment — as it was', async () => {
    await openPlan();
    await weeklyClothes();
    const before = await state();
    await openPlanOf('👕 Одежда');
    await kind(/^Траты с лимитом/);
    await fireEvent.changeText(await screen.findByDisplayValue('20'), '300');
    await saved('👕 Одежда');
    await changed(before);
    await openPlanOf('👕 Одежда');
    await weeklyOn('300', '20');
    await saved('👕 Одежда');
    expect(await state()).toEqual(before);
  });

  test('6.9.5: removed from the plan «Совсем», added back by «＋» with its amount and rhythm — as it was', async () => {
    await openPlan();
    const before = await state();
    await openPlanOf('☕️ Кафе и рестораны');
    await tap('Удалить из плана');
    await tap('Совсем');
    expect(await screen.findByText('«☕️ Кафе и рестораны» убрана из плана')).toBeTruthy();
    await changed(before);
    await tap('Добавить в план');
    await tap('Добавить в план: ☕️ Кафе и рестораны');
    await kind(/^Траты с лимитом/);
    await fireEvent.changeText(await screen.findByPlaceholderText('0'), '310');
    await rhythm(/^Раз в неделю/);
    await tap('Добавить в план');
    expect(await screen.findByText('«☕️ Кафе и рестораны» добавлена в план')).toBeTruthy();
    expect(await state()).toEqual(before);
  });

  test("6.9.6: the category's kind «Каждый месяц» → «Не выбрано» → «Каждый месяц» on its page — as it was", async () => {
    await openApp(planned);
    const before = await state();
    await openCategoryPage('👕 Одежда');
    await tap('Не выбрано');
    await tap('Сохранить');
    expect(await screen.findByText('«👕 Одежда»: вид в плане сохранён')).toBeTruthy();
    await changed(before);
    await tap('Каждый месяц');
    await tap('Сохранить');
    // this month's 400 kept: no plan's sheet, saved at once
    await waitFor(async () => expect(await state()).toEqual(before));
    expect(screen.queryByText('‹ Назад')).toBeNull();
  });

  test("6.9.7: the month's budget 3 000 → 3 500 → 3 000 — as it was", async () => {
    await openPlan();
    const before = await state();
    const budget = async (was: string, to: string) => {
      await openBudget();
      await fireEvent.changeText(await screen.findByDisplayValue(was), to);
      await tap('Сохранить');
      expect(await screen.findByText('Бюджет месяца сохранён')).toBeTruthy();
      await waitFor(() => expect(screen.queryByText('ОТЛОЖИТЬ СРАЗУ')).toBeNull());
    };
    await budget('3000', '3500');
    await changed(before);
    await budget('3500', '3000');
    expect(await state()).toEqual(before);
  });

  test("6.9.7a: this month's «🔒 Отложить сразу» 10% → 0% → 10% — as it was", async () => {
    // 20% (600 ₾) doesn't fit what the plan leaves (540 ₾): down and back
    await openPlan();
    const before = await state();
    const locked = async (step: 'increment' | 'decrement', now: string) => {
      await openBudget();
      await tap('Изменить «Отложить сразу»');
      await screen.findByText('В этом месяце');
      await lockedStep(step);
      await tap('Готово');
      expect(await screen.findByText(now)).toBeTruthy();
      await tap('Сохранить');
      expect(await screen.findByText('Бюджет месяца сохранён')).toBeTruthy();
      await waitFor(() => expect(screen.queryByText('ОТЛОЖИТЬ СРАЗУ')).toBeNull());
    };
    await locked('decrement', '0% · 0 ₾');
    await changed(before);
    await locked('increment', '10% · 300 ₾');
    expect(await state()).toEqual(before);
  });

  test("6.9.8: a fund's target and date changed in its settings and back — as it was", async () => {
    await openApp(lateFund);
    const before = await state();
    const fund = async (was: string, to: string, due: string) => {
      await openCategoryPage('👕 Одежда');
      await tap('Изменить ›');
      await fireEvent.changeText(await screen.findByDisplayValue(was), to);
      await tap('Изменить дату');
      await pickDay(due);
      await tap('Сохранить копилку');
      expect(await screen.findByText('Копилка «👕 Одежда» сохранена')).toBeTruthy();
      await backToTabs();
    };
    await fund('4000', '5000', '2027-01-31');
    await changed(before);
    await fund('5000', '4000', '2026-12-31');
    expect(await state()).toEqual(before);
  });

  test("6.9.9: a regular payment's «Дата окончания» set and cleared — as it was", async () => {
    // (an item's «pinned» has no control of its own: a category's kind rules what repeats)
    await openPlan();
    await weeklyClothes();
    const before = await state();
    await openPlanOf('👕 Одежда');
    await tap('Выбрать дату');
    await pickDay('2026-12-31');
    await saved('👕 Одежда');
    await changed(before);
    await openPlanOf('👕 Одежда');
    await tap('Убрать: Дата окончания (необязательно)');
    await saved('👕 Одежда');
    expect(await state()).toEqual(before);
  });
});
