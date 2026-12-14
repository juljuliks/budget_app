// 6.6.11–6.6.13 «Итоги месяца» round trips: September closed with its answers, «Изменить итоги» → other answers, then
// «Изменить итоги» → the first answers again: the database as after the first close (`dbState`). Today: 15 October 2026;
// the seed `planned` — September's budget 3 000 ₾, 1 850 ₾ spent (1 150 ₾ left), not closed; 6.6.12 — as 6.6.2 (🔒 500 ₾,
// a fund of 300 ₾ a month, BOLT 1 500 ₾: 1 150 ₾ over).
// covers: features/month-close
import { act } from '@testing-library/react-native';
import { back, openApp, openHistoryPage, screen, tap } from '@tests/app/app';
import { dbState } from '@tests/app/dbState';
import { buy, category, on, planned } from '@tests/e2e/seeds';
import { setFund, setPlanBudget } from '@/db/plans';

/** When the month was closed (each «Отчёт за сентябрь» stamps it anew), not what was answered. */
const CLOSED_AT = { ignore: ['month_closes.closed_at'] };
const m = (s: string) => s.replace(/ /g, ' ');

/** «История по месяцам» → September's «Подвести итоги ›» / «Изменить итоги ›»: its sheet. */
async function openClose(link: 'Подвести итоги ›' | 'Изменить итоги ›') {
  await tap(link);
  expect(await screen.findByText('Итоги · Сентябрь 2026')).toBeTruthy();
}

/** «Отчёт за сентябрь»: closed, its report's page; back — the History. */
async function finish() {
  await tap('Отчёт за сентябрь');
  expect(await screen.findByTestId('month-report')).toBeTruthy();
  await back();
  expect(await screen.findByText('Изменить итоги ›')).toBeTruthy();
}

async function openHistory() {
  await openApp(planned);
  await tap('Статистика');
  await openHistoryPage();
  await openClose('Подвести итоги ›');
}

/** «Сколько удалось отложить?» answered anew: «Изменить», then «Да, …» or «Другая сумма» typed. */
async function putAside(answer: string) {
  await tap('Изменить: Отложено');
  if (answer.startsWith('Да')) await tap(m(answer));
  else {
    await tap('Другая сумма');
    await act(() => {
      screen.getByLabelText('Отложено').props.onChangeText(answer);
    });
    await tap('Готово');
  }
}

/** «Чем покрыть?» answered, «Далее»: the savings' step. */
async function coverOver(how: 'Из бюджета октября' | 'Из сбережений сентября') {
  await tap(how);
  await tap('Далее');
  expect(await screen.findByText('Шаг 2 из 2 · Сбережения')).toBeTruthy();
}

describe('6.6 round trips: «Изменить итоги» and back', () => {
  test('6.6.11: «Да, 1 150 ₾», then «Другая сумма» 400, then «Да, 1 150 ₾» again — as after the first close', async () => {
    await openHistory();
    await tap(m('Да, 1 150 ₾'));
    await finish();
    const closed = await dbState(CLOSED_AT);
    await openClose('Изменить итоги ›');
    await putAside('400');
    expect(await screen.findByText(m('✓ Отложено 400 ₾'))).toBeTruthy();
    await finish();
    await openClose('Изменить итоги ›');
    await putAside('Да, 1 150 ₾');
    expect(await screen.findByText(m('✓ Отложено 1 150 ₾'))).toBeTruthy();
    await finish();
    expect(await dbState(CLOSED_AT)).toEqual(closed);
  });

  test('6.6.12: an overspend «Из бюджета октября», then «Из сбережений сентября», then from October again — as after the first close', async () => {
    await openApp(async () => {
      // 6.6.2: 🔒 500 ₾, a fund «🏖 Отпуск» of 300 ₾ a month, BOLT 1 500 ₾ — 1 150 ₾ over
      await planned();
      const holiday = await category('Отпуск', '🏖');
      await setPlanBudget('2026-09', 300000, 'GEL', 0, true, 50000);
      await setFund(
        '2026-09',
        holiday,
        { target_minor: 150000, currency: 'GEL', due: '2027-01-31', start_minor: 0 },
        '2026-09',
      );
      await buy('BOLT', 1500, on(20, 12, 1), await category('Такси', '🚕'));
    });
    await tap('Статистика');
    await openHistoryPage();
    await openClose('Подвести итоги ›');
    await coverOver('Из бюджета октября');
    await tap(m('Да, 800 ₾'));
    await finish();
    const closed = await dbState(CLOSED_AT);
    // from the savings: 🔒 and the fund's 300 take it — nothing put aside, the fund short
    await openClose('Изменить итоги ›');
    await coverOver('Из сбережений сентября');
    expect(await screen.findByText('✕ Не отложено')).toBeTruthy();
    expect(screen.getByText(/^перерасход −300/)).toBeTruthy();
    await finish();
    await openClose('Изменить итоги ›');
    await coverOver('Из бюджета октября');
    await putAside('Да, 800 ₾');
    expect(await screen.findByText(m('300 ₾ ✓'))).toBeTruthy();
    await finish();
    expect(await dbState(CLOSED_AT)).toEqual(closed);
  });

  test('6.6.13: what was left carried to October, then «В сбережения» («Да, 1 150 ₾»), then carried again — as after the first close', async () => {
    await openHistory();
    await tap(/Перенести на октябрь$/);
    await finish();
    const closed = await dbState(CLOSED_AT);
    // October's «➕ Остаток сентября» → «В сбережения»: what was put aside asked in September's «Итоги»
    await back();
    await tap(/^➕ Остаток сентября/);
    await tap('В сбережения');
    await tap('Сохранить');
    expect(await screen.findByText('Итоги · Сентябрь 2026')).toBeTruthy();
    await tap(m('Да, 1 150 ₾'));
    expect(await screen.findByText(m('✓ Отложено 1 150 ₾'))).toBeTruthy();
    await tap('Отчёт за сентябрь');
    expect(await screen.findByTestId('month-report')).toBeTruthy();
    await back();
    await openHistoryPage();
    await openClose('Изменить итоги ›');
    await tap(/Перенести на октябрь$/);
    await finish();
    expect(await dbState(CLOSED_AT)).toEqual(closed);
    // carried, nothing else to put aside: «Изменить итоги ›» still has «Сбережения» — where it went, «В сбережения»
    await openClose('Изменить итоги ›');
    expect(await screen.findByText(/^перенесено на октябрь/)).toBeTruthy();
    expect(screen.queryByText('Вопросов о сентябре нет')).toBeNull();
    expect(screen.queryByText('Сколько удалось отложить?')).toBeNull();
    await tap(/В сбережения$/);
    expect(await screen.findByText(m('Да, 1 150 ₾'))).toBeTruthy();
    await tap(/Перенести на октябрь$/);
    await finish();
    expect(await dbState(CLOSED_AT)).toEqual(closed);
  });
});
