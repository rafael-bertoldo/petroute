import { CanActivate, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { isAuthEnforced } from './auth.config';
import type { Actor, AuthUser } from './auth.types';
import { AuthService } from './auth.service';
import { hashOpaqueToken, looksLikeJwt, readBearerToken } from './driver-token';
import { unauthorized } from './jwt-auth.guard';
import { forbidden } from './roles.guard';

export const ACTORS_KEY = 'actorKinds';
export type ActorKind = Actor['type'];
export const AllowActors = (...actors: ActorKind[]) => SetMetadata(ACTORS_KEY, actors);

const ALWAYS_AUTHENTICATE_KEY = 'alwaysAuthenticate';
/** For routes that need an actor even while AUTH_ENFORCE is off, such as ones that spend a paid quota. */
export const AlwaysAuthenticate = () => SetMetadata(ALWAYS_AUTHENTICATE_KEY, true);

type ActorRequest = Request & { actor?: Actor; authUser?: AuthUser };

@Injectable()
export class AuthEnforceGuard implements CanActivate {
  constructor(
    private readonly auth: AuthService,
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const always = this.reflector.getAllAndOverride<unknown>(ALWAYS_AUTHENTICATE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!isAuthEnforced() && always !== true) return true;
    const req = context.switchToHttp().getRequest<ActorRequest>();
    const token = readBearerToken(req.headers?.authorization);
    if (!token) unauthorized();

    const actor = looksLikeJwt(token)
      ? await this.resolveUser(req)
      : await this.resolveDriver(token);
    req.actor = actor;
    this.assertAllowed(context, actor);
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

  private assertAllowed(context: ExecutionContext, actor: Actor): void {
    const allowed = this.reflector.getAllAndOverride<ActorKind[] | undefined>(ACTORS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!allowed || !allowed.includes(actor.type)) forbidden();
  }
}
