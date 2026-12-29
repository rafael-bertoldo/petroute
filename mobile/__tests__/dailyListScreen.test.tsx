import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import NetInfo from '@react-native-community/netinfo';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';

import { Alert, Linking } from 'react-native';

import HomeScreen from '../app/index';
import type { AppState, PetRecord } from '../src/api/types';
import {
  RETURNING_WAZE_CONFIRM,
  RETURNING_WAZE_DISMISS,
  RETURNING_WAZE_TITLE,
} from '../src/lib/returningWazePrompt';
import { WAZE_ERROR_MESSAGE } from '../src/lib/waze';

type ControllableNetInfo = {
  __setState: (state: {
    isConnected?: boolean | null;
    isInternetReachable?: boolean | null;
  }) => void;
};

const netInfoMock = NetInfo as unknown as ControllableNetInfo;

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

function makeRecord(overrides: Partial<PetRecord> = {}): PetRecord {
  return {
    id: 'rec-1',
    tutor: 'Maria',
    address: 'Rua A, 123',
    pets: ['Rex', 'Mimi'],
    pickupDate: '2026-12-03',
    pickupTime: '14:30',
    observations: null,
    paymentStatus: 'pago',
    paid: true,
    outstandingAmount: null,
    estimatedRoundTripDistanceKm: null,
    estimatedRoundTripDurationMin: null,
    pickupStatus: 'pendente',
    returnStatus: 'pendente',
    serviceStatus: null,
    createdAt: '2026-12-03T21:00:00.000Z',
    completed: false,
    ...overrides,
  };
}

function makeState(
  items: PetRecord[],
  overrides: Partial<AppState> = {},
): AppState {
  return { items, returningToStore: false, ...overrides };
}

function jsonResponse(payload: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => payload,
  } as unknown as Response;
}

function errorResponse(status: number, body: unknown): Response {
  return {
    ok: false,
    status,
    json: async () => body,
  } as unknown as Response;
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

const originalFetch = global.fetch;
const fetchMock = jest.fn();
const clients: QueryClient[] = [];

async function renderHome() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { staleTime: Infinity, gcTime: Infinity },
    },
  });
  clients.push(client);

  return render(
    <QueryClientProvider client={client}>
      <HomeScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(2026, 11, 3, 12, 0, 0));
  fetchMock.mockReset();
  mockPush.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(async () => {
  await cleanup();
  for (const client of clients) {
    client.clear();
  }
  clients.length = 0;
  global.fetch = originalFetch;
  jest.useRealTimers();
  jest.clearAllTimers();
});

describe('daily list screen', () => {
  it('shows the loading state until the first list result arrives', async () => {
    fetchMock.mockImplementation(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    );

    const view = await renderHome();

    expect(screen.getByText('Carregando cadastros...')).toBeOnTheScreen();
    expect(screen.getByTestId('records-loading')).toBeOnTheScreen();

    await act(async () => {
      await view.unmount();
    });
  });

  it('shows the empty state when there are no records at all', async () => {
    fetchMock.mockResolvedValue(jsonResponse(makeState([])));

    await renderHome();

    expect(
      await screen.findByText(
        'Não há pets agendados hoje',
      ),
    ).toBeOnTheScreen();
  });

  it('shows the first-load error and retries with the button', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 11, 3, 12, 0, 0));
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));

    await renderHome();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });

    expect(
      screen.getByText('Não foi possível carregar os cadastros.'),
    ).toBeOnTheScreen();

    const retry = screen.getByRole('button', { name: 'Tentar novamente' });
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(
      jsonResponse(makeState([makeRecord({ pickupStatus: 'a_caminho' })])),
    );

    await fireEvent.press(retry);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(5_000);
    });

    expect(screen.getByText('Rex · Mimi')).toBeOnTheScreen();
    expect(
      screen.queryByText('Não foi possível carregar os cadastros.'),
    ).toBeNull();
  });

  it('renders a populated card without mutating actions', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(makeState([makeRecord({ pickupStatus: 'a_caminho' })])),
    );

    await renderHome();

    expect(await screen.findByText('Rex · Mimi')).toBeOnTheScreen();
    expect(screen.getByText('Tutor: Maria')).toBeOnTheScreen();
    expect(screen.getByText('Rua A, 123')).toBeOnTheScreen();
    expect(screen.queryByTestId('record-observations-rec-1')).toBeNull();
    expect(screen.getAllByText('03/12/26').length).toBeGreaterThan(0);
    expect(screen.getByText('14:30')).toBeOnTheScreen();
    expect(screen.getByText('Em rota')).toBeOnTheScreen();
    expect(
      screen.getByText('Status: Retirada: a caminho'),
    ).toBeOnTheScreen();
    expect(
      screen.getByLabelText(
        'Rex e Mimi. Tutor: Maria. Em rota. Distância e tempo ida e volta: Estimativa indisponível. Status: Retirada: a caminho',
      ),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('record-estimate-rec-1')).toHaveTextContent(
      'Ida e volta: Estimativa indisponível',
    );

    // Card A7 owns mutations and card A8 owns Waze: neither exists yet.
    expect(screen.queryByText(/marcar/)).toBeNull();
    expect(screen.queryByText('Abrir no Waze')).toBeNull();
  });

  it('shows observations on the list card when the record has them', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        makeState([
          makeRecord({
            observations: 'Portão azul',
            pickupStatus: 'a_caminho',
          }),
        ]),
      ),
    );

    await renderHome();

    expect(await screen.findByText('Portão azul')).toBeOnTheScreen();
    expect(screen.getByTestId('record-observations-rec-1')).toHaveTextContent(
      'Portão azul',
    );
    expect(
      screen.getByLabelText(
        'Rex e Mimi. Tutor: Maria. Em rota. Distância e tempo ida e volta: Estimativa indisponível. Observações: Portão azul. Status: Retirada: a caminho',
      ),
    ).toBeOnTheScreen();
  });

  it('switches from Em andamento to Concluídas', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        makeState([
          makeRecord({ id: 'active-1', pets: ['Rex'] }),
          makeRecord({
            id: 'done-1',
            pets: ['Bidu'],
            pickupDate: '2026-12-03',
            pickupStatus: 'coletado',
            returnStatus: 'entregue',
            completed: true,
          }),
        ]),
      ),
    );

    await renderHome();

    expect(await screen.findByText('Rex')).toBeOnTheScreen();
    expect(screen.queryByText('Bidu')).toBeNull();
    expect(screen.getByLabelText('Concluídas, 1 cadastro')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('segment-concluded'));

    expect(screen.getByText('Bidu')).toBeOnTheScreen();
    expect(screen.queryByText('Rex')).toBeNull();
    expect(screen.getByText('Status: Concluído')).toBeOnTheScreen();
  });

  it('shows only pets scheduled for today', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        makeState([
          makeRecord({ id: 'tomorrow', pets: ['Mimi'], pickupDate: '2026-12-04' }),
          makeRecord({ id: 'today', pets: ['Rex'], pickupDate: '2026-12-03' }),
        ]),
      ),
    );

    await renderHome();

    expect(await screen.findByText('Rex')).toBeOnTheScreen();
    expect(screen.queryByText('Mimi')).toBeNull();
    expect(screen.getByText('Em andamento hoje')).toBeOnTheScreen();
  });

  it('shows the today empty state when there are only future or past records', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        makeState([
          makeRecord({ id: 'tomorrow', pickupDate: '2026-12-04' }),
          makeRecord({ id: 'yesterday', pickupDate: '2026-12-02' }),
        ]),
      ),
    );

    await renderHome();

    expect(await screen.findByText('Não há pets agendados hoje')).toBeOnTheScreen();
  });

  it('renders active records in priority order', async () => {
    function statusRecord(
      id: string,
      pickupStatus: PetRecord['pickupStatus'],
      returnStatus: PetRecord['returnStatus'],
    ) {
      return makeRecord({
        id,
        tutor: id,
        pets: [id],
        pickupStatus,
        returnStatus,
        completed: pickupStatus === 'coletado' && returnStatus === 'entregue',
      });
    }

    fetchMock.mockResolvedValue(
      jsonResponse(
        makeState([
          statusRecord('pending', 'pendente', 'pendente'),
          statusRecord('return', 'coletado', 'a_caminho'),
          statusRecord('pickup', 'a_caminho', 'pendente'),
          statusRecord('both', 'a_caminho', 'a_caminho'),
        ]),
      ),
    );

    await renderHome();

    expect(await screen.findByText('pickup')).toBeOnTheScreen();

    const cards = screen.getAllByTestId(/^record-card-/);
    expect(cards.map((card) => card.props.testID)).toEqual([
      'record-card-pickup',
      'record-card-both',
      'record-card-return',
      'record-card-pending',
    ]);
  });

  it('keeps the last data when a background refetch fails', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 11, 3, 12, 0, 0));
    fetchMock
      .mockResolvedValueOnce(jsonResponse(makeState([makeRecord()])))
      .mockRejectedValue(new TypeError('Network request failed'));

    await renderHome();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByText('Rex · Mimi')).toBeOnTheScreen();

    // The fallback poll now runs every 1 hour (realtime is primary).
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3_600_000);
    });

    expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
    expect(screen.getByText('Rex · Mimi')).toBeOnTheScreen();
    expect(
      screen.queryByText('Não foi possível carregar os cadastros.'),
    ).toBeNull();
  });

  it('navigates to the record detail when a card is pressed', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        makeState([makeRecord({ id: 'id com espaço/1', pets: ['Rex'] })]),
      ),
    );

    await renderHome();

    expect(await screen.findByText('Rex')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('record-card-id com espaço/1'));

    expect(mockPush).toHaveBeenCalledWith(
      '/record/id%20com%20espa%C3%A7o%2F1',
    );
  });

  it('shows a non-blocking offline banner over cached data and hides it online', async () => {
    fetchMock.mockResolvedValue(jsonResponse(makeState([makeRecord()])));

    await renderHome();

    expect(await screen.findByText('Rex · Mimi')).toBeOnTheScreen();
    expect(screen.queryByTestId('offline-banner')).toBeNull();

    await act(async () => {
      netInfoMock.__setState({
        isConnected: false,
        isInternetReachable: false,
      });
    });

    expect(screen.getByTestId('offline-banner')).toBeOnTheScreen();
    expect(
      screen.getByText('Sem conexão. Tentando reconectar...'),
    ).toBeOnTheScreen();
    // Cached data stays readable while offline; no full-screen error.
    expect(screen.getByText('Rex · Mimi')).toBeOnTheScreen();
    expect(
      screen.queryByText('Não foi possível carregar os cadastros.'),
    ).toBeNull();

    await act(async () => {
      netInfoMock.__setState({
        isConnected: true,
        isInternetReachable: true,
      });
    });

    expect(screen.queryByTestId('offline-banner')).toBeNull();
    expect(screen.getByText('Rex · Mimi')).toBeOnTheScreen();
  });
});

describe('returning to store toggle', () => {
  it('renders the Ativo badge and checked state when the server flag is true', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ items: [makeRecord()], returningToStore: true }),
    );

    await renderHome();

    expect(await screen.findByTestId('record-card-rec-1')).toBeOnTheScreen();
    const toggle = screen.getByTestId('returning-toggle');
    expect(toggle.props.accessibilityState).toMatchObject({
      checked: true,
      busy: false,
      disabled: false,
    });
    expect(screen.getByText('Ativo')).toBeOnTheScreen();
  });

  it('flips optimistically, disables while pending and settles on the server value', async () => {
    const gate = deferred<Response>();
    let state: AppState = makeState([makeRecord()]);
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        return gate.promise;
      }
      return Promise.resolve(jsonResponse(state));
    });

    await renderHome();
    await screen.findByTestId('record-card-rec-1');

    expect(
      screen.getByTestId('returning-toggle').props.accessibilityState,
    ).toMatchObject({ checked: false });

    await fireEvent.press(screen.getByTestId('returning-toggle'));
    await waitFor(() => {
      expect(screen.getByText('Atualizando...')).toBeOnTheScreen();
    });

    const pendingToggle = screen.getByTestId('returning-toggle');
    expect(pendingToggle.props.accessibilityState).toMatchObject({
      checked: true,
      busy: true,
      disabled: true,
    });
    expect(screen.queryByText('Ativo')).toBeNull();

    const patchCall = fetchMock.mock.calls.find(
      ([, init]) => (init as RequestInit | undefined)?.method === 'PATCH',
    );
    expect(patchCall).toBeDefined();
    expect(JSON.parse(patchCall![1].body as string)).toEqual({
      returningToStore: true,
    });

    state = { items: state.items, returningToStore: true };
    gate.resolve(jsonResponse({ returningToStore: true }));
    await waitFor(() => {
      expect(screen.queryByText('Atualizando...')).toBeNull();
    });

    const settledToggle = screen.getByTestId('returning-toggle');
    expect(settledToggle.props.accessibilityState).toMatchObject({
      checked: true,
      busy: false,
      disabled: false,
    });
    expect(screen.getByText('Ativo')).toBeOnTheScreen();
    expect(screen.queryByText('Atualizando...')).toBeNull();
  });

  it('rolls back and shows the error copy when the server rejects the toggle', async () => {
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        return Promise.resolve(
          errorResponse(500, {
            error: {
              code: 'INTERNAL_ERROR',
              message: 'Erro interno do servidor.',
            },
          }),
        );
      }
      return Promise.resolve(jsonResponse(makeState([makeRecord()])));
    });

    await renderHome();
    await screen.findByTestId('record-card-rec-1');

    await fireEvent.press(screen.getByTestId('returning-toggle'));
    await waitFor(() => {
      expect(
        screen.getByText(
          'Não foi possível atualizar o status de retorno à loja.',
        ),
      ).toBeOnTheScreen();
    });

    expect(
      screen.getByTestId('returning-toggle').props.accessibilityState,
    ).toMatchObject({ checked: false, busy: false, disabled: false });
    expect(screen.queryByText('Ativo')).toBeNull();
  });

  it('sends a single PATCH while the 2000 ms poll keeps running', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 11, 3, 12, 0, 0));
    let patchCount = 0;
    let state: AppState = makeState([makeRecord()]);

    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        patchCount += 1;
        state = { items: state.items, returningToStore: true };
        return Promise.resolve(jsonResponse({ returningToStore: true }));
      }
      return Promise.resolve(jsonResponse(state));
    });

    const view = await renderHome();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByTestId('record-card-rec-1')).toBeOnTheScreen();

    await act(async () => {
      fireEvent.press(screen.getByTestId('returning-toggle'));
      await jest.advanceTimersByTimeAsync(0);
    });

    await act(async () => {
      await jest.advanceTimersByTimeAsync(6_000);
    });

    expect(patchCount).toBe(1);
    expect(
      fetchMock.mock.calls.filter(
        ([, init]) => (init as RequestInit | undefined)?.method !== 'PATCH',
      ).length,
    ).toBeGreaterThan(1);
    expect(screen.getByText('Ativo')).toBeOnTheScreen();

    await act(async () => {
      await view.unmount();
    });
  });

  describe('Waze offer after activating returning to store', () => {
    const alertSpy = jest.spyOn(Alert, 'alert');

    beforeEach(() => {
      alertSpy.mockReset();
      alertSpy.mockImplementation(() => undefined);
    });

    afterAll(() => {
      alertSpy.mockRestore();
    });

    it('offers Waze only after the server confirms activation', async () => {
      const gate = deferred<Response>();
      let state: AppState = makeState([makeRecord()], {
        shopAddress: 'Rua Loja, 10',
      });
      fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
        if (init?.method === 'PATCH') {
          return gate.promise;
        }
        return Promise.resolve(jsonResponse(state));
      });

      await renderHome();
      await screen.findByTestId('record-card-rec-1');

      await fireEvent.press(screen.getByTestId('returning-toggle'));
      expect(alertSpy).not.toHaveBeenCalled();

      state = { ...state, returningToStore: true };
      gate.resolve(jsonResponse({ returningToStore: true }));

      await waitFor(() => {
        expect(alertSpy).toHaveBeenCalledTimes(1);
      });
      expect(alertSpy.mock.calls[0][0]).toBe(RETURNING_WAZE_TITLE);
      expect(
        (alertSpy.mock.calls[0][2] as Array<{ text: string }>).map(
          (button) => button.text,
        ),
      ).toEqual([RETURNING_WAZE_DISMISS, RETURNING_WAZE_CONFIRM]);
      expect(screen.getByText('Ativo')).toBeOnTheScreen();
    });

    it('does not offer Waze when deactivating', async () => {
      let state: AppState = makeState([makeRecord()], {
        returningToStore: true,
        shopAddress: 'Rua Loja, 10',
      });
      fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
        if (init?.method === 'PATCH') {
          state = { ...state, returningToStore: false };
          return Promise.resolve(jsonResponse({ returningToStore: false }));
        }
        return Promise.resolve(jsonResponse(state));
      });

      await renderHome();
      await screen.findByTestId('record-card-rec-1');
      expect(screen.getByText('Ativo')).toBeOnTheScreen();

      await fireEvent.press(screen.getByTestId('returning-toggle'));
      await waitFor(() => {
        expect(
          screen.getByTestId('returning-toggle').props.accessibilityState,
        ).toMatchObject({ checked: false });
      });

      expect(alertSpy).not.toHaveBeenCalled();
    });

    it('does not offer Waze when the server rejects activation', async () => {
      fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
        if (init?.method === 'PATCH') {
          return Promise.resolve(
            errorResponse(500, {
              error: {
                code: 'INTERNAL_ERROR',
                message: 'Erro interno do servidor.',
              },
            }),
          );
        }
        return Promise.resolve(
          jsonResponse(
            makeState([makeRecord()], { shopAddress: 'Rua Loja, 10' }),
          ),
        );
      });

      await renderHome();
      await screen.findByTestId('record-card-rec-1');
      await fireEvent.press(screen.getByTestId('returning-toggle'));

      await waitFor(() => {
        expect(
          screen.getByText(
            'Não foi possível atualizar o status de retorno à loja.',
          ),
        ).toBeOnTheScreen();
      });
      expect(alertSpy).not.toHaveBeenCalled();
    });

    it('does not offer Waze when the flag is already active on load', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(
          makeState([makeRecord()], {
            returningToStore: true,
            shopAddress: 'Rua Loja, 10',
          }),
        ),
      );

      await renderHome();
      expect(await screen.findByText('Ativo')).toBeOnTheScreen();
      expect(alertSpy).not.toHaveBeenCalled();
    });

    it('keeps returning active when the driver dismisses the offer', async () => {
      const gate = deferred<Response>();
      let state: AppState = makeState([makeRecord()], {
        shopAddress: 'Rua Loja, 10',
      });
      fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
        if (init?.method === 'PATCH') {
          return gate.promise;
        }
        return Promise.resolve(jsonResponse(state));
      });

      await renderHome();
      await screen.findByTestId('record-card-rec-1');
      await fireEvent.press(screen.getByTestId('returning-toggle'));

      state = { ...state, returningToStore: true };
      gate.resolve(jsonResponse({ returningToStore: true }));

      await waitFor(() => {
        expect(alertSpy).toHaveBeenCalledTimes(1);
      });
      await waitFor(() => {
        expect(screen.getByText('Ativo')).toBeOnTheScreen();
      });
      expect(
        screen.getByTestId('returning-toggle').props.accessibilityState,
      ).toMatchObject({ checked: true });
    });

    it('does not offer Waze without a shop address (older server or unset)', async () => {
      const gate = deferred<Response>();
      let state: AppState = makeState([makeRecord()]);
      fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
        if (init?.method === 'PATCH') {
          return gate.promise;
        }
        return Promise.resolve(jsonResponse(state));
      });

      await renderHome();
      await screen.findByTestId('record-card-rec-1');
      await fireEvent.press(screen.getByTestId('returning-toggle'));

      state = { ...state, returningToStore: true };
      gate.resolve(jsonResponse({ returningToStore: true }));

      await waitFor(() => {
        expect(screen.getByText('Ativo')).toBeOnTheScreen();
      });
      expect(alertSpy).not.toHaveBeenCalled();
    });

    it('does not open a second dialog on double tap while pending', async () => {
      const gate = deferred<Response>();
      let state: AppState = makeState([makeRecord()], {
        shopAddress: 'Rua Loja, 10',
      });
      fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
        if (init?.method === 'PATCH') {
          return gate.promise;
        }
        return Promise.resolve(jsonResponse(state));
      });

      await renderHome();
      await screen.findByTestId('record-card-rec-1');

      await act(async () => {
        fireEvent.press(screen.getByTestId('returning-toggle'));
        fireEvent.press(screen.getByTestId('returning-toggle'));
        fireEvent.press(screen.getByTestId('returning-toggle'));
      });

      expect(
        fetchMock.mock.calls.filter(
          ([, init]) => (init as RequestInit | undefined)?.method === 'PATCH',
        ),
      ).toHaveLength(1);

      state = { ...state, returningToStore: true };
      gate.resolve(jsonResponse({ returningToStore: true }));

      await waitFor(() => {
        expect(alertSpy).toHaveBeenCalledTimes(1);
      });
    });

    it('opens Waze from the confirm action', async () => {
      const openUrl = jest
        .spyOn(Linking, 'openURL')
        .mockResolvedValue(undefined as never);
      const gate = deferred<Response>();
      let state: AppState = makeState([makeRecord()], {
        shopAddress: 'Rua Loja, 10',
      });
      fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
        if (init?.method === 'PATCH') {
          return gate.promise;
        }
        return Promise.resolve(jsonResponse(state));
      });

      await renderHome();
      await screen.findByTestId('record-card-rec-1');
      await fireEvent.press(screen.getByTestId('returning-toggle'));

      state = { ...state, returningToStore: true };
      gate.resolve(jsonResponse({ returningToStore: true }));

      await waitFor(() => {
        expect(alertSpy).toHaveBeenCalledTimes(1);
      });

      const confirm = (
        alertSpy.mock.calls[0][2] as Array<{ onPress?: () => void }>
      )[1];
      await act(async () => {
        confirm.onPress?.();
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(openUrl).toHaveBeenCalledWith(
        'waze://?q=Rua%20Loja%2C%2010&navigate=yes',
      );
      await waitFor(() => {
        expect(screen.getByText('Ativo')).toBeOnTheScreen();
      });
      openUrl.mockRestore();
    });

    it('shows the Waze error after a failed open and keeps returning active', async () => {
      const openUrl = jest
        .spyOn(Linking, 'openURL')
        .mockRejectedValue(new Error('blocked'));
      const gate = deferred<Response>();
      let state: AppState = makeState([makeRecord()], {
        shopAddress: 'Rua Loja, 10',
      });
      fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
        if (init?.method === 'PATCH') {
          return gate.promise;
        }
        return Promise.resolve(jsonResponse(state));
      });

      await renderHome();
      await screen.findByTestId('record-card-rec-1');
      await fireEvent.press(screen.getByTestId('returning-toggle'));

      state = { ...state, returningToStore: true };
      gate.resolve(jsonResponse({ returningToStore: true }));

      await waitFor(() => {
        expect(alertSpy).toHaveBeenCalledTimes(1);
      });

      const confirm = (
        alertSpy.mock.calls[0][2] as Array<{ onPress?: () => void }>
      )[1];
      await act(async () => {
        confirm.onPress?.();
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(openUrl).toHaveBeenCalled();
      expect(alertSpy).toHaveBeenLastCalledWith(WAZE_ERROR_MESSAGE);
      await waitFor(() => {
        expect(screen.getByText('Ativo')).toBeOnTheScreen();
      });
      openUrl.mockRestore();
    });
  });

  it('shows the numbered saved order, distance to next stop and total', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/routes/metrics')) {
        return jsonResponse({
          method: 'haversine_straight_line',
          distanceMetric: 'haversine_straight_line',
          totalDistanceKm: 3.5,
          totalDurationMin: null,
          excludedFromTotalCount: 0,
          stops: [
            {
              recordId: 'rec-1',
              kind: 'pickup',
              sequence: 1,
              distanceToNextKm: 1.5,
              durationToNextMin: null,
              excludedFromTotal: false,
            },
            {
              recordId: 'rec-2',
              kind: 'pickup',
              sequence: 2,
              distanceToNextKm: null,
              durationToNextMin: null,
              excludedFromTotal: false,
            },
          ],
        });
      }
      return jsonResponse(
        makeState(
          [
            makeRecord({ id: 'rec-2', pets: ['Nina'], pickupTime: '11:00' }),
            makeRecord({ id: 'rec-1', pets: ['Rex'] }),
          ],
          {
            routePlan: {
              routeDate: '2026-12-03',
              version: 1,
              source: 'manual',
              updatedAt: '2026-12-03T17:00:00.000Z',
              origin: 'shop',
              stops: [
                {
                  sequence: 1,
                  recordId: 'rec-1',
                  kind: 'pickup',
                  pickupTime: '14:30',
                  hasCoordinates: true,
                  excludedFromTotal: false,
                },
                {
                  sequence: 2,
                  recordId: 'rec-2',
                  kind: 'pickup',
                  pickupTime: '11:00',
                  hasCoordinates: true,
                  excludedFromTotal: false,
                },
              ],
            },
          },
        ),
      );
    });

    await renderHome();
    expect(await screen.findByTestId('route-sequence-1')).toBeOnTheScreen();
    expect(screen.getByTestId('route-sequence-2')).toBeOnTheScreen();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(300);
    });

    expect(screen.getByText(/3,5 km em linha reta|3.5 km em linha reta/)).toBeOnTheScreen();
    expect(screen.getByText(/Cerca de 1,5 km até a próxima parada|Cerca de 1.5 km até a próxima parada/)).toBeOnTheScreen();
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).includes('/routes/metrics')),
    ).toHaveLength(1);
  });
});
