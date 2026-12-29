import { fireEvent, render, screen } from '@testing-library/react-native';

import type { PetRecord } from '../api/types';
import { RecordCard } from './RecordCard';

function makeRecord(overrides: Partial<PetRecord> = {}): PetRecord {
  return {
    id: 'rec-1',
    tutor: 'Maria',
    address: 'Rua A, 123',
    pets: ['Rex'],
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

describe('RecordCard observations', () => {
  it('shows trimmed observations below the address when present', async () => {
    await render(
      <RecordCard
        record={makeRecord({ observations: '  Portão azul  ' })}
        onPress={jest.fn()}
      />,
    );

    expect(screen.getByTestId('record-observations-rec-1')).toHaveTextContent(
      'Portão azul',
    );
    expect(screen.queryByText('Nenhuma observação')).toBeNull();
  });

  it('hides observations when null, empty or whitespace-only', async () => {
    const { rerender } = await render(
      <RecordCard record={makeRecord({ observations: null })} onPress={jest.fn()} />,
    );

    expect(screen.queryByTestId('record-observations-rec-1')).toBeNull();

    await rerender(
      <RecordCard record={makeRecord({ observations: '' })} onPress={jest.fn()} />,
    );
    expect(screen.queryByTestId('record-observations-rec-1')).toBeNull();

    await rerender(
      <RecordCard
        record={makeRecord({ observations: '   \n  ' })}
        onPress={jest.fn()}
      />,
    );
    expect(screen.queryByTestId('record-observations-rec-1')).toBeNull();
  });

  it('includes observations in the card accessibility label', async () => {
    await render(
      <RecordCard
        record={makeRecord({ observations: 'Cobrir ao sair' })}
        onPress={jest.fn()}
      />,
    );

    expect(
      screen.getByLabelText(
        'Rex. Tutor: Maria. Distância e tempo ida e volta: Estimativa indisponível. Observações: Cobrir ao sair. Status: Pendente',
      ),
    ).toBeOnTheScreen();
  });

  it('forwards presses to onPress', async () => {
    const onPress = jest.fn();
    await render(<RecordCard record={makeRecord()} onPress={onPress} />);

    fireEvent.press(screen.getByTestId('record-card-rec-1'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});