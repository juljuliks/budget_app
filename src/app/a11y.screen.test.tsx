// Accessibility (REFACTOR_PLAN.md stage 7): what is tapped says what it is, and a small one is easy to hit — its size
// with hitSlop at least 44 pt (one sized by its content is bigger than its text and is not checked).
import { StyleSheet } from 'react-native';
import { backToTabs, openApp, openMenu, openNextMonth, openSettings, screen, tap } from '@tests/app/app';
import { planned } from '@tests/e2e/seeds';

const MIN = 44;
/**
 * A calendar's days (MonthGrid): cells side by side, a bigger area would cover the neighbours — at least 24 (WCAG 2.5.8,
 * the cells adjoin).
 */
const GRID = { name: /^\d{1,2}$/, min: 24 };

type Node = { type: unknown; props: Record<string, unknown>; children: unknown[] };
type Insets = { top?: number; bottom?: number; left?: number; right?: number };

const slopOf = (s: unknown): Required<Insets> => {
  if (typeof s === 'number') return { top: s, bottom: s, left: s, right: s };
  const i = (s ?? {}) as Insets;
  return { top: i.top ?? 0, bottom: i.bottom ?? 0, left: i.left ?? 0, right: i.right ?? 0 };
};

/** a pressable's name for the report: its label, or the first text inside */
function nameOf(n: Node): string {
  if (typeof n.props.accessibilityLabel === 'string') return n.props.accessibilityLabel;
  const walk = (c: unknown): string =>
    typeof c === 'string' ? c : c && typeof c === 'object' ? ((c as Node).children ?? []).map(walk).join('') : '';
  return walk(n).slice(0, 30);
}

/** what can be tapped on the screen (a touchable's host view) */
const pressables = () =>
  screen.container.queryAll(
    (n) => typeof n.type === 'string' && typeof n.props.onClick === 'function' && n.props.accessible !== false,
  ) as unknown as Node[];

/** the pressables on the screen drawn smaller than MIN on a side, hitSlop counted */
function small(where: string): string[] {
  return pressables().flatMap((n) => {
    const st = StyleSheet.flatten(n.props.style as never) as { width?: unknown; height?: unknown } | undefined;
    const slop = slopOf(n.props.hitSlop);
    const w = typeof st?.width === 'number' ? st.width + slop.left + slop.right : Infinity;
    const h = typeof st?.height === 'number' ? st.height + slop.top + slop.bottom : Infinity;
    const min = GRID.name.test(nameOf(n)) ? GRID.min : MIN;
    return w < min || h < min ? [`${where}: «${nameOf(n)}» ${w}×${h}`] : [];
  });
}

/** the pressables with no role: a screen reader can't say what they are */
function noRole(where: string): string[] {
  return pressables()
    .filter((n) => !n.props.accessibilityRole && !n.props.role)
    .map((n) => `${where}: «${nameOf(n)}»`);
}

test('9.14 what is tapped has a role and a press area of at least 44 pt', async () => {
  const found: string[] = [];
  const check = (where: string) => found.push(...small(where), ...noRole(where));
  await openApp(planned);
  check('Операции');
  await tap('Статистика');
  await screen.findByText(/^из 2.460.₾$/);
  check('Статистика');
  await openNextMonth();
  check('План следующего месяца');
  await openSettings();
  check('Настройки, Бюджет');
  await tap('Банки');
  check('Настройки, Банки');
  await tap('Приложение');
  check('Настройки, Приложение');
  await backToTabs();
  await openMenu('Категории');
  check('Категории');
  await backToTabs();
  await openMenu('Мерчанты');
  check('Мерчанты');
  await backToTabs();
  await openMenu('Компоненты');
  check('Компоненты');
  expect(found).toEqual([]);
});
