import type { GeoPoint, RouteStopKind } from './route-optimize.algorithm';

export type RequestedStop = { recordId: string; kind: RouteStopKind };

export type OptimizeRouteInput = { stops: RequestedStop[] };

export type OrderedStop = RequestedStop & {
  sequence: number;
  hasCoordinates: boolean;
  latitude: number | null;
  longitude: number | null;
  excludedFromTotal: boolean;
};

export type OptimizeRouteResponse = {
  distanceMetric: 'haversine_straight_line';
  distanceIsApproximate: true;
  totalDistanceKm: number;
  excludedFromTotalCount: number;
  shop: GeoPoint;
  orderedStops: OrderedStop[];
};
