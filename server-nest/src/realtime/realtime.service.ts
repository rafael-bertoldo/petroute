import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import { isAuthEnforced } from '../auth/auth.config';
import type { RealtimeClientRole, RealtimeEnvelope, RealtimeErrorPayload } from './realtime.types';

const DRIVER_DEVICE_REVOKED_ERROR: RealtimeErrorPayload = {
  code: 'UNAUTHORIZED',
  message: 'Não autorizado para conectar no realtime.',
};

@Injectable()
export class RealtimeService {
  private readonly logger = new Logger(RealtimeService.name);
  private server?: Server;

  bindServer(server: Server) {
    this.server = server;
  }

  roomForRole(role: RealtimeClientRole) {
    return `role:${role}`;
  }

  roomForShopRole(shopId: string, role: RealtimeClientRole) {
    return `shop:${shopId}:${role}`;
  }

  buildEnvelope<TPayload>(event: RealtimeEnvelope<TPayload>['event'], payload: TPayload): RealtimeEnvelope<TPayload> {
    return {
      event,
      eventId: randomUUID(),
      occurredAt: new Date().toISOString(),
      version: 1,
      payload,
    };
  }

  emitToRole<TPayload>(role: RealtimeClientRole, event: RealtimeEnvelope<TPayload>['event'], payload: TPayload, shopId?: string) {
    return this.emitToRoles([role], event, payload, shopId);
  }

  emitToRoles<TPayload>(roles: RealtimeClientRole[], event: RealtimeEnvelope<TPayload>['event'], payload: TPayload, shopId?: string) {
    const envelope = this.buildEnvelope(event, payload);
    if (!this.server) {
      this.logger.warn(`Realtime server not bound; dropped event=${event} eventId=${envelope.eventId}`);
      return envelope;
    }
    if (isAuthEnforced()) {
      if (typeof shopId !== 'string' || shopId.length === 0) {
        this.logger.warn(`Realtime skipped emit event=${event} eventId=${envelope.eventId}`);
        return envelope;
      }
      for (const role of roles) {
        this.server.to(this.roomForShopRole(shopId, role)).emit(event, envelope);
      }
      this.logger.log(`Realtime emitted event=${event} eventId=${envelope.eventId} roles=${roles.join(',')}`);
      return envelope;
    }
    for (const role of roles) {
      this.server.to(this.roomForRole(role)).emit(event, envelope);
    }
    this.logger.log(`Realtime emitted event=${event} eventId=${envelope.eventId} roles=${roles.join(',')}`);
    return envelope;
  }

  emitErrorToSocket(socket: { emit: (event: string, payload: unknown) => void }, payload: RealtimeErrorPayload) {
    const envelope = this.buildEnvelope('realtime.error', payload);
    socket.emit('realtime.error', envelope);
    return envelope;
  }

  disconnectDriverDevice(driverDeviceId: string) {
    if (!this.server || typeof driverDeviceId !== 'string' || driverDeviceId.length === 0) return;
    for (const socket of this.server.sockets.sockets.values()) {
      if (readDriverDeviceId(socket) !== driverDeviceId) continue;
      this.emitErrorToSocket(socket, DRIVER_DEVICE_REVOKED_ERROR);
      socket.disconnect(true);
    }
  }
}

function readDriverDeviceId(socket: Socket): string | undefined {
  const value = socket.data?.driverDeviceId;
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}
