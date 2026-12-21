import { Controller, Delete, Get, HttpCode, HttpStatus, Patch, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { RecordsService } from './records.service';
import { validateCreate, validateDetails, validateState, validateStatus } from './validation';
import { AuthEnforceGuard } from '../auth/auth-enforce.guard';

@Controller('api')
@UseGuards(AuthEnforceGuard)
export class RecordsController {
  constructor(private readonly records: RecordsService) {}

  @Get('records')
  async getRecords() {
    return this.records.getState();
  }

  @Post('records')
  @HttpCode(HttpStatus.CREATED)
  async createRecord(@Req() req: Request) {
    const input = validateCreate(req.body);
    const record = await this.records.create(input);
    return { record };
  }

  @Patch('records/:id/details')
  async patchRecordDetails(@Req() req: Request) {
    const patch = validateDetails(req.body);
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const record = await this.records.updateDetails(id, patch);
    return { record };
  }

  @Patch('records/:id')
  async patchRecord(@Req() req: Request) {
    const patch = validateStatus(req.body);
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const record = await this.records.updateStatus(id, patch);
      return { record };
    } catch (error) {
      throw error;
    }
  }

  @Delete('records/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteRecord(@Req() req: Request) {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    await this.records.delete(id);
  }

  @Post('records/:id/notify-return-ready')
  @HttpCode(HttpStatus.OK)
  async notifyReturnReady(@Req() req: Request) {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    return this.records.notifyReturnReady(id);
  }

  @Patch('state')
  async patchState(@Req() req: Request) {
    const value = validateState(req.body);
    const returningToStore = await this.records.setState(value);
    return { returningToStore };
  }
}
