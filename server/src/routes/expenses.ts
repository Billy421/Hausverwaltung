import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import {
  createExpenseSchema,
  extractExpenseDocumentSchema,
  updateExpenseSchema,
} from '@hausverwaltung/shared';
import { AppError } from '../errors.js';
import { extractExpenseFromDocument } from '../services/expenseDocumentExtractionService.js';
import {
  createExpense,
  deleteExpense,
  getExpenseById,
  listExpenses,
  updateExpense,
} from '../services/expenseService.js';

function parsePositiveId(raw: string, label = 'Ausgaben-ID'): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError(400, `Ungültige ${label}.`);
  }
  return id;
}

export function registerExpenseRoutes(app: FastifyInstance, db: DatabaseSync): void {
  app.get('/api/expenses', async (request) => {
    const query = request.query as {
      year?: string;
      dateBasis?: string;
      costCategoryId?: string;
      unitId?: string;
      allocatable?: string;
      search?: string;
    };

    let year: number | undefined;
    if (query.year && query.year !== 'all') {
      const parsedYear = Number(query.year);
      if (!Number.isInteger(parsedYear) || parsedYear < 1900 || parsedYear > 2100) {
        throw new AppError(400, 'Ungültiges Jahr.');
      }
      year = parsedYear;
    }

    const dateBasis = query.dateBasis === 'service' ? 'service' : 'payment';
    const costCategoryId = query.costCategoryId
      ? parsePositiveId(query.costCategoryId, 'Kostenarten-ID')
      : undefined;

    let unitId: number | 'house' | undefined;
    if (query.unitId === 'house') {
      unitId = 'house';
    } else if (query.unitId) {
      unitId = parsePositiveId(query.unitId, 'Einheiten-ID');
    }

    let allocatable: boolean | undefined;
    if (query.allocatable === 'true') allocatable = true;
    else if (query.allocatable === 'false') allocatable = false;

    return listExpenses(db, {
      year,
      dateBasis,
      costCategoryId,
      unitId,
      allocatable,
      search: query.search,
    });
  });

  app.get('/api/expenses/:id', async (request) => {
    const { id } = request.params as { id: string };
    return getExpenseById(db, parsePositiveId(id));
  });

  app.post('/api/expenses/extract-from-document', async (request) => {
    const input = extractExpenseDocumentSchema.parse(request.body);
    return extractExpenseFromDocument(db, input);
  });

  app.post('/api/expenses', async (request, reply) => {
    const input = createExpenseSchema.parse(request.body);
    const created = createExpense(db, input);
    return reply.status(201).send(created);
  });

  app.patch('/api/expenses/:id', async (request) => {
    const { id } = request.params as { id: string };
    const input = updateExpenseSchema.parse(request.body);
    return updateExpense(db, parsePositiveId(id), input);
  });

  app.delete('/api/expenses/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    deleteExpense(db, parsePositiveId(id));
    return reply.status(204).send();
  });
}
