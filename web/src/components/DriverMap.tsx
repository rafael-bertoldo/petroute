import { useEffect, useMemo } from 'react';
import L from 'leaflet';
import { MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';
import 'leaflet/dist/leaflet.css';
import type { DriverLocationSnapshot, PetRecord } from '../types';

const DEFAULT_CENTER: [number, number] = [-30.0346, -51.2177];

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

function FitBounds({ points }: { points: Array<[number, number]> }) {
  const map = useMap();

  useEffect(() => {
    if (points.length === 0) {
      map.setView(DEFAULT_CENTER, 12);
      return;
    }
    if (points.length === 1) {
      map.setView(points[0], 14);
      return;
    }
    map.fitBounds(L.latLngBounds(points), { padding: [32, 32] });
  }, [map, points]);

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

  return (
    <MapContainer
      className="map-leaflet"
      center={location ? [location.lat, location.lng] : DEFAULT_CENTER}
      zoom={13}
      scrollWheelZoom
      aria-label={tracking ? 'Mapa com localização em tempo real do motorista' : 'Mapa com a última localização ativa do motorista'}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <FitBounds points={points} />
      {location && (
        <Marker position={[location.lat, location.lng]} icon={driverIcon}>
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
