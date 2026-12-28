import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { toDataURL } from 'qrcode';
import {
  ApiError,
  cancelDriverInvite,
  createDriverInvite,
  getDriverDevices,
  getDriverInvites,
  revokeDriverDevice,
} from '../api';
import StateMessage from '../components/StateMessage';
import {
  formatDateTime,
  formatDevicePlatform,
  getDriverInviteStatus,
  toPublicDriverDevice,
  toPublicDriverInvite,
} from '../driverInvites';
import {
  isDuplicateEvent,
  subscribeRealtime,
  subscribeRealtimeConnect,
} from '../realtime';
import type {
  CreateDriverInviteResponse,
  DriverDevice,
  DriverInvite,
  DriverInviteStatus,
} from '../types';

const INVITE_LABEL_MAX = 80;
const LIST_POLL_INTERVAL_MS = 5000;

const INVITE_STATUS_LABELS: Record<DriverInviteStatus, string> = {
  pending: 'Pendente',
  used: 'Usado',
  expired: 'Expirado',
  canceled: 'Cancelado',
};

const SESSION_EXPIRED_MESSAGE = 'Sua sessão expirou. Entre novamente para continuar.';
const FORBIDDEN_MESSAGE = 'Você não tem permissão para gerenciar motoristas.';
const NOT_FOUND_MESSAGE = 'Item não encontrado. Atualize a lista e tente novamente.';
const NOT_FOUND_REFRESHED_MESSAGE = 'Item não encontrado. A lista foi atualizada.';

function messageFor(error: unknown, fallback: string, notFoundMessage = NOT_FOUND_MESSAGE): string {
  if (error instanceof ApiError) {
    if (error.code === 'FORBIDDEN') return FORBIDDEN_MESSAGE;
    if (error.code === 'NOT_FOUND') return notFoundMessage;
    if (error.code === 'UNAUTHORIZED') return SESSION_EXPIRED_MESSAGE;
    if (error.message && error.message !== fallback) return error.message;
  }
  return fallback;
}

function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'NOT_FOUND';
}

function displayLabel(label: string | null | undefined, fallback: string): string {
  const trimmed = label?.trim();
  return trimmed ? trimmed : fallback;
}

function fallbackCopy(value: string): boolean {
  try {
    const textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

async function copyToClipboard(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(value);
        return true;
      } catch {
        return fallbackCopy(value);
      }
    }
    return fallbackCopy(value);
  } catch {
    return false;
  }
}

function copyNoticeFor(name: string, copied: boolean): string {
  const capitalized = name.charAt(0).toUpperCase() + name.slice(1);
  return copied ? `${capitalized} copiado.` : `Não foi possível copiar o ${name}.`;
}

function noticeForConsumedInvite(status: DriverInviteStatus): string {
  if (status === 'used') return 'Aparelho vinculado. O convite foi usado.';
  if (status === 'canceled') return 'O convite foi cancelado.';
  if (status === 'expired') return 'O convite expirou.';
  return 'O convite não está mais pendente.';
}

export default function DriversPage() {
  const [label, setLabel] = useState('');
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<CreateDriverInviteResponse | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrError, setQrError] = useState(false);
  const [copyNotice, setCopyNotice] = useState<string | null>(null);

  const [invites, setInvites] = useState<DriverInvite[] | null>(null);
  const [invitesLoading, setInvitesLoading] = useState(true);
  const [invitesError, setInvitesError] = useState<string | null>(null);
  const [devices, setDevices] = useState<DriverDevice[] | null>(null);
  const [devicesLoading, setDevicesLoading] = useState(true);
  const [devicesError, setDevicesError] = useState<string | null>(null);

  const [invitesExpanded, setInvitesExpanded] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [createNotice, setCreateNotice] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [inviteNotice, setInviteNotice] = useState<string | null>(null);
  const [inviteActionError, setInviteActionError] = useState<string | null>(null);
  const [deviceNotice, setDeviceNotice] = useState<string | null>(null);
  const [deviceActionError, setDeviceActionError] = useState<string | null>(null);
  const createdRef = useRef<CreateDriverInviteResponse | null>(null);
  createdRef.current = created;

  const clearCreatedInvite = useCallback((status: DriverInviteStatus) => {
    createdRef.current = null;
    setCreated(null);
    setCopyNotice(null);
    setCreateError(null);
    setCreateNotice(noticeForConsumedInvite(status));
  }, []);

  const syncCreatedInvite = useCallback((nextInvites: DriverInvite[]) => {
    const current = createdRef.current;
    if (!current) return;

    const listed = nextInvites.find((invite) => invite.id === current.invite.id);
    if (!listed) return;

    const status = getDriverInviteStatus(listed);
    if (status !== 'pending') clearCreatedInvite(status);
  }, [clearCreatedInvite]);

  const loadLists = useCallback(async (options?: { silent?: boolean }) => {
    const silent = options?.silent === true;
    if (!silent) {
      setInvitesLoading(true);
      setDevicesLoading(true);
      setInvitesError(null);
      setDevicesError(null);
    }

    const [inviteResult, deviceResult] = await Promise.allSettled([
      getDriverInvites(),
      getDriverDevices(),
    ]);

    if (inviteResult.status === 'fulfilled') {
      const publicInvites = inviteResult.value.map((invite) => toPublicDriverInvite(invite));
      setInvites(publicInvites);
      setInvitesError(null);
      syncCreatedInvite(publicInvites);
    } else if (!silent) {
      setInvites(null);
      setInvitesError(messageFor(inviteResult.reason, 'Não foi possível carregar os convites.'));
    }

    if (deviceResult.status === 'fulfilled') {
      setDevices(deviceResult.value.map((device) => toPublicDriverDevice(device)));
      setDevicesError(null);
    } else if (!silent) {
      setDevices(null);
      setDevicesError(messageFor(deviceResult.reason, 'Não foi possível carregar os aparelhos.'));
    }

    setInvitesLoading(false);
    setDevicesLoading(false);
  }, [syncCreatedInvite]);

  useEffect(() => {
    void loadLists();
  }, [loadLists]);

  useEffect(() => {
    const onDeviceChanged = (envelope: { eventId?: string }) => {
      if (isDuplicateEvent(envelope.eventId)) return;
      void loadLists({ silent: true });
    };
    const onReconnect = () => {
      // Cover events missed while the socket was down.
      void loadLists({ silent: true });
    };
    const unsubChanged = subscribeRealtime('driver.device.changed', onDeviceChanged);
    const unsubConnect = subscribeRealtimeConnect(onReconnect);
    return () => {
      unsubChanged();
      unsubConnect();
    };
  }, [loadLists]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      void loadLists({ silent: true });
    }, LIST_POLL_INTERVAL_MS);

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void loadLists({ silent: true });
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loadLists]);

  const deepLink = created?.deepLink ?? null;

  useEffect(() => {
    if (!deepLink) {
      setQrDataUrl(null);
      setQrError(false);
      return;
    }

    let active = true;
    setQrDataUrl(null);
    setQrError(false);

    toDataURL(deepLink, { errorCorrectionLevel: 'M', width: 220, margin: 1 })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrError(true);
      });

    return () => {
      active = false;
    };
  }, [deepLink]);

  async function handleCreate(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (creating) return;

    const normalizedLabel = label.trim();
    if (normalizedLabel.length > INVITE_LABEL_MAX) {
      setCreateError('O rótulo pode ter no máximo 80 caracteres.');
      setCreateNotice(null);
      return;
    }

    setCreating(true);
    setCreateError(null);
    setCreateNotice(null);
    createdRef.current = null;
    setCreated(null);
    setCopyNotice(null);

    try {
      const result = await createDriverInvite(normalizedLabel || undefined);
      // Shown once in this view. Do not log or store the code outside this state.
      const nextCreated = {
        invite: {
          id: result.invite.id,
          label: result.invite.label,
          status: result.invite.status,
          expiresAt: result.invite.expiresAt,
          createdAt: result.invite.createdAt,
        },
        code: result.code,
        deepLink: result.deepLink,
        webLink: result.webLink,
      };
      createdRef.current = nextCreated;
      setCreated(nextCreated);
      setLabel('');
      setCreateNotice('Convite criado. Envie o código, o QR code ou o link ao motorista agora.');
      await loadLists({ silent: true });
    } catch (error) {
      setCreateError(messageFor(error, 'Não foi possível gerar o convite.', NOT_FOUND_REFRESHED_MESSAGE));
      if (isNotFound(error)) await loadLists({ silent: true });
    } finally {
      setCreating(false);
    }
  }

  async function handleCopy(value: string, name: string): Promise<void> {
    const copied = await copyToClipboard(value);
    setCopyNotice(copyNoticeFor(name, copied));
  }

  async function handleCancelInvite(invite: DriverInvite): Promise<void> {
    if (busyAction || getDriverInviteStatus(invite) !== 'pending') return;

    setBusyAction(`invite:${invite.id}`);
    setInviteActionError(null);
    setInviteNotice(null);

    try {
      const result = await cancelDriverInvite(invite.id);
      setInvites((current) =>
        current?.map((item) =>
          item.id === result.invite.id
            ? toPublicDriverInvite({ ...item, ...result.invite })
            : item,
        ) ?? current,
      );
      setInviteNotice('Convite cancelado.');
      if (createdRef.current?.invite.id === invite.id) {
        clearCreatedInvite('canceled');
      }
    } catch (error) {
      setInviteActionError(messageFor(error, 'Não foi possível cancelar o convite.', NOT_FOUND_REFRESHED_MESSAGE));
      if (isNotFound(error)) await loadLists({ silent: true });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRevokeDevice(device: DriverDevice): Promise<void> {
    if (busyAction) return;

    const alreadyRevoked = Boolean(device.revokedAt);
    setBusyAction(`device:${device.id}`);
    setDeviceActionError(null);
    setDeviceNotice(null);

    try {
      const result = await revokeDriverDevice(device.id);
      const revoked = toPublicDriverDevice(result.device);
      setDevices((current) =>
        current?.map((item) => (item.id === revoked.id ? revoked : item)) ?? current,
      );
      setDeviceNotice(alreadyRevoked ? 'Aparelho já estava revogado.' : 'Aparelho revogado.');
    } catch (error) {
      setDeviceActionError(messageFor(error, 'Não foi possível revogar o aparelho.', NOT_FOUND_REFRESHED_MESSAGE));
      if (isNotFound(error)) await loadLists({ silent: true });
    } finally {
      setBusyAction(null);
      setConfirmRevokeId(null);
    }
  }

  const invitesLoaded = invites !== null && !invitesError;
  const activeDevices = devices?.filter((device) => device.revokedAt == null) ?? null;

  return (
    <section className="page drivers-page">
      <div className="page-header-row">
        <header className="page-header">
          <p className="page-kicker">Frota</p>
          <h1>Motoristas</h1>
          <p className="page-description">Convites e aparelhos do aplicativo do motorista.</p>
        </header>
        <div className="header-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={() => void loadLists()}
            disabled={invitesLoading || devicesLoading}
          >
            Atualizar listas
          </button>
        </div>
      </div>

      <section className="record-section drivers-section" aria-labelledby="driver-invite-create-title">
        <h2 id="driver-invite-create-title">Gerar convite</h2>
        <form
          className="record-form driver-invite-form"
          onSubmit={(event) => void handleCreate(event)}
          noValidate
          aria-busy={creating}
        >
          <div className="form-field">
            <label htmlFor="driver-invite-label">Rótulo (opcional)</label>
            <input
              id="driver-invite-label"
              name="label"
              type="text"
              maxLength={INVITE_LABEL_MAX}
              placeholder="Ex.: Motorista da manhã"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              disabled={creating}
            />
          </div>
          <button type="submit" className="primary-button" disabled={creating}>
            {creating ? 'Gerando convite...' : 'Gerar convite'}
          </button>
        </form>

        {createError && <StateMessage message={createError} tone="error" />}
        {createNotice && <p className="form-success" role="status">{createNotice}</p>}

        {created && (
          <div className="driver-invite-result" aria-live="polite">
            <p className="driver-invite-warning" role="note">
              Este código e estes links são exibidos apenas uma vez. Copie e envie ao motorista agora.
            </p>
            <div className="driver-invite-result-grid">
              <div className="driver-qr">
                <h3>QR code do convite</h3>
                {qrDataUrl ? (
                  <img
                    className="driver-qr-image"
                    src={qrDataUrl}
                    alt="QR code do convite para o aplicativo do motorista"
                  />
                ) : qrError ? (
                  <StateMessage
                    message="Não foi possível gerar o QR code. Use o link do aplicativo abaixo."
                    tone="error"
                  />
                ) : (
                  <p className="driver-qr-placeholder">Carregando QR code...</p>
                )}
              </div>
              <dl className="driver-invite-details">
                <dt>Código</dt>
                <dd className="driver-link-value">{created.code}</dd>
                <dt>Rótulo</dt>
                <dd>{displayLabel(created.invite.label, 'Sem rótulo')}</dd>
                <dt>Expira em</dt>
                <dd>{formatDateTime(created.invite.expiresAt)}</dd>
                <dt>Link do aplicativo</dt>
                <dd className="driver-link-value">{created.deepLink}</dd>
                <dt>Link web</dt>
                <dd className="driver-link-value">{created.webLink}</dd>
              </dl>
            </div>
            <div className="driver-copy-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={() => void handleCopy(created.code, 'código do convite')}
              >
                Copiar código
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => void handleCopy(created.deepLink, 'link do aplicativo')}
              >
                Copiar link do aplicativo
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => void handleCopy(created.webLink, 'link web')}
              >
                Copiar link web
              </button>
              {copyNotice && <p className="form-success" role="status">{copyNotice}</p>}
            </div>
          </div>
        )}
      </section>

      <section className="record-section drivers-section" aria-labelledby="driver-invites-title">
        <div className="drivers-section-header">
          <div className="drivers-section-heading">
            <h2 id="driver-invites-title">Convites</h2>
            {invitesLoaded && invites && (
              <span className="drivers-invite-count">
                {invites.length} {invites.length === 1 ? 'convite' : 'convites'}
              </span>
            )}
          </div>
          <div className="drivers-section-actions">
            <button
              type="button"
              className="secondary-button"
              aria-expanded={invitesExpanded}
              aria-controls="driver-invites-list"
              onClick={() => setInvitesExpanded((current) => !current)}
            >
              {invitesExpanded ? 'Ocultar convites' : 'Mostrar convites'}
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={() => void loadLists()}
              disabled={invitesLoading}
            >
              Atualizar convites
            </button>
          </div>
        </div>

        {invitesExpanded && (
          <div id="driver-invites-list">
            {inviteActionError && <StateMessage message={inviteActionError} tone="error" />}
            {inviteNotice && <p className="form-success" role="status">{inviteNotice}</p>}

            {invitesLoading && <StateMessage message="Carregando convites..." />}

            {!invitesLoading && invitesError && (
              <StateMessage
                message={invitesError}
                tone="error"
                action={{ label: 'Tentar novamente', onClick: () => void loadLists() }}
              />
            )}

            {!invitesLoading && !invitesError && invites?.length === 0 && (
              <StateMessage message="Nenhum convite gerado ainda." />
            )}

            {!invitesLoading && !invitesError && invites && invites.length > 0 && (
              <ul className="drivers-list" aria-busy={busyAction !== null}>
                {invites.map((invite) => {
                  const status = getDriverInviteStatus(invite);
                  const name = displayLabel(invite.label, 'Convite sem rótulo');
                  return (
                    <li key={invite.id} className="drivers-list-item">
                      <div className="drivers-list-main">
                        <strong>{name}</strong>
                        <span className={`drivers-status drivers-status-${status}`}>
                          {INVITE_STATUS_LABELS[status]}
                        </span>
                      </div>
                      <dl className="drivers-meta">
                        <dt>ID</dt>
                        <dd className="driver-id-value">{invite.id}</dd>
                        <dt>Expira em</dt>
                        <dd>{formatDateTime(invite.expiresAt)}</dd>
                        <dt>Usado em</dt>
                        <dd>{formatDateTime(invite.usedAt)}</dd>
                        <dt>Cancelado em</dt>
                        <dd>{formatDateTime(invite.canceledAt)}</dd>
                        <dt>Criado em</dt>
                        <dd>{formatDateTime(invite.createdAt)}</dd>
                      </dl>
                      {status === 'pending' && (
                        <button
                          type="button"
                          className="secondary-button"
                          aria-label={`Cancelar convite ${name}`}
                          onClick={() => void handleCancelInvite(invite)}
                          disabled={busyAction !== null}
                        >
                          Cancelar convite
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </section>

      <section className="record-section drivers-section" aria-labelledby="driver-devices-title">
        <div className="drivers-section-header">
          <h2 id="driver-devices-title">Aparelhos</h2>
          <button
            type="button"
            className="secondary-button"
            onClick={() => void loadLists()}
            disabled={devicesLoading}
          >
            Atualizar aparelhos
          </button>
        </div>

        {deviceActionError && <StateMessage message={deviceActionError} tone="error" />}
        {deviceNotice && <p className="form-success" role="status">{deviceNotice}</p>}

        {devicesLoading && <StateMessage message="Carregando aparelhos..." />}

        {!devicesLoading && devicesError && (
          <StateMessage
            message={devicesError}
            tone="error"
            action={{ label: 'Tentar novamente', onClick: () => void loadLists() }}
          />
        )}

        {!devicesLoading && !devicesError && activeDevices?.length === 0 && (
          <StateMessage message="Nenhum aparelho vinculado ainda." />
        )}

        {!devicesLoading && !devicesError && activeDevices && activeDevices.length > 0 && (
          <ul className="drivers-list" aria-busy={busyAction !== null}>
            {activeDevices.map((device) => {
              const name = displayLabel(device.label, 'Aparelho sem rótulo');
              const confirming = confirmRevokeId === device.id;
              return (
                <li key={device.id} className="drivers-list-item">
                  <div className="drivers-list-main">
                    <strong>{name}</strong>
                    <span className="drivers-device-platform">{formatDevicePlatform(device.platform)}</span>
                  </div>
                  <dl className="drivers-meta">
                    <dt>ID do aparelho</dt>
                    <dd className="driver-id-value">{device.deviceId || '—'}</dd>
                    <dt>Último acesso</dt>
                    <dd>{formatDateTime(device.lastSeenAt)}</dd>
                    <dt>Vinculado em</dt>
                    <dd>{formatDateTime(device.createdAt)}</dd>
                  </dl>
                  {confirming ? (
                    <div
                      className="delete-confirmation"
                      role="dialog"
                      aria-modal="false"
                      aria-labelledby={`revoke-confirm-title-${device.id}`}
                    >
                      <p id={`revoke-confirm-title-${device.id}`}>
                        Revogar o acesso de {name}?
                      </p>
                      <div className="delete-confirmation-actions">
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => setConfirmRevokeId(null)}
                          disabled={busyAction !== null}
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          className="danger-button"
                          onClick={() => void handleRevokeDevice(device)}
                          disabled={busyAction !== null}
                          aria-busy={busyAction === `device:${device.id}`}
                        >
                          {busyAction === `device:${device.id}` ? 'Revogando...' : 'Confirmar revogação'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="danger-button"
                      aria-haspopup="dialog"
                      aria-expanded="false"
                      aria-label={`Revogar ${name}`}
                      onClick={() => {
                        setConfirmRevokeId(device.id);
                        setDeviceActionError(null);
                        setDeviceNotice(null);
                      }}
                      disabled={busyAction !== null}
                    >
                      Revogar
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </section>
  );
}
