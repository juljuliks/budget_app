import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import ModeBanner from './ModeBanner';

// shared/ui on its own: what each prop shows and does (one look for every copy, stage 4 of REFACTOR_PLAN.md)
describe('ModeBanner', () => {
  test('the text and "Отменить" by testID', async () => {
    const cancel = jest.fn();
    await render(<ModeBanner text="Удаление «Такси»" onCancel={cancel} testID="sort-out" />);
    expect(screen.getByTestId('sort-out-banner')).toBeTruthy();
    expect(screen.getByText('Удаление «Такси»')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('sort-out-cancel'));
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});
