import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { readBearerToken, hashOpaqueToken } from './driver-token';

export type AuthDriverDevice = {
  id: string;
  shopId: string;
  label: string | null;
  platform: 'android' | 'ios';
  deviceId: string | null;
  lastSeenAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
};

function deviceUnauthorized(): never {
  throw new UnauthorizedException({
    error: { code: 'DEVICE_UNAUTHORIZED', message: 'Aparelho não autorizado.' },
  });
}

@Injectable()
export class DriverDeviceGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request & { driverDevice?: AuthDriverDevice }>();
    const token = readBearerToken(req.headers?.authorization);
    if (!token) deviceUnauthorized();
    const tokenHash = hashOpaqueToken(token);
    const device = await this.prisma.driverDevice.findUnique({
      where: { tokenHash },
      select: { id: true, shopId: true, label: true, platform: true, deviceId: true, lastSeenAt: true, revokedAt: true, createdAt: true },
    });
    if (!device || device.revokedAt) deviceUnauthorized();
    const now = new Date();
    const updated = await this.prisma.driverDevice.updateMany({
      where: { id: device.id, revokedAt: null },
      data: { lastSeenAt: now },
    });
    if (updated.count !== 1) deviceUnauthorized();
    req.driverDevice = { ...device, lastSeenAt: now, revokedAt: null };
    return true;
  }
}
