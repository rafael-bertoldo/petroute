// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MonthCalendar from './MonthCalendar';

afterEach(() => {
  cleanup();
});

describe('MonthCalendar', () => {
  it('marks days with deliveries and shows counts', () => {
    render(
      <MonthCalendar
        dates={['2026-12-09', '2026-12-10']}
        selectedDate={null}
        onSelectDate={() => undefined}
        today="2026-12-01"
        getCount={(date) => (date === '2026-12-09' ? 2 : 1)}
      />,
    );

    expect(screen.getByRole('heading', { name: /dezembro de 2026/i })).toBeTruthy();
    expect(screen.getByRole('gridcell', { name: /09 de dezembro de 2026, 2 entregas/ })).toBeTruthy();
    expect(screen.getByRole('gridcell', { name: /10 de dezembro de 2026, 1 entrega/ })).toBeTruthy();
    expect(screen.getByRole('gridcell', { name: /08 de dezembro de 2026, sem entregas/ })).toBeTruthy();
  });

  it('calls onSelectDate when a day with deliveries is clicked', async () => {
    const onSelectDate = vi.fn();
    const user = userEvent.setup();
    render(
      <MonthCalendar
        dates={['2026-12-09']}
        selectedDate={null}
        onSelectDate={onSelectDate}
        today="2026-12-01"
        getCount={() => 1}
      />,
    );

    await user.click(screen.getByRole('gridcell', { name: /09 de dezembro de 2026, 1 entrega/ }));
    expect(onSelectDate).toHaveBeenCalledWith('2026-12-09');
  });

  it('does not make days without deliveries actionable', async () => {
    const onSelectDate = vi.fn();
    const user = userEvent.setup();
    render(
      <MonthCalendar
        dates={['2026-12-09']}
        selectedDate={null}
        onSelectDate={onSelectDate}
        today="2026-12-01"
        getCount={() => 1}
      />,
    );

    const emptyDay = screen.getByRole('gridcell', { name: /08 de dezembro de 2026, sem entregas/ });
    expect(emptyDay.tagName.toLowerCase()).toBe('div');
    await user.click(emptyDay);
    expect(onSelectDate).not.toHaveBeenCalled();
  });

  it('navigates between months', async () => {
    const user = userEvent.setup();
    render(
      <MonthCalendar
        dates={['2026-12-09']}
        selectedDate={null}
        onSelectDate={() => undefined}
        today="2026-12-01"
        getCount={() => 1}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Próximo mês' }));
    expect(screen.getByRole('heading', { name: /janeiro de 2027/i })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Mês anterior' }));
    expect(screen.getByRole('heading', { name: /dezembro de 2026/i })).toBeTruthy();
  });

  it('marks selected and today days with styling hooks', () => {
    render(
      <MonthCalendar
        dates={['2026-12-09', '2026-12-12']}
        selectedDate="2026-12-09"
        onSelectDate={() => undefined}
        today="2026-12-12"
        getCount={() => 1}
      />,
    );

    const selected = screen.getByRole('gridcell', { name: /09 de dezembro de 2026, 1 entrega/ });
    expect(selected.getAttribute('aria-pressed')).toBe('true');
    expect(selected.className).toContain('month-calendar-cell--selected');

    const today = screen.getByRole('gridcell', { name: /12 de dezembro de 2026, 1 entrega/ });
    expect(today.getAttribute('aria-pressed')).toBe('false');
    expect(today.className).toContain('month-calendar-cell--today');
  });
});
