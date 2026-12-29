// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatPickupDate, getTodayIsoDate } from './date';
import type { AppState, PetRecord } from './types';

const getStateMock = vi.hoisted(() => vi.fn());
const createRecordMock = vi.hoisted(() => vi.fn());
const suggestDeliveryFeeMock = vi.hoisted(() => vi.fn());
const notifyReturnReadyMock = vi.hoisted(() => vi.fn());
const getDashboardMetricsMock = vi.hoisted(() => vi.fn());
const authSessionMock = vi.hoisted(() => ({
  refreshSession: vi.fn(),
  login: vi.fn(),
  signup: vi.fn(),
  fetchSignupAvailability: vi.fn(async () => false),
  logoutSession: vi.fn(),
  getAccessToken: vi.fn(),
  setAccessToken: vi.fn(),
  clearAccessToken: vi.fn(),
  onUnauthorized: vi.fn(() => () => {}),
  notifyUnauthorized: vi.fn(),
  refreshAccessTokenOnce: vi.fn(),
  getApiUrl: vi.fn(() => '/api'),
  AuthApiError: class AuthApiError extends Error {
    code: string;
    status: number;
    constructor(code: string, message: string, status: number) {
      super(message);
      this.code = code;
      this.status = status;
    }
  },
}));
const getDriverLocationMock = vi.hoisted(() => vi.fn());
vi.mock('./api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api')>();
  return {
    ...actual,
    getState: getStateMock,
    createRecord: createRecordMock,
    suggestDeliveryFee: suggestDeliveryFeeMock,
    getDriverLocation: getDriverLocationMock,
    notifyReturnReady: notifyReturnReadyMock,
    getDashboardMetrics: getDashboardMetricsMock,
  };
});
vi.mock('./components/DriverMap', () => ({
  default: () => <div>Mapa do motorista</div>,
}));
vi.mock('./authSession', () => authSessionMock);
vi.mock('./realtime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./realtime')>();
  return {
    ...actual,
    setRealtimeAuthTokenGetter: vi.fn(),
    connectRealtime: vi.fn(),
    disconnectRealtime: vi.fn(),
    syncRealtimeAuth: vi.fn(),
    subscribeRealtime: vi.fn(() => () => {}),
    subscribeRealtimeStatus: vi.fn((cb: (s: string) => void) => { cb('disconnected'); return () => {}; }),
    subscribeRealtimeConnect: vi.fn(() => () => {}),
    getRealtimeStatus: vi.fn(() => 'disconnected'),
    isDuplicateEvent: vi.fn(() => false),
  };
});

import App from './App';
import * as authSession from './authSession';
import * as realtime from './realtime';

const emptyState: AppState = { items: [], returningToStore: false };

function navLink(name: string) {
  const nav = screen.getByRole('navigation', { name: 'Navegação principal' });
  return within(nav).getByRole('link', { name });
}

function formatTodayButtonLabel(): string {
  const [year, month, day] = getTodayIsoDate().split('-').map(Number);
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(new Date(year, month - 1, day));
}

const record: PetRecord = {
  id: 'record-1',
  tutor: 'Ana',
  address: 'Rua das Flores, 10',
  cep: null,
  pets: ['Rex'],
  pickupDate: '2026-12-09',
  pickupTime: '14:30',
  observations: null,
  paid: true,
  paymentStatus: 'pago',
  outstandingAmount: null,
  createdAt: '2026-12-09T12:00:00.000Z',
  pickupStatus: 'pendente',
  returnStatus: 'pendente',
  completed: false,
  latitude: -30.0,
  longitude: -51.2,
  geocodedAt: '2026-12-09T12:00:00.000Z',
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const todayRecord: PetRecord = {
  ...record,
  id: 'record-today',
  pickupDate: getTodayIsoDate(),
};

const mockUser = { id: 'u1', email: 'recepcao@petroute.test', role: 'reception' as const, shopId: 's1' };

beforeEach(() => {
  window.history.replaceState({}, '', '/');
  window.localStorage.clear();
  getStateMock.mockReset();
  getStateMock.mockResolvedValue(emptyState);
  createRecordMock.mockReset();
  createRecordMock.mockResolvedValue(record);
  suggestDeliveryFeeMock.mockReset();
  suggestDeliveryFeeMock.mockResolvedValue({
    address: 'Rua das Flores, 10',
    estimatedDistanceKm: null,
    estimatedRoundTripDistanceKm: null,
    hasDeliveryFeeTiers: false,
    feeAmount: null,
    status: 'no_tiers',
    outOfConfiguredRange: false,
    lowestMinKm: null,
    highestMaxKm: null,
    createOmitsFeeUsesSuggestion: true,
  });
  notifyReturnReadyMock.mockReset();
  notifyReturnReadyMock.mockResolvedValue(undefined);
  getDriverLocationMock.mockReset();
  getDriverLocationMock.mockResolvedValue({ tracking: false, location: null });
  getDashboardMetricsMock.mockReset();
  getDashboardMetricsMock.mockResolvedValue({
    timeZone: 'America/Sao_Paulo',
    weekDefinition: 'monday_sunday',
    today: getTodayIsoDate(),
    weekStart: getTodayIsoDate(),
    weekEnd: getTodayIsoDate(),
    hasDeliveryFeeTiers: false,
    kmBasis: 'estimated_round_trip',
    feeDistanceBasis: 'estimated_one_way',
    todayTotals: {
      petsCount: 0,
      kmDriven: 0,
      deliveryFeesTotal: 0,
      petsMissingDistance: 0,
      petsOutOfFeeRange: 0,
      petsUnresolvedFee: 0,
    },
    weekTotals: {
      petsCount: 0,
      kmDriven: 0,
      deliveryFeesTotal: 0,
      petsMissingDistance: 0,
      petsOutOfFeeRange: 0,
      petsUnresolvedFee: 0,
    },
    daily: Array.from({ length: 7 }, (_, index) => ({
      date: getTodayIsoDate(),
      weekdayLabel: ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'][index],
      isToday: index === 0,
      petsCount: 0,
      kmDriven: 0,
      deliveryFeesTotal: 0,
      petsMissingDistance: 0,
      petsOutOfFeeRange: 0,
      petsUnresolvedFee: 0,
    })),
  });

  vi.mocked(authSession.refreshSession).mockReset();
  vi.mocked(authSession.refreshSession).mockResolvedValue({ accessToken: 'token-1', user: mockUser });
  vi.mocked(authSession.login).mockReset();
  vi.mocked(authSession.logoutSession).mockReset();
  vi.mocked(authSession.logoutSession).mockResolvedValue(undefined);
  vi.mocked(authSession.getAccessToken).mockReset();
  vi.mocked(authSession.getAccessToken).mockReturnValue('token-1');
  vi.mocked(authSession.setAccessToken).mockReset();
  vi.mocked(authSession.clearAccessToken).mockReset();
  vi.mocked(authSession.onUnauthorized).mockReset();
  vi.mocked(authSession.onUnauthorized).mockImplementation(() => () => {});
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('App admin navigation', () => {
  it('redirects / to /agenda and marks Agenda as the current page', async () => {
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Agenda' })).toBeTruthy();
    await waitFor(() => expect(window.location.pathname).toBe('/agenda'));

    const agendaLink = navLink('Agenda');
    expect(agendaLink.getAttribute('aria-current')).toBe('page');
    expect(agendaLink.className).toContain('primary-nav-link-active');
  });

  it('exposes the shop destinations in the primary navigation without Pets do dia or Motorista', async () => {
    render(<App />);
    await screen.findByRole('heading', { name: 'Agenda' });

    const nav = screen.getByRole('navigation', { name: 'Navegação principal' });
    expect(nav).toBeTruthy();
    for (const label of ['Dashboard', 'Agenda', 'Motoristas', 'Mapa em tempo real', 'Configurações']) {
      // Nav accessible names stay full (aria-label); visible labels may be shorter on mobile chrome.
      expect(within(nav).getByRole('link', { name: label })).toBeTruthy();
    }
    expect(within(nav).queryByRole('link', { name: 'Pets do dia' })).toBeNull();
    expect(within(nav).queryByRole('link', { name: 'Motorista' })).toBeNull();
    expect(within(nav).getByRole('link', { name: 'Motoristas' })).toBeTruthy();
  });

  it('keeps the Pets do dia page available by direct URL', async () => {
    window.history.replaceState({}, '', '/pets-do-dia');
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Pets do dia' })).toBeTruthy();
    await waitFor(() => expect(window.location.pathname).toBe('/pets-do-dia'));
  });

  it('keeps the Motorista operations page available by direct URL while hiding it from the sidebar', async () => {
    window.history.replaceState({}, '', '/motorista');
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Motorista' })).toBeTruthy();
    await waitFor(() => expect(window.location.pathname).toBe('/motorista'));
    const nav = screen.getByRole('navigation', { name: 'Navegação principal' });
    expect(within(nav).queryByRole('link', { name: 'Motorista' })).toBeNull();
    expect(within(nav).getByRole('link', { name: 'Motoristas' })).toBeTruthy();
  });

  it('opens Motoristas for an authenticated reception user', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/driver-invites')) {
        return new Response(JSON.stringify({ invites: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/driver-devices')) {
        return new Response(JSON.stringify({ devices: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected request ${url}`);
    }));

    const user = userEvent.setup();
    window.history.replaceState({}, '', '/dashboard');
    render(<App />);
    await screen.findByRole('heading', { name: 'Dashboard' });

    await user.click(navLink('Motoristas'));
    expect(await screen.findByRole('heading', { name: 'Motoristas' })).toBeTruthy();
    expect(navLink('Motoristas').getAttribute('aria-current')).toBe('page');
    expect(await screen.findByRole('button', { name: 'Mostrar convites' })).toBeTruthy();
    expect(screen.queryByText('Nenhum convite gerado ainda.')).toBeNull();
    expect(screen.getByText('Nenhum aparelho vinculado ainda.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Mostrar convites' }));
    expect(await screen.findByText('Nenhum convite gerado ainda.')).toBeTruthy();
    expect(realtime.connectRealtime).toHaveBeenCalled();
    expect(getStateMock).not.toHaveBeenCalled();
  });

  it('navigates between areas without a reload and keeps the active item marked', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: 'Agenda' });
    expect(navLink('Agenda').getAttribute('aria-current')).toBe('page');

    await user.click(navLink('Mapa em tempo real'));
    expect(await screen.findByRole('heading', { name: 'Mapa em tempo real' })).toBeTruthy();
    expect(navLink('Mapa em tempo real').getAttribute('aria-current')).toBe('page');

    await user.click(navLink('Dashboard'));
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeTruthy();
    expect(navLink('Dashboard').getAttribute('aria-current')).toBe('page');
    expect(navLink('Mapa em tempo real').getAttribute('aria-current')).toBeNull();

    await user.click(navLink('Agenda'));
    expect(await screen.findByRole('heading', { name: 'Agenda' })).toBeTruthy();
    expect(navLink('Agenda').getAttribute('aria-current')).toBe('page');
  });

  it('redirects the legacy reception route to /pets-do-dia', async () => {
    window.history.replaceState({}, '', '/recepcao');
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Pets do dia' })).toBeTruthy();
    await waitFor(() => expect(window.location.pathname).toBe('/pets-do-dia'));
  });

  it('redirects the legacy future route to the live map', async () => {
    window.history.replaceState({}, '', '/futuro');
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Mapa em tempo real' })).toBeTruthy();
    await waitFor(() => expect(window.location.pathname).toBe('/mapa'));
    expect(screen.getByText(/Localização do motorista indisponível/)).toBeTruthy();
  });

  it('redirects unknown routes to /agenda', async () => {
    window.history.replaceState({}, '', '/rota-inexistente');
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Agenda' })).toBeTruthy();
    await waitFor(() => expect(window.location.pathname).toBe('/agenda'));
  });
});

describe('App operational data sharing', () => {
  it('keeps polling data when switching between operational screens', async () => {
    const loadedState: AppState = { items: [todayRecord], returningToStore: false };
    getStateMock.mockResolvedValue(loadedState);
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Agenda' })).toBeTruthy();
    expect((await screen.findAllByText('Rex')).length).toBeGreaterThanOrEqual(1);
    const callsAfterAgendaLoad = getStateMock.mock.calls.length;
    expect(callsAfterAgendaLoad).toBeGreaterThanOrEqual(1);

    window.history.pushState({}, '', '/motorista');
    fireEvent.popState(window);
    expect(await screen.findByRole('heading', { name: 'Motorista' })).toBeTruthy();
    expect(screen.getAllByText('Rex').length).toBeGreaterThanOrEqual(1);
    expect(getStateMock.mock.calls.length).toBe(callsAfterAgendaLoad);

    await user.click(navLink('Agenda'));
    expect(await screen.findByRole('heading', { name: 'Agenda' })).toBeTruthy();
    expect(screen.getAllByText('Rex').length).toBeGreaterThanOrEqual(1);
    expect(getStateMock.mock.calls.length).toBe(callsAfterAgendaLoad);
  });

  it('keeps loaded data when stopping by the non-operational dashboard', async () => {
    const loadedState: AppState = { items: [todayRecord], returningToStore: false };
    getStateMock.mockResolvedValue(loadedState);
    const user = userEvent.setup();
    render(<App />);
    expect((await screen.findAllByText('Rex')).length).toBeGreaterThanOrEqual(1);
    const callsAfterLoad = getStateMock.mock.calls.length;

    await user.click(navLink('Dashboard'));
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeTruthy();
    expect(screen.queryAllByText('Rex')).toHaveLength(0);
    expect(getStateMock.mock.calls.length).toBe(callsAfterLoad);

    await user.click(navLink('Agenda'));
    expect(await screen.findByRole('heading', { name: 'Agenda' })).toBeTruthy();
    expect(screen.getAllByText('Rex').length).toBeGreaterThanOrEqual(1);
  });

  it('keeps the selected theme when switching screens', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: 'Agenda' });

    await user.click(screen.getByRole('button', { name: 'Ativar modo escuro' }));
    expect(document.documentElement.dataset.theme).toBe('dark');

    await user.click(navLink('Mapa em tempo real'));
    expect(await screen.findByRole('heading', { name: 'Mapa em tempo real' })).toBeTruthy();
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(screen.getByRole('button', { name: 'Ativar modo claro' })).toBeTruthy();
  });
});

describe('Pets do dia status panel', () => {
  it('renders transit and neutral tones for reception status messages', async () => {
    getStateMock.mockResolvedValue({
      items: [{ ...todayRecord, id: 't1', pets: ['Rex'], pickupStatus: 'a_caminho', returnStatus: 'pendente', completed: false }],
      returningToStore: true,
    });
    window.history.replaceState({}, '', '/pets-do-dia');
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Pets do dia' })).toBeTruthy();
    expect(await screen.findByText('motorista a caminho de Rex')).toBeTruthy();
    const transitItems = screen.getAllByText(/motorista a caminho|motorista retornando a loja/);
    for (const el of transitItems) {
      expect(el.closest('li')?.getAttribute('data-tone')).toBe('transit');
    }
    const panel = screen.getByRole('heading', { name: 'Status do motorista' }).closest('section');
    expect(panel?.className).toContain('status-panel--transit');
  });

  it('renders the neutral empty status when there is no active trip', async () => {
    getStateMock.mockResolvedValue({ items: [], returningToStore: false });
    window.history.replaceState({}, '', '/pets-do-dia');
    render(<App />);

    const empty = await screen.findByText('Nenhum status ativo no momento.');
    expect(empty.closest('li')?.getAttribute('data-tone')).toBe('neutral');
    const panel = screen.getByRole('heading', { name: 'Status do motorista' }).closest('section');
    expect(panel?.className).toContain('status-panel--idle');
  });
});

describe('Auth flow (AUTH-02)', () => {
  it('redirects unauthenticated user to /login and keeps intended destination', async () => {
    vi.mocked(authSession.refreshSession).mockResolvedValue(null);
    window.history.replaceState({}, '', '/agenda');

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeTruthy();
    await waitFor(() => expect(window.location.pathname).toBe('/login'));
  });

  it('logs in and navigates to intended protected route', async () => {
    vi.mocked(authSession.refreshSession).mockResolvedValue(null);
    vi.mocked(authSession.login).mockResolvedValue({ accessToken: 'token-new', user: mockUser });
    window.history.replaceState({}, '', '/agenda');
    const user = userEvent.setup();

    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeTruthy();

    await user.type(screen.getByLabelText('E-mail'), 'recepcao@petroute.test');
    await user.type(screen.getByLabelText('Senha'), 'senha-secreta');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));

    expect(await screen.findByRole('heading', { name: 'Agenda' })).toBeTruthy();
    expect(window.location.pathname).toBe('/agenda');
    expect(authSession.login).toHaveBeenCalledWith('recepcao@petroute.test', 'senha-secreta');
  });

  it('shows generic invalid-credentials message on 401 login', async () => {
    vi.mocked(authSession.refreshSession).mockResolvedValue(null);
    vi.mocked(authSession.login).mockRejectedValue(new authSession.AuthApiError('INVALID_CREDENTIALS', 'Credenciais inválidas.', 401));
    window.history.replaceState({}, '', '/login');
    const user = userEvent.setup();

    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeTruthy();

    await user.type(screen.getByLabelText('E-mail'), 'x@x.com');
    await user.type(screen.getByLabelText('Senha'), 'errada');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));

    expect(await screen.findByText('E-mail ou senha inválidos.')).toBeTruthy();
    expect(window.location.pathname).toBe('/login');
  });

  it('bootstraps session via refresh and shows logged user with logout action', async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Agenda' })).toBeTruthy();
    expect(authSession.refreshSession).toHaveBeenCalled();
    expect(screen.getAllByText('recepcao@petroute.test').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Sair' }));
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(authSession.logoutSession).toHaveBeenCalled();
  });

  it('lands on Agenda after login without an intended destination', async () => {
    vi.mocked(authSession.refreshSession).mockResolvedValue(null);
    vi.mocked(authSession.login).mockResolvedValue({ accessToken: 'token-new', user: mockUser });
    window.history.replaceState({}, '', '/login');
    const user = userEvent.setup();

    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeTruthy();

    await user.type(screen.getByLabelText('E-mail'), 'recepcao@petroute.test');
    await user.type(screen.getByLabelText('Senha'), 'senha-secreta');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));

    expect(await screen.findByRole('heading', { name: 'Agenda' })).toBeTruthy();
    expect(window.location.pathname).toBe('/agenda');
  });
});

describe('App agenda and live map MVP', () => {
  it('opens Agenda with today already selected and shows today pets without a click', async () => {
    const otherDay: PetRecord = {
      ...record,
      id: 'record-2',
      tutor: 'Bia',
      pets: ['Mimi'],
      pickupDate: '2026-12-10',
      pickupTime: '09:00',
    };
    getStateMock.mockResolvedValue({ items: [todayRecord, otherDay], returningToStore: false });
    window.history.replaceState({}, '', '/agenda');
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Agenda' })).toBeTruthy();
    const todayButton = await screen.findByRole('button', { name: new RegExp(`${formatTodayButtonLabel()}, 1 entrega`) });
    expect(todayButton.getAttribute('aria-pressed')).toBe('true');
    expect(todayButton.getAttribute('aria-pressed')).toBe('true');
    expect(todayButton.className).toContain('month-calendar-cell--selected');
    expect(todayButton.className).toContain('month-calendar-cell--today');
    expect(screen.getAllByRole('heading', { name: 'Pets do dia' }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(formatPickupDate(getTodayIsoDate()))).toBeTruthy();
    expect(screen.getAllByText('Rex').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Mimi')).toBeNull();
    expect(screen.queryByText('Selecione um dia no calendário para ver as entregas.')).toBeNull();
  });

  it('shows notify-driver on agenda cards and keeps delete inside details', async () => {
    const readyToday: PetRecord = {
      ...todayRecord,
      id: 'record-ready',
      pickupStatus: 'coletado',
      returnStatus: 'pendente',
      completed: false,
    };
    getStateMock.mockResolvedValue({ items: [readyToday], returningToStore: false });
    window.history.replaceState({}, '', '/agenda');
    const user = userEvent.setup();
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Agenda' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Excluir cadastro' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Avisar motorista' }));
    await waitFor(() => expect(notifyReturnReadyMock).toHaveBeenCalledWith('record-ready'));
    expect(await screen.findByText('Motorista notificado.')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Exibir detalhes' }));
    const dialog = screen.getByRole('dialog', { name: 'Detalhes do cadastro' });
    expect(within(dialog).getByRole('button', { name: 'Excluir cadastro' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Avisar motorista: pronto para retorno' })).toBeTruthy();
  });

  it('still allows selecting another calendar day', async () => {
    const otherDay: PetRecord = { ...record, id: 'record-2', tutor: 'Bia', pets: ['Mimi'], pickupDate: '2026-12-10', pickupTime: '09:00' };
    getStateMock.mockResolvedValue({ items: [record, otherDay], returningToStore: false });
    window.history.replaceState({}, '', '/agenda');
    const user = userEvent.setup();
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Agenda' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Pets do dia' })).toBeTruthy();
    expect(screen.getByText(formatPickupDate(getTodayIsoDate()))).toBeTruthy();
    expect(screen.queryByText('Rex')).toBeNull();

    const dayButton = screen.getByRole('button', { name: /09 de dezembro de 2026, 1 entrega/ });
    expect(dayButton.getAttribute('aria-pressed')).toBe('false');
    await user.click(dayButton);

    expect(screen.getByRole('button', { name: /09 de dezembro de 2026, 1 entrega/ }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('heading', { name: 'Pets do dia' })).toBeTruthy();
    expect(screen.getByText('09/12/26')).toBeTruthy();
    expect(screen.getAllByText('Rex').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Mimi')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retirada: marcar a caminho' })).toBeNull();
  });

  it('shows operational status and an explicit unavailable location on the map', async () => {
    const activeRecord: PetRecord = {
      ...record,
      pickupDate: getTodayIsoDate(),
      pickupStatus: 'a_caminho',
      returnStatus: 'pendente',
      completed: false,
    };
    getStateMock.mockResolvedValue({ items: [activeRecord], returningToStore: true });
    window.history.replaceState({}, '', '/mapa');
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Mapa em tempo real' })).toBeTruthy();
    expect(await screen.findByText(/Localização do motorista indisponível/)).toBeTruthy();
    expect(await screen.findByText('motorista a caminho de Rex')).toBeTruthy();
    expect(screen.getByText('motorista retornando a loja')).toBeTruthy();
    expect(screen.getByText('Motorista retornando à loja')).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Próximas coletas \(1\)/ })).toBeTruthy();
    expect(screen.getByText('Retirada a caminho')).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Em serviço \(0\)/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Próximas devoluções \(0\)/ })).toBeTruthy();
  });
});

describe('Global registration modal', () => {
  it('is available on every screen and closes with Escape', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: 'Agenda' });

    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    const dialog = screen.getByRole('dialog', { name: 'Novo cadastro' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(screen.getByLabelText('Nome do tutor')).toBeTruthy();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await user.click(navLink('Mapa em tempo real'));
    expect(await screen.findByRole('heading', { name: 'Mapa em tempo real' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    expect(screen.getByRole('dialog', { name: 'Novo cadastro' })).toBeTruthy();
  });

  it('validates required fields before creating a record', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: 'Agenda' });

    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    const dialog = screen.getByRole('dialog', { name: 'Novo cadastro' });
    await user.click(within(dialog).getByRole('button', { name: 'Salvar cadastro' }));

    expect(await within(dialog).findByText('Informe o nome do tutor.')).toBeTruthy();
    expect(within(dialog).getByText('Informe o endereço.')).toBeTruthy();
    expect(within(dialog).getByText('Informe ao menos 1 pet.')).toBeTruthy();
    expect(within(dialog).getByText('Informe a data da coleta.')).toBeTruthy();
    expect(within(dialog).getByText('Informe o horário da coleta.')).toBeTruthy();
    expect(createRecordMock).not.toHaveBeenCalled();
  });

  it('creates a record with the existing contract, closes and refreshes the list', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/pets-do-dia');
    render(<App />);
    await screen.findByRole('heading', { name: 'Pets do dia' });

    const callsBeforeCreate = getStateMock.mock.calls.length;

    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    const dialog = screen.getByRole('dialog', { name: 'Novo cadastro' });
    await user.type(within(dialog).getByLabelText('Nome do tutor'), 'Ana');
    await user.type(within(dialog).getByLabelText('Logradouro'), 'Rua das Flores, 10');
    fireEvent.change(within(dialog).getByLabelText('Data da coleta'), {
      target: { value: '2026-12-09' },
    });
    fireEvent.change(within(dialog).getByLabelText('Horário da coleta'), {
      target: { value: '14:30' },
    });
    await user.type(within(dialog).getByLabelText('Pet 1'), 'Rex');

    await user.click(within(dialog).getByRole('button', { name: 'Salvar cadastro' }));

    await waitFor(() => expect(createRecordMock).toHaveBeenCalledTimes(1));
    expect(createRecordMock).toHaveBeenCalledWith({
      tutor: 'Ana',
      address: 'Rua das Flores, 10',
      cep: null,
      pets: ['Rex'],
      pickupDate: '2026-12-09',
      pickupTime: '14:30',
      observations: undefined,
      paid: true,
      paymentStatus: 'pago',
      outstandingAmount: undefined,
      deliveryFeeAmount: null,
    });

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await waitFor(() => expect(getStateMock.mock.calls.length).toBeGreaterThan(callsBeforeCreate));
    expect(screen.getByText('Cadastro salvo.')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Novo cadastro' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    const reopened = screen.getByRole('dialog', { name: 'Novo cadastro' });
    expect((within(reopened).getByLabelText('Nome do tutor') as HTMLInputElement).value).toBe('');
  });

  it('announces unlocated address warning when create returns null coordinates', async () => {
    const user = userEvent.setup();
    createRecordMock.mockResolvedValue({
      ...record,
      latitude: null,
      longitude: null,
      geocodedAt: null,
    });
    window.history.replaceState({}, '', '/pets-do-dia');
    render(<App />);
    await screen.findByRole('heading', { name: 'Pets do dia' });

    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    const dialog = screen.getByRole('dialog', { name: 'Novo cadastro' });
    await user.type(within(dialog).getByLabelText('Nome do tutor'), 'Ana');
    await user.type(within(dialog).getByLabelText('Logradouro'), 'Rua Fake');
    fireEvent.change(within(dialog).getByLabelText('Data da coleta'), {
      target: { value: '2026-12-09' },
    });
    fireEvent.change(within(dialog).getByLabelText('Horário da coleta'), {
      target: { value: '14:30' },
    });
    await user.type(within(dialog).getByLabelText('Pet 1'), 'Rex');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar cadastro' }));

    await waitFor(() =>
      expect(
        screen.getByText(/Cadastro salvo\. Endereço não localizado no mapa/i),
      ).toBeTruthy(),
    );
    expect(screen.queryByText(/^Cadastro salvo\.$/)).toBeNull();
  });
});

describe('Global registration modal unsaved changes', () => {
  it('closes directly when the form is untouched', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: 'Agenda' });

    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    let dialog = screen.getByRole('dialog', { name: 'Novo cadastro' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    dialog = screen.getByRole('dialog', { name: 'Novo cadastro' });
    fireEvent.mouseDown(dialog.parentElement as HTMLElement);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('confirms every dirty close path and keeps data when continuing', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: 'Agenda' });

    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    const dialog = screen.getByRole('dialog', { name: 'Novo cadastro' });
    const tutor = within(dialog).getByLabelText('Nome do tutor') as HTMLInputElement;
    await user.type(tutor, 'Ana');

    await user.keyboard('{Escape}');
    let alert = screen.getByRole('alertdialog', { name: 'Descartar cadastro não salvo?' });
    expect(dialog.contains(alert)).toBe(true);
    const keepEditing = within(alert).getByRole('button', { name: 'Continuar editando' });
    expect(document.activeElement).toBe(keepEditing);

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Novo cadastro' })).toBe(dialog);
    expect(tutor.value).toBe('Ana');

    await user.click(within(dialog).getByRole('button', { name: 'Fechar cadastro' }));
    alert = screen.getByRole('alertdialog', { name: 'Descartar cadastro não salvo?' });
    expect(tutor.value).toBe('Ana');
    await user.click(within(alert).getByRole('button', { name: 'Continuar editando' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();

    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    alert = screen.getByRole('alertdialog', { name: 'Descartar cadastro não salvo?' });
    await user.click(within(alert).getByRole('button', { name: 'Continuar editando' }));

    fireEvent.mouseDown(dialog.parentElement as HTMLElement);
    alert = screen.getByRole('alertdialog', { name: 'Descartar cadastro não salvo?' });
    fireEvent.mouseDown(dialog.parentElement as HTMLElement);
    expect(screen.getByRole('alertdialog', { name: 'Descartar cadastro não salvo?' })).toBe(alert);
    expect(screen.getByRole('dialog', { name: 'Novo cadastro' })).toBe(dialog);
    expect(tutor.value).toBe('Ana');

    await user.click(within(alert).getByRole('button', { name: 'Descartar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(createRecordMock).not.toHaveBeenCalled();
  });

  it('blocks close paths while saving and exposes aria-busy', async () => {
    const pending = deferred<PetRecord>();
    createRecordMock.mockReturnValue(pending.promise);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: 'Agenda' });

    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    const dialog = screen.getByRole('dialog', { name: 'Novo cadastro' });
    await user.type(within(dialog).getByLabelText('Nome do tutor'), 'Ana');
    await user.type(within(dialog).getByLabelText('Logradouro'), 'Rua das Flores, 10');
    fireEvent.change(within(dialog).getByLabelText('Data da coleta'), {
      target: { value: '2026-12-09' },
    });
    fireEvent.change(within(dialog).getByLabelText('Horário da coleta'), {
      target: { value: '14:30' },
    });
    await user.type(within(dialog).getByLabelText('Pet 1'), 'Rex');

    const form = within(dialog).getByLabelText('Nome do tutor').closest('form') as HTMLFormElement;
    await user.click(within(dialog).getByRole('button', { name: 'Salvar cadastro' }));
    await waitFor(() => expect(createRecordMock).toHaveBeenCalledTimes(1));

    expect(form.getAttribute('aria-busy')).toBe('true');
    expect(
      (within(dialog).getByRole('button', { name: 'Cancelar' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (within(dialog).getByRole('button', { name: 'Fechar cadastro' }) as HTMLButtonElement).disabled,
    ).toBe(true);

    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Novo cadastro' })).toBe(dialog);
    expect(screen.queryByRole('alertdialog')).toBeNull();

    fireEvent.mouseDown(dialog.parentElement as HTMLElement);
    expect(screen.getByRole('dialog', { name: 'Novo cadastro' })).toBe(dialog);

    await act(async () => {
      pending.resolve({ ...record, pickupDate: '2026-12-09' });
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('Inline registration on Pets do dia', () => {
  function getInlineRegion(): HTMLElement {
    return screen.getByRole('region', { name: 'Novo cadastro' });
  }

  it('is visible without opening the modal and coexists with it using unique ids', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/pets-do-dia');
    render(<App />);
    await screen.findByRole('heading', { name: 'Pets do dia' });

    const region = getInlineRegion();
    expect(screen.queryByRole('dialog')).toBeNull();

    const inlineTutor = within(region).getByLabelText('Nome do tutor');
    expect(inlineTutor.id).toBe('pets-day-registration-tutor');
    expect(document.querySelectorAll('#pets-day-registration-tutor')).toHaveLength(1);
    expect(within(region).getByLabelText('Logradouro')).toBeTruthy();
    expect(within(region).getByLabelText('Data da coleta')).toBeTruthy();
    expect(within(region).getByLabelText('Horário da coleta')).toBeTruthy();
    expect(within(region).getByLabelText('Observações')).toBeTruthy();
    expect(within(region).getByLabelText('Pet 1')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    const dialog = screen.getByRole('dialog', { name: 'Novo cadastro' });

    expect(within(dialog).getByLabelText('Nome do tutor').id).toBe('registration-tutor');
    expect(document.querySelectorAll('#registration-tutor')).toHaveLength(1);
    expect(within(region).getByLabelText('Nome do tutor')).toBe(inlineTutor);

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(getInlineRegion()).toBeTruthy();
  });

  it('shows a load error with retry instead of the empty state when the first load fails', async () => {
    getStateMock.mockRejectedValueOnce(new Error('offline'));
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/pets-do-dia');
    render(<App />);
    await screen.findByRole('heading', { name: 'Pets do dia' });

    const records = screen.getByRole('region', { name: 'Cadastros de hoje' });
    expect(
      await within(records).findByText('Não foi possível carregar os cadastros.'),
    ).toBeTruthy();
    expect(within(records).getByRole('button', { name: 'Tentar novamente' })).toBeTruthy();
    expect(screen.queryByText('Nenhum cadastro ativo hoje.')).toBeNull();

    const callsBeforeRetry = getStateMock.mock.calls.length;
    await user.click(within(records).getByRole('button', { name: 'Tentar novamente' }));
    await waitFor(() => expect(getStateMock.mock.calls.length).toBeGreaterThan(callsBeforeRetry));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Tentar novamente' })).toBeNull(),
    );
    expect(screen.getByText('Nenhum cadastro ativo hoje.')).toBeTruthy();
  });

  it('defaults the pickup date to today, stays editable and preserves manual edits across polling', async () => {
    const otherDateRecord: PetRecord = {
      ...record,
      id: 'record-other',
      tutor: 'Bruno',
      pets: ['Thor'],
      pickupDate: '2020-01-02',
    };
    getStateMock.mockResolvedValue({ items: [otherDateRecord], returningToStore: false });
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/pets-do-dia');
    render(<App />);
    await screen.findByRole('heading', { name: 'Pets do dia' });

    expect(await screen.findByText('Nenhum cadastro ativo hoje.')).toBeTruthy();
    expect(screen.queryByText('Thor')).toBeNull();
    expect(screen.queryByText('Bruno')).toBeNull();
    expect(screen.queryByRole('tab', { name: /01\/01\/20/ })).toBeNull();

    await user.click(screen.getByRole('tab', { name: /Concluídas/ }));
    expect(screen.getByText('Nenhum cadastro concluído hoje.')).toBeTruthy();
    await user.click(screen.getByRole('tab', { name: /Ativos/ }));

    const region = getInlineRegion();
    const dateInput = within(region).getByLabelText('Data da coleta') as HTMLInputElement;
    await waitFor(() => expect(dateInput.value).toBe(getTodayIsoDate()));

    fireEvent.change(dateInput, { target: { value: '2020-01-05' } });
    expect(dateInput.value).toBe('2020-01-05');

    // A data digitada pelo usuário não deve ser sobrescrita por recarregamentos.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(dateInput.value).toBe('2020-01-05');
  });

  it('lists only today records split into active and completed tabs', async () => {
    const doneToday: PetRecord = {
      ...todayRecord,
      id: 'record-today-done',
      tutor: 'Carla',
      pets: ['Mia'],
      pickupStatus: 'coletado',
      returnStatus: 'entregue',
      completed: true,
    };
    const otherDateRecord: PetRecord = {
      ...record,
      id: 'record-other',
      tutor: 'Bruno',
      pets: ['Thor'],
      pickupDate: '2020-01-02',
    };
    getStateMock.mockResolvedValue({
      items: [todayRecord, doneToday, otherDateRecord],
      returningToStore: false,
    });
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/pets-do-dia');
    render(<App />);
    await screen.findByRole('heading', { name: 'Pets do dia' });

    const activeTab = await screen.findByRole('tab', { name: /Ativos/ });
    const completedTab = screen.getByRole('tab', { name: /Concluídas/ });
    expect(activeTab.textContent).toContain('1');
    expect(completedTab.textContent).toContain('1');

    expect(screen.getAllByText('Rex').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryAllByText('Mia')).toHaveLength(0);
    expect(screen.queryAllByText('Thor')).toHaveLength(0);
    expect(screen.queryAllByText('Bruno')).toHaveLength(0);

    await user.click(completedTab);
    expect(screen.getAllByText('Mia').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryAllByText('Rex')).toHaveLength(0);
    expect(screen.queryAllByText('Thor')).toHaveLength(0);
  });

  it('creates with the pre-filled date, refreshes, resets and keeps focus for the next cadastro', async () => {
    createRecordMock.mockResolvedValue({ ...record, pickupDate: getTodayIsoDate() });
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/pets-do-dia');
    render(<App />);
    await screen.findByRole('heading', { name: 'Pets do dia' });

    const region = getInlineRegion();
    const tutorInput = within(region).getByLabelText('Nome do tutor') as HTMLInputElement;
    const dateInput = within(region).getByLabelText('Data da coleta') as HTMLInputElement;
    const expectedDate = getTodayIsoDate();
    await waitFor(() => expect(dateInput.value).toBe(expectedDate));

    const callsBeforeCreate = getStateMock.mock.calls.length;

    await user.type(tutorInput, 'Ana');
    await user.type(within(region).getByLabelText('Logradouro'), 'Rua das Flores, 10');
    fireEvent.change(within(region).getByLabelText('Horário da coleta'), {
      target: { value: '14:30' },
    });
    await user.type(within(region).getByLabelText('Pet 1'), 'Rex');

    await user.click(within(region).getByRole('button', { name: 'Salvar cadastro' }));

    await waitFor(() => expect(createRecordMock).toHaveBeenCalledTimes(1));
    expect(createRecordMock).toHaveBeenCalledWith({
      tutor: 'Ana',
      address: 'Rua das Flores, 10',
      cep: null,
      pets: ['Rex'],
      pickupDate: expectedDate,
      pickupTime: '14:30',
      observations: undefined,
      paid: true,
      paymentStatus: 'pago',
      outstandingAmount: undefined,
      deliveryFeeAmount: null,
    });

    expect(await screen.findByText('Cadastro de Ana salvo.')).toBeTruthy();
    await waitFor(() => expect(getStateMock.mock.calls.length).toBeGreaterThan(callsBeforeCreate));

    expect(tutorInput.value).toBe('');
    expect(dateInput.value).toBe(expectedDate);
    expect(getInlineRegion()).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(tutorInput));
  });

  it('includes the date in the success message when the created record is not for today', async () => {
    createRecordMock.mockResolvedValue({ ...record, pickupDate: '2020-01-05' });
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/pets-do-dia');
    render(<App />);
    await screen.findByRole('heading', { name: 'Pets do dia' });

    const region = getInlineRegion();
    await user.type(within(region).getByLabelText('Nome do tutor'), 'Ana');
    await user.type(within(region).getByLabelText('Logradouro'), 'Rua das Flores, 10');
    fireEvent.change(within(region).getByLabelText('Data da coleta'), {
      target: { value: '2020-01-05' },
    });
    fireEvent.change(within(region).getByLabelText('Horário da coleta'), {
      target: { value: '14:30' },
    });
    await user.type(within(region).getByLabelText('Pet 1'), 'Rex');

    await user.click(within(region).getByRole('button', { name: 'Salvar cadastro' }));

    expect(await screen.findByText('Cadastro de Ana salvo para 05/01/20.')).toBeTruthy();
    expect(screen.getByText('Nenhum cadastro ativo hoje.')).toBeTruthy();
    expect(screen.queryByText('Rex')).toBeNull();
  });

  it('ignores duplicate submits while a create request is pending', async () => {
    const pending = deferred<PetRecord>();
    createRecordMock.mockReturnValue(pending.promise);
    window.history.replaceState({}, '', '/pets-do-dia');
    render(<App />);
    await screen.findByRole('heading', { name: 'Pets do dia' });

    const region = getInlineRegion();
    const form = within(region).getByLabelText('Nome do tutor').closest('form') as HTMLFormElement;
    fireEvent.change(within(region).getByLabelText('Nome do tutor'), {
      target: { value: 'Ana' },
    });
    fireEvent.change(within(region).getByLabelText('Logradouro'), {
      target: { value: 'Rua das Flores, 10' },
    });
    fireEvent.change(within(region).getByLabelText('Horário da coleta'), {
      target: { value: '14:30' },
    });
    fireEvent.change(within(region).getByLabelText('Pet 1'), { target: { value: 'Rex' } });

    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(createRecordMock).toHaveBeenCalledTimes(1);
    expect(form.getAttribute('aria-busy')).toBe('true');

    await act(async () => {
      pending.resolve({ ...record, pickupDate: getTodayIsoDate() });
    });
    await screen.findByText('Cadastro de Ana salvo.');
    expect(createRecordMock).toHaveBeenCalledTimes(1);
  });

  it('does not steal focus from an open modal when the inline save finishes', async () => {
    const pending = deferred<PetRecord>();
    createRecordMock.mockReturnValue(pending.promise);
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/pets-do-dia');
    render(<App />);
    await screen.findByRole('heading', { name: 'Pets do dia' });

    const region = getInlineRegion();
    const inlineTutor = within(region).getByLabelText('Nome do tutor') as HTMLInputElement;
    await user.type(inlineTutor, 'Ana');
    await user.type(within(region).getByLabelText('Logradouro'), 'Rua das Flores, 10');
    fireEvent.change(within(region).getByLabelText('Horário da coleta'), {
      target: { value: '14:30' },
    });
    await user.type(within(region).getByLabelText('Pet 1'), 'Rex');

    await user.click(within(region).getByRole('button', { name: 'Salvar cadastro' }));
    await waitFor(() => expect(createRecordMock).toHaveBeenCalledTimes(1));

    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    const dialog = screen.getByRole('dialog', { name: 'Novo cadastro' });
    const dialogTutor = within(dialog).getByLabelText('Nome do tutor') as HTMLInputElement;
    expect(document.activeElement).toBe(dialogTutor);

    await act(async () => {
      pending.resolve({ ...record, pickupDate: getTodayIsoDate() });
    });
    await screen.findByText('Cadastro de Ana salvo.');

    expect(screen.getByRole('dialog', { name: 'Novo cadastro' })).toBe(dialog);
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(inlineTutor);
  });

  it('suggests existing tutors, dedupes by tutor+pets and fills fields on selection', async () => {
    const older: PetRecord = {
      ...record,
      id: 'old-1',
      tutor: 'Ana Silva',
      address: 'Rua Antiga, 1',
      pets: ['Rex', 'Mimi'],
      createdAt: '2026-12-01T10:00:00.000Z',
    };
    const newerSameComboDifferentCase: PetRecord = {
      ...record,
      id: 'new-1',
      tutor: ' ana   silva ',
      address: 'Rua Nova, 99',
      pets: ['Mimi', ' Rex '], // same set, different order/spacing/case combo key after normalization
      createdAt: '2026-12-10T10:00:00.000Z',
    };
    const other: PetRecord = {
      ...record,
      id: 'other-1',
      tutor: 'Bruno',
      address: 'Rua B, 2',
      pets: ['Bolt'],
      createdAt: '2026-12-09T10:00:00.000Z',
    };
    getStateMock.mockResolvedValue({ items: [older, newerSameComboDifferentCase, other], returningToStore: false });
    window.history.replaceState({}, '', '/pets-do-dia');
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: 'Pets do dia' });

    const region = getInlineRegion();
    const tutorInput = within(region).getByLabelText('Nome do tutor') as HTMLInputElement;
    await user.type(tutorInput, 'ana');

    const listbox = await within(region).findByRole('listbox', { name: 'Sugestões de tutores' });
    const options = within(listbox).getAllByRole('option');
    expect(options).toHaveLength(1);
    expect(options[0].textContent).toContain('ana silva');
    expect(options[0].textContent).toContain('Mimi');
    expect(options[0].textContent).toContain('Rex');
    expect(options[0].textContent).toContain('Rua Nova, 99');

    await user.click(within(options[0]).getByRole('button', { name: /ana silva/i }));

    expect(tutorInput.value).toBe('ana silva');
    expect((within(region).getByLabelText('Logradouro') as HTMLInputElement).value).toBe('Rua Nova, 99');
    expect((within(region).getByLabelText('Pet 1') as HTMLInputElement).value).toBe('Mimi');
    expect((within(region).getByLabelText('Pet 2') as HTMLInputElement).value).toBe('Rex');
    expect(screen.queryByRole('listbox', { name: 'Sugestões de tutores' })).toBeNull();
  });

  it('supports keyboard selection for tutor suggestions', async () => {
    getStateMock.mockResolvedValue({ items: [{ ...record, id: 'r1', tutor: 'Carla', address: 'Rua C, 1', pets: ['Luna'], createdAt: '2026-12-10T10:00:00.000Z' }], returningToStore: false });
    window.history.replaceState({}, '', '/pets-do-dia');
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: 'Pets do dia' });

    const region = getInlineRegion();
    const tutorInput = within(region).getByLabelText('Nome do tutor') as HTMLInputElement;
    await user.click(tutorInput);
    await user.type(tutorInput, 'car');
    await screen.findByRole('listbox', { name: 'Sugestões de tutores' });

    await user.keyboard('{ArrowDown}{Enter}');

    expect(tutorInput.value).toBe('Carla');
    expect((within(region).getByLabelText('Logradouro') as HTMLInputElement).value).toBe('Rua C, 1');
    expect((within(region).getByLabelText('Pet 1') as HTMLInputElement).value).toBe('Luna');
  });

  it('keeps manual registration working when suggestions are available', async () => {
    getStateMock.mockResolvedValue({ items: [{ ...record, id: 'r1', tutor: 'Ana', address: 'Rua Antiga, 1', pets: ['Rex'], createdAt: '2026-12-10T10:00:00.000Z' }], returningToStore: false });
    window.history.replaceState({}, '', '/pets-do-dia');
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: 'Pets do dia' });

    const region = getInlineRegion();
    const tutorInput = within(region).getByLabelText('Nome do tutor') as HTMLInputElement;
    await user.type(tutorInput, 'Ana');
    await within(region).findByRole('listbox', { name: 'Sugestões de tutores' });
    await user.type(tutorInput, ' Costa');
    await user.type(within(region).getByLabelText('Logradouro'), 'Rua Nova, 7');
    fireEvent.change(within(region).getByLabelText('Horário da coleta'), {
      target: { value: '09:15' },
    });
    await user.type(within(region).getByLabelText('Pet 1'), 'Nino');

    await user.click(within(region).getByRole('button', { name: 'Salvar cadastro' }));

    await waitFor(() => expect(createRecordMock).toHaveBeenCalledTimes(1));
    expect(createRecordMock.mock.calls[0][0]).toMatchObject({
      tutor: 'Ana Costa',
      address: 'Rua Nova, 7',
      pets: ['Nino'],
      pickupTime: '09:15',
    });
  });

  it('closes suggestions on outside click without losing the typed tutor', async () => {
    getStateMock.mockResolvedValue({ items: [{ ...record, id: 'r1', tutor: 'Carla', address: 'Rua C, 1', pets: ['Luna'], createdAt: '2026-12-10T10:00:00.000Z' }], returningToStore: false });
    window.history.replaceState({}, '', '/pets-do-dia');
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: 'Pets do dia' });

    const region = getInlineRegion();
    const tutorInput = within(region).getByLabelText('Nome do tutor') as HTMLInputElement;
    await user.type(tutorInput, 'car');
    await within(region).findByRole('listbox', { name: 'Sugestões de tutores' });

    await user.click(within(region).getByLabelText('Logradouro'));

    expect(within(region).queryByRole('listbox', { name: 'Sugestões de tutores' })).toBeNull();
    expect(tutorInput.value).toBe('car');
  });

  it('loads records and shows tutor suggestions when Cadastrar opens from the dashboard', async () => {
    getStateMock.mockResolvedValue({
      items: [{ ...record, id: 'r1', tutor: 'Carla', address: 'Rua C, 1', pets: ['Luna'], createdAt: '2026-12-10T10:00:00.000Z' }],
      returningToStore: false,
    });
    window.history.replaceState({}, '', '/dashboard');
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: 'Dashboard' });

    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    const dialog = screen.getByRole('dialog', { name: 'Novo cadastro' });
    await waitFor(() => expect(getStateMock).toHaveBeenCalled());

    const tutorInput = within(dialog).getByLabelText('Nome do tutor') as HTMLInputElement;
    await user.type(tutorInput, 'car');
    const option = await within(dialog).findByRole('option');
    expect(option.textContent).toContain('Carla');
    expect(option.textContent).toContain('Luna');
    expect(option.textContent).toContain('Rua C, 1');
  });

  it('closes suggestions with Escape without closing the global registration modal', async () => {
    getStateMock.mockResolvedValue({ items: [{ ...record, id: 'r1', tutor: 'Carla', address: 'Rua C, 1', pets: ['Luna'], createdAt: '2026-12-10T10:00:00.000Z' }], returningToStore: false });
    window.history.replaceState({}, '', '/pets-do-dia');
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: 'Pets do dia' });

    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    const dialog = screen.getByRole('dialog', { name: 'Novo cadastro' });
    const tutorInput = within(dialog).getByLabelText('Nome do tutor') as HTMLInputElement;
    await user.type(tutorInput, 'car');
    await within(dialog).findByRole('listbox', { name: 'Sugestões de tutores' });

    await user.keyboard('{Escape}');

    expect(within(dialog).queryByRole('listbox', { name: 'Sugestões de tutores' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Novo cadastro' })).toBe(dialog);
  });

  it('warns about an active pickup on the same street in Pets do dia and the registration modal', async () => {
    const today = getTodayIsoDate();
    getStateMock.mockResolvedValue({
      items: [{
        ...record,
        id: 'same-street',
        tutor: 'Lia',
        address: 'Rua das Flores, 10',
        pets: ['Nina'],
        pickupDate: today,
        pickupTime: '11:00',
        pickupStatus: 'pendente',
        returnStatus: 'pendente',
        completed: false,
      }],
      returningToStore: false,
    });
    window.history.replaceState({}, '', '/pets-do-dia');
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: 'Pets do dia' });

    const region = getInlineRegion();
    await user.type(within(region).getByLabelText('Logradouro'), 'Rua das Flores, 200');
    const inlineWarning = await within(region).findByRole('status');
    expect(inlineWarning.textContent).toContain('Lia');
    expect(inlineWarning.textContent).toContain('Nina');
    expect(inlineWarning.textContent).toContain('11:00');

    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    const dialog = screen.getByRole('dialog', { name: 'Novo cadastro' });
    await user.type(within(dialog).getByLabelText('Logradouro'), 'Rua das Flores, 50');
    const modalWarning = await within(dialog).findByRole('status');
    expect(modalWarning.textContent).toContain('Lia');
    expect(modalWarning.textContent).toContain('Nina');
  });
});
