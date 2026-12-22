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
import { isAuthEnforced } from '../auth/auth.config';
import { AuthService } from '../auth/auth.service';
import { hashOpaqueToken, looksLikeJwt } from '../auth/driver-token';
import { corsOriginCallback } from '../cors';
import { PrismaService } from '../prisma/prisma.service';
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

  constructor(
    private readonly realtime: RealtimeService,
    private readonly auth: AuthService,
    private readonly prisma: PrismaService,
  ) {}

  afterInit(server: Server) {
    this.realtime.bindServer(server);
    this.logger.log('Realtime gateway initialized');
  }

  async handleConnection(@ConnectedSocket() socket: Socket) {
    const auth = (socket.handshake.auth ?? {}) as Record<string, unknown>;
    const query = (socket.handshake.query ?? {}) as Record<string, unknown>;
    const client = (readAuthString(auth.client) ?? readAuthString(query.client)) as RealtimeClientRole | undefined;
    const token = readAuthString(auth.token) ?? readAuthString(query.token);
    const deviceToken = readAuthString(auth.deviceToken) ?? readAuthString(query.deviceToken);

    if (client !== 'driver' && client !== 'reception') {
      this.reject(socket, 'Cliente realtime inválido.');
      return;
    }

    if (!isAuthEnforced()) {
      try {
        await this.acceptLegacy(socket, client, token);
      } catch {
        this.reject(socket, 'Não autorizado para conectar no realtime.');
      }
      return;
    }

    try {
      const shopId = client === 'reception'
        ? await this.authenticateReception(token)
        : await this.authenticateDriver(deviceToken ?? token);
      if (!shopId) {
        this.reject(socket, 'Não autorizado para conectar no realtime.');
        return;
      }

      const room = this.realtime.roomForShopRole(shopId, client);
      await socket.join(room);
      socket.data.shopId = shopId;
      socket.data.client = client;
      socket.emit('realtime.connected', this.realtime.buildEnvelope('realtime.connected', {
        client,
        rooms: [room],
        serverTime: new Date().toISOString(),
      }));
      this.logger.log(`Realtime connected client=${client} socket=${socket.id}`);
    } catch {
      this.reject(socket, 'Não autorizado para conectar no realtime.');
    }
  }

  handleDisconnect(@ConnectedSocket() socket: Socket) {
    this.logger.log(`Realtime disconnected socket=${socket.id}`);
  }

  private async acceptLegacy(socket: Socket, client: RealtimeClientRole, token: string | undefined) {
    const expectedToken = readAuthString(process.env.REALTIME_CLIENT_TOKEN);
    if (expectedToken && token !== expectedToken) {
      const receptionJwtOk = client === 'reception' && await this.isValidReceptionJwt(token);
      if (!receptionJwtOk) {
        this.reject(socket, 'Não autorizado para conectar no realtime.');
        return;
      }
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

  private async isValidReceptionJwt(token: string | undefined): Promise<boolean> {
    try {
      return (await this.authenticateReception(token)) !== null;
    } catch {
      return false;
    }
  }

  private async authenticateReception(token: string | undefined): Promise<string | null> {
    if (!token || !looksLikeJwt(token)) return null;
    const user = await this.auth.getUserFromAccessToken(token);
    if (!user) return null;
    if (user.role !== 'admin' && user.role !== 'reception') return null;
    return user.shopId;
  }

  private async authenticateDriver(credential: string | undefined): Promise<string | null> {
    if (!credential || looksLikeJwt(credential)) return null;
    const tokenHash = hashOpaqueToken(credential);
    const device = await this.prisma.driverDevice.findUnique({
      where: { tokenHash },
      select: { id: true, shopId: true, platform: true, deviceId: true, revokedAt: true },
    });
    if (!device || device.revokedAt) return null;
    if (device.platform !== 'android' && device.platform !== 'ios') return null;
    return device.shopId;
  }

  private reject(socket: Socket, message: string) {
    this.realtime.emitErrorToSocket(socket, { code: 'UNAUTHORIZED', message });
    socket.disconnect(true);
  }
}
