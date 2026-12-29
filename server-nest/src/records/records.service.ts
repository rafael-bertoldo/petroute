import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { notFound, ValidationException } from '../common/errors';
import type { FieldErrors } from '../common/errors';
import { CreateInput, DetailsPatch, StatusPatch } from './validation';
import { DEFAULT_ESTIMATE_DEADLINE_MS, PickupEstimatorService } from './pickup-estimator.service';
import type { GeocodeCoords } from './pickup-estimator.service';
import { isGeocodeUnavailableError } from './geocode-errors';
import { RealtimeService } from '../realtime/realtime.service';
import { PushService } from '../push/push.service';
import { isPickupDateToday } from './notification-date';
import type { RecordsChangedPayload } from '../realtime/realtime.types';
import { ShopService } from '../shop/shop.service';
import { resolveShopIdOrDefault } from '../shop/resolve-shop-id';
import { resolveDeliveryFee } from '../shop-settings/shop-settings.validation';
import { toRoutePlanWire } from '../routes/route-plan';
import { RoutePlanService } from '../routes/route-plan.service';

function normalizeRecordCep(cep: string | null | undefined): string | null {
  if (cep == null) return null;
  const digits = String(cep).replace(/\D/g, '');
  return digits.length > 0 ? digits : null;
}

@Injectable()
export class RecordsService {
  private readonly logger = new Logger(RecordsService.name);
  // Injectable field (not constructor param) so Nest DI metadata is unaffected.
  private now: () => Date = () => new Date();

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly push: PushService,
    private readonly estimator: PickupEstimatorService = new PickupEstimatorService(),
    private readonly shop: ShopService,
    private readonly routePlans: RoutePlanService = new RoutePlanService(prisma),
  ) {}

  private publishRecordsChanged(payload: RecordsChangedPayload, shopId: string) {
    this.realtime.emitToRoles(['driver', 'reception'], 'records.changed', payload, shopId);
  }

  private async resolveShopId(shopId?: string): Promise<string> {
    return resolveShopIdOrDefault(this.shop, shopId);
  }

  async getState(shopId?: string) {
    const resolvedShopId = await this.resolveShopId(shopId);
    const [items, state, shopAddress] = await Promise.all([
      this.prisma.petRecord.findMany({ where: { shopId: resolvedShopId }, orderBy: { createdAt: 'desc' } }),
      this.prisma.appState.findUnique({ where: { shopId: resolvedShopId } }),
      // Additive for driver "return to store" → Waze. Own shop only; null when unset.
      this.shop.getShopOriginAddress(resolvedShopId),
    ]);
    // Stage 2: do not geocode on read. Historical gaps use the opt-in backfill CLI.
    const routePlan = await this.routePlans.read(resolvedShopId, items);
    return {
      items: items.map((item) => this.serialize(item)),
      returningToStore: state?.returningToStore ?? false,
      shopAddress,
      routePlan: routePlan ? toRoutePlanWire(routePlan) : null,
    };
  }

  async create(input: CreateInput, shopId?: string) {
    const resolvedShopId = await this.resolveShopId(shopId);
    const { estimate, geocode } = await this.resolveDestinationForSave(
      input.address,
      resolvedShopId,
      input.cep,
    );
    const deliveryFeeAmount = await this.resolveCreateDeliveryFee(
      input.deliveryFeeAmount,
      estimate?.estimatedDistanceKm ?? null,
      resolvedShopId,
    );
    const { deliveryFeeAmount: _omitFee, ...createFields } = input;
    const record = await this.prisma.petRecord.create({
      data: {
        id: randomUUID(),
        ...createFields,
        shopId: resolvedShopId,
        pickupStatus: 'pendente',
        returnStatus: 'pendente',
        deliveryFeeAmount: this.toDecimalMoney(deliveryFeeAmount),
        ...this.estimatePersistenceData(estimate),
        ...this.geocodePersistenceData(geocode),
      },
    });
    const serialized = this.serialize(record);
    this.publishPetCreated(serialized, resolvedShopId);
    this.publishRecordsChanged({ reason: 'created', recordId: serialized.id }, resolvedShopId);
    return serialized;
  }

  /**
   * Suggest a tele fee for an address using the shop's current tier table + distance estimate.
   * Does not persist anything — used by the registration form to prefill / warn.
   */
  async suggestDeliveryFee(address: string, shopId?: string) {
    const resolvedShopId = await this.resolveShopId(shopId);
    const tiers = await this.loadShopFeeTiers(resolvedShopId);
    const originAddress = await this.shop.getShopOriginAddress(resolvedShopId);
    if (!originAddress) {
      return {
        address,
        estimatedDistanceKm: null,
        estimatedRoundTripDistanceKm: null,
        hasDeliveryFeeTiers: tiers.length > 0,
        feeAmount: null,
        status: 'missing_shop_address' as const,
        outOfConfiguredRange: false,
        lowestMinKm: tiers.length ? Math.min(...tiers.map((t) => t.minKm)) : null,
        highestMaxKm: tiers.length ? Math.max(...tiers.map((t) => t.maxKm)) : null,
        createOmitsFeeUsesSuggestion: true as const,
      };
    }
    const estimate = await this.estimateSafely(address, resolvedShopId);
    const oneWay = estimate.estimatedDistanceKm;
    const resolution =
      oneWay == null
        ? {
            status: 'invalid_distance' as const,
            feeAmount: null,
            outOfConfiguredRange: false,
            matchedTier: null,
            lowestMinKm: tiers.length ? Math.min(...tiers.map((t) => t.minKm)) : null,
            highestMaxKm: tiers.length ? Math.max(...tiers.map((t) => t.maxKm)) : null,
          }
        : resolveDeliveryFee(oneWay, tiers);

    const estimatedDistanceKm = oneWay == null ? null : Number(oneWay);
    const estimatedRoundTripDistanceKm =
      estimatedDistanceKm == null ? null : Math.round(estimatedDistanceKm * 2 * 10) / 10;

    return {
      address,
      estimatedDistanceKm,
      estimatedRoundTripDistanceKm,
      hasDeliveryFeeTiers: tiers.length > 0,
      feeAmount: resolution.feeAmount,
      status: resolution.status,
      outOfConfiguredRange: resolution.outOfConfiguredRange,
      lowestMinKm: resolution.lowestMinKm,
      highestMaxKm: resolution.highestMaxKm,
      /**
       * Snapshot policy: when POST /records omits deliveryFeeAmount, the server
       * persists this suggested feeAmount (or null when out of scope / no tiers /
       * no distance) onto the new PetRecord.
       */
      createOmitsFeeUsesSuggestion: true as const,
    };
  }

  private async loadShopFeeTiers(shopId: string) {
    const rows = await this.prisma.deliveryFeeTier.findMany({
      where: { shopId },
      orderBy: [{ minKm: 'asc' }, { createdAt: 'asc' }],
      select: { minKm: true, maxKm: true, feeAmount: true },
    });
    return rows.map((tier) => ({
      minKm: Number(tier.minKm),
      maxKm: Number(tier.maxKm),
      feeAmount: Number(tier.feeAmount),
    }));
  }

  /**
   * Create-time fee persistence:
   * - If the client sent an explicit deliveryFeeAmount (number or null), that wins
   *   (reception override / custom fee) and the tier table is ignored.
   * - If omitted, snapshot the current tier-table suggestion from estimated one-way km.
   */
  private async resolveCreateDeliveryFee(
    explicit: number | null | undefined,
    estimatedDistanceKm: number | null,
    shopId: string,
  ): Promise<number | null> {
    if (explicit !== undefined) return explicit;
    if (estimatedDistanceKm == null || !Number.isFinite(estimatedDistanceKm)) return null;
    const tiers = await this.loadShopFeeTiers(shopId);
    return resolveDeliveryFee(estimatedDistanceKm, tiers).feeAmount;
  }

  private toDecimalMoney(value: number | null): Prisma.Decimal | null {
    if (value == null) return null;
    return new Prisma.Decimal(Number(value).toFixed(2));
  }

  private serializeMoney(value: unknown): number | null {
    if (value == null) return null;
    if (typeof value === 'number') return value;
    return Number((value as { toString(): string }).toString());
  }

  private publishPetCreated(record: any, shopId: string) {
    const payload = {
      recordId: record.id,
      tutor: record.tutor,
      pets: record.pets,
      pickupDate: record.pickupDate,
      pickupTime: record.pickupTime,
      address: record.address,
    };
    const envelope = this.realtime.emitToRoles(['driver', 'reception'], 'pet.created', payload, shopId);

    if (!isPickupDateToday(record.pickupDate, this.now())) {
      this.logger.log(`Push skipped (pet.created): pickupDate is not today recordId=${record.id} pickupDate=${record.pickupDate ?? 'null'}`);
      return;
    }

    void this.push.sendToDrivers({
      title: 'Novo pet na agenda',
      body: `Tutor: ${record.tutor} — Pets: ${(record.pets ?? []).join(', ')}`,
      channelId: 'pet-created',
      data: { event: 'pet.created', eventId: envelope.eventId, recordId: record.id },
    }, shopId).catch((error) => this.logger.error(`Push dispatch failed (pet.created): ${(error as Error).message}`));
  }

  /**
   * Confirms the record exists for the caller's shop before body validation,
   * so cross-tenant probes return 404 instead of leaking validation errors.
   */
  async ensureOwned(id: string, shopId?: string): Promise<void> {
    const resolvedShopId = await this.resolveShopId(shopId);
    const existing = await this.prisma.petRecord.findFirst({
      where: { id, shopId: resolvedShopId },
      select: { id: true },
    });
    if (!existing) notFound();
  }

  async notifyReturnReady(id: string, shopId?: string) {
    const resolvedShopId = await this.resolveShopId(shopId);
    const record = await this.prisma.petRecord.findFirst({ where: { id, shopId: resolvedShopId } });
    if (!record) notFound();
    if (record.pickupStatus === 'coletado' && record.returnStatus === 'entregue') {
      throw new ValidationException('Não foi possível notificar retorno para um cadastro concluído.', {
        returnStatus: 'Cadastro concluído não pode ser notificado para retorno.',
      });
    }
    if (record.pickupStatus !== 'coletado') {
      throw new ValidationException('Não foi possível marcar pronto para devolução.', {
        pickupStatus: 'Só pets já coletados podem ser marcados como prontos para devolução.',
      });
    }
    if (record.returnStatus === 'entregue') {
      throw new ValidationException('Não foi possível marcar pronto para devolução.', {
        returnStatus: 'Pet já entregue não pode ser marcado como pronto para devolução.',
      });
    }

    // Persist before notify so push/socket failure cannot undo the reception state.
    // Idempotent: re-click keeps returnReadyAt (or sets it if still null) without changing returnStatus.
    let working = record;
    if (record.returnStatus === 'pendente' && record.returnReadyAt == null) {
      const readyAt = this.now();
      const written = await this.prisma.petRecord.updateMany({
        where: {
          id: record.id,
          shopId: resolvedShopId,
          pickupStatus: 'coletado',
          returnStatus: 'pendente',
          returnReadyAt: null,
        },
        data: { returnReadyAt: readyAt },
      });
      if (written.count === 1) {
        working = { ...record, returnReadyAt: readyAt };
      } else {
        const fresh = await this.prisma.petRecord.findFirst({ where: { id, shopId: resolvedShopId } });
        if (!fresh) notFound();
        working = fresh;
      }
    }

    const serialized = this.serialize(working);
    const payload = {
      recordId: serialized.id,
      tutor: serialized.tutor,
      pets: serialized.pets,
      pickupDate: serialized.pickupDate,
      pickupTime: serialized.pickupTime,
      address: serialized.address,
    };
    const envelope = this.realtime.emitToRoles(['driver', 'reception'], 'pet.return.ready', payload, resolvedShopId);
    this.publishRecordsChanged({ reason: 'status', recordId: serialized.id }, resolvedShopId);
    void this.push.sendToDrivers({
      title: 'Pet pronto para retorno',
      body: `Tutor: ${serialized.tutor} — Pets: ${(serialized.pets ?? []).join(', ')}`,
      channelId: 'pet-return-ready',
      data: { event: 'pet.return.ready', eventId: envelope.eventId, recordId: serialized.id },
    }, resolvedShopId).catch((error) => this.logger.error(`Push dispatch failed (pet.return.ready): ${(error as Error).message}`));
    return { ok: true as const, eventId: envelope.eventId, record: serialized };
  }

  async updateDetails(id: string, patch: DetailsPatch, shopId?: string) {
    try {
      const resolvedShopId = await this.resolveShopId(shopId);
      const existing = await this.prisma.petRecord.findFirst({ where: { id, shopId: resolvedShopId } });
      if (!existing) notFound();
      if (existing.pickupStatus === 'coletado' && existing.returnStatus === 'entregue') {
        throw new ValidationException('Não foi possível editar o cadastro concluído.', {
          address: 'Cadastro concluído não pode ser editado.',
        });
      }

      const addressChanged = typeof existing.address === 'string'
        && existing.address.trim() !== patch.address;
      const cepChanged = patch.cep !== undefined
        && normalizeRecordCep(patch.cep) !== normalizeRecordCep(existing.cep);
      // Recalc when address changes, or when CEP is newly set/changed even if
      // the visible address text is unchanged (legacy fix / unavailable retry).
      const shouldResolveDestination = addressChanged || cepChanged;
      const cepForGeocode = patch.cep !== undefined ? patch.cep : existing.cep;
      const resolvedDestination = shouldResolveDestination
        ? await this.resolveDestinationForSave(patch.address, resolvedShopId, cepForGeocode)
        : null;
      const estimate = resolvedDestination?.estimate ?? null;
      const geocode = resolvedDestination?.geocode ?? null;

      const data = {
        address: patch.address,
        ...(patch.cep !== undefined ? { cep: patch.cep } : {}),
        pets: patch.pets,
        observations: patch.observations,
        paymentStatus: patch.paymentStatus,
        outstandingAmount: patch.outstandingAmount,
        deliveryFeeAmount: this.toDecimalMoney(patch.deliveryFeeAmount),
        pickupDate: patch.pickupDate,
        pickupTime: patch.pickupTime,
        ...(shouldResolveDestination ? this.estimatePersistenceData(estimate) : {}),
        ...(shouldResolveDestination ? this.geocodePersistenceData(geocode) : {}),
      };
      const written = await this.prisma.petRecord.updateMany({
        where: { id: existing.id, shopId: resolvedShopId },
        data,
      });
      if (written.count !== 1) notFound();
      const record = { ...existing, ...data };
      const serialized = this.serialize(record);
      this.publishRecordsChanged({ reason: 'updated', recordId: id }, resolvedShopId);
      return serialized;
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') notFound();
      throw error;
    }
  }

  async updateStatus(id: string, patch: StatusPatch, shopId?: string) {
    try {
      const resolvedShopId = await this.resolveShopId(shopId);
      const existing = await this.prisma.petRecord.findFirst({ where: { id, shopId: resolvedShopId } });
      if (!existing) notFound();

      const fields: FieldErrors = {};
      if (patch.pickupStatus !== undefined) {
        const current = existing.pickupStatus ?? 'pendente';
        const allowed = current === 'pendente'
          ? patch.pickupStatus === 'a_caminho'
          : current === 'a_caminho'
            ? patch.pickupStatus === 'coletado'
            : false;
        if (!allowed) fields.pickupStatus = 'Transição de status de retirada inválida.';
      }
      if (patch.returnStatus !== undefined) {
        const current = existing.returnStatus ?? 'pendente';
        const allowed = current === 'pendente'
          ? patch.returnStatus === 'a_caminho'
          : current === 'a_caminho'
            ? patch.returnStatus === 'entregue'
            : false;
        if (!allowed) fields.returnStatus = 'Transição de status de devolução inválida.';
      }
      if (Object.keys(fields).length) {
        throw new ValidationException('Não foi possível atualizar o status.', fields);
      }

      const data: Record<string, unknown> = { ...patch };
      if (patch.returnStatus === 'a_caminho' || patch.returnStatus === 'entregue') {
        data.serviceStatus = null;
        data.returnReadyAt = null;
      }
      // Pickup is forward-only today; if a future revert ever lands, drop stale pronto.
      if (patch.pickupStatus !== undefined && patch.pickupStatus !== 'coletado') {
        data.returnReadyAt = null;
      }
      const written = await this.prisma.petRecord.updateMany({
        where: { id: existing.id, shopId: resolvedShopId },
        data,
      });
      if (written.count !== 1) notFound();
      const record = { ...existing, ...data };
      const serialized = this.serialize(record);
      this.publishRecordsChanged({ reason: 'status', recordId: id }, resolvedShopId);
      return serialized;
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') notFound();
      throw error;
    }
  }

  private estimateDeadline(): number {
    return this.now().getTime() + DEFAULT_ESTIMATE_DEADLINE_MS;
  }

  private async resolveDestinationForSave(
    address: string,
    shopId: string,
    cep?: string | null,
  ) {
    const deadline = this.estimateDeadline();
    const originAddress = await this.shop.getShopOriginAddress(shopId);
    const originCoords = originAddress ? await this.shop.getShopOriginCoords(shopId) : null;
    const outcome = await this.geocodeCoordsSafely(address, deadline, cep);
    const geocode = this.geocodeFromOutcome(outcome);
    const estimate = await this.estimateSafely(address, shopId, {
      originAddress,
      originCoords,
      destinationCoords: outcome.coords ?? undefined,
      destinationGeocodeResolved: true,
      deadline,
    });
    return { geocode, estimate };
  }

  private geocodeFromOutcome(outcome: {
    coords: GeocodeCoords | null;
    kind: 'ok' | 'not_found' | 'unavailable';
  }): {
    latitude: number | null;
    longitude: number | null;
    geocodedAt: Date | null;
    geocodeFailedAt: Date | null;
  } {
    if (outcome.kind === 'ok' && outcome.coords) {
      return {
        latitude: outcome.coords.latitude,
        longitude: outcome.coords.longitude,
        geocodedAt: this.now(),
        geocodeFailedAt: null,
      };
    }
    // Temporary map outage: clear coords but stay backfill-eligible (no geocodeFailedAt).
    if (outcome.kind === 'unavailable') {
      return {
        latitude: null,
        longitude: null,
        geocodedAt: null,
        geocodeFailedAt: null,
      };
    }
    // Map answered — permanent miss for this address/CEP.
    return {
      latitude: null,
      longitude: null,
      geocodedAt: null,
      geocodeFailedAt: this.now(),
    };
  }

  private async estimateSafely(
    address: string,
    shopId: string,
    ctx?: {
      originAddress?: string | null;
      originCoords?: GeocodeCoords | null;
      destinationCoords?: GeocodeCoords;
      destinationGeocodeResolved?: boolean;
      deadline?: number;
    },
  ) {
    const originAddress = ctx?.originAddress !== undefined
      ? ctx.originAddress
      : await this.shop.getShopOriginAddress(shopId);
    const originCoords = ctx?.originCoords !== undefined
      ? ctx.originCoords
      : originAddress
        ? await this.shop.getShopOriginCoords(shopId)
        : null;
    const deadline = ctx?.deadline ?? this.estimateDeadline();
    try {
      return await this.estimator.estimate(address, originAddress, {
        originCoords: originCoords ?? undefined,
        destinationCoords: ctx?.destinationCoords,
        destinationGeocodeResolved: ctx?.destinationGeocodeResolved,
        deadline,
      });
    } catch (error) {
      // Safety net: estimation is best-effort and must never block create/update.
      this.logger.warn(`Pickup estimate failed unexpectedly: ${(error as Error)?.message ?? 'unknown error'}`);
      return {
        estimatedDistanceKm: null,
        estimatedDurationMin: null,
        estimatedRoundTripDistanceKm: null,
        estimatedRoundTripDurationMin: null,
        estimatedOriginAddress: originAddress,
        estimatedProvider: 'unavailable' as const,
      };
    }
  }

  private async geocodeCoordsSafely(
    address: string,
    deadline: number,
    cep?: string | null,
  ): Promise<{ coords: GeocodeCoords | null; kind: 'ok' | 'not_found' | 'unavailable' }> {
    try {
      const coords = await this.estimator.geocodeAddress(address, { deadline, cep });
      if (coords) return { coords, kind: 'ok' };
      return { coords: null, kind: 'not_found' };
    } catch (error) {
      if (isGeocodeUnavailableError(error)) {
        this.logger.warn(`Record geocode temporarily unavailable: ${error.reason}`);
        return { coords: null, kind: 'unavailable' };
      }
      this.logger.warn(`Record geocode failed unexpectedly: ${(error as Error)?.message ?? 'unknown error'}`);
      return { coords: null, kind: 'unavailable' };
    }
  }

  private geocodePersistenceData(geocode: {
    latitude: number | null;
    longitude: number | null;
    geocodedAt: Date | null;
    geocodeFailedAt: Date | null;
  } | null) {
    if (!geocode) return {};
    return {
      latitude: geocode.latitude,
      longitude: geocode.longitude,
      geocodedAt: geocode.geocodedAt,
      geocodeFailedAt: geocode.geocodeFailedAt,
    };
  }

  private estimatePersistenceData(estimate: {
    estimatedDistanceKm: number | null;
    estimatedDurationMin: number | null;
    estimatedOriginAddress: string | null;
    estimatedProvider: 'osrm-nominatim' | 'unavailable';
  } | null) {
    if (!estimate) return {};
    return {
      estimatedDistanceKm: estimate.estimatedDistanceKm,
      estimatedDurationMin: estimate.estimatedDurationMin,
      estimatedOriginAddress: estimate.estimatedOriginAddress,
      estimatedProvider: estimate.estimatedProvider,
    };
  }

  private serialize(record: any) {
    const outstandingAmount = this.serializeMoney(record.outstandingAmount);
    const deliveryFeeAmount = this.serializeMoney(record.deliveryFeeAmount);
    const {
      paymentStatus,
      estimatedDistanceKm: _estimatedDistanceKm,
      estimatedDurationMin: _estimatedDurationMin,
      estimatedOriginAddress: _estimatedOriginAddress,
      estimatedProvider: _estimatedProvider,
      // legacy/non-persisted fields may exist on old in-memory objects
      estimatedRoundTripDistanceKm: _legacyRoundTripDistanceKm,
      estimatedRoundTripDurationMin: _legacyRoundTripDurationMin,
      // multitenant internal field (never exposed by public API contract)
      shopId: _shopId,
      latitude: _latitude,
      longitude: _longitude,
      geocodedAt: _geocodedAt,
      geocodeFailedAt: _geocodeFailedAt,
      ...serialized
    } = record;
    const estimatedDistanceKm = record.estimatedDistanceKm == null
      ? null
      : Number(record.estimatedDistanceKm);
    const estimatedDurationMin = record.estimatedDurationMin == null
      ? null
      : Number(record.estimatedDurationMin);
    const estimatedRoundTripDistanceKm = estimatedDistanceKm == null
      ? (record.estimatedRoundTripDistanceKm == null ? null : Number(record.estimatedRoundTripDistanceKm))
      : Math.round(estimatedDistanceKm * 2 * 10) / 10;
    const estimatedRoundTripDurationMin = estimatedDurationMin == null
      ? (record.estimatedRoundTripDurationMin == null ? null : Number(record.estimatedRoundTripDurationMin))
      : Math.round(estimatedDurationMin * 2);
    return {
      ...serialized,
      pickupDate: record.pickupDate instanceof Date ? record.pickupDate.toISOString().slice(0, 10) : (record.pickupDate ?? null),
      paymentStatus,
      paid: paymentStatus === 'pago',
      outstandingAmount,
      deliveryFeeAmount,
      estimatedRoundTripDistanceKm,
      estimatedRoundTripDurationMin,
      createdAt: record.createdAt instanceof Date ? record.createdAt.toISOString() : (record.createdAt ?? null),
      completed: record.pickupStatus === 'coletado' && record.returnStatus === 'entregue',
      cep: record.cep ?? null,
      latitude: record.latitude == null ? null : Number(record.latitude),
      longitude: record.longitude == null ? null : Number(record.longitude),
      geocodedAt: record.geocodedAt instanceof Date ? record.geocodedAt.toISOString() : (record.geocodedAt ?? null),
      // Derived — never expose geocodeFailedAt timestamp. pending = retry-eligible.
      mapLocationStatus: this.resolveMapLocationStatus(record),
      returnReadyAt: record.returnReadyAt instanceof Date
        ? record.returnReadyAt.toISOString()
        : (record.returnReadyAt ?? null),
    };
  }

  private resolveMapLocationStatus(record: {
    latitude?: number | null;
    longitude?: number | null;
    geocodeFailedAt?: Date | string | null;
  }): 'located' | 'not_found' | 'pending' {
    if (record.latitude != null && record.longitude != null) return 'located';
    if (record.geocodeFailedAt) return 'not_found';
    return 'pending';
  }

  async delete(id: string, shopId?: string) {
    try {
      const resolvedShopId = await this.resolveShopId(shopId);
      const existing = await this.prisma.petRecord.findFirst({ where: { id, shopId: resolvedShopId }, select: { id: true } });
      if (!existing) notFound();
      const deleted = await this.prisma.petRecord.deleteMany({ where: { id, shopId: resolvedShopId } });
      if (deleted.count !== 1) notFound();
      this.publishRecordsChanged({ reason: 'deleted', recordId: id }, resolvedShopId);
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') notFound();
      throw error;
    }
  }

  async setState(value: boolean, shopId?: string) {
    const resolvedShopId = await this.resolveShopId(shopId);
    await this.prisma.appState.upsert({
      where: { shopId: resolvedShopId },
      update: { returningToStore: value },
      create: { shopId: resolvedShopId, returningToStore: value },
    });
    if (!value) {
      await this.prisma.petRecord.updateMany({
        where: { shopId: resolvedShopId, pickupStatus: 'coletado', returnStatus: 'pendente' },
        data: { serviceStatus: 'em_servico' },
      });
    }
    this.publishRecordsChanged({ reason: 'state' }, resolvedShopId);
    return value;
  }
}
