// 9.15: journeys across the sections — what one part of the app does reaches the others. Today: Thursday 15 October
// 2026 (setup.ts); `travelTo` moves it on within a test.
import React from 'react';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import App from '@/app/App';
import notifee from '@notifee/react-native';
import {
  backToTabs,
  longPress,
  openApp,
  openHistoryPage,
  openMenu,
  openPlanOf,
  rowOf,
  screen,
  tap,
  texts,
  toStory,
} from '@tests/app/app';
import { planned } from '@tests/e2e/seeds';
import SmsBackgroundTask from '@/native/SmsBackgroundTask';
import { handleNotificationAction } from '@/notifications/notifeeIntegration';
import { getDb } from '@/db';
import { answerClose, finishClose } from '@/db/plans';

const display = notifee.displayNotification as jest.Mock;
const nb = (s: string) => s.replace(/\u00a0/g, ' ');
/** a text as the app writes it: a no-break space before ₾ and in thousands */
const nb2 = (s: string) => s.replace(/ /g, '\u00a0');
type Shown = {
  id: string;
  title: string;
  body: string;
  data?: Record<string, string>;
  android?: { actions?: Action[] };
};
type Action = { title: string; pressAction: { id: string } };
const shown = () => display.mock.calls.map(([n]: [Shown]) => n);

const p2 = (n: number) => String(n).padStart(2, '0');
/** an SMS of the bank about a purchase, `min` minutes ago, as the phone delivers it (notifications included) */
async function sms(lari: number, merchant: string, min = 0) {
  const d = new Date(Date.now() - min * 60000);
  const when = `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
  await act(() =>
    SmsBackgroundTask({
      sender: 'TBC',
      body: `${lari.toFixed(2)}GEL\n(*1234)\n${merchant}\n${when}`,
      timestamp: Date.now(),
    }),
  );
}

beforeEach(() => jest.clearAllMocks());

test('9.15.1: a new merchant — its category from the notification; its next SMS gets it by itself; the stats and the limit follow', async () => {
  await openApp(planned);
  await sms(20, 'COFFEELAB', 30);
  // the notification: the amount, the merchant, the most used categories to tap
  const [n] = shown();
  expect([nb(n.title), n.body]).toEqual(['Покупка — 20.00 ₾', 'COFFEELAB']);
  const cafe = n.android!.actions!.find((a) => a.title === '☕️ Кафе и рестораны')!;
  expect(cafe).toBeTruthy();
  await act(() => handleNotificationAction({ id: cafe.pressAction.id, notification: { id: n.id, data: n.data } }));
  // the operation and its merchant got it: in the list
  expect(await within(rowOf('COFFEELAB')).findByText(/^☕️ Кафе и рестораны · \d\d:\d\d$/)).toBeTruthy();
  display.mockClear();
  // the next one: by itself, «🤖 авто»; Кафе this week 50 + 20 + 10 = 80 of 94.50 — the limit's notification
  await sms(10, 'COFFEELAB');
  await waitFor(() => expect(screen.getAllByText('COFFEELAB')).toHaveLength(2));
  expect(
    await (
      await getDb()
    ).all(
      "SELECT c.name AS c, t.category_source AS s FROM transactions t JOIN categories c ON c.id = t.category_id WHERE t.raw_merchant = 'COFFEELAB'",
    ),
  ).toEqual([
    { c: 'Кафе и рестораны', s: 'rule' },
    { c: 'Кафе и рестораны', s: 'rule' },
  ]);
  expect(shown().map((x) => [nb(x.title), nb(x.body)])).toEqual([
    ['☕️ Кафе и рестораны — 80% лимита на неделю', '12 – 18 окт: потрачено 80 ₾ из 94.50 ₾, осталось 14.50 ₾'],
  ]);
  // the month's stats: Кафе 90 + 30
  await tap('Статистика');
  await screen.findByText(/^из 2.460.₾$/);
  const month = within(screen.getByTestId('month-stats'));
  expect(await month.findByText('120 из 310 ₾ · лимит 94.50 ₾ в неделю')).toBeTruthy();
  expect(await month.findByText('На этой неделе осталось 14.50 ₾ · до вс')).toBeTruthy();
});

// the screens' "today" moved on within a test: setup.ts counts it from the real clock
const Real = Object.getPrototypeOf(Date) as DateConstructor;
const realNow = Real.now;
let clock: jest.SpyInstance | null = null;
function travelTo(y: number, m: number, d: number, h = 12) {
  clock?.mockRestore();
  const shift = new Date(y, m, d, h).getTime() - Date.now();
  clock = jest.spyOn(Real, 'now').mockImplementation(() => realNow.call(Real) + shift);
}
/** the app closed and opened again, on the same database */
async function reopen() {
  await screen.unmount();
  await render(<App />);
  await screen.findByPlaceholderText('Поиск: мерчант, описание, сумма…');
}
afterEach(() => {
  clock?.mockRestore();
  clock = null;
});

test('9.15.2: a month from its plan to its close — the banner on the 2nd, «Итоги», the report, the next month and the history', async () => {
  await openApp(async () => {
    await planned();
    // September closed already: October is the one asked about
    await answerClose('2026-09', { rest_choice: 'next' });
    await finishClose('2026-09');
  });
  // 15 October: Кафе's limit raised in the plan
  await tap('Статистика');
  await openPlanOf('☕️ Кафе и рестораны');
  await fireEvent.changeText(await screen.findByDisplayValue('310'), '350');
  await tap('Сохранить');
  expect(await screen.findByText('План «☕️ Кафе и рестораны» сохранён')).toBeTruthy();
  // 2 November: the app opened again
  travelTo(2026, 10, 2);
  await reopen();
  await tap('Статистика');
  expect(await screen.findByText('Октябрь не закрыт')).toBeTruthy();
  await tap('Подвести итоги ›');
  expect(await screen.findByText('Итоги · Октябрь 2026')).toBeTruthy();
  const sheet = () => {
    const all = screen.getAllByTestId('open-sheet');
    return within(all[all.length - 1]);
  };
  // October: 3 000 − 2 010 spent = 990 left; 🔒 300 put aside as planned, the rest goes on into November
  expect(await sheet().findByText('Шаг 1 из 1 · Сбережения')).toBeTruthy();
  expect(await sheet().findByText(nb2('990 ₾'))).toBeTruthy();
  await tap(/^Да, 300/);
  await tap('Отчёт за октябрь');
  // its stories (the 2nd is in their window): what was put aside, as answered
  expect(await screen.findByText('Отчёт · Октябрь 2026')).toBeTruthy();
  expect(await screen.findByText('1 из 3')).toBeTruthy();
  expect(await screen.findByText(nb2('💰 Сэкономлено — перенесено на ноябрь'))).toBeTruthy();
  await toStory('Готово');
  await tap('Готово');
  await waitFor(() => expect(screen.queryByText('Отчёт · Октябрь 2026')).toBeNull());
  // November: the banner gone, October's leftover in its budget
  expect(screen.queryByText('Октябрь не закрыт')).toBeNull();
  expect(await screen.findByText(nb2('➕ Остаток октября +690 ₾ · добавлен к бюджету ноября ›'))).toBeTruthy();
  expect(await screen.findByText(nb2('Отложено 300 ₾ · ещё 5 дней'))).toBeTruthy();
  // its plan carried over, Кафе's new limit too
  expect(await within(screen.getByTestId('month-stats')).findByText(/^0 из 350 ₾ · лимит/)).toBeTruthy();
  // the history: October closed
  await openHistoryPage();
  await waitFor(() => expect(screen.getAllByText('Изменить итоги ›')).toHaveLength(2));
  expect(screen.queryByText(/^Итоги не подведены/)).toBeNull();
  const t = texts();
  const october = t.slice(t.lastIndexOf('Октябрь 2026'), t.lastIndexOf('Сентябрь 2026'));
  expect(october).toEqual(expect.arrayContaining(['Перенесено', '690 ₾', 'Отчёт за месяц ›', 'Изменить итоги ›']));
});

test('9.15.3: a subscription — made from its operation, in the next plan, charged a month later at a new price', async () => {
  await openApp(planned);
  await sms(18.4, 'SPOTIFY');
  await tap('SPOTIFY');
  await tap('#tx-category');
  await tap('📺 Подписки');
  expect(await screen.findByText('📺 Подписка «SPOTIFY»')).toBeTruthy();
  expect(await screen.findByText(/^15 ноября 2026/)).toBeTruthy();
  await tap('Сохранить');
  expect(await screen.findByText('SPOTIFY — следующее списание 15 ноября')).toBeTruthy();
  await backToTabs();
  await tap('Статистика');
  await screen.findByText('Октябрь 2026');
  // in October's plan: paid; in November's: to pay on the 15th
  const month = () => within(screen.getByTestId('month-stats'));
  expect(await month().findByText(nb2('18.40 ₾ · каждый месяц · следующее 15 ноя'))).toBeTruthy();
  await tap('Следующий месяц');
  await screen.findByText('Ноябрь 2026');
  expect(await month().findByText(nb2('0 из 18.40 ₾ · каждый месяц · 15 ноя'))).toBeTruthy();
  // 15 November: charged — more than before
  travelTo(2026, 10, 15);
  await reopen();
  await sms(21, 'SPOTIFY');
  await waitFor(() => expect(screen.getAllByText('SPOTIFY')).toHaveLength(2));
  await tap(nb2('−21.00 ₾'));
  // by itself in «Подписки»; the next charge a month on; the new price asked about
  expect(await screen.findByText('SPOTIFY · каждый месяц')).toBeTruthy();
  expect(await screen.findByText('15 декабря 2026')).toBeTruthy();
  expect(await screen.findByText(nb2('2 раза · 39.40 ₾'))).toBeTruthy();
  await tap(nb2('Сумма выросла: было 18.40 ₾. Обновить подписку на 21 ₾?'));
  expect(await screen.findByText(nb2('SPOTIFY — 21 ₾'))).toBeTruthy();
  expect(screen.queryByText(/^Сумма выросла/)).toBeNull();
  // November paid at the new price; December's plan has it
  await backToTabs();
  await tap('Статистика');
  await screen.findByText('Ноябрь 2026');
  expect(await month().findByText(nb2('21 ₾ · каждый месяц · следующее 15 дек'))).toBeTruthy();
  await tap('Следующий месяц');
  await screen.findByText('Декабрь 2026');
  expect(await month().findByText(nb2('0 из 21 ₾ · каждый месяц · 15 дек'))).toBeTruthy();
});

test("9.15.4: a category's life — made from an operation, merged into another (its emoji taken), deleted; its past stays", async () => {
  await openApp(planned);
  // made in the operation's category sheet: the operation's and its merchant's
  await sms(12, 'COFFEELAB');
  await tap('COFFEELAB');
  await tap('#tx-category');
  await tap('Новая категория');
  await fireEvent.changeText(await screen.findByPlaceholderText('Например, Спорт'), 'Кофе');
  await tap('Создать');
  expect(await within(await screen.findByTestId('tx-category')).findByText(/Кофе/)).toBeTruthy();
  await backToTabs();
  // merged into Кафе
  await openMenu('Категории');
  await longPress('Кофе');
  await tap('☕️ Кафе и рестораны');
  await tap('Объединить (2)');
  expect(await screen.findByText(nb2('Суммы складываются: 310 ₾'))).toBeTruthy();
  await fireEvent.changeText(screen.getByDisplayValue(/&/), 'Кафе и кофе');
  await tap('Объединить');
  expect(await screen.findByText('Категории объединены в «Кафе и кофе»')).toBeTruthy();
  // «Кофе» had no emoji: the merged one takes Кафе's (the first picked that has one)
  expect(await screen.findByText('☕️ Кафе и кофе')).toBeTruthy();
  await backToTabs();
  // the merchant follows the merged one: its next SMS lands there
  await sms(8, 'COFFEELAB');
  await waitFor(() => expect(screen.getAllByText('COFFEELAB')).toHaveLength(2));
  await tap('Статистика');
  await screen.findByText('Октябрь 2026');
  // the plans added up: Кафе's 310; spent 90 + 12 + 8
  expect(
    await within(screen.getByTestId('month-stats')).findByText('110 из 310 ₾ · лимит 94.50 ₾ в неделю'),
  ).toBeTruthy();
  // deleted: this month's operations to Продукты, the past stays in it
  await openMenu('Категории');
  await tap('☕️ Кафе и кофе');
  await tap('Удалить категорию');
  await tap('Перенести всё в одну категорию');
  await tap('🛒 Продукты');
  await tap('Сохранить');
  await tap('Перенести и удалить');
  expect(await screen.findByText('Категория «☕️ Кафе и кофе» удалена')).toBeTruthy();
  await backToTabs();
  await tap('Операции');
  await waitFor(() => expect(within(rowOf('COFFEELAB')).getByText(/^🛒 Продукты · /)).toBeTruthy());
  await tap('#filter-category');
  expect(await screen.findByText('☕️ Кафе и кофе (удалена)')).toBeTruthy();
  await tap('Закрыть');
  // September: WOLT's 350 still in it
  await tap('Статистика');
  await tap('Предыдущий месяц');
  await screen.findByText('Сентябрь 2026');
  expect(await within(screen.getByTestId('month-stats')).findByText('350 из 300 ₾')).toBeTruthy();
  expect(within(screen.getByTestId('month-stats')).getAllByText('☕️ Кафе и кофе').length).toBeGreaterThan(0);
});
