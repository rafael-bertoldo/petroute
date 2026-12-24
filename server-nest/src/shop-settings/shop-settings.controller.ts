import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { AllowActors, AuthEnforceGuard } from '../auth/auth-enforce.guard';
import type { AuthUser } from '../auth/auth.types';
import { JwtAuthGuard, unauthorized } from '../auth/jwt-auth.guard';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { ShopSettingsService } from './shop-settings.service';
import {
  validateAddressPatch,
  validateDeliveryFeeTierCreate,
  validateDeliveryFeeTiersReplace,
  validateDeliveryFeeTierUpdate,
} from './shop-settings.validation';

type AuthedRequest = Request & { authUser?: AuthUser };

/**
 * Per-store settings. shopId is ALWAYS taken from the authenticated user session.
 * Request body/query/path must never supply a shopId that overrides scoping.
 */
@Controller('api/shop/settings')
@UseGuards(AuthEnforceGuard, JwtAuthGuard, RolesGuard)
@Roles('admin', 'reception')
@AllowActors('user')
export class ShopSettingsController {
  constructor(private readonly settings: ShopSettingsService) {}

  private shopId(req: AuthedRequest): string {
    if (!req.authUser?.shopId) unauthorized();
    return req.authUser.shopId;
  }

  @Get()
  async getSettings(@Req() req: AuthedRequest) {
    return this.settings.getSettings(this.shopId(req));
  }

  @Patch('address')
  async updateAddress(@Body() body: unknown, @Req() req: AuthedRequest) {
    const patch = validateAddressPatch(body);
    return this.settings.updateAddress(this.shopId(req), patch);
  }

  @Post('delivery-fee-tiers')
  @HttpCode(HttpStatus.CREATED)
  async createTier(@Body() body: unknown, @Req() req: AuthedRequest) {
    const input = validateDeliveryFeeTierCreate(body);
    const tier = await this.settings.createDeliveryFeeTier(this.shopId(req), input);
    return { tier };
  }

  @Put('delivery-fee-tiers')
  async replaceTiers(@Body() body: unknown, @Req() req: AuthedRequest) {
    const tiers = validateDeliveryFeeTiersReplace(body);
    const saved = await this.settings.replaceDeliveryFeeTiers(this.shopId(req), tiers);
    return { deliveryFeeTiers: saved };
  }

  @Patch('delivery-fee-tiers/:id')
  async updateTier(@Param('id') id: string, @Body() body: unknown, @Req() req: AuthedRequest) {
    const patch = validateDeliveryFeeTierUpdate(body);
    const tier = await this.settings.updateDeliveryFeeTier(this.shopId(req), id, patch);
    return { tier };
  }

  @Delete('delivery-fee-tiers/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteTier(@Param('id') id: string, @Req() req: AuthedRequest) {
    await this.settings.deleteDeliveryFeeTier(this.shopId(req), id);
  }
}
