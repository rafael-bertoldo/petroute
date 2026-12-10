import { useEffect, useState } from 'react';
import { ApiError, deleteRecord } from '../api';
import DateTabs from '../components/DateTabs';
import PetRecordCard from '../components/PetRecordCard';
import PetRegistrationForm from '../components/PetRegistrationForm';
import StateMessage from '../components/StateMessage';
import { useAppStateContext } from '../hooks/AppStateProvider';
import { getStatusMessages } from '../status';
import { formatPickupDate, getRecordDates, getTodayIsoDate, reconcileRecordDate } from '../date';
import type { PetRecord } from '../types';

function isCompleted(record: PetRecord): boolean {
  return record.pickupStatus === 'coletado' && record.returnStatus === 'entregue';
}

export default function PetsDoDiaPage() {
  const { state, loading, refresh, removeRecord } = useAppStateContext();

  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [topTab, setTopTab] = useState<'active' | 'completed'>('active');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [activeDate, setActiveDate] = useState<string | null>(null);
  const [completedDate, setCompletedDate] = useState<string | null>(null);

  const activeItems = state?.items.filter((record) => !isCompleted(record)) ?? [];
  const concludedItems = state?.items.filter(isCompleted) ?? [];
  const activeDates = getRecordDates(activeItems);
  const completedDates = getRecordDates(concludedItems);
  const activeDatesKey = activeDates.join('\u0001');
  const completedDatesKey = completedDates.join('\u0001');

  useEffect(() => {
    setActiveDate((current) => reconcileRecordDate(current, activeDates, getTodayIsoDate()));
  }, [activeDatesKey]);

  useEffect(() => {
    setCompletedDate((current) => reconcileRecordDate(current, completedDates, getTodayIsoDate()));
  }, [completedDatesKey]);

  async function handleDelete(record: PetRecord): Promise<void> {
    if (deletingId) return;

    setDeletingId(record.id);
    setSuccessMessage(null);
    setErrorMessage(null);

    try {
      await deleteRecord(record.id);
      removeRecord(record.id);
      refresh();
      setSuccessMessage(`Cadastro de ${record.tutor} excluído.`);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'NOT_FOUND') {
        setErrorMessage('Cadastro não encontrado. Atualize a lista e tente novamente.');
      } else {
        setErrorMessage(error instanceof ApiError ? error.message : 'Não foi possível excluir o cadastro.');
      }
    } finally {
      setDeletingId(null);
    }
  }

  function handleCreated(created: PetRecord): void {
    refresh();
    setErrorMessage(null);
    setSuccessMessage(`Cadastro de ${created.tutor} salvo.`);
  }

  const registrationPickupDate = activeDate ?? getTodayIsoDate();

  return (
    <section className="page">
      <h1>Pets do dia</h1>
      <p className="page-description">Agenda operacional do dia: cadastros, status, edição e exclusão.</p>

      <section className="status-panel" aria-labelledby="status-panel-title">
        <h2 id="status-panel-title">Status do motorista</h2>
        {loading && state === null ? (
          <p className="status-panel-empty">Carregando status...</p>
        ) : state !== null ? (
          <ul className="status-list">
            {getStatusMessages(state).map((message, index) => (
              <li key={`${message}-${index}`}>{message}</li>
            ))}
          </ul>
        ) : (
          <p className="status-panel-empty">Não foi possível carregar os cadastros.</p>
        )}
      </section>

      <section
        className="reception-registration"
        aria-labelledby="pets-day-registration-title"
      >
        <h2 className="record-form-title" id="pets-day-registration-title">
          Novo cadastro
        </h2>
        <PetRegistrationForm
          idPrefix="pets-day-registration"
          onCreated={handleCreated}
          defaultPickupDate={registrationPickupDate}
        />
      </section>

      {successMessage && <p className="form-success" role="status">{successMessage}</p>}
      {errorMessage && <p className="form-error" role="alert">{errorMessage}</p>}

      <section className="reception-records" aria-label="Cadastros por coleta">
        <div className="top-tabs" role="tablist" aria-label="Tipo de cadastro">
          <button
            type="button"
            role="tab"
            aria-selected={topTab === 'active'}
            className={`tab-button${topTab === 'active' ? ' tab-button-active' : ''}`}
            onClick={() => setTopTab('active')}
          >
            Ativos <span className="tab-count">{activeItems.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={topTab === 'completed'}
            className={`tab-button${topTab === 'completed' ? ' tab-button-active' : ''}`}
            onClick={() => setTopTab('completed')}
          >
            Concluídas <span className="tab-count">{concludedItems.length}</span>
          </button>
        </div>

        {topTab === 'active' && (
          <div className="tab-panel" role="tabpanel">
            <DateTabs
              id="active-date"
              label="Dias com cadastros ativos"
              dates={activeDates}
              activeDate={activeDate}
              onChange={setActiveDate}
              formatDate={formatPickupDate}
              getCount={(date) => activeItems.filter((record) => record.pickupDate === date).length}
            >
              {(date) => activeItems.filter((record) => record.pickupDate === date).length > 0 ? (
                <div className="record-grid">
                  {activeItems
                    .filter((record) => record.pickupDate === date)
                    .map((record) => (
                      <PetRecordCard
                        key={record.id}
                        record={record}
                        onStatusChange={async () => undefined}
                        editable
                        onDetailsSaved={refresh}
                        onDelete={handleDelete}
                        deleting={deletingId === record.id}
                      />
                    ))}
                </div>
              ) : (
                !loading && <StateMessage message="Nenhum cadastro ativo nesta data." />
              )}
            </DateTabs>
          </div>
        )}

        {topTab === 'completed' && (
          <div className="tab-panel" role="tabpanel">
            <DateTabs
              id="concluded-date"
              label="Dias com cadastros concluídos"
              dates={completedDates}
              activeDate={completedDate}
              onChange={setCompletedDate}
              formatDate={formatPickupDate}
              getCount={(date) => concludedItems.filter((record) => record.pickupDate === date).length}
            >
              {(date) => concludedItems.filter((record) => record.pickupDate === date).length > 0 ? (
                <div className="record-grid concluded-grid">
                  {concludedItems
                    .filter((record) => record.pickupDate === date)
                    .map((record) => (
                      <PetRecordCard
                        key={record.id}
                        record={record}
                        onStatusChange={async () => undefined}
                        readOnly
                        onDelete={handleDelete}
                        deleting={deletingId === record.id}
                      />
                    ))}
                </div>
              ) : (
                !loading && <StateMessage message="Nenhum cadastro concluído nesta data." />
              )}
            </DateTabs>
          </div>
        )}
      </section>
    </section>
  );
}
