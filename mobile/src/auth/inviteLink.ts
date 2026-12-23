/**
 * Invite code extraction for deep links and pasted values.
 *
 * Accepted inputs:
 * - `petroute://invite?code=<code>`
 * - `https://<host>/motorista?invite=<code>` (or any URL with `code`/`invite`)
 * - a raw code pasted by the user.
 *
 * The code is never logged; callers only pass it to the claim endpoint.
 */

import * as Linking from 'expo-linking';

function firstQueryValue(queryParams: unknown, keys: readonly string[]): string | null {
  if (!queryParams || typeof queryParams !== 'object') return null;
  const params = queryParams as Record<string, unknown>;
  for (const key of keys) {
    const value = params[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

function fromQueryString(value: string): string | null {
  const match = value.match(/[?&](?:code|invite)=([^&#]+)/);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]).trim() || null;
  } catch {
    return match[1].trim() || null;
  }
}

/** Returns the invite code from a supported URL, or `null` otherwise. */
export function extractInviteCode(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;

  try {
    const parsed = Linking.parse(trimmed);
    const fromParsed = firstQueryValue(parsed.queryParams, ['code', 'invite']);
    if (fromParsed) return fromParsed;
  } catch {
    // Malformed URL: fall through to the conservative query-string parser.
  }

  return fromQueryString(trimmed);
}

/**
 * Normalizes either a raw invite code or a pasted deep/web link into the code
 * sent to the API. Whitespace inside a raw code is removed (line breaks from
 * messaging apps are common).
 */
export function normalizeInviteInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const looksLikeUrl =
    /^[a-z][a-z\d+\-.]*:\/\//i.test(trimmed) || trimmed.startsWith('/');
  if (looksLikeUrl) return extractInviteCode(trimmed);

  return trimmed.replace(/\s+/g, '') || null;
}
