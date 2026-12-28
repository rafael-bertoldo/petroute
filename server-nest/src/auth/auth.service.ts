import { createHash, randomBytes } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { readAuthConfig, requireAccessSecret } from './auth.config';
import { clearRefreshCookie, readRefreshCookie, setRefreshCookie } from './cookies';
import { signAccessToken, verifyAccessToken } from './jwt';
import { LoginRateLimitService } from './login-rate-limit.service';
import type { AuthTokenPayload, AuthUser } from './auth.types';
import { badRequest } from '../common/errors';
import { PickupEstimatorService } from '../records/pickup-estimator.service';

type LoginInput = { email: string; password: string };

export type SignupInput = {
  shopName: string;
  shopAddress: string | null;
  email: string;
  password: string;
};

const MIN_SIGNUP_PASSWORD_LENGTH = 8;
const MAX_SHOP_NAME_LENGTH = 120;
const MAX_SHOP_ADDRESS_LENGTH = 300;
const BCRYPT_COST = 12;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (!email || email.length > 254) return null;
  // Simple sanity check; do not over-reject.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

function readPassword(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  if (value.length < 1 || value.length > 200) return null;
  return value;
}

function readSignupPassword(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  if (value.length < MIN_SIGNUP_PASSWORD_LENGTH || value.length > 200) return null;
  // Require at least one letter and one digit (reasonable self-service policy).
  if (!/[A-Za-zÀ-ÿ]/.test(value) || !/\d/.test(value)) return null;
  return value;
}

function readShopName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.trim().replace(/\s+/g, ' ');
  if (!name || name.length > MAX_SHOP_NAME_LENGTH) return null;
  return name;
}

function readShopAddress(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') return null;
  const address = value.trim().replace(/\s+/g, ' ');
  if (!address) return null;
  if (address.length > MAX_SHOP_ADDRESS_LENGTH) return null;
  return address;
}

function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function generateRefreshToken(): string {
  return randomBytes(48).toString('base64url');
}

function toAuthUser(user: { id: string; email: string; role: AuthUser['role']; shopId: string }): AuthUser {
  return { id: user.id, email: user.email, role: user.role, shopId: user.shopId };
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly rateLimit: LoginRateLimitService,
    private readonly estimator: PickupEstimatorService,
  ) {}

  validateLoginBody(body: unknown): LoginInput {
    if (!isObject(body)) badRequest();
    const email = normalizeEmail(body.email);
    const password = readPassword(body.password);
    if (!email || !password) {
      badRequest();
    }
    return { email: email!, password: password! };
  }

  validateSignupBody(body: unknown): SignupInput {
    if (!isObject(body)) badRequest();
    const shopName = readShopName(body.shopName);
    const shopAddress = readShopAddress(body.shopAddress);
    // Reject non-string address when provided (null/undefined ok → null).
    if (body.shopAddress !== undefined && body.shopAddress !== null && typeof body.shopAddress !== 'string') {
      badRequest();
    }
    if (typeof body.shopAddress === 'string' && body.shopAddress.trim() && !shopAddress) {
      badRequest();
    }
    const email = normalizeEmail(body.email);
    const password = readSignupPassword(body.password);
    if (!shopName || !email || !password) {
      badRequest();
    }
    return { shopName: shopName!, shopAddress, email: email!, password: password! };
  }

  isSignupAvailable(env: NodeJS.ProcessEnv = process.env): boolean {
    return readAuthConfig(env).authEnforce;
  }

  private refreshMaxAgeMs(): number {
    const { refreshTtlDays } = readAuthConfig();
    return refreshTtlDays * 24 * 60 * 60 * 1000;
  }

  private refreshExpiresAt(): Date {
    return new Date(Date.now() + this.refreshMaxAgeMs());
  }

  private signAccessTokenForUser(user: AuthUser): string {
    const config = readAuthConfig();
    const secret = requireAccessSecret(config);
    return signAccessToken({ sub: user.id, shopId: user.shopId, role: user.role, email: user.email }, secret, config.accessTtlSeconds);
  }

  async signup(
    input: SignupInput,
    req: Request,
    res: Response,
  ): Promise<
    | { accessToken: string; user: AuthUser; shop: { id: string; name: string; address: string | null } }
    | { error: 'SIGNUP_UNAVAILABLE' }
    | { error: 'EMAIL_TAKEN' }
    | { error: 'RATE_LIMITED' }
    | { error: 'CONFIG' }
  > {
    const config = readAuthConfig();
    if (!config.authEnforce) {
      return { error: 'SIGNUP_UNAVAILABLE' };
    }

    let secret: string;
    try {
      secret = requireAccessSecret(config);
    } catch {
      this.logger.error('Auth signup unavailable: JWT_ACCESS_SECRET is not configured');
      return { error: 'CONFIG' };
    }

    const ip = (req.ip || req.socket?.remoteAddress || 'unknown').toString();
    if (this.rateLimit.isSignupIpBlocked(ip) || this.rateLimit.isBlocked(ip, input.email, 'signup')) {
      return { error: 'RATE_LIMITED' };
    }
    this.rateLimit.recordSignupAttempt(ip);

    const existing = await this.prisma.user.findUnique({
      where: { email: input.email },
      select: { id: true },
    });
    if (existing) {
      this.rateLimit.recordFailure(ip, input.email, 'signup');
      return { error: 'EMAIL_TAKEN' };
    }

    const passwordHash = await bcrypt.hash(input.password, BCRYPT_COST);
    const refreshToken = generateRefreshToken();
    const tokenHash = hashRefreshToken(refreshToken);

    let created: { user: AuthUser; shop: { id: string; name: string; address: string | null } };
    try {
      created = await this.prisma.$transaction(async (tx) => {
        const shop = await tx.shop.create({
          data: {
            name: input.shopName,
            address: input.shopAddress,
          },
          select: { id: true, name: true, address: true },
        });

        await tx.appState.create({
          data: { shopId: shop.id, returningToStore: false },
        });

        const user = await tx.user.create({
          data: {
            shopId: shop.id,
            email: input.email,
            passwordHash,
            role: 'admin',
          },
          select: { id: true, email: true, role: true, shopId: true },
        });

        await tx.refreshSession.create({
          data: {
            shopId: shop.id,
            userId: user.id,
            tokenHash,
            expiresAt: this.refreshExpiresAt(),
            lastUsedAt: new Date(),
          },
          select: { id: true },
        });

        return { user: toAuthUser(user), shop };
      });
    } catch (err) {
      // Unique email race: treat as EMAIL_TAKEN without leaking internals.
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === 'P2002') {
        this.rateLimit.recordFailure(ip, input.email, 'signup');
        return { error: 'EMAIL_TAKEN' };
      }
      throw err;
    }

    // Same as settings address update: geocode best-effort after create (do not fail signup).
    if (created.shop.address) {
      try {
        const coords = await this.estimator.geocodeAddress(created.shop.address);
        if (coords) {
          await this.prisma.shop.update({
            where: { id: created.shop.id },
            data: {
              latitude: coords.latitude,
              longitude: coords.longitude,
              geocodedAt: new Date(),
            },
          });
        }
      } catch (err) {
        this.logger.warn(
          `Signup shop geocode failed for shopId=${created.shop.id}: ${(err as Error)?.message ?? 'unknown error'}`,
        );
      }
    }

    this.rateLimit.clear(ip, input.email, 'signup');
    setRefreshCookie(res, refreshToken, this.refreshMaxAgeMs());
    const accessToken = signAccessToken(
      { sub: created.user.id, shopId: created.user.shopId, role: created.user.role, email: created.user.email },
      secret,
      config.accessTtlSeconds,
    );
    return { accessToken, user: created.user, shop: created.shop };
  }

  async login(input: LoginInput, req: Request, res: Response): Promise<{ accessToken: string; user: AuthUser } | { error: 'INVALID_CREDENTIALS' } | { error: 'RATE_LIMITED' } | { error: 'CONFIG' }> {
    const config = readAuthConfig();
    let secret: string;
    try {
      secret = requireAccessSecret(config);
    } catch (err) {
      this.logger.error('Auth login unavailable: JWT_ACCESS_SECRET is not configured');
      return { error: 'CONFIG' };
    }

    const ip = (req.ip || req.socket?.remoteAddress || 'unknown').toString();
    if (this.rateLimit.isBlocked(ip, input.email)) {
      return { error: 'RATE_LIMITED' };
    }

    const user = await this.prisma.user.findUnique({
      where: { email: input.email },
      select: { id: true, email: true, role: true, shopId: true, passwordHash: true },
    });

    // Generic response: same for unknown user / wrong password.
    const passwordHash = user?.passwordHash ?? '$2a$10$CwTycUXWue0Thq9StjUM0uJ8lvZ9m6s7m3rJ5l5X8tVv8eJ6z8b2a'; // dummy bcrypt hash
    const passwordOk = await bcrypt.compare(input.password, passwordHash);
    if (!user || !passwordOk) {
      this.rateLimit.recordFailure(ip, input.email);
      return { error: 'INVALID_CREDENTIALS' };
    }

    this.rateLimit.clear(ip, input.email);

    const refreshToken = generateRefreshToken();
    const tokenHash = hashRefreshToken(refreshToken);
    await this.prisma.refreshSession.create({
      data: {
        shopId: user.shopId,
        userId: user.id,
        tokenHash,
        expiresAt: this.refreshExpiresAt(),
        lastUsedAt: new Date(),
      },
      select: { id: true },
    });

    setRefreshCookie(res, refreshToken, this.refreshMaxAgeMs());
    const authUser = toAuthUser(user);
    const accessToken = signAccessToken({ sub: user.id, shopId: user.shopId, role: user.role, email: user.email }, secret, config.accessTtlSeconds);
    return { accessToken, user: authUser };
  }

  async refresh(req: Request, res: Response): Promise<{ accessToken: string; user: AuthUser } | { error: 'UNAUTHORIZED' } | { error: 'CONFIG' }> {
    const config = readAuthConfig();
    let secret: string;
    try {
      secret = requireAccessSecret(config);
    } catch {
      this.logger.error('Auth refresh unavailable: JWT_ACCESS_SECRET is not configured');
      return { error: 'CONFIG' };
    }

    const token = readRefreshCookie(req);
    if (!token) return { error: 'UNAUTHORIZED' };
    const tokenHash = hashRefreshToken(token);
    const now = new Date();

    const session = await this.prisma.refreshSession.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        shopId: true,
        userId: true,
        expiresAt: true,
        revokedAt: true,
        rotatedAt: true,
        user: { select: { id: true, email: true, role: true, shopId: true } },
      },
    });

    if (!session || session.revokedAt || session.rotatedAt || session.expiresAt <= now) {
      // Do not clear cookie here unless clearly invalid? safer to clear on explicit invalid.
      clearRefreshCookie(res);
      return { error: 'UNAUTHORIZED' };
    }

    // Rotate: create new session, mark old as rotated/revoked and linked.
    const newToken = generateRefreshToken();
    const newHash = hashRefreshToken(newToken);
    const newExpiresAt = this.refreshExpiresAt();

    const result = await this.prisma.$transaction(async (tx) => {
      const created = await tx.refreshSession.create({
        data: {
          shopId: session.shopId,
          userId: session.userId,
          tokenHash: newHash,
          expiresAt: newExpiresAt,
          lastUsedAt: now,
        },
        select: { id: true },
      });

      const updated = await tx.refreshSession.updateMany({
        where: { id: session.id, revokedAt: null, rotatedAt: null },
        data: { revokedAt: now, rotatedAt: now, replacedByTokenId: created.id, lastUsedAt: now },
      });

      if (updated.count !== 1) {
        // Race / reuse: treat as unauthorized.
        return null;
      }
      return created;
    });

    if (!result) {
      clearRefreshCookie(res);
      return { error: 'UNAUTHORIZED' };
    }

    setRefreshCookie(res, newToken, this.refreshMaxAgeMs());
    const authUser = toAuthUser(session.user);
    const accessToken = signAccessToken({ sub: authUser.id, shopId: authUser.shopId, role: authUser.role, email: authUser.email }, secret, config.accessTtlSeconds);
    return { accessToken, user: authUser };
  }

  async logout(req: Request, res: Response): Promise<void> {
    const token = readRefreshCookie(req);
    if (token) {
      const tokenHash = hashRefreshToken(token);
      const now = new Date();
      // Idempotent: revoke if exists and not already revoked.
      await this.prisma.refreshSession.updateMany({
        where: { tokenHash, revokedAt: null },
        data: { revokedAt: now, lastUsedAt: now },
      });
    }
    clearRefreshCookie(res);
  }

  verifyAccessTokenFromHeader(req: Request): AuthTokenPayload | null {
    const config = readAuthConfig();
    if (!config.accessSecret) return null;
    const header = req.headers?.authorization;
    if (typeof header !== 'string') return null;
    const match = header.match(/^Bearer\s+(.+)$/i);
    if (!match) return null;
    const token = match[1].trim();
    if (!token) return null;
    const result = verifyAccessToken(token, config.accessSecret);
    return result.ok ? result.payload : null;
  }

  async getUserFromAccessToken(token: string): Promise<AuthUser | null> {
    const config = readAuthConfig();
    if (!config.accessSecret || !token) return null;
    const result = verifyAccessToken(token, config.accessSecret);
    if (!result.ok) return null;
    const payload = result.payload;
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true, role: true, shopId: true },
    });
    if (!user) return null;
    // Ensure token claims still align with persisted user/shop.
    if (user.shopId !== payload.shopId || user.role !== payload.role) return null;
    return toAuthUser(user);
  }

  async getMe(req: Request): Promise<AuthUser | null> {
    const header = req.headers?.authorization;
    if (typeof header !== 'string') return null;
    const match = header.match(/^Bearer\s+(.+)$/i);
    if (!match) return null;
    const token = match[1].trim();
    if (!token) return null;
    return this.getUserFromAccessToken(token);
  }
}
