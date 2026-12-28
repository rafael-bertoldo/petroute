import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ApiError,
  createDeliveryFeeTier,
  deleteDeliveryFeeTier,
  getShopSettings,
  updateDeliveryFeeTier,
  updateShopAddress,
} from '../api';
import StateMessage from '../components/StateMessage';
import { useAuth } from '../hooks/AuthProvider';
import { resolveDeliveryFee } from '../deliveryFeeResolution';
import type { DeliveryFeeTier, ShopSettings } from '../types';

type DraftTier = {
  id?: string;
  minKm: string;
  maxKm: string;
  feeAmount: string;
};

const SESSION_EXPIRED_MESSAGE = 'Sua sessão expirou. Entre novamente para continuar.';
const FORBIDDEN_MESSAGE = 'Você não tem permissão para alterar as configurações.';
const NOT_FOUND_MESSAGE = 'Item não encontrado. Atualize a página e tente novamente.';

function messageFor(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.code === 'FORBIDDEN') return FORBIDDEN_MESSAGE;
    if (error.code === 'NOT_FOUND') return NOT_FOUND_MESSAGE;
    if (error.code === 'UNAUTHORIZED') return SESSION_EXPIRED_MESSAGE;
    if (error.fields?.address) return error.fields.address;
    if (error.fields?.tiers) return error.fields.tiers;
    if (error.fields?.minKm) return error.fields.minKm;
    if (error.fields?.maxKm) return error.fields.maxKm;
    if (error.fields?.feeAmount) return error.fields.feeAmount;
    if (error.message && error.message !== fallback) return error.message;
  }
  return fallback;
}

function formatBrl(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatKm(value: number): string {
  return value.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
}

function toDraft(tier: DeliveryFeeTier): DraftTier {
  return {
    id: tier.id,
    minKm: String(tier.minKm),
    maxKm: String(tier.maxKm),
    feeAmount: String(tier.feeAmount),
  };
}

function emptyDraft(): DraftTier {
  return { minKm: '', maxKm: '', feeAmount: '' };
}

function parsePositiveNumber(value: string, allowZero = true): number | null {
  const normalized = value.trim().replace(',', '.');
  if (!normalized) return null;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return null;
  if (allowZero ? parsed < 0 : parsed <= 0) return null;
  return parsed;
}

function DeliveryFeePolicyPreview({ tiers }: { tiers: DeliveryFeeTier[] }) {
  if (tiers.length === 0) {
    return (
      <div className="settings-policy-preview" role="note">
        <p>Cadastre ao menos uma faixa para definir como a tele será resolvida por distância.</p>
      </div>
    );
  }

  const sorted = [...tiers].sort((a, b) => a.minKm - b.minKm || a.maxKm - b.maxKm);
  const lowest = sorted[0];
  const highest = sorted[sorted.length - 1];
  const belowExample = resolveDeliveryFee(Math.max(0, lowest.minKm - 0.1), sorted);
  const atHighestMax = resolveDeliveryFee(highest.maxKm, sorted);
  const aboveExample = resolveDeliveryFee(highest.maxKm + 0.1, sorted);

  return (
    <div className="settings-policy-preview" role="note">
      <h3>Como a taxa será aplicada</h3>
      <ul>
        <li>
          Menos de {formatKm(lowest.minKm)} km → {formatBrl(belowExample.feeAmount ?? lowest.feeAmount)} (faixa
          mínima)
        </li>
        <li>
          De {formatKm(lowest.minKm)} km até {formatKm(highest.maxKm)} km (inclusive no teto) → conforme a faixa
          correspondente
          {atHighestMax.feeAmount != null
            ? ` — em ${formatKm(highest.maxKm)} km: ${formatBrl(atHighestMax.feeAmount)}`
            : ''}
        </li>
        <li>
          Acima de {formatKm(highest.maxKm)} km → fora do escopo
          {aboveExample.outOfConfiguredRange ? ' (aviso para taxa manual)' : ''}
        </li>
      </ul>
    </div>
  );
}

export default function SettingsPage() {
  const { user } = useAuth();
  const [settings, setSettings] = useState<ShopSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [address, setAddress] = useState('');
  const [addressSaving, setAddressSaving] = useState(false);
  const [addressError, setAddressError] = useState<string | null>(null);
  const [addressNotice, setAddressNotice] = useState<string | null>(null);

  const [drafts, setDrafts] = useState<DraftTier[]>([]);
  const [newDraft, setNewDraft] = useState<DraftTier>(emptyDraft());
  const [tiersError, setTiersError] = useState<string | null>(null);
  const [tiersNotice, setTiersNotice] = useState<string | null>(null);
  const [busyTierId, setBusyTierId] = useState<string | null>(null);
  const [addingTier, setAddingTier] = useState(false);

  const applySettings = useCallback((next: ShopSettings) => {
    setSettings(next);
    setAddress(next.shop.address ?? '');
    setDrafts(next.deliveryFeeTiers.map(toDraft));
  }, []);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const next = await getShopSettings();
      applySettings(next);
    } catch (error) {
      setSettings(null);
      setLoadError(messageFor(error, 'Não foi possível carregar as configurações.'));
    } finally {
      setLoading(false);
    }
  }, [applySettings]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSaveAddress = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = address.trim();
    if (!trimmed) {
      setAddressError('Informe o endereço da loja.');
      setAddressNotice(null);
      return;
    }

    setAddressSaving(true);
    setAddressError(null);
    setAddressNotice(null);
    try {
      const next = await updateShopAddress(trimmed);
      applySettings(next);
      setAddressNotice(
        next.shop.latitude == null
          ? 'Endereço salvo. A geolocalização não ficou disponível agora; o endereço foi mantido.'
          : 'Endereço da loja atualizado.',
      );
    } catch (error) {
      setAddressError(messageFor(error, 'Não foi possível salvar o endereço da loja.'));
    } finally {
      setAddressSaving(false);
    }
  };

  const handleAddTier = async (event: FormEvent) => {
    event.preventDefault();
    const minKm = parsePositiveNumber(newDraft.minKm);
    const maxKm = parsePositiveNumber(newDraft.maxKm);
    const feeAmount = parsePositiveNumber(newDraft.feeAmount);

    if (minKm == null || maxKm == null || feeAmount == null) {
      setTiersError('Preencha quilometragem mínima, máxima e valor da taxa.');
      return;
    }
    if (!(maxKm > minKm)) {
      setTiersError('A quilometragem máxima deve ser maior que a mínima.');
      return;
    }

    setAddingTier(true);
    setTiersError(null);
    setTiersNotice(null);
    try {
      const created = await createDeliveryFeeTier({ minKm, maxKm, feeAmount });
      setDrafts((current) => [...current, toDraft(created)].sort((a, b) => Number(a.minKm) - Number(b.minKm)));
      setSettings((current) =>
        current
          ? {
              ...current,
              deliveryFeeTiers: [...current.deliveryFeeTiers, created].sort((a, b) => a.minKm - b.minKm),
            }
          : current,
      );
      setNewDraft(emptyDraft());
      setTiersNotice('Faixa de taxa adicionada.');
    } catch (error) {
      setTiersError(messageFor(error, 'Não foi possível adicionar a faixa de taxa.'));
    } finally {
      setAddingTier(false);
    }
  };

  const handleSaveTier = async (draft: DraftTier) => {
    if (!draft.id) return;
    const minKm = parsePositiveNumber(draft.minKm);
    const maxKm = parsePositiveNumber(draft.maxKm);
    const feeAmount = parsePositiveNumber(draft.feeAmount);
    if (minKm == null || maxKm == null || feeAmount == null) {
      setTiersError('Preencha quilometragem mínima, máxima e valor da taxa.');
      return;
    }
    if (!(maxKm > minKm)) {
      setTiersError('A quilometragem máxima deve ser maior que a mínima.');
      return;
    }

    setBusyTierId(draft.id);
    setTiersError(null);
    setTiersNotice(null);
    try {
      const updated = await updateDeliveryFeeTier(draft.id, { minKm, maxKm, feeAmount });
      setDrafts((current) =>
        current
          .map((item) => (item.id === draft.id ? toDraft(updated) : item))
          .sort((a, b) => Number(a.minKm) - Number(b.minKm)),
      );
      setSettings((current) =>
        current
          ? {
              ...current,
              deliveryFeeTiers: current.deliveryFeeTiers
                .map((item) => (item.id === updated.id ? updated : item))
                .sort((a, b) => a.minKm - b.minKm),
            }
          : current,
      );
      setTiersNotice('Faixa de taxa atualizada.');
    } catch (error) {
      setTiersError(messageFor(error, 'Não foi possível atualizar a faixa de taxa.'));
    } finally {
      setBusyTierId(null);
    }
  };

  const handleDeleteTier = async (tierId: string) => {
    setBusyTierId(tierId);
    setTiersError(null);
    setTiersNotice(null);
    try {
      await deleteDeliveryFeeTier(tierId);
      setDrafts((current) => current.filter((item) => item.id !== tierId));
      setSettings((current) =>
        current
          ? {
              ...current,
              deliveryFeeTiers: current.deliveryFeeTiers.filter((item) => item.id !== tierId),
            }
          : current,
      );
      setTiersNotice('Faixa de taxa removida.');
    } catch (error) {
      setTiersError(messageFor(error, 'Não foi possível remover a faixa de taxa.'));
    } finally {
      setBusyTierId(null);
    }
  };

  if (loading) {
    return (
      <section className="page settings-page">
        <header className="page-header">
          <h1>Configurações</h1>
          <p className="page-description">Carregando...</p>
        </header>
      </section>
    );
  }

  if (loadError || !settings) {
    return (
      <section className="page settings-page">
        <header className="page-header">
          <h1>Configurações</h1>
        </header>
        <StateMessage message={loadError ?? 'Não foi possível carregar as configurações.'} tone="error" />
        <button type="button" className="secondary-button" onClick={() => void loadSettings()}>
          Tentar novamente
        </button>
      </section>
    );
  }

  return (
    <section className="page settings-page">
      <div className="page-header-row">
        <header className="page-header">
          <h1>Configurações</h1>
          <p className="page-description">
            Loja <strong>{settings.shop.name}</strong>
          </p>
        </header>
        <div className="header-actions">
          <button type="button" className="secondary-button" onClick={() => void loadSettings()}>
            Atualizar
          </button>
        </div>
      </div>

      {user?.email ? (
        <section className="record-section settings-section settings-card settings-account-card" aria-label="Conta">
          <h2 className="settings-account-title">Conta</h2>
          <p className="settings-account-email">{user.email}</p>
        </section>
      ) : null}

      <section className="record-section settings-section settings-card" aria-labelledby="shop-address-title">
        <h2 id="shop-address-title">Endereço da loja</h2>
        <p className="settings-help">
          Usado como origem nas estimativas de distância e no retorno à loja. Sem upload de imagem nesta versão.
        </p>
        <form className="record-form settings-form" onSubmit={(event) => void handleSaveAddress(event)} noValidate>
          <div className="form-field">
            <label htmlFor="shop-address">Endereço</label>
            <input
              id="shop-address"
              name="address"
              type="text"
              maxLength={240}
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              disabled={addressSaving}
              placeholder="Ex.: Av. Dona Adda Mascarenhas de Moraes, 787, Porto Alegre - RS"
            />
          </div>
          {settings.shop.latitude != null && settings.shop.longitude != null && (
            <p className="settings-meta settings-meta--coords" role="status">
              Coordenadas: {settings.shop.latitude.toFixed(5)}, {settings.shop.longitude.toFixed(5)}
            </p>
          )}
          <button type="submit" className="primary-button" disabled={addressSaving}>
            {addressSaving ? 'Salvando...' : 'Salvar endereço'}
          </button>
        </form>
        {addressError && <StateMessage message={addressError} tone="error" />}
        {addressNotice && <p className="form-success" role="status">{addressNotice}</p>}
      </section>

      <section className="record-section settings-section settings-card" aria-labelledby="delivery-fees-title">
        <h2 id="delivery-fees-title">Taxa de entrega por quilometragem</h2>
        <details className="settings-disclosure">
          <summary>Como as faixas de tele são aplicadas</summary>
          <p className="settings-help">
            Entre faixas, o limite compartilhado é semiaberto <code>[mín, máx)</code>. Ex.: 1–10 km e 10–15 km —
            os <strong>10 km</strong> cobram a segunda faixa. O teto da <strong>última</strong> faixa é inclusivo
            (ex.: 15 km ainda entra em 10–15).
          </p>
          <ul className="settings-policy-list">
            <li>
              Abaixo da menor quilometragem cadastrada: cobra a taxa da <strong>faixa mínima</strong> (ex.: se a
              menor faixa for 5–10 km → R$ 15, entregas com menos de 5 km também saem por R$ 15).
            </li>
            <li>
              Acima do teto da última faixa (estritamente maior que o maior <code>máx</code>): fica{' '}
              <strong>fora do escopo</strong> — a recepção verá um aviso e poderá informar uma taxa
              manual/personalizada para aquela tele.
            </li>
          </ul>
          <DeliveryFeePolicyPreview tiers={settings.deliveryFeeTiers} />
        </details>

        {drafts.length === 0 ? (
          <p className="settings-empty">Nenhuma faixa cadastrada ainda.</p>
        ) : (
          <ul className="settings-tier-list">
            {drafts.map((draft) => {
              const busy = busyTierId === draft.id;
              return (
                <li key={draft.id} className="settings-tier-item">
                  <div className="settings-tier-fields">
                    <div className="form-field">
                      <label htmlFor={`tier-min-${draft.id}`}>De (km)</label>
                      <input
                        id={`tier-min-${draft.id}`}
                        type="text"
                        inputMode="decimal"
                        value={draft.minKm}
                        disabled={busy}
                        onChange={(event) =>
                          setDrafts((current) =>
                            current.map((item) =>
                              item.id === draft.id ? { ...item, minKm: event.target.value } : item,
                            ),
                          )
                        }
                      />
                    </div>
                    <div className="form-field">
                      <label htmlFor={`tier-max-${draft.id}`}>Até (km)</label>
                      <input
                        id={`tier-max-${draft.id}`}
                        type="text"
                        inputMode="decimal"
                        value={draft.maxKm}
                        disabled={busy}
                        onChange={(event) =>
                          setDrafts((current) =>
                            current.map((item) =>
                              item.id === draft.id ? { ...item, maxKm: event.target.value } : item,
                            ),
                          )
                        }
                      />
                    </div>
                    <div className="form-field">
                      <label htmlFor={`tier-fee-${draft.id}`}>Taxa (R$)</label>
                      <input
                        id={`tier-fee-${draft.id}`}
                        type="text"
                        inputMode="decimal"
                        value={draft.feeAmount}
                        disabled={busy}
                        onChange={(event) =>
                          setDrafts((current) =>
                            current.map((item) =>
                              item.id === draft.id ? { ...item, feeAmount: event.target.value } : item,
                            ),
                          )
                        }
                      />
                    </div>
                  </div>
                  <p className="settings-tier-summary">
                    {formatKm(Number(draft.minKm) || 0)}–{formatKm(Number(draft.maxKm) || 0)} km →{' '}
                    {formatBrl(Number(draft.feeAmount) || 0)}
                  </p>
                  <div className="settings-tier-actions">
                    <button
                      type="button"
                      className="primary-button"
                      disabled={busy}
                      onClick={() => void handleSaveTier(draft)}
                    >
                      {busy ? 'Salvando...' : 'Salvar faixa'}
                    </button>
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={busy}
                      onClick={() => void handleDeleteTier(draft.id!)}
                    >
                      Remover
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <form className="record-form settings-form settings-tier-create" onSubmit={(event) => void handleAddTier(event)} noValidate>
          <h3>Nova faixa</h3>
          <div className="settings-tier-fields">
            <div className="form-field">
              <label htmlFor="new-tier-min">De (km)</label>
              <input
                id="new-tier-min"
                type="text"
                inputMode="decimal"
                placeholder="1"
                value={newDraft.minKm}
                disabled={addingTier}
                onChange={(event) => setNewDraft((current) => ({ ...current, minKm: event.target.value }))}
              />
            </div>
            <div className="form-field">
              <label htmlFor="new-tier-max">Até (km)</label>
              <input
                id="new-tier-max"
                type="text"
                inputMode="decimal"
                placeholder="10"
                value={newDraft.maxKm}
                disabled={addingTier}
                onChange={(event) => setNewDraft((current) => ({ ...current, maxKm: event.target.value }))}
              />
            </div>
            <div className="form-field">
              <label htmlFor="new-tier-fee">Taxa (R$)</label>
              <input
                id="new-tier-fee"
                type="text"
                inputMode="decimal"
                placeholder="15"
                value={newDraft.feeAmount}
                disabled={addingTier}
                onChange={(event) => setNewDraft((current) => ({ ...current, feeAmount: event.target.value }))}
              />
            </div>
          </div>
          <button type="submit" className="primary-button" disabled={addingTier}>
            {addingTier ? 'Adicionando...' : 'Adicionar faixa'}
          </button>
        </form>

        {tiersError && <StateMessage message={tiersError} tone="error" />}
        {tiersNotice && <p className="form-success" role="status">{tiersNotice}</p>}
      </section>
    </section>
  );
}
