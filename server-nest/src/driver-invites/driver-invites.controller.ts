import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { AllowActors, AuthEnforceGuard } from '../auth/auth-enforce.guard';
import { JwtAuthGuard, unauthorized } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import type { AuthUser } from '../auth/auth.types';
import { DriverInvitesService } from './driver-invites.service';

type AuthedRequest = Request & { authUser?: AuthUser };

@Controller('api/driver-invites')
@UseGuards(AuthEnforceGuard, JwtAuthGuard, RolesGuard)
@Roles('admin', 'reception')
@AllowActors('user')
export class DriverInvitesController {
  constructor(private readonly invites: DriverInvitesService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() body: unknown, @Req() req: AuthedRequest) {
    if (!req.authUser) unauthorized();
    return this.invites.createInvite(req.authUser.shopId, req.authUser.id, body);
  }

  @Get()
  async list(@Req() req: AuthedRequest) {
    if (!req.authUser) unauthorized();
    return this.invites.listInvites(req.authUser.shopId);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  async cancel(@Param('id') id: string, @Req() req: AuthedRequest) {
    if (!req.authUser) unauthorized();
    return this.invites.cancelInvite(req.authUser.shopId, id);
  }
}
