import { BadRequestException, Catch, ExceptionFilter, ArgumentsHost, HttpException, HttpStatus } from '@nestjs/common';

export type FieldErrors = Partial<Record<
  | 'tutor'
  | 'address'
  | 'cep'
  | 'pets'
  | 'pickupDate'
  | 'pickupTime'
  | 'observations'
  | 'paymentStatus'
  | 'paid'
  | 'outstandingAmount'
  | 'deliveryFeeAmount'
  | 'pickupStatus'
  | 'returnStatus'
  | 'returningToStore'
  | 'minKm'
  | 'maxKm'
  | 'feeAmount'
  | 'tiers'
  | 'stops'
  | 'source'
  | 'expectedVersion'
  | 'shopAddress'
  | 'shopId',
  string
>>;

export class ValidationException extends HttpException {
  constructor(message: string, fields: FieldErrors) {
    super({ error: { code: 'VALIDATION_ERROR', message, fields } }, HttpStatus.UNPROCESSABLE_ENTITY);
  }
}

export function badRequest(): never {
  throw new BadRequestException({ error: { code: 'BAD_REQUEST', message: 'Corpo da requisição inválido.' } });
}

export function notFound(): never {
  throw new HttpException({ error: { code: 'NOT_FOUND', message: 'Cadastro não encontrado.' } }, HttpStatus.NOT_FOUND);
}

export function routeConflict(): never {
  throw new HttpException(
    {
      error: {
        code: 'ROUTE_CONFLICT',
        message: 'A rota foi alterada em outra tela. Recarregue e tente de novo.',
      },
    },
    HttpStatus.CONFLICT,
  );
}

export function shopScopeRequired(): never {
  throw new HttpException(
    {
      error: {
        code: 'SHOP_SCOPE_REQUIRED',
        message: 'Contexto da loja ausente. Autentique-se para continuar.',
      },
    },
    HttpStatus.UNAUTHORIZED,
  );
}

type CodedError = Error & { code?: string };

function codedError(exception: unknown): CodedError | null {
  if (!(exception instanceof Error)) return null;
  const code = (exception as CodedError).code;
  return typeof code === 'string' && code.length > 0 ? (exception as CodedError) : null;
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const payload = exception.getResponse();
      // Malformed JSON fails in the body parser, before the controller, with Nest's default shape.
      if (
        status === HttpStatus.BAD_REQUEST &&
        typeof (payload as { error?: unknown }).error !== 'object' &&
        ctx.getRequest<{ path?: string }>().path?.startsWith('/api/routes/')
      ) {
        response.status(status).json({ error: { code: 'BAD_REQUEST', message: 'Corpo da requisição inválido.' } });
        return;
      }
      response.status(status).json(payload);
      return;
    }

    const coded = codedError(exception);
    if (coded?.code === 'SHOP_SCOPE_REQUIRED') {
      response.status(HttpStatus.UNAUTHORIZED).json({
        error: {
          code: 'SHOP_SCOPE_REQUIRED',
          message: 'Contexto da loja ausente. Autentique-se para continuar.',
        },
      });
      return;
    }

    console.error('Erro interno da API PetRoute:', exception);
    response.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'Erro interno do servidor.' },
    });
  }
}
