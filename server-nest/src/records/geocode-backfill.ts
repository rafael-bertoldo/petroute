/**
 * Opt-in historical geocode backfill helpers (Stage 2).
 * Used by `scripts/geocode-backfill.ts`. Not started by Nest on boot.
 *
 * Nominatim: one machine, single thread; default interval 15s (4/min) for
 * long/one-shot bulk compliance. Logs record ids only — never address/tutor.
 */

import type { PrismaClient } from '@prisma/client';
import { PickupEstimatorService } from './pickup-estimator.service';
import { sharedNominatimThrottle } from './nominatim-throttle';

/** Postgres advisory lock key namespace for petroute geocode backfill. */
export const GEOCODE_BACKFILL_LOCK_KEY = 746_283_901;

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
  skippedRace: number;
  remaining: number;
  stopped: boolean;
};

export type BackfillOptions = {
  shopId?: string;
  batchSize?: number;
  limit?: number;
  dryRun?: boolean;
  /** Min ms between Nominatim calls for this job (default 15000 = 4/min). */
  minIntervalMs?: number;
  shouldStop?: () => boolean;
  now?: () => Date;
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

  const previousInterval = sharedNominatimThrottle.getMinIntervalMs();
  const jobInterval = options.minIntervalMs ?? 15_000;
  sharedNominatimThrottle.setMinIntervalMs(jobInterval);

  const summary: BackfillSummary = {
    dryRun,
    candidates: 0,
    candidateIds: [],
    resolved: 0,
    failed: 0,
    skippedRace: 0,
    remaining: 0,
    stopped: false,
  };

  try {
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

      for (let i = 0; i < candidates.length; i += batchSize) {
        if (options.shouldStop?.()) {
          summary.stopped = true;
          break;
        }
        const batch = candidates.slice(i, i + batchSize);
        for (const candidate of batch) {
          if (options.shouldStop?.()) {
            summary.stopped = true;
            break;
          }
          // Interactive saves use ~8s; backfill must outlive throttle waits (15s default).
          const deadline = now().getTime() + Math.max(60_000, jobInterval * 4 + 30_000);
          let coords: { latitude: number; longitude: number } | null = null;
          try {
            coords = await estimator.geocodeAddress(candidate.address, { deadline });
          } catch (error) {
            log.warn(
              `backfill geocode error id=${candidate.id}: ${(error as Error)?.message ?? 'unknown'}`,
            );
            coords = null;
          }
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
  } finally {
    sharedNominatimThrottle.setMinIntervalMs(previousInterval);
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
