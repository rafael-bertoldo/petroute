import { badRequest } from '../common/errors';

export type AuthConfig = {
  accessSecret: string;
  accessTtlSeconds: number;
  refreshTtlDays: number;
  authEnforce: boolean;
};

const DEFAULT_ACCESS_TTL_SECONDS = 15 * 60;
const DEFAULT_REFRESH_TTL_DAYS = 7;

function readBoolean(value: string | undefined, defaultValue: boolean): boolean {
  if (value === undefined) return defaultValue;
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return defaultValue;
}

function readPositiveInt(value: string | undefined, defaultValue: number): number {
  if (value === undefined || value.trim() === '') return defaultValue;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || !Number.isInteger(n)) return defaultValue;
  return n;
}

export function readAuthConfig(env: NodeJS.ProcessEnv = process.env): AuthConfig {
  return {
    accessSecret: (env.JWT_ACCESS_SECRET ?? '').trim(),
    accessTtlSeconds: readPositiveInt(env.JWT_ACCESS_TTL_SECONDS, DEFAULT_ACCESS_TTL_SECONDS),
    refreshTtlDays: readPositiveInt(env.JWT_REFRESH_TTL_DAYS, DEFAULT_REFRESH_TTL_DAYS),
    authEnforce: readBoolean(env.AUTH_ENFORCE, false),
  };
}

export function requireAccessSecret(config: AuthConfig): string {
  if (!config.accessSecret) {
    // Do not leak config details; generic server misconfig.
    throw Object.assign(new Error('JWT_ACCESS_SECRET não configurado.'), { code: 'AUTH_CONFIG' });
  }
  return config.accessSecret;
}

export function isAuthEnforced(env: NodeJS.ProcessEnv = process.env): boolean {
  return readAuthConfig(env).authEnforce;
}
