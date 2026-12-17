import { MapIcon } from '../components/icons';
import StateMessage from '../components/StateMessage';
import { useAppStateContext } from '../hooks/AppStateProvider';
import { formatPetNames, getStatusMessages } from '../status';
import type { PetRecord } from '../types';
import 'leaflet/dist/leaflet.css';
import { useEffect } from 'react';
import { Marker, Popup, TileLayer } from 'react-leaflet';

const DEFAULT_ZOOM = 12;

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

  const driverLat = state?.items?.[0]?.latitude;
  const driverLng = state?.items?.[0]?.longitude;
  const driverLocation = { lat: typeof driverLat === 'number' ? driverLat : null, lng: typeof driverLng === 'number' ? driverLng : null };

  useEffect(() => {
    const handleRefresh = setInterval(() => {
      refresh();
    }, 2000);
    return () => clearInterval(handleRefresh);
  }, [refresh]);

  return (
    <section className="page">
      <h1>Mapa em tempo real</h1>
      <p className="page-description">Acompanhamento operacional do motorista.</p>

      <div className="map-layout">
        <section className="map-canvas-panel" aria-label="Mapa do motorista">
          <div style={{ height: '400px', width: '100%' }}>
            {loading && <p className="status-panel-empty">Carregando status...</p>}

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

            {!state || (state && state.items?.length > 0) ? (
              <>
                <TileLayer
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                  url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                  key="tile-layer"
                />
                {driverLocation.lat !== null && driverLocation.lng !== null && (
                  <Marker position={[driverLocation.lat, driverLocation.lng]}>
                    <Popup>Localização do motorista</Popup>
                  </Marker>
                )}
                {activeTrips.length > 0 && activeTrips.length <= 5 && (
                  <>
                    <h3>Próximas coletas</h3>
                    <ul>
                      {activeTrips.map((record) => (
                        <li key={record.id}>
                          <span>{formatPetNames(record.pets)}</span>
                          <span>{record.tutor} — {record.address}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </>
            ) : (
              <p className="map-unavailable" role="status">
                Localização do motorista indisponível até integração com o app do motorista.
              </p>
            )}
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
        </section>
      </div>
    </section>
  );
}
