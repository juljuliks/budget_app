// 9.16 «Возврат в настройках»: a setting changed and changed back by hand leaves the database as it was (`dbState`).
// The lock lives outside the database (the native module, src/native/appLock.ts; in tests its stand-in `memoryLock`):
// there — what the stand-in holds and what the settings show. Today: Thursday 15 October 2026 12:00; the seed `ops`
// (operations, TBC read, nothing set in the settings). «Автокопия»: the system's folder picker and files — the native
// module's, mocked as in backup.screen.test.tsx.
// covers: screens/settings, screens/banks, features/app-lock, features/backup
import fs from 'fs';
import os from 'os';
import path from 'path';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { openApp, openSettings, screen, tap } from '@tests/app/app';
import { dbState } from '@tests/app/dbState';
import { ops } from '@tests/e2e/seeds';
import { getDb } from '@/db';
import { getSetting } from '@/db/settings';
import { memoryLock } from '@/native/appLock';
import { refreshLock } from '@/features/app-lock/model/lockStore';
import { limitAlertsEnabled } from '@/notifications/limitAlerts';

const mockDir = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-roundtrip-'));
const mockNative = {
  pickFolder: jest.fn(async (): Promise<string | null> => 'content://tree/Download'),
  releaseFolder: jest.fn(async (_folder: string) => true),
  saveToFolder: jest.fn(async (..._a: unknown[]) => true),
};
jest.mock('@/native/backup', () => ({
  DB_FILE: 'app.db',
  filePath: (name: string) => require('path').join(mockDir, name),
  deleteFile: async (name: string) => {
    require('fs').rmSync(require('path').join(mockDir, name), { force: true });
    return true;
  },
  pickFolder: () => mockNative.pickFolder(),
  folderName: async () => 'Download',
  releaseFolder: (folder: string) => mockNative.releaseFolder(folder),
  saveToFolder: (...a: unknown[]) => mockNative.saveToFolder(...a),
  hasPassword: async () => false,
  setPassword: async () => true,
  isEncrypted: async () => false,
}));
afterAll(() => fs.rmSync(mockDir, { recursive: true, force: true }));

/** a switch of the settings by its name, its saving done */
async function toggle(label: string, on: boolean) {
  const sw = await screen.findByLabelText(label);
  await act(async () => {
    await fireEvent(sw, 'valueChange', on);
  });
  await act(() => new Promise((r) => setTimeout(r, 50)));
}

async function typePin(pin: string) {
  for (const d of pin) await tap(d);
}

/** What the lock's stand-in holds (the native module's settings). */
const lockOf = () => {
  const { pin, biometric, delayS, hideNotifications } = memoryLock;
  return { pin, biometric, delayS, hideNotifications };
};

const settingRow = async (key: string) =>
  (await getDb()).get<{ value: string | null }>('SELECT value FROM app_settings WHERE key = ?', [key]);

beforeEach(async () => {
  memoryLock.reset();
  await refreshLock();
});

describe('9.16 Возврат в настройках', () => {
  test('9.16.1: «Банки» — Bank of Georgia on, then off: TBC only, as before', async () => {
    await openApp(ops);
    const before = await dbState({ ignore: ['app_settings:banks_enabled'] });
    const banksBefore = await settingRow('banks_enabled');
    await openSettings('Банки', 'Банки');
    await toggle('Читать Bank of Georgia', true);
    expect(await settingRow('banks_enabled')).toEqual({ value: '["tbc","bog"]' });
    await toggle('Читать Bank of Georgia', false);
    expect(screen.getByLabelText('Читать TBC').props.value).toBe(true);
    expect(screen.getByLabelText('Читать Bank of Georgia').props.value).toBe(false);
    // never set before (the default: TBC); now written as it is — the same banks
    expect(banksBefore).toBeUndefined();
    expect(await settingRow('banks_enabled')).toEqual({ value: '["tbc"]' });
    expect(await dbState({ ignore: ['app_settings:banks_enabled'] })).toEqual(before);
  });

  test('9.16.2: «Блокировка» on (a PIN), then off after the PIN — the app opens without it, nothing kept', async () => {
    await openApp(ops);
    const before = await dbState();
    const lockBefore = lockOf();
    await openSettings('Приложение');
    expect(await screen.findByText('Приложение открывается без входа')).toBeTruthy();
    await toggle('Блокировка', true);
    await typePin('1234');
    await tap('Дальше');
    await typePin('1234');
    expect(await screen.findByText('Блокировка включена')).toBeTruthy();
    expect(memoryLock.pin).toBe('1234');
    await toggle('Блокировка', false);
    await screen.findByText('Выключить блокировку');
    await typePin('1234');
    expect(await screen.findByText('Блокировка выключена')).toBeTruthy();
    expect(await screen.findByText('Приложение открывается без входа')).toBeTruthy();
    expect(lockOf()).toEqual(lockBefore);
    expect(await dbState()).toEqual(before);
  });

  test("9.16.3: the lock's settings — «Спрашивать после сворачивания» «5 мин» and back to «Всегда», «Скрывать суммы в уведомлениях» on and off, the fingerprint off and on", async () => {
    Object.assign(memoryLock, { pin: '1234', biometric: true, biometricAvailable: true });
    await refreshLock();
    await openApp(ops);
    const before = await dbState();
    const lockBefore = lockOf();
    await openSettings('Приложение');
    await screen.findByText('Вход по PIN-коду или отпечатку');
    await tap('Настроить');
    await screen.findByText('Спрашивать после сворачивания');
    await tap('5 мин');
    await waitFor(() => expect(memoryLock.delayS).toBe(300));
    await toggle('Скрывать суммы в уведомлениях', true);
    expect(memoryLock.hideNotifications).toBe(true);
    await toggle('Отпечаток или лицо', false);
    expect(memoryLock.biometric).toBe(false);
    // back: each as it was
    await tap('Всегда');
    await waitFor(() => expect(memoryLock.delayS).toBe(0));
    await toggle('Скрывать суммы в уведомлениях', false);
    await toggle('Отпечаток или лицо', true);
    await waitFor(() => expect(memoryLock.biometric).toBe(true));
    expect(lockOf()).toEqual(lockBefore);
    expect(await dbState()).toEqual(before);
  });

  test('9.16.4: «Уведомлять о лимитах» off, then on — as before', async () => {
    await openApp(ops);
    const before = await dbState({ ignore: ['app_settings:limit_alerts'] });
    const alertsBefore = await settingRow('limit_alerts');
    await openSettings();
    await toggle('Уведомлять о лимитах', false);
    expect(await limitAlertsEnabled()).toBe(false);
    await toggle('Уведомлять о лимитах', true);
    expect(screen.getByLabelText('Уведомлять о лимитах').props.value).toBe(true);
    // never set before (on by default); now written as it is — the same
    expect(alertsBefore).toBeUndefined();
    expect(await settingRow('limit_alerts')).toEqual({ value: 'on' });
    expect(await limitAlertsEnabled()).toBe(true);
    expect(await dbState({ ignore: ['app_settings:limit_alerts'] })).toEqual(before);
  });

  test('9.16.5: «Валюта» ₾ GEL → $ USD, then ₾ GEL again — as before', async () => {
    await openApp(ops);
    const before = await dbState();
    await openSettings();
    await tap('$ USD');
    await waitFor(async () => expect(await getSetting('display_currency')).toBe('USD'));
    await tap('₾ GEL');
    await waitFor(async () => expect(await getSetting('display_currency')).toBe('GEL'));
    expect(await dbState()).toEqual(before);
  });

  test('9.16.6: «Автокопия» on (a folder, the first copy), then off — off as before, the folder given back', async () => {
    await openApp(ops);
    const keys = ['auto_backup_folder', 'auto_backup_cloud', 'auto_backup_last'];
    const ignore = keys.map((k) => `app_settings:${k}`);
    const before = await dbState({ ignore });
    for (const k of keys) expect(await settingRow(k)).toBeUndefined();
    await openSettings('Приложение');
    await tap('Резервная копия');
    await toggle('Автокопия', true);
    await tap('Сохранить');
    await tap('Пропустить');
    expect(await screen.findByText('Автокопия включена')).toBeTruthy();
    expect(mockNative.saveToFolder).toHaveBeenCalledTimes(1);
    await toggle('Автокопия', false);
    await tap('Выключить');
    expect(await screen.findByText('Автокопия выключена')).toBeTruthy();
    expect(await screen.findByText('Раз в неделю — копия в выбранную папку.')).toBeTruthy();
    expect(mockNative.releaseFolder).toHaveBeenCalledWith('content://tree/Download');
    // not set before; now off written as empty — no folder, no account, no last copy
    for (const k of keys) expect(await settingRow(k)).toEqual({ value: null });
    expect(await dbState({ ignore })).toEqual(before);
  });
});
