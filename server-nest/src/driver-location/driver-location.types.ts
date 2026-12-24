export type DriverLocationSnapshot = {
  driverId: string;
  lat: number;
  lng: number;
  accuracyM: number | null;
  heading: number | null;
  speedMps: number | null;
  timestamp: string;
  updatedAt: string;
};

export type DriverLocationState = {
  location: DriverLocationSnapshot | null;
  tracking: boolean;
};

export type DriverLocationUpdateInput = {
  lat: number;
  lng: number;
  accuracyM: number | null;
  heading: number | null;
  speedMps: number | null;
  timestamp: string;
};
