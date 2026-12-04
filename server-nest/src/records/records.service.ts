import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { notFound, ValidationException } from '../common/errors';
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
    const estimate = await this.estimator.estimate(input.address);
    const record = await this.prisma.petRecord.create({
      data: { id: randomUUID(), ...input, ...estimate, pickupStatus: 'pendente', returnStatus: 'pendente' },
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
      const record = await this.prisma.petRecord.update({
        where: { id },
        data: {
          address: patch.address,
          pets: patch.pets,
          observations: patch.observations,
          paymentStatus: patch.paymentStatus,
          outstandingAmount: patch.outstandingAmount,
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
      const record = await this.prisma.petRecord.update({ where: { id }, data: patch });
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
    const { paymentStatus, ...serialized } = record;
    return {
      ...serialized,
      pickupDate: record.pickupDate instanceof Date ? record.pickupDate.toISOString().slice(0, 10) : (record.pickupDate ?? null),
      paymentStatus,
      paid: paymentStatus === 'pago',
      outstandingAmount,
      createdAt: record.createdAt.toISOString(),
      completed: record.pickupStatus === 'coletado' && record.returnStatus === 'entregue',
    };
  }

  async setState(value: boolean) {
    await this.prisma.appState.upsert({
      where: { id: 1 },
      update: { returningToStore: value },
      create: { id: 1, returningToStore: value },
    });
    return value;
  }
}
