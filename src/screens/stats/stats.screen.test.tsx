// 5: the stats — a month against its plan, a day / week against the limits, a long period, hidden amounts, the
// currency, the warning over them. Today: Thursday 15 October 2026 (setup.ts).
// covers: features/hide-amounts
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import {
  back,
  longPress,
  openApp,
  pressAction,
  rowOf,
  screen,
  tap,
  tapDonutCenter,
  texts,
  backToTabs,
  openMenu,
} from '@tests/app/app';
import { buy, ops, planned, on } from '@tests/e2e/seeds';
import { emitTransactionsChanged } from '@/domain/events';
import { ingestSms } from '@/ingest/ingest';
import { getDb } from '@/db';
import { getSetting } from '@/db/settings';
import { createCategory } from '@/db/categories';
import { getTransferTypeId } from '@/db/categoryTypes';
import { currentYm, setFund, setItemDue, setPlanAmount } from '@/db/plans';

async function openStats() {
  await openApp(planned);
  await tap('Статистика');
  await screen.findByText(/^из 2.460.₾$/);
}
const period = async (name: string) => {
  await tap('Выбрать период');
  await tap(name);
};
/** the block (row) of a category: its texts in order */
// the last: the hole may name it too
const block = (name: string) => {
  const t = texts();
  const i = t.lastIndexOf(name);
  return t.slice(i, i + 5);
};

describe('5.1 a month', () => {
  beforeEach(openStats);

  test("the donut's total; the month against its whole plan (the categories' and the share outside it)", async () => {
    expect(screen.getByText('Потрачено')).toBeTruthy();
    expect(screen.getByText('2 010 ₾')).toBeTruthy();
    expect(screen.getByText('Осталось 450 ₾ · ≈ 26 ₾ в день до 31 окт')).toBeTruthy();
  });

  test("5.1.3c a payment a little short of its plan (a rate's difference, within 2%) is paid; more short — not", async () => {
    const db = await getDb();
    const home = (await db.get<{ id: number }>('SELECT id FROM categories WHERE name = ?', ['Дом и коммуналка']))!.id;
    // rent planned 810, 800 paid: 1.2% short — ✓, not «10 ₾» left
    await act(async () => {
      await setPlanAmount(currentYm(), home, 81000, 'fixed');
      emitTransactionsChanged();
    });
    expect(await within(rowOf('🏠 Дом и коммуналка')).findByText('оплачено')).toBeTruthy();
    // and on the bar, on its day of paying
    expect(await screen.findByLabelText('Дом и коммуналка, 3 окт, оплачен')).toBeTruthy();
    // planned 830: 3.6% short — not paid, 30 ₾ left of it
    await act(async () => {
      await setPlanAmount(currentYm(), home, 83000, 'fixed');
      emitTransactionsChanged();
    });
    expect(await within(rowOf('🏠 Дом и коммуналка')).findByText('осталось оплатить')).toBeTruthy();
    expect(within(rowOf('🏠 Дом и коммуналка')).queryByText('оплачено')).toBeNull();
  });

  test("5.1.3d a tap on a payment's mark: its category, amount, day and state instead of «Осталось»; a tap on it — back", async () => {
    const mark = await screen.findByLabelText('Дом и коммуналка, 3 окт, оплачен');
    await tap(mark);
    expect(screen.getByText('🏠 Дом и коммуналка · 800 ₾ · 3 окт · оплачен')).toBeTruthy();
    expect(screen.queryByText('Осталось 450 ₾ · ≈ 26 ₾ в день до 31 окт')).toBeNull();
    // a tap on the line: «Осталось …» back
    await tap('#mark-info');
    expect(screen.getByText('Осталось 450 ₾ · ≈ 26 ₾ в день до 31 окт')).toBeTruthy();
    // the same mark twice: back too
    await tap(screen.getByLabelText('Дом и коммуналка, 3 окт, оплачен'));
    await tap(screen.getByLabelText('Дом и коммуналка, 3 окт, оплачен'));
    expect(screen.getByText('Осталось 450 ₾ · ≈ 26 ₾ в день до 31 окт')).toBeTruthy();
  });

  test("5.1.3b over the bar only what was paid: not paid and ahead — neither on it nor under it; today's tick counts them", async () => {
    // no payment has a day: a paid one on its day of paying (the rent of the 3rd), the unpaid one — none
    expect(await screen.findByLabelText('Дом и коммуналка, 3 окт, оплачен')).toBeTruthy();
    expect(screen.queryByLabelText(/^Подписки, /)).toBeNull();
    const db = await getDb();
    const id = async (name: string) =>
      (await db.get<{ id: number }>('SELECT id FROM categories WHERE name = ?', [name]))!.id;
    await setItemDue('2026-10', await id('Дом и коммуналка'), '2026-10-01');
    await setItemDue('2026-10', await id('Подписки'), '2026-10-10');
    await act(async () => {
      emitTransactionsChanged();
    });
    expect(await screen.findByLabelText('Дом и коммуналка, 1 окт, оплачен')).toBeTruthy();
    // the subscriptions' day past, not paid: not on the bar, not named under it
    expect(screen.queryByLabelText(/^Подписки, /)).toBeNull();
    expect(screen.queryByText(/не оплачен/)).toBeNull();
    // the rest of the plan (2 460 − 830) evenly: by the end of the 15th 15/31 of it, and both payments whole
    const tick = Math.round((((1630 * 15) / 31 + 830) / 2460) * 100);
    expect(screen.getByLabelText(`Отметка ровного темпа: ${tick}%`)).toBeTruthy();
    // a day ahead: not on the bar either
    await setItemDue('2026-10', await id('Подписки'), '2026-10-20');
    await act(async () => {
      emitTransactionsChanged();
    });
    await screen.findByLabelText('Дом и коммуналка, 1 окт, оплачен');
    expect(screen.queryByLabelText(/^Подписки, /)).toBeNull();
  });

  test('5.1.3b a payment without a day (a tutor every week): a mark on each day it was spent on', async () => {
    expect(await screen.findByLabelText('Дом и коммуналка, 3 окт, оплачен')).toBeTruthy();
    const home = (await (
      await getDb()
    ).get<{ id: number }>("SELECT id FROM categories WHERE name = 'Дом и коммуналка'"))!.id;
    await buy('TUTOR', 100, on(10, 18), home);
    await act(async () => {
      emitTransactionsChanged();
    });
    // each spending its own mark, with what was spent that day
    expect(await screen.findByLabelText('Дом и коммуналка, 10 окт, оплачен')).toBeTruthy();
    expect(screen.getByLabelText('Дом и коммуналка, 3 окт, оплачен')).toBeTruthy();
    await tap(screen.getByLabelText('Дом и коммуналка, 10 окт, оплачен'));
    expect(await screen.findByText(/🏠 Дом и коммуналка · 100 ₾ · 10 окт · /)).toBeTruthy();
    // a scroll keeps it; a tap anywhere else lets it go
    const touch = async (y0: number, y1: number) => {
      const at = screen.getByText(/^Сбережения · /);
      await fireEvent(at, 'touchStart', { nativeEvent: { pageX: 10, pageY: y0 } });
      await fireEvent(at, 'touchEnd', { nativeEvent: { pageX: 10, pageY: y1 } });
    };
    await touch(400, 200);
    expect(screen.getByText(/🏠 Дом и коммуналка · 100 ₾ · 10 окт · /)).toBeTruthy();
    await touch(400, 402);
    expect(screen.queryByText(/🏠 Дом и коммуналка · 100 ₾ · 10 окт · /)).toBeNull();
    // a part of the month (≈ 3 days) as one mark: month/model/monthPace.test.ts
  });

  test("a section's header: fact / plan · %", async () => {
    expect(screen.getByText('1 645 / 2 160 ₾ · 76%')).toBeTruthy();
  });

  test('5.7.2 «Сбережения» header: the overspend within 💰 is no overspend of it — what goes, not «fact / plan»', async () => {
    // planned seed: overspend 130 (Одежда 50 + Вне плана 80) takes 💰 240→110; section = 410 (300 locked + 110 free),
    // as planned 540 of the budget 3 000 → 18%
    expect(screen.getByText('410 ₾')).toBeTruthy();
    expect(screen.queryByText(/^410 \/ 540/)).toBeNull();
    // its share of the budget by its title, as every section's
    expect(screen.getByText('Сбережения · 18% бюджета')).toBeTruthy();
  });

  test("the rows: limits with what's left and the limit per rhythm, overspends, obligatory payments", async () => {
    // at the right what is left, under the bar what was spent of the plan; then today's line
    expect(block('🛒 Продукты')).toEqual([
      '🛒 Продукты',
      '305 из 620 ₾ · лимит ≈ 20 ₾ в день',
      '315 ₾',
      'осталось',
      'Сегодня перерасход 5 ₾',
    ]);
    expect(within(rowOf('🛒 Продукты')).getByText('Сегодня перерасход 5 ₾')).toBeTruthy();
    // the week's limit rebalanced on what's left of the month: (310 − 40) / 20 days × 7
    expect(block('☕️ Кафе и рестораны').slice(1, 2)).toEqual(['90 из 310 ₾ · лимит 94.50 ₾ в неделю']);
    // ⓘ after it: why it moved
    await fireEvent.press(within(rowOf('☕️ Кафе и рестораны')).getByLabelText('Почему лимит изменился'));
    expect(await screen.findByText('Почему лимит изменился')).toBeTruthy();
    expect(screen.getByText(/^По плану — 70 ₾ в неделю: 310 ₾ на 31 день\./)).toBeTruthy();
    expect(within(rowOf('☕️ Кафе и рестораны')).getByText('220 ₾')).toBeTruthy();
    expect(within(rowOf('☕️ Кафе и рестораны')).getByText('На этой неделе осталось 44.50 ₾ · до вс')).toBeTruthy();
    // an overspend: at the right, no line of its own
    expect(block('👕 Одежда').slice(1, 4)).toEqual(['450 из 400 ₾', '−50 ₾', 'перерасход']);
    // payments: paid — ✓, otherwise what is left to pay
    expect(block('🏠 Дом и коммуналка').slice(1, 4)).toEqual(['800 ₾', '✓', 'оплачено']);
    expect(within(rowOf('📺 Подписки')).getByText('30 ₾')).toBeTruthy();
    expect(within(rowOf('📺 Подписки')).getByText('осталось оплатить')).toBeTruthy();
  });

  test('outside the plan: the categories without one and the uncategorized, against the share; no «＋ В план» buttons there', async () => {
    // its title: the share's part of the budget
    expect(block('Вне плана · 10% бюджета').slice(1, 3)).toEqual(['380 / 300 ₾ · 127%', 'Перерасход 80 ₾']);
    expect(within(rowOf('🎮 Развлечения')).queryByText('＋ В план')).toBeNull();
    expect(within(rowOf('🎮 Развлечения')).getByText('300 ₾')).toBeTruthy();
    expect(within(rowOf('⚪️ Без категории')).queryByText('＋ В план')).toBeNull();
    expect(screen.getByText('+15 ₾')).toBeTruthy();
  });

  test('5.1.13b a tap on «Без категории» goes straight to its operations, no menu', async () => {
    await tap('⚪️ Без категории');
    // navigated to operations filtered by «Без категории» — the filter chip is active (1 category filter)
    expect(await screen.findByText('Категория · 1')).toBeTruthy();
  });

  test("5.1.12 a tap on a category: no buttons, nowhere to go; its long press's «Операции» — its operations of the month; back returns", async () => {
    await fireEvent.press((await screen.findAllByText('👕 Одежда')).slice(-1)[0], {
      nativeEvent: { pageX: 200, pageY: 500 },
    });
    expect(screen.queryByLabelText('Динамика')).toBeNull();
    expect(screen.queryByText('Категория · 1')).toBeNull();
    await pressAction('👕 Одежда', 'Операции');
    expect(await screen.findByText('Категория · 1')).toBeTruthy();
    expect(screen.getByText('ZARA')).toBeTruthy();
    expect(screen.queryByText('SPAR')).toBeNull();
    await tap('Назад');
    expect(await screen.findByText(/^из 2.460.₾$/)).toBeTruthy();
  });

  test('the refunds without a category open as such', async () => {
    await tap('↩ Возвраты без категории');
    expect(await screen.findByText('Возврат · IKEA')).toBeTruthy();
    expect(screen.queryByText('Перевод · NINO B')).toBeNull();
  });

  test('5.1.20 a long press: «Операции», «В план» (an unplanned one), «Динамика» over the finger; «В план» offers what it spent', async () => {
    expect(screen.getByText('Зажмите категорию — операции, план, динамика, категория')).toBeTruthy();
    await fireEvent(await screen.findByText('🚕 Такси'), 'longPress', { nativeEvent: { pageX: 200, pageY: 500 } });
    expect(await screen.findByLabelText('Операции')).toBeTruthy();
    expect(screen.getByLabelText('Динамика')).toBeTruthy();
    // released in place: the buttons stay for a tap
    await fireEvent(screen.getByText('🚕 Такси'), 'touchEnd');
    expect(screen.getByLabelText('Категория')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('В план'));
    expect(await screen.findByDisplayValue('60')).toBeTruthy();
    await tap('Сохранить');
    expect(await screen.findByText('План «🚕 Такси» сохранён')).toBeTruthy();
    // a category without a kind goes in as a one-off payment: paid by what it spent
    expect(await within(rowOf('🚕 Такси')).findByText('оплачено')).toBeTruthy();
  });

  test('5.1.20 «Категория»: its page', async () => {
    await fireEvent(await screen.findByText('🚕 Такси'), 'longPress', { nativeEvent: { pageX: 200, pageY: 500 } });
    await fireEvent(screen.getByText('🚕 Такси'), 'touchEnd');
    await fireEvent.press(await screen.findByLabelText('Категория'));
    expect(await screen.findByText('В плане')).toBeTruthy();
  });

  test("5.1.20 the finger moved onto «Динамика» and released: its dynamics; moved away — nothing; TalkBack — the row's actions", async () => {
    const row = await screen.findByText('🚕 Такси');
    // away from the buttons: closed, nothing opened
    await fireEvent(row, 'longPress', { nativeEvent: { pageX: 200, pageY: 500 } });
    await fireEvent(row, 'touchMove', { nativeEvent: { pageX: 330, pageY: 650 } });
    await fireEvent(row, 'touchEnd');
    await waitFor(() => expect(screen.queryByLabelText('Динамика')).toBeNull());
    // a cross close around the finger: «Операции» left, «В план» up, «Категория» right, «Динамика» down
    await fireEvent(row, 'longPress', { nativeEvent: { pageX: 200, pageY: 500 } });
    await fireEvent(row, 'touchMove', { nativeEvent: { pageX: 200, pageY: 548 } });
    await fireEvent(row, 'touchEnd');
    expect(await screen.findByText('Нажмите на столбик — сумма месяца')).toBeTruthy();
    await back();
    // on the row (the pressable with the actions), not on its text: the action doesn't bubble
    await screen.findByText('🚕 Такси');
    await fireEvent(rowOf('🚕 Такси'), 'accessibilityAction', {
      nativeEvent: { actionName: 'spending' },
    });
    expect(await screen.findByText('Категория · 1')).toBeTruthy();
  });

  test('the next month: its plan, nothing spent yet, «＋» to add to it; six months ahead, no further', async () => {
    await tap('Следующий месяц');
    expect(await screen.findByText('Ноябрь 2026')).toBeTruthy();
    expect(await screen.findByText('🛒 Продукты')).toBeTruthy();
    expect(screen.getByLabelText('Добавить в план')).toBeTruthy();
    // 5.1.2 nothing spent: the empty ring alone — no cut, legend or «Подробнее»
    expect(screen.getByText('Потрачено')).toBeTruthy();
    expect(screen.queryByText('Категории')).toBeNull();
    expect(screen.queryByText('Разделы')).toBeNull();
    expect(screen.queryByText('Подробнее ›')).toBeNull();
    for (let i = 0; i < 5; i++) await tap('Следующий месяц');
    expect(await screen.findByText('Апрель 2027')).toBeTruthy();
    expect(screen.getByLabelText('Следующий месяц').props.accessibilityState?.disabled).toBe(true);
  });

  test('the previous month: its numbers, its report row', async () => {
    await tap('Предыдущий месяц');
    expect(await screen.findByText('Сентябрь 2026')).toBeTruthy();
    expect(await screen.findByText('Отложено 1 150 ₾ · могли ещё 250 ₾')).toBeTruthy();
    expect(screen.getByText(/^из 1.700.₾$/)).toBeTruthy();
    expect(screen.getByText('Перерасход 150 ₾')).toBeTruthy();
  });

  test('a month without a plan: no report, a hint about the plan, «Бюджет месяца ›»', async () => {
    await tap('Предыдущий месяц');
    await tap('Предыдущий месяц');
    expect(await screen.findByText('Август 2026')).toBeTruthy();
    expect(
      await screen.findByText(
        'Составьте план на месяц, чтобы видеть, сколько осталось по категориям: ＋ — добавить категорию в план.',
      ),
    ).toBeTruthy();
    expect(await screen.findByText('Бюджет месяца ›')).toBeTruthy();
    expect(screen.queryByText(/^Отложено |^Потрачено \d/)).toBeNull();
  });

  test("no «Изменить план ›»: the donut's «из … ₾» and a tap in its hole open the budget sheet, as a long press on «Отложить сразу» does", async () => {
    expect(screen.queryByText('Изменить план ›')).toBeNull();
    expect(await screen.findByText(/^из 2 460.₾$/)).toBeTruthy();
    await tapDonutCenter();
    expect(await screen.findByText('Бюджет месяца')).toBeTruthy();
    await tap('Отмена');
    await waitFor(() => expect(screen.queryByText('Бюджет месяца')).toBeNull());
    await longPress('🔒 Отложено сразу');
    expect(await screen.findByText('Бюджет месяца')).toBeTruthy();
  });

  test('5.1.21 «Траты» / «План» over the ring, «Категории» / «Разделы» under it', async () => {
    // «План»: the budget in the hole, the plan's categories, the share outside it, the savings
    await tap('План');
    expect(await screen.findByText('Бюджет')).toBeTruthy();
    expect(screen.getByText('3 000 ₾')).toBeTruthy();
    // by sections: their names with the share of the budget; a tap — its plan and how much of it is spent
    await tap('Разделы');
    const legend = () => {
      const t = texts();
      const i = t.indexOf('Разделы');
      return t.slice(i + 1, i + 7);
    };
    expect(legend()).toEqual(['Без раздела', '72%', 'Вне плана', '10%', 'Сбережения', '18%']);
    await tap('Вне плана');
    expect(await screen.findByText('10% бюджета')).toBeTruthy();
    expect(screen.getByText('потрачено 127%')).toBeTruthy();
    // «Траты» by sections: the spending's shares
    await tap('Траты');
    await waitFor(() => expect(screen.queryByText('Бюджет')).toBeNull());
    expect(legend().slice(0, 4)).toEqual(['Без раздела', '81%', 'Вне плана', '19%']);
    // by categories: the biggest, the rest in one line
    await tap('Категории');
    expect(legend()[0]).toBe('🏠 Дом и коммуналка');
  });

  test('5.1.21a «Подробнее» under the legend: «Распределение бюджета» — every piece of the plan, by sections too', async () => {
    await tap('Подробнее ›');
    expect(await screen.findByText('Распределение бюджета')).toBeTruthy();
    expect(screen.getByText('Свободно')).toBeTruthy();
    await tap('Разделы');
    expect(await screen.findByText(/^Вне плана · 10%$/)).toBeTruthy();
    expect(screen.getByText(/^Сбережения · 18%$/)).toBeTruthy();
  });

  test("5.1.22 «Зажмите категорию — …»: gone once a long press's button is used", async () => {
    expect(screen.getByText('Зажмите категорию — операции, план, динамика, категория')).toBeTruthy();
    await pressAction('🛒 Продукты', 'Операции');
    await back();
    await screen.findByText(/^из 2.460.₾$/);
    expect(screen.queryByText('Зажмите категорию — операции, план, динамика, категория')).toBeNull();
  });

  test('5.1.23 «＋» stays while scrolling either way', async () => {
    const list = screen.getByTestId('month-stats');
    const at = async (y: number) =>
      await fireEvent.scroll(list, {
        nativeEvent: {
          contentOffset: { y },
          contentSize: { height: 3000, width: 400 },
          layoutMeasurement: { height: 800, width: 400 },
        },
      });
    expect(screen.getByLabelText('Добавить в план')).toBeTruthy();
    await at(300);
    expect(screen.getByLabelText('Добавить в план')).toBeTruthy();
    await at(100);
    expect(screen.getByLabelText('Добавить в план')).toBeTruthy();
  });
});

describe('5.1 transfers and "Пополнение счёта"', () => {
  beforeEach(async () => {
    await openApp(async () => {
      await planned();
      const transfers = (await getTransferTypeId())!;
      const mom = await createCategory('Маме', '👩', transfers);
      const debts = await createCategory('Долги', '🤝', transfers);
      // sent 300, 200 back: −100; sent 100, 400 back: +300 (more came back)
      await buy('NINO B', 300, on(3), mom, { kind: 'transfer' });
      await buy('NINO B', 200, on(4), mom, { kind: 'deposit' });
      await buy('GIO K', 100, on(5), debts, { kind: 'transfer' });
      await buy('GIO K', 400, on(6), debts, { kind: 'deposit' });
      // money from crypto: "Пополнение счёта", not spending
      await buy('P2P', 2752, on(7), null, { kind: 'deposit' });
      // an ordinary category: a purchase, 82 sent for it and the 82 back — the deposit is subtracted there too
      const nails = await createCategory('Маникюр', '💅', null);
      await buy('INTOVIEW', 140, on(2), nails);
      await buy('Перевод', 82, on(7), nails, { kind: 'transfer' });
      await buy('DEMID RIABOV', 82, on(8), nails, { kind: 'deposit' });
    });
    await tap('Статистика');
    await screen.findByText(/^из 2.460.₾$/);
  });

  test('a transfer category carries its sign: sent more "−", more came back "+" (not spent, no "＋ В план"); a deposit put in any category is subtracted from it', async () => {
    expect(within(rowOf('👩 Переводы: Маме')).getByText('−100 ₾')).toBeTruthy();
    expect(within(rowOf('🤝 Переводы: Долги')).getByText('+300 ₾')).toBeTruthy();
    expect(within(rowOf('🤝 Переводы: Долги')).queryByText('＋ В план')).toBeNull();
    // outside the plan: the −100 and the 140 of «Маникюр» (140 + 82 − 82)
    expect(within(rowOf('💅 Маникюр')).getByText('140 ₾')).toBeTruthy();
    expect(block('Вне плана · 10% бюджета').slice(1, 3)).toEqual(['620 / 300 ₾ · 207%', 'Перерасход 320 ₾']);
    expect(texts()).not.toContain('💳 Пополнение счёта');
  });
});

describe('5.2–5.3 a day, a week, a year', () => {
  beforeEach(openStats);

  test("a week: by the limits' rhythm; a weekly limit over its week; outside the plan", async () => {
    await period('За неделю');
    expect(await screen.findByText('12 окт 2026 – 18 окт 2026')).toBeTruthy();
    const t = texts();
    expect(t).toContain('Дневные лимиты');
    expect(t).toContain('Недельные лимиты');
    // the days' share of the month's plan, rebalanced: (620 − 220) / 20 × 7
    expect(block('🛒 Продукты').slice(1, 4)).toEqual(['85', ' / 140 ₾ · 61%', '20 ₾ → 24.23 ₾ Осталось 55 ₾ · до вс']);
    expect(block('☕️ Кафе и рестораны').slice(1, 4)).toEqual([
      '50',
      ' / 94.50 ₾ · 53%',
      '94.50 ₾ → 118.46 ₾ Осталось 44.50 ₾ · до вс',
    ]);
    expect(screen.getByText('320 ₾')).toBeTruthy();
    // the month's limit and the obligatory ones can't be judged by a week: not spent this week, not listed
    expect(screen.queryByText('👕 Одежда')).toBeNull();
  });

  test('a day: its daily limit, an overspend', async () => {
    await period('За день');
    expect(await screen.findByText('15 окт 2026')).toBeTruthy();
    expect(block('🛒 Продукты').slice(1, 4)).toEqual(['25', ' / 20 ₾ · 125%', '20 ₾ → 19.69 ₾ Перерасход 5 ₾']);
    // tomorrow isn't there yet
    await tap('Предыдущий период');
    expect(await screen.findByText('14 окт 2026')).toBeTruthy();
  });

  test('a year: the structure and the average over its full months with data', async () => {
    await period('За год');
    expect(await screen.findByText('2026')).toBeTruthy();
    expect(await screen.findByText('В среднем 1 850 ₾ в месяц (1 полный месяц)')).toBeTruthy();
    expect(block('🏠 Дом и коммуналка').slice(1, 3)).toEqual(['1 600 ₾ ', '38% всех трат']);
  });

  test("a day from the operations' day header", async () => {
    await tap('Операции');
    await tap('Траты за день: Сегодня');
    expect(await screen.findByText('15 окт 2026')).toBeTruthy();
    expect(screen.getByText('за день')).toBeTruthy();
  });
});

describe('5.4–5.6 hidden amounts, the currency, the warning', () => {
  beforeEach(openStats);

  test('the eye hides the amounts, the % stay; remembered', async () => {
    await tap('Скрыть суммы бюджета');
    await waitFor(() => expect(screen.queryByText('1 645 / 2 160 ₾ · 76%')).toBeNull());
    expect(screen.getAllByText('76%').length).toBeGreaterThan(0);
    expect(screen.getAllByText('49% плана').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/^\d+% трат$/).length).toBeGreaterThan(0);
    // the lines under the bars: what's left as a share of the limit, an overspend just named — no amounts
    const lines = texts().filter((t) => /осталось|сэкономлено|перерасход|лимит/i.test(t));
    expect(lines.filter((t) => /₾/.test(t))).toEqual([]);
    expect(lines.some((t) => /^Осталось \d+% · до /.test(t))).toBe(true);
    // a row's right: what is left of its plan as a share
    expect(block('🛒 Продукты').slice(1, 4)).toEqual(['49% плана', '51%', 'осталось']);
    // the week too: the limits' lines and the sections' totals
    await period('За неделю');
    await screen.findAllByText(/^\d+% плана$/);
    const week = texts().filter((t) => /осталось|сэкономлено|перерасход|лимит/i.test(t));
    expect(week.filter((t) => /₾/.test(t))).toEqual([]);
    expect(week.some((t) => /осталось \d+%/i.test(t))).toBe(true);
    expect(await getSetting('hide_amounts')).toBe('1');
  });

  test("a weekly limit over its month's plan: of the month's plan, as its overspend line says — shown and hidden", async () => {
    await openApp(async () => {
      await planned();
      const taxi = await createCategory('Такси', '🚕', null);
      await setPlanAmount(currentYm(), taxi, 5000, 'limit', 'GEL', 'week');
      await buy('BOLT', 50, on(3), taxi);
      await buy('BOLT', 12.2, on(15, 9), taxi);
      const cinema = await createCategory('Кино', '🎬', null);
      await setPlanAmount(currentYm(), cinema, 3000, 'limit', 'GEL', 'week');
      await buy('KINO', 40, on(13), cinema);
    });
    await tap('Статистика');
    await period('За неделю');
    // the section: both months against both plans, 102.20 of 80
    expect(await screen.findByText('Перерасход плана месяца')).toBeTruthy();
    const t = texts();
    expect(t[t.indexOf('Перерасход плана месяца') + 1]).toBe('102.20 / 80 ₾ · 128%');
    // 62.20 of 50 this month, not today's 12.20 of the week's or the day's share of the limit
    const row = () => {
      const t = texts();
      const i = t.indexOf('🚕 Такси');
      return t.slice(i, i + 4);
    };
    for (const name of ['За неделю', 'За день']) {
      await period(name);
      await screen.findByText('Перерасход плана месяца');
      expect(row()).toEqual(['🚕 Такси', '62.20', ' / 50 ₾ · 124%', 'Перерасход на октябрь 12.20 ₾']);
    }
    await tap('Скрыть суммы бюджета');
    expect(await screen.findByText('124% плана')).toBeTruthy();
    // the overspend just named
    expect(row().slice(0, 3)).toEqual(['🚕 Такси', '124% плана', 'Перерасход на октябрь']);
  });

  test("the currency: the stats in dollars by the day's rate", async () => {
    const db = await getDb();
    for (let d = 1; d <= 15; d++)
      await db.run("INSERT OR REPLACE INTO fx_rates (date, currency, gel_per_unit) VALUES (?, 'USD', 2.5)", [
        `2026-10-${String(d).padStart(2, '0')}`,
      ]);
    await openMenu('Настройки');
    await tap('$ USD');
    await backToTabs();
    await act(() => new Promise((r) => setTimeout(r, 100)));
    expect(await screen.findByText(/^из 984.\$$/)).toBeTruthy();
    expect(await getSetting('display_currency')).toBe('USD');
  });

  test("5.6.1a the warning: the current month's stats only — not a past month, not the year", async () => {
    expect(screen.getByText(/^⚠ Вне плана потрачено/)).toBeTruthy();
    await tap('Предыдущий месяц');
    await waitFor(() => expect(screen.queryByText(/^⚠ Вне плана потрачено/)).toBeNull());
    await tap('Следующий месяц');
    expect(await screen.findByText(/^⚠ Вне плана потрачено/)).toBeTruthy();
    await tap('Выбрать период');
    await tap('За год');
    await waitFor(() => expect(screen.queryByText(/^⚠ Вне плана потрачено/)).toBeNull());
  });

  test('the warning: spending outside the plan past its share; ✕ hides it', async () => {
    expect(
      screen.getByText('⚠ Вне плана потрачено 380 ₾ — на 80 ₾ больше, чем выделено на траты вне плана'),
    ).toBeTruthy();
    await tap('Скрыть предупреждение');
    await waitFor(() => expect(screen.queryByText(/^⚠ Вне плана/)).toBeNull());
  });
});

describe("5.5.4 a plan in another currency: in it, whatever the stats' currency", () => {
  /** USD 2.7 ₾ on 1–10 October, 2.5 ₾ after (the plan's rate: today's) */
  async function rates() {
    const db = await getDb();
    for (let d = 1; d <= 15; d++) {
      await db.run("INSERT OR REPLACE INTO fx_rates (date, currency, gel_per_unit) VALUES (?, 'USD', ?)", [
        `2026-10-${String(d).padStart(2, '0')}`,
        d <= 10 ? 2.7 : 2.5,
      ]);
    }
  }
  const id = async (name: string) =>
    (await (await getDb()).get<{ id: number }>('SELECT id FROM categories WHERE name = ?', [name]))!.id;

  test("a category planned in $: spent / plan in $, each spending on its day's rate — paid exactly, no overspend", async () => {
    await openApp(async () => {
      await planned();
      await rates();
      // 60 ₾ on the 11th (24 $) and 6 $ on the 1st: 30 $ of 30 $; in ₾ it'd be 76.20 of 75
      const taxi = await id('Такси');
      await setPlanAmount(currentYm(), taxi, 3000, 'limit', 'USD', 'month');
      await buy('UBER', 6, on(1, 12), taxi, { currency: 'USD' });
    });
    await tap('Статистика');
    await screen.findByText('🚕 Такси');
    expect(block('🚕 Такси').slice(0, 4)).toEqual(['🚕 Такси', '30 из 30 $', '0 $', 'осталось']);
  });

  test('a fund in $: spent from it in $', async () => {
    await openApp(async () => {
      await planned();
      await rates();
      await setFund(currentYm(), await id('Развлечения'), {
        target_minor: 100000,
        currency: 'USD',
        due: '2027-06-30',
        start_minor: 50000,
      });
    });
    await tap('Статистика');
    // CINEMA 300 ₾ on the 12th: 120 $, under its part of «Сбережения»
    expect(await screen.findByText('потрачено 120\u00a0$ из копилки')).toBeTruthy();
  });

  test("«Сбережения» in the budget's currency (₾) with the stats in $", async () => {
    await openApp(async () => {
      await planned();
      await rates();
    });
    await openMenu('Настройки');
    await tap('$ USD');
    await backToTabs();
    await tap('Статистика');
    expect(await screen.findByText('410\u00a0₾')).toBeTruthy();
  });
});

describe('5.6 the warnings about the locked savings', () => {
  // budget 3 000, 300 locked: 2 700 may be spent; 2 010 spent
  beforeEach(openStats);
  /** spent now on Продукты, the open screens told */
  const spend = async (lari: number) =>
    await act(async () => {
      const c = (await (await getDb()).get<{ id: number }>("SELECT id FROM categories WHERE name = 'Продукты'"))!.id;
      await buy('SPAR', lari, Math.floor(Date.now() / 1000) - 60, c);
      emitTransactionsChanged();
    });

  // 💰 has 110 left: the plan's categories and the share outside them are 130 past their plan; Продукты has 315 left
  test('near them: 10% of what may be spent left, the overspend within 💰', async () => {
    expect(screen.queryByText(/До отложенного/)).toBeNull();
    await spend(420);
    expect(await screen.findByText(/До отложенного осталось 270 ₾ — дальше траты пойдут из сбережений/)).toBeTruthy();
    expect(screen.queryByText(/Перерасход зашёл/)).toBeNull();
  });
  test('into them: the overspend past 💰, part by part in the sheet', async () => {
    await spend(500);
    expect(await screen.findByText('⚠ Перерасход зашёл в сбережения: −75 ₾ · Подробнее ›')).toBeTruthy();
    expect(screen.queryByText(/До отложенного/)).toBeNull();
    await tap('Перерасход: подробнее');
    expect(await screen.findByText('Сбережения меньше на 315 ₾')).toBeTruthy();
    expect(screen.getByText('Эти категории потратили больше плана. Если дальше тратить по плану:')).toBeTruthy();
    expect(screen.getByText('💰 сэкономлено 0 ₾ из 240 ₾')).toBeTruthy();
    expect(screen.getByText('🔒 отложено 225 ₾ из 300 ₾')).toBeTruthy();
    expect(screen.queryByText(/из прошлых сбережений/)).toBeNull();
    // a category of it: its amount in the plan to change (this sheet gives way to it)
    await act(async () => fireEvent.press(screen.getByLabelText('План: Продукты')));
    expect(await screen.findByDisplayValue('620')).toBeTruthy();
    await tap('Отмена');
    await spend(400);
    expect(await screen.findByText('⚠ Перерасход зашёл в сбережения: −475 ₾ · Подробнее ›')).toBeTruthy();
    await tap('Перерасход: подробнее');
    expect(await screen.findByText('🔒 отложено 0 ₾ из 300 ₾')).toBeTruthy();
    expect(screen.getByText('из прошлых сбережений уйдёт 175 ₾')).toBeTruthy();
  });
  // 5.6.6: outside the plan 80 ₾ past the share, 200 more spent outside it — 280; Продукты 315 ₾ left, Кафе 220 ₾
  test('«Покрыть из плана ›»: a limit with something left gives what is past the share; «Отменить»', async () => {
    await act(async () => {
      await buy('Kiosk', 200, Math.floor(Date.now() / 1000) - 60, null);
      emitTransactionsChanged();
    });
    // 330 past the plan: 💰 240, then 90 of 🔒
    expect(await screen.findByText('Перерасход взял 90 ₾ ')).toBeTruthy();
    await tap('Перерасход: подробнее');
    expect(await screen.findByText('Сбережения меньше на 330 ₾')).toBeTruthy();
    await tap('Покрыть из плана ›');
    expect(await screen.findByText('Траты вне плана больше доли на 280 ₾. Из какой категории взять?')).toBeTruthy();
    expect(screen.getByText('план 620 ₾ · осталось 315 ₾')).toBeTruthy();
    expect(screen.getByText('план 310 ₾ · осталось 220 ₾')).toBeTruthy();
    await tap('Взять из «Продукты»');
    expect(await screen.findByText('Перерасход вне плана покрыт — из «Продукты»')).toBeTruthy();
    // only Одежда is past its plan now: within 💰, 🔒 as planned
    await waitFor(() => expect(screen.queryByText(/^Перерасход взял/)).toBeNull());
    await tap('Отменить');
    expect(await screen.findByText('Перерасход взял 90 ₾ ')).toBeTruthy();
  });
  test('hidden with ✕ until something new', async () => {
    await spend(420);
    await screen.findByText(/До отложенного осталось/);
    await tap('Скрыть предупреждение');
    await waitFor(() => expect(screen.queryByText(/До отложенного/)).toBeNull());
    await spend(80);
    expect(await screen.findByText(/Перерасход зашёл в сбережения/)).toBeTruthy();
  });
});

describe('periods without spending, a plan, a rate', () => {
  const period = async (name: string) => {
    await tap('Выбрать период');
    await tap(name);
  };

  test('a month without spending', async () => {
    await openApp();
    await tap('Статистика');
    expect(await screen.findByText('В этом месяце трат нет.')).toBeTruthy();
  });
  test('a day without spending', async () => {
    await openApp();
    await tap('Статистика');
    await period('За день');
    expect(await screen.findByText('За этот период трат нет.')).toBeTruthy();
  });
  test('a whole month of one\'s own without a plan: only the structure (a day or a week puts it all "Вне плана")', async () => {
    await openApp(ops);
    await tap('Статистика');
    await period('Свой период');
    // the calendar comes up once the period list has slid away
    await screen.findByText('Показать');
    await tap('‹');
    await tap('#day-2026-09-01');
    await tap('#day-2026-09-30');
    await tap('Показать');
    expect(await screen.findByText('1 сен 2026 – 30 сен 2026')).toBeTruthy();
    expect(await screen.findByText('Плана на эти дни нет — показана только структура трат.')).toBeTruthy();
  });
  test('spending in a currency without a rate (offline): said, not counted', async () => {
    await openApp(ops);
    await tap('Статистика');
    expect(await screen.findByText('Не учтено — нет курса валюты (нужен интернет): 10.00 $')).toBeTruthy();
  });
  test('a year without a full month of data: no average', async () => {
    await openApp(async () => {
      await buy('SPAR', 10, on(10), null);
    });
    await tap('Статистика');
    await period('За год');
    expect(await screen.findByText('Для среднего в месяц нужен хотя бы один полный месяц с данными.')).toBeTruthy();
  });
});

test('5.1.17: an operation coming while the stats are open — the numbers follow at once', async () => {
  await openStats();
  const before = block('🛒 Продукты');
  const d = new Date();
  const p2 = (n: number) => String(n).padStart(2, '0');
  const when = `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
  await act(async () => {
    await ingestSms({ sender: 'TBC', body: `100.00GEL\n(*1234)\nSPAR\n${when}`, timestamp: Date.now() });
  });
  await waitFor(() => expect(block('🛒 Продукты')).not.toEqual(before));
  expect(await screen.findByText(/^из 2.460.₾$/)).toBeTruthy();
});

test('5.2.9: ⓘ under a limit — what it means in words; «Как посчитано ›» shows the formula, «Скрыть расчёт ⌃» folds it; «Понятно»', async () => {
  await openStats();
  await period('За неделю');
  await tap(within(rowOf('☕️ Кафе и рестораны')).getByLabelText('Как считается категория'));
  const sheet = () => {
    const all = screen.getAllByTestId('open-sheet');
    return within(all[all.length - 1]);
  };
  await waitFor(() => expect(sheet().getByText('Как посчитано ›')).toBeTruthy());
  expect(sheet().getAllByText(/Кафе и рестораны/).length).toBeGreaterThan(0);
  const shown = () => sheet().queryAllByText(/=/).length;
  const folded = shown();
  await tap('Как посчитано ›');
  await waitFor(() => expect(shown()).toBeGreaterThan(folded));
  await tap('Скрыть расчёт ⌃');
  await waitFor(() => expect(shown()).toBe(folded));
  expect(sheet().getByText('Как посчитано ›')).toBeTruthy();
  await tap('Понятно');
  await waitFor(() => expect(screen.queryByText('Как посчитано ›')).toBeNull());
});
