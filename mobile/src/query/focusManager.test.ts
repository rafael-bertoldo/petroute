import { focusManager } from '@tanstack/react-query';
import type { AppStateStatus } from 'react-native';

import { recordsQueryKey } from '../hooks/recordsQuery';
import {
  setupFocusManager,
  setupForegroundRefetch,
  type AppStateLike,
} from './focusManager';

function createFakeAppState(initialStatus: AppStateStatus) {
  const listeners: Array<(status: AppStateStatus) => void> = [];
  const remove = jest.fn();
  let currentStatus = initialStatus;

  const appState: AppStateLike = {
    get currentState() {
      return currentStatus;
    },
    addEventListener: jest.fn((_type, listener) => {
      listeners.push(listener);
      return { remove };
    }),
  };

  return {
    appState,
    emit(status: AppStateStatus) {
      currentStatus = status;
      for (const listener of listeners) {
        listener(status);
      }
    },
    remove,
  };
}

function createFakeQueryClient() {
  return { invalidateQueries: jest.fn().mockResolvedValue(undefined) };
}

describe('setupFocusManager', () => {
  it('mirrors the initial AppState into the focus manager', () => {
    const { appState } = createFakeAppState('background');
    const manager = { setFocused: jest.fn() };

    setupFocusManager(appState, manager);

    expect(manager.setFocused).toHaveBeenCalledWith(false);
  });

  it('marks the app focused on active and unfocused otherwise', () => {
    const { appState, emit } = createFakeAppState('background');
    const manager = { setFocused: jest.fn() };

    setupFocusManager(appState, manager);

    emit('active');
    expect(manager.setFocused).toHaveBeenLastCalledWith(true);

    emit('inactive');
    expect(manager.setFocused).toHaveBeenLastCalledWith(false);

    emit('background');
    expect(manager.setFocused).toHaveBeenLastCalledWith(false);
  });

  it('returns a cleanup that removes the AppState subscription', () => {
    const { appState, remove } = createFakeAppState('active');
    const manager = { setFocused: jest.fn() };

    const stop = setupFocusManager(appState, manager);
    stop();

    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('drives the real TanStack Query focusManager', () => {
    const { appState, emit } = createFakeAppState('background');
    focusManager.setFocused(false);

    const stop = setupFocusManager(appState, focusManager);

    emit('active');
    expect(focusManager.isFocused()).toBe(true);

    emit('background');
    expect(focusManager.isFocused()).toBe(false);

    stop();
    focusManager.setFocused(true);
  });
});

describe('setupForegroundRefetch', () => {
  it('refetches the active records query when returning to the foreground', () => {
    const { appState, emit } = createFakeAppState('background');
    const queryClient = createFakeQueryClient();

    setupForegroundRefetch(queryClient, appState);
    emit('active');

    expect(queryClient.invalidateQueries).toHaveBeenCalledTimes(1);
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: recordsQueryKey,
      refetchType: 'active',
    });
  });

  it('does not refetch while the app stays active or goes to background', () => {
    const { appState, emit } = createFakeAppState('active');
    const queryClient = createFakeQueryClient();

    setupForegroundRefetch(queryClient, appState);
    emit('active');
    emit('inactive');
    emit('background');

    expect(queryClient.invalidateQueries).not.toHaveBeenCalled();
  });

  it('refetches again after each background -> active transition', () => {
    const { appState, emit } = createFakeAppState('background');
    const queryClient = createFakeQueryClient();

    setupForegroundRefetch(queryClient, appState);
    emit('active');
    emit('background');
    emit('active');

    expect(queryClient.invalidateQueries).toHaveBeenCalledTimes(2);
  });

  it('returns a cleanup that removes the AppState subscription', () => {
    const { appState, remove } = createFakeAppState('background');
    const queryClient = createFakeQueryClient();

    const stop = setupForegroundRefetch(queryClient, appState);
    stop();

    expect(remove).toHaveBeenCalledTimes(1);
  });
});
