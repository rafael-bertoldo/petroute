import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { LoginRateLimitService } from './login-rate-limit.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { AuthEnforceGuard } from './auth-enforce.guard';
import { PickupEstimatorService } from '../records/pickup-estimator.service';

@Global()
@Module({
  controllers: [AuthController],
  providers: [AuthService, LoginRateLimitService, JwtAuthGuard, AuthEnforceGuard, PickupEstimatorService],
  exports: [AuthService, JwtAuthGuard, AuthEnforceGuard],
})
export class AuthModule {}
