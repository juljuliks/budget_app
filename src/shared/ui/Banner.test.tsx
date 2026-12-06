import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import Banner from './Banner';

// shared/ui on its own: what each prop shows and does (one look for every copy, stage 4 of REFACTOR_PLAN.md)
describe('Banner', () => {
  test('title, text, children; ✕ by its label; an alert is read out', async () => {
    const close = jest.fn();
    await render(
      <Banner
        title="Октябрь не закрыт"
        text="Подведите итоги"
        alert
        close={{ label: 'Скрыть до завтра', onPress: close }}
      >
        <></>
      </Banner>,
    );
    expect(screen.getByText('Октябрь не закрыт')).toBeTruthy();
    expect(screen.getByText('Подведите итоги')).toBeTruthy();
    expect(screen.container.queryAll((n) => n.props.accessibilityRole === 'alert')).toHaveLength(1);
    await fireEvent.press(screen.getByLabelText('Скрыть до завтра'));
    expect(close).toHaveBeenCalledTimes(1);
  });

  test('onPress: the whole banner is a button with ›', async () => {
    const press = jest.fn();
    await render(<Banner title="Не распознано: 2" onPress={press} />);
    expect(screen.getByText('›')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button'));
    expect(press).toHaveBeenCalledTimes(1);
  });
});
