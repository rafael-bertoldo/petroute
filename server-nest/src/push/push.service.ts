import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { isAuthEnforced } from '../auth/auth.config';
import { PrismaService } from '../prisma/prisma.service';
import { ShopService } from '../shop/shop.service';
import { resolveShopIdOrDefault } from '../shop/resolve-shop-id';

type PushPlatform = 'android' | 'ios';
type PushClient = 'driver';

export type RegisterPushDeviceInput = {
  token: string;
  platform: PushPlatform;
  deviceId: string;
  client: PushClient;
};

export type PushMessage = {
  title: string;
  body: string;
  channelId: 'pet-created' | 'pet-return-ready';
  data: Record<string, string>;
};

@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly shop: ShopService,
  ) {}

  private async resolveShopId(shopId?: string): Promise<string> {
    return resolveShopIdOrDefault(this.shop, shopId);
  }

  async register(input: RegisterPushDeviceInput, shopId?: string) {
    const resolvedShopId = await this.resolveShopId(shopId);
    await this.prisma.pushDevice.upsert({
      where: { token: input.token },
      update: {
        shopId: resolvedShopId,
        platform: input.platform,
        deviceId: input.deviceId,
        client: input.client,
        lastSeenAt: new Date(),
      },
      create: {
        shopId: resolvedShopId,
        token: input.token,
        platform: input.platform,
        deviceId: input.deviceId,
        client: input.client,
        lastSeenAt: new Date(),
      },
    });
    return { ok: true as const };
  }

  async unregister(token: string, shopId?: string, deviceId?: string | null) {
    const resolvedShopId = await this.resolveShopId(shopId);
    const where: { token: string; shopId: string; deviceId?: string } = {
      token,
      shopId: resolvedShopId,
    };
    if (deviceId !== undefined) where.deviceId = deviceId ?? '';
    await this.prisma.pushDevice.deleteMany({ where });
    return { ok: true as const };
  }

  async sendToDrivers(message: PushMessage, shopId?: string) {
    let devices: Array<{ token: string }>;
    try {
      const resolvedShopId = await this.resolveShopId(shopId);
      if (isAuthEnforced()) {
        const rows = await this.prisma.pushDevice.findMany({
          where: { client: 'driver', shopId: resolvedShopId },
          select: { token: true, deviceId: true },
        });
        devices = await this.filterActiveDriverPushDevices(resolvedShopId, rows);
      } else {
        devices = await this.prisma.pushDevice.findMany({
          where: { client: 'driver', shopId: resolvedShopId },
          select: { token: true },
        });
      }
    } catch (error) {
      if (this.isPrismaMissingTable(error)) {
        this.logger.warn(`Push skipped: push_devices table missing event=${message.data.event ?? 'unknown'}`);
        return { ok: true as const, sent: 0 };
      }
      this.logger.error(`Push device lookup failed: ${(error as Error).message}`);
      return { ok: true as const, sent: 0 };
    }
    if (devices.length === 0) {
      this.logger.log(`Push skipped: no registered driver devices event=${message.data.event ?? 'unknown'}`);
      return { ok: true as const, sent: 0 };
    }

    const tokens = devices.map((d) => d.token).filter((t) => t.startsWith('ExponentPushToken[') || t.startsWith('ExpoPushToken['));
    if (tokens.length === 0) {
      this.logger.warn('Push skipped: registered tokens are not Expo push tokens');
      return { ok: true as const, sent: 0 };
    }

    const chunks: string[][] = [];
    for (let i = 0; i < tokens.length; i += 100) chunks.push(tokens.slice(i, i + 100));

    let sent = 0;
    for (const chunk of chunks) {
      try {
        const res = await fetch('https://exp.host/--/api/v2/push/send', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(process.env.EXPO_PUSH_ACCESS_TOKEN ? { Authorization: `Bearer ${process.env.EXPO_PUSH_ACCESS_TOKEN}` } : {}),
          },
          body: JSON.stringify(chunk.map((to) => ({
            to,
            sound: 'default',
            priority: 'high',
            channelId: message.channelId,
            title: message.title,
            body: message.body,
            data: message.data,
          }))),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          this.logger.error(`Expo push failed status=${res.status} body=${text.slice(0, 300)}`);
          continue;
        }
        sent += chunk.length;
      } catch (error) {
        this.logger.error(`Expo push request error: ${(error as Error).message}`);
      }
    }

    this.logger.log(`Push dispatched event=${message.data.event ?? 'unknown'} devices=${sent}`);
    return { ok: true as const, sent };
  }

  isPrismaMissingTable(error: unknown) {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2021';
  }

  private async filterActiveDriverPushDevices(
    shopId: string,
    rows: Array<{ token: string; deviceId: string }>,
  ): Promise<Array<{ token: string }>> {
    const deviceIds = [...new Set(rows.map((row) => row.deviceId).filter((id) => typeof id === 'string' && id.length > 0))];
    if (deviceIds.length === 0) return [];
    const active = await this.prisma.driverDevice.findMany({
      where: { shopId, deviceId: { in: deviceIds }, revokedAt: null },
      select: { deviceId: true },
    });
    const activeIds = new Set(
      active
        .map((device) => device.deviceId)
        .filter((id): id is string => typeof id === 'string' && id.length > 0),
    );
    return rows.filter((row) => activeIds.has(row.deviceId)).map((row) => ({ token: row.token }));
  }
}
