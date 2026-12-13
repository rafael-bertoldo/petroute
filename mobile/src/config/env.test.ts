import { API_BASE_URL, normalizeApiBase, resolveApiBaseUrl } from './env';

describe('normalizeApiBase', () => {
  it('keeps an explicit URL that already ends with /api', () => {
    expect(normalizeApiBase('https://api.petroute.test/api')).toBe('https://api.petroute.test/api');
  });

  it('removes trailing slashes and surrounding whitespace', () => {
    expect(normalizeApiBase('  http://localhost:3002///  ')).toBe('http://localhost:3002/api');
  });

  it('appends /api when it is missing', () => {
    expect(normalizeApiBase('http://10.0.2.2:3002')).toBe('http://10.0.2.2:3002/api');
  });
});

describe('resolveApiBaseUrl', () => {
  it('keeps and normalizes an explicit value', () => {
    expect(resolveApiBaseUrl(' https://driver.petroute.test/custom/ ', 'ios')).toBe(
      'https://driver.petroute.test/custom/api',
    );
  });

  it('falls back to the Android emulator default when the value is empty', () => {
    expect(resolveApiBaseUrl('   ', 'android')).toBe('http://10.0.2.2:3002/api');
  });

  it('falls back to the iOS default', () => {
    expect(resolveApiBaseUrl(undefined, 'ios')).toBe('http://localhost:3002/api');
  });

  it('falls back to the web default', () => {
    expect(resolveApiBaseUrl(undefined, 'web')).toBe('http://localhost:3002/api');
  });

  it('resolves API_BASE_URL at module load', () => {
    expect(API_BASE_URL).toBe(resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_URL));
  });
});
