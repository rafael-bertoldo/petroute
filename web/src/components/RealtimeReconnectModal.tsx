import { useEffect, useRef, useState } from 'react';
import { useAppStateContext } from '../hooks/AppStateProvider';

export default function RealtimeReconnectModal() {
  const { realtimeStatus } = useAppStateContext();
  const dialogRef = useRef<HTMLDivElement>(null);
  const continueButtonRef = useRef<HTMLButtonElement>(null);
  const [dismissed, setDismissed] = useState(false);
  const connectionLost = realtimeStatus === 'reconnecting' || realtimeStatus === 'error';
  const open = connectionLost && !dismissed;

  useEffect(() => {
    if (realtimeStatus === 'connected' || realtimeStatus === 'connecting') {
      setDismissed(false);
    }
  }, [realtimeStatus]);

  useEffect(() => {
    if (!open) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    continueButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();
        setDismissed(true);
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="modal-backdrop realtime-reconnect-backdrop">
      <div
        className="modal-dialog realtime-reconnect-modal"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="realtime-reconnect-title"
        aria-describedby="realtime-reconnect-text"
      >
        <div className="modal-header">
          <h2 className="modal-title" id="realtime-reconnect-title">
            Reconectando
          </h2>
        </div>
        <p id="realtime-reconnect-text">
          A conexão em tempo real caiu. Tentando reconectar…
        </p>
        <div className="realtime-reconnect-actions">
          <button
            type="button"
            className="primary-button"
            ref={continueButtonRef}
            onClick={() => setDismissed(true)}
          >
            Continuar
          </button>
        </div>
      </div>
    </div>
  );
}
