import { useEffect, useState } from 'react';
import MonthCalendar from '../components/MonthCalendar';
import PetRecordCard from '../components/PetRecordCard';
import StateMessage from '../components/StateMessage';
import { useAppStateContext } from '../hooks/AppStateProvider';
import { formatPickupDate, getRecordDates } from '../date';
import type { PetRecord } from '../types';

function isCompleted(record: PetRecord): boolean {
  return record.pickupStatus === 'coletado' && record.returnStatus === 'entregue';
}

function byPickupTime(left: PetRecord, right: PetRecord): number {
  return (left.pickupTime || '').localeCompare(right.pickupTime || '');
}

export default function AgendaPage() {
  const { state, loading, error, refresh } = useAppStateContext();
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const items = state?.items ?? [];
  const dates = getRecordDates(items);
  const datesKey = dates.join('\u0001');

  useEffect(() => {
    setSelectedDate((current) => {
      if (current && dates.includes(current)) return current;
      return null;
    });
  }, [datesKey]);

  const selectedRecords = selectedDate
    ? items.filter((record) => record.pickupDate === selectedDate).slice().sort(byPickupTime)
    : [];

  return (
    <section className="page">
      <h1>Agenda</h1>
      <p className="page-description">Todos os pets agendados por data de coleta. Selecione um dia no calendário para ver as entregas.</p>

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
            {selectedDate === null ? (
              <StateMessage message="Selecione um dia no calendário para ver as entregas." />
            ) : (
              <>
                <h2 className="agenda-day-title">Entregas de {formatPickupDate(selectedDate)}</h2>
                {selectedRecords.length > 0 ? (
                  <div className="record-grid agenda-record-grid">
                    {selectedRecords.map((record) => {
                      const completed = isCompleted(record);
                      return (
                        <PetRecordCard
                          key={record.id}
                          record={record}
                          onStatusChange={async () => undefined}
                          readOnly={completed}
                          editable={!completed}
                          onDetailsSaved={refresh}
                          showStatusControls={false}
                        />
                      );
                    })}
                  </div>
                ) : (
                  <StateMessage message="Nenhum cadastro agendado nesta data." />
                )}
              </>
            )}
          </div>
        </section>
      )}
    </section>
  );
}
