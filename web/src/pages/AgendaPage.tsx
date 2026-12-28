import { useEffect, useState } from 'react';
import { ApiError, deleteRecord } from '../api';
import MonthCalendar from '../components/MonthCalendar';
import PetRecordCard from '../components/PetRecordCard';
import StateMessage from '../components/StateMessage';
import { useAppStateContext } from '../hooks/AppStateProvider';
import { formatPickupDate, getRecordDates, getTodayIsoDate } from '../date';
import type { PetRecord } from '../types';

function isCompleted(record: PetRecord): boolean {
  return record.pickupStatus === 'coletado' && record.returnStatus === 'entregue';
}

function byPickupTime(left: PetRecord, right: PetRecord): number {
  return (left.pickupTime || '').localeCompare(right.pickupTime || '');
}

export default function AgendaPage() {
  const { state, loading, error, refresh, removeRecord } = useAppStateContext();
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayIsoDate());
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const items = state?.items ?? [];
  const dates = getRecordDates(items);
  const datesKey = dates.join('\u0001');
  const today = getTodayIsoDate();

  useEffect(() => {
    setSelectedDate((current) => {
      if (current === today) return current;
      if (current && dates.includes(current)) return current;
      return today;
    });
  }, [datesKey, today]);

  const selectedRecords = selectedDate
    ? items.filter((record) => record.pickupDate === selectedDate).slice().sort(byPickupTime)
    : [];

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

  return (
    <section className="page agenda-page">
      <header className="page-header">
        <h1>Agenda</h1>
        <p className="page-description">Pets do dia por data de coleta.</p>
      </header>

      {loading && state === null && <StateMessage message="Carregando cadastros..." />}

      {!loading && error && state === null && (
        <StateMessage
          message="Não foi possível carregar os cadastros."
          tone="error"
          action={{ label: 'Tentar novamente', onClick: refresh }}
        />
      )}

      {!loading && state !== null && items.length === 0 && (
        <StateMessage message="Nenhum cadastro agendado." />
      )}

      {successMessage && <p className="form-success" role="status">{successMessage}</p>}
      {errorMessage && <p className="form-error" role="alert">{errorMessage}</p>}

      {state !== null && items.length > 0 && (
        <section className="agenda-layout" aria-label="Agenda de cadastros">
          <div className="agenda-calendar-pane">
            <MonthCalendar
              dates={dates}
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              getCount={(date) => items.filter((record) => record.pickupDate === date).length}
            />
          </div>

          <div className="agenda-day-panel" aria-live="polite">
            <div className="agenda-day-header">
              <h2 className="agenda-day-title">Pets do dia</h2>
              <p className="agenda-day-date">{formatPickupDate(selectedDate)}</p>
              <p className="agenda-day-count">
                {selectedRecords.length === 1
                  ? '1 cadastro'
                  : `${selectedRecords.length} cadastros`}
              </p>
            </div>
            {selectedRecords.length > 0 ? (
              <div className="record-grid record-grid--compact agenda-record-grid">
                {selectedRecords.map((record) => {
                  const completed = isCompleted(record);
                  return (
                    <PetRecordCard
                      key={record.id}
                      record={record}
                      onStatusChange={async () => undefined}
                      readOnly={completed}
                      editable={!completed}
                      compact
                      onDetailsSaved={refresh}
                      onDelete={handleDelete}
                      deleting={deletingId === record.id}
                      showStatusControls={false}
                    />
                  );
                })}
              </div>
            ) : (
              <StateMessage message="Nenhum cadastro agendado nesta data." />
            )}
          </div>
        </section>
      )}
    </section>
  );
}
