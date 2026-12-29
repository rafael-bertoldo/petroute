/**
 * Process-wide Nominatim gate shared by every PickupEstimatorService instance
 * (Records, Auth, ShopSettings) and the backfill CLI in the same Node process.
 *
 * OSM policy: absolute max 1 req/s per application. Interactive create/edit uses
 * this gate. Long/regular bulk jobs should also raise the min interval (see
 * GEOCODE_BACKFILL_MIN_INTERVAL_MS default 15s = 4/min).
 */

const DEFAULT_MIN_INTERVAL_MS = 1000;

export type NominatimThrottleDeps = {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

export class NominatimThrottle {
  private lastAt = 0;
  private chain: Promise<void> = Promise.resolve();
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private minIntervalMs: number;

  constructor(deps: NominatimThrottleDeps = {}, minIntervalMs = DEFAULT_MIN_INTERVAL_MS) {
    this.now = deps.now ?? (() => Date.now());
    this.sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.minIntervalMs = Math.max(0, minIntervalMs);
  }

  setMinIntervalMs(ms: number): void {
    this.minIntervalMs = Math.max(0, ms);
  }

  getMinIntervalMs(): number {
    return this.minIntervalMs;
  }

  async waitTurn(): Promise<void> {
    const run = async () => {
      const elapsed = this.now() - this.lastAt;
      if (elapsed < this.minIntervalMs) {
        await this.sleep(this.minIntervalMs - elapsed);
      }
      this.lastAt = this.now();
    };
    const previous = this.chain;
    let release!: () => void;
    this.chain = new Promise((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      await run();
    } finally {
      release();
    }
  }
}

/** Singleton for the Nest API process and any script that imports this module. */
export const sharedNominatimThrottle = new NominatimThrottle();
