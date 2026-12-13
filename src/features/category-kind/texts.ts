// «В плане» on a category's page: the kinds, what each means for the next month, the summary of a set one.
import type { CategoryPlanKind } from '@/db/plans';
import { isMonthly, Period } from '@/domain/period';
import type { RecurringPayment } from '@/db/recurring';
import { dayTitle, longDay } from '@/shared/lib/dates';
import { everyText } from '@/entities/plan';
import { periodText } from '@/shared/lib/format';
import { formatWithCurrency } from '@/shared/lib/money';

export const KIND_TITLE = 'В плане';
export const SETUP = 'Настроить';
export const LIMIT_SUMMARY = 'Траты с лимитом';
export const CHANGE = 'Изменить';

/**
 * What the category is in the plan, on its page: «Каждый месяц» (a limit or a regular payment — which one, the plan's
 * sheet says), «Копилка», «Не выбрано» (added to a month's plan when needed).
 */
export type KindChoice = 'monthly' | 'fund' | 'none';

export const KIND_OPTIONS: ReadonlyArray<readonly [KindChoice, string, string]> = [
  ['monthly', 'Каждый месяц', 'Еда, кафе, аренда, обеды — лимит или платёж; как именно — в плане месяца'],
  ['fund', 'Копилка', 'Отпуск, техника, страховка раз в год — копить к дате, взнос каждый месяц'],
  ['none', 'Не выбрано', 'Подарок, ремонт, врач — добавляете в план месяца, когда нужно'],
];

/** Under the kinds: what a new month gets of it. */
export const KIND_HINTS: Record<KindChoice, string> = {
  monthly: 'Переходит в следующие месяцы: лимит или платёж, сумма — как в плане месяца.',
  fund: 'Траты категории берутся из копилки и не тратят бюджет месяца.',
  none: 'В следующий месяц не переходит.',
};

/** The choice of a category's kind; never set — «Не выбрано». */
export const choiceOf = (k: CategoryPlanKind | null): KindChoice =>
  k === 'limit' || k === 'regular' ? 'monthly' : k === 'fund' ? 'fund' : 'none';

/** The kind a choice saves: every month starts as a limit (the plan's sheet says how). */
export const kindOf = (c: KindChoice): CategoryPlanKind =>
  c === 'monthly' ? 'limit' : c === 'fund' ? 'fund' : 'oneoff';

/** "1 200 ₾ · раз в год" — the category's own payment rarer than monthly; a monthly one's amount is the plan's: "каждый месяц". */
export const paymentSummary = (p: Pick<RecurringPayment, 'amount_minor' | 'currency' | 'period' | 'until'>) =>
  isMonthly(p.period)
    ? withEnd('каждый месяц', p.until)
    : `${formatWithCurrency(p.amount_minor, p.currency)} · ${periodText(p.period)}`;

/** "пн, чт", "каждый день · до 15 окт" — a payment within the month: how often (its amount is the plan's). */
export const withinMonthSummary = (every: 'day' | 'week', weekdays: number, until: string | null) =>
  withEnd(everyText(every, weekdays), until);

const withEnd = (text: string, until: string | null) => (until ? `${text} · до ${longDay(until)}` : text);

/** "1 500 $ к 31 июля 2027" — a fund; one that repeats: "1 200 ₾ · раз в год · 3 марта 2027" (its next charge). */
export const fundSummary = (target: number, currency: string, due: string, period: Period) =>
  period.unit !== 'once'
    ? `${formatWithCurrency(target, currency)} · ${periodText(period)} · ${dayTitle(due)}`
    : `${formatWithCurrency(target, currency)} к ${dayTitle(due)}`;

export const kindSaved = (label: string) => `«${label}»: вид в плане сохранён`;
