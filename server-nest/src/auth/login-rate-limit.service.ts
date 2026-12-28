import { Injectable } from '@nestjs/common';

type AttemptState = { count: number; windowStart: number; blockedUntil: number };

@Injectable()
export class LoginRateLimitService {
  private readonly attempts = new Map<string, AttemptState>();
  private readonly signupIpAttempts = new Map<string, AttemptState>();
  private readonly windowMs = 15 * 60 * 1000;
  private readonly maxFailures = 5;
  private readonly signupIpWindowMs = 60 * 60 * 1000;
  private readonly signupMaxAttemptsPerIp = 5;
  // Injectable field so tests can override clock without DI changes.
  now: () => number = () => Date.now();

  private key(ip: string, email: string, kind: 'login' | 'signup' = 'login'): string {
    const normalizedIp = (ip || 'unknown').trim().toLowerCase();
    const normalizedEmail = (email || '').trim().toLowerCase();
    return `${kind}::${normalizedIp}::${normalizedEmail}`;
  }

  private signupIpKey(ip: string): string {
    return `signup-ip::${(ip || 'unknown').trim().toLowerCase()}`;
  }

  private getStateMap(key: string): Map<string, AttemptState> {
    return key.startsWith('signup-ip::') ? this.signupIpAttempts : this.attempts;
  }

  private pruneIfExpired(
    key: string,
    state: AttemptState,
    now: number,
    map: Map<string, AttemptState>,
    windowMs: number = this.windowMs,
  ) {
    if (state.blockedUntil > 0 && state.blockedUntil <= now) {
      map.delete(key);
      return true;
    }
    if (state.blockedUntil === 0 && now - state.windowStart >= windowMs) {
      map.delete(key);
      return true;
    }
    return false;
  }

  isBlocked(ip: string, email: string, kind: 'login' | 'signup' = 'login'): boolean {
    const key = this.key(ip, email, kind);
    const map = this.getStateMap(key);
    const state = map.get(key);
    if (!state) return false;
    const now = this.now();
    if (this.pruneIfExpired(key, state, now, map)) return false;
    return state.blockedUntil > now;
  }

  isSignupIpBlocked(ip: string): boolean {
    const key = this.signupIpKey(ip);
    const state = this.signupIpAttempts.get(key);
    if (!state) return false;
    const now = this.now();
    if (this.pruneIfExpired(key, state, now, this.signupIpAttempts, this.signupIpWindowMs)) {
      return false;
    }
    return state.blockedUntil > now;
  }

  recordSignupAttempt(ip: string): void {
    this.recordAttempt(
      this.signupIpKey(ip),
      this.signupIpAttempts,
      this.signupMaxAttemptsPerIp,
      this.signupIpWindowMs,
    );
  }

  private recordAttempt(
    key: string,
    map: Map<string, AttemptState>,
    maxAttempts: number,
    windowMs: number,
  ): void {
    const now = this.now();
    const existing = map.get(key);
    if (!existing || this.pruneIfExpired(key, existing, now, map, windowMs)) {
      map.set(key, {
        count: 1,
        windowStart: now,
        blockedUntil: 1 >= maxAttempts ? now + windowMs : 0,
      });
      return;
    }
    if (existing.blockedUntil > now) return;
    if (now - existing.windowStart >= windowMs) {
      existing.count = 0;
      existing.windowStart = now;
      existing.blockedUntil = 0;
    }
    existing.count += 1;
    if (existing.count >= maxAttempts) {
      existing.blockedUntil = now + windowMs;
    }
    map.set(key, existing);
  }

  recordFailure(ip: string, email: string, kind: 'login' | 'signup' = 'login'): void {
    this.recordAttempt(this.key(ip, email, kind), this.attempts, this.maxFailures, this.windowMs);
  }

  clear(ip: string, email: string, kind: 'login' | 'signup' = 'login'): void {
    this.attempts.delete(this.key(ip, email, kind));
  }

  // For tests / operational visibility (not exposed by API).
  resetAll(): void {
    this.attempts.clear();
    this.signupIpAttempts.clear();
  }
}
