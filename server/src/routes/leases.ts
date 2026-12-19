import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import {
  createLeaseSchema,
  createRentScheduleSchema,
  leaseStatusSchema,
  updateLeaseSchema,
  updateRentScheduleSchema,
} from '@hausverwaltung/shared';
import { AppError } from '../errors.js';
import {
  addRentSchedule,
  createLease,
  deleteLease,
  deleteRentSchedule,
  getLeaseDetail,
  listLeases,
  updateLease,
  updateRentSchedule,
} from '../services/leaseService.js';

function parseId(raw: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw new AppError(400, 'Ungültige ID.');
  }
  return n;
}

const listQuerySchema = z.object({
  status: leaseStatusSchema.optional(),
  unitId: z.coerce.number().int().positive().optional(),
  search: z.string().optional(),
});

export function registerLeaseRoutes(app: FastifyInstance, db: DatabaseSync): void {
  app.get('/api/leases', async (request) => {
    const query = listQuerySchema.parse(request.query);
    return listLeases(db, query);
  });

  app.get('/api/leases/:id', async (request) => {
    const { id } = request.params as { id: string };
    return getLeaseDetail(db, parseId(id));
  });

  app.post('/api/leases', async (request, reply) => {
    const body = createLeaseSchema.parse(request.body);
    const created = createLease(db, body);
    return reply.status(201).send(created);
  });

  app.put('/api/leases/:id', async (request) => {
    const { id } = request.params as { id: string };
    const body = updateLeaseSchema.parse(request.body);
    return updateLease(db, parseId(id), body);
  });

  app.delete('/api/leases/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    deleteLease(db, parseId(id));
    return reply.status(204).send();
  });

  app.post('/api/leases/:id/rent-schedules', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = createRentScheduleSchema.parse(request.body);
    const updated = addRentSchedule(db, parseId(id), body);
    return reply.status(201).send(updated);
  });

  app.put('/api/leases/:id/rent-schedules/:scheduleId', async (request) => {
    const { id, scheduleId } = request.params as { id: string; scheduleId: string };
    const body = updateRentScheduleSchema.parse(request.body);
    return updateRentSchedule(db, parseId(id), parseId(scheduleId), body);
  });

  app.delete('/api/leases/:id/rent-schedules/:scheduleId', async (request) => {
    const { id, scheduleId } = request.params as { id: string; scheduleId: string };
    return deleteRentSchedule(db, parseId(id), parseId(scheduleId));
  });
}
