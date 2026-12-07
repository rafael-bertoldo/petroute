import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { notFound, ValidationException } from '../common/errors';
import type { FieldErrors } from '../common/errors';
import { CreateInput, DetailsPatch, StatusPatch } from './validation';
import { PickupEstimatorService } from './pickup-estimator.service';

@Injectable()
export class RecordsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly estimator: PickupEstimatorService = new PickupEstimatorService(),
  ) {}

  async getState() {
    const [items, state] = await Promise.all([
      this.prisma.petRecord.findMany({ orderBy: { createdAt: 'desc' } }),
      this.prisma.appState.findUnique({ where: { id: 1 } }),
    ]);
    return {
      items: items.map((item) => this.serialize(item)),
      returningToStore: state?.returningToStore ?? false,
    };
  }

  async create(input: CreateInput) {
    // Route estimation is temporarily disabled. The estimator remains available
    // for future re-enable without changing schema or API contracts.
    // const estimate = await this.estimator.estimate(input.address);
    const record = await this.prisma.petRecord.create({
      data: { id: randomUUID(), ...input, pickupStatus: 'pendente', returnStatus: 'pendente' },
    });
    return this.serialize(record);
  }

  async updateDetails(id: string, patch: DetailsPatch) {
    try {
      const existing = await this.prisma.petRecord.findUnique({ where: { id } });
      if (!existing) notFound();
      if (existing.pickupStatus === 'coletado' && existing.returnStatus === 'entregue') {
        throw new ValidationException('Não foi possível editar o cadastro concluído.', {
          address: 'Cadastro concluído não pode ser editado.',
        });
      }

      const addressChanged = typeof existing.address === 'string'
        && existing.address.trim() !== patch.address;
      // Route estimation is temporarily disabled for address changes as well.
      // Future implementation: const estimate = addressChanged
      //   ? await this.estimator.estimate(patch.address)
      //   : null;
      const estimate = null;

      const record = await this.prisma.petRecord.update({
        where: { id },
        data: {
          address: patch.address,
          pets: patch.pets,
          observations: patch.observations,
          paymentStatus: patch.paymentStatus,
          outstandingAmount: patch.outstandingAmount,
          ...(estimate ?? {}),
        },
      });
      return this.serialize(record);
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') notFound();
      throw error;
    }
  }

  async updateStatus(id: string, patch: StatusPatch) {
    try {
      const existing = await this.prisma.petRecord.findUnique({ where: { id } });
      if (!existing) notFound();

      const fields: FieldErrors = {};
      if (patch.pickupStatus !== undefined) {
        const current = existing.pickupStatus ?? 'pendente';
        const allowed = current === 'pendente'
          ? patch.pickupStatus === 'a_caminho'
          : current === 'a_caminho'
            ? patch.pickupStatus === 'coletado'
            : false;
        if (!allowed) fields.pickupStatus = 'Transição de status de retirada inválida.';
      }
      if (patch.returnStatus !== undefined) {
        const current = existing.returnStatus ?? 'pendente';
        const allowed = current === 'pendente'
          ? patch.returnStatus === 'a_caminho'
          : current === 'a_caminho'
            ? patch.returnStatus === 'entregue'
            : false;
        if (!allowed) fields.returnStatus = 'Transição de status de devolução inválida.';
      }
      if (Object.keys(fields).length) {
        throw new ValidationException('Não foi possível atualizar o status.', fields);
      }

      const data = { ...patch, ...((patch.returnStatus === 'a_caminho' || patch.returnStatus === 'entregue') ? { serviceStatus: null } : {}) };
      const record = await this.prisma.petRecord.update({ where: { id }, data });
      return this.serialize(record);
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') notFound();
      throw error;
    }
  }

  private serialize(record: any) {
    const outstandingAmount = record.outstandingAmount == null
      ? null
      : typeof record.outstandingAmount === 'number'
        ? record.outstandingAmount
        : Number(record.outstandingAmount.toString());
    const {
      paymentStatus,
      estimatedDistanceKm: _estimatedDistanceKm,
      estimatedDurationMin: _estimatedDurationMin,
      estimatedOriginAddress: _estimatedOriginAddress,
      estimatedProvider: _estimatedProvider,
      ...serialized
    } = record;
    const estimatedDistanceKm = record.estimatedDistanceKm == null
      ? null
      : Number(record.estimatedDistanceKm);
    const estimatedDurationMin = record.estimatedDurationMin == null
      ? null
      : Number(record.estimatedDurationMin);
    return {
      ...serialized,
      pickupDate: record.pickupDate instanceof Date ? record.pickupDate.toISOString().slice(0, 10) : (record.pickupDate ?? null),
      paymentStatus,
      paid: paymentStatus === 'pago',
      outstandingAmount,
      estimatedRoundTripDistanceKm: record.estimatedRoundTripDistanceKm == null
        ? (estimatedDistanceKm == null ? null : Math.round(estimatedDistanceKm * 2 * 10) / 10)
        : Number(record.estimatedRoundTripDistanceKm),
      estimatedRoundTripDurationMin: record.estimatedRoundTripDurationMin == null
        ? (estimatedDurationMin == null ? null : estimatedDurationMin * 2)
        : Number(record.estimatedRoundTripDurationMin),
      createdAt: record.createdAt instanceof Date ? record.createdAt.toISOString() : (record.createdAt ?? null),
      completed: record.pickupStatus === 'coletado' && record.returnStatus === 'entregue',
    };
  }

  async delete(id: string) {
    try {
      await this.prisma.petRecord.delete({ where: { id } });
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') notFound();
      throw error;
    }
  }

  async setState(value: boolean) {
    await this.prisma.appState.upsert({
      where: { id: 1 },
      update: { returningToStore: value },
      create: { id: 1, returningToStore: value },
    });
    if (!value) { await this.prisma.petRecord.updateMany({ where: { pickupStatus: 'coletado', returnStatus: 'pendente' }, data: { serviceStatus: 'em_servico' } }); }
    return value;
  }
}
