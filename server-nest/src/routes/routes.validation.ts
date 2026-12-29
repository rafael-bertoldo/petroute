import { badRequest, ValidationException } from '../common/errors';
import { isObjectBody } from '../records/validation';
import type { OptimizeRouteInput, ReorderRouteInput, RequestedStop } from './routes.types';

export const MAX_STOPS = 50;
export const MAX_RECORD_ID_LENGTH = 64;

export const ROUTE_CHANGED_MESSAGE = 'A lista da rota mudou. Recarregue e tente de novo.';

export function invalidStops(message: string): never {
  throw new ValidationException('Não foi possível otimizar a rota.', { stops: message });
}

export function invalidOrder(message: string): never {
  throw new ValidationException('Não foi possível salvar a ordem da rota.', { stops: message });
}

function isValidRecordId(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_RECORD_ID_LENGTH) return false;
  // Reject control characters (incl. NUL) that break Postgres text or inflate error payloads.
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return false;
  return true;
}

function parseStops(
  items: unknown[],
  fail: (message: string) => never,
  duplicateMessage: string,
): RequestedStop[] {
  const seen = new Set<string>();
  return items.map((item: unknown, position): RequestedStop => {
    const recordId = isObjectBody(item) ? item.recordId : undefined;
    const kind = isObjectBody(item) ? item.kind : undefined;
    if (!isValidRecordId(recordId) || (kind !== 'pickup' && kind !== 'return')) {
      fail(`Parada ${position + 1} inválida: informe recordId e kind (pickup ou return).`);
    }
    const normalizedId = recordId.trim();
    const key = `${kind}:${normalizedId}`;
    if (seen.has(key)) fail(duplicateMessage);
    seen.add(key);
    return { recordId: normalizedId, kind };
  });
}

function parseExpectedVersion(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new ValidationException('Não foi possível salvar a ordem da rota.', { expectedVersion: 'Versão inválida.' });
  }
  return value;
}

function parseSource(value: unknown): ReorderRouteInput['source'] {
  if (value === undefined) return 'manual';
  if (value !== 'optimized' && value !== 'manual') {
    throw new ValidationException('Não foi possível salvar a ordem da rota.', {
      source: 'Origem inválida: use optimized ou manual.',
    });
  }
  return value;
}

/** The body and its `stops` are optional; eligibility is decided by the server. */
export function validateOptimizeRoute(body: unknown = {}): OptimizeRouteInput {
  if (!isObjectBody(body)) badRequest();
  const { stops } = body;
  if (stops === undefined) return {};
  if (!Array.isArray(stops) || stops.length === 0) invalidStops('Informe ao menos 1 parada.');
  if (stops.length > MAX_STOPS) invalidStops(`Máximo de ${MAX_STOPS} paradas por rota.`);
  return { stops: parseStops(stops, invalidStops, 'Parada duplicada na lista.') };
}

export function validateReorderRoute(body: unknown): ReorderRouteInput {
  if (!isObjectBody(body)) badRequest();
  const expectedVersion = parseExpectedVersion(body.expectedVersion);
  const source = parseSource(body.source);
  const { stops } = body;
  if (!Array.isArray(stops)) invalidOrder('Informe a lista de paradas.');
  return { expectedVersion, source, stops: parseStops(stops, invalidOrder, ROUTE_CHANGED_MESSAGE) };
}
