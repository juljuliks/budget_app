import React from 'react';
import { render, screen } from '@testing-library/react-native';
import Empty from './Empty';

// shared/ui on its own: what each prop shows and does (one look for every copy, stage 4 of REFACTOR_PLAN.md)
describe('Empty', () => {
  test('the text, in every variant', async () => {
    await render(
      <>
        <Empty>Не найдено.</Empty>
        <Empty compact>Пока пусто</Empty>
        <Empty inline>Изменений нет</Empty>
      </>,
    );
    expect(screen.getByText('Не найдено.')).toBeTruthy();
    expect(screen.getByText('Пока пусто')).toBeTruthy();
    expect(screen.getByText('Изменений нет')).toBeTruthy();
  });
});
