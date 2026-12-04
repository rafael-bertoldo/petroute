import type { ReactNode } from 'react';

const PORTUGUESE_WEEKDAYS = ['Dom.', 'Seg.', 'Ter.', 'Qua.', 'Qui.', 'Sex.', 'Sáb.'];

function getWeekday(date: string): string {
  const isoMatch = /^\d{4}-\d{2}-\d{2}$/.exec(date);
  if (!isoMatch) return '';

  const [year, month, day] = date.split('-').map(Number);
  const parsed = new Date(year, month - 1, day);
  return Number.isNaN(parsed.getTime()) ? '' : PORTUGUESE_WEEKDAYS[parsed.getDay()];
}

type DateTabsProps = {
  id: string;
  label: string;
  dates: string[];
  activeDate: string | null;
  onChange: (date: string) => void;
  formatDate?: (date: string) => string;
  getCount?: (date: string) => number;
  children: (date: string) => ReactNode;
};

export default function DateTabs({
  id,
  label,
  dates,
  activeDate,
  onChange,
  formatDate = (date) => date,
  getCount,
  children,
}: DateTabsProps) {
  if (dates.length === 0) return null;

  const selectedDate = activeDate && dates.includes(activeDate) ? activeDate : dates[0];

  return (
    <div className="date-tabs">
      <div className="tab-list" role="tablist" aria-label={label}>
        {dates.map((date) => {
          const selected = date === selectedDate;
          const tabId = `${id}-${encodeURIComponent(date)}`;
          return (
            <button
              key={date}
              id={tabId}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`${id}-panel`}
              className={`date-tab${selected ? ' date-tab-active' : ''}`}
              onClick={() => onChange(date)}
            >
              <span className="date-tab-label">{formatDate(date)}</span>
              {getWeekday(date) && <span className="date-tab-weekday">{getWeekday(date)}</span>}
              {getCount && <span className="tab-count">{getCount(date)}</span>}
            </button>
          );
        })}
      </div>
      <div
        id={`${id}-panel`}
        role="tabpanel"
        aria-labelledby={`${id}-${encodeURIComponent(selectedDate)}`}
      >
        {children(selectedDate)}
      </div>
    </div>
  );
}
