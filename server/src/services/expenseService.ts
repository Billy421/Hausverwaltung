import type { DatabaseSync } from 'node:sqlite';
import type {
  AllocationKey,
  CreateExpenseInput,
  ExpenseDetail,
  ExpenseDocumentRef,
  ExpenseListResponse,
  UpdateExpenseInput,
} from '@hausverwaltung/shared';
import { toPlainRow, toPlainRows, withTransaction } from '../db/connection.js';
import { AppError } from '../errors.js';
import { recalcBankTransactionStatus } from './bankTransactionHelpers.js';

interface ExpenseJoinedRow {
  [key: string]: unknown;
  id: number;
  property_id: number;
  cost_category_id: number;
  cost_category_name: string;
  cost_category_code: string;
  betrkv_paragraph: string | null;
  unit_id: number | null;
  unit_code: string | null;
  unit_name: string | null;
  contact_id: number | null;
  contact_company_name: string | null;
  contact_first_name: string | null;
  contact_last_name: string | null;
  bank_transaction_id: number | null;
  title: string;
  vendor_name: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  payment_date: string;
  service_period_start: string;
  service_period_end: string;
  amount_cents: number;
  is_allocatable: number;
  allocation_key: AllocationKey;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

interface DocumentRefRow {
  [key: string]: unknown;
  id: number;
  expense_id: number;
  title: string;
  original_filename: string;
  mime_type: string;
  file_size_bytes: number;
}

interface CostCategoryRefRow {
  [key: string]: unknown;
  id: number;
  is_allocatable: number;
  default_allocation_key: AllocationKey;
}

interface ContactRefRow {
  [key: string]: unknown;
  id: number;
  company_name: string | null;
  first_name: string | null;
  last_name: string | null;
}

function formatContactDisplayName(
  companyName: string | null,
  firstName: string | null,
  lastName: string | null
): string | null {
  if (companyName && companyName.trim()) return companyName.trim();
  const full = [firstName, lastName].filter(Boolean).join(' ').trim();
  return full || null;
}

function loadExpenseDocumentsMap(
  db: DatabaseSync,
  expenseIds: number[]
): Map<number, ExpenseDocumentRef[]> {
  const map = new Map<number, ExpenseDocumentRef[]>();
  if (expenseIds.length === 0) return map;

  const placeholders = expenseIds.map(() => '?').join(', ');
  const rows = toPlainRows<DocumentRefRow>(
    db
      .prepare(
        `SELECT id, expense_id, title, original_filename, mime_type, file_size_bytes
         FROM documents
         WHERE expense_id IN (${placeholders})
         ORDER BY id DESC`
      )
      .all(...expenseIds)
  );

  for (const r of rows) {
    const list = map.get(r.expense_id) ?? [];
    list.push({
      id: r.id,
      title: r.title,
      originalFilename: r.original_filename,
      mimeType: r.mime_type,
      fileSizeBytes: r.file_size_bytes,
    });
    map.set(r.expense_id, list);
  }
  return map;
}

function mapExpenseRow(
  row: ExpenseJoinedRow,
  docsMap: Map<number, ExpenseDocumentRef[]>
): ExpenseDetail {
  return {
    id: row.id,
    propertyId: row.property_id,
    costCategoryId: row.cost_category_id,
    costCategoryName: row.cost_category_name,
    costCategoryCode: row.cost_category_code,
    betrkvParagraph: row.betrkv_paragraph,
    unitId: row.unit_id,
    unitCode: row.unit_code,
    unitName: row.unit_name,
    contactId: row.contact_id,
    contactDisplayName: formatContactDisplayName(
      row.contact_company_name,
      row.contact_first_name,
      row.contact_last_name
    ),
    bankTransactionId: row.bank_transaction_id,
    title: row.title,
    vendorName: row.vendor_name,
    invoiceNumber: row.invoice_number,
    invoiceDate: row.invoice_date,
    paymentDate: row.payment_date,
    servicePeriodStart: row.service_period_start,
    servicePeriodEnd: row.service_period_end,
    amountCents: row.amount_cents,
    isAllocatable: row.is_allocatable === 1,
    allocationKey: row.allocation_key,
    notes: row.notes,
    documents: docsMap.get(row.id) ?? [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const EXPENSE_SELECT = `
  SELECT e.*,
         cc.name AS cost_category_name,
         cc.code AS cost_category_code,
         cc.betrkv_paragraph,
         u.code AS unit_code,
         u.name AS unit_name,
         c.company_name AS contact_company_name,
         c.first_name AS contact_first_name,
         c.last_name AS contact_last_name
  FROM expenses e
  JOIN cost_categories cc ON cc.id = e.cost_category_id
  LEFT JOIN units u ON u.id = e.unit_id
  LEFT JOIN contacts c ON c.id = e.contact_id
`;

export function listExpenses(
  db: DatabaseSync,
  filters?: {
    year?: number;
    dateBasis?: 'payment' | 'service';
    costCategoryId?: number;
    unitId?: number | 'house';
    allocatable?: boolean;
    search?: string;
  }
): ExpenseListResponse {
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (filters?.year) {
    const yearStr = String(filters.year);
    if (filters.dateBasis === 'service') {
      conditions.push('(e.service_period_start <= ? AND e.service_period_end >= ?)');
      params.push(`${yearStr}-12-31`, `${yearStr}-01-01`);
    } else {
      conditions.push('substr(e.payment_date, 1, 4) = ?');
      params.push(yearStr);
    }
  }

  if (filters?.costCategoryId !== undefined) {
    conditions.push('e.cost_category_id = ?');
    params.push(filters.costCategoryId);
  }

  if (filters?.unitId === 'house') {
    conditions.push('e.unit_id IS NULL');
  } else if (typeof filters?.unitId === 'number') {
    conditions.push('e.unit_id = ?');
    params.push(filters.unitId);
  }

  if (filters?.allocatable !== undefined) {
    conditions.push('e.is_allocatable = ?');
    params.push(filters.allocatable ? 1 : 0);
  }

  if (filters?.search && filters.search.trim() !== '') {
    const term = `%${filters.search.trim()}%`;
    conditions.push(
      '(e.title LIKE ? OR COALESCE(e.vendor_name, \'\') LIKE ? OR COALESCE(e.invoice_number, \'\') LIKE ? OR cc.name LIKE ?)'
    );
    params.push(term, term, term, term);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = toPlainRows<ExpenseJoinedRow>(
    db
      .prepare(`${EXPENSE_SELECT} ${whereClause} ORDER BY e.payment_date DESC, e.id DESC`)
      .all(...params)
  );

  const docsMap = loadExpenseDocumentsMap(
    db,
    rows.map((r) => r.id)
  );
  const expenses = rows.map((r) => mapExpenseRow(r, docsMap));

  let totalCents = 0;
  let allocatableCents = 0;
  let nonAllocatableCents = 0;
  let withDocumentCount = 0;

  for (const exp of expenses) {
    totalCents += exp.amountCents;
    if (exp.isAllocatable) {
      allocatableCents += exp.amountCents;
    } else {
      nonAllocatableCents += exp.amountCents;
    }
    if (exp.documents.length > 0) {
      withDocumentCount++;
    }
  }

  return {
    summary: {
      totalCents,
      allocatableCents,
      nonAllocatableCents,
      count: expenses.length,
      withDocumentCount,
    },
    expenses,
  };
}

export function getExpenseById(db: DatabaseSync, id: number): ExpenseDetail {
  const row = toPlainRow<ExpenseJoinedRow>(
    db.prepare(`${EXPENSE_SELECT} WHERE e.id = ?`).get(id)
  );
  if (!row) {
    throw new AppError(404, 'Ausgabe nicht gefunden.');
  }
  const docsMap = loadExpenseDocumentsMap(db, [row.id]);
  return mapExpenseRow(row, docsMap);
}

function validateForeignKeys(
  db: DatabaseSync,
  refs: {
    costCategoryId: number;
    unitId: number | null;
    contactId: number | null;
    bankTransactionId: number | null;
  }
): { category: CostCategoryRefRow; contactName: string | null } {
  const category = toPlainRow<CostCategoryRefRow>(
    db
      .prepare(
        'SELECT id, is_allocatable, default_allocation_key FROM cost_categories WHERE id = ?'
      )
      .get(refs.costCategoryId)
  );
  if (!category) {
    throw new AppError(404, 'Ausgewählte Kostenart nicht gefunden.');
  }

  if (refs.unitId !== null) {
    const unit = db.prepare('SELECT id FROM units WHERE id = ?').get(refs.unitId);
    if (!unit) {
      throw new AppError(404, 'Ausgewählte Einheit nicht gefunden.');
    }
  }

  let contactName: string | null = null;
  if (refs.contactId !== null) {
    const contact = toPlainRow<ContactRefRow>(
      db
        .prepare('SELECT id, company_name, first_name, last_name FROM contacts WHERE id = ?')
        .get(refs.contactId)
    );
    if (!contact) {
      throw new AppError(404, 'Ausgewählter Kontakt nicht gefunden.');
    }
    contactName = formatContactDisplayName(
      contact.company_name,
      contact.first_name,
      contact.last_name
    );
  }

  if (refs.bankTransactionId !== null) {
    const tx = db
      .prepare('SELECT id FROM bank_transactions WHERE id = ?')
      .get(refs.bankTransactionId);
    if (!tx) {
      throw new AppError(404, 'Ausgewählter Kontoauszugsumsatz nicht gefunden.');
    }
  }

  return { category, contactName };
}

export function createExpense(db: DatabaseSync, input: CreateExpenseInput): ExpenseDetail {
  const createdId = withTransaction(db, () => {
    const { category, contactName } = validateForeignKeys(db, {
      costCategoryId: input.costCategoryId,
      unitId: input.unitId ?? null,
      contactId: input.contactId ?? null,
      bankTransactionId: input.bankTransactionId ?? null,
    });

    const isAllocatable =
      input.isAllocatable !== undefined ? input.isAllocatable : category.is_allocatable === 1;
    const allocationKey = input.allocationKey ?? category.default_allocation_key;
    const vendorName =
      input.vendorName && input.vendorName.trim() !== '' ? input.vendorName.trim() : contactName;

    const now = new Date().toISOString();
    const res = db
      .prepare(
        `INSERT INTO expenses (
          property_id, cost_category_id, unit_id, contact_id, bank_transaction_id,
          title, vendor_name, invoice_number, invoice_date, payment_date,
          service_period_start, service_period_end, amount_cents,
          is_allocatable, allocation_key, notes, created_at, updated_at
        ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.costCategoryId,
        input.unitId ?? null,
        input.contactId ?? null,
        input.bankTransactionId ?? null,
        input.title,
        vendorName,
        input.invoiceNumber ?? null,
        input.invoiceDate ?? null,
        input.paymentDate,
        input.servicePeriodStart,
        input.servicePeriodEnd,
        input.amountCents,
        isAllocatable ? 1 : 0,
        allocationKey,
        input.notes ?? null,
        now,
        now
      );

    if (input.bankTransactionId) {
      recalcBankTransactionStatus(db, input.bankTransactionId);
    }

    return Number(res.lastInsertRowid);
  });

  return getExpenseById(db, createdId);
}

export function updateExpense(
  db: DatabaseSync,
  id: number,
  input: UpdateExpenseInput
): ExpenseDetail {
  withTransaction(db, () => {
    const existing = getExpenseById(db, id);

    const nextCostCategoryId = input.costCategoryId ?? existing.costCategoryId;
    const nextUnitId = input.unitId !== undefined ? input.unitId : existing.unitId;
    const nextContactId = input.contactId !== undefined ? input.contactId : existing.contactId;
    const nextBankTxId =
      input.bankTransactionId !== undefined ? input.bankTransactionId : existing.bankTransactionId;

    const { contactName } = validateForeignKeys(db, {
      costCategoryId: nextCostCategoryId,
      unitId: nextUnitId,
      contactId: nextContactId,
      bankTransactionId: nextBankTxId,
    });

    const nextPeriodStart = input.servicePeriodStart ?? existing.servicePeriodStart;
    const nextPeriodEnd = input.servicePeriodEnd ?? existing.servicePeriodEnd;
    if (nextPeriodEnd < nextPeriodStart) {
      throw new AppError(400, 'Ende des Leistungszeitraums darf nicht vor dem Beginn liegen.');
    }

    const nextVendorName =
      input.vendorName !== undefined
        ? input.vendorName || contactName
        : existing.vendorName;

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE expenses SET
        cost_category_id = ?,
        unit_id = ?,
        contact_id = ?,
        bank_transaction_id = ?,
        title = ?,
        vendor_name = ?,
        invoice_number = ?,
        invoice_date = ?,
        payment_date = ?,
        service_period_start = ?,
        service_period_end = ?,
        amount_cents = ?,
        is_allocatable = ?,
        allocation_key = ?,
        notes = ?,
        updated_at = ?
      WHERE id = ?`
    ).run(
      nextCostCategoryId,
      nextUnitId,
      nextContactId,
      nextBankTxId,
      input.title ?? existing.title,
      nextVendorName,
      input.invoiceNumber !== undefined ? input.invoiceNumber : existing.invoiceNumber,
      input.invoiceDate !== undefined ? input.invoiceDate : existing.invoiceDate,
      input.paymentDate ?? existing.paymentDate,
      nextPeriodStart,
      nextPeriodEnd,
      input.amountCents ?? existing.amountCents,
      input.isAllocatable !== undefined
        ? input.isAllocatable
          ? 1
          : 0
        : existing.isAllocatable
          ? 1
          : 0,
      input.allocationKey ?? existing.allocationKey,
      input.notes !== undefined ? input.notes : existing.notes,
      now,
      id
    );

    if (existing.bankTransactionId && existing.bankTransactionId !== nextBankTxId) {
      recalcBankTransactionStatus(db, existing.bankTransactionId);
    }
    if (nextBankTxId) {
      recalcBankTransactionStatus(db, nextBankTxId);
    }
  });

  return getExpenseById(db, id);
}

export function deleteExpense(db: DatabaseSync, id: number): void {
  withTransaction(db, () => {
    const existing = getExpenseById(db, id);
    db.prepare('DELETE FROM expenses WHERE id = ?').run(id);
    if (existing.bankTransactionId) {
      recalcBankTransactionStatus(db, existing.bankTransactionId);
    }
  });
}
