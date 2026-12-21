import { Body, Controller, Get, HttpCode, HttpException, HttpStatus, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { JwtAuthGuard, unauthorized } from './jwt-auth.guard';

function invalidCredentials(): never {
  throw new HttpException(
    { error: { code: 'INVALID_CREDENTIALS', message: 'Credenciais inválidas.' } },
    HttpStatus.UNAUTHORIZED,
  );
}

function rateLimited(): never {
  throw new HttpException(
    { error: { code: 'RATE_LIMITED', message: 'Muitas tentativas. Tente novamente em alguns minutos.' } },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

function invalidSession(): never {
  throw new HttpException(
    { error: { code: 'UNAUTHORIZED', message: 'Sessão inválida ou expirada.' } },
    HttpStatus.UNAUTHORIZED,
  );
}

function configError(): never {
  throw new HttpException(
    { error: { code: 'INTERNAL_ERROR', message: 'Erro interno do servidor.' } },
    HttpStatus.INTERNAL_SERVER_ERROR,
  );
}

@Controller('api/auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const input = this.auth.validateLoginBody(body);
    const result = await this.auth.login(input, req, res);
    if ('error' in result) {
      if (result.error === 'INVALID_CREDENTIALS') invalidCredentials();
      if (result.error === 'RATE_LIMITED') rateLimited();
      configError();
    }
    return { accessToken: result.accessToken, user: result.user };
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const result = await this.auth.refresh(req, res);
    if ('error' in result) {
      if (result.error === 'UNAUTHORIZED') invalidSession();
      configError();
    }
    return { accessToken: result.accessToken, user: result.user };
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(req, res);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async me(@Req() req: Request & { authUser?: { id: string; email: string; role: 'admin' | 'reception'; shopId: string } }) {
    if (!req.authUser) unauthorized();
    return { user: req.authUser };
  }
}
