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
import { Linking } from 'react-native';

import RecordDetailScreen from '../app/record/[id]';
import type { AppState, PetRecord } from '../src/api/types';

type ControllableNetInfo = {
  __setState: (state: {
    isConnected?: boolean | null;
    isInternetReachable?: boolean | null;
  }) => void;
};

const netInfoMock = NetInfo as unknown as ControllableNetInfo;

const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockCanGoBack = jest.fn(() => true);
let mockParams: { id?: string | string[] } = { id: 'rec-1' };

jest.mock('expo-router', () => {
  const React = require('react');
  const { Text } = require('react-native');

  return {
    Stack: {
      Screen: ({ options }: { options?: { title?: string } }) =>
        React.createElement(
          Text,
          { testID: 'stack-screen-title' },
          options?.title ?? '',
        ),
    },
    useRouter: () => ({
      back: mockBack,
      replace: mockReplace,
      canGoBack: mockCanGoBack,
    }),
    useLocalSearchParams: () => mockParams,
  };
});

function makeRecord(overrides: Partial<PetRecord> = {}): PetRecord {
  return {
    id: 'rec-1',
    tutor: 'Maria',
    address: 'Rua A, 123',
    pets: ['Rex', 'Mimi'],
    pickupDate: '2026-12-03',
    pickupTime: '14:30',
    observations: 'Cobrir ao sair',
    paymentStatus: 'pendente',
    paid: false,
    outstandingAmount: 1234.56,
    estimatedRoundTripDistanceKm: null,
    estimatedRoundTripDurationMin: null,
    pickupStatus: 'a_caminho',
    returnStatus: 'pendente',
    serviceStatus: null,
    createdAt: '2026-12-03T21:00:00.000Z',
    completed: false,
    ...overrides,
  };
}

function makeState(items: PetRecord[]): AppState {
  return { items, returningToStore: false };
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
const openURLMock = Linking.openURL as jest.MockedFunction<
  typeof Linking.openURL
>;

async function renderDetail(id?: string | string[]) {
  mockParams = { id };

  const client = new QueryClient({
    defaultOptions: {
      queries: { staleTime: Infinity, gcTime: Infinity },
    },
  });
  clients.push(client);

  return render(
    <QueryClientProvider client={client}>
      <RecordDetailScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  mockBack.mockReset();
  mockReplace.mockReset();
  mockCanGoBack.mockReset();
  mockCanGoBack.mockReturnValue(true);
  mockParams = { id: 'rec-1' };
  openURLMock.mockReset();
  openURLMock.mockResolvedValue(undefined);
  global.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(async () => {
  // Let TanStack Query's batched notifications settle inside act() before the
  // tree is unmounted, otherwise the last flush can land outside the test.
  jest.useRealTimers();
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  await cleanup();
  for (const client of clients) {
    client.clear();
  }
  clients.length = 0;
  global.fetch = originalFetch;
  jest.useRealTimers();
  jest.clearAllTimers();
});

describe('record detail screen', () => {
  it('shows the loading state until the list result arrives', async () => {
    fetchMock.mockImplementation(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    );

    const view = await renderDetail('rec-1');

    expect(screen.getByText('Carregando cadastro...')).toBeOnTheScreen();
    expect(screen.getByTestId('record-detail-loading')).toBeOnTheScreen();
    expect(screen.getByTestId('stack-screen-title')).toHaveTextContent('Detalhe');

    await act(async () => {
      await view.unmount();
    });
  });

  it('renders every detail field for a found record', async () => {
    fetchMock.mockResolvedValue(jsonResponse(makeState([makeRecord()])));

    await renderDetail('rec-1');

    expect(await screen.findByTestId('record-detail')).toBeOnTheScreen();
    expect(screen.getByTestId('stack-screen-title')).toHaveTextContent(
      'Rex · Mimi',
    );

    expect(screen.getByText('Pets')).toBeOnTheScreen();
    expect(screen.getByText('Rex')).toBeOnTheScreen();
    expect(screen.getByText('Mimi')).toBeOnTheScreen();
    expect(screen.getByLabelText('Pets: Rex e Mimi')).toBeOnTheScreen();

    expect(screen.getByText('Tutor')).toBeOnTheScreen();
    expect(screen.getByText('Maria')).toBeOnTheScreen();

    expect(screen.getByText('Endereço')).toBeOnTheScreen();
    expect(screen.getAllByText('Rua A, 123').length).toBeGreaterThan(0);

    expect(screen.getByText('Data da coleta')).toBeOnTheScreen();
    expect(screen.getByText('03/12/26')).toBeOnTheScreen();
    expect(screen.getByText('Horário da coleta')).toBeOnTheScreen();
    expect(screen.getAllByText('14:30').length).toBeGreaterThan(0);

    expect(screen.getByText('Observações')).toBeOnTheScreen();
    expect(screen.getByText('Cobrir ao sair')).toBeOnTheScreen();

    expect(screen.getByText('Pagamento')).toBeOnTheScreen();
    expect(screen.getByText('Pendente')).toBeOnTheScreen();
    expect(screen.getByText('Valor pendente')).toBeOnTheScreen();
    expect(screen.getByText('R$ 1.234,56')).toBeOnTheScreen();

    expect(screen.getByText('Em rota')).toBeOnTheScreen();
    expect(screen.getByText('Status: Retirada: a caminho')).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Voltar para Pets do dia' }),
    ).toBeOnTheScreen();

    // Card A7 adds the status transitions in the detail; the global toggle
    // lives on the daily list and card A8 owns Waze.
    expect(
      screen.getByRole('button', { name: 'Retirada: marcar coletado' }),
    ).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Devolução: marcar a caminho' }),
    ).toBeOnTheScreen();
    expect(screen.queryByText('Retornando a loja')).toBeNull();
    expect(
      screen.getByRole('button', {
        name: 'Abrir endereço no Waze: Rua A, 123',
      }),
    ).toBeOnTheScreen();
  });

  it('shows the completed note and no Em rota badge for a completed record', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        makeState([
          makeRecord({
            pickupStatus: 'coletado',
            returnStatus: 'entregue',
            completed: true,
            paymentStatus: 'pago',
            paid: true,
            outstandingAmount: null,
            observations: null,
          }),
        ]),
      ),
    );

    await renderDetail('rec-1');

    expect(await screen.findByTestId('record-detail')).toBeOnTheScreen();
    expect(screen.getByText('Status: Concluído')).toBeOnTheScreen();
    expect(
      screen.getByText('Retirada coletada · Devolução entregue'),
    ).toBeOnTheScreen();
    expect(screen.queryByText('Em rota')).toBeNull();
    expect(screen.getByText('Pago')).toBeOnTheScreen();
    expect(screen.queryByText('Valor pendente')).toBeNull();
    expect(screen.getByText('Nenhuma observação')).toBeOnTheScreen();
    // Completed records are read-only: no transition controls at all.
    expect(screen.queryByTestId('status-actions')).toBeNull();
    expect(screen.queryByText(/marcar/i)).toBeNull();
  });

  it('shows the not-found state when the id is absent from the list', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(makeState([makeRecord({ id: 'another-record' })])),
    );

    await renderDetail('missing-id');

    expect(
      await screen.findByText('Registro não encontrado.'),
    ).toBeOnTheScreen();
    expect(
      screen.getByText('Ele pode ter sido removido pela recepção.'),
    ).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Voltar para Pets do dia' }),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('stack-screen-title')).toHaveTextContent('Detalhe');
  });

  it('shows a first-load error and retries with the same query', async () => {
    jest.useFakeTimers();
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));

    await renderDetail('rec-1');

    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });

    expect(
      screen.getByText('Não foi possível carregar o cadastro.'),
    ).toBeOnTheScreen();

    fetchMock.mockReset();
    fetchMock.mockResolvedValue(jsonResponse(makeState([makeRecord()])));

    await fireEvent.press(
      screen.getByRole('button', { name: 'Tentar novamente' }),
    );

    await act(async () => {
      await jest.advanceTimersByTimeAsync(5_000);
    });

    expect(screen.getByTestId('record-detail')).toBeOnTheScreen();
    expect(
      screen.queryByText('Não foi possível carregar o cadastro.'),
    ).toBeNull();
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
  ])('shows not-found when the id param is %s', async (_label, id) => {
    fetchMock.mockResolvedValue(jsonResponse(makeState([makeRecord()])));

    await renderDetail(id);

    expect(
      await screen.findByText('Registro não encontrado.'),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('stack-screen-title')).toHaveTextContent('Detalhe');

    // The list still resolves in the background; wait for that update so it
    // happens inside the test instead of after unmount.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  });

  it('keeps the record on screen when a background refetch fails', async () => {
    jest.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(jsonResponse(makeState([makeRecord()])))
      .mockRejectedValue(new TypeError('Network request failed'));

    await renderDetail('rec-1');

    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByTestId('record-detail')).toBeOnTheScreen();

    // The fallback poll now runs every 1 hour (realtime is primary).
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3_600_000);
    });

    expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
    expect(screen.getByTestId('record-detail')).toBeOnTheScreen();
    expect(
      screen.queryByText('Não foi possível carregar o cadastro.'),
    ).toBeNull();
  });

  it('calls router.back() when there is in-app history', async () => {
    fetchMock.mockResolvedValue(jsonResponse(makeState([makeRecord()])));
    mockCanGoBack.mockReturnValue(true);

    await renderDetail('rec-1');

    await fireEvent.press(
      await screen.findByRole('button', { name: 'Voltar para Pets do dia' }),
    );

    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('replaces the route with home when opened by a deep link', async () => {
    fetchMock.mockResolvedValue(jsonResponse(makeState([makeRecord()])));
    mockCanGoBack.mockReturnValue(false);

    await renderDetail('rec-1');

    await fireEvent.press(
      await screen.findByRole('button', { name: 'Voltar para Pets do dia' }),
    );

    expect(mockReplace).toHaveBeenCalledWith('/');
    expect(mockBack).not.toHaveBeenCalled();
  });
});

describe('record status actions', () => {
  it.each([
    {
      label: 'pickup pendente',
      overrides: { pickupStatus: 'pendente' } as Partial<PetRecord>,
      button: 'Retirada: marcar a caminho',
      hidden: ['Retirada: marcar coletado', 'Retirada: coletado'],
    },
    {
      label: 'pickup a caminho',
      overrides: { pickupStatus: 'a_caminho' } as Partial<PetRecord>,
      button: 'Retirada: marcar coletado',
      hidden: ['Retirada: marcar a caminho', 'Retirada: coletado'],
    },
  ])('shows only the next pickup control for $label', async ({ overrides, button, hidden }) => {
    fetchMock.mockResolvedValue(
      jsonResponse(makeState([makeRecord(overrides)])),
    );

    await renderDetail('rec-1');
    expect(await screen.findByTestId('record-detail')).toBeOnTheScreen();

    expect(screen.getByRole('button', { name: button })).toBeOnTheScreen();
    for (const text of hidden) {
      expect(screen.queryByText(text)).toBeNull();
    }
  });

  it('shows the pickup done text and no pickup button when collected', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        makeState([makeRecord({ pickupStatus: 'coletado' })]),
      ),
    );

    await renderDetail('rec-1');
    expect(await screen.findByTestId('record-detail')).toBeOnTheScreen();

    expect(await screen.findByText('Retirada: coletado')).toBeOnTheScreen();
    expect(screen.queryByText('Retirada: marcar a caminho')).toBeNull();
    expect(screen.queryByText('Retirada: marcar coletado')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Devolução: marcar a caminho' }),
    ).toBeOnTheScreen();
  });

  it.each([
    {
      label: 'return pendente',
      overrides: { pickupStatus: 'coletado' } as Partial<PetRecord>,
      button: 'Devolução: marcar a caminho',
      hidden: ['Devolução: marcar entregue', 'Devolução: entregue'],
    },
    {
      label: 'return a caminho',
      overrides: { returnStatus: 'a_caminho' } as Partial<PetRecord>,
      button: 'Devolução: marcar entregue',
      hidden: ['Devolução: marcar a caminho', 'Devolução: entregue'],
    },
  ])('shows only the next return control for $label', async ({ overrides, button, hidden }) => {
    fetchMock.mockResolvedValue(
      jsonResponse(makeState([makeRecord(overrides)])),
    );

    await renderDetail('rec-1');
    expect(await screen.findByTestId('record-detail')).toBeOnTheScreen();

    expect(screen.getByRole('button', { name: button })).toBeOnTheScreen();
    for (const text of hidden) {
      expect(screen.queryByText(text)).toBeNull();
    }
  });

  it('shows the return done text and no return button when delivered', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        makeState([
          makeRecord({ pickupStatus: 'a_caminho', returnStatus: 'entregue' }),
        ]),
      ),
    );

    await renderDetail('rec-1');
    expect(await screen.findByTestId('record-detail')).toBeOnTheScreen();

    expect(await screen.findByText('Devolução: entregue')).toBeOnTheScreen();
    expect(screen.queryByText('Devolução: marcar a caminho')).toBeNull();
    expect(screen.queryByText('Devolução: marcar entregue')).toBeNull();
  });

  it('shows the in-flight label, disables every control and keeps the optimistic status', async () => {
    const gate = deferred<Response>();
    let listState = makeState([makeRecord({ pickupStatus: 'pendente' })]);
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        return gate.promise;
      }
      return Promise.resolve(jsonResponse(listState));
    });

    await renderDetail('rec-1');
    await screen.findByTestId('record-detail');

    await fireEvent.press(
      screen.getByRole('button', { name: 'Retirada: marcar a caminho' }),
    );
    await waitFor(() => {
      expect(screen.getByText('Atualizando status...')).toBeOnTheScreen();
    });

    expect(screen.getByText('Status: Retirada: a caminho')).toBeOnTheScreen();

    const pickupButton = screen.getByTestId('pickup-status-action');
    const returnButton = screen.getByRole('button', {
      name: 'Devolução: marcar a caminho',
    });
    expect(pickupButton.props.accessibilityState).toMatchObject({
      disabled: true,
      busy: true,
    });
    expect(returnButton.props.accessibilityState).toMatchObject({
      disabled: true,
    });

    listState = makeState([makeRecord({ pickupStatus: 'a_caminho' })]);
    gate.resolve(jsonResponse({ record: makeRecord({ pickupStatus: 'a_caminho' }) }));
    await waitFor(() => {
      expect(screen.queryByText('Atualizando status...')).toBeNull();
    });

    expect(
      screen.getByRole('button', { name: 'Retirada: marcar coletado' }),
    ).toBeOnTheScreen();
    expect(screen.getByText('Status: Retirada: a caminho')).toBeOnTheScreen();
  });

  it('rolls back on 422, shows the generic and field messages and keeps the previous status', async () => {
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        return Promise.resolve(
          errorResponse(422, {
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Não foi possível atualizar o status.',
              fields: {
                pickupStatus: 'Transição de status de retirada inválida.',
              },
            },
          }),
        );
      }
      return Promise.resolve(
        jsonResponse(makeState([makeRecord({ pickupStatus: 'pendente' })])),
      );
    });

    await renderDetail('rec-1');
    await screen.findByTestId('record-detail');

    await fireEvent.press(
      screen.getByRole('button', { name: 'Retirada: marcar a caminho' }),
    );
    await waitFor(() => {
      expect(
        screen.getByText('Não foi possível atualizar o status.'),
      ).toBeOnTheScreen();
    });

    expect(
      screen.getByText('Transição de status de retirada inválida.'),
    ).toBeOnTheScreen();
    expect(screen.getByText('Status: Pendente')).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Retirada: marcar a caminho' }),
    ).toBeOnTheScreen();
    expect(screen.queryByText('Status: Retirada: a caminho')).toBeNull();
  });

  it('shows a 404 message without swallowing it', async () => {
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        return Promise.resolve(
          errorResponse(404, {
            error: { code: 'NOT_FOUND', message: 'Cadastro não encontrado.' },
          }),
        );
      }
      return Promise.resolve(
        jsonResponse(makeState([makeRecord({ pickupStatus: 'pendente' })])),
      );
    });

    await renderDetail('rec-1');
    await screen.findByTestId('record-detail');

    await fireEvent.press(
      screen.getByRole('button', { name: 'Retirada: marcar a caminho' }),
    );
    await waitFor(() => {
      expect(
        screen.getByText('Não foi possível atualizar o status.'),
      ).toBeOnTheScreen();
    });

    expect(screen.getByText('Cadastro não encontrado.')).toBeOnTheScreen();
    expect(screen.getByText('Status: Pendente')).toBeOnTheScreen();
  });

  it('applies the server response and updates the control after success', async () => {
    let patched = false;
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        patched = true;
        return Promise.resolve(
          jsonResponse({ record: makeRecord({ pickupStatus: 'a_caminho' }) }),
        );
      }
      return Promise.resolve(
        jsonResponse(
          makeState([
            makeRecord({ pickupStatus: patched ? 'a_caminho' : 'pendente' }),
          ]),
        ),
      );
    });

    await renderDetail('rec-1');
    await screen.findByTestId('record-detail');

    await fireEvent.press(
      screen.getByRole('button', { name: 'Retirada: marcar a caminho' }),
    );
    await waitFor(() => {
      expect(
        screen.getByText('Status: Retirada: a caminho'),
      ).toBeOnTheScreen();
    });

    expect(
      screen.getByRole('button', { name: 'Retirada: marcar coletado' }),
    ).toBeOnTheScreen();
    expect(screen.queryByText('Atualizando status...')).toBeNull();
    expect(
      screen.queryByText('Não foi possível atualizar o status.'),
    ).toBeNull();
  });
});

describe('Waze action', () => {
  it('shows the address action and opens the Waze app deep link', async () => {
    fetchMock.mockResolvedValue(jsonResponse(makeState([makeRecord()])));

    await renderDetail('rec-1');

    const wazeButton = await screen.findByRole('button', {
      name: 'Abrir endereço no Waze: Rua A, 123',
    });
    expect(screen.getByText('Abrir no Waze')).toBeOnTheScreen();

    await fireEvent.press(wazeButton);

    await waitFor(() => {
      expect(openURLMock).toHaveBeenCalledTimes(1);
    });
    expect(openURLMock).toHaveBeenCalledWith(
      'waze://?q=Rua%20A%2C%20123&navigate=yes',
    );
    expect(
      screen.queryByText('Não foi possível abrir o Waze.'),
    ).toBeNull();
  });

  it('falls back to the web URL when the deep link is rejected', async () => {
    fetchMock.mockResolvedValue(jsonResponse(makeState([makeRecord()])));
    openURLMock.mockImplementation((url) =>
      url.startsWith('waze://')
        ? Promise.reject(new Error('No Activity found to handle Intent'))
        : Promise.resolve(),
    );

    await renderDetail('rec-1');

    await fireEvent.press(
      await screen.findByRole('button', {
        name: 'Abrir endereço no Waze: Rua A, 123',
      }),
    );

    await waitFor(() => {
      expect(openURLMock).toHaveBeenCalledTimes(2);
    });
    expect(openURLMock.mock.calls.map(([url]) => url)).toEqual([
      'waze://?q=Rua%20A%2C%20123&navigate=yes',
      'https://waze.com/ul?q=Rua%20A%2C%20123',
    ]);
    expect(
      screen.queryByText('Não foi possível abrir o Waze.'),
    ).toBeNull();
  });

  it('shows the inline error and keeps the screen when both URLs fail', async () => {
    fetchMock.mockResolvedValue(jsonResponse(makeState([makeRecord()])));
    openURLMock.mockRejectedValue(new Error('failed'));

    await renderDetail('rec-1');

    await fireEvent.press(
      await screen.findByRole('button', {
        name: 'Abrir endereço no Waze: Rua A, 123',
      }),
    );

    expect(
      await screen.findByText('Não foi possível abrir o Waze.'),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('record-detail')).toBeOnTheScreen();
    expect(openURLMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['empty', ''],
    ['whitespace', '   '],
  ])('hides the action when the address is %s', async (_label, address) => {
    fetchMock.mockResolvedValue(
      jsonResponse(makeState([makeRecord({ address })])),
    );

    await renderDetail('rec-1');
    expect(await screen.findByTestId('record-detail')).toBeOnTheScreen();

    expect(screen.queryByTestId('waze-action')).toBeNull();
    expect(screen.queryByText('Abrir no Waze')).toBeNull();
  });

  it('shows the offline banner over cached detail and hides it online', async () => {
    fetchMock.mockResolvedValue(jsonResponse(makeState([makeRecord()])));

    await renderDetail('rec-1');
    expect(await screen.findByTestId('record-detail')).toBeOnTheScreen();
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
    // Cached record stays readable; no full-screen error is introduced.
    expect(screen.getByText('Maria')).toBeOnTheScreen();
    expect(
      screen.queryByText('Não foi possível carregar o cadastro.'),
    ).toBeNull();

    await act(async () => {
      netInfoMock.__setState({
        isConnected: true,
        isInternetReachable: true,
      });
    });

    expect(screen.queryByTestId('offline-banner')).toBeNull();
    expect(screen.getByTestId('record-detail')).toBeOnTheScreen();
  });
});
