import { useMemo, useState } from 'react';
import { getTodayIsoDate } from '../date';
import { ChevronLeftIcon, ChevronRightIcon } from './icons';

const WEEKDAY_LABELS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function parseIsoDate(value: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function isoFromParts(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

function formatMonthYear(year: number, month: number): string {
  const date = new Date(year, month - 1, 1);
  const raw = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(date);
  // Capitalize only the month name ("dezembro de 2026" → "Dezembro de 2026").
  return raw.replace(/^\p{L}/u, (letter) => letter.toLocaleUpperCase('pt-BR'));
}

function formatFullDatePtBr(value: string): string {
  const parts = parseIsoDate(value);
  if (!parts) return value;
  const date = new Date(parts.year, parts.month - 1, parts.day);
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const total = year * 12 + (month - 1) + delta;
  const nextYear = Math.floor(total / 12);
  const nextMonth = (total % 12 + 12) % 12 + 1;
  return { year: nextYear, month: nextMonth };
}

export type MonthCalendarProps = {
  dates: string[];
  selectedDate: string | null;
  onSelectDate: (date: string) => void;
  today?: string;
  getCount?: (date: string) => number;
};

export default function MonthCalendar({
  dates,
  selectedDate,
  onSelectDate,
  today = getTodayIsoDate(),
  getCount,
}: MonthCalendarProps) {
  const sortedDates = useMemo(() => Array.from(new Set(dates)).sort(), [dates]);
  const dateSet = useMemo(() => new Set(sortedDates), [sortedDates]);

  const [visibleMonth, setVisibleMonth] = useState(() => {
    const todayParts = parseIsoDate(today);
    const todayKey = todayParts ? monthKey(todayParts.year, todayParts.month) : null;
    const hasTodayMonth = todayKey ? sortedDates.some((d) => d.startsWith(`${todayKey}-`)) : false;
    if (hasTodayMonth || sortedDates.length === 0) {
      if (todayParts) return { year: todayParts.year, month: todayParts.month };
    }
    const first = sortedDates[0] ? parseIsoDate(sortedDates[0]) : null;
    if (first) return { year: first.year, month: first.month };
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  });

  const { year, month } = visibleMonth;
  const firstWeekday = new Date(year, month - 1, 1).getDay();
  const totalDays = daysInMonth(year, month);

  const cells: Array<{ date: string; day: number } | null> = [];
  for (let i = 0; i < firstWeekday; i += 1) cells.push(null);
  for (let day = 1; day <= totalDays; day += 1) {
    cells.push({ date: isoFromParts(year, month, day), day });
  }
  while (cells.length % 7 !== 0) cells.push(null);

  function go(delta: number) {
    setVisibleMonth((current) => shiftMonth(current.year, current.month, delta));
  }

  return (
    <div className="month-calendar">
      <div className="month-calendar-header">
        <button
          type="button"
          className="month-calendar-nav"
          aria-label="Mês anterior"
          onClick={() => go(-1)}
        >
          <ChevronLeftIcon className="month-calendar-nav-icon" />
        </button>
        <h2 className="month-calendar-title" aria-live="polite">
          {formatMonthYear(year, month)}
        </h2>
        <button
          type="button"
          className="month-calendar-nav"
          aria-label="Próximo mês"
          onClick={() => go(1)}
        >
          <ChevronRightIcon className="month-calendar-nav-icon" />
        </button>
      </div>

      <div className="month-calendar-weekdays" aria-hidden="true">
        {WEEKDAY_LABELS.map((label) => (
          <span key={label} className="month-calendar-weekday">
            {label}
          </span>
        ))}
      </div>

      <div className="month-calendar-grid" role="group" aria-label={`Calendário de ${formatMonthYear(year, month)}`}>
        {cells.map((cell, index) => {
          if (!cell) {
            return <div key={`empty-${index}`} className="month-calendar-cell month-calendar-cell--empty" aria-hidden="true" />;
          }

          const hasDeliveries = dateSet.has(cell.date);
          const count = hasDeliveries && getCount ? getCount(cell.date) : hasDeliveries ? 1 : 0;
          const isSelected = selectedDate === cell.date;
          const isToday = today === cell.date;
          const countLabel = count === 1 ? '1 entrega' : `${count} entregas`;

          const className = [
            'month-calendar-cell',
            hasDeliveries ? 'month-calendar-cell--has-deliveries' : 'month-calendar-cell--no-deliveries',
            isSelected ? 'month-calendar-cell--selected' : '',
            isToday ? 'month-calendar-cell--today' : '',
          ]
            .filter(Boolean)
            .join(' ');

          if (!hasDeliveries) {
            return (
              <div
                key={cell.date}
                className={className}
                aria-hidden="true"
              >
                <span className="month-calendar-day-number">{cell.day}</span>
              </div>
            );
          }

          return (
            <button
              key={cell.date}
              type="button"
              className={className}
              aria-label={`${formatFullDatePtBr(cell.date)}, ${countLabel}`}
              aria-pressed={isSelected}
              onClick={() => onSelectDate(cell.date)}
            >
              <span className="month-calendar-day-number">{cell.day}</span>
              <span className="month-calendar-marker" aria-hidden="true">
                <span className="month-calendar-dot" />
                <span className="month-calendar-count">{count}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
