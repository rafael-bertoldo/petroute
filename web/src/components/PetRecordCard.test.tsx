// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PetRecord } from '../types';

const notifyReturnReadyMock = vi.hoisted(() => vi.fn());
const updateRecordDetailsMock = vi.hoisted(() => vi.fn());
vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return {
    ...actual,
    notifyReturnReady: notifyReturnReadyMock,
    updateRecordDetails: updateRecordDetailsMock,
  };
});

import PetRecordCard from './PetRecordCard';

const record: PetRecord = {
  id: 'record-1',
  tutor: 'Ana',
  address: 'Rua das Flores, 10',
  cep: null,
  pets: ['Rex'],
  pickupDate: '2026-12-03',
  pickupTime: '14:30',
  observations: null,
  paid: true,
  paymentStatus: 'pago',
  outstandingAmount: null,
  createdAt: '2026-12-03T12:00:00.000Z',
  pickupStatus: 'coletado',
  returnStatus: 'entregue',
  completed: true,
  estimatedDistanceKm: 12.3,
  estimatedDurationMin: 25,
  estimatedRoundTripDistanceKm: 24.6,
  estimatedRoundTripDurationMin: 50,
  estimatedOriginAddress: 'Loja PetRoute',
  estimatedProvider: 'osrm-nominatim',
};

afterEach(() => {
  cleanup();
  notifyReturnReadyMock.mockReset();
  notifyReturnReadyMock.mockResolvedValue(undefined);
  updateRecordDetailsMock.mockReset();
  updateRecordDetailsMock.mockImplementation(async (_id: string, patch: unknown) => ({
    ...record,
    ...(patch as object),
  }));
});

describe('PetRecordCard primary identity', () => {
  it('shows pet names as the main heading and the tutor as secondary text', () => {
    render(<PetRecordCard record={{ ...record, pets: ['Rex', 'Lua'] }} onStatusChange={vi.fn(async () => undefined)} />);

    expect(screen.getByRole('heading', { name: 'Rex · Lua' })).toBeTruthy();
    expect(screen.getByText('Tutor: Ana')).toBeTruthy();
  });
});

describe('PetRecordCard active trip emphasis', () => {
  it('shows persistent text and visual emphasis while in transit', () => {
    const activeRecord = { ...record, pickupStatus: 'a_caminho' as const, returnStatus: 'pendente' as const, completed: false };
    const { container, rerender } = render(
      <PetRecordCard record={activeRecord} onStatusChange={vi.fn(async () => undefined)} />,
    );

    expect(screen.getByText('Em rota')).not.toBeNull();
    expect(container.querySelector('.record-card-active-trip')).not.toBeNull();

    rerender(
      <PetRecordCard
        record={{ ...activeRecord, pickupStatus: 'coletado', returnStatus: 'pendente', completed: false }}
        onStatusChange={vi.fn(async () => undefined)}
      />,
    );

    expect(screen.queryByText('Em rota')).toBeNull();
    expect(container.querySelector('.record-card-active-trip')).toBeNull();
  });
});

describe('PetRecordCard operational status', () => {
  it('renders em_servico text', () => {
    render(<PetRecordCard record={{ ...record, pickupStatus: 'coletado', returnStatus: 'pendente', completed: false, serviceStatus: 'em_servico' }} editable onStatusChange={vi.fn(async () => undefined)} />);
    expect(screen.getByText('Status: Em serviço')).toBeTruthy();
  });

  it('renders concluded text', () => {
    render(<PetRecordCard record={record} readOnly onStatusChange={vi.fn(async () => undefined)} />);
    expect(screen.getByText('Status: Concluído')).toBeTruthy();
  });
});

describe('PetRecordCard US-03 card states and icon editing', () => {
  it('derives the card state class without changing the operational status', () => {
    const cases = [
      { record: { ...record, completed: true }, className: 'record-card--completed' },
      { record: { ...record, pickupStatus: 'coletado' as const, returnStatus: 'a_caminho' as const, completed: false }, className: 'record-card--return-transit' },
      { record: { ...record, pickupStatus: 'coletado' as const, returnStatus: 'pendente' as const, serviceStatus: 'em_servico' as const, completed: false }, className: 'record-card--in-service' },
      { record: { ...record, pickupStatus: 'coletado' as const, returnStatus: 'pendente' as const, completed: false }, className: 'record-card--collected' },
      { record: { ...record, pickupStatus: 'a_caminho' as const, returnStatus: 'pendente' as const, completed: false }, className: 'record-card--pickup-transit' },
      { record: { ...record, pickupStatus: 'pendente' as const, returnStatus: 'pendente' as const, completed: false }, className: 'record-card--pending' },
    ];

    for (const testCase of cases) {
      const { container, unmount } = render(
        <PetRecordCard record={testCase.record} readOnly onStatusChange={vi.fn(async () => undefined)} />,
      );
      expect(container.querySelector(`.${testCase.className}`)).not.toBeNull();
      unmount();
    }
  });

  it('renders pencil actions as icon-only controls with ARIA relationships', () => {
    const editableRecord = {
      ...record,
      completed: false,
      pickupStatus: 'pendente' as const,
      returnStatus: 'pendente' as const,
      paymentStatus: 'pendente' as const,
      outstandingAmount: 25,
    };
    const { container } = render(
      <PetRecordCard record={editableRecord} editable onStatusChange={vi.fn(async () => undefined)} />,
    );

    const pencilButtons = Array.from(container.querySelectorAll<HTMLButtonElement>('.pencil-button'));
    expect(pencilButtons).toHaveLength(8);

    for (const button of pencilButtons) {
      expect(button.textContent).toBe('✎');
      expect(button.getAttribute('aria-label')).toBeTruthy();
      expect(button.getAttribute('title')).toBe(button.getAttribute('aria-label'));
      expect(button.getAttribute('aria-expanded')).toBe('false');
      const controlsId = button.getAttribute('aria-controls');
      expect(controlsId).toBeTruthy();
      expect(container.querySelector(`#${controlsId}`)).not.toBeNull();
    }
  });

  it('allows editing pickup date inline', () => {
    const editableRecord = {
      ...record,
      completed: false,
      pickupStatus: 'pendente' as const,
      returnStatus: 'pendente' as const,
    };
    render(<PetRecordCard record={editableRecord} editable onStatusChange={vi.fn(async () => undefined)} />);

    const editDateButton = screen.getByRole('button', { name: 'Editar data da coleta' });
    expect(editDateButton.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(editDateButton);

    const input = screen.getByLabelText('Data da coleta') as HTMLInputElement;
    expect(input.getAttribute('type')).toBe('date');
    expect(input.value).toBe('2026-12-03');

    fireEvent.change(input, { target: { value: '2026-12-05' } });
    expect((screen.getByLabelText('Data da coleta') as HTMLInputElement).value).toBe('2026-12-05');
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeTruthy();
  });

  it('allows editing pickup time inline', () => {
    const editableRecord = {
      ...record,
      completed: false,
      pickupStatus: 'pendente' as const,
      returnStatus: 'pendente' as const,
    };
    render(<PetRecordCard record={editableRecord} editable onStatusChange={vi.fn(async () => undefined)} />);

    const editTimeButton = screen.getByRole('button', { name: 'Editar horário da coleta' });
    expect(editTimeButton.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(editTimeButton);

    const input = screen.getByLabelText('Horário da coleta') as HTMLInputElement;
    expect(input.getAttribute('type')).toBe('time');
    expect(input.value).toBe('14:30');

    fireEvent.change(input, { target: { value: '15:45' } });
    expect((screen.getByLabelText('Horário da coleta') as HTMLInputElement).value).toBe('15:45');
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeTruthy();
  });
});

describe('PetRecordCard deletion', () => {
  it('opens a confirmation and can cancel without deleting', () => {
    const onDelete = vi.fn();
    render(
      <PetRecordCard
        record={record}
        readOnly
        onStatusChange={vi.fn(async () => undefined)}
        onDelete={onDelete}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Excluir cadastro' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('closes confirmation after a successful delete', async () => {
    const onDelete = vi.fn(async () => undefined);
    render(
      <PetRecordCard
        record={record}
        readOnly
        onStatusChange={vi.fn(async () => undefined)}
        onDelete={onDelete}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Excluir cadastro' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar exclusão' }));
    expect(onDelete).toHaveBeenCalledWith(record);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('closes confirmation after a failed delete', async () => {
    const onDelete = vi.fn(async () => {
      throw new Error('Não foi possível excluir o cadastro.');
    });
    render(
      <PetRecordCard
        record={record}
        readOnly
        onStatusChange={vi.fn(async () => undefined)}
        onDelete={onDelete}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Excluir cadastro' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar exclusão' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('Status: Concluído')).toBeTruthy();
  });
});

describe('PetRecordCard compact summary', () => {
  const editableRecord: PetRecord = {
    ...record,
    completed: false,
    pickupStatus: 'pendente',
    returnStatus: 'pendente',
    paymentStatus: 'pendente',
    outstandingAmount: 25,
    observations: 'Portão azul',
  };

  const readyForReturnRecord: PetRecord = {
    ...editableRecord,
    pickupStatus: 'coletado',
    returnStatus: 'pendente',
    paymentStatus: 'pago',
    outstandingAmount: null,
  };

  it('shows only tutor, pet and address until details are opened', () => {
    render(
      <PetRecordCard
        record={editableRecord}
        editable
        compact
        onStatusChange={vi.fn(async () => undefined)}
        onDelete={vi.fn(async () => undefined)}
      />,
    );

    expect(screen.getByText('Ana')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Rex' })).toBeTruthy();
    expect(screen.getByText('Rua das Flores, 10')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Exibir detalhes' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Excluir cadastro' })).toBeNull();
    expect(screen.queryByText('Deslocamento loja → tutor (ida e volta)')).toBeNull();
    expect(screen.queryByText('Status: Pendente')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar endereço' })).toBeNull();
    expect(screen.queryByText('Portão azul')).toBeNull();
  });

  it('shows notify-driver on the card instead of the delete icon when return is ready', async () => {
    render(
      <PetRecordCard
        record={readyForReturnRecord}
        editable
        compact
        onStatusChange={vi.fn(async () => undefined)}
        onDelete={vi.fn(async () => undefined)}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Excluir cadastro' })).toBeNull();
    const notifyButton = screen.getByRole('button', { name: 'Avisar motorista' });
    expect(notifyButton).toBeTruthy();

    fireEvent.click(notifyButton);
    await waitFor(() => expect(notifyReturnReadyMock).toHaveBeenCalledWith(readyForReturnRecord.id));
    expect(await screen.findByText('Motorista notificado.')).toBeTruthy();
  });

  it('opens a modal with full details and inline editing', () => {
    render(
      <PetRecordCard
        record={editableRecord}
        editable
        compact
        onStatusChange={vi.fn(async () => undefined)}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Exibir detalhes' }));

    const dialog = screen.getByRole('dialog', { name: 'Detalhes do cadastro' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(within(dialog).getByText('Tutor')).toBeTruthy();
    expect(within(dialog).getByText('Ana')).toBeTruthy();
    expect(screen.getByText('Deslocamento loja → tutor (ida e volta)')).toBeTruthy();
    expect(screen.getByText('Portão azul')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Editar endereço' }));
    expect((screen.getByLabelText('Logradouro') as HTMLInputElement).value).toBe('Rua das Flores, 10');
  });

  it('keeps the delete action only inside the details modal', () => {
    const onDelete = vi.fn(async () => undefined);
    render(
      <PetRecordCard
        record={editableRecord}
        editable
        compact
        onStatusChange={vi.fn(async () => undefined)}
        onDelete={onDelete}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Excluir cadastro' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Exibir detalhes' }));
    const dialog = screen.getByRole('dialog', { name: 'Detalhes do cadastro' });
    const deleteButton = screen.getByRole('button', { name: 'Excluir cadastro' });
    expect(deleteButton.closest('.record-card-modal-footer')).not.toBeNull();
    fireEvent.click(deleteButton);
    expect(dialog.contains(screen.getByRole('dialog', { name: 'Excluir permanentemente este cadastro?' }))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar exclusão' }));
    expect(onDelete).toHaveBeenCalledWith(editableRecord);
  });

  it('closes the details modal with the close button', () => {
    render(
      <PetRecordCard
        record={editableRecord}
        editable
        compact
        onStatusChange={vi.fn(async () => undefined)}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Exibir detalhes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Fechar detalhes' }));
    expect(screen.queryByRole('dialog', { name: 'Detalhes do cadastro' })).toBeNull();
  });
});

function viaCepResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

const editablePendingRecord: PetRecord = {
  ...record,
  completed: false,
  pickupStatus: 'pendente',
  returnStatus: 'pendente',
  address: 'Rua A, 10 - Centro, Porto Alegre',
  cep: '90000000',
  pickupTime: '14:30',
};

describe('PetRecordCard CEP address edit', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('does not fetch ViaCEP or show Salvar when only opening address edit for saved CEP', async () => {
    const fetchMock = vi.fn(async (url: string) => viaCepResponse({}));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <PetRecordCard record={editablePendingRecord} editable onStatusChange={vi.fn(async () => undefined)} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Editar endereço' }));

    const cepInput = screen.getByLabelText('CEP') as HTMLInputElement;
    expect(cepInput.value).toBe('90000-000');
    expect((screen.getByLabelText('Logradouro') as HTMLInputElement).value).toBe('Rua A');

    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([url]) => String(url).includes('viacep'))).toBe(false);
    });
    expect(screen.queryByRole('button', { name: 'Salvar' })).toBeNull();
  });

  it('replaces seeded autofilled street when CEP changes', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('91220000/')) {
        return viaCepResponse({
          logradouro: 'Rua Nova',
          bairro: 'Bela Vista',
          localidade: 'Porto Alegre',
          uf: 'RS',
        });
      }
      return viaCepResponse({});
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <PetRecordCard record={editablePendingRecord} editable onStatusChange={vi.fn(async () => undefined)} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Editar endereço' }));

    const logradouro = screen.getByLabelText('Logradouro') as HTMLInputElement;
    expect(logradouro.value).toBe('Rua A');

    const cepInput = screen.getByLabelText('CEP') as HTMLInputElement;
    fireEvent.change(cepInput, { target: { value: '91220-000' } });

    await waitFor(() => expect(logradouro.value).toBe('Rua Nova'));
    expect((screen.getByLabelText('Bairro') as HTMLInputElement).value).toBe('Bela Vista');
    expect((screen.getByLabelText('Número') as HTMLInputElement).value).toBe('10');
  });

  it('shows city-wide hint and keeps CEP persistable on save', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('viacep')) {
          return viaCepResponse({
            logradouro: '',
            bairro: '',
            localidade: 'Porto Alegre',
            uf: 'RS',
          });
        }
        return viaCepResponse({});
      }),
    );

    render(
      <PetRecordCard record={editablePendingRecord} editable onStatusChange={vi.fn(async () => undefined)} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Editar endereço' }));
    fireEvent.change(screen.getByLabelText('CEP'), { target: { value: '91220-000' } });

    await screen.findByText('Este CEP é geral da cidade. Informe logradouro e bairro manualmente.');
    await user.clear(screen.getByLabelText('Logradouro'));
    await user.type(screen.getByLabelText('Logradouro'), 'Rua manual');
    await user.clear(screen.getByLabelText('Bairro'));
    await user.type(screen.getByLabelText('Bairro'), 'Centro');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(updateRecordDetailsMock).toHaveBeenCalled());
    expect(updateRecordDetailsMock.mock.calls[0][1].cep).toBe('91220000');
  });

  it('surfaces legacy apto in observations before save', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('viacep')) {
          return viaCepResponse({
            logradouro: 'Rua Via',
            bairro: 'Centro',
            localidade: 'Porto Alegre',
            uf: 'RS',
          });
        }
        return viaCepResponse({});
      }),
    );

    const legacyRecord: PetRecord = {
      ...editablePendingRecord,
      address: 'Rua X, 50, apto 302 - Centro, Porto Alegre',
      cep: null,
      observations: 'Portão verde',
    };

    render(
      <PetRecordCard record={legacyRecord} editable onStatusChange={vi.fn(async () => undefined)} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Editar endereço' }));
    await userEvent.type(screen.getByLabelText('CEP'), '90000000');
    fireEvent.click(screen.getByRole('button', { name: 'Editar observações' }));

    const observationsField = (await screen.findByLabelText('Observações')) as HTMLTextAreaElement;
    await waitFor(() => expect(observationsField.value).toBe('Portão verde\napto 302'));
  });

  it('discards legacy ViaCEP restructure and restores address and observations', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('viacep')) {
          return viaCepResponse({
            logradouro: 'Rua Via',
            bairro: 'Centro',
            localidade: 'Porto Alegre',
            uf: 'RS',
          });
        }
        return viaCepResponse({});
      }),
    );

    const legacyRecord: PetRecord = {
      ...editablePendingRecord,
      address: 'Rua X, 50 apto 302, Centro, Porto Alegre',
      cep: null,
      observations: 'Portão verde',
    };

    render(
      <PetRecordCard
        record={legacyRecord}
        editable
        compact
        onStatusChange={vi.fn(async () => undefined)}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Exibir detalhes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Editar endereço' }));
    await user.type(screen.getByLabelText('CEP'), '90000000');

    await waitFor(() =>
      expect((screen.getByLabelText('Logradouro') as HTMLInputElement).value).toBe('Rua Via'),
    );
    expect((screen.getByLabelText('Número') as HTMLInputElement).value).toBe('50');
    fireEvent.click(screen.getByRole('button', { name: 'Editar observações' }));
    await waitFor(() =>
      expect((screen.getByLabelText('Observações') as HTMLTextAreaElement).value).toBe(
        'Portão verde\napto 302',
      ),
    );
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Fechar detalhes' }));
    const discardDialog = await screen.findByRole('alertdialog', { name: 'Descartar alterações não salvas?' });
    fireEvent.click(within(discardDialog).getByRole('button', { name: 'Descartar' }));

    expect(screen.queryByRole('dialog', { name: 'Detalhes do cadastro' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Exibir detalhes' }));
    const dialog = screen.getByRole('dialog', { name: 'Detalhes do cadastro' });
    expect(within(dialog).getByText('Rua X, 50 apto 302, Centro, Porto Alegre')).toBeTruthy();
    expect(within(dialog).getByText('Portão verde')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Salvar' })).toBeNull();
  });
});

describe('PetRecordCard delivery fee', () => {
  it('shows and saves the card delivery fee independently of fee tiers', async () => {
    const feeRecord: PetRecord = {
      ...record,
      completed: false,
      pickupStatus: 'pendente',
      returnStatus: 'pendente',
      paymentStatus: 'pago',
      outstandingAmount: null,
      deliveryFeeAmount: 15,
    };

    render(
      <PetRecordCard
        record={feeRecord}
        editable
        compact
        onStatusChange={vi.fn(async () => undefined)}
        onDetailsSaved={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Exibir detalhes' }));
    expect(screen.getByText('Valor da tele')).toBeTruthy();
    expect(screen.getByText(/R\$\s*15,00/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Editar valor da tele' }));
    const feeInput = screen.getByLabelText('Valor da tele') as HTMLInputElement;
    fireEvent.change(feeInput, { target: { value: '42.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() =>
      expect(updateRecordDetailsMock).toHaveBeenCalledWith(
        feeRecord.id,
        expect.objectContaining({ deliveryFeeAmount: 42.5 }),
      ),
    );
  });
});

describe('PetRecordCard address unlocated warnings', () => {
  it('hides unlocated warning on driver cards (non-editable, not readOnly)', () => {
    render(
      <PetRecordCard
        record={{
          ...record,
          completed: false,
          pickupStatus: 'pendente',
          returnStatus: 'pendente',
          latitude: null,
          longitude: null,
          mapLocationStatus: 'not_found',
          estimatedRoundTripDistanceKm: null,
          estimatedRoundTripDurationMin: null,
        }}
        onStatusChange={vi.fn(async () => undefined)}
      />,
    );

    expect(screen.queryByText(/Endereço não localizado no mapa/i)).toBeNull();
    expect(screen.queryByText(/salve de novo/i)).toBeNull();
    expect(screen.getAllByText('Estimativa indisponível')).toHaveLength(2);
  });

  it('shows field-warning on editable reception cards when not_found', () => {
    render(
      <PetRecordCard
        record={{
          ...record,
          completed: false,
          pickupStatus: 'pendente',
          returnStatus: 'pendente',
          latitude: null,
          longitude: null,
          mapLocationStatus: 'not_found',
        }}
        editable
        onStatusChange={vi.fn(async () => undefined)}
      />,
    );

    expect(screen.getByText(/Endereço não localizado no mapa/i)).toBeTruthy();
    expect(screen.getByText(/salve de novo/i)).toBeTruthy();
  });

  it('shows unlocated warning on compact list cards without opening details', () => {
    render(
      <PetRecordCard
        record={{
          ...record,
          completed: false,
          pickupStatus: 'pendente',
          returnStatus: 'pendente',
          latitude: null,
          longitude: null,
        }}
        compact
        onStatusChange={vi.fn(async () => undefined)}
      />,
    );

    expect(screen.getByText(/Endereço não localizado no mapa/i)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows estimate-unavailable copy when coords exist but round-trip distance is missing', () => {
    render(
      <PetRecordCard
        record={{
          ...record,
          completed: false,
          pickupStatus: 'pendente',
          returnStatus: 'pendente',
          latitude: -30.1,
          longitude: -51.2,
          estimatedRoundTripDistanceKm: null,
          estimatedRoundTripDurationMin: null,
        }}
        readOnly
        onStatusChange={vi.fn(async () => undefined)}
      />,
    );

    expect(screen.queryByText(/Endereço não localizado no mapa/i)).toBeNull();
    expect(screen.getAllByText('Estimativa de deslocamento indisponível no momento.')).toHaveLength(2);
  });

  it('shows a single details saved notice when save returns an unlocated record', async () => {
    const editableRecord: PetRecord = {
      ...record,
      completed: false,
      pickupStatus: 'pendente',
      returnStatus: 'pendente',
      paymentStatus: 'pago',
      outstandingAmount: null,
      latitude: -30.1,
      longitude: -51.2,
      mapLocationStatus: 'located',
    };

    updateRecordDetailsMock.mockResolvedValueOnce({
      ...editableRecord,
      latitude: null,
      longitude: null,
      mapLocationStatus: 'not_found',
    });

    render(
      <PetRecordCard
        record={editableRecord}
        editable
        compact
        onStatusChange={vi.fn(async () => undefined)}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Exibir detalhes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Editar observações' }));
    const observationsInput = screen.getByLabelText('Observações');
    fireEvent.change(observationsInput, { target: { value: 'Portão azul' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() =>
      expect(screen.getByText(/Detalhes salvos\. Endereço não localizado no mapa/i)).toBeTruthy(),
    );
    expect(screen.queryByText(/Confira o endereço \(rua, número/i)).toBeNull();
    expect(screen.getAllByText(/Endereço não localizado no mapa/i)).toHaveLength(1);
  });
});

describe('PetRecordCard estimates', () => {
  it('shows round-trip distance and duration when available', () => {
    render(
      <PetRecordCard
        record={record}
        readOnly
        onStatusChange={vi.fn(async () => undefined)}
      />,
    );

    expect(screen.getByText('Deslocamento loja → tutor (ida e volta)')).toBeTruthy();
    expect(screen.getByText('Distância estimada')).toBeTruthy();
    expect(screen.getByText('Tempo estimado')).toBeTruthy();
    expect(screen.getByText('24,6 km')).toBeTruthy();
    expect(screen.getByText('50 min')).toBeTruthy();
  });

  it('shows explicit fallback when estimate is unavailable', () => {
    render(
      <PetRecordCard
        record={{
          ...record,
          estimatedRoundTripDistanceKm: null,
          estimatedRoundTripDurationMin: null,
        }}
        readOnly
        onStatusChange={vi.fn(async () => undefined)}
      />,
    );

    expect(screen.getByText('Distância estimada')).toBeTruthy();
    expect(screen.getByText('Tempo estimado')).toBeTruthy();
    expect(screen.getAllByText('Estimativa indisponível')).toHaveLength(2);
    expect(screen.queryByText('24,6 km')).toBeNull();
    expect(screen.queryByText('50 min')).toBeNull();
  });

  it('formats durations of one hour or more in hours and minutes', () => {
    render(
      <PetRecordCard
        record={{
          ...record,
          estimatedRoundTripDistanceKm: 31.2,
          estimatedRoundTripDurationMin: 70,
        }}
        readOnly
        onStatusChange={vi.fn(async () => undefined)}
      />,
    );

    expect(screen.getByText('31,2 km')).toBeTruthy();
    expect(screen.getByText('1 h 10 min')).toBeTruthy();
  });
});
