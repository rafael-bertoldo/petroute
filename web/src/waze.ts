export type WazeCoords = { latitude: number; longitude: number };

function hasCoords(coords?: WazeCoords | null): coords is WazeCoords {
  return (
    coords != null &&
    Number.isFinite(coords.latitude) &&
    Number.isFinite(coords.longitude)
  );
}

/** Coordinate deep link when lat/lng exist; otherwise the address search. */
export function buildWazeUrl(address: string, coords?: WazeCoords | null): string {
  if (hasCoords(coords)) {
    return `https://waze.com/ul?ll=${coords.latitude},${coords.longitude}&navigate=yes`;
  }
  return `https://waze.com/ul?q=${encodeURIComponent(address.trim())}`;
}
