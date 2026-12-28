import { useEffect, useState } from 'react';
import {
  setReturningToStore,
  updateRecordStatus,
  type RecordStatusPatch,
} from '../api';
import DateTabs from '../components/DateTabs';
import PetRecordCard from '../components/PetRecordCard';
import StateMessage from '../components/StateMessage';
import { useAppStateContext } from '../hooks/AppStateProvider';
import { formatPickupDate, getRecordDates, reconcileRecordDate } from '../date';
import { sortActiveTripRecords } from '../driverPriority';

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

  const activeDates = getRecordDates(activeItems);
  const concludedDates = getRecordDates(concludedItems);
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
          <p className="page-kicker">Operação</p>
          <h1>Motorista</h1>
          <p className="page-description">Cadastros prontos para a entrega.</p>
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
            onClick={refresh}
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
