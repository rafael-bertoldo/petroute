import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export const DEFAULT_MONTHLY_REQUEST_CAP = 20000;

class CapReached extends Error {}

function readCap(value: string | undefined): number | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  const cap = Number(trimmed);
  return Number.isInteger(cap) && cap >= 0 ? cap : null;
}

/** Request caps of the API key, counted in Postgres so they hold across restarts and instances. */
@Injectable()
export class TomTomUsageService {
  // Injectable field (not constructor param) so Nest DI metadata is unaffected.
  private now: () => Date = () => new Date();

  constructor(private readonly prisma: PrismaService) {}

  /** Counts `count` HTTP calls against every cap, or none when any of them cannot fit. */
  async reserve(count = 1): Promise<boolean> {
    if (count <= 0) return true;
    const day = this.now().toISOString().slice(0, 10);
    const windows: Array<[period: string, cap: number]> = [
      [day.slice(0, 7), readCap(process.env.TOMTOM_MONTHLY_REQUEST_CAP) ?? DEFAULT_MONTHLY_REQUEST_CAP],
    ];
    const dailyCap = readCap(process.env.TOMTOM_DAILY_REQUEST_CAP);
    if (dailyCap !== null) windows.push([day, dailyCap]);
    if (windows.some(([, cap]) => cap === 0)) return false;

    try {
      await this.prisma.$transaction(async (tx) => {
        for (const [period, cap] of windows) {
          // The conditional upsert locks the row, so concurrent instances cannot pass the cap.
          const counted = await tx.$queryRaw<unknown[]>`
            INSERT INTO "tomtom_usage" ("period", "requests") VALUES (${period}, ${count})
            ON CONFLICT ("period") DO UPDATE SET "requests" = "tomtom_usage"."requests" + ${count}
            WHERE "tomtom_usage"."requests" + ${count} <= ${cap}
            RETURNING "requests"`;
          if (!counted.length) throw new CapReached();
        }
      });
      return true;
    } catch (error) {
      if (error instanceof CapReached) return false;
      throw error;
    }
  }
}
