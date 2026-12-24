import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import type { Socket } from 'socket.io';
import { RealtimeService } from '../realtime/realtime.service';
import { DriverLocationService } from './driver-location.service';

@WebSocketGateway()
export class DriverLocationGateway implements OnGatewayDisconnect {
  private readonly logger = new Logger(DriverLocationGateway.name);

  constructor(
    private readonly locations: DriverLocationService,
    private readonly realtime: RealtimeService,
  ) {}

  handleDisconnect(@ConnectedSocket() socket: Socket) {
    this.locations.clearThrottle(socket.id);
  }

  @SubscribeMessage('driver.location.update')
  async handleLocationUpdate(
    @ConnectedSocket() socket: Socket,
    @MessageBody() payload: unknown,
  ) {
    if (socket.data?.client !== 'driver') {
      this.realtime.emitErrorToSocket(socket, {
        code: 'UNAUTHORIZED',
        message: 'Somente o motorista pode enviar localização.',
      });
      return;
    }

    const result = await this.locations.acceptUpdate({
      shopId: typeof socket.data?.shopId === 'string' ? socket.data.shopId : undefined,
      driverId: typeof socket.data?.driverDeviceId === 'string' ? socket.data.driverDeviceId : undefined,
      socketId: socket.id,
      payload,
    });

    if (result.invalid) {
      this.realtime.emitErrorToSocket(socket, {
        code: 'VALIDATION_ERROR',
        message: 'Localização inválida.',
      });
      return;
    }

    if (!result.accepted && result.tracking === false) {
      this.logger.log(`Driver location ignored (idle) socket=${socket.id}`);
    }
  }
}
