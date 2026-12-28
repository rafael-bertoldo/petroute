import { Injectable } from '@nestjs/common';

type AttemptState = { count: number; windowStart: number; blockedUntil: number };

@Injectable()
export class LoginRateLimitService {
  private readonly attempts = new Map<string, AttemptState>();
  private readonly windowMs = 15 * 60 * 1000;
  private readonly maxFailures = 5;
  // Injectable field so tests can override clock without DI changes.
  now: () => number = () => Date.now();

  private key(ip: string, email: string, kind: 'login' | 'signup' = 'login'): string {
    const normalizedIp = (ip || 'unknown').trim().toLowerCase();
    const normalizedEmail = (email || '').trim().toLowerCase();
    return `${kind}::${normalizedIp}::${normalizedEmail}`;
  }

  private pruneIfExpired(key: string, state: AttemptState, now: number) {
    if (state.blockedUntil > 0 && state.blockedUntil <= now) {
      this.attempts.delete(key);
      return true;
    }
    if (state.blockedUntil === 0 && now - state.windowStart >= this.windowMs) {
      this.attempts.delete(key);
      return true;
    }
    return false;
  }

  isBlocked(ip: string, email: string, kind: 'login' | 'signup' = 'login'): boolean {
    const key = this.key(ip, email, kind);
    const state = this.attempts.get(key);
    if (!state) return false;
    const now = this.now();
    if (this.pruneIfExpired(key, state, now)) return false;
    return state.blockedUntil > now;
  }

  recordFailure(ip: string, email: string, kind: 'login' | 'signup' = 'login'): void {
    const key = this.key(ip, email, kind);
    const now = this.now();
    const existing = this.attempts.get(key);
    if (!existing || this.pruneIfExpired(key, existing, now)) {
      this.attempts.set(key, { count: 1, windowStart: now, blockedUntil: 1 >= this.maxFailures ? now + this.windowMs : 0 });
      return;
    }
    // If currently blocked, keep blocked.
    if (existing.blockedUntil > now) return;
    // Reset window if it elapsed (safety; prune should have handled).
    if (now - existing.windowStart >= this.windowMs) {
      existing.count = 0;
      existing.windowStart = now;
      existing.blockedUntil = 0;
    }
    existing.count += 1;
    if (existing.count >= this.maxFailures) {
      existing.blockedUntil = now + this.windowMs;
    }
    this.attempts.set(key, existing);
  }

  clear(ip: string, email: string, kind: 'login' | 'signup' = 'login'): void {
    this.attempts.delete(this.key(ip, email, kind));
  }

  // For tests / operational visibility (not exposed by API).
  resetAll(): void {
    this.attempts.clear();
  }
}
