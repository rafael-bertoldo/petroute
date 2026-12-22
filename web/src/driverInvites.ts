import type { DriverDevice, DriverInvite, DriverInviteStatus } from './types';

/**
 * The API stores the status, but timestamps and expiry are the source of truth
 * for what the reception sees.
 */
export function getDriverInviteStatus(
  invite: Pick<DriverInvite, 'status' | 'expiresAt' | 'usedAt' | 'canceledAt'>,
  now: number = Date.now(),
): DriverInviteStatus {
  if (invite.status === 'canceled' || invite.canceledAt) return 'canceled';
  if (invite.status === 'used' || invite.usedAt) return 'used';
  if (invite.status === 'expired') return 'expired';

  const expiresAt = new Date(invite.expiresAt).getTime();
  if (Number.isFinite(expiresAt) && expiresAt <= now) return 'expired';

  return 'pending';
}

/** Keeps only the fields the reception may render again after the first response. */
export function toPublicDriverInvite(invite: DriverInvite): DriverInvite {
  return {
    id: invite.id,
    label: invite.label,
    status: invite.status,
    expiresAt: invite.expiresAt,
    usedAt: invite.usedAt,
    canceledAt: invite.canceledAt,
    createdAt: invite.createdAt,
  };
}

/** Drops token material if a payload includes more than the public device fields. */
export function toPublicDriverDevice(device: DriverDevice): DriverDevice {
  return {
    id: device.id,
    label: device.label,
    platform: device.platform,
    deviceId: device.deviceId,
    lastSeenAt: device.lastSeenAt,
    revokedAt: device.revokedAt,
    createdAt: device.createdAt,
  };
}

export function formatDevicePlatform(platform: string): string {
  if (platform === 'android') return 'Android';
  if (platform === 'ios') return 'iOS';
  return platform;
}

export function formatDateTime(value: string | null): string {
  if (!value) return '—';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date);
}
