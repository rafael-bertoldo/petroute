import { createHmac, timingSafeEqual } from 'node:crypto';
import type { AuthTokenPayload } from './auth.types';

function base64urlEncode(input: Buffer | string): string {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8');
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64urlDecode(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

function signHs256(data: string, secret: string): string {
  return base64urlEncode(createHmac('sha256', secret).update(data).digest());
}

export function signAccessToken(payload: Omit<AuthTokenPayload, 'iat' | 'exp'>, secret: string, ttlSeconds: number): string {
  const header = { alg: 'HS256', typ: 'JWT' };
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: AuthTokenPayload = { ...payload, iat: now, exp: now + ttlSeconds };
  const encodedHeader = base64urlEncode(JSON.stringify(header));
  const encodedPayload = base64urlEncode(JSON.stringify(fullPayload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = signHs256(signingInput, secret);
  return `${signingInput}.${signature}`;
}

export type VerifyResult = { ok: true; payload: AuthTokenPayload } | { ok: false };

export function verifyAccessToken(token: string, secret: string): VerifyResult {
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false };
  const [encodedHeader, encodedPayload, signature] = parts;
  try {
    const headerJson = base64urlDecode(encodedHeader).toString('utf8');
    const header = JSON.parse(headerJson) as { alg?: string; typ?: string };
    if (header.alg !== 'HS256') return { ok: false };
    const signingInput = `${encodedHeader}.${encodedPayload}`;
    const expected = signHs256(signingInput, secret);
    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) return { ok: false };
    const payload = JSON.parse(base64urlDecode(encodedPayload).toString('utf8')) as AuthTokenPayload;
    if (!payload || typeof payload !== 'object') return { ok: false };
    if (typeof payload.sub !== 'string' || typeof payload.shopId !== 'string' || typeof payload.role !== 'string' || typeof payload.email !== 'string') {
      return { ok: false };
    }
    if (payload.role !== 'admin' && payload.role !== 'reception') return { ok: false };
    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || now >= payload.exp) return { ok: false };
    if (typeof payload.iat === 'number' && payload.iat > now + 60) return { ok: false };
    return { ok: true, payload };
  } catch {
    return { ok: false };
  }
}
