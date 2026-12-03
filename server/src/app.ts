import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';

import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';

import {
  addRecord,
  readState,
  setReturningToStore,
  updateRecordStatus,
} from './store';
import type { PetRecord } from './types';
import {
  type FieldErrors,
  validateCreateInput,
  validateReturningToStore,
  validateStatusPatch,
} from './validation';

const WEB_DIST = path.resolve(__dirname, '..', '..', 'web', 'dist');
const INDEX_FILE = path.join(WEB_DIST, 'index.html');

function isJsonSyntaxError(error: unknown): boolean {
  if (!(error instanceof SyntaxError)) {
    return false;
  }
  const candidate = error as SyntaxError & { type?: unknown; status?: unknown };
  return candidate.type === 'entity.parse.failed' || candidate.status === 400;
}

function isObjectBody(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sendBadRequest(res: Response): void {
  res.status(400).json({
    error: {
      code: 'BAD_REQUEST',
      message: 'Corpo da requisição inválido.',
    },
  });
}

function sendValidationError(res: Response, message: string, fields: FieldErrors): void {
  res.status(422).json({
    error: {
      code: 'VALIDATION_ERROR',
      message,
      fields,
    },
  });
}

function sendNotFound(res: Response): void {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: 'Cadastro não encontrado.',
    },
  });
}

export function createApp() {
  const app = express();

  app.use(cors({ origin: 'http://localhost:5173' }));
  app.use(express.json());

  app.get('/api/records', async (_req, res, next) => {
    try {
      const state = await readState();
      res.status(200).json(state);
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/records', async (req, res, next) => {
    try {
      const body: unknown = req.body;
      if (!isObjectBody(body)) {
        sendBadRequest(res);
        return;
      }

      const result = validateCreateInput(body);
      if (!result.ok) {
        sendValidationError(res, 'Não foi possível salvar o cadastro.', result.fields);
        return;
      }

      const record: PetRecord = {
        id: randomUUID(),
        ...result.value,
        createdAt: new Date().toISOString(),
        pickupStatus: 'pendente',
        returnStatus: 'pendente',
      };
      await addRecord(record);
      res.status(201).json({ record });
    } catch (error) {
      next(error);
    }
  });

  app.patch('/api/records/:id', async (req, res, next) => {
    try {
      const body: unknown = req.body;
      if (!isObjectBody(body)) {
        sendBadRequest(res);
        return;
      }

      const result = validateStatusPatch(body);
      if (!result.ok) {
        sendValidationError(res, 'Não foi possível atualizar o status.', result.fields);
        return;
      }

      const record = await updateRecordStatus(req.params.id, result.value);
      if (record === null) {
        sendNotFound(res);
        return;
      }

      res.status(200).json({ record });
    } catch (error) {
      next(error);
    }
  });

  app.patch('/api/state', async (req, res, next) => {
    try {
      const body: unknown = req.body;
      if (!isObjectBody(body)) {
        sendBadRequest(res);
        return;
      }

      const result = validateReturningToStore(body);
      if (!result.ok) {
        sendValidationError(res, 'Não foi possível atualizar o status.', result.fields);
        return;
      }

      const returningToStore = await setReturningToStore(result.value);
      res.status(200).json({ returningToStore });
    } catch (error) {
      next(error);
    }
  });

  // Unknown API routes must return the JSON envelope instead of the SPA fallback.
  app.use('/api', (_req, res) => {
    sendNotFound(res);
  });

  // Serve the built SPA when it exists; the API keeps working without a build.
  if (existsSync(INDEX_FILE)) {
    app.use(express.static(WEB_DIST));
    app.get('*', (_req, res, next) => {
      res.sendFile(INDEX_FILE, (error) => {
        if (error) {
          next(error);
        }
      });
    });
  }

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (isJsonSyntaxError(error)) {
      sendBadRequest(res);
      return;
    }

    console.error('Erro interno da API PetRoute:', error);
    res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Erro interno do servidor.',
      },
    });
  });

  return app;
}

export const app = createApp();
export default app;
