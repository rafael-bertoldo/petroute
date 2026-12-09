import { MapIcon } from '../components/icons';
import StateMessage from '../components/StateMessage';
import { useAppStateContext } from '../hooks/AppStateProvider';
import { formatPetNames, getStatusMessages } from '../status';
import type { PetRecord } from '../types';

function isActiveTrip(record: PetRecord): boolean {
  return record.pickupStatus === 'a_caminho' || record.returnStatus === 'a_caminho';
}

function tripPhase(record: PetRecord): string {
  if (record.returnStatus === 'a_caminho') return 'Devolução a caminho';
  return 'Retirada a caminho';
}

export default function MapPage() {
  const { state, loading, error, refresh } = useAppStateContext();
  const activeTrips = state?.items.filter(isActiveTrip) ?? [];

  return (
    <section className="page">
      <h1>Mapa em tempo real</h1>
      <p className="page-description">Acompanhamento operacional do motorista.</p>

      <div className="map-layout">
        <section className="map-canvas-panel" aria-label="Mapa do motorista">
          <div className="map-canvas" role="img" aria-label="Mapa base sem localização do motorista">
            <MapIcon className="map-canvas-icon" />
            <p className="map-canvas-title">Mapa base</p>
            <p className="map-canvas-text">Sem coordenadas disponíveis nesta versão.</p>
          </div>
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
            </>
          )}

          <p className="map-unavailable" role="status">
            Localização do motorista indisponível até integração com o app do motorista.
          </p>
        </section>
      </div>
    </section>
  );
}
