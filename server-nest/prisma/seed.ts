import { config } from 'dotenv';
import path from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, UserRole } from '@prisma/client';
import { Pool } from 'pg';
import bcrypt from 'bcryptjs';

config({ path: path.resolve(__dirname, '..', '.env') });

const DEFAULT_SHOP_NAME = 'Pet Store é o bicho';
const DEFAULT_SHOP_ADDRESS =
  'Av. Dona Adda Mascarenhas de Moraes, 787, Porto Alegre - RS, 91220-140';

function readEnv(name: string): string | undefined {
  const value = process.env[name];
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isBcryptHash(value: string): boolean {
  return /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(value);
}

async function resolvePasswordHash(): Promise<string> {
  const explicitHash = readEnv('ADMIN_PASSWORD_HASH');
  if (explicitHash) {
    if (!isBcryptHash(explicitHash)) {
      throw new Error('ADMIN_PASSWORD_HASH must be a bcrypt hash.');
    }
    return explicitHash;
  }

  const plain = readEnv('ADMIN_PASSWORD');
  if (!plain) {
    throw new Error(
      'Missing admin password. Set ADMIN_PASSWORD_HASH (preferred) or ADMIN_PASSWORD for bootstrap seed.',
    );
  }
  if (plain.length < 8) {
    throw new Error('ADMIN_PASSWORD must be at least 8 characters.');
  }
  // Fallback only: hash at seed time; never persist plaintext.
  return bcrypt.hash(plain, 12);
}

async function main() {
  const databaseUrl = readEnv('DATABASE_URL');
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is not configured.');
  }

  const shopName = readEnv('SHOP_NAME') ?? DEFAULT_SHOP_NAME;
  const shopAddress = readEnv('SHOP_ADDRESS') ?? DEFAULT_SHOP_ADDRESS;
  const adminEmailRaw = readEnv('ADMIN_EMAIL');
  const adminEmail = adminEmailRaw ? normalizeEmail(adminEmailRaw) : undefined;

  const pool = new Pool({ connectionString: databaseUrl });
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });

  try {
    // 1) Ensure default shop exists (idempotent). Reuse existing first shop to preserve migrated data.
    let shop = await prisma.shop.findFirst({ orderBy: { createdAt: 'asc' } });
    if (!shop) {
      shop = await prisma.shop.create({
        data: { name: shopName, address: shopAddress },
      });
      console.log(`[seed] created shop id=${shop.id} name=${shop.name}`);
    } else {
      console.log(`[seed] shop exists id=${shop.id} name=${shop.name} (no changes)`);
    }

    // 2) Ensure per-shop app state row exists (idempotent).
    await prisma.appState.upsert({
      where: { shopId: shop.id },
      update: {},
      create: { shopId: shop.id, returningToStore: false },
    });
    console.log(`[seed] app_state ensured for shopId=${shop.id}`);

    // 3) Ensure admin user exists when bootstrap env provided.
    if (!adminEmail) {
      console.log('[seed] ADMIN_EMAIL not set; skipped admin user bootstrap.');
      return;
    }

    const existingAdmin = await prisma.user.findUnique({ where: { email: adminEmail } });
    if (existingAdmin) {
      console.log(`[seed] admin exists email=${adminEmail} shopId=${existingAdmin.shopId} (no changes)`);
      return;
    }

    const passwordHash = await resolvePasswordHash();
    const created = await prisma.user.create({
      data: {
        shopId: shop.id,
        email: adminEmail,
        passwordHash,
        role: UserRole.admin,
      },
      select: { id: true, email: true, shopId: true, role: true },
    });
    console.log(`[seed] created admin id=${created.id} email=${created.email} shopId=${created.shopId} role=${created.role}`);
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[seed] failed: ${message}`);
  process.exit(1);
});
