/**
 * In-memory Prisma stand-in for route plan tests. `$transaction` + `$executeRaw` emulate the
 * transaction-scoped advisory lock, and every call yields so concurrent writers interleave.
 */

export type FakeRecord = Record<string, any> & { id: string; shopId: string };

export type FakeShop = { id: string; address: string | null; latitude: number | null; longitude: number | null };

export type FakePlan = {
  id: string;
  shopId: string;
  routeDate: string;
  version: number;
  source: 'optimized' | 'manual';
  updatedAt: Date;
};

export type FakeStop = { planId: string; recordId: string; kind: 'pickup' | 'return'; position: number };

export const TODAY = '2026-12-29';
export const NOW = () => new Date('2026-12-29T15:00:00.000Z');

export function fakeRecord(id: string, overrides: Record<string, unknown> = {}): FakeRecord {
  return {
    id,
    shopId: 'shop-a',
    tutor: 'Ana',
    address: 'Rua A, 1',
    pets: ['Rex'],
    pickupDate: new Date(`${TODAY}T00:00:00.000Z`),
    pickupTime: '10:00',
    observations: null,
    paymentStatus: 'pago',
    outstandingAmount: null,
    createdAt: new Date(`${TODAY}T08:00:00.000Z`),
    pickupStatus: 'pendente',
    returnStatus: 'pendente',
    serviceStatus: null,
    returnReadyAt: null,
    latitude: -29.9,
    longitude: -51.2,
    ...overrides,
  };
}

export function fakeShop(id: string, overrides: Partial<FakeShop> = {}): FakeShop {
  return { id, address: 'Rua da Loja, 1', latitude: -30, longitude: -51.2, ...overrides };
}

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

function matches(row: Record<string, any>, where: Record<string, any>): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === 'OR') return (value as Array<Record<string, any>>).some((item) => matches(row, item));
    if (value !== null && typeof value === 'object') {
      if ('in' in value) return value.in.includes(row[key]);
      if ('not' in value) return row[key] !== value.not;
    }
    return row[key] === value;
  });
}

export function createRouteDb(seed: { records?: FakeRecord[]; shops?: FakeShop[] } = {}) {
  const records: FakeRecord[] = [...(seed.records ?? [])];
  const shops: FakeShop[] = seed.shops ?? [fakeShop('shop-a'), fakeShop('shop-b')];
  const plans: FakePlan[] = [];
  const stops: FakeStop[] = [];
  const locks = new Map<string, Promise<void>>();
  /** TomTom request counter by period. */
  const usage = new Map<string, number>();
  let planSequence = 0;

  const delegates = {
    shop: {
      findFirst: jest.fn(async () => ({ ...shops[0] })),
      findUnique: jest.fn(async ({ where }: any) => {
        const shop = shops.find((item) => item.id === where.id);
        return shop ? { ...shop } : null;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const found = shops.filter((item) => matches(item, where));
        found.forEach((item) => Object.assign(item, data));
        return { count: found.length };
      }),
    },
    petRecord: {
      findMany: jest.fn(async ({ where }: any) => {
        await tick();
        return records.filter((item) => matches(item, where)).map((item) => ({ ...item }));
      }),
      findFirst: jest.fn(async ({ where }: any) => {
        const found = records.find((item) => matches(item, where));
        return found ? { ...found } : null;
      }),
      create: jest.fn(async ({ data }: any) => {
        const row = fakeRecord(data.id, { createdAt: new Date(), ...data });
        records.push(row);
        return { ...row };
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const found = records.filter((item) => matches(item, where));
        found.forEach((item) => Object.assign(item, data));
        return { count: found.length };
      }),
      deleteMany: jest.fn(async ({ where }: any) => {
        const found = records.filter((item) => matches(item, where));
        for (const item of found) {
          records.splice(records.indexOf(item), 1);
          for (let i = stops.length - 1; i >= 0; i -= 1) if (stops[i].recordId === item.id) stops.splice(i, 1);
        }
        return { count: found.length };
      }),
    },
    appState: {
      findUnique: jest.fn(async () => null),
      upsert: jest.fn(async () => ({})),
    },
    deliveryFeeTier: { findMany: jest.fn(async () => []) },
    routePlan: {
      findUnique: jest.fn(async ({ where }: any) => {
        await tick();
        const plan = plans.find((item) => matches(item, where.shopId_routeDate));
        if (!plan) return null;
        const own = stops.filter((stop) => stop.planId === plan.id).sort((a, b) => a.position - b.position);
        return { ...plan, stops: own.map((stop) => ({ ...stop })) };
      }),
      create: jest.fn(async ({ data }: any) => {
        await tick();
        if (plans.some((item) => item.shopId === data.shopId && item.routeDate === data.routeDate)) {
          throw Object.assign(new Error('unique'), { code: 'P2002' });
        }
        const plan = { id: `plan-${(planSequence += 1)}`, ...data };
        plans.push(plan);
        return { ...plan };
      }),
      update: jest.fn(async ({ where, data }: any) => {
        await tick();
        const plan = plans.find((item) => item.id === where.id)!;
        Object.assign(plan, data);
        return { ...plan };
      }),
    },
    routePlanStop: {
      deleteMany: jest.fn(async ({ where }: any) => {
        await tick();
        for (let i = stops.length - 1; i >= 0; i -= 1) if (stops[i].planId === where.planId) stops.splice(i, 1);
        return {};
      }),
      createMany: jest.fn(async ({ data }: any) => {
        await tick();
        for (const stop of data as FakeStop[]) {
          if (stops.some((item) => item.planId === stop.planId && item.recordId === stop.recordId && item.kind === stop.kind)) {
            throw Object.assign(new Error('unique'), { code: 'P2002' });
          }
          stops.push({ ...stop });
        }
        return { count: data.length };
      }),
    },
  };

  const transaction = jest.fn(async (work: (tx: any) => Promise<unknown>) => {
    const releases: Array<() => void> = [];
    const rollbackBy = new Map<string, number>();
    const tx = {
      ...delegates,
      /** Emulates the capped upsert of the usage counter. */
      $queryRaw: async (_sql: TemplateStringsArray, ...values: unknown[]) => {
        const period = values[0] as string;
        const count = typeof values[1] === 'number' ? values[1] : 1;
        const cap = values[values.length - 1] as number;
        const requests = usage.get(period) ?? 0;
        if (requests + count > cap) return [];
        usage.set(period, requests + count);
        rollbackBy.set(period, (rollbackBy.get(period) ?? 0) + count);
        return [{ requests: requests + count }];
      },
      $executeRaw: async (_sql: TemplateStringsArray, ...values: unknown[]) => {
        const key = values.join('|');
        const previous = locks.get(key) ?? Promise.resolve();
        let release!: () => void;
        locks.set(key, previous.then(() => new Promise<void>((resolve) => (release = resolve))));
        await previous;
        await tick();
        releases.push(() => release());
        return 1;
      },
    };
    try {
      return await work(tx);
    } catch (error) {
      rollbackBy.forEach((count, period) => usage.set(period, usage.get(period)! - count));
      throw error;
    } finally {
      releases.forEach((release) => release());
    }
  });

  const prisma = { ...delegates, $transaction: transaction };

  /** Persisted order of a shop's plan as `kind:recordId`. */
  const saved = (shopId = 'shop-a', routeDate = TODAY) => {
    const plan = plans.find((item) => item.shopId === shopId && item.routeDate === routeDate);
    if (!plan) return null;
    return {
      version: plan.version,
      source: plan.source,
      order: stops
        .filter((stop) => stop.planId === plan.id)
        .sort((a, b) => a.position - b.position)
        .map((stop) => `${stop.kind}:${stop.recordId}`),
    };
  };

  return { prisma, records, shops, plans, stops, usage, saved };
}
