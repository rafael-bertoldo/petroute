import { createHash } from 'node:crypto';
import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import type { DevicePlatform, Invite } from '@prisma/client';
import { badRequest } from '../common/errors';
import { PrismaService } from '../prisma/prisma.service';
import { generateOpaqueToken, hashOpaqueToken } from '../auth/driver-token';
import { RealtimeService } from '../realtime/realtime.service';
import type { DriverDeviceChangedPayload } from '../realtime/realtime.types';

export type InviteStatus = 'pending' | 'used' | 'canceled' | 'expired';

type PublicInvite = {
  id: string;
  label: string | null;
  status: InviteStatus;
  expiresAt: string;
  usedAt: string | null;
  canceledAt: string | null;
  createdAt: string;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalidInvite(): never {
  throw new HttpException(
    { error: { code: 'DRIVER_INVITE_INVALID', message: 'Convite inválido ou expirado.' } },
    HttpStatus.UNAUTHORIZED,
  );
}

function notFoundInvite(): never {
  throw new HttpException({ error: { code: 'NOT_FOUND', message: 'Convite não encontrado.' } }, HttpStatus.NOT_FOUND);
}

function notFoundDevice(): never {
  throw new HttpException({ error: { code: 'NOT_FOUND', message: 'Aparelho não encontrado.' } }, HttpStatus.NOT_FOUND);
}

function readOptionalLabel(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > 80) return undefined;
  return trimmed;
}

function readInviteTtlHours(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.DRIVER_INVITE_TTL_HOURS;
  if (raw === undefined || raw.trim() === '') return 24;
  const n = Number(raw);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n <= 0) return 24;
  return n;
}

function buildLinks(code: string, env: NodeJS.ProcessEnv = process.env): { deepLink: string; webLink: string } {
  const deepLink = `petroute://invite?code=${encodeURIComponent(code)}`;
  const base = (env.WEB_PUBLIC_URL ?? '').trim().replace(/\/+$/, '');
  const webPath = `/motorista?invite=${encodeURIComponent(code)}`;
  return { deepLink, webLink: base ? `${base}${webPath}` : webPath };
}

function inviteStatus(invite: Pick<Invite, 'usedAt' | 'canceledAt' | 'expiresAt'>, now: Date): InviteStatus {
  if (invite.usedAt) return 'used';
  if (invite.canceledAt) return 'canceled';
  if (invite.expiresAt <= now) return 'expired';
  return 'pending';
}

function toPublicInvite(invite: Invite, now: Date): PublicInvite {
  return {
    id: invite.id,
    label: invite.label ?? null,
    status: inviteStatus(invite, now),
    expiresAt: invite.expiresAt.toISOString(),
    usedAt: invite.usedAt ? invite.usedAt.toISOString() : null,
    canceledAt: invite.canceledAt ? invite.canceledAt.toISOString() : null,
    createdAt: invite.createdAt.toISOString(),
  };
}

@Injectable()
export class DriverInvitesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  private publishDeviceChanged(shopId: string, payload: DriverDeviceChangedPayload) {
    this.realtime.emitToRole('reception', 'driver.device.changed', payload, shopId);
  }

  validateCreateBody(body: unknown): { label?: string | null } {
    if (body === undefined || body === null) return {};
    if (!isObject(body)) badRequest();
    const allowed = new Set(['label']);
    for (const key of Object.keys(body)) {
      if (!allowed.has(key)) badRequest();
    }
    if (Object.prototype.hasOwnProperty.call(body, 'label')) {
      const raw = (body as Record<string, unknown>).label;
      if (raw !== undefined && raw !== null && typeof raw !== 'string') badRequest();
      if (typeof raw === 'string' && raw.trim().length > 80) badRequest();
      const label = readOptionalLabel(raw);
      if (raw !== undefined && label === undefined && raw !== null) badRequest();
      return { label: label ?? null };
    }
    return {};
  }

  async createInvite(shopId: string, createdByUserId: string, body: unknown) {
    const input = this.validateCreateBody(body);
    const code = generateOpaqueToken();
    const codeHash = hashOpaqueToken(code);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + readInviteTtlHours() * 60 * 60 * 1000);
    const invite = await this.prisma.invite.create({
      data: {
        shopId,
        codeHash,
        label: input.label ?? null,
        expiresAt,
        createdByUserId,
      },
    });
    const links = buildLinks(code);
    return {
      invite: {
        id: invite.id,
        label: invite.label ?? null,
        expiresAt: invite.expiresAt.toISOString(),
        status: 'pending' as const,
        createdAt: invite.createdAt.toISOString(),
      },
      code,
      deepLink: links.deepLink,
      webLink: links.webLink,
    };
  }

  async listInvites(shopId: string) {
    const now = new Date();
    const invites = await this.prisma.invite.findMany({
      where: { shopId },
      orderBy: { createdAt: 'desc' },
    });
    return { invites: invites.map((invite) => toPublicInvite(invite, now)) };
  }

  async cancelInvite(shopId: string, inviteId: string) {
    const now = new Date();
    const existing = await this.prisma.invite.findFirst({ where: { id: inviteId, shopId } });
    if (!existing) notFoundInvite();
    const status = inviteStatus(existing, now);
    if (status !== 'pending') {
      return {
        invite: {
          id: existing.id,
          status,
          canceledAt: existing.canceledAt ? existing.canceledAt.toISOString() : null,
        },
      };
    }
    const updated = await this.prisma.invite.update({
      where: { id: existing.id },
      data: { canceledAt: now },
    });
    return {
      invite: {
        id: updated.id,
        status: 'canceled' as const,
        canceledAt: (updated.canceledAt ?? now).toISOString(),
      },
    };
  }

  validateClaimBody(body: unknown): { code: string; platform: DevicePlatform; deviceId: string; deviceLabel: string | null } {
    if (!isObject(body)) badRequest();
    const allowed = new Set(['code', 'platform', 'deviceId', 'deviceLabel']);
    for (const key of Object.keys(body)) {
      if (!allowed.has(key)) badRequest();
    }
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    const platform = body.platform;
    const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
    const rawLabel = body.deviceLabel;
    let deviceLabel: string | null = null;
    if (rawLabel !== undefined) {
      if (rawLabel === null) deviceLabel = null;
      else if (typeof rawLabel === 'string') {
        const trimmed = rawLabel.trim();
        if (trimmed.length > 120) badRequest();
        deviceLabel = trimmed || null;
      } else badRequest();
    }

    if (!code || (platform !== 'android' && platform !== 'ios') || !deviceId || deviceId.length > 200) {
      badRequest();
    }
    return { code, platform, deviceId, deviceLabel };
  }

  async claim(body: unknown) {
    const input = this.validateClaimBody(body);
    const now = new Date();
    const codeHash = hashOpaqueToken(input.code);

    const result = await this.prisma.$transaction(async (tx) => {
      const invite = await tx.invite.findUnique({ where: { codeHash } });
      if (!invite) return null;
      if (invite.usedAt || invite.canceledAt || invite.expiresAt <= now) return null;

      const consumed = await tx.invite.updateMany({
        where: { id: invite.id, usedAt: null, canceledAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (consumed.count !== 1) return null;

      const token = generateOpaqueToken();
      const tokenHash = hashOpaqueToken(token);
      const device = await tx.driverDevice.create({
        data: {
          shopId: invite.shopId,
          label: input.deviceLabel ?? invite.label ?? null,
          tokenHash,
          platform: input.platform,
          deviceId: input.deviceId,
          lastSeenAt: now,
        },
        select: { id: true, shopId: true, label: true, platform: true, deviceId: true, createdAt: true },
      });
      return { token, device };
    });

    if (!result) invalidInvite();
    this.publishDeviceChanged(result.device.shopId, { reason: 'claimed', deviceId: result.device.id });
    return {
      token: result.token,
      device: {
        id: result.device.id,
        shopId: result.device.shopId,
        label: result.device.label ?? null,
        platform: result.device.platform,
        deviceId: result.device.deviceId ?? input.deviceId,
        createdAt: result.device.createdAt.toISOString(),
      },
    };
  }

  async listDevices(shopId: string) {
    const devices = await this.prisma.driverDevice.findMany({
      where: { shopId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, label: true, platform: true, deviceId: true, lastSeenAt: true, revokedAt: true, createdAt: true },
    });
    return {
      devices: devices.map((d) => ({
        id: d.id,
        label: d.label ?? null,
        platform: d.platform,
        deviceId: d.deviceId ?? null,
        lastSeenAt: d.lastSeenAt ? d.lastSeenAt.toISOString() : null,
        revokedAt: d.revokedAt ? d.revokedAt.toISOString() : null,
        createdAt: d.createdAt.toISOString(),
      })),
    };
  }

  async revokeDevice(shopId: string, deviceId: string) {
    const existing = await this.prisma.driverDevice.findFirst({
      where: { id: deviceId, shopId },
      select: { id: true, shopId: true, label: true, platform: true, deviceId: true, lastSeenAt: true, revokedAt: true, createdAt: true },
    });
    if (!existing) notFoundDevice();

    const now = new Date();
    if (existing.revokedAt) {
      return {
        device: {
          id: existing.id,
          label: existing.label ?? null,
          platform: existing.platform,
          deviceId: existing.deviceId ?? null,
          lastSeenAt: existing.lastSeenAt ? existing.lastSeenAt.toISOString() : null,
          revokedAt: existing.revokedAt.toISOString(),
          createdAt: existing.createdAt.toISOString(),
        },
      };
    }

    const revoked = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.driverDevice.update({
        where: { id: existing.id },
        data: { revokedAt: now },
        select: { id: true, label: true, platform: true, deviceId: true, lastSeenAt: true, revokedAt: true, createdAt: true },
      });
      if (existing.deviceId) {
        await tx.pushDevice.deleteMany({ where: { shopId: existing.shopId, deviceId: existing.deviceId } });
      }
      return updated;
    });

    this.publishDeviceChanged(existing.shopId, { reason: 'revoked', deviceId: revoked.id });
    this.realtime.disconnectDriverDevice(revoked.id);

    return {
      device: {
        id: revoked.id,
        label: revoked.label ?? null,
        platform: revoked.platform,
        deviceId: revoked.deviceId ?? null,
        lastSeenAt: revoked.lastSeenAt ? revoked.lastSeenAt.toISOString() : null,
        revokedAt: revoked.revokedAt ? revoked.revokedAt.toISOString() : null,
        createdAt: revoked.createdAt.toISOString(),
      },
    };
  }
}
