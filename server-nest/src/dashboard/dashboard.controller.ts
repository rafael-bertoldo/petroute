import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { AllowActors, AuthEnforceGuard } from '../auth/auth-enforce.guard';
import type { AuthUser } from '../auth/auth.types';
import { JwtAuthGuard, unauthorized } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { DashboardService } from './dashboard.service';

type AuthedRequest = Request & { authUser?: AuthUser };

/**
 * Per-store operational dashboard.
 * shopId is ALWAYS taken from the authenticated user session — never from query/body/params.
 */
@Controller('api/dashboard')
@UseGuards(AuthEnforceGuard, JwtAuthGuard, RolesGuard)
@Roles('admin', 'reception')
@AllowActors('user')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  private shopId(req: AuthedRequest): string {
    if (!req.authUser?.shopId) unauthorized();
    return req.authUser.shopId;
  }

  @Get()
  async getMetrics(@Req() req: AuthedRequest) {
    return this.dashboard.getMetrics(this.shopId(req));
  }
}
