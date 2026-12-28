import 'reflect-metadata';
import { config } from 'dotenv';
import path from 'node:path';
import fs from 'node:fs';

const envCandidates = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(__dirname, '..', '.env'),
  path.resolve(__dirname, '..', '..', '.env'),
];
const envFile = envCandidates.find((candidate) => fs.existsSync(candidate));
if (envFile) config({ path: envFile });

import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';
import { ApiExceptionFilter } from './common/errors';
import { corsOriginCallback } from './cors';

export function findFrontendDist(startDir: string = __dirname): string | null {
  const candidates = [
    path.resolve(startDir, '../../../web/dist'),
    path.resolve(startDir, '../../web/dist'),
  ];
  return candidates.find((candidate) => fs.existsSync(path.join(candidate, 'index.html'))) ?? null;
}

export function configureFrontend(app: NestExpressApplication, startDir: string = __dirname): string | null {
  const frontendDir = findFrontendDist(startDir);
  if (!frontendDir) return null;

  const indexFile = path.join(frontendDir, 'index.html');
  app.useStaticAssets(frontendDir, { index: false });
  app.use((req: Request, res: Response, next: NextFunction) => {
    const isApiRoute = req.path === '/api' || req.path.startsWith('/api/');
    if (!isApiRoute && (req.method === 'GET' || req.method === 'HEAD') && req.accepts('html')) {
      res.sendFile(indexFile);
      return;
    }
    next();
  });
  return frontendDir;
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error', 'warn', 'log'] });
  // Railway (and similar) terminate TLS one hop in front of the app; trust first proxy for req.ip.
  app.set('trust proxy', 1);
  app.enableCors({ origin: corsOriginCallback, credentials: true });
  app.useGlobalFilters(new ApiExceptionFilter());
  configureFrontend(app);
  const port = Number(process.env.PORT ?? process.env.NEST_PORT ?? 3002);
  await app.listen(port);
  console.log(`API Nest PetRoute rodando em http://localhost:${port}`);
}

if (require.main === module) {
  bootstrap().catch((error) => {
    console.error('Falha ao iniciar a API Nest PetRoute:', error);
    process.exitCode = 1;
  });
}
