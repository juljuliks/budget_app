import { useEffect, useState } from 'react';
import type { Currency } from '@/db/fx';
import { LockedSetting, lockedSetting, setLockedAmount, setLockedPct } from '@/db/plans';
import { emitTransactionsChanged } from '@/domain/events';

// «🔒 Отложить сразу» in the settings (Настройки → Бюджет): a % of the month's budget or an amount; null — not set. Every
// screen using it follows a change at once; a change counts the months' 🔒 anew (setLockedPct / setLockedAmount).

let current: LockedSetting = null;
let loaded = false;
const listeners = new Set<(v: LockedSetting) => void>();

function set(v: LockedSetting) {
  loaded = true;
  current = v;
  listeners.forEach((fn) => fn(v));
}

async function load() {
  if (loaded) return;
  loaded = true;
  const v = await lockedSetting();
  if (JSON.stringify(v) !== JSON.stringify(current)) set(v);
}

/** Saves the % and applies it to the months (the stats reload). */
export async function saveLockedPct(pct: number) {
  set({ kind: 'pct', pct });
  await setLockedPct(pct);
  emitTransactionsChanged();
}

/** Saves an amount instead of the % and applies it to the months. */
export async function saveLockedAmount(minor: number, currency: Currency) {
  set({ kind: 'amount', minor, currency });
  await setLockedAmount(minor, currency);
  emitTransactionsChanged();
}

/** Forgets what was read (tests: a fresh database). */
export function resetLockedPct() {
  loaded = false;
  current = null;
}

export function useLockedSetting(): LockedSetting {
  const [v, setV] = useState(current);
  useEffect(() => {
    listeners.add(setV);
    load().catch((e) => console.error('load locked setting failed', e));
    setV(current);
    return () => {
      listeners.delete(setV);
    };
  }, []);
  return v;
}
