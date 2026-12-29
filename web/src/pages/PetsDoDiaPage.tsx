import { useState } from 'react';
import { ApiError, deleteRecord } from '../api';
import PetRecordCard from '../components/PetRecordCard';
import PetRegistrationForm from '../components/PetRegistrationForm';
import StateMessage from '../components/StateMessage';
import { useAppStateContext } from '../hooks/AppStateProvider';
import { getReceptionStatusItems } from '../status';
import { addressUnlocatedSaveNotice } from '../addressUnlocated';
import { formatPickupDate, getTodayIsoDate } from '../date';
import type { PetRecord } from '../types';

function isCompleted(record: PetRecord): boolean {
  return record.pickupStatus === 'coletado' && record.returnStatus === 'entregue';
}

export default function PetsDoDiaPage() {
  const { state, loading, error, refresh, removeRecord } = useAppStateContext();

  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [successWarning, setSuccessWarning] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [topTab, setTopTab] = useState<'active' | 'completed'>('active');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const today = getTodayIsoDate();
  const todayItems = state?.items.filter((record) => record.pickupDate === today) ?? [];
  const activeItems = todayItems.filter((record) => !isCompleted(record));
  const concludedItems = todayItems.filter(isCompleted);

  async function handleDelete(record: PetRecord): Promise<void> {
    if (deletingId) return;

    setDeletingId(record.id);
    setSuccessMessage(null);
    setSuccessWarning(false);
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
    const unlocatedNotice = addressUnlocatedSaveNotice(created);
    if (unlocatedNotice) {
      setSuccessMessage(unlocatedNotice);
      setSuccessWarning(true);
      return;
    }
    setSuccessWarning(false);
    setSuccessMessage(
      created.pickupDate === today
        ? `Cadastro de ${created.tutor} salvo.`
        : `Cadastro de ${created.tutor} salvo para ${formatPickupDate(created.pickupDate)}.`,
    );
  }

  const statusItems = state !== null ? getReceptionStatusItems(state) : [];
  const hasActiveTransit = statusItems.some((item) => item.tone === 'transit');

  return (
    <section className="page">
      <header className="page-header">
        <h1>Pets do dia</h1>
        <p className="page-description">Cadastros, status e edição do dia.</p>
        <p>
          <a href="/mapa#rota-do-dia">Rota do dia</a>
        </p>
      </header>

      <section
        className={`status-panel ${hasActiveTransit ? 'status-panel--transit' : 'status-panel--idle'}`}
        aria-labelledby="status-panel-title"
      >
        <h2 id="status-panel-title">Status do motorista</h2>
        {loading && state === null ? (
          <p className="status-panel-empty">Carregando status...</p>
        ) : state !== null ? (
          <ul className="status-list">
            {statusItems.map((item, index) => (
              <li
                key={`${item.message}-${index}`}
                className={`status-item status-item--${item.tone}`}
                data-tone={item.tone}
              >
                <span className="status-item-dot" aria-hidden="true" />
                <span className="status-item-text">{item.message}</span>
              </li>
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
          defaultPickupDate={today}
        />
      </section>

      {successMessage && (
        <p className={successWarning ? 'field-warning' : 'form-success'} role="status">
          {successMessage}
        </p>
      )}
      {errorMessage && <p className="form-error" role="alert">{errorMessage}</p>}

      <section className="reception-records" aria-label="Cadastros de hoje">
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

        {error && state === null ? (
          <StateMessage
            message="Não foi possível carregar os cadastros."
            tone="error"
            action={{ label: 'Tentar novamente', onClick: refresh }}
          />
        ) : (
          <>
            {topTab === 'active' && (
              <div className="tab-panel" role="tabpanel">
                {activeItems.length > 0 ? (
                  <div className="record-grid record-grid--compact">
                    {activeItems.map((record) => (
                      <PetRecordCard
                        key={record.id}
                        record={record}
                        onStatusChange={async () => undefined}
                        editable
                        compact
                        onDetailsSaved={refresh}
                        onDelete={handleDelete}
                        deleting={deletingId === record.id}
                      />
                    ))}
                  </div>
                ) : (
                  !loading && <StateMessage message="Nenhum cadastro ativo hoje." />
                )}
              </div>
            )}

            {topTab === 'completed' && (
              <div className="tab-panel" role="tabpanel">
                {concludedItems.length > 0 ? (
                  <div className="record-grid record-grid--compact concluded-grid">
                    {concludedItems.map((record) => (
                      <PetRecordCard
                        key={record.id}
                        record={record}
                        onStatusChange={async () => undefined}
                        readOnly
                        compact
                        onDelete={handleDelete}
                        deleting={deletingId === record.id}
                      />
                    ))}
                  </div>
                ) : (
                  !loading && <StateMessage message="Nenhum cadastro concluído hoje." />
                )}
              </div>
            )}
          </>
        )}
      </section>
    </section>
  );
}
