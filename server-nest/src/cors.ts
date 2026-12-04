export function normalizeCorsOrigin(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(withScheme);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function resolveCorsOrigins(env: NodeJS.ProcessEnv = process.env): Set<string> {
  const origins = new Set<string>([
    'http://localhost:5173',
    'http://127.0.0.1:5173',
  ]);

  const configured = [
    env.CORS_ORIGIN,
    env.FRONTEND_URL,
    env.PUBLIC_FRONTEND_URL,
    env.APP_URL,
  ];

  for (const value of configured) {
    if (value) {
      const origin = normalizeCorsOrigin(value);
      if (origin) origins.add(origin);
    }
  }

  for (const value of [env.CORS_ORIGINS]) {
    if (!value) continue;
    for (const item of value.split(',')) {
      const origin = normalizeCorsOrigin(item);
      if (origin) origins.add(origin);
    }
  }

  for (const value of [env.VITE_API_URL]) {
    if (!value) continue;
    if (/^https?:\/\//i.test(value.trim())) {
      const origin = normalizeCorsOrigin(value);
      if (origin) origins.add(origin);
    }
  }

  for (const value of [env.RAILWAY_PUBLIC_DOMAIN, env.RAILWAY_STATIC_URL]) {
    if (!value) continue;
    for (const item of value.split(',')) {
      const origin = normalizeCorsOrigin(item);
      if (origin) origins.add(origin);
    }
  }

  return origins;
}

export function corsOriginCallback(
  origin: string | undefined,
  callback: (error: Error | null, allow?: boolean) => void,
): void {
  if (!origin) {
    callback(null, true);
    return;
  }

  let requestOrigin: string;
  try {
    requestOrigin = new URL(origin).origin;
  } catch {
    callback(null, false);
    return;
  }

  const allowed = resolveCorsOrigins().has(requestOrigin);
  callback(null, allowed);
}
