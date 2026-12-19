import type { DatabaseSync } from 'node:sqlite';
import type {
  AllocationKey,
  AnlageVCategory,
  CostCategory,
  CreateCostCategoryInput,
  UpdateCostCategoryInput,
} from '@hausverwaltung/shared';
import { toPlainRow, toPlainRows } from '../db/connection.js';
import { AppError } from '../errors.js';

interface CostCategoryRow {
  [key: string]: unknown;
  id: number;
  code: string;
  name: string;
  betrkv_paragraph: string | null;
  is_allocatable: number;
  default_allocation_key: AllocationKey;
  anlage_v_category: AnlageVCategory | null;
  is_active: number;
  sort_order: number;
  expense_count: number;
}

function mapCostCategoryRow(row: CostCategoryRow): CostCategory {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    betrkvParagraph: row.betrkv_paragraph,
    isAllocatable: row.is_allocatable === 1,
    defaultAllocationKey: row.default_allocation_key,
    anlageVCategory: row.anlage_v_category,
    isActive: row.is_active === 1,
    sortOrder: row.sort_order,
    expenseCount: row.expense_count ?? 0,
  };
}

function slugifyCode(name: string): string {
  return name
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 50) || 'kostenart';
}

export function listCostCategories(
  db: DatabaseSync,
  filters?: { includeInactive?: boolean; allocatableOnly?: boolean }
): CostCategory[] {
  const conditions: string[] = [];
  if (!filters?.includeInactive) {
    conditions.push('cc.is_active = 1');
  }
  if (filters?.allocatableOnly) {
    conditions.push('cc.is_allocatable = 1');
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = toPlainRows<CostCategoryRow>(
    db
      .prepare(
        `SELECT cc.id, cc.code, cc.name, cc.betrkv_paragraph, cc.is_allocatable,
                cc.default_allocation_key, cc.anlage_v_category, cc.is_active, cc.sort_order,
                COUNT(e.id) AS expense_count
         FROM cost_categories cc
         LEFT JOIN expenses e ON e.cost_category_id = cc.id
         ${whereClause}
         GROUP BY cc.id
         ORDER BY cc.sort_order ASC, cc.name ASC`
      )
      .all()
  );

  return rows.map(mapCostCategoryRow);
}

export function getCostCategoryById(db: DatabaseSync, id: number): CostCategory {
  const row = toPlainRow<CostCategoryRow>(
    db
      .prepare(
        `SELECT cc.id, cc.code, cc.name, cc.betrkv_paragraph, cc.is_allocatable,
                cc.default_allocation_key, cc.anlage_v_category, cc.is_active, cc.sort_order,
                COUNT(e.id) AS expense_count
         FROM cost_categories cc
         LEFT JOIN expenses e ON e.cost_category_id = cc.id
         WHERE cc.id = ?
         GROUP BY cc.id`
      )
      .get(id)
  );
  if (!row) {
    throw new AppError(404, 'Kostenart nicht gefunden.');
  }
  return mapCostCategoryRow(row);
}

export function createCostCategory(
  db: DatabaseSync,
  input: CreateCostCategoryInput
): CostCategory {
  let code = input.code ? slugifyCode(input.code) : slugifyCode(input.name);

  if (input.code) {
    const existing = db
      .prepare('SELECT id FROM cost_categories WHERE code = ?')
      .get(code);
    if (existing) {
      throw new AppError(409, `Eine Kostenart mit dem Kürzel "${code}" existiert bereits.`);
    }
  } else {
    let candidate = code;
    let suffix = 2;
    while (db.prepare('SELECT id FROM cost_categories WHERE code = ?').get(candidate)) {
      candidate = `${code}_${suffix++}`;
    }
    code = candidate;
  }

  const res = db
    .prepare(
      `INSERT INTO cost_categories (
        code, name, betrkv_paragraph, is_allocatable,
        default_allocation_key, anlage_v_category, is_active, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      code,
      input.name,
      input.betrkvParagraph ?? null,
      input.isAllocatable ? 1 : 0,
      input.defaultAllocationKey,
      input.anlageVCategory ?? null,
      input.isActive ? 1 : 0,
      input.sortOrder
    );

  return getCostCategoryById(db, Number(res.lastInsertRowid));
}

export function updateCostCategory(
  db: DatabaseSync,
  id: number,
  input: UpdateCostCategoryInput
): CostCategory {
  const existing = getCostCategoryById(db, id);

  const nextCode = input.code !== undefined ? slugifyCode(input.code) : existing.code;
  if (nextCode !== existing.code) {
    const dup = db
      .prepare('SELECT id FROM cost_categories WHERE code = ? AND id != ?')
      .get(nextCode, id);
    if (dup) {
      throw new AppError(409, `Eine Kostenart mit dem Kürzel "${nextCode}" existiert bereits.`);
    }
  }

  db.prepare(
    `UPDATE cost_categories SET
      code = ?,
      name = ?,
      betrkv_paragraph = ?,
      is_allocatable = ?,
      default_allocation_key = ?,
      anlage_v_category = ?,
      is_active = ?,
      sort_order = ?
    WHERE id = ?`
  ).run(
    nextCode,
    input.name ?? existing.name,
    input.betrkvParagraph !== undefined ? input.betrkvParagraph : existing.betrkvParagraph,
    input.isAllocatable !== undefined
      ? input.isAllocatable
        ? 1
        : 0
      : existing.isAllocatable
        ? 1
        : 0,
    input.defaultAllocationKey ?? existing.defaultAllocationKey,
    input.anlageVCategory !== undefined ? input.anlageVCategory : existing.anlageVCategory,
    input.isActive !== undefined ? (input.isActive ? 1 : 0) : existing.isActive ? 1 : 0,
    input.sortOrder ?? existing.sortOrder,
    id
  );

  return getCostCategoryById(db, id);
}

export function deleteCostCategory(db: DatabaseSync, id: number): void {
  const existing = getCostCategoryById(db, id);
  if (existing.expenseCount > 0) {
    throw new AppError(
      409,
      'Kostenart wird bereits in Ausgaben verwendet und kann nicht gelöscht werden. Sie können sie stattdessen deaktivieren.'
    );
  }

  const utilityCostItemCount = toPlainRow<{ cnt: number }>(
    db
      .prepare('SELECT COUNT(*) AS cnt FROM utility_settlement_cost_items WHERE cost_category_id = ?')
      .get(id)
  );
  const utilityExtCostCount = toPlainRow<{ cnt: number }>(
    db
      .prepare('SELECT COUNT(*) AS cnt FROM utility_external_costs WHERE cost_category_id = ?')
      .get(id)
  );
  if ((utilityCostItemCount?.cnt ?? 0) + (utilityExtCostCount?.cnt ?? 0) > 0) {
    throw new AppError(
      409,
      'Kostenart wird bereits in Nebenkostenabrechnungen verwendet und kann nicht gelöscht werden. Sie können sie stattdessen deaktivieren.'
    );
  }

  db.prepare('DELETE FROM cost_categories WHERE id = ?').run(id);
}
