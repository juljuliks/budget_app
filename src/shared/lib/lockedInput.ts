// «🔒 Отложить сразу» typed: a % of the budget or an amount in its currency (the settings, a month's budget sheet).
import type { LockedSetting } from '@/db/plans';
import { parseAmountOrZero, toInputValue } from '@/shared/lib/money';

export type LockedMode = 'pct' | 'amount';

/** What is being typed: the way and the text. */
export type LockedDraft = { mode: LockedMode; text: string };

/** A % typed: a whole number 0…100; anything else — null. */
export function parsePct(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,3}$/.test(t)) return null;
  const n = Number(t);
  return n <= 100 ? n : null;
}

/** What is typed, read: a %, an amount (minor units), or nothing / not a number — null. */
export function lockedOfDraft(d: LockedDraft): { kind: 'pct'; pct: number } | { kind: 'amount'; minor: number } | null {
  if (!d.text.trim()) return null;
  if (d.mode === 'pct') {
    const pct = parsePct(d.text);
    return pct === null ? null : { kind: 'pct', pct };
  }
  const minor = parseAmountOrZero(d.text);
  return minor === null ? null : { kind: 'amount', minor };
}

/** The settings' value to start typing from (not set — a % to type). */
export function draftOfSetting(s: LockedSetting): LockedDraft {
  if (!s) return { mode: 'pct', text: '' };
  return s.kind === 'pct' ? { mode: 'pct', text: String(s.pct) } : { mode: 'amount', text: toInputValue(s.minor) };
}
