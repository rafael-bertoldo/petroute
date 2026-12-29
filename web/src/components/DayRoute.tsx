import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, getRouteMetrics, optimizeRoute, saveRouteOrder } from '../api';
import { formatKm, formatRouteTotals, moveStop, stopKey, type OptimizeRouteResponse, type RouteMetrics, type RoutePlan, type RouteStopKind } from '../route';
import type { PetRecord } from '../types';

export const SCHEDULE_NOTE = 'O horário agendado não é considerado na ordem.';
export const DISTANCE_NOTE = 'A ordem segue a menor distância; o trânsito entra só no tempo estimado.';
export const ORIGIN_NOTE = 'O cálculo começa na loja.';

type DraftStop = { recordId: string; kind: RouteStopKind };

type DayRouteProps = {
  today: string;
  items: PetRecord[];
  routePlan: RoutePlan | null;
  onSaved: () => void;
};

function recordOf(items: PetRecord[], recordId: string): PetRecord | undefined {
  return items.find((item) => item.id === recordId);
}

function kindLabel(kind: RouteStopKind): string {
  return kind === 'pickup' ? 'Coleta' : 'Devolução';
}

export default function DayRoute({ today, items, routePlan, onSaved }: DayRouteProps) {
  const savedPlan = routePlan?.routeDate === today ? routePlan : null;
  const [suggestion, setSuggestion] = useState<OptimizeRouteResponse | null>(null);
  const [draft, setDraft] = useState<DraftStop[] | null>(null);
  const [optimizing, setOptimizing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [metrics, setMetrics] = useState<RouteMetrics | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const inFlight = useRef<Promise<unknown> | null>(null);
  const dragFrom = useRef<number | null>(null);

  const displayed: DraftStop[] = suggestion
    ? suggestion.orderedStops
    : draft ?? savedPlan?.stops ?? [];

  const loadMetrics = useCallback(async () => {
    if (!savedPlan || suggestion) {
      setMetrics(null);
      return;
    }
    if (inFlight.current) return;
    setMetricsLoading(true);
    const pending = getRouteMetrics()
      .then((next) => setMetrics(next))
      .catch((error) => {
        if (error instanceof ApiError && error.code === 'NOT_FOUND') setMetrics(null);
      })
      .finally(() => {
        inFlight.current = null;
        setMetricsLoading(false);
      });
    inFlight.current = pending;
    await pending;
  }, [savedPlan, suggestion]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadMetrics();
    }, 300);
    return () => window.clearTimeout(timer);
  }, [loadMetrics, savedPlan?.version, savedPlan?.updatedAt]);

  async function handleOptimize(): Promise<void> {
    if (optimizing || saving) return;
    setOptimizing(true);
    setStatus({ tone: 'info', text: 'Calculando a ordem pelas ruas...' });
    try {
      const next = await optimizeRoute();
      setSuggestion(next);
      setDraft(null);
      setStatus({ tone: 'ok', text: 'Sugestão pronta. O motorista só vê a ordem depois de Usar esta ordem.' });
    } catch (error) {
      const message = error instanceof ApiError
        ? error.fields.stops ?? error.fields.shopAddress ?? error.message
        : 'Não foi possível otimizar a rota.';
      setSuggestion(null);
      setStatus({ tone: 'error', text: message });
    } finally {
      setOptimizing(false);
    }
  }

  async function persist(stops: DraftStop[], source: 'optimized' | 'manual'): Promise<void> {
    if (saving) return;
    setSaving(true);
    try {
      await saveRouteOrder({
        expectedVersion: savedPlan?.version,
        source,
        stops: stops.map(({ recordId, kind }) => ({ recordId, kind })),
      });
      setSuggestion(null);
      setDraft(null);
      setStatus({ tone: 'ok', text: 'Ordem da rota salva.' });
      onSaved();
    } catch (error) {
      setSuggestion(null);
      setDraft(null);
      const message = error instanceof ApiError
        ? error.fields.stops ?? error.message
        : 'Não foi possível salvar a ordem da rota.';
      setStatus({ tone: 'error', text: message });
      onSaved();
    } finally {
      setSaving(false);
    }
  }

  function reorder(from: number, to: number): void {
    if (suggestion) {
      const orderedStops = moveStop(suggestion.orderedStops, from, to).map((stop, index) => ({
        ...stop,
        sequence: index + 1,
      }));
      setSuggestion({ ...suggestion, orderedStops });
      return;
    }
    setDraft(moveStop(displayed, from, to));
  }

  const totalsSource = suggestion ?? (metrics && metrics.method ? metrics : null);
  const totals = totalsSource
    ? formatRouteTotals(totalsSource.method, totalsSource.totalDistanceKm, totalsSource.totalDurationMin)
    : '';
  const attribution = totalsSource && 'attribution' in totalsSource ? totalsSource.attribution : undefined;
  const metricByKey = new Map(
    metrics && metrics.method ? metrics.stops.map((stop) => [stopKey(stop), stop]) : [],
  );

  return (
    <section className="day-route" id="rota-do-dia" aria-labelledby="rota-do-dia-title">
      <div className="day-route-header">
        <h2 id="rota-do-dia-title">Rota do dia</h2>
        <div className="day-route-actions">
          <button
            type="button"
            className="primary-button"
            onClick={() => void handleOptimize()}
            disabled={optimizing || saving}
            aria-busy={optimizing}
          >
            {optimizing ? 'Otimizando rota...' : 'Otimizar rota'}
          </button>
          {savedPlan && !suggestion && (
            <button
              type="button"
              className="secondary-button"
              onClick={() => void loadMetrics()}
              disabled={metricsLoading || optimizing || saving}
            >
              Atualizar distâncias
            </button>
          )}
        </div>
      </div>

      <p className="day-route-note">{SCHEDULE_NOTE}</p>
      <p className="day-route-note">{DISTANCE_NOTE}</p>
      <p className="day-route-note">{ORIGIN_NOTE}</p>

      {status && (
        <p className={`day-route-status day-route-status-${status.tone}`} role="status">
          {status.text}
        </p>
      )}

      {totals && <p className="day-route-totals">{totals}</p>}
      {attribution && <p className="day-route-attribution">{attribution}</p>}

      {suggestion && (
        <div className="day-route-suggestion-actions">
          <button
            type="button"
            className="primary-button"
            disabled={saving}
            onClick={() => void persist(suggestion.orderedStops, 'optimized')}
          >
            Usar esta ordem
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={saving}
            onClick={() => {
              setSuggestion(null);
              setDraft(null);
              setStatus({ tone: 'info', text: 'Sugestão descartada. A ordem salva não mudou.' });
            }}
          >
            Descartar
          </button>
        </div>
      )}

      {draft && !suggestion && (
        <div className="day-route-suggestion-actions">
          <button
            type="button"
            className="primary-button"
            disabled={saving}
            onClick={() => void persist(draft, 'manual')}
          >
            Salvar ordem
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={saving}
            onClick={() => setDraft(null)}
          >
            Cancelar
          </button>
        </div>
      )}

      {displayed.length === 0 ? (
        <p className="status-panel-empty">Nenhuma parada na rota de hoje. Otimize para gerar uma ordem.</p>
      ) : (
        <ol className="day-route-list">
          {displayed.map((stop, index) => {
            const record = recordOf(items, stop.recordId);
            const metric = metricByKey.get(stopKey(stop));
            const unlocated = record != null && (record.latitude == null || record.longitude == null);
            return (
              <li
                key={stopKey(stop)}
                className={`day-route-stop${unlocated ? ' day-route-stop-unlocated' : ''}`}
                draggable
                onDragStart={() => {
                  dragFrom.current = index;
                }}
                onDragOver={(event) => event.preventDefault()}
                onDrop={() => {
                  if (dragFrom.current !== null) reorder(dragFrom.current, index);
                  dragFrom.current = null;
                }}
                onPointerDown={(event) => {
                  if (event.pointerType === 'touch') dragFrom.current = index;
                }}
                onPointerUp={(event) => {
                  if (event.pointerType === 'touch' && dragFrom.current !== null) {
                    const target = document.elementFromPoint(event.clientX, event.clientY);
                    const item = target?.closest('[data-route-index]');
                    const to = item ? Number((item as HTMLElement).dataset.routeIndex) : index;
                    if (Number.isInteger(to)) reorder(dragFrom.current, to);
                    dragFrom.current = null;
                  }
                }}
                data-route-index={index}
              >
                <span className="day-route-index">{index + 1}</span>
                <div className="day-route-stop-body">
                  <strong>{record ? record.pets.join(', ') || record.tutor : stop.recordId}</strong>
                  <span>
                    {kindLabel(stop.kind)}
                    {record ? ` — ${record.tutor} — ${record.address}` : ''}
                  </span>
                  {record && (
                    <span>Coleta agendada: {record.pickupTime}</span>
                  )}
                  {unlocated && <span className="map-missing-coords">Sem localização no mapa</span>}
                  {metric?.distanceToNextKm != null && !suggestion && (
                    <span>Cerca de {formatKm(metric.distanceToNextKm)} km até a próxima parada</span>
                  )}
                </div>
                <div className="day-route-move">
                  <button
                    type="button"
                    className="secondary-button"
                    aria-label="Subir parada"
                    disabled={index === 0 || optimizing || saving}
                    onClick={() => reorder(index, index - 1)}
                  >
                    Subir
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    aria-label="Descer parada"
                    disabled={index === displayed.length - 1 || optimizing || saving}
                    onClick={() => reorder(index, index + 1)}
                  >
                    Descer
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
