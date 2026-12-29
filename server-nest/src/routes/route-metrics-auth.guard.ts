import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { AuthService } from '../auth/auth.service';
import type { Actor, AuthUser } from '../auth/auth.types';
import { hashOpaqueToken, looksLikeJwt, readBearerToken } from '../auth/driver-token';
import { unauthorized } from '../auth/jwt-auth.guard';
import { PrismaService } from '../prisma/prisma.service';

type ActorRequest = Request & { actor?: Actor; authUser?: AuthUser };

/**
 * Metrics spend the TomTom quota, so this route always needs a shop actor.
 * AUTH_ENFORCE is left unchanged: other routes keep the existing guard.
 */
@Injectable()
export class RouteMetricsAuthGuard implements CanActivate {
  constructor(
    private readonly auth: AuthService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<ActorRequest>();
    const token = readBearerToken(req.headers?.authorization);
    if (!token) unauthorized();

    req.actor = looksLikeJwt(token)
      ? await this.resolveUser(req)
      : await this.resolveDriver(token);
    return true;
  }

  private async resolveUser(req: ActorRequest): Promise<Actor> {
    const user = await this.auth.getMe(req);
    if (!user) unauthorized();
    req.authUser = user;
    return { type: 'user', id: user.id, shopId: user.shopId, role: user.role };
  }

  private async resolveDriver(token: string): Promise<Actor> {
    const tokenHash = hashOpaqueToken(token);
    const device = await this.prisma.driverDevice.findUnique({
      where: { tokenHash },
      select: { id: true, shopId: true, platform: true, deviceId: true, revokedAt: true },
    });
    if (!device || device.revokedAt) unauthorized();
    if (device.platform !== 'android' && device.platform !== 'ios') unauthorized();
    return {
      type: 'driver',
      id: device.id,
      shopId: device.shopId,
      deviceId: device.deviceId,
      platform: device.platform,
    };
  }
}
