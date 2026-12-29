import DayRoute from '../components/DayRoute';
import DriverMap from '../components/DriverMap';
import StateMessage from '../components/StateMessage';
import { useAppStateContext } from '../hooks/AppStateProvider';
import { useDriverLocation } from '../hooks/useDriverLocation';
import { getTodayIsoDate } from '../date';
import {
  MAP_PANEL_GROUP_EMPTY_COPY,
  MAP_PANEL_GROUP_HEADINGS,
  getMapPanelPhaseLabel,
  groupMapPanelRecords,
  mapPanelPetTitle,
  type MapPanelGroupId,
} from '../mapPanelGroups';
import { getStatusMessages } from '../status';
import { isTrackingActive } from '../tracking';
import type { PetRecord } from '../types';

function formatLocationTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('pt-BR');
}

function PanelGroup({
  groupId,
  records,
}: {
  groupId: MapPanelGroupId;
  records: PetRecord[];
}) {
  const title = MAP_PANEL_GROUP_HEADINGS[groupId];
  const headingId = `map-panel-${groupId}`;

  return (
    <section className="map-panel-group" aria-labelledby={headingId}>
      <h3 id={headingId}>
        {title} <span className="map-panel-count">({records.length})</span>
      </h3>
      {records.length === 0 ? (
        <p className="status-panel-empty">{MAP_PANEL_GROUP_EMPTY_COPY[groupId]}</p>
      ) : (
        <ul className="map-trip-list">
          {records.map((item) => (
            <li className="map-trip" key={item.id}>
              <strong>{mapPanelPetTitle(item)}</strong>
              <span className="map-trip-phase">{getMapPanelPhaseLabel(item, groupId)}</span>
              <span>
                {item.tutor} — {item.address}
              </span>
              {(item.latitude == null || item.longitude == null) && (
                <span className="map-missing-coords">Sem localização no mapa</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function MapPage() {
  const { state, loading, error, refresh } = useAppStateContext();
  const driverLocation = useDriverLocation();
  const today = getTodayIsoDate();
  const tracking = isTrackingActive(state) || driverLocation.tracking;
  const { groups, activeStops } = groupMapPanelRecords(state?.items ?? [], today);

  return (
    <section className="page">
      <header className="page-header">
        <h1>Mapa em tempo real</h1>
        <p className="page-description">Localização e paradas do motorista.</p>
      </header>

      <div className="map-layout">
        <section className="map-canvas-panel" aria-label="Mapa do motorista">
          <DriverMap
            location={driverLocation.location}
            tracking={tracking}
            stops={activeStops}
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

              <div className="map-panel-groups">
                <PanelGroup groupId="coletas" records={groups.coletas} />
                <PanelGroup groupId="em_servico" records={groups.em_servico} />
                <PanelGroup groupId="devolucoes" records={groups.devolucoes} />
              </div>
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

      {state !== null && (
        <DayRoute
          today={today}
          items={state.items}
          routePlan={state.routePlan ?? null}
          onSaved={refresh}
        />
      )}
    </section>
  );
}
