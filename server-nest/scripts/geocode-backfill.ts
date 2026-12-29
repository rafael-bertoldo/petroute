/**
 * Stage 2 — opt-in historical geocode backfill (manual / Railway one-shot).
 *
 *   cd server-nest
 *   GEOCODE_BACKFILL_ENABLED=true npx ts-node --transpile-only scripts/geocode-backfill.ts --dry-run
 *   GEOCODE_BACKFILL_ENABLED=true npx ts-node --transpile-only scripts/geocode-backfill.ts --limit=20
 *
 * Requires DATABASE_URL. Never logs tutor/address/phone — ids and counts only.
 * See docs/geocode-backfill.md for Railway steps and Nominatim policy notes.
 */

import { config } from 'dotenv';
import path from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Pool } from 'pg';
import { PickupEstimatorService } from '../src/records/pickup-estimator.service';
import { runGeocodeBackfill } from '../src/records/geocode-backfill';
import { NominatimThrottle, sharedNominatimThrottle } from '../src/records/nominatim-throttle';

config({ path: path.resolve(__dirname, '..', '.env') });

function parseArgs(argv: string[]) {
  const out = {
    dryRun: false,
    shopId: undefined as string | undefined,
    batchSize: 10,
    limit: 100,
    minIntervalMs: Number(process.env.GEOCODE_BACKFILL_MIN_INTERVAL_MS ?? 15_000),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') out.dryRun = true;
    else if (arg === '--shop-id') out.shopId = argv[++i];
    else if (arg.startsWith('--shop-id=')) out.shopId = arg.slice('--shop-id='.length);
    else if (arg === '--batch-size') out.batchSize = Number(argv[++i]);
    else if (arg.startsWith('--batch-size=')) out.batchSize = Number(arg.slice('--batch-size='.length));
    else if (arg === '--limit') out.limit = Number(argv[++i]);
    else if (arg.startsWith('--limit=')) out.limit = Number(arg.slice('--limit='.length));
    else if (arg === '--min-interval-ms') out.minIntervalMs = Number(argv[++i]);
    else if (arg.startsWith('--min-interval-ms=')) {
      out.minIntervalMs = Number(arg.slice('--min-interval-ms='.length));
    }
  }
  return out;
}

async function main() {
  if (process.env.GEOCODE_BACKFILL_ENABLED !== 'true') {
    console.error('Refusing to run: set GEOCODE_BACKFILL_ENABLED=true (off by default).');
    process.exitCode = 2;
    return;
  }
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is required.');
    process.exitCode = 2;
    return;
  }

  const args = parseArgs(process.argv.slice(2));
  let stopping = false;
  const onStop = () => {
    if (!stopping) {
      stopping = true;
      console.log('stop requested — finishing current record then exiting');
    }
  };
  process.on('SIGINT', onStop);
  process.on('SIGTERM', onStop);

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
  const throttle = sharedNominatimThrottle;
  throttle.setMinIntervalMs(args.minIntervalMs);
  const estimator = new PickupEstimatorService({
    nominatimThrottle: throttle as NominatimThrottle,
  });

  try {
    const summary = await runGeocodeBackfill(prisma, estimator, {
      dryRun: args.dryRun,
      shopId: args.shopId,
      batchSize: args.batchSize,
      limit: args.limit,
      minIntervalMs: args.minIntervalMs,
      shouldStop: () => stopping,
      logger: {
        info: (msg) => console.log(msg),
        warn: (msg) => console.warn(msg),
      },
    });
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((error) => {
  console.error((error as Error)?.message ?? error);
  process.exitCode = 1;
});
