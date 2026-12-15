import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { corsOriginCallback } from '../cors';
import { RealtimeService } from './realtime.service';
import type { RealtimeClientRole } from './realtime.types';

function readAuthString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

@WebSocketGateway({
  cors: { origin: corsOriginCallback, credentials: true },
})
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(RealtimeGateway.name);

  constructor(private readonly realtime: RealtimeService) {}

  afterInit(server: Server) {
    this.realtime.bindServer(server);
    this.logger.log('Realtime gateway initialized');
  }

  handleConnection(@ConnectedSocket() socket: Socket) {
    const auth = (socket.handshake.auth ?? {}) as Record<string, unknown>;
    const query = (socket.handshake.query ?? {}) as Record<string, unknown>;
    const client = (readAuthString(auth.client) ?? readAuthString(query.client)) as RealtimeClientRole | undefined;
    const token = readAuthString(auth.token) ?? readAuthString(query.token);
    const expectedToken = readAuthString(process.env.REALTIME_CLIENT_TOKEN);

    if (client !== 'driver' && client !== 'reception') {
      this.realtime.emitErrorToSocket(socket, { code: 'UNAUTHORIZED', message: 'Cliente realtime inválido.' });
      socket.disconnect(true);
      return;
    }

    if (expectedToken && token !== expectedToken) {
      this.realtime.emitErrorToSocket(socket, { code: 'UNAUTHORIZED', message: 'Não autorizado para conectar no realtime.' });
      socket.disconnect(true);
      return;
    }

    if (!expectedToken) {
      this.logger.warn(`Realtime accepted without REALTIME_CLIENT_TOKEN client=${client}`);
    }

    const room = this.realtime.roomForRole(client);
    void socket.join(room);
    socket.emit('realtime.connected', this.realtime.buildEnvelope('realtime.connected', {
      client,
      rooms: [room],
      serverTime: new Date().toISOString(),
    }));
    this.logger.log(`Realtime connected client=${client} socket=${socket.id}`);
  }

  handleDisconnect(@ConnectedSocket() socket: Socket) {
    this.logger.log(`Realtime disconnected socket=${socket.id}`);
  }
}
