import { useCallback, useEffect, useState } from 'react';
import { ApiError, getDashboardMetrics } from '../api';
import DashboardWeekBarChart from '../components/DashboardWeekBarChart';
import StateMessage from '../components/StateMessage';
import { formatPickupDate } from '../date';
import type { DashboardMetrics, DashboardPeriodTotals } from '../types';

const SESSION_EXPIRED_MESSAGE = 'Sua sessão expirou. Entre novamente para continuar.';
const FORBIDDEN_MESSAGE = 'Você não tem permissão para ver o dashboard.';
const LOAD_ERROR_MESSAGE = 'Não foi possível carregar o dashboard.';

function messageFor(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'FORBIDDEN') return FORBIDDEN_MESSAGE;
    if (error.code === 'UNAUTHORIZED') return SESSION_EXPIRED_MESSAGE;
    if (error.message && error.message !== LOAD_ERROR_MESSAGE) return error.message;
  }
  return LOAD_ERROR_MESSAGE;
}

function formatBrl(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatKm(value: number): string {
  return `${value.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 1 })} km`;
}

function formatPets(value: number): string {
  return value.toLocaleString('pt-BR');
}

function coverageNote(totals: DashboardPeriodTotals, hasTiers: boolean): string | null {
  const parts: string[] = [];
  if (totals.petsMissingDistance > 0) {
    parts.push(
      `${totals.petsMissingDistance.toLocaleString('pt-BR')} sem distância estimada`,
    );
  }
  if (totals.petsUnresolvedFee > 0) {
    parts.push(
      `${totals.petsUnresolvedFee.toLocaleString('pt-BR')} sem valor de tele no card`,
    );
  }
  if (!hasTiers && totals.petsCount > 0) {
    parts.push('faixas de tele não configuradas (sugestão no cadastro)');
  }
  if (parts.length === 0) return null;
  return `Atenção: ${parts.join('; ')}. Totais de tele usam o valor salvo em cada card.`;
}

function KpiCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string | null;
}) {
  return (
    <article className="dashboard-kpi">
      <h3 className="dashboard-kpi-label">{label}</h3>
      <p className="dashboard-kpi-value">{value}</p>
      {hint ? <p className="dashboard-kpi-hint">{hint}</p> : null}
    </article>
  );
}

export default function DashboardPage() {
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await getDashboardMetrics();
      setMetrics(next);
    } catch (err) {
      setMetrics(null);
      setError(messageFor(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const weekHint =
    metrics != null
      ? `${formatPickupDate(metrics.weekStart)} – ${formatPickupDate(metrics.weekEnd)}`
      : null;
  const todayCoverage = metrics ? coverageNote(metrics.todayTotals, metrics.hasDeliveryFeeTiers) : null;
  const weekCoverage = metrics ? coverageNote(metrics.weekTotals, metrics.hasDeliveryFeeTiers) : null;

  return (
    <section className="page dashboard-page">
      <header className="page-header">
        <h1>Dashboard</h1>
        <p className="page-description">
          Pets, quilômetros e teles{weekHint ? ` · ${weekHint}` : ''}.
        </p>
      </header>

      {loading ? <StateMessage message="Carregando indicadores…" /> : null}
      {error ? (
        <StateMessage
          tone="error"
          message={error}
          action={{ label: 'Tentar novamente', onClick: () => void load() }}
        />
      ) : null}

      {metrics ? (
        <>
          <section className="dashboard-kpi-grid" aria-label="Indicadores do dia e da semana">
            <div className="dashboard-kpi-group">
              <h2 className="dashboard-section-title">Hoje</h2>
              <div className="dashboard-kpi-row">
                <KpiCard label="Pets no dia" value={formatPets(metrics.todayTotals.petsCount)} />
                <KpiCard
                  label="Km rodados no dia"
                  value={formatKm(metrics.todayTotals.kmDriven)}
                  hint={
                    metrics.todayTotals.petsMissingDistance > 0
                      ? `${metrics.todayTotals.petsMissingDistance} sem distância`
                      : null
                  }
                />
                <KpiCard
                  label="Valor das teles no dia"
                  value={formatBrl(metrics.todayTotals.deliveryFeesTotal)}
                  hint={todayCoverage}
                />
              </div>
            </div>

            <div className="dashboard-kpi-group">
              <h2 className="dashboard-section-title">Semana</h2>
              <div className="dashboard-kpi-row">
                <KpiCard label="Pets na semana" value={formatPets(metrics.weekTotals.petsCount)} />
                <KpiCard
                  label="Km rodados na semana"
                  value={formatKm(metrics.weekTotals.kmDriven)}
                  hint={
                    metrics.weekTotals.petsMissingDistance > 0
                      ? `${metrics.weekTotals.petsMissingDistance} sem distância`
                      : null
                  }
                />
                <KpiCard
                  label="Valor das teles na semana"
                  value={formatBrl(metrics.weekTotals.deliveryFeesTotal)}
                  hint={weekCoverage}
                />
              </div>
            </div>
          </section>

          {!metrics.hasDeliveryFeeTiers ? (
            <StateMessage message="Configure as faixas de tele em Configurações para sugerir o valor ao cadastrar. Os totais do dashboard usam o valor salvo em cada card." />
          ) : null}

          <section className="dashboard-charts" aria-label="Gráficos diários da semana">
            <DashboardWeekBarChart
              title="Pets"
              metric="petsCount"
              days={metrics.daily}
              formatValue={formatPets}
              emptyHint="Nenhum pet nesta semana."
            />
            <DashboardWeekBarChart
              title="Km rodados"
              metric="kmDriven"
              days={metrics.daily}
              formatValue={formatKm}
              emptyHint="Sem quilometragem estimada nesta semana."
            />
            <DashboardWeekBarChart
              title="Valor das teles (R$)"
              metric="deliveryFeesTotal"
              days={metrics.daily}
              formatValue={(value) =>
                value.toLocaleString('pt-BR', {
                  minimumFractionDigits: 0,
                  maximumFractionDigits: 0,
                })
              }
              emptyHint={
                metrics.hasDeliveryFeeTiers
                  ? 'Nenhuma tele resolvida nesta semana.'
                  : 'Faixas de tele não configuradas.'
              }
            />
          </section>
        </>
      ) : null}
    </section>
  );
}
