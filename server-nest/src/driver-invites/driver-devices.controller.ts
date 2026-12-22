import { Controller, Get, HttpCode, HttpStatus, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { AllowActors, AuthEnforceGuard } from '../auth/auth-enforce.guard';
import { JwtAuthGuard, unauthorized } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import type { AuthUser } from '../auth/auth.types';
import { DriverInvitesService } from './driver-invites.service';

type AuthedRequest = Request & { authUser?: AuthUser };

@Controller('api/driver-devices')
@UseGuards(AuthEnforceGuard, JwtAuthGuard, RolesGuard)
@Roles('admin', 'reception')
@AllowActors('user')
export class DriverDevicesController {
  constructor(private readonly invites: DriverInvitesService) {}

  @Get()
  async list(@Req() req: AuthedRequest) {
    if (!req.authUser) unauthorized();
    return this.invites.listDevices(req.authUser.shopId);
  }

  @Post(':id/revoke')
  @HttpCode(HttpStatus.OK)
  async revoke(@Param('id') id: string, @Req() req: AuthedRequest) {
    if (!req.authUser) unauthorized();
    return this.invites.revokeDevice(req.authUser.shopId, id);
  }
}
