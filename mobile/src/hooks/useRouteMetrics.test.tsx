import { act, render } from '@testing-library/react-native';
import { Text } from 'react-native';

import { getRouteMetrics } from '../api/records';
import { useRouteMetrics } from './useRouteMetrics';

jest.mock('../api/records', () => ({
  getRouteMetrics: jest.fn(),
}));

const getRouteMetricsMock = getRouteMetrics as jest.MockedFunction<typeof getRouteMetrics>;

function Probe({ versionKey }: { versionKey: string | null }) {
  useRouteMetrics(versionKey != null, versionKey);
  return <Text>probe</Text>;
}

describe('useRouteMetrics', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    getRouteMetricsMock.mockReset();
    getRouteMetricsMock.mockResolvedValue({ method: null, stops: [] });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('does not refetch when the saved-order key is unchanged', async () => {
    const { rerender } = await render(<Probe versionKey="1:t1:pickup:a" />);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(300);
    });
    expect(getRouteMetricsMock).toHaveBeenCalledTimes(1);

    await rerender(<Probe versionKey="1:t1:pickup:a" />);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(300);
    });
    expect(getRouteMetricsMock).toHaveBeenCalledTimes(1);
  });
});
