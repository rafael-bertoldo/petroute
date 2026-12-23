import { extractInviteCode, normalizeInviteInput } from './inviteLink';

describe('extractInviteCode', () => {
  it('reads the code from the driver scheme', () => {
    expect(extractInviteCode('petroute://invite?code=abc123')).toBe('abc123');
  });

  it('decodes a code embedded in the scheme link', () => {
    expect(extractInviteCode('petroute://invite?code=abc%2F123')).toBe('abc/123');
  });

  it('reads invite from the web link and code when both exist', () => {
    expect(extractInviteCode('https://app.petroute.test/motorista?invite=web-1')).toBe('web-1');
    expect(
      extractInviteCode('https://app.petroute.test/motorista?code=from-code&invite=from-invite'),
    ).toBe('from-code');
  });

  it('reads a code from a path-only link', () => {
    expect(extractInviteCode('/motorista?invite=path-code')).toBe('path-code');
  });

  it('returns null for an empty value or a link without a code', () => {
    expect(extractInviteCode('')).toBeNull();
    expect(extractInviteCode('   ')).toBeNull();
    expect(extractInviteCode('https://app.petroute.test/motorista')).toBeNull();
    expect(extractInviteCode('petroute://invite')).toBeNull();
  });
});

describe('normalizeInviteInput', () => {
  it('returns a trimmed raw code and removes whitespace inside it', () => {
    expect(normalizeInviteInput('  ab cd\n')).toBe('abcd');
  });

  it('extracts the code when the driver pastes a full link', () => {
    expect(normalizeInviteInput('  petroute://invite?code=COLADO  ')).toBe('COLADO');
    expect(normalizeInviteInput('https://app.petroute.test/motorista?invite=WEB')).toBe('WEB');
  });

  it('returns null when the field is empty or the link has no code', () => {
    expect(normalizeInviteInput('   ')).toBeNull();
    expect(normalizeInviteInput('https://app.petroute.test/motorista')).toBeNull();
  });
});
