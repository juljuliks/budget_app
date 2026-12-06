import { screen } from '@testing-library/react-native';
import { base } from '@tests/e2e/seeds';
import { openApp, openMenu } from '@tests/app/app';

describe('«Компоненты» (debug build only)', () => {
  test('⋮ › Компоненты: every frame of the catalog is drawn', async () => {
    await openApp(base);
    await openMenu('Компоненты');
    for (const name of [
      'Button',
      'Chip',
      'RadioGroup',
      'SwitchRow',
      'TextField',
      'TextField amount',
      'DateField',
      'RangeCalendar',
      'Fab',
      'AmountRow',
      'Banner',
      'Empty',
      'Loading',
      'Meter',
      'Donut',
    ])
      expect(screen.getByTestId(`catalog-${name}`)).toBeTruthy();
  });
});
