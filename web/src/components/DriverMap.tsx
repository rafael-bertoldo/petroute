import { useEffect, useMemo } from 'react';
import L from 'leaflet';
import { MapContainer, Marker, Popup, useMap } from 'react-leaflet';
import { maplibreGL } from '@maplibre/maplibre-gl-leaflet';
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';
import 'leaflet/dist/leaflet.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { DriverLocationSnapshot, PetRecord } from '../types';

setWorkerUrl(workerUrl);

const DEFAULT_CENTER: [number, number] = [-30.0346, -51.2177];

const OPENFREEMAP_ATTRIBUTION =
  '&copy; <a href="https://openfreemap.org/">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/">OpenMapTiles</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

delete (L.Icon.Default.prototype as unknown as { _getIconUrl?: unknown })._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

const driverIcon = new L.DivIcon({
  className: 'map-driver-marker',
  html: '<span aria-hidden="true">M</span>',
  iconSize: [28, 28],
  iconAnchor: [14, 14],
});

type DriverMapProps = {
  location: DriverLocationSnapshot | null;
  tracking: boolean;
  stops: PetRecord[];
};

function FitBounds({
  points,
  follow,
}: {
  points: Array<[number, number]>;
  follow: [number, number] | null;
}) {
  const map = useMap();

  useEffect(() => {
    // While live-tracking, keep the viewport on the driver so a nearby pickup
    // pin (still listed as today's next stop) does not pin the camera there.
    if (follow) {
      const zoom = Math.max(map.getZoom(), 14);
      map.setView(follow, zoom);
      return;
    }
    if (points.length === 0) {
      map.setView(DEFAULT_CENTER, 12);
      return;
    }
    if (points.length === 1) {
      map.setView(points[0], 14);
      return;
    }
    map.fitBounds(L.latLngBounds(points), { padding: [32, 32] });
  }, [map, points, follow]);

  return null;
}

/** OpenFreeMap Positron vector tiles via MapLibre (no API key). */
function OpenFreeMapPositronLayer() {
  const map = useMap();

  useEffect(() => {
    // pane defaults to tilePane so markers/popups stay above the basemap
    const layer = maplibreGL({
      style: 'https://tiles.openfreemap.org/styles/positron',
      attributionControl: {
        customAttribution: OPENFREEMAP_ATTRIBUTION,
      },
    }).addTo(map);

    return () => {
      map.removeLayer(layer);
    };
  }, [map]);

  return null;
}

export default function DriverMap({ location, tracking, stops }: DriverMapProps) {
  const points = useMemo(() => {
    const stopPoints = stops
      .filter((record) => typeof record.latitude === 'number' && typeof record.longitude === 'number')
      .map((record) => [record.latitude as number, record.longitude as number] as [number, number]);
    return [
      ...(location ? [[location.lat, location.lng] as [number, number]] : []),
      ...stopPoints,
    ];
  }, [location, stops]);

  const follow = tracking && location ? ([location.lat, location.lng] as [number, number]) : null;

  return (
    <MapContainer
      className="map-leaflet"
      center={location ? [location.lat, location.lng] : DEFAULT_CENTER}
      zoom={13}
      scrollWheelZoom
      aria-label={tracking ? 'Mapa com localização em tempo real do motorista' : 'Mapa com a última localização ativa do motorista'}
    >
      <OpenFreeMapPositronLayer />
      <FitBounds points={points} follow={follow} />
      {location && (
        <Marker
          key={`driver-${location.updatedAt}`}
          position={[location.lat, location.lng]}
          icon={driverIcon}
        >
          <Popup>
            {tracking ? 'Motorista em deslocamento' : 'Última localização ativa'}
          </Popup>
        </Marker>
      )}
      {stops.map((record) => (
        typeof record.latitude === 'number' && typeof record.longitude === 'number' ? (
          <Marker key={record.id} position={[record.latitude, record.longitude]}>
            <Popup>
              {record.pets.join(', ')} — {record.address}
            </Popup>
          </Marker>
        ) : null
      ))}
    </MapContainer>
  );
}
