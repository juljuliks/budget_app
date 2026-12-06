// The theme's contrast (REFACTOR_PLAN.md stage 7): a text token reads at least 4.5:1 on the grounds it is drawn on
// (WCAG AA), a line or a dot that shows a state — at least 3:1.
import fs from 'fs';
import path from 'path';
import { colors, markColors } from '@/shared/theme/theme';

type Token = keyof typeof colors;

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** text on the page and on cards: on both grounds */
const TEXT: Token[] = [
  'text',
  'textSecondary',
  'muted',
  'accent',
  'accentStrong',
  'income',
  'warn',
  'warnText',
  'danger',
  'savingsText',
  'fund',
  'fundText',
  'impulseText',
];

/** text on its own ground: [text, ground] */
const ON: Array<[Token, Token]> = [
  ['onAccent', 'accent'],
  ['onAccent', 'income'],
  ['onAccent', 'danger'],
  ['onAccent', 'fund'],
  ['bg', 'muted'],
  ['accent', 'accentBg'],
  ['muted', 'accentBg'],
  ['accentStrong', 'accentSoft'],
  ['text', 'accentSoft'],
  ['warn', 'warnBg'],
  ['warnText', 'warnBg'],
  ['muted', 'warnBg'],
  ['danger', 'dangerBg'],
  ['savingsText', 'savingsBg'],
  ['muted', 'savingsBg'],
  ['fund', 'fundBg'],
  ['fundText', 'fundBg'],
  ['muted', 'fundBg'],
  ['textSecondary', 'border'],
  ['onInverse', 'inverseBg'],
  ['inverseAccent', 'inverseBg'],
];

/** not text: an outline or a dot that shows a state (a PIN's dots, a radio's ring) */
const MARKS: Token[] = ['faint', 'muted'];

/**
 * A text color that is no reading text: a disabled one (border — a month or an arrow one can't pick), an emoji's
 * black (Android would tint it otherwise).
 */
const NOT_READ: Token[] = ['border', 'emoji'];

test.each(TEXT)('%s reads at least 4.5:1 on the page and on a card', (t) => {
  expect(contrast(colors[t], colors.bg)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(colors[t], colors.surface)).toBeGreaterThanOrEqual(4.5);
});

test.each(ON)('%s on %s reads at least 4.5:1', (fg, bg) => {
  expect(contrast(colors[fg], colors[bg])).toBeGreaterThanOrEqual(4.5);
});

test.each(MARKS)('%s as a mark stands out at least 3:1 on the page and on a card', (t) => {
  expect(contrast(colors[t], colors.bg)).toBeGreaterThanOrEqual(3);
  expect(contrast(colors[t], colors.surface)).toBeGreaterThanOrEqual(3);
});

test.each(Object.entries(markColors))('a bank message mark «%s» reads at least 4.5:1', (_, m) => {
  expect(contrast(m.fg, m.bg)).toBeGreaterThanOrEqual(4.5);
});

/** files whose `color:` is a chart part's fill, not text */
const CHART_DATA = ['donutInput.ts'];

/** every `color: colors.X` in src/ (the catalog aside): X is a checked text token */
function textColorsInSrc(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (
        /\.tsx?$/.test(e.name) &&
        !e.name.includes('.test.') &&
        !CHART_DATA.includes(e.name) &&
        !p.includes(`${path.sep}catalog${path.sep}`)
      ) {
        for (const m of fs.readFileSync(p, 'utf8').matchAll(/\b(?:color|placeholderTextColor): colors\.(\w+)/g)) {
          found.set(m[1], [...(found.get(m[1]) ?? []), path.relative(process.cwd(), p)]);
        }
      }
    }
  };
  walk(path.join(__dirname, '../..'));
  return found;
}

test('text is colored only with the tokens checked above', () => {
  const checked = new Set<string>([...TEXT, ...ON.map(([fg]) => fg), ...NOT_READ]);
  const unchecked = [...textColorsInSrc()].filter(([t]) => !checked.has(t)).map(([t, files]) => `${t}: ${files[0]}`);
  expect(unchecked).toEqual([]);
});
