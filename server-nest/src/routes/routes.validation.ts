import { badRequest, ValidationException } from '../common/errors';
import { isObjectBody } from '../records/validation';
import type { OptimizeRouteInput, RequestedStop } from './routes.types';

export const MAX_STOPS = 50;
export const MAX_RECORD_ID_LENGTH = 64;

export function invalidStops(message: string): never {
  throw new ValidationException('Não foi possível otimizar a rota.', { stops: message });
}

function isValidRecordId(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_RECORD_ID_LENGTH) return false;
  // Reject control characters (incl. NUL) that break Postgres text or inflate error payloads.
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return false;
  return true;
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
    if (!isValidRecordId(recordId) || (kind !== 'pickup' && kind !== 'return')) {
      invalidStops(`Parada ${position + 1} inválida: informe recordId e kind (pickup ou return).`);
    }
    const normalizedId = recordId.trim();
    const key = `${kind}:${normalizedId}`;
    if (seen.has(key)) invalidStops('Parada duplicada na lista.');
    seen.add(key);
    return { recordId: normalizedId, kind };
  });

  return { stops: parsed };
}
