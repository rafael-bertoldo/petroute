import { onlineManager } from '@tanstack/react-query';

import {
  isOnline,
  setupOnlineManager,
  type ConnectivityState,
} from './onlineManager';

type FakeNetInfo = {
  addEventListener: jest.Mock<() => void, [(state: ConnectivityState) => void]>;
  emit: (state: ConnectivityState) => void;
};

function createFakeNetInfo(): {
  netInfo: FakeNetInfo;
  unsubscribe: () => void;
} {
  const listeners: Array<(state: ConnectivityState) => void> = [];
  const unsubscribe = jest.fn();

  return {
    netInfo: {
      addEventListener: jest.fn((listener) => {
        listeners.push(listener);
        return unsubscribe;
      }),
      emit: (state) => {
        for (const listener of listeners) {
          listener(state);
        }
      },
    },
    unsubscribe,
  };
}

function createFakeOnlineManager() {
  return { setOnline: jest.fn() };
}

describe('isOnline', () => {
  it('is online only when connected and reachability did not fail', () => {
    expect(isOnline({ isConnected: true, isInternetReachable: true })).toBe(true);
    expect(isOnline({ isConnected: true, isInternetReachable: null })).toBe(true);
    expect(isOnline({ isConnected: false, isInternetReachable: false })).toBe(
      false,
    );
    expect(isOnline({ isConnected: true, isInternetReachable: false })).toBe(
      false,
    );
    expect(isOnline({ isConnected: null, isInternetReachable: null })).toBe(
      false,
    );
  });
});

describe('setupOnlineManager', () => {
  it('sets the manager online when NetInfo reports connectivity', () => {
    const { netInfo } = createFakeNetInfo();
    const manager = createFakeOnlineManager();

    setupOnlineManager(netInfo, manager);
    netInfo.emit({ isConnected: true, isInternetReachable: true });

    expect(manager.setOnline).toHaveBeenLastCalledWith(true);
  });

  it('sets the manager offline when the device disconnects', () => {
    const { netInfo } = createFakeNetInfo();
    const manager = createFakeOnlineManager();

    setupOnlineManager(netInfo, manager);
    netInfo.emit({ isConnected: false, isInternetReachable: false });

    expect(manager.setOnline).toHaveBeenLastCalledWith(false);
  });

  it('treats an explicit reachability failure as offline', () => {
    const { netInfo } = createFakeNetInfo();
    const manager = createFakeOnlineManager();

    setupOnlineManager(netInfo, manager);
    netInfo.emit({ isConnected: true, isInternetReachable: false });

    expect(manager.setOnline).toHaveBeenLastCalledWith(false);
  });

  it('returns the NetInfo unsubscribe function', () => {
    const { netInfo, unsubscribe } = createFakeNetInfo();
    const manager = createFakeOnlineManager();

    const stop = setupOnlineManager(netInfo, manager);

    expect(stop).toBe(unsubscribe);
  });

  it('drives the real TanStack Query onlineManager', () => {
    const { netInfo } = createFakeNetInfo();
    onlineManager.setOnline(true);

    const stop = setupOnlineManager(netInfo, onlineManager);

    netInfo.emit({ isConnected: false, isInternetReachable: false });
    expect(onlineManager.isOnline()).toBe(false);

    netInfo.emit({ isConnected: true, isInternetReachable: true });
    expect(onlineManager.isOnline()).toBe(true);

    stop();
    onlineManager.setOnline(true);
  });
});
