/**
 * Opt-in historical geocode backfill helpers (Stage 2).
 * Used by `scripts/geocode-backfill.ts` / compiled CLI. Not started by Nest on boot.
 *
 * Nominatim: one machine, single thread; default interval 15s (4/min) for
 * long/one-shot bulk compliance. Logs record ids only — never address/tutor.
 */

import type { PrismaClient } from '@prisma/client';
import { isGeocodeUnavailableError } from './geocode-errors';
import { PickupEstimatorService } from './pickup-estimator.service';
import { NOMINATIM_SHARED_FLOOR_MS } from './nominatim-throttle';

/** Postgres advisory lock key namespace for petroute geocode backfill. */
export const GEOCODE_BACKFILL_LOCK_KEY = 746_283_901;

/** Stop after this many consecutive temporary map failures (resume later). */
export const BACKFILL_MAX_CONSECUTIVE_TEMPORARY = 3;

export const DEFAULT_BACKFILL_MIN_INTERVAL_MS = 15_000;

export type BackfillCandidate = {
  id: string;
  shopId: string;
  address: string;
  cep: string | null;
};

export type BackfillSummary = {
  dryRun: boolean;
  candidates: number;
  candidateIds: string[];
  resolved: number;
  failed: number;
  temporaryFailures: number;
  skippedRace: number;
  remaining: number;
  stopped: boolean;
  stoppedReason?: 'signal' | 'temporary_failures' | null;
};

export type BackfillOptions = {
  shopId?: string;
  batchSize?: number;
  limit?: number;
  dryRun?: boolean;
  /** Min ms between this job's Nominatim calls (default 15000 = 4/min), paced outside the shared 1 req/s gate. */
  minIntervalMs?: number;
  shouldStop?: () => boolean;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  logger?: { info: (msg: string) => void; warn: (msg: string) => void };
};

export function backfillEligibleWhere(shopId?: string) {
  return {
    latitude: null,
    geocodeFailedAt: null,
    ...(shopId ? { shopId } : {}),
  };
}

/** Race-safe write: only persist if reception did not change address/CEP meanwhile. */
export function backfillSuccessWhere(candidate: BackfillCandidate) {
  return {
    id: candidate.id,
    shopId: candidate.shopId,
    address: candidate.address,
    cep: candidate.cep,
    latitude: null,
  };
}

export function backfillFailureWhere(candidate: BackfillCandidate) {
  return {
    id: candidate.id,
    shopId: candidate.shopId,
    address: candidate.address,
    cep: candidate.cep,
    latitude: null,
    geocodeFailedAt: null,
  };
}

/**
 * Parse/validate backfill spacing. Invalid values throw before any DB/Nominatim work.
 */
export function parseBackfillMinIntervalMs(
  raw: string | number | null | undefined,
  fallback = DEFAULT_BACKFILL_MIN_INTERVAL_MS,
): number {
  if (raw == null || raw === '') return fallback;
  const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(
      `Invalid GEOCODE_BACKFILL_MIN_INTERVAL_MS / --min-interval-ms: ${JSON.stringify(raw)} (expected a non-negative number)`,
    );
  }
  return n;
}

export async function listBackfillCandidates(
  prisma: PrismaClient,
  options: { shopId?: string; limit?: number } = {},
): Promise<BackfillCandidate[]> {
  const take = Math.max(1, options.limit ?? 10_000);
  const rows = await prisma.petRecord.findMany({
    where: backfillEligibleWhere(options.shopId),
    select: { id: true, shopId: true, address: true, cep: true },
    orderBy: { createdAt: 'asc' },
    take,
  });
  return rows;
}

export async function runGeocodeBackfill(
  prisma: PrismaClient,
  estimator: PickupEstimatorService,
  options: BackfillOptions = {},
): Promise<BackfillSummary> {
  const dryRun = Boolean(options.dryRun);
  const batchSize = Math.max(1, Math.min(options.batchSize ?? 10, 50));
  const limit = Math.max(1, options.limit ?? 500);
  const now = options.now ?? (() => new Date());
  const log = options.logger ?? {
    info: (msg: string) => console.log(msg),
    warn: (msg: string) => console.warn(msg),
  };

  // Validate before lock / candidates — bad config must not mark rows failed.
  const jobInterval = parseBackfillMinIntervalMs(options.minIntervalMs);
  const sleep = options.sleep
    ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  // Do NOT raise the shared Nominatim gate to 15s — that blocks interactive
  // create/edit under the cross-process lock. Pace bulk calls outside the gate.
  const summary: BackfillSummary = {
    dryRun,
    candidates: 0,
    candidateIds: [],
    resolved: 0,
    failed: 0,
    temporaryFailures: 0,
    skippedRace: 0,
    remaining: 0,
    stopped: false,
    stoppedReason: null,
  };

  const locked = await tryAcquireBackfillLock(prisma);
  if (!locked) {
    throw new Error('Backfill already running (advisory lock held).');
  }

  try {
    const candidates = await listBackfillCandidates(prisma, {
      shopId: options.shopId,
      limit,
    });
    summary.candidates = candidates.length;
    summary.candidateIds = candidates.map((c) => c.id);
    log.info(`backfill candidates=${candidates.length} dryRun=${dryRun} batchSize=${batchSize}`);

    if (dryRun) {
      summary.remaining = candidates.length;
      return summary;
    }

    let consecutiveTemporary = 0;

    for (let i = 0; i < candidates.length; i += batchSize) {
      if (options.shouldStop?.()) {
        summary.stopped = true;
        summary.stoppedReason = 'signal';
        break;
      }
      const batch = candidates.slice(i, i + batchSize);
      for (const candidate of batch) {
        if (options.shouldStop?.()) {
          summary.stopped = true;
          summary.stoppedReason = 'signal';
          break;
        }
        // Interactive saves use ~8s; backfill deadline must outlive its own pacing.
        const deadline = now().getTime() + Math.max(60_000, jobInterval * 4 + 30_000);
        let coords: { latitude: number; longitude: number } | null = null;
        let temporary = false;
        const callStarted = now().getTime();
        try {
          coords = await estimator.geocodeAddress(candidate.address, {
            deadline,
            cep: candidate.cep,
          });
        } catch (error) {
          if (isGeocodeUnavailableError(error)) {
            temporary = true;
            log.warn(`backfill temporary id=${candidate.id} reason=${error.reason}`);
          } else {
            temporary = true;
            log.warn(
              `backfill geocode error id=${candidate.id}: ${(error as Error)?.message ?? 'unknown'}`,
            );
          }
          coords = null;
        }
        // Bulk pacing outside the shared Nominatim lock (floor stays 1 req/s).
        const callElapsed = now().getTime() - callStarted;
        const paceWait = jobInterval - Math.max(callElapsed, NOMINATIM_SHARED_FLOOR_MS);
        if (paceWait > 0 && !options.shouldStop?.()) {
          await sleep(paceWait);
        }

        if (temporary) {
          summary.temporaryFailures += 1;
          consecutiveTemporary += 1;
          // Do NOT set geocodeFailedAt — stays eligible.
          if (consecutiveTemporary >= BACKFILL_MAX_CONSECUTIVE_TEMPORARY) {
            summary.stopped = true;
            summary.stoppedReason = 'temporary_failures';
            log.warn(
              `backfill stopping after ${consecutiveTemporary} consecutive temporary failures`,
            );
            break;
          }
          continue;
        }

        consecutiveTemporary = 0;

        if (!coords) {
          const written = await prisma.petRecord.updateMany({
            where: backfillFailureWhere(candidate),
            data: { geocodeFailedAt: now() },
          });
          if (written.count === 1) summary.failed += 1;
          else summary.skippedRace += 1;
          log.info(`backfill failed id=${candidate.id}`);
          continue;
        }
        const written = await prisma.petRecord.updateMany({
          where: backfillSuccessWhere(candidate),
          data: {
            latitude: coords.latitude,
            longitude: coords.longitude,
            geocodedAt: now(),
            geocodeFailedAt: null,
          },
        });
        if (written.count === 1) {
          summary.resolved += 1;
          log.info(`backfill resolved id=${candidate.id}`);
        } else {
          summary.skippedRace += 1;
          log.info(`backfill skipped-race id=${candidate.id}`);
        }
      }
      if (summary.stopped) break;
    }

    summary.remaining = await prisma.petRecord.count({
      where: backfillEligibleWhere(options.shopId),
    });
    return summary;
  } finally {
    await releaseBackfillLock(prisma);
  }
}

async function tryAcquireBackfillLock(prisma: PrismaClient): Promise<boolean> {
  const rows = await prisma.$queryRaw<Array<{ locked: boolean }>>`
    SELECT pg_try_advisory_lock(${GEOCODE_BACKFILL_LOCK_KEY}) AS locked
  `;
  return Boolean(rows[0]?.locked);
}

async function releaseBackfillLock(prisma: PrismaClient): Promise<void> {
  await prisma.$queryRaw`SELECT pg_advisory_unlock(${GEOCODE_BACKFILL_LOCK_KEY})`;
}
