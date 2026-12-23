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
        const accepted = await this.acceptLegacy(socket, client, token);
        if (accepted && client === 'driver') {
          await this.identifyLegacyDriverDevice(socket, deviceToken);
        }
      } catch {
        this.reject(socket, 'Não autorizado para conectar no realtime.');
      }
      return;
    }

    try {
      if (client === 'reception') {
        const shopId = await this.authenticateReception(token);
        if (!shopId) {
          this.reject(socket, 'Não autorizado para conectar no realtime.');
          return;
        }
        await this.acceptAuthenticated(socket, client, shopId);
        return;
      }

      const device = await this.authenticateDriver(deviceToken ?? token);
      if (!device) {
        this.reject(socket, 'Não autorizado para conectar no realtime.');
        return;
      }
      await this.acceptAuthenticated(socket, client, device.shopId, device.id);
    } catch {
      this.reject(socket, 'Não autorizado para conectar no realtime.');
    }
  }

  handleDisconnect(@ConnectedSocket() socket: Socket) {
    this.logger.log(`Realtime disconnected socket=${socket.id}`);
  }

  private async acceptLegacy(socket: Socket, client: RealtimeClientRole, token: string | undefined): Promise<boolean> {
    const expectedToken = readAuthString(process.env.REALTIME_CLIENT_TOKEN);
    if (expectedToken && token !== expectedToken) {
      const receptionJwtOk = client === 'reception' && await this.isValidReceptionJwt(token);
      if (!receptionJwtOk) {
        this.reject(socket, 'Não autorizado para conectar no realtime.');
        return false;
      }
    }

    if (!expectedToken) {
      this.logger.warn(`Realtime accepted without REALTIME_CLIENT_TOKEN client=${client}`);
    }

    const room = this.realtime.roomForRole(client);
    void socket.join(room);
    socket.data.client = client;
    socket.emit('realtime.connected', this.realtime.buildEnvelope('realtime.connected', {
      client,
      rooms: [room],
      serverTime: new Date().toISOString(),
    }));
    this.logger.log(`Realtime connected client=${client} socket=${socket.id}`);
    return true;
  }

  private async acceptAuthenticated(
    socket: Socket,
    client: RealtimeClientRole,
    shopId: string,
    driverDeviceId?: string,
  ) {
    const room = this.realtime.roomForShopRole(shopId, client);
    await socket.join(room);
    socket.data.shopId = shopId;
    socket.data.client = client;
    if (driverDeviceId) socket.data.driverDeviceId = driverDeviceId;
    socket.emit('realtime.connected', this.realtime.buildEnvelope('realtime.connected', {
      client,
      rooms: [room],
      serverTime: new Date().toISOString(),
    }));
    this.logger.log(`Realtime connected client=${client} socket=${socket.id}`);
  }

  private async identifyLegacyDriverDevice(socket: Socket, deviceToken: string | undefined) {
    if (!deviceToken) return;
    try {
      const device = await this.lookupActiveDriverDevice(deviceToken);
      if (device) socket.data.driverDeviceId = device.id;
    } catch {
      // Identification is best-effort; a missing or invalid token must not reject the legacy handshake.
    }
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

  private async authenticateDriver(credential: string | undefined): Promise<{ id: string; shopId: string } | null> {
    return this.lookupActiveDriverDevice(credential);
  }

  private async lookupActiveDriverDevice(credential: string | undefined): Promise<{ id: string; shopId: string } | null> {
    if (!credential || looksLikeJwt(credential)) return null;
    const tokenHash = hashOpaqueToken(credential);
    const device = await this.prisma.driverDevice.findUnique({
      where: { tokenHash },
      select: { id: true, shopId: true, platform: true, deviceId: true, revokedAt: true },
    });
    if (!device || device.revokedAt) return null;
    if (device.platform !== 'android' && device.platform !== 'ios') return null;
    return { id: device.id, shopId: device.shopId };
  }

  private reject(socket: Socket, message: string) {
    this.realtime.emitErrorToSocket(socket, { code: 'UNAUTHORIZED', message });
    socket.disconnect(true);
  }
}
