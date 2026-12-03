import { useEffect, useRef, useState } from 'react';
import type { RecordStatusPatch } from '../api';
import type { PetRecord, PickupStatus, ReturnStatus } from '../types';
import { buildWazeUrl } from '../waze';

type PetRecordCardProps = {
  record: PetRecord;
  onStatusChange: (patch: RecordStatusPatch) => Promise<void>;
};

type StatusSnapshot = {
  pickupStatus: PickupStatus;
  returnStatus: ReturnStatus;
};

export default function PetRecordCard({ record, onStatusChange }: PetRecordCardProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const [statusOverride, setStatusOverride] = useState<StatusSnapshot | null>(null);

  const pickupStatus = statusOverride?.pickupStatus ?? record.pickupStatus;
  const returnStatus = statusOverride?.returnStatus ?? record.returnStatus;

  const latestStatusRef = useRef({ pickupStatus, returnStatus });
  latestStatusRef.current = { pickupStatus, returnStatus };

  // Drop the optimistic snapshot once the server data reflects it.
  useEffect(() => {
    if (
      statusOverride !== null &&
      record.pickupStatus === statusOverride.pickupStatus &&
      record.returnStatus === statusOverride.returnStatus
    ) {
      setStatusOverride(null);
    }
  }, [record.pickupStatus, record.returnStatus, statusOverride]);

  // Reset transient state if the card is reused for a different record.
  useEffect(() => {
    setStatusOverride(null);
    setPending(false);
    setError(false);
  }, [record.id]);

  async function handleStatusChange(patch: RecordStatusPatch): Promise<void> {
    if (pending) return;

    setPending(true);
    setError(false);

    try {
      await onStatusChange(patch);
      setStatusOverride({
        pickupStatus: patch.pickupStatus ?? latestStatusRef.current.pickupStatus,
        returnStatus: patch.returnStatus ?? latestStatusRef.current.returnStatus,
      });
    } catch {
      // Keep the previously displayed status when the request fails.
      setError(true);
    } finally {
      setPending(false);
    }
  }

  function renderPickupControl() {
    if (pickupStatus === 'pendente') {
      return (
        <button
          type="button"
          className="status-button"
          onClick={() => handleStatusChange({ pickupStatus: 'a_caminho' })}
          disabled={pending}
        >
          Retirada: marcar a caminho
        </button>
      );
    }

    if (pickupStatus === 'a_caminho') {
      return (
        <button
          type="button"
          className="status-button"
          onClick={() => handleStatusChange({ pickupStatus: 'coletado' })}
          disabled={pending}
        >
          Retirada: marcar coletado
        </button>
      );
    }

    return <span className="status-done">Retirada: coletado</span>;
  }

  function renderReturnControl() {
    if (returnStatus === 'pendente') {
      return (
        <button
          type="button"
          className="status-button"
          onClick={() => handleStatusChange({ returnStatus: 'a_caminho' })}
          disabled={pending}
        >
          Devolução: marcar a caminho
        </button>
      );
    }

    if (returnStatus === 'a_caminho') {
      return (
        <button
          type="button"
          className="status-button"
          onClick={() => handleStatusChange({ returnStatus: 'entregue' })}
          disabled={pending}
        >
          Devolução: marcar entregue
        </button>
      );
    }

    return <span className="status-done">Devolução: entregue</span>;
  }

  return (
    <article className="record-card">
      <h2 className="record-tutor">{record.tutor}</h2>
      <p className="record-address">{record.address}</p>

      <div className="record-pets">
        <span className="pets-label">Pets</span>
        <ul className="pet-list">
          {record.pets.map((pet, index) => (
            <li className="pet-chip" key={`${pet}-${index}`}>{pet}</li>
          ))}
        </ul>
      </div>

      <div className="status-controls" aria-busy={pending}>
        {renderPickupControl()}
        {renderReturnControl()}
      </div>

      {error && (
        <p className="status-error" role="alert">
          Não foi possível atualizar o status.
        </p>
      )}

      <a
        className="waze-link"
        href={buildWazeUrl(record.address)}
        target="_blank"
        rel="noopener noreferrer"
      >
        Abrir no Waze
      </a>
    </article>
  );
}
