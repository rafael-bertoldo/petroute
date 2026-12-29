import { useEffect, useMemo, useState } from 'react';
import {
  setReturningToStore,
  updateRecordStatus,
  type RecordStatusPatch,
} from '../api';
import DateTabs from '../components/DateTabs';
import PetRecordCard from '../components/PetRecordCard';
import StateMessage from '../components/StateMessage';
import { useAppStateContext } from '../hooks/AppStateProvider';
import { useRouteMetrics } from '../hooks/useRouteMetrics';
import { formatPickupDate, getRecordDates, getTodayIsoDate, reconcileRecordDate } from '../date';
import { sortActiveTripRecords } from '../driverPriority';
import { formatKm, formatRouteTotals, stopKey } from '../route';

export default function DriverPage() {
  const { state, loading, error, refresh } = useAppStateContext();

  const serverReturning = state?.returningToStore ?? false;
  const [returningOverride, setReturningOverride] = useState<boolean | null>(null);
  const [updatingReturning, setUpdatingReturning] = useState(false);
  const [returningError, setReturningError] = useState(false);
  const [activeDate, setActiveDate] = useState<string | null>(null);
  const [concludedDate, setConcludedDate] = useState<string | null>(null);
  const [topLevelTab, setTopLevelTab] = useState<'active' | 'concluded'>('active');

  const returningToStore = returningOverride ?? serverReturning;

  // Clear the optimistic value once polling brings the server state in sync.
  useEffect(() => {
    if (
      returningOverride !== null &&
      state !== null &&
      state.returningToStore === returningOverride
    ) {
      setReturningOverride(null);
    }
  }, [state, returningOverride]);

  async function handleStatusChange(id: string, patch: RecordStatusPatch): Promise<void> {
    await updateRecordStatus(id, patch);
    refresh();
  }

  async function handleReturningToggle(): Promise<void> {
    if (updatingReturning) return;

    const previous = returningToStore;
    const next = !previous;

    setReturningOverride(next);
    setUpdatingReturning(true);
    setReturningError(false);

    try {
      const saved = await setReturningToStore(next);
      setReturningOverride(saved);
      refresh();
    } catch {
      setReturningOverride(previous);
      setReturningError(true);
    } finally {
      setUpdatingReturning(false);
    }
  }

  const activeItems = state?.items.filter((record) =>
    !(record.pickupStatus === 'coletado' && record.returnStatus === 'entregue'),
  ) ?? [];
  const concludedItems = state?.items.filter((record) =>
    record.pickupStatus === 'coletado' && record.returnStatus === 'entregue',
  ) ?? [];
  const isEmpty = state !== null && activeItems.length === 0 && concludedItems.length === 0;

  const today = getTodayIsoDate();
  const savedPlan = state?.routePlan?.routeDate === today ? state.routePlan : null;
  const { metrics, refresh: refreshMetrics } = useRouteMetrics(
    savedPlan != null,
    savedPlan ? `${savedPlan.version}:${savedPlan.updatedAt}` : null,
  );

  const activeDates = [...getRecordDates(activeItems)];
  if (savedPlan && !activeDates.includes(today)) activeDates.unshift(today);
  const concludedDates = getRecordDates(concludedItems);
  const planVisits = useMemo(() => {
    if (!savedPlan) return [];
    return savedPlan.stops.flatMap((stop) => {
      const record = state?.items.find((item) => item.id === stop.recordId);
      return record ? [{ record, kind: stop.kind, sequence: stop.sequence }] : [];
    });
  }, [savedPlan, state?.items]);
  const planRecordIds = useMemo(
    () => new Set(planVisits.map((visit) => visit.record.id)),
    [planVisits],
  );
  const metricByKey = new Map(
    metrics && metrics.method ? metrics.stops.map((stop) => [stopKey(stop), stop]) : [],
  );
  const totals = metrics && metrics.method
    ? formatRouteTotals(metrics.method, metrics.totalDistanceKm, metrics.totalDurationMin)
    : '';
  const activeDatesKey = activeDates.join('\u0001');
  const concludedDatesKey = concludedDates.join('\u0001');

  useEffect(() => {
    setActiveDate((current) => reconcileRecordDate(current, activeDates));
  }, [activeDatesKey]);

  useEffect(() => {
    setConcludedDate((current) => reconcileRecordDate(current, concludedDates));
  }, [concludedDatesKey]);


  return (
    <section className="page">
      <div className="page-header-row">
        <header className="page-header">
          <h1>Motorista</h1>
          <p className="page-description">Cadastros prontos para entrega.</p>
        </header>

        <div className="header-actions">
          <button
            type="button"
            className={`toggle-button${returningToStore ? ' toggle-button-active' : ''}`}
            aria-pressed={returningToStore}
            onClick={handleReturningToggle}
            disabled={updatingReturning}
          >
            Retornando a loja
            {updatingReturning ? (
              <span className="badge">Atualizando...</span>
            ) : returningToStore ? (
              <span className="badge">Ativo</span>
            ) : null}
          </button>

          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              refresh();
              void refreshMetrics();
            }}
            disabled={loading}
            aria-busy={loading}
          >
            Atualizar lista
          </button>
        </div>
      </div>

      {returningError && (
        <StateMessage
          message="Não foi possível atualizar o status de retorno à loja."
          tone="error"
        />
      )}

      {loading && <StateMessage message="Carregando cadastros..." />}

      {!loading && error && state === null && (
        <StateMessage
          message="Não foi possível carregar os cadastros."
          tone="error"
          action={{ label: 'Tentar novamente', onClick: refresh }}
        />
      )}

      {!loading && isEmpty && (
        <StateMessage message="Nenhum cadastro ainda. Volte à recepção para cadastrar." />
      )}

      {state !== null && (activeItems.length > 0 || concludedItems.length > 0) && (
        <div className="top-tabs">
          <div className="top-tab-list" role="tablist" aria-label="Cadastros do motorista">
            <button
              type="button"
              role="tab"
              aria-selected={topLevelTab === 'active'}
              className={`top-tab${topLevelTab === 'active' ? ' top-tab-active' : ''}`}
              onClick={() => setTopLevelTab('active')}
            >
              Em andamento
              <span className="tab-count">{activeItems.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={topLevelTab === 'concluded'}
              className={`top-tab${topLevelTab === 'concluded' ? ' top-tab-active' : ''}`}
              onClick={() => setTopLevelTab('concluded')}
            >
              Concluídas
              <span className="tab-count">{concludedItems.length}</span>
            </button>
          </div>

          {topLevelTab === 'active' && (
            <section className="record-section" aria-label="Cadastros em andamento">
              <DateTabs
                id="active-date"
                label="Dias com coletas em andamento"
                dates={activeDates}
                activeDate={activeDate}
                onChange={setActiveDate}
                formatDate={formatPickupDate}
                getCount={(date) => activeItems.filter((record) => record.pickupDate === date).length}
              >
                {(date) => {
                  if (savedPlan && date === today && planVisits.length > 0) {
                    const leftover = sortActiveTripRecords(
                      activeItems.filter((record) => record.pickupDate === date && !planRecordIds.has(record.id)),
                    );
                    return (
                      <div className="driver-route-list">
                        {totals && <p className="day-route-totals">{totals}</p>}
                        {metrics && 'attribution' in metrics && metrics.attribution && (
                          <p className="day-route-attribution">{metrics.attribution}</p>
                        )}
                        <p className="day-route-note">O cálculo começa na loja.</p>
                        {planVisits.map((visit) => {
                          const key = stopKey({ recordId: visit.record.id, kind: visit.kind });
                          const metric = metricByKey.get(key);
                          return (
                            <div key={key} className="driver-route-stop">
                              <span className="day-route-index" aria-label={`Parada ${visit.sequence}`}>
                                {visit.sequence}
                              </span>
                              <div className="driver-route-stop-body">
                                <PetRecordCard
                                  record={visit.record}
                                  onStatusChange={(patch) => handleStatusChange(visit.record.id, patch)}
                                />
                                {metric?.distanceToNextKm != null && (
                                  <p className="day-route-note">
                                    Cerca de {formatKm(metric.distanceToNextKm)} km até a próxima parada
                                  </p>
                                )}
                              </div>
                            </div>
                          );
                        })}
                        {leftover.length > 0 && (
                          <>
                            <p className="day-route-note">Fora da rota de hoje</p>
                            <div className="record-grid">
                              {leftover.map((record) => (
                                <div key={record.id}>
                                  <PetRecordCard
                                    record={record}
                                    onStatusChange={(patch) => handleStatusChange(record.id, patch)}
                                  />
                                </div>
                              ))}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  }
                  const records = sortActiveTripRecords(
                    activeItems.filter((record) => record.pickupDate === date),
                  );
                  return records.length > 0 ? (
                    <div className="record-grid">
                      {records.map((record) => (
                        <div key={record.id}>
                          <PetRecordCard
                            record={record}
                            onStatusChange={(patch) => handleStatusChange(record.id, patch)}
                          />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <StateMessage message="Nenhum cadastro ativo nesta data." />
                  );
                }}
              </DateTabs>
            </section>
          )}

          {topLevelTab === 'concluded' && (
            <section className="record-section concluded-section" aria-label="Cadastros concluídos">
              <DateTabs
                id="concluded-date"
                label="Dias com coletas concluídas"
                dates={concludedDates}
                activeDate={concludedDate}
                onChange={setConcludedDate}
                formatDate={formatPickupDate}
                getCount={(date) => concludedItems.filter((record) => record.pickupDate === date).length}
              >
                {(date) => {
                  const records = concludedItems.filter((record) => record.pickupDate === date);
                  return records.length > 0 ? (
                    <div className="record-grid">
                      {records.map((record) => (
                        <div key={record.id}>
                          <PetRecordCard
                            record={record}
                            onStatusChange={(patch) => handleStatusChange(record.id, patch)}
                            readOnly
                          />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <StateMessage message="Nenhum cadastro concluído nesta data." />
                  );
                }}
              </DateTabs>
            </section>
          )}
        </div>
      )}
    </section>
  );
}
