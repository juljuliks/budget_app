// 1.3.4: the banner over the operations offering to read the TBC app's notifications.
import React from 'react';
import { render, waitFor } from '@testing-library/react-native';
import App from '@/app/App';
import { openApp, screen, tap } from '@tests/app/app';
import { ops } from '@tests/e2e/seeds';
import { getSetting } from '@/db/settings';

// the system's "Доступ к уведомлениям": off until its settings are opened (and it's turned on there)
const mockAccess = { on: false, opened: 0 };
jest.mock('@/native/notificationAccess', () => ({
  isPushAccessEnabled: async () => mockAccess.on,
  openPushAccessSettings: () => {
    mockAccess.opened++;
    mockAccess.on = true;
  },
}));

const TITLE = 'Читать уведомления приложения TBC';

beforeEach(async () => {
  mockAccess.on = false;
  mockAccess.opened = 0;
  await openApp(ops);
});

test('1.3.4: access off — the banner over the list, «Не сейчас» and «Включить»', async () => {
  expect(await screen.findByText(TITLE)).toBeTruthy();
  expect(
    screen.getByText(
      'Тогда операции появятся, даже если SMS не пришло. Другие уведомления не читаются и не сохраняются.',
    ),
  ).toBeTruthy();
  expect(screen.getByText('Не сейчас')).toBeTruthy();
  expect(screen.getByText('Включить')).toBeTruthy();
});

test('1.3.4: «Включить» — the system settings; turned on there, back in the app — no banner', async () => {
  await tap('Включить');
  expect(mockAccess.opened).toBe(1);
  // back on the operations: checked again
  await tap('Статистика');
  await tap('Операции');
  await waitFor(() => expect(screen.queryByText(TITLE)).toBeNull());
});

test('1.3.4: «Не сейчас» — gone, and not back when the app is opened again', async () => {
  await screen.findByText(TITLE);
  await tap('Не сейчас');
  await waitFor(() => expect(screen.queryByText(TITLE)).toBeNull());
  expect(await getSetting('push_banner_dismissed')).toBe('1');
  await screen.unmount();
  await render(<App />);
  expect(await screen.findByText('SPAR')).toBeTruthy();
  expect(screen.queryByText(TITLE)).toBeNull();
});
