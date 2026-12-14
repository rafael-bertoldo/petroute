import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react-native';

import RecordDetailScreen from '../app/record/[id]';
import type { AppState, PetRecord } from '../src/api/types';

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

function jsonResponse(payload: AppState): Response {
  return {
    ok: true,
    status: 200,
    json: async () => payload,
  } as unknown as Response;
}

const originalFetch = global.fetch;
const fetchMock = jest.fn();
const clients: QueryClient[] = [];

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
    expect(screen.getByText('Rua A, 123')).toBeOnTheScreen();

    expect(screen.getByText('Data da coleta')).toBeOnTheScreen();
    expect(screen.getByText('03/12/26')).toBeOnTheScreen();
    expect(screen.getByText('Horário da coleta')).toBeOnTheScreen();
    expect(screen.getByText('14:30')).toBeOnTheScreen();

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

    // Card A7 owns actions and card A8 owns Waze: neither exists yet.
    expect(screen.queryByText(/marcar/i)).toBeNull();
    expect(screen.queryByText('Retornando a loja')).toBeNull();
    expect(screen.queryByText('Abrir no Waze')).toBeNull();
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

    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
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
