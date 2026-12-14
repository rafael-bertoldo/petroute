/* eslint-env jest */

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

beforeEach(() => {
  mockNetInfo.__reset();
});
