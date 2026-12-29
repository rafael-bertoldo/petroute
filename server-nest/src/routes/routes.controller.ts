import { Body, Controller, HttpCode, HttpStatus, Post, Put, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { AllowActors, AuthEnforceGuard } from '../auth/auth-enforce.guard';
import type { AuthUser } from '../auth/auth.types';
import { JwtAuthGuard, unauthorized } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { RoutesService } from './routes.service';
import { validateOptimizeRoute, validateReorderRoute } from './routes.validation';

type AuthedRequest = Request & { authUser?: AuthUser };

/** shopId is ALWAYS taken from the authenticated user session — never from the body. */
@Controller('api/routes')
@UseGuards(AuthEnforceGuard, JwtAuthGuard, RolesGuard)
@Roles('admin', 'reception')
@AllowActors('user')
export class RoutesController {
  constructor(private readonly routes: RoutesService) {}

  private shopId(req: AuthedRequest): string {
    if (!req.authUser?.shopId) unauthorized();
    return req.authUser.shopId;
  }

  @Post('optimize')
  @HttpCode(HttpStatus.OK)
  async optimize(@Body() body: unknown, @Req() req: AuthedRequest) {
    const input = validateOptimizeRoute(body);
    return this.routes.optimize(this.shopId(req), req.authUser!.id, input);
  }

  @Put('order')
  async reorder(@Body() body: unknown, @Req() req: AuthedRequest) {
    const input = validateReorderRoute(body);
    return this.routes.reorder(this.shopId(req), input);
  }
}
