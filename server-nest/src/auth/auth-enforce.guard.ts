import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { isAuthEnforced } from './auth.config';
import { AuthService } from './auth.service';
import { unauthorized } from './jwt-auth.guard';

@Injectable()
export class AuthEnforceGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!isAuthEnforced()) return true;
    const req = context.switchToHttp().getRequest<Request & { authUser?: unknown }>();
    const user = await this.auth.getMe(req);
    if (!user) unauthorized();
    req.authUser = user;
    return true;
  }
}
