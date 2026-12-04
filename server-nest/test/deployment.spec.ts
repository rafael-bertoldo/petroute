import path from 'node:path';
import { configureFrontend, findFrontendDist } from '../src/main';
import { resolveCorsOrigins, corsOriginCallback } from '../src/cors';

describe('deployment configuration', () => {
  it('finds the built frontend and preserves API routes from SPA fallback', () => {
    const frontendDir = findFrontendDist(path.resolve(__dirname, '..', 'dist', 'src'));
    expect(frontendDir).not.toBeNull();

    let fallback: ((req: any, res: any, next: () => void) => void) | undefined;
    const app = {
      useStaticAssets: jest.fn(),
      use: jest.fn((middleware: (req: any, res: any, next: () => void) => void) => {
        fallback = middleware;
      }),
    };

    configureFrontend(app as never, path.resolve(__dirname, '..', 'dist', 'src'));
    expect(app.useStaticAssets).toHaveBeenCalledWith(frontendDir, { index: false });

    const apiNext = jest.fn();
    fallback?.({ path: '/api/records', method: 'GET', accepts: () => 'html' }, { sendFile: jest.fn() }, apiNext);
    expect(apiNext).toHaveBeenCalled();

    const sendFile = jest.fn();
    fallback?.({ path: '/motorista', method: 'GET', accepts: () => 'html' }, { sendFile }, jest.fn());
    expect(sendFile).toHaveBeenCalledWith(path.join(frontendDir!, 'index.html'));
  });

  it('allows configured production and localhost origins safely', () => {
    const origins = resolveCorsOrigins({
      CORS_ORIGINS: 'https://frontend.example.com,https://admin.example.com',
      VITE_API_URL: 'https://api.example.com/api',
      RAILWAY_PUBLIC_DOMAIN: 'petroute-production.up.railway.app',
    });

    expect(origins.has('http://localhost:5173')).toBe(true);
    expect(origins.has('https://frontend.example.com')).toBe(true);
    expect(origins.has('https://api.example.com')).toBe(true);
    expect(origins.has('https://petroute-production.up.railway.app')).toBe(true);
  });

  it('uses the CORS callback to reject an unknown production origin', () => {
    const callback = jest.fn();
    corsOriginCallback('https://unknown.example.com', callback);
    expect(callback).toHaveBeenCalledWith(null, false);

    const allowedCallback = jest.fn();
    corsOriginCallback(undefined, allowedCallback);
    expect(allowedCallback).toHaveBeenCalledWith(null, true);
  });
});
