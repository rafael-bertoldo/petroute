import { useEffect, useState } from 'react';
import {
  setReturningToStore,
  updateRecordStatus,
  type RecordStatusPatch,
} from '../api';
import PetRecordCard from '../components/PetRecordCard';
import StateMessage from '../components/StateMessage';
import { useAppState } from '../hooks/useAppState';

export default function DriverPage() {
  const { state, loading, error, refresh } = useAppState();

  const serverReturning = state?.returningToStore ?? false;
  const [returningOverride, setReturningOverride] = useState<boolean | null>(null);
  const [updatingReturning, setUpdatingReturning] = useState(false);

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

    try {
      const saved = await setReturningToStore(next);
      setReturningOverride(saved);
      refresh();
    } catch {
      setReturningOverride(previous);
    } finally {
      setUpdatingReturning(false);
    }
  }

  const isEmpty = state !== null && state.items.length === 0;

  return (
    <section className="page">
      <div className="page-header-row">
        <div>
          <h1>Motorista</h1>
          <p className="page-description">Cadastros prontos para a entrega.</p>
        </div>

        <div className="header-actions">
          <button
            type="button"
            className={`toggle-button${returningToStore ? ' toggle-button-active' : ''}`}
            aria-pressed={returningToStore}
            onClick={handleReturningToggle}
            disabled={updatingReturning}
          >
            Retornando a loja
            {returningToStore && <span className="badge">Ativo</span>}
          </button>

          <button
            type="button"
            className="secondary-button"
            onClick={refresh}
            disabled={loading}
          >
            Atualizar lista
          </button>
        </div>
      </div>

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

      {state !== null && state.items.length > 0 && (
        <div className="record-grid">
          {state.items.map((record) => (
            <PetRecordCard
              key={record.id}
              record={record}
              onStatusChange={(patch) => handleStatusChange(record.id, patch)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
