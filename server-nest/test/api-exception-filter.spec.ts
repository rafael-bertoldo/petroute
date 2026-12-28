import { ArgumentsHost, HttpException, HttpStatus } from '@nestjs/common';
import { ApiExceptionFilter } from '../src/common/errors';

function mockHost() {
  const json = jest.fn();
  const status = jest.fn(() => ({ json }));
  return {
    host: {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
      }),
    } as unknown as ArgumentsHost,
    status,
    json,
  };
}

describe('ApiExceptionFilter', () => {
  let filter: ApiExceptionFilter;

  beforeEach(() => {
    filter = new ApiExceptionFilter();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('maps SHOP_SCOPE_REQUIRED plain errors to 401', () => {
    const { host, status, json } = mockHost();
    const err = Object.assign(new Error('shopId ausente com AUTH_ENFORCE ativo.'), {
      code: 'SHOP_SCOPE_REQUIRED',
    });

    filter.catch(err, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.UNAUTHORIZED);
    expect(json).toHaveBeenCalledWith({
      error: {
        code: 'SHOP_SCOPE_REQUIRED',
        message: 'Contexto da loja ausente. Autentique-se para continuar.',
      },
    });
  });

  it('passes through HttpException unchanged', () => {
    const { host, status, json } = mockHost();
    const err = new HttpException(
      { error: { code: 'NOT_FOUND', message: 'Cadastro não encontrado.' } },
      HttpStatus.NOT_FOUND,
    );

    filter.catch(err, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);
    expect(json).toHaveBeenCalledWith({
      error: { code: 'NOT_FOUND', message: 'Cadastro não encontrado.' },
    });
  });
});