import { useAppStateContext } from '../hooks/AppStateProvider';
import type { RealtimeStatus } from '../realtime';

const LABELS: Record<RealtimeStatus, string> = {
  connected: 'Tempo real conectado',
  connecting: 'Conectando em tempo real…',
  reconnecting: 'Reconectando em tempo real…',
  disconnected: 'Tempo real desconectado',
  error: 'Tempo real indisponível',
};

const DOTS: Record<RealtimeStatus, string> = {
  connected: '●',
  connecting: '◌',
  reconnecting: '◌',
  disconnected: '○',
  error: '○',
};

export default function RealtimeStatusBadge() {
  const { realtimeStatus } = useAppStateContext();
  const label = LABELS[realtimeStatus];

  return (
    <p
      className={`realtime-badge realtime-badge-${realtimeStatus}`}
      role="status"
      aria-live="polite"
      aria-label={label}
      title={label}
    >
      <span className="realtime-badge-dot" aria-hidden="true">{DOTS[realtimeStatus]}</span>
      <span className="realtime-badge-text">{label}</span>
    </p>
  );
}
