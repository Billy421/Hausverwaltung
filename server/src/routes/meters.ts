import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import {
  createMeterReadingSchema,
  createMeterSchema,
  meterTypeSchema,
  updateMeterReadingSchema,
  updateMeterSchema,
} from '@hausverwaltung/shared';
import { AppError } from '../errors.js';
import {
  createMeter,
  createMeterReading,
  deleteMeter,
  deleteMeterReading,
  getMeterById,
  listMeters,
  updateMeter,
  updateMeterReading,
} from '../services/meterService.js';

function parsePositiveId(raw: string, label = 'Zähler-ID'): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError(400, `Ungültige ${label}.`);
  }
  return id;
}

export function registerMeterRoutes(app: FastifyInstance, db: DatabaseSync): void {
  app.get('/api/meters', async (request) => {
    const query = request.query as {
      unitId?: string;
      meterType?: string;
      includeInactive?: string;
      search?: string;
    };

    let unitId: number | 'house' | undefined;
    if (query.unitId === 'house') {
      unitId = 'house';
    } else if (query.unitId) {
      unitId = parsePositiveId(query.unitId, 'Einheiten-ID');
    }

    const meterType = query.meterType ? meterTypeSchema.parse(query.meterType) : undefined;

    return listMeters(db, {
      unitId,
      meterType,
      includeInactive: query.includeInactive === 'true',
      search: query.search,
    });
  });

  app.get('/api/meters/:id', async (request) => {
    const { id } = request.params as { id: string };
    return getMeterById(db, parsePositiveId(id));
  });

  app.post('/api/meters', async (request, reply) => {
    const input = createMeterSchema.parse(request.body);
    const created = createMeter(db, input);
    return reply.status(201).send(created);
  });

  app.patch('/api/meters/:id', async (request) => {
    const { id } = request.params as { id: string };
    const input = updateMeterSchema.parse(request.body);
    return updateMeter(db, parsePositiveId(id), input);
  });

  app.delete('/api/meters/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    deleteMeter(db, parsePositiveId(id));
    return reply.status(204).send();
  });

  app.post('/api/meters/:id/readings', async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = createMeterReadingSchema.parse(request.body);
    const updated = createMeterReading(db, parsePositiveId(id), input);
    return reply.status(201).send(updated);
  });

  app.patch('/api/meter-readings/:id', async (request) => {
    const { id } = request.params as { id: string };
    const input = updateMeterReadingSchema.parse(request.body);
    return updateMeterReading(db, parsePositiveId(id, 'Ablesungs-ID'), input);
  });

  app.delete('/api/meter-readings/:id', async (request) => {
    const { id } = request.params as { id: string };
    return deleteMeterReading(db, parsePositiveId(id, 'Ablesungs-ID'));
  });
}
