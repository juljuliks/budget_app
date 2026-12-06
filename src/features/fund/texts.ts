// A fund on its category's page: «Настроить» (the fields), its card.
import { plural } from '@/shared/lib/format';

export const FUND_SWITCH = 'Копилка';
export const SAVE_FUND = 'Сохранить копилку';
export const FUND_CARD = 'Копилка: взносы и траты';

/** «Повторять»: once, or a payment every N months saved up for each time */
export const REPEATS: ReadonlyArray<readonly [number | null, string]> = [
  [null, 'Один раз'],
  [3, 'Раз в 3 месяца'],
  [6, 'Раз в полгода'],
  [12, 'Раз в год'],
];

export const months = (n: number) => `${n} ${plural(n, ['месяц', 'месяца', 'месяцев'])}`;
