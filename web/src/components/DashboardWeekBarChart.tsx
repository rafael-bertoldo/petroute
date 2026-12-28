import type { DashboardDayMetrics } from '../types';

export type DashboardChartMetric = 'petsCount' | 'kmDriven' | 'deliveryFeesTotal';

type DashboardWeekBarChartProps = {
  title: string;
  metric: DashboardChartMetric;
  days: DashboardDayMetrics[];
  formatValue: (value: number) => string;
  emptyHint?: string;
};

const CHART_WIDTH = 360;
const CHART_HEIGHT = 168;
const PAD_TOP = 28;
const PAD_BOTTOM = 28;
const PAD_X = 8;
const BAR_GAP = 10;

function compactLabel(raw: string, _metric: DashboardChartMetric): string {
  return raw;
}

export default function DashboardWeekBarChart({
  title,
  metric,
  days,
  formatValue,
  emptyHint,
}: DashboardWeekBarChartProps) {
  const values = days.map((day) => day[metric]);
  const maxValue = Math.max(0, ...values);
  const plotHeight = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;
  const slotWidth = (CHART_WIDTH - PAD_X * 2) / Math.max(days.length, 1);
  const barWidth = Math.max(10, slotWidth - BAR_GAP);
  const allZero = maxValue <= 0;
  const isFee = metric === 'deliveryFeesTotal';

  return (
    <figure
      className={`dashboard-chart${isFee ? ' dashboard-chart--fees' : ''}`}
      aria-labelledby={`dashboard-chart-${metric}-title`}
    >
      <figcaption id={`dashboard-chart-${metric}-title`} className="dashboard-chart-title">
        {title}
      </figcaption>
      {allZero && emptyHint ? <p className="dashboard-chart-empty">{emptyHint}</p> : null}
      <svg
        className="dashboard-chart-svg"
        viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
        role="img"
        aria-label={`${title}: valores diários da semana`}
      >
        {days.map((day, index) => {
          const value = values[index];
          const barHeight =
            maxValue <= 0 ? 0 : Math.max(value > 0 ? 4 : 0, (value / maxValue) * plotHeight);
          const x = PAD_X + index * slotWidth + (slotWidth - barWidth) / 2;
          const y = PAD_TOP + (plotHeight - barHeight);
          const label = compactLabel(formatValue(value), metric);
          // Stagger fee labels so neighboring R$ values do not collide.
          const labelY = Math.max(11, y - 6 - (isFee && index % 2 === 1 ? 10 : 0));

          return (
            <g key={day.date} className={day.isToday ? 'dashboard-chart-day is-today' : 'dashboard-chart-day'}>
              <rect
                className="dashboard-chart-bar"
                x={x}
                y={y}
                width={barWidth}
                height={barHeight}
                rx={3}
              />
              <text
                className="dashboard-chart-value"
                x={x + barWidth / 2}
                y={labelY}
                textAnchor="middle"
              >
                {label}
              </text>
              <text
                className="dashboard-chart-weekday"
                x={x + barWidth / 2}
                y={CHART_HEIGHT - 10}
                textAnchor="middle"
              >
                {day.weekdayLabel}
              </text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}
