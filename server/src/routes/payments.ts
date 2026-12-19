import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import {
  allocateBankTransactionDepositSchema,
  allocateBankTransactionSchema,
  bankTransactionStatusSchema,
  billingMonthSchema,
  chargeStatusSchema,
  csvImportSchema,
  generateRentChargesSchema,
  recordManualPaymentSchema,
  updateBankTransactionSchema,
  updateRentChargeSchema,
} from '@hausverwaltung/shared';
import { currentBillingMonth } from '@hausverwaltung/shared';
import { AppError } from '../errors.js';
import { importBankCsv } from '../services/csvImportService.js';
import {
  allocateBankTransaction,
  allocateBankTransactionToDeposit,
  deleteBankTransaction,
  deletePaymentAllocation,
  deleteRentCharge,
  generateRentCharges,
  getMonthlyRentOverview,
  listBankTransactions,
  recordManualPayment,
  updateBankTransaction,
  updateRentCharge,
} from '../services/paymentService.js';

function parsePositiveId(raw: string, label = 'ID'): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError(400, `Ungültige ${label}.`);
  }
  return id;
}

export function registerPaymentRoutes(app: FastifyInstance, db: DatabaseSync): void {
  // Rent Charges
  app.get('/api/rent-charges', async (request) => {
    const query = request.query as {
      month?: string;
      leaseId?: string;
      status?: string;
      search?: string;
    };
    const billingMonth = query.month
      ? billingMonthSchema.parse(query.month)
      : currentBillingMonth();
    const leaseId = query.leaseId ? parsePositiveId(query.leaseId, 'Vertrags-ID') : undefined;
    const status = query.status ? chargeStatusSchema.parse(query.status) : undefined;

    return getMonthlyRentOverview(db, {
      billingMonth,
      leaseId,
      status,
      search: query.search,
    });
  });

  app.post('/api/rent-charges/generate', async (request) => {
    const input = generateRentChargesSchema.parse(request.body);
    return generateRentCharges(db, input.billingMonth);
  });

  app.patch('/api/rent-charges/:id', async (request) => {
    const { id } = request.params as { id: string };
    const input = updateRentChargeSchema.parse(request.body);
    return updateRentCharge(db, parsePositiveId(id, 'Sollstellungs-ID'), input);
  });

  app.delete('/api/rent-charges/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    deleteRentCharge(db, parsePositiveId(id, 'Sollstellungs-ID'));
    return reply.status(204).send();
  });

  app.post('/api/rent-charges/:id/payments', async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = recordManualPaymentSchema.parse(request.body);
    const updated = recordManualPayment(db, parsePositiveId(id, 'Sollstellungs-ID'), input);
    return reply.status(201).send(updated);
  });

  app.delete('/api/payment-allocations/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    deletePaymentAllocation(db, parsePositiveId(id, 'Zuordnungs-ID'));
    return reply.status(204).send();
  });

  // Bank Transactions & CSV Import
  app.get('/api/bank-transactions', async (request) => {
    const query = request.query as { status?: string; search?: string };
    const status = query.status ? bankTransactionStatusSchema.parse(query.status) : undefined;
    return listBankTransactions(db, { status, search: query.search });
  });

  app.post('/api/bank-transactions/import-csv', async (request, reply) => {
    const input = csvImportSchema.parse(request.body);
    const result = importBankCsv(db, input.csvText);
    return reply.status(201).send(result);
  });

  app.post('/api/bank-transactions/:id/allocate', async (request) => {
    const { id } = request.params as { id: string };
    const input = allocateBankTransactionSchema.parse(request.body);
    return allocateBankTransaction(db, parsePositiveId(id, 'Umsatz-ID'), input);
  });

  app.post('/api/bank-transactions/:id/allocate-deposit', async (request) => {
    const { id } = request.params as { id: string };
    const input = allocateBankTransactionDepositSchema.parse(request.body);
    return allocateBankTransactionToDeposit(db, parsePositiveId(id, 'Umsatz-ID'), input);
  });

  app.patch('/api/bank-transactions/:id', async (request) => {
    const { id } = request.params as { id: string };
    const input = updateBankTransactionSchema.parse(request.body);
    return updateBankTransaction(db, parsePositiveId(id, 'Umsatz-ID'), input);
  });

  app.delete('/api/bank-transactions/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    deleteBankTransaction(db, parsePositiveId(id, 'Umsatz-ID'));
    return reply.status(204).send();
  });
}
