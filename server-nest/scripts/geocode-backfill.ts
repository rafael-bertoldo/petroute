/**
 * Compatibility shim — the real CLI lives at `src/cli/geocode-backfill.ts`
 * and is compiled into the published image as `dist/src/cli/geocode-backfill.js`.
 *
 * Prefer: `npm run geocode:backfill` (after `npm run build`) or
 * `node dist/src/cli/geocode-backfill.js`.
 */
import '../src/cli/geocode-backfill';
