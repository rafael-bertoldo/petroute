import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';

import HomeScreen from '../app/index';
import type { AppState, PetRecord } from '../src/api/types';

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
        'Nenhum cadastro ainda. Volte à recepção para cadastrar.',
      ),
    ).toBeOnTheScreen();
  });

  it('shows the first-load error and retries with the button', async () => {
    jest.useFakeTimers();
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
    expect(screen.getByText('Data da coleta')).toBeOnTheScreen();
    expect(screen.getAllByText('03/12/26').length).toBeGreaterThan(0);
    expect(screen.getByText('Horário da coleta')).toBeOnTheScreen();
    expect(screen.getByText('14:30')).toBeOnTheScreen();
    expect(screen.getByText('Em rota')).toBeOnTheScreen();
    expect(
      screen.getByText('Status: Retirada: a caminho'),
    ).toBeOnTheScreen();
    expect(
      screen.getByLabelText(
        'Rex e Mimi. Tutor: Maria. Em rota. Status: Retirada: a caminho',
      ),
    ).toBeOnTheScreen();

    // Card A7 owns mutations and card A8 owns Waze: neither exists yet.
    expect(screen.queryByText(/marcar/)).toBeNull();
    expect(screen.queryByText('Abrir no Waze')).toBeNull();
  });

  it('switches from Em andamento to Concluídas', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        makeState([
          makeRecord({ id: 'active-1', pets: ['Rex'] }),
          makeRecord({
            id: 'done-1',
            pets: ['Bidu'],
            pickupDate: '2026-12-04',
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

  it('lists dates ascending and switches the selected date', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        makeState([
          makeRecord({ id: 'day-2', pets: ['Mimi'], pickupDate: '2026-12-04' }),
          makeRecord({ id: 'day-1', pets: ['Rex'], pickupDate: '2026-12-03' }),
        ]),
      ),
    );

    await renderHome();

    expect(await screen.findByText('Rex')).toBeOnTheScreen();
    expect(screen.queryByText('Mimi')).toBeNull();

    const chips = screen.getAllByTestId(/^date-chip-/);
    expect(chips.map((chip) => chip.props.testID)).toEqual([
      'date-chip-2026-12-03',
      'date-chip-2026-12-04',
    ]);

    await fireEvent.press(screen.getByTestId('date-chip-2026-12-04'));

    expect(screen.getByText('Mimi')).toBeOnTheScreen();
    expect(screen.queryByText('Rex')).toBeNull();
    expect(
      screen.queryByText('Nenhum cadastro ativo nesta data.'),
    ).toBeNull();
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
    fetchMock
      .mockResolvedValueOnce(jsonResponse(makeState([makeRecord()])))
      .mockRejectedValue(new TypeError('Network request failed'));

    await renderHome();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByText('Rex · Mimi')).toBeOnTheScreen();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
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
});
