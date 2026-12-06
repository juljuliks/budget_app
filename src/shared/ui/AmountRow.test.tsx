import React from 'react';
import { Text } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import AmountRow from './AmountRow';

// shared/ui on its own: what each prop shows and does (one look for every copy, stage 4 of REFACTOR_PLAN.md)
describe('AmountRow', () => {
  test('its name, notes and amount; a tap by its label', async () => {
    const open = jest.fn();
    await render(
      <AmountRow
        title="📺 Подписки"
        notes={<Text>каждый месяц</Text>}
        amount={<Text>70 ₾</Text>}
        onPress={open}
        accessibilityLabel="Подписки"
      />,
    );
    expect(screen.getByText('📺 Подписки')).toBeTruthy();
    expect(screen.getByText('каждый месяц')).toBeTruthy();
    expect(screen.getByText('70 ₾')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Подписки'));
    expect(open).toHaveBeenCalledTimes(1);
  });
});
