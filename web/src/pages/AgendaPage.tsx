import { useEffect, useState } from 'react';
import DateTabs from '../components/DateTabs';
import PetRecordCard from '../components/PetRecordCard';
import StateMessage from '../components/StateMessage';
import { useAppStateContext } from '../hooks/AppStateProvider';
import { formatPickupDate, getRecordDates, getTodayIsoDate, reconcileRecordDate } from '../date';
import type { PetRecord } from '../types';

function isCompleted(record: PetRecord): boolean {
  return record.pickupStatus === 'coletado' && record.returnStatus === 'entregue';
}

function byPickupTime(left: PetRecord, right: PetRecord): number {
  return (left.pickupTime || '').localeCompare(right.pickupTime || '');
}

export default function AgendaPage() {
  const { state, loading, error, refresh } = useAppStateContext();
  const [activeDate, setActiveDate] = useState<string | null>(null);

  const items = state?.items ?? [];
  const dates = getRecordDates(items);
  const datesKey = dates.join('\u0001');

  useEffect(() => {
    setActiveDate((current) => reconcileRecordDate(current, dates, getTodayIsoDate()));
  }, [datesKey]);

  return (
    <section className="page">
      <h1>Agenda</h1>
      <p className="page-description">Todos os pets agendados, agrupados por data de coleta.</p>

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
        <section className="agenda-records" aria-label="Agenda de cadastros">
          <DateTabs
            id="agenda-date"
            label="Dias com cadastros agendados"
            dates={dates}
            activeDate={activeDate}
            onChange={setActiveDate}
            formatDate={formatPickupDate}
            getCount={(date) => items.filter((record) => record.pickupDate === date).length}
          >
            {(date) => {
              const records = items
                .filter((record) => record.pickupDate === date)
                .slice()
                .sort(byPickupTime);

              return records.length > 0 ? (
                <div className="record-grid">
                  {records.map((record) => (
                    <PetRecordCard
                      key={record.id}
                      record={record}
                      onStatusChange={async () => undefined}
                      readOnly={isCompleted(record)}
                      showStatusControls={false}
                    />
                  ))}
                </div>
              ) : (
                <StateMessage message="Nenhum cadastro agendado nesta data." />
              );
            }}
          </DateTabs>
        </section>
      )}
    </section>
  );
}
