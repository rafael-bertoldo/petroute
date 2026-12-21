import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { AuthService } from './auth.service';

export function unauthorized(): never {
  throw new UnauthorizedException({ error: { code: 'UNAUTHORIZED', message: 'Não autenticado.' } });
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request & { authUser?: unknown }>();
    const user = await this.auth.getMe(req);
    if (!user) unauthorized();
    req.authUser = user;
    return true;
  }
}
