/* eslint-env jest */

const SecureStore = require('expo-secure-store');

/**
 * In-memory SecureStore so device token tests survive a remount the way a
 * cold start survives a process restart. jest-expo's native mock does not
 * persist values.
 */
const secureMemory = new Map();

jest.spyOn(SecureStore, 'getItemAsync').mockImplementation(async (key) => {
  return secureMemory.has(key) ? secureMemory.get(key) : null;
});

jest.spyOn(SecureStore, 'setItemAsync').mockImplementation(async (key, value) => {
  secureMemory.set(key, value);
});

jest.spyOn(SecureStore, 'deleteItemAsync').mockImplementation(async (key) => {
  secureMemory.delete(key);
});

/**
 * Global NetInfo mock for the Jest environment.
 *
 * The real module talks to a native module that does not exist in Node/Jest.
 * This controllable mock keeps every screen mounted in tests online by default
 * and exposes `__setState` / `__reset` so connectivity tests can simulate
 * losing and recovering the connection without touching global state by hand.
 */

const defaultNetInfoState = () => ({
  type: 'wifi',
  isConnected: true,
  isInternetReachable: true,
  details: {},
});

let mockNetInfoState = defaultNetInfoState();
const mockNetInfoListeners = new Set();

const mockNetInfo = {
  configure: jest.fn(),
  fetch: jest.fn(async () => mockNetInfoState),
  refresh: jest.fn(async () => mockNetInfoState),
  addEventListener: jest.fn((listener) => {
    mockNetInfoListeners.add(listener);
    return () => {
      mockNetInfoListeners.delete(listener);
    };
  }),
  useNetInfo: jest.fn(() => mockNetInfoState),
  __setState(nextState) {
    mockNetInfoState = { ...mockNetInfoState, ...nextState };
    for (const listener of [...mockNetInfoListeners]) {
      listener(mockNetInfoState);
    }
  },
  __getState() {
    return mockNetInfoState;
  },
  __reset() {
    mockNetInfoState = defaultNetInfoState();
    mockNetInfoListeners.clear();
    mockNetInfo.configure.mockClear();
    mockNetInfo.fetch.mockClear();
    mockNetInfo.refresh.mockClear();
    mockNetInfo.addEventListener.mockClear();
    mockNetInfo.useNetInfo.mockClear();
  },
};

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: mockNetInfo,
  ...mockNetInfo,
}));

jest.mock('expo-camera', () => require('./jest.expoCamera'));

jest.mock('expo-location', () => ({
  Accuracy: { Balanced: 3 },
  PermissionStatus: { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' },
  getForegroundPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  requestForegroundPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  getBackgroundPermissionsAsync: jest.fn(async () => ({ status: 'denied' })),
  requestBackgroundPermissionsAsync: jest.fn(async () => ({ status: 'denied' })),
  hasServicesEnabledAsync: jest.fn(async () => true),
  watchPositionAsync: jest.fn(async () => ({ remove: jest.fn() })),
  hasStartedLocationUpdatesAsync: jest.fn(async () => false),
  startLocationUpdatesAsync: jest.fn(async () => undefined),
  stopLocationUpdatesAsync: jest.fn(async () => undefined),
}));

jest.mock('expo-task-manager', () => ({
  defineTask: jest.fn(),
  isTaskRegisteredAsync: jest.fn(async () => false),
}));

beforeEach(async () => {
  mockNetInfo.__reset();
  require('./jest.expoCamera').resetExpoCameraMock();
  secureMemory.clear();
  const { clearDeviceToken } = require('./src/auth/deviceToken');
  const { setUnauthorizedHandler } = require('./src/auth/unauthorized');
  const { resetReconnectHalt } = require('./src/realtime/socket');
  setUnauthorizedHandler(null);
  resetReconnectHalt();
  await clearDeviceToken();
});
