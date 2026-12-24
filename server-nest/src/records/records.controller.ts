import { Controller, Delete, Get, HttpCode, HttpStatus, Patch, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { AllowActors, AuthEnforceGuard } from '../auth/auth-enforce.guard';
import type { Actor } from '../auth/auth.types';
import { CurrentActor } from '../auth/current-actor.decorator';
import { RecordsService } from './records.service';
import {
  validateCreate,
  validateDeliveryFeeSuggestion,
  validateDetails,
  validateState,
  validateStatus,
} from './validation';

function routeId(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

@Controller('api')
@UseGuards(AuthEnforceGuard)
export class RecordsController {
  constructor(private readonly records: RecordsService) {}

  @Get('records')
  @AllowActors('user', 'driver')
  async getRecords(@CurrentActor() actor?: Actor) {
    return this.records.getState(actor?.shopId);
  }

  @Post('records')
  @AllowActors('user')
  @HttpCode(HttpStatus.CREATED)
  async createRecord(@Req() req: Request, @CurrentActor() actor?: Actor) {
    const input = validateCreate(req.body);
    const record = await this.records.create(input, actor?.shopId);
    return { record };
  }

  /**
   * Preview the tier-table tele fee for an address (does not persist).
   * Registration uses this to suggest the default value and warn when out of scope.
   */
  @Post('records/delivery-fee-suggestion')
  @AllowActors('user')
  @HttpCode(HttpStatus.OK)
  async suggestDeliveryFee(@Req() req: Request, @CurrentActor() actor?: Actor) {
    const input = validateDeliveryFeeSuggestion(req.body);
    return this.records.suggestDeliveryFee(input.address, actor?.shopId);
  }

  @Patch('records/:id/details')
  @AllowActors('user')
  async patchRecordDetails(@Req() req: Request, @CurrentActor() actor?: Actor) {
    const id = routeId(req.params.id);
    // Isolation before body validation: missing/cross-shop → 404, not 422.
    await this.records.ensureOwned(id, actor?.shopId);
    const patch = validateDetails(req.body);
    const record = await this.records.updateDetails(id, patch, actor?.shopId);
    return { record };
  }

  @Patch('records/:id')
  @AllowActors('user', 'driver')
  async patchRecord(@Req() req: Request, @CurrentActor() actor?: Actor) {
    const patch = validateStatus(req.body);
    const record = await this.records.updateStatus(routeId(req.params.id), patch, actor?.shopId);
    return { record };
  }

  @Delete('records/:id')
  @AllowActors('user')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteRecord(@Req() req: Request, @CurrentActor() actor?: Actor) {
    await this.records.delete(routeId(req.params.id), actor?.shopId);
  }

  @Post('records/:id/notify-return-ready')
  @AllowActors('user')
  @HttpCode(HttpStatus.OK)
  async notifyReturnReady(@Req() req: Request, @CurrentActor() actor?: Actor) {
    return this.records.notifyReturnReady(routeId(req.params.id), actor?.shopId);
  }

  @Patch('state')
  @AllowActors('user', 'driver')
  async patchState(@Req() req: Request, @CurrentActor() actor?: Actor) {
    const value = validateState(req.body);
    const returningToStore = await this.records.setState(value, actor?.shopId);
    return { returningToStore };
  }
}
