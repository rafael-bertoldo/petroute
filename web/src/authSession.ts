import type { AuthUser, LoginResponse } from './types';

let accessToken: string | null = null;
let refreshPromise: Promise<string | null> | null = null;

export function getAccessToken(): string | null {
  return accessToken;
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function clearAccessToken(): void {
  accessToken = null;
}

type AuthErrorPayload = {
  error?: {
    code?: string;
    message?: string;
  };
};

function normalizeApiBase(value: string): string {
  const trimmed = value.replace(/\/+$/, '');
  return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
}

const API_URL = normalizeApiBase(import.meta.env.VITE_API_URL ?? '/api');

export class AuthApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = 'AuthApiError';
    this.code = code;
    this.status = status;
  }
}

async function readAuthError(response: Response, fallback: string): Promise<AuthApiError> {
  let payload: unknown;
  try {
    payload = (await response.json()) as AuthErrorPayload;
  } catch {
    return new AuthApiError('INTERNAL_ERROR', fallback, response.status);
  }

  const code =
    typeof payload === 'object' && payload !== null && !Array.isArray(payload)
      ? ((payload as AuthErrorPayload).error?.code ?? 'INTERNAL_ERROR')
      : 'INTERNAL_ERROR';
  const message =
    typeof payload === 'object' && payload !== null && !Array.isArray(payload)
      ? ((payload as AuthErrorPayload).error?.message ?? fallback)
      : fallback;
  return new AuthApiError(code, message, response.status);
}

function isLoginResponse(value: unknown): value is LoginResponse {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const user = v.user as Record<string, unknown> | undefined;
  return (
    typeof v.accessToken === 'string' &&
    typeof user === 'object' &&
    user !== null &&
    !Array.isArray(user) &&
    typeof user.id === 'string' &&
    typeof user.email === 'string' &&
    (user.role === 'admin' || user.role === 'reception') &&
    typeof user.shopId === 'string'
  );
}

export async function login(email: string, password: string): Promise<LoginResponse> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ email, password }),
    });
  } catch {
    throw new AuthApiError('NETWORK_ERROR', 'Não foi possível conectar ao servidor.', 0);
  }

  if (!response.ok) {
    const fallback =
      response.status === 429
        ? 'Muitas tentativas. Tente novamente em alguns minutos.'
        : 'Credenciais inválidas.';
    throw await readAuthError(response, fallback);
  }

  const payload: unknown = await response.json();
  if (!isLoginResponse(payload)) {
    throw new AuthApiError('INTERNAL_ERROR', 'Resposta de login inválida.', response.status);
  }

  setAccessToken(payload.accessToken);
  return payload;
}

export type SignupInput = {
  shopName: string;
  shopAddress?: string | null;
  email: string;
  password: string;
};

export type SignupResponse = LoginResponse & {
  shop: { id: string; name: string; address: string | null };
};

function isSignupResponse(value: unknown): value is SignupResponse {
  if (!isLoginResponse(value)) return false;
  const shop = (value as Record<string, unknown>).shop as Record<string, unknown> | undefined;
  return (
    typeof shop === 'object' &&
    shop !== null &&
    !Array.isArray(shop) &&
    typeof shop.id === 'string' &&
    typeof shop.name === 'string' &&
    (shop.address === null || typeof shop.address === 'string')
  );
}

export async function fetchSignupAvailability(): Promise<boolean> {
  try {
    const response = await fetch(`${API_URL}/auth/signup-availability`, {
      method: 'GET',
      credentials: 'include',
    });
    if (!response.ok) return false;
    const payload: unknown = await response.json();
    return (
      typeof payload === 'object' &&
      payload !== null &&
      !Array.isArray(payload) &&
      (payload as { available?: unknown }).available === true
    );
  } catch {
    return false;
  }
}

export async function signup(input: SignupInput): Promise<SignupResponse> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        shopName: input.shopName,
        shopAddress: input.shopAddress ?? null,
        email: input.email,
        password: input.password,
      }),
    });
  } catch {
    throw new AuthApiError('NETWORK_ERROR', 'Não foi possível conectar ao servidor.', 0);
  }

  if (!response.ok) {
    const fallback =
      response.status === 429
        ? 'Muitas tentativas. Tente novamente em alguns minutos.'
        : response.status === 403
          ? 'O cadastro de novas lojas ainda não está disponível.'
          : response.status === 409
            ? 'Este e-mail já está em uso.'
            : 'Não foi possível criar a loja.';
    throw await readAuthError(response, fallback);
  }

  const payload: unknown = await response.json();
  if (!isSignupResponse(payload)) {
    throw new AuthApiError('INTERNAL_ERROR', 'Resposta de cadastro inválida.', response.status);
  }

  setAccessToken(payload.accessToken);
  return payload;
}

export async function refreshSession(): Promise<LoginResponse | null> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    });
  } catch {
    return null;
  }

  if (!response.ok) {
    if (response.status === 401) {
      clearAccessToken();
      return null;
    }
    return null;
  }

  try {
    const payload: unknown = await response.json();
    if (!isLoginResponse(payload)) {
      clearAccessToken();
      return null;
    }
    setAccessToken(payload.accessToken);
    return payload;
  } catch {
    clearAccessToken();
    return null;
  }
}

/**
 * Single-flight refresh. Returns the new access token or null.
 * Used by the API wrapper on 401.
 */
export async function refreshAccessTokenOnce(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = refreshSession()
      .then((result) => result?.accessToken ?? null)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

export async function logoutSession(): Promise<void> {
  try {
    await fetch(`${API_URL}/auth/logout`, {
      method: 'POST',
      credentials: 'include',
    });
  } catch {
    // Local logout still proceeds.
  } finally {
    clearAccessToken();
  }
}

export function getApiUrl(): string {
  return API_URL;
}

export type { AuthUser };

type UnauthorizedHandler = () => void;
const unauthorizedHandlers = new Set<UnauthorizedHandler>();

export function onUnauthorized(handler: UnauthorizedHandler): () => void {
  unauthorizedHandlers.add(handler);
  return () => {
    unauthorizedHandlers.delete(handler);
  };
}

export function notifyUnauthorized(): void {
  unauthorizedHandlers.forEach((handler) => handler());
}
