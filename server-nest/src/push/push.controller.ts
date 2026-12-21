import { Body, Controller, Delete, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { badRequest } from '../common/errors';
import { PushService } from './push.service';
import { AuthEnforceGuard } from '../auth/auth-enforce.guard';

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function isExpoPushToken(value: string): boolean {
  return /^Expo(nent)?PushToken\[[^\]]+\]$/.test(value);
}

@Controller('api/push')
@UseGuards(AuthEnforceGuard)
export class PushController {
  constructor(private readonly push: PushService) {}

  @Post('register')
  @HttpCode(HttpStatus.OK)
  async register(@Body() body: unknown) {
    if (!isObject(body)) throw badRequest();
    const token = readString(body.token);
    const platform = readString(body.platform);
    const deviceId = readString(body.deviceId);
    const client = readString(body.client);
    if (!token || !isExpoPushToken(token) || (platform !== 'android' && platform !== 'ios') || !deviceId || client !== 'driver') {
      throw badRequest();
    }
    return this.push.register({ token, platform, deviceId, client: 'driver' });
  }

  @Delete('register')
  @HttpCode(HttpStatus.OK)
  async unregister(@Body() body: unknown) {
    if (!isObject(body)) throw badRequest();
    const token = readString(body.token);
    if (!token || !isExpoPushToken(token)) throw badRequest();
    return this.push.unregister(token);
  }
}
