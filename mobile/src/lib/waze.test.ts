import {
  buildWazeDeepLink,
  buildWazeWebUrl,
  openWaze,
  WAZE_ERROR_MESSAGE,
} from './waze';

function createOpener(
  implementation: (url: string) => Promise<unknown> = () => Promise.resolve(),
) {
  return jest.fn(implementation);
}

describe('buildWazeWebUrl', () => {
  it('matches the web driver screen URL', () => {
    expect(buildWazeWebUrl('Rua A, 123')).toBe(
      'https://waze.com/ul?q=Rua%20A%2C%20123',
    );
  });

  it('trims surrounding whitespace before encoding', () => {
    expect(buildWazeWebUrl('   Rua A, 123   ')).toBe(
      'https://waze.com/ul?q=Rua%20A%2C%20123',
    );
  });

  it('encodes spaces and accents', () => {
    expect(buildWazeWebUrl('Rua São João, 45')).toBe(
      'https://waze.com/ul?q=Rua%20S%C3%A3o%20Jo%C3%A3o%2C%2045',
    );
  });

  it('builds an empty query for a blank address', () => {
    expect(buildWazeWebUrl('   ')).toBe('https://waze.com/ul?q=');
  });
});

describe('buildWazeDeepLink', () => {
  it('uses the waze scheme with navigate=yes', () => {
    expect(buildWazeDeepLink('Rua A, 123')).toBe(
      'waze://?q=Rua%20A%2C%20123&navigate=yes',
    );
  });

  it('uses coordinates when both are finite', () => {
    expect(buildWazeDeepLink('Rua A, 123', { latitude: -30.03, longitude: -51.23 })).toBe(
      'waze://?ll=-30.03,-51.23&navigate=yes',
    );
    expect(buildWazeWebUrl('Rua A, 123', { latitude: -30.03, longitude: -51.23 })).toBe(
      'https://waze.com/ul?ll=-30.03,-51.23&navigate=yes',
    );
  });

  it('trims surrounding whitespace before encoding', () => {
    expect(buildWazeDeepLink('  Rua A, 123  ')).toBe(
      'waze://?q=Rua%20A%2C%20123&navigate=yes',
    );
  });

  it('encodes spaces and accents', () => {
    expect(buildWazeDeepLink('Rua São João, 45')).toBe(
      'waze://?q=Rua%20S%C3%A3o%20Jo%C3%A3o%2C%2045&navigate=yes',
    );
  });
});

describe('openWaze', () => {
  it('opens the deep link and does not fall back when it succeeds', async () => {
    const openUrl = createOpener();

    const result = await openWaze('Rua A, 123', openUrl);

    expect(openUrl).toHaveBeenCalledTimes(1);
    expect(openUrl).toHaveBeenCalledWith('waze://?q=Rua%20A%2C%20123&navigate=yes');
    expect(result).toEqual({
      ok: true,
      route: 'deep-link',
      url: 'waze://?q=Rua%20A%2C%20123&navigate=yes',
    });
  });

  it('falls back to the web URL when the deep link rejects', async () => {
    const openUrl = createOpener((url) =>
      url.startsWith('waze://')
        ? Promise.reject(new Error('No Activity found to handle Intent'))
        : Promise.resolve(),
    );

    const result = await openWaze('  Rua São João, 45  ', openUrl);

    expect(openUrl).toHaveBeenCalledTimes(2);
    expect(openUrl.mock.calls.map(([url]) => url)).toEqual([
      'waze://?q=Rua%20S%C3%A3o%20Jo%C3%A3o%2C%2045&navigate=yes',
      'https://waze.com/ul?q=Rua%20S%C3%A3o%20Jo%C3%A3o%2C%2045',
    ]);
    expect(result).toEqual({
      ok: true,
      route: 'web',
      url: 'https://waze.com/ul?q=Rua%20S%C3%A3o%20Jo%C3%A3o%2C%2045',
    });
  });

  it('falls back when the opener throws synchronously', async () => {
    const openUrl = createOpener((url) => {
      if (url.startsWith('waze://')) {
        throw new Error('Linking is not available');
      }
      return Promise.resolve();
    });

    await expect(openWaze('Rua A, 123', openUrl)).resolves.toMatchObject({
      ok: true,
      route: 'web',
    });
    expect(openUrl).toHaveBeenCalledTimes(2);
  });

  it('reports a failure when both URLs reject', async () => {
    const openUrl = createOpener(() => Promise.reject(new Error('failed')));

    await expect(openWaze('Rua A, 123', openUrl)).resolves.toEqual({
      ok: false,
      error: WAZE_ERROR_MESSAGE,
    });
    expect(openUrl).toHaveBeenCalledTimes(2);
  });

  it('does not call the opener for a blank address', async () => {
    const openUrl = createOpener();

    await expect(openWaze('   ', openUrl)).resolves.toEqual({
      ok: false,
      error: 'Não foi possível abrir o Waze.',
    });
    expect(openUrl).not.toHaveBeenCalled();
  });
});
