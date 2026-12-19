import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import {
  createMaintenanceTicketSchema,
  maintenanceCategorySchema,
  maintenancePrioritySchema,
  maintenanceStatusSchema,
  updateMaintenanceTicketSchema,
} from '@hausverwaltung/shared';
import { AppError } from '../errors.js';
import {
  createMaintenanceTicket,
  deleteMaintenanceTicket,
  getMaintenanceTicket,
  listMaintenanceTickets,
  updateMaintenanceTicket,
} from '../services/maintenanceService.js';

function parseId(raw: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw new AppError(400, 'Ungültige ID.');
  }
  return n;
}

const listQuerySchema = z.object({
  status: maintenanceStatusSchema.optional(),
  priority: maintenancePrioritySchema.optional(),
  category: maintenanceCategorySchema.optional(),
  unitId: z.coerce.number().int().positive().optional(),
  contactId: z.coerce.number().int().positive().optional(),
  onlyOpen: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => v === 'true' || v === '1'),
  search: z.string().optional(),
});

export function registerMaintenanceRoutes(app: FastifyInstance, db: DatabaseSync): void {
  app.get('/api/maintenance-tickets', async (request) => {
    const query = listQuerySchema.parse(request.query);
    return listMaintenanceTickets(db, query);
  });

  app.get('/api/maintenance-tickets/:id', async (request) => {
    const { id } = request.params as { id: string };
    return getMaintenanceTicket(db, parseId(id));
  });

  app.post('/api/maintenance-tickets', async (request, reply) => {
    const body = createMaintenanceTicketSchema.parse(request.body);
    const created = createMaintenanceTicket(db, body);
    return reply.status(201).send(created);
  });

  app.put('/api/maintenance-tickets/:id', async (request) => {
    const { id } = request.params as { id: string };
    const body = updateMaintenanceTicketSchema.parse(request.body);
    return updateMaintenanceTicket(db, parseId(id), body);
  });

  app.delete('/api/maintenance-tickets/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    deleteMaintenanceTicket(db, parseId(id));
    return reply.status(204).send();
  });
}
