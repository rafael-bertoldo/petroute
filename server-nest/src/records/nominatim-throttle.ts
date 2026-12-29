/**
 * Nominatim gate shared by every PickupEstimatorService instance
 * (Records, Auth, ShopSettings) and the backfill CLI.
 *
 * OSM policy: absolute max 1 req/s per application. Interactive create/edit uses
 * this gate at 1s. Long/regular bulk jobs raise the min interval (see
 * GEOCODE_BACKFILL_MIN_INTERVAL_MS default 15s = 4/min).
 *
 * Cross-process: optional Postgres advisory lock on a **dedicated pool client**
 * (session-scoped locks) so API replicas + backfill share one budget.
 * Interactive saves wait (never fail the save) — deadline exhaustion becomes a
 * temporary geocode miss.
 */

import type { Pool } from 'pg';

/** Distinct from GEOCODE_BACKFILL_LOCK_KEY — rate spacing only. */
export const NOMINATIM_RATE_LOCK_KEY = 746_283_902;

const DEFAULT_MIN_INTERVAL_MS = 1000;

export type NominatimPgGate = {
  acquire: () => Promise<void>;
  release: () => Promise<void>;
};

export type NominatimThrottleDeps = {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** When set, serialize across processes (API + backfill). */
  pgGate?: NominatimPgGate | null;
};

export class NominatimThrottle {
  private lastAt = 0;
  private chain: Promise<void> = Promise.resolve();
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private minIntervalMs: number;
  private pgGate: NominatimPgGate | null;

  constructor(deps: NominatimThrottleDeps = {}, minIntervalMs = DEFAULT_MIN_INTERVAL_MS) {
    this.now = deps.now ?? (() => Date.now());
    this.sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.minIntervalMs = Math.max(0, minIntervalMs);
    this.pgGate = deps.pgGate ?? null;
  }

  setMinIntervalMs(ms: number): void {
    this.minIntervalMs = Math.max(0, ms);
  }

  getMinIntervalMs(): number {
    return this.minIntervalMs;
  }

  setPgGate(gate: NominatimPgGate | null): void {
    this.pgGate = gate;
  }

  /**
   * Run `fn` exclusive in-process (and across processes when pgGate is set).
   * After the previous holder releases the PG lock they have already waited
   * `minIntervalMs`, so the next acquire can fire immediately then hold the
   * remainder before unlock.
   */
  async runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    const previous = this.chain;
    let release!: () => void;
    this.chain = new Promise((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      if (this.pgGate) {
        await this.pgGate.acquire();
      }
      try {
        // In-process spacing when no PG gate (tests / single process without DB).
        if (!this.pgGate && this.lastAt > 0) {
          const elapsed = this.now() - this.lastAt;
          if (elapsed < this.minIntervalMs) {
            await this.sleep(this.minIntervalMs - elapsed);
          }
        }
        const started = this.now();
        const result = await fn();
        this.lastAt = this.now();
        if (this.pgGate) {
          const elapsed = this.now() - started;
          if (elapsed < this.minIntervalMs) {
            await this.sleep(this.minIntervalMs - elapsed);
          }
        }
        return result;
      } finally {
        if (this.pgGate) {
          await this.pgGate.release();
        }
      }
    } finally {
      release();
    }
  }

  /** @deprecated Prefer runExclusive — kept for tests that only assert spacing. */
  async waitTurn(): Promise<void> {
    await this.runExclusive(async () => undefined);
  }
}

/** Singleton for the Nest API process and any script that imports this module. */
export const sharedNominatimThrottle = new NominatimThrottle();

/**
 * Session-safe gate: lock + unlock on the same checked-out pool client.
 * Do not use Prisma `$queryRaw` here — pool checkout may change between calls.
 */
export function createPoolNominatimGate(pool: Pool): NominatimPgGate {
  let client: import('pg').PoolClient | null = null;
  return {
    async acquire() {
      client = await pool.connect();
      await client.query('SELECT pg_advisory_lock($1)', [NOMINATIM_RATE_LOCK_KEY]);
    },
    async release() {
      if (!client) return;
      try {
        await client.query('SELECT pg_advisory_unlock($1)', [NOMINATIM_RATE_LOCK_KEY]);
      } finally {
        client.release();
        client = null;
      }
    },
  };
}
