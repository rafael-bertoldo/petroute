/**
 * Stage 2 — opt-in historical geocode backfill (manual / Railway one-shot).
 *
 * Built into the published image:
 *   node dist/src/cli/geocode-backfill.js --dry-run
 *   npm run geocode:backfill -- --dry-run
 *
 * Requires DATABASE_URL. Never logs tutor/address/phone — ids and counts only.
 * See docs/geocode-backfill.md for Railway ssh steps and Nominatim policy notes.
 */

import { config } from 'dotenv';
import path from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Pool } from 'pg';
import {
  parseBackfillMinIntervalMs,
  runGeocodeBackfill,
} from '../records/geocode-backfill';
import { PickupEstimatorService } from '../records/pickup-estimator.service';
import {
  createPoolNominatimGate,
  NominatimThrottle,
  sharedNominatimThrottle,
} from '../records/nominatim-throttle';

config({ path: path.resolve(__dirname, '..', '..', '.env') });

function parseArgs(argv: string[]) {
  const out = {
    dryRun: false,
    shopId: undefined as string | undefined,
    batchSize: 10,
    limit: 100,
    minIntervalRaw: process.env.GEOCODE_BACKFILL_MIN_INTERVAL_MS as string | undefined,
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
    else if (arg === '--min-interval-ms') out.minIntervalRaw = argv[++i];
    else if (arg.startsWith('--min-interval-ms=')) {
      out.minIntervalRaw = arg.slice('--min-interval-ms='.length);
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

  let minIntervalMs: number;
  try {
    const argsPreview = parseArgs(process.argv.slice(2));
    minIntervalMs = parseBackfillMinIntervalMs(argsPreview.minIntervalRaw);
  } catch (error) {
    console.error((error as Error).message);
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
  throttle.setPgGate(createPoolNominatimGate(pool));
  // Keep shared gate at 1 req/s — bulk pacing is applied inside runGeocodeBackfill.
  const estimator = new PickupEstimatorService({
    nominatimThrottle: throttle as NominatimThrottle,
  });

  try {
    const summary = await runGeocodeBackfill(prisma, estimator, {
      dryRun: args.dryRun,
      shopId: args.shopId,
      batchSize: args.batchSize,
      limit: args.limit,
      minIntervalMs,
      shouldStop: () => stopping,
      logger: {
        info: (msg) => console.log(msg),
        warn: (msg) => console.warn(msg),
      },
    });
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    throttle.setPgGate(null);
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((error) => {
  console.error((error as Error)?.message ?? error);
  process.exitCode = 1;
});
