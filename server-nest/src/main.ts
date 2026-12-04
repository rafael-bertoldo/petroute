import 'reflect-metadata';
import { config } from 'dotenv';
import path from 'node:path';

config({ path: path.resolve(__dirname, '..', '..', '.env') });

import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ApiExceptionFilter } from './common/errors';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn', 'log'] });
  app.enableCors({ origin: 'http://localhost:5173' });
  app.useGlobalFilters(new ApiExceptionFilter());
  const port = Number(process.env.PORT ?? process.env.NEST_PORT ?? 3002);
  await app.listen(port);
  console.log(`API Nest PetRoute rodando em http://localhost:${port}`);
}

bootstrap().catch((error) => {
  console.error('Falha ao iniciar a API Nest PetRoute:', error);
  process.exitCode = 1;
});
