// D1 (REFACTOR_PLAN.md): how many renders the key screens make on an action — «Операции» scrolled and selecting,
// «Статистика» switching its tab, the budget's sheet while typing. The numbers at the start of the refactor are in
// docs/refactor/renders-before.txt (RENDERS_OUT=<file> writes them); after stage 6 — renders-after.txt, and MAX below.
import fs from 'fs';
import { act, fireEvent } from '@testing-library/react-native';
import { countRenders, longPress, openApp, openBudget, openMenu, Renders, screen, scrollTo, tap } from '@tests/app/app';
import { base, ops } from '@tests/e2e/seeds';

const measured: [string, Renders][] = [];

afterAll(() => {
  const out = process.env.RENDERS_OUT;
  if (!out) return;
  const lines = measured.flatMap(([name, r]) => [
    `${name}: ${r.total}`,
    ...r.top(12).map(([c, n]) => `  ${String(n).padStart(5)}  ${c}`),
  ]);
  fs.writeFileSync(out, `${lines.join('\n')}\n`);
});

/**
 * The most renders an action may take (stage 6: the numbers after it, ≈ 10% over): more — something started redrawing
 * what it didn't (a handler made anew each render, a memo lost). Lower them when the code gets lighter.
 */
const MAX = {
  // nothing listens to the scroll (the «＋» stays): none
  'Операции — прокрутка вниз и вверх': 0,
  'Операции — вторая страница': 2600,
  'Операции — выбор: зажать SPAR, тап WOLT': 2400,
  'Статистика — вкладки «План» и «Траты»': 820,
  // 577 since «🔒 Отложить сразу» is a field of its own (its % follows each digit of the amount)
  'Бюджет месяца — ввод 3000 по цифре': 640,
  'Мерчанты — выбор: зажать SPAR, тап ZARA': 380,
};

async function measure(name: keyof typeof MAX, action: () => unknown) {
  const r = await countRenders(action);
  measured.push([name, r]);
  // the components that rendered most, in the message: where to look
  expect({ name, total: r.total, top: r.total > MAX[name] ? r.top(8) : [] }).toEqual({ name, total: r.total, top: [] });
  expect(r.total).toBeLessThanOrEqual(MAX[name]);
  return r;
}

test('«Операции»: scrolled down and up, then to the next page', async () => {
  await openApp(ops);
  await screen.findByText('SPAR');
  const at = async (y: number) =>
    await fireEvent.scroll(screen.getByTestId('operations-list'), {
      nativeEvent: {
        contentOffset: { y },
        contentSize: { height: 3000, width: 400 },
        layoutMeasurement: { height: 800, width: 400 },
      },
    });
  // «＋» stays either way: a scroll redraws nothing
  await measure('Операции — прокрутка вниз и вверх', async () => {
    await at(300);
    expect(screen.getByLabelText('Добавить операцию')).toBeTruthy();
    await at(100);
    expect(screen.getByLabelText('Добавить операцию')).toBeTruthy();
  });
  const r = await measure('Операции — вторая страница', () => scrollTo('operations-list', 'OLDSHOP'));
  expect(r.of('TransactionItem')).toBeGreaterThan(0);
});

test('«Операции»: selecting', async () => {
  await openApp(ops);
  await screen.findByText('SPAR');
  const r = await measure('Операции — выбор: зажать SPAR, тап WOLT', async () => {
    await longPress('SPAR');
    await screen.findByText('Выбрано: 1');
    await tap('WOLT');
    await screen.findByText('Выбрано: 2');
  });
  expect(r.total).toBeGreaterThan(0);
});

test('«Статистика»: «План», then «Траты»', async () => {
  await openApp(base);
  await tap('Статистика');
  await screen.findByLabelText('Добавить в план');
  const r = await measure('Статистика — вкладки «План» и «Траты»', async () => {
    await tap('План');
    await tap('Траты');
    await screen.findByLabelText('Добавить в план');
  });
  expect(r.total).toBeGreaterThan(0);
});

test("the budget's sheet: typing 3000", async () => {
  await openApp(base);
  await tap('Статистика');
  await screen.findByLabelText('Добавить в план');
  await openBudget();
  const input = screen.getByPlaceholderText('0');
  // its reads (the settings' %, the plan) done first: under a loaded machine they'd land while typing and count too
  await act(() => new Promise((done) => setTimeout(done, 500)));
  const r = await measure('Бюджет месяца — ввод 3000 по цифре', async () => {
    for (const t of ['3', '30', '300', '3000']) await fireEvent.changeText(input, t);
    await screen.findByDisplayValue('3000');
  });
  expect(r.total).toBeGreaterThan(0);
});

test('«Мерчанты»: selecting', async () => {
  await openApp(ops);
  await openMenu('Мерчанты');
  await screen.findByText('SPAR');
  await measure('Мерчанты — выбор: зажать SPAR, тап ZARA', async () => {
    await longPress('SPAR');
    await screen.findByText('Выбрано: 1');
    await tap('ZARA');
    await screen.findByText('Выбрано: 2');
  });
});
