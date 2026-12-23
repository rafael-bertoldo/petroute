import { describe, expect, it } from 'vitest';
import {
  formatDateTime,
  formatDevicePlatform,
  getDriverInviteStatus,
  toPublicDriverDevice,
  toPublicDriverInvite,
} from './driverInvites';
import type { DriverDevice, DriverInvite } from './types';

const NOW = new Date('2026-12-21T12:00:00.000Z').getTime();

function invite(patch: Partial<DriverInvite> = {}): DriverInvite {
  return {
    id: 'invite-1',
    label: 'Manhã',
    status: 'pending',
    expiresAt: '2026-12-22T12:00:00.000Z',
    usedAt: null,
    canceledAt: null,
    createdAt: '2026-12-21T10:00:00.000Z',
    ...patch,
  };
}

describe('AUTH-03 invite status derivation', () => {
  it('keeps a pending invite before expiry', () => {
    expect(getDriverInviteStatus(invite(), NOW)).toBe('pending');
  });

  it('derives expired from expiresAt when the API still reports pending', () => {
    expect(getDriverInviteStatus(invite({ expiresAt: '2026-12-21T11:59:59.000Z' }), NOW)).toBe('expired');
    expect(getDriverInviteStatus(invite({ expiresAt: '2026-12-21T12:00:00.000Z' }), NOW)).toBe('expired');
  });

  it('derives used and canceled from timestamps', () => {
    expect(getDriverInviteStatus(invite({ usedAt: '2026-12-21T11:00:00.000Z' }), NOW)).toBe('used');
    expect(getDriverInviteStatus(invite({ canceledAt: '2026-12-21T11:00:00.000Z' }), NOW)).toBe('canceled');
  });

  it('honors explicit backend statuses even without timestamps', () => {
    expect(getDriverInviteStatus(invite({ status: 'used' }), NOW)).toBe('used');
    expect(getDriverInviteStatus(invite({ status: 'expired' }), NOW)).toBe('expired');
    expect(getDriverInviteStatus(invite({ status: 'canceled' }), NOW)).toBe('canceled');
  });

  it('does not treat an invalid expiry as expired', () => {
    expect(getDriverInviteStatus(invite({ expiresAt: 'not-a-date' }), NOW)).toBe('pending');
  });
});

describe('AUTH-03 public projections', () => {
  it('drops invite codes and device token material', () => {
    const inviteWithSecret = toPublicDriverInvite({
      ...invite(),
      code: 'segredo-do-convite',
      codeHash: 'hash',
    } as DriverInvite);
    expect(inviteWithSecret).toEqual(invite());
    expect(inviteWithSecret).not.toHaveProperty('code');
    expect(inviteWithSecret).not.toHaveProperty('codeHash');
    expect(JSON.stringify(inviteWithSecret)).not.toContain('segredo-do-convite');

    const source: DriverDevice = {
      id: 'device-1',
      label: null,
      platform: 'ios',
      deviceId: null,
      lastSeenAt: null,
      revokedAt: null,
      createdAt: '2026-12-21T11:00:00.000Z',
    };
    const device = toPublicDriverDevice({ ...source, tokenHash: 'tok' } as DriverDevice);
    expect(device).toEqual(source);
    expect(device).not.toHaveProperty('tokenHash');
  });

  it('labels known device platforms', () => {
    expect(formatDevicePlatform('android')).toBe('Android');
    expect(formatDevicePlatform('ios')).toBe('iOS');
    expect(formatDevicePlatform('web')).toBe('web');
  });
});

describe('AUTH-03 date formatting', () => {
  it('uses a dash for empty timestamps and keeps invalid values readable', () => {
    expect(formatDateTime(null)).toBe('—');
    expect(formatDateTime('not-a-date')).toBe('not-a-date');
  });
});
