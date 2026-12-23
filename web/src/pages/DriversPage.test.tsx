// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { toDataURL } from 'qrcode';
import type { DriverDevice, DriverInvite } from '../types';

vi.mock('qrcode', () => ({
  toDataURL: vi.fn(async (value: string) => `data:image/png;base64,${encodeURIComponent(value)}`),
}));

vi.mock('../api', () => {
  class ApiError extends Error {
    readonly code: string;
    readonly fields: Record<string, string>;

    constructor(code: string, message: string, fields: Record<string, string> = {}) {
      super(message);
      this.name = 'ApiError';
      this.code = code;
      this.fields = fields;
    }
  }

  return {
    ApiError,
    createDriverInvite: vi.fn(),
    getDriverInvites: vi.fn(),
    cancelDriverInvite: vi.fn(),
    getDriverDevices: vi.fn(),
    revokeDriverDevice: vi.fn(),
  };
});

vi.mock('../realtime', () => ({
  subscribeRealtime: vi.fn(() => () => {}),
  subscribeRealtimeConnect: vi.fn(() => () => {}),
  isDuplicateEvent: vi.fn(() => false),
}));

import {
  ApiError,
  cancelDriverInvite,
  createDriverInvite,
  getDriverDevices,
  getDriverInvites,
  revokeDriverDevice,
} from '../api';
import {
  isDuplicateEvent,
  subscribeRealtime,
  subscribeRealtimeConnect,
  type RealtimeEnvelope,
} from '../realtime';
import DriversPage from './DriversPage';

const qrToDataUrl = toDataURL as unknown as Mock<(text: string, options?: { width?: number }) => Promise<string>>;

const FUTURE = '2027-12-22T12:00:00.000Z';
const PAST = '2020-01-01T00:00:00.000Z';
const SEEN = '2026-12-21T12:00:00.000Z';
const CODE = 'convite-secreto-uma-vez';
const DEEP_LINK = `petroute://invite?code=${CODE}`;
const WEB_LINK = `https://app.petroute.test/motorista?invite=${CODE}`;

function invite(patch: Partial<DriverInvite> = {}): DriverInvite {
  return {
    id: 'invite-1',
    label: 'Manhã',
    status: 'pending',
    expiresAt: FUTURE,
    usedAt: null,
    canceledAt: null,
    createdAt: '2026-12-21T10:00:00.000Z',
    ...patch,
  };
}

function device(patch: Partial<DriverDevice> = {}): DriverDevice {
  return {
    id: 'device-1',
    label: 'Celular',
    platform: 'android',
    deviceId: 'device-abc',
    lastSeenAt: SEEN,
    revokedAt: null,
    createdAt: '2026-12-21T11:00:00.000Z',
    ...patch,
  };
}

function createdResponse(code = CODE, label: string | null = 'Manhã') {
  return {
    invite: {
      id: 'invite-new',
      label,
      status: 'pending' as const,
      expiresAt: FUTURE,
      createdAt: SEEN,
    },
    code,
    deepLink: `petroute://invite?code=${encodeURIComponent(code)}`,
    webLink: `https://app.petroute.test/motorista?invite=${encodeURIComponent(code)}`,
  };
}

function section(name: string): HTMLElement {
  const heading = screen.getByRole('heading', { name });
  const region = heading.closest('section');
  if (!region) throw new Error(`Missing section ${name}`);
  return region;
}

async function expandInvites(user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  const invitesSection = section('Convites');
  const toggle = within(invitesSection).getByRole('button', { name: 'Mostrar convites' });
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(toggle.getAttribute('aria-controls')).toBe('driver-invites-list');
  await user.click(toggle);
  expect(within(invitesSection).getByRole('button', { name: 'Ocultar convites' }).getAttribute('aria-expanded')).toBe('true');
  return invitesSection;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

let writeText: ReturnType<typeof vi.fn>;

function installClipboard(impl?: () => Promise<void>): void {
  writeText = vi.fn(impl ?? (() => Promise.resolve()));
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
}

beforeEach(() => {
  writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
  vi.mocked(getDriverInvites).mockReset();
  vi.mocked(getDriverInvites).mockResolvedValue([]);
  vi.mocked(getDriverDevices).mockReset();
  vi.mocked(getDriverDevices).mockResolvedValue([]);
  vi.mocked(createDriverInvite).mockReset();
  vi.mocked(cancelDriverInvite).mockReset();
  vi.mocked(revokeDriverDevice).mockReset();
  vi.mocked(subscribeRealtime).mockReset();
  vi.mocked(subscribeRealtime).mockReturnValue(() => {});
  vi.mocked(subscribeRealtimeConnect).mockReset();
  vi.mocked(subscribeRealtimeConnect).mockReturnValue(() => {});
  vi.mocked(isDuplicateEvent).mockReset();
  vi.mocked(isDuplicateEvent).mockReturnValue(false);
  qrToDataUrl.mockReset();
  qrToDataUrl.mockResolvedValue('data:image/png;base64,qr');
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe('DriversPage', () => {
  it('shows loading and then the empty states', async () => {
    const user = userEvent.setup();
    const invites = deferred<DriverInvite[]>();
    const devices = deferred<DriverDevice[]>();
    vi.mocked(getDriverInvites).mockReturnValue(invites.promise);
    vi.mocked(getDriverDevices).mockReturnValue(devices.promise);

    render(<DriversPage />);

    expect(screen.queryByText('Carregando convites...')).toBeNull();
    expect(screen.getByRole('button', { name: 'Mostrar convites' })).toBeTruthy();
    expect(screen.getByText('Carregando aparelhos...')).toBeTruthy();

    await expandInvites(user);
    expect(screen.getByText('Carregando convites...')).toBeTruthy();

    invites.resolve([]);
    devices.resolve([]);

    expect(await screen.findByText('Nenhum convite gerado ainda.')).toBeTruthy();
    expect(screen.getByText('Nenhum aparelho vinculado ainda.')).toBeTruthy();
    expect(screen.getByText('0 convites')).toBeTruthy();
  });

  it('starts with invites collapsed and expands the loaded list', async () => {
    const user = userEvent.setup();
    vi.mocked(getDriverInvites).mockResolvedValue([invite({ label: 'Manhã' })]);

    render(<DriversPage />);

    const invitesSection = section('Convites');
    const toggle = await within(invitesSection).findByRole('button', { name: 'Mostrar convites' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-controls')).toBe('driver-invites-list');
    expect(await within(invitesSection).findByText('1 convite')).toBeTruthy();
    expect(within(invitesSection).queryByText('Manhã')).toBeNull();
    expect(within(invitesSection).queryByText('Pendente')).toBeNull();
    expect(document.getElementById('driver-invites-list')).toBeNull();

    toggle.focus();
    await user.keyboard('{Enter}');
    expect(within(invitesSection).getByRole('button', { name: 'Ocultar convites' }).getAttribute('aria-expanded')).toBe('true');
    expect(await within(invitesSection).findByText('Manhã')).toBeTruthy();
    expect(within(invitesSection).getByText('Pendente')).toBeTruthy();
    expect(document.getElementById('driver-invites-list')).toBeTruthy();

    await user.keyboard(' ');
    expect(within(invitesSection).getByRole('button', { name: 'Mostrar convites' }).getAttribute('aria-expanded')).toBe('false');
    expect(within(invitesSection).queryByText('Manhã')).toBeNull();
  });

  it('shows session and permission errors and retries a failed list', async () => {
    const user = userEvent.setup();
    vi.mocked(getDriverInvites).mockRejectedValue(new ApiError('UNAUTHORIZED', 'Não autenticado.'));
    vi.mocked(getDriverDevices).mockRejectedValueOnce(new ApiError('FORBIDDEN', 'nope'));
    vi.mocked(getDriverDevices).mockResolvedValueOnce([]);

    render(<DriversPage />);

    expect(await screen.findByText('Você não tem permissão para gerenciar motoristas.')).toBeTruthy();
    expect(screen.queryByText('Sua sessão expirou. Entre novamente para continuar.')).toBeNull();

    await expandInvites(user);
    expect(await screen.findByText('Sua sessão expirou. Entre novamente para continuar.')).toBeTruthy();

    await user.click(within(section('Aparelhos')).getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Nenhum aparelho vinculado ainda.')).toBeTruthy();
  });

  it('shows the invite code once, with QR, links and copy actions, and keeps it out of the list', async () => {
    const user = userEvent.setup();
    installClipboard();
    const consoleSpies = (['log', 'info', 'debug', 'warn', 'error'] as const).map((method) => vi.spyOn(console, method));
    vi.mocked(getDriverInvites)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ ...invite({ id: 'invite-new' }), code: CODE } as DriverInvite]);
    vi.mocked(createDriverInvite).mockResolvedValue(createdResponse());

    try {
      render(<DriversPage />);
      await screen.findByRole('button', { name: 'Mostrar convites' });
      await screen.findByText('0 convites');

      await user.type(screen.getByLabelText('Rótulo (opcional)'), '  Manhã  ');
      await user.click(screen.getByRole('button', { name: 'Gerar convite' }));

      expect(createDriverInvite).toHaveBeenCalledWith('Manhã');
      expect(await screen.findByText(CODE)).toBeTruthy();
      expect(screen.getByText(/exibidos apenas uma vez/i)).toBeTruthy();
      expect(screen.getByText(DEEP_LINK)).toBeTruthy();
      expect(screen.getByText(WEB_LINK)).toBeTruthy();
      expect(document.querySelector(`a[href*="${CODE}"]`)).toBeNull();

      await waitFor(() => {
        expect(qrToDataUrl).toHaveBeenCalledWith(DEEP_LINK, expect.objectContaining({ width: 220 }));
      });
      expect(screen.getByRole('img', { name: 'QR code do convite para o aplicativo do motorista' })).toBeTruthy();

      const invitesSection = await expandInvites(user);
      expect(await within(invitesSection).findByText('Manhã')).toBeTruthy();
      expect(invitesSection.textContent).not.toContain(CODE);
      expect(within(invitesSection).queryByText('Código')).toBeNull();

      await user.click(screen.getByRole('button', { name: 'Copiar código' }));
      expect(writeText).toHaveBeenCalledWith(CODE);
      const copied = await screen.findByText('Código do convite copiado.');
      expect(copied.textContent).not.toContain(CODE);

      await user.click(screen.getByRole('button', { name: 'Copiar link do aplicativo' }));
      expect(writeText).toHaveBeenCalledWith(DEEP_LINK);
      await user.click(screen.getByRole('button', { name: 'Copiar link web' }));
      expect(writeText).toHaveBeenCalledWith(WEB_LINK);

      for (const storage of [window.localStorage, window.sessionStorage]) {
        for (let index = 0; index < storage.length; index += 1) {
          const key = storage.key(index) ?? '';
          expect(key).not.toContain(CODE);
          expect(storage.getItem(key) ?? '').not.toContain(CODE);
        }
      }
      expect(JSON.stringify(consoleSpies.map((spy) => spy.mock.calls))).not.toContain(CODE);
    } finally {
      consoleSpies.forEach((spy) => spy.mockRestore());
    }
  });

  it('replaces the previous code when another invite is created', async () => {
    const user = userEvent.setup();
    vi.mocked(createDriverInvite)
      .mockResolvedValueOnce(createdResponse(CODE))
      .mockResolvedValueOnce(createdResponse('outro-codigo'));

    render(<DriversPage />);
    await screen.findByRole('button', { name: 'Gerar convite' });

    await user.click(screen.getByRole('button', { name: 'Gerar convite' }));
    expect(await screen.findByText(CODE)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Gerar convite' }));
    expect(await screen.findByText('outro-codigo')).toBeTruthy();
    expect(screen.queryByText(CODE)).toBeNull();
  });

  it('reports a copy failure and a QR failure without hiding the links', async () => {
    const user = userEvent.setup();
    installClipboard(() => Promise.reject(new Error('denied')));
    document.execCommand = vi.fn(() => false);
    qrToDataUrl.mockRejectedValueOnce(new Error('qr'));
    vi.mocked(createDriverInvite).mockResolvedValue(createdResponse());

    render(<DriversPage />);
    await screen.findByRole('button', { name: 'Gerar convite' });
    await user.click(screen.getByRole('button', { name: 'Gerar convite' }));

    expect(await screen.findByText('Não foi possível gerar o QR code. Use o link do aplicativo abaixo.')).toBeTruthy();
    expect(screen.getByText(DEEP_LINK)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Copiar código' }));
    expect(await screen.findByText('Não foi possível copiar o código do convite.')).toBeTruthy();
  });

  it('blocks an oversized label and shows a permission error without revealing a code', async () => {
    const user = userEvent.setup();
    vi.mocked(createDriverInvite).mockRejectedValue(new ApiError('FORBIDDEN', 'denied'));

    render(<DriversPage />);
    const input = await screen.findByLabelText('Rótulo (opcional)');
    expect((input as HTMLInputElement).maxLength).toBe(80);

    fireEvent.change(input, { target: { value: 'a'.repeat(81) } });
    await user.click(screen.getByRole('button', { name: 'Gerar convite' }));
    expect(createDriverInvite).not.toHaveBeenCalled();
    expect(screen.getByText('O rótulo pode ter no máximo 80 caracteres.')).toBeTruthy();

    fireEvent.change(input, { target: { value: 'Manhã' } });
    await user.click(screen.getByRole('button', { name: 'Gerar convite' }));
    expect(await screen.findByText('Você não tem permissão para gerenciar motoristas.')).toBeTruthy();
    expect(screen.queryByText(CODE)).toBeNull();
  });

  it('lists every invite status and cancels only a pending invite', async () => {
    const user = userEvent.setup();
    vi.mocked(getDriverInvites).mockResolvedValue([
      invite({ id: 'pending', label: 'Manhã', status: 'pending' }),
      invite({ id: 'used', label: 'Tarde', status: 'used', usedAt: SEEN }),
      invite({ id: 'expired', label: 'Noite', status: 'pending', expiresAt: PAST }),
      invite({ id: 'canceled', label: 'Folga', status: 'canceled', canceledAt: SEEN }),
    ]);
    vi.mocked(cancelDriverInvite).mockResolvedValue({
      invite: { id: 'pending', status: 'canceled', canceledAt: SEEN },
    });

    render(<DriversPage />);

    const invitesSection = await expandInvites(user);
    expect(await within(invitesSection).findByText('Pendente')).toBeTruthy();
    expect(within(invitesSection).getByText('Usado')).toBeTruthy();
    expect(within(invitesSection).getByText('Expirado')).toBeTruthy();
    expect(within(invitesSection).getByText('Cancelado')).toBeTruthy();
    expect(within(invitesSection).getAllByRole('button', { name: /Cancelar convite/ })).toHaveLength(1);

    await user.click(within(invitesSection).getByRole('button', { name: 'Cancelar convite Manhã' }));
    expect(cancelDriverInvite).toHaveBeenCalledWith('pending');
    expect(await screen.findByText('Convite cancelado.')).toBeTruthy();
    expect(within(invitesSection).queryByRole('button', { name: 'Cancelar convite Manhã' })).toBeNull();
    expect(within(invitesSection).getAllByText('Cancelado')).toHaveLength(2);
  });

  it('refreshes the list when canceling returns 404 and shows session expiry on 401', async () => {
    const user = userEvent.setup();
    vi.mocked(getDriverInvites).mockResolvedValue([invite()]);
    vi.mocked(cancelDriverInvite).mockRejectedValueOnce(new ApiError('NOT_FOUND', 'Convite não encontrado.'));

    render(<DriversPage />);
    const invitesSection = await expandInvites(user);
    await within(invitesSection).findByRole('button', { name: 'Cancelar convite Manhã' });
    await user.click(within(invitesSection).getByRole('button', { name: 'Cancelar convite Manhã' }));

    expect(await screen.findByText('Item não encontrado. A lista foi atualizada.')).toBeTruthy();
    await waitFor(() => {
      expect(getDriverInvites).toHaveBeenCalledTimes(2);
      expect((within(invitesSection).getByRole('button', { name: 'Cancelar convite Manhã' }) as HTMLButtonElement).disabled).toBe(false);
    });

    vi.mocked(cancelDriverInvite).mockRejectedValueOnce(new ApiError('UNAUTHORIZED', 'Não autenticado.'));
    await user.click(within(invitesSection).getByRole('button', { name: 'Cancelar convite Manhã' }));
    expect(await screen.findByText('Sua sessão expirou. Entre novamente para continuar.')).toBeTruthy();
    expect(getDriverInvites).toHaveBeenCalledTimes(2);
  });

  it('lists only active devices, asks before revoking, and refreshes on 404', async () => {
    const user = userEvent.setup();
    vi.mocked(getDriverDevices).mockResolvedValue([
      device(),
      device({ id: 'device-old', label: 'Antigo', revokedAt: SEEN }),
      device({ id: 'device-2', label: 'Reserva' }),
    ]);
    vi.mocked(revokeDriverDevice).mockResolvedValueOnce({
      device: device({ revokedAt: SEEN }),
    });

    render(<DriversPage />);

    expect(await screen.findByText('Celular')).toBeTruthy();
    expect(screen.getByText('Reserva')).toBeTruthy();
    expect(screen.queryByText('Antigo')).toBeNull();
    expect(screen.getAllByText('Android').length).toBeGreaterThan(0);
    expect(screen.queryByText('Revogado')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Revogar Antigo' })).toBeNull();
    expect(screen.getAllByText('Último acesso').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Revogar Celular' }));
    expect(revokeDriverDevice).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: 'Revogar o acesso de Celular?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(revokeDriverDevice).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Revogar Celular' }));
    await user.click(screen.getByRole('button', { name: 'Confirmar revogação' }));
    expect(revokeDriverDevice).toHaveBeenCalledWith('device-1');
    expect(await screen.findByText('Aparelho revogado.')).toBeTruthy();
    expect(screen.queryByText('Celular')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Revogar Celular' })).toBeNull();
    expect(screen.queryByText('Revogado')).toBeNull();
    expect(screen.getByText('Reserva')).toBeTruthy();

    vi.mocked(revokeDriverDevice).mockRejectedValueOnce(new ApiError('NOT_FOUND', 'Aparelho não encontrado.'));
    await user.click(screen.getByRole('button', { name: 'Revogar Reserva' }));
    await user.click(screen.getByRole('button', { name: 'Confirmar revogação' }));
    expect(await screen.findByText('Item não encontrado. A lista foi atualizada.')).toBeTruthy();
    await waitFor(() => expect(vi.mocked(getDriverDevices).mock.calls.length).toBeGreaterThanOrEqual(2));
  });

  it('shows the empty active-device state when the API returns only revoked devices', async () => {
    vi.mocked(getDriverDevices).mockResolvedValue([
      device({ id: 'device-old', label: 'Antigo', revokedAt: SEEN }),
      device({ id: 'device-older', label: 'Reserva antiga', revokedAt: SEEN }),
    ]);

    render(<DriversPage />);

    expect(await screen.findByText('Nenhum aparelho vinculado ainda.')).toBeTruthy();
    expect(screen.queryByText('Antigo')).toBeNull();
    expect(screen.queryByText('Reserva antiga')).toBeNull();
    expect(screen.queryByText('Revogado')).toBeNull();
    expect(screen.queryByRole('button', { name: /Revogar/ })).toBeNull();
  });

  it('shows a device without label and asks for confirmation again after a forbidden revoke', async () => {
    const user = userEvent.setup();
    vi.mocked(getDriverDevices).mockResolvedValue([
      device({ label: null, deviceId: null, platform: 'ios', lastSeenAt: null }),
    ]);
    vi.mocked(revokeDriverDevice).mockRejectedValue(new ApiError('FORBIDDEN', 'no'));

    render(<DriversPage />);

    expect(await screen.findByText('Aparelho sem rótulo')).toBeTruthy();
    expect(screen.getByText('iOS')).toBeTruthy();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Revogar Aparelho sem rótulo' }));
    await user.click(screen.getByRole('button', { name: 'Confirmar revogação' }));
    expect(await screen.findByText('Você não tem permissão para gerenciar motoristas.')).toBeTruthy();
    expect(screen.queryByText('Revogado')).toBeNull();
    expect(screen.getByRole('button', { name: 'Revogar Aparelho sem rótulo' })).toBeTruthy();
  });

  it('silently refetches invites and devices when driver.device.changed arrives', async () => {
    const handlers: Record<string, (envelope: RealtimeEnvelope) => void> = {};
    vi.mocked(subscribeRealtime).mockImplementation((event, handler) => {
      handlers[event] = handler;
      return () => {};
    });
    render(<DriversPage />);
    expect(await screen.findByText('0 convites')).toBeTruthy();
    expect(screen.queryByText('Nenhum convite gerado ainda.')).toBeNull();
    expect(screen.getByText('Nenhum aparelho vinculado ainda.')).toBeTruthy();
    expect(subscribeRealtime).toHaveBeenCalledWith('driver.device.changed', expect.any(Function));

    const refreshInvites = deferred<DriverInvite[]>();
    const refreshDevices = deferred<DriverDevice[]>();
    vi.mocked(getDriverInvites).mockReturnValueOnce(refreshInvites.promise);
    vi.mocked(getDriverDevices).mockReturnValueOnce(refreshDevices.promise);

    handlers['driver.device.changed']?.({
      event: 'driver.device.changed',
      eventId: 'evt-claimed-1',
      occurredAt: '2026-12-22T23:00:00.000Z',
      version: 1,
      payload: { reason: 'claimed', deviceId: 'device-new' },
    });

    await waitFor(() => {
      expect(getDriverInvites).toHaveBeenCalledTimes(2);
      expect(getDriverDevices).toHaveBeenCalledTimes(2);
    });
    expect(screen.queryByText('Carregando convites...')).toBeNull();
    expect(screen.queryByText('Carregando aparelhos...')).toBeNull();
    expect(screen.getByText('0 convites')).toBeTruthy();
    expect(screen.queryByText('Nenhum convite gerado ainda.')).toBeNull();

    refreshInvites.resolve([invite({ id: 'invite-used', label: 'Tarde', status: 'used', usedAt: SEEN })]);
    refreshDevices.resolve([device({ id: 'device-new', label: 'Novo celular' })]);

    expect(await screen.findByText('Novo celular')).toBeTruthy();
    expect(screen.getByText('1 convite')).toBeTruthy();
    expect(screen.queryByText('Tarde')).toBeNull();

    const user = userEvent.setup();
    await expandInvites(user);
    expect(await screen.findByText('Tarde')).toBeTruthy();
    expect(screen.getByText('Usado')).toBeTruthy();
  });

  it('ignores a duplicate driver.device.changed eventId', async () => {
    const handlers: Record<string, (envelope: RealtimeEnvelope) => void> = {};
    vi.mocked(subscribeRealtime).mockImplementation((event, handler) => {
      handlers[event] = handler;
      return () => {};
    });
    vi.mocked(isDuplicateEvent).mockImplementation((eventId) => eventId === 'dup-1');

    render(<DriversPage />);
    expect(await screen.findByText('0 convites')).toBeTruthy();
    expect(getDriverInvites).toHaveBeenCalledTimes(1);

    handlers['driver.device.changed']?.({
      event: 'driver.device.changed',
      eventId: 'dup-1',
      occurredAt: '2026-12-22T23:00:00.000Z',
      version: 1,
      payload: { reason: 'claimed', deviceId: 'device-1' },
    });
    await Promise.resolve();
    expect(getDriverInvites).toHaveBeenCalledTimes(1);
    expect(getDriverDevices).toHaveBeenCalledTimes(1);

    handlers['driver.device.changed']?.({
      event: 'driver.device.changed',
      eventId: 'new-1',
      occurredAt: '2026-12-22T23:00:00.000Z',
      version: 1,
      payload: { reason: 'revoked', deviceId: 'device-1' },
    });
    await waitFor(() => {
      expect(getDriverInvites).toHaveBeenCalledTimes(2);
      expect(getDriverDevices).toHaveBeenCalledTimes(2);
    });
  });

  it('hides the one-time invite after a silent refresh reports it as used', async () => {
    const user = userEvent.setup();
    const handlers: Record<string, (envelope: RealtimeEnvelope) => void> = {};
    vi.mocked(subscribeRealtime).mockImplementation((event, handler) => {
      handlers[event] = handler;
      return () => {};
    });
    vi.mocked(getDriverInvites)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([invite({ id: 'invite-new', label: 'Manhã' })])
      .mockResolvedValueOnce([invite({ id: 'invite-new', label: 'Manhã', status: 'used', usedAt: SEEN })]);
    vi.mocked(getDriverDevices)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([device({ id: 'device-new', label: 'Celular vinculado' })]);
    vi.mocked(createDriverInvite).mockResolvedValue(createdResponse());

    render(<DriversPage />);
    await screen.findByText('0 convites');
    await user.click(screen.getByRole('button', { name: 'Gerar convite' }));

    expect(await screen.findByText(CODE)).toBeTruthy();
    expect(screen.getByRole('img', { name: 'QR code do convite para o aplicativo do motorista' })).toBeTruthy();
    expect(screen.getByText(DEEP_LINK)).toBeTruthy();

    handlers['driver.device.changed']?.({
      event: 'driver.device.changed',
      eventId: 'evt-claimed-used',
      occurredAt: '2026-12-22T23:00:00.000Z',
      version: 1,
      payload: { reason: 'claimed', deviceId: 'device-new' },
    });

    expect(await screen.findByText('Aparelho vinculado. O convite foi usado.')).toBeTruthy();
    expect(screen.queryByText(CODE)).toBeNull();
    expect(screen.queryByRole('img', { name: 'QR code do convite para o aplicativo do motorista' })).toBeNull();
    expect(screen.queryByText(DEEP_LINK)).toBeNull();
    expect(screen.queryByText(WEB_LINK)).toBeNull();
    expect(screen.getByText('Celular vinculado')).toBeTruthy();
    expect(screen.queryByText('Carregando convites...')).toBeNull();
    expect(screen.queryByText('Carregando aparelhos...')).toBeNull();
  });

  it('silently refetches invites and devices on the fallback poll', async () => {
    vi.useFakeTimers();
    try {
      render(<DriversPage />);
      await act(async () => {
        await Promise.resolve();
      });
      expect(getDriverInvites).toHaveBeenCalledTimes(1);
      expect(getDriverDevices).toHaveBeenCalledTimes(1);
      expect(screen.getByText('0 convites')).toBeTruthy();

      vi.mocked(getDriverInvites).mockResolvedValueOnce([invite({ label: 'Via poll' })]);
      vi.mocked(getDriverDevices).mockResolvedValueOnce([device({ label: 'Aparelho poll' })]);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });

      expect(getDriverInvites).toHaveBeenCalledTimes(2);
      expect(getDriverDevices).toHaveBeenCalledTimes(2);
      expect(screen.queryByText('Carregando convites...')).toBeNull();
      expect(screen.queryByText('Carregando aparelhos...')).toBeNull();
      expect(screen.getByText('Aparelho poll')).toBeTruthy();
      expect(screen.getByText('1 convite')).toBeTruthy();
      expect(screen.queryByText('Via poll')).toBeNull();
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });

  it('keeps the last successful lists when a silent poll fails', async () => {
    vi.useFakeTimers();
    vi.mocked(getDriverInvites).mockResolvedValue([invite({ label: 'Manhã' })]);
    vi.mocked(getDriverDevices).mockResolvedValue([device({ label: 'Celular' })]);

    try {
      render(<DriversPage />);
      await act(async () => {
        await Promise.resolve();
      });
      expect(screen.getByText('Celular')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Mostrar convites' }));
      expect(screen.getByText('Manhã')).toBeTruthy();

      vi.mocked(getDriverInvites).mockRejectedValueOnce(new Error('network'));
      vi.mocked(getDriverDevices).mockRejectedValueOnce(new Error('network'));

      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });

      expect(getDriverInvites).toHaveBeenCalledTimes(2);
      expect(getDriverDevices).toHaveBeenCalledTimes(2);
      expect(screen.getByText('Manhã')).toBeTruthy();
      expect(screen.getByText('Celular')).toBeTruthy();
      expect(screen.queryByText('Não foi possível carregar os convites.')).toBeNull();
      expect(screen.queryByText('Não foi possível carregar os aparelhos.')).toBeNull();
      expect(screen.queryByText('Carregando convites...')).toBeNull();
      expect(screen.queryByText('Carregando aparelhos...')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Tentar novamente' })).toBeNull();
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });

  it('silently refetches lists after a realtime reconnect', async () => {
    let connectHandler: (() => void) | undefined;
    vi.mocked(subscribeRealtimeConnect).mockImplementation((handler) => {
      connectHandler = handler;
      return () => {};
    });
    vi.mocked(getDriverInvites)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([invite({ label: 'Reconectado' })]);
    vi.mocked(getDriverDevices)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([device({ label: 'Aparelho reconectado' })]);

    render(<DriversPage />);
    expect(await screen.findByText('0 convites')).toBeTruthy();
    expect(screen.queryByText('Nenhum convite gerado ainda.')).toBeNull();

    connectHandler?.();

    expect(await screen.findByText('Aparelho reconectado')).toBeTruthy();
    expect(screen.getByText('1 convite')).toBeTruthy();
    expect(screen.queryByText('Reconectado')).toBeNull();
    expect(screen.queryByText('Carregando convites...')).toBeNull();

    const user = userEvent.setup();
    await expandInvites(user);
    expect(await screen.findByText('Reconectado')).toBeTruthy();
    expect(getDriverInvites).toHaveBeenCalledTimes(2);
    expect(getDriverDevices).toHaveBeenCalledTimes(2);
  });
});
