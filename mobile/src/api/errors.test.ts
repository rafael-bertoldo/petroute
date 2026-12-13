import { ApiError, readApiError, readFields } from './errors';

function responseWith(payload: unknown, status = 400): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as unknown as Response;
}

function responseWithInvalidJson(status = 500): Response {
  return {
    ok: false,
    status,
    json: async () => {
      throw new SyntaxError('Unexpected token < in JSON');
    },
  } as unknown as Response;
}

describe('ApiError', () => {
  it('carries code, message, fields and defaults to a non-network error', () => {
    const error = new ApiError('VALIDATION_ERROR', 'Mensagem', {
      pickupStatus: 'Inválido.',
    });

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('ApiError');
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.message).toBe('Mensagem');
    expect(error.fields).toEqual({ pickupStatus: 'Inválido.' });
    expect(error.isNetworkError).toBe(false);
  });

  it('marks network failures explicitly', () => {
    const error = new ApiError('INTERNAL_ERROR', 'Falha de rede', {}, true);
    expect(error.isNetworkError).toBe(true);
  });
});

describe('readFields', () => {
  it('keeps known non-empty string fields and ignores the rest', () => {
    expect(
      readFields({
        pickupStatus: 'Transição inválida.',
        returnStatus: '',
        unknown: 'ignorado',
        paid: 42,
      }),
    ).toEqual({ pickupStatus: 'Transição inválida.' });
  });

  it('returns an empty record for non-object input', () => {
    expect(readFields(undefined)).toEqual({});
    expect(readFields([])).toEqual({});
    expect(readFields('texto')).toEqual({});
  });
});

describe('readApiError', () => {
  const fallback = 'Não foi possível atualizar o status.';

  it('parses the error envelope including fields', async () => {
    const error = await readApiError(
      responseWith({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Não foi possível atualizar o status.',
          fields: { pickupStatus: 'Transição de status de retirada inválida.' },
        },
      }, 422),
      fallback,
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.message).toBe('Não foi possível atualizar o status.');
    expect(error.fields).toEqual({
      pickupStatus: 'Transição de status de retirada inválida.',
    });
    expect(error.isNetworkError).toBe(false);
  });

  it('keeps the server code and message for a 404', async () => {
    const error = await readApiError(
      responseWith({
        error: { code: 'NOT_FOUND', message: 'Cadastro não encontrado.' },
      }, 404),
      fallback,
    );

    expect(error.code).toBe('NOT_FOUND');
    expect(error.message).toBe('Cadastro não encontrado.');
    expect(error.fields).toEqual({});
  });

  it('maps a 422 without a code fallback to INTERNAL_ERROR but keeps message and fields', async () => {
    const error = await readApiError(
      responseWith({ error: { message: 'Dados inválidos.', fields: { pets: 'Informe ao menos 1 pet.' } } }, 422),
      fallback,
    );

    expect(error.code).toBe('INTERNAL_ERROR');
    expect(error.message).toBe('Dados inválidos.');
    expect(error.fields).toEqual({ pets: 'Informe ao menos 1 pet.' });
  });

  it('falls back to INTERNAL_ERROR for a malformed/non-JSON body', async () => {
    const error = await readApiError(responseWithInvalidJson(), fallback);

    expect(error.code).toBe('INTERNAL_ERROR');
    expect(error.message).toBe(fallback);
    expect(error.fields).toEqual({});
  });

  it('falls back for a JSON body that is not an object', async () => {
    const error = await readApiError(responseWith('erro'), fallback);

    expect(error.code).toBe('INTERNAL_ERROR');
    expect(error.message).toBe(fallback);
  });

  it('falls back when the error envelope is missing', async () => {
    const error = await readApiError(
      responseWith({ message: 'sem envelope' }, 500),
      fallback,
    );

    expect(error.code).toBe('INTERNAL_ERROR');
    expect(error.message).toBe(fallback);
    expect(error.fields).toEqual({});
  });

  it('falls back when the envelope has no usable code or message', async () => {
    const error = await readApiError(responseWith({ error: {} }, 400), fallback);

    expect(error.code).toBe('INTERNAL_ERROR');
    expect(error.message).toBe(fallback);
  });
});
