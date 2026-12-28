import DriverMap from '../components/DriverMap';
import StateMessage from '../components/StateMessage';
import { useAppStateContext } from '../hooks/AppStateProvider';
import { useDriverLocation } from '../hooks/useDriverLocation';
import { getTodayIsoDate } from '../date';
import { formatPetNames, getStatusMessages } from '../status';
import { isTrackingActive } from '../tracking';
import type { PetRecord } from '../types';

function isActiveTrip(record: PetRecord): boolean {
  return record.pickupStatus === 'a_caminho' || record.returnStatus === 'a_caminho';
}

function tripPhase(record: PetRecord): string {
  if (record.returnStatus === 'a_caminho') return 'Devolução a caminho';
  return 'Retirada a caminho';
}

function isNextStop(record: PetRecord, today: string): boolean {
  return record.pickupDate === today && record.completed !== true;
}

function formatLocationTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('pt-BR');
}

export default function MapPage() {
  const { state, loading, error, refresh } = useAppStateContext();
  const driverLocation = useDriverLocation();
  const today = getTodayIsoDate();
  const tracking = isTrackingActive(state) || driverLocation.tracking;
  const activeTrips = state?.items.filter(isActiveTrip) ?? [];
  const nextStops = state?.items.filter((record) => isNextStop(record, today)) ?? [];

  return (
    <section className="page">
      <header className="page-header">
        <p className="page-kicker">Rastreamento</p>
        <h1>Mapa em tempo real</h1>
        <p className="page-description">Acompanhamento operacional do motorista.</p>
      </header>

      <div className="map-layout">
        <section className="map-canvas-panel" aria-label="Mapa do motorista">
          <DriverMap
            location={driverLocation.location}
            tracking={tracking}
            stops={nextStops}
          />
        </section>

        <section className="map-status-panel" aria-labelledby="map-status-title">
          <h2 id="map-status-title">Status atual</h2>

          {loading && state === null && <p className="status-panel-empty">Carregando status...</p>}

          {!loading && error && state === null && (
            <StateMessage
              message="Não foi possível carregar os cadastros."
              tone="error"
              action={{ label: 'Tentar novamente', onClick: refresh }}
            />
          )}

          {state !== null && (
            <>
              <p className="map-returning-status">
                <span className={`operational-status ${state.returningToStore ? 'operational-status-info' : 'operational-status-neutral'}`}>
                  {state.returningToStore ? 'Motorista retornando à loja' : 'Motorista não está retornando à loja'}
                </span>
              </p>

              <ul className="status-list">
                {getStatusMessages(state).map((message, index) => (
                  <li key={`${message}-${index}`}>{message}</li>
                ))}
              </ul>

              {activeTrips.length > 0 && (
                <>
                  <h3>Deslocamentos ativos</h3>
                  <ul className="map-trip-list">
                    {activeTrips.map((record) => (
                      <li className="map-trip" key={record.id}>
                        <strong>{formatPetNames(record.pets)}</strong>
                        <span>{tripPhase(record)}</span>
                        <span>{record.tutor} — {record.address}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}

              <h3>Próximas coletas</h3>
              {nextStops.length === 0 ? (
                <p className="status-panel-empty">Nenhuma coleta pendente para hoje.</p>
              ) : (
                <ul className="map-trip-list">
                  {nextStops.map((record) => (
                    <li className="map-trip" key={record.id}>
                      <strong>{formatPetNames(record.pets)}</strong>
                      <span>{record.tutor} — {record.address}</span>
                      {(record.latitude == null || record.longitude == null) && (
                        <span className="map-missing-coords">Sem localização no mapa</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {driverLocation.location ? (
            <p className="map-location-status" role="status">
              {tracking
                ? 'Localização do motorista em tempo real.'
                : `Última localização ativa em ${formatLocationTime(driverLocation.location.updatedAt)}.`}
            </p>
          ) : (
            <p className="map-unavailable" role="status">
              {driverLocation.error
                ? 'Não foi possível carregar a localização do motorista.'
                : 'Localização do motorista indisponível.'}
            </p>
          )}

        </section>
      </div>
    </section>
  );
}
