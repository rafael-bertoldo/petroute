import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ShopService } from '../shop/shop.service';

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

  async register(input: RegisterPushDeviceInput) {
    const shopId = await this.shop.getDefaultShopId();
    await this.prisma.pushDevice.upsert({
      where: { token: input.token },
      update: {
        shopId,
        platform: input.platform,
        deviceId: input.deviceId,
        client: input.client,
        lastSeenAt: new Date(),
      },
      create: {
        shopId,
        token: input.token,
        platform: input.platform,
        deviceId: input.deviceId,
        client: input.client,
        lastSeenAt: new Date(),
      },
    });
    return { ok: true as const };
  }

  async unregister(token: string) {
    const shopId = await this.shop.getDefaultShopId();
    await this.prisma.pushDevice.deleteMany({ where: { token, shopId } });
    return { ok: true as const };
  }

  async sendToDrivers(message: PushMessage) {
    let devices: Array<{ token: string }>;
    try {
      const shopId = await this.shop.getDefaultShopId();
      devices = await this.prisma.pushDevice.findMany({
        where: { client: 'driver', shopId },
        select: { token: true },
      });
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
}
