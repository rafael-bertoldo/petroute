/**
 * Wire types for the driver app.
 *
 * Source of truth: `CONTRATO.md` (`## Canonical Model` and `## Mobile (app
 * motorista)`) plus `MOBILE.md` §2.1. These types mirror the payload actually
 * serialized by the Nest API (`RecordsService.serialize()`), **not** the Prisma
 * model: the outbound-only estimate fields (`estimatedDistanceKm`,
 * `estimatedDurationMin`, `estimatedOriginAddress`, `estimatedProvider`) are
 * stripped by the API and must not be declared here.
 *
 * The duplication with `web/src/types.ts` is deliberate: `mobile/` is a
 * standalone npm project and cannot import from `web/` (see MOBILE.md §5,
 * "Known tech debt"). Keep the two in sync when the wire contract changes.
 */

export type PaymentStatus = 'pago' | 'pendente' | 'indo_para_banho';

export type PickupStatus = 'pendente' | 'a_caminho' | 'coletado';

export type ReturnStatus = 'pendente' | 'a_caminho' | 'entregue';

export type ServiceStatus = 'em_servico';

export type PetRecord = {
  id: string;
  tutor: string;
  address: string;
  pets: string[];
  pickupDate: string; // AAAA-MM-DD
  pickupTime: string; // HH:mm
  observations: string | null;
  paymentStatus: PaymentStatus;
  paid: boolean; // derived by the API: paymentStatus === 'pago'
  outstandingAmount: number | null;
  estimatedRoundTripDistanceKm: number | null;
  estimatedRoundTripDurationMin: number | null;
  pickupStatus: PickupStatus;
  returnStatus: ReturnStatus;
  serviceStatus: ServiceStatus | null;
  createdAt: string; // ISO 8601
  completed: boolean; // derived: pickupStatus === 'coletado' && returnStatus === 'entregue'
  latitude?: number | null;
  longitude?: number | null;
};

export type AppState = {
  items: PetRecord[];
  returningToStore: boolean;
  /**
   * Address of the shop bound to this device (for "return to store" → Waze).
   * Omitted by older servers; `null` when the shop has no address cadastrado.
   */
  shopAddress?: string | null;
  /** Today's visit order. Omitted/null on older servers. */
  routePlan?: import('../lib/route').RoutePlan | null;
};

export type RecordStatusPatch = {
  pickupStatus?: PickupStatus;
  returnStatus?: ReturnStatus;
};
