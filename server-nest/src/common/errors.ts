import { BadRequestException, Catch, ExceptionFilter, ArgumentsHost, HttpException, HttpStatus } from '@nestjs/common';

export type FieldErrors = Partial<Record<
  | 'tutor'
  | 'address'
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

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const payload = exception.getResponse();
      response.status(status).json(payload);
      return;
    }

    console.error('Erro interno da API PetRoute:', exception);
    response.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'Erro interno do servidor.' },
    });
  }
}
