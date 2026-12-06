import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import TextField from './TextField';

// shared/ui on its own: what each prop shows and does (one look for every copy, stage 4 of REFACTOR_PLAN.md)
describe('TextField', () => {
  test('its label, a hint — or an error instead; an amount: the decimal keyboard, "0.00", the symbol inside', async () => {
    const typed = jest.fn();
    const { rerender } = await render(
      <TextField
        label="Название"
        value=""
        onChangeText={typed}
        placeholder="Например, Netflix"
        hint="До 40 символов"
      />,
    );
    expect(screen.getByText('Название')).toBeTruthy();
    expect(screen.getByText('До 40 символов')).toBeTruthy();
    await fireEvent.changeText(screen.getByPlaceholderText('Например, Netflix'), 'Spotify');
    expect(typed).toHaveBeenCalledWith('Spotify');
    await rerender(<TextField label="Название" value="" hint="До 40 символов" error="Введите название" />);
    expect(screen.getByText('Введите название')).toBeTruthy();
    expect(screen.queryByText('До 40 символов')).toBeNull();
    await rerender(<TextField amount value="" suffix="₾" accessibilityLabel="Сумма" />);
    const field = screen.getByLabelText('Сумма');
    expect(field.props.keyboardType).toBe('decimal-pad');
    expect(field.props.placeholder).toBe('0.00');
    expect(screen.getByText('₾')).toBeTruthy();
  });
});
