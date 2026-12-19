import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import {
  calendarEventStatusSchema,
  calendarEventTypeSchema,
  createCalendarEventSchema,
  isoDateSchema,
  updateCalendarEventSchema,
} from '@hausverwaltung/shared';
import { AppError } from '../errors.js';
import {
  completeCalendarEvent,
  createCalendarEvent,
  deleteCalendarEvent,
  getCalendarTimeline,
  listCalendarEvents,
  updateCalendarEvent,
} from '../services/calendarService.js';

function parseId(raw: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw new AppError(400, 'Ungültige ID.');
  }
  return n;
}

const listQuerySchema = z.object({
  status: calendarEventStatusSchema.optional(),
  eventType: calendarEventTypeSchema.optional(),
  fromDate: isoDateSchema.optional(),
  toDate: isoDateSchema.optional(),
  includeAuto: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => (v === undefined ? true : v === 'true' || v === '1')),
});

export function registerCalendarRoutes(app: FastifyInstance, db: DatabaseSync): void {
  app.get('/api/calendar-events', async (request) => {
    const query = listQuerySchema.parse(request.query);
    return listCalendarEvents(db, query);
  });

  app.get('/api/calendar-events/timeline', async (request) => {
    const query = listQuerySchema.parse(request.query);
    return getCalendarTimeline(db, query);
  });

  app.post('/api/calendar-events', async (request, reply) => {
    const body = createCalendarEventSchema.parse(request.body);
    const created = createCalendarEvent(db, body);
    return reply.status(201).send(created);
  });

  app.put('/api/calendar-events/:id', async (request) => {
    const { id } = request.params as { id: string };
    const body = updateCalendarEventSchema.parse(request.body);
    return updateCalendarEvent(db, parseId(id), body);
  });

  app.post('/api/calendar-events/:id/complete', async (request) => {
    const { id } = request.params as { id: string };
    return completeCalendarEvent(db, parseId(id));
  });

  app.delete('/api/calendar-events/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    deleteCalendarEvent(db, parseId(id));
    return reply.status(204).send();
  });
}
