import type { UserRole } from '@prisma/client';

export type AuthUser = {
  id: string;
  email: string;
  role: UserRole;
  shopId: string;
};

export type AuthTokenPayload = {
  sub: string;
  shopId: string;
  role: UserRole;
  email: string;
  iat?: number;
  exp?: number;
};

export const REFRESH_COOKIE_NAME = 'petroute_refresh';
export const REFRESH_COOKIE_PATH = '/api/auth';
