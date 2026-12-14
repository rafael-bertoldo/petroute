import { act, renderHook } from '@testing-library/react-native';
import NetInfo from '@react-native-community/netinfo';

import { useIsOnline } from './useIsOnline';

type ControllableNetInfo = {
  __setState: (state: {
    isConnected?: boolean | null;
    isInternetReachable?: boolean | null;
  }) => void;
};

const netInfoMock = NetInfo as unknown as ControllableNetInfo;

describe('useIsOnline', () => {
  it('starts online and reacts to NetInfo changes', async () => {
    const { result } = await renderHook(() => useIsOnline());

    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current).toBe(true);

    await act(async () => {
      netInfoMock.__setState({
        isConnected: false,
        isInternetReachable: false,
      });
    });
    expect(result.current).toBe(false);

    await act(async () => {
      netInfoMock.__setState({
        isConnected: true,
        isInternetReachable: true,
      });
    });
    expect(result.current).toBe(true);
  });
});
