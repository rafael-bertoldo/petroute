import { badRequest, ValidationException } from '../common/errors';
import { isObjectBody } from '../records/validation';
import type { OptimizeRouteInput, RequestedStop } from './routes.types';

export const MAX_STOPS = 50;

export function invalidStops(message: string): never {
  throw new ValidationException('Não foi possível otimizar a rota.', { stops: message });
}

export function validateOptimizeRoute(body: unknown): OptimizeRouteInput {
  if (!isObjectBody(body)) badRequest();
  const { stops } = body;
  if (!Array.isArray(stops) || stops.length === 0) invalidStops('Informe ao menos 1 parada.');
  if (stops.length > MAX_STOPS) invalidStops(`Máximo de ${MAX_STOPS} paradas por rota.`);

  const seen = new Set<string>();
  const parsed = stops.map((item: unknown, position): RequestedStop => {
    const recordId = isObjectBody(item) ? item.recordId : undefined;
    const kind = isObjectBody(item) ? item.kind : undefined;
    if (typeof recordId !== 'string' || !recordId.trim() || (kind !== 'pickup' && kind !== 'return')) {
      invalidStops(`Parada ${position + 1} inválida: informe recordId e kind (pickup ou return).`);
    }
    const key = `${kind}:${recordId}`;
    if (seen.has(key)) invalidStops('Parada duplicada na lista.');
    seen.add(key);
    return { recordId, kind };
  });

  return { stops: parsed };
}
