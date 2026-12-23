import type { UserRole } from '@prisma/client';

export type AuthUser = {
  id: string;
  email: string;
  role: UserRole;
  shopId: string;
};

export type UserActor = {
  type: 'user';
  id: string;
  shopId: string;
  role: UserRole;
};

export type DriverActor = {
  type: 'driver';
  id: string;
  shopId: string;
  deviceId: string | null;
  platform: 'android' | 'ios';
};

export type Actor = UserActor | DriverActor;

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
