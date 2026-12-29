import { optimizeStops, haversineKm, type GeoPoint } from './route-optimize.algorithm';

export type RouteMethod = 'tomtom_shortest' | 'haversine_straight_line';
export type RouteDistanceMetric = 'tomtom_road' | 'haversine_straight_line';

export type RouteLeg = { distanceKm: number; durationMin: number | null };

/** Closed circuit depot → stops → depot. Never mixes road and straight-line numbers. */
export type MeasuredRoute = {
  method: RouteMethod;
  distanceMetric: RouteDistanceMetric;
  totalDistanceKm: number;
  totalDurationMin: number | null;
  /** One leg more than stops; empty when there are no stops. */
  legs: RouteLeg[];
};

export type SuggestedRoute = MeasuredRoute & {
  /** Visit order as indexes into the given stops. */
  order: number[];
};

export interface RouteSource {
  /** Picks a visit order by distance; on ties, earlier stops win. */
  suggest(depot: GeoPoint, stops: GeoPoint[]): Promise<SuggestedRoute>;
  /** Measures the circuit in the given order. */
  measure(depot: GeoPoint, stops: GeoPoint[]): Promise<MeasuredRoute>;
}

export function roundKm(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export class HaversineRouteSource implements RouteSource {
  async suggest(depot: GeoPoint, stops: GeoPoint[]): Promise<SuggestedRoute> {
    const { orderedStops } = optimizeStops({
      depot,
      stops: stops.map(({ latitude, longitude }, index) => ({
        id: String(index),
        kind: 'pickup',
        index,
        latitude,
        longitude,
      })),
    });
    const order = orderedStops.map((stop) => stop.index);
    return { ...(await this.measure(depot, order.map((index) => stops[index]))), order };
  }

  async measure(depot: GeoPoint, stops: GeoPoint[]): Promise<MeasuredRoute> {
    const circuit = stops.length ? [depot, ...stops, depot] : [];
    const distances = circuit.slice(1).map((to, i) => haversineKm(circuit[i], to));
    return {
      method: 'haversine_straight_line',
      distanceMetric: 'haversine_straight_line',
      totalDistanceKm: roundKm(distances.reduce((sum, km) => sum + km, 0)),
      totalDurationMin: null,
      legs: distances.map((km) => ({ distanceKm: roundKm(km), durationMin: null })),
    };
  }
}
