import { z } from 'zod';
import type { AllocatabilityKeywordHit } from './allocatability.js';

export const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const isoDateSchema = z
  .string()
  .regex(isoDateRegex, 'Datum muss im Format JJJJ-MM-TT angegeben werden.')
  .refine((val) => {
    const [y, m, d] = val.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return (
      dt.getUTCFullYear() === y &&
      dt.getUTCMonth() === m - 1 &&
      dt.getUTCDate() === d
    );
  }, 'Ungültiges Kalenderdatum.');

export const optionalIsoDateSchema = z
  .union([isoDateSchema, z.literal(''), z.null()])
  .transform((v) => (v === '' ? null : v))
  .optional();

export const nonNegativeCentsSchema = z
  .number()
  .int('Betrag muss in ganzen Cent angegeben werden.')
  .min(0, 'Betrag darf nicht negativ sein.');

export const unitTypeSchema = z.enum([
  'apartment',
  'parking',
  'garage',
  'commercial',
  'other',
]);
export type UnitType = z.infer<typeof unitTypeSchema>;

export const unitStatusSchema = z.enum(['rented', 'vacant', 'owner_occupied']);
export type UnitStatus = z.infer<typeof unitStatusSchema>;

export const leaseStatusSchema = z.enum(['active', 'terminated', 'ended', 'draft']);
export type LeaseStatus = z.infer<typeof leaseStatusSchema>;

export const depositStatusSchema = z.enum(['open', 'partial', 'paid', 'returned']);
export type DepositStatus = z.infer<typeof depositStatusSchema>;

export const tenantRoleSchema = z.enum(['primary', 'co_tenant', 'guarantor']);
export type TenantRole = z.infer<typeof tenantRoleSchema>;

export const allocationKeySchema = z.enum([
  'area_sqm',
  'units',
  'person_days',
  'consumption',
  'direct_external',
]);
export type AllocationKey = z.infer<typeof allocationKeySchema>;

export const propertySchema = z.object({
  id: z.number().int(),
  name: z.string().min(1),
  street: z.string().nullable(),
  postalCode: z.string().nullable(),
  city: z.string().nullable(),
  yearBuilt: z.number().int().nullable(),
  totalAreaSqm: z.number().nullable(),
  landlordName: z.string().nullable(),
  landlordAddress: z.string().nullable(),
  landlordEmail: z.string().nullable(),
  landlordPhone: z.string().nullable(),
  bankName: z.string().nullable(),
  iban: z.string().nullable(),
  bic: z.string().nullable(),
  taxNumber: z.string().nullable(),
  notes: z.string().nullable(),
  computedLivingAreaSqm: z.number().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Property = z.infer<typeof propertySchema>;

export const upsertPropertySchema = z.object({
  name: z.string().trim().min(1, 'Objektname ist erforderlich.'),
  street: z.string().trim().nullable().optional(),
  postalCode: z.string().trim().nullable().optional(),
  city: z.string().trim().nullable().optional(),
  yearBuilt: z.number().int().min(1800).max(2100).nullable().optional(),
  totalAreaSqm: z.number().min(0).nullable().optional(),
  landlordName: z.string().trim().nullable().optional(),
  landlordAddress: z.string().trim().nullable().optional(),
  landlordEmail: z.string().trim().nullable().optional(),
  landlordPhone: z.string().trim().nullable().optional(),
  bankName: z.string().trim().nullable().optional(),
  iban: z.string().trim().nullable().optional(),
  bic: z.string().trim().nullable().optional(),
  taxNumber: z.string().trim().nullable().optional(),
  notes: z.string().trim().nullable().optional(),
});
export type UpsertPropertyInput = z.infer<typeof upsertPropertySchema>;

export const unitSchema = z.object({
  id: z.number().int(),
  propertyId: z.number().int(),
  code: z.string(),
  name: z.string(),
  unitType: unitTypeSchema,
  floor: z.string().nullable(),
  areaSqm: z.number(),
  rooms: z.number().nullable(),
  coOwnershipShare: z.number().nullable(),
  status: unitStatusSchema,
  features: z.string().nullable(),
  notes: z.string().nullable(),
  sortOrder: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Unit = z.infer<typeof unitSchema>;

export const createUnitSchema = z.object({
  code: z.string().trim().min(1, 'Einheiten-Kürzel ist erforderlich (z. B. WE 01).'),
  name: z.string().trim().min(1, 'Bezeichnung ist erforderlich (z. B. EG links).'),
  unitType: unitTypeSchema.default('apartment'),
  floor: z.string().trim().nullable().optional(),
  areaSqm: z.number().min(0, 'Fläche darf nicht negativ sein.').default(0),
  rooms: z.number().min(0).nullable().optional(),
  coOwnershipShare: z.number().min(0).nullable().optional(),
  status: unitStatusSchema.default('vacant'),
  features: z.string().trim().nullable().optional(),
  notes: z.string().trim().nullable().optional(),
  sortOrder: z.number().int().default(0),
});
export type CreateUnitInput = z.infer<typeof createUnitSchema>;

export const updateUnitSchema = createUnitSchema.partial();
export type UpdateUnitInput = z.infer<typeof updateUnitSchema>;

export const tenantSchema = z.object({
  id: z.number().int(),
  salutation: z.string().nullable(),
  firstName: z.string(),
  lastName: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  mobile: z.string().nullable(),
  iban: z.string().nullable(),
  bic: z.string().nullable(),
  birthDate: z.string().nullable(),
  previousAddress: z.string().nullable(),
  notes: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Tenant = z.infer<typeof tenantSchema>;

export const createTenantSchema = z.object({
  salutation: z.string().trim().nullable().optional(),
  firstName: z.string().trim().min(1, 'Vorname ist erforderlich.'),
  lastName: z.string().trim().min(1, 'Nachname ist erforderlich.'),
  email: z.string().trim().nullable().optional(),
  phone: z.string().trim().nullable().optional(),
  mobile: z.string().trim().nullable().optional(),
  iban: z.string().trim().nullable().optional(),
  bic: z.string().trim().nullable().optional(),
  birthDate: optionalIsoDateSchema,
  previousAddress: z.string().trim().nullable().optional(),
  notes: z.string().trim().nullable().optional(),
});
export type CreateTenantInput = z.infer<typeof createTenantSchema>;

export const updateTenantSchema = createTenantSchema.partial();
export type UpdateTenantInput = z.infer<typeof updateTenantSchema>;

export const rentScheduleSchema = z.object({
  id: z.number().int(),
  leaseId: z.number().int(),
  validFrom: z.string(),
  coldRentCents: z.number().int(),
  operatingCostAdvanceCents: z.number().int(),
  heatingAdvanceCents: z.number().int(),
  otherCostsCents: z.number().int(),
  totalWarmRentCents: z.number().int(),
  reason: z.string().nullable(),
  notes: z.string().nullable(),
  createdAt: z.string(),
});
export type RentSchedule = z.infer<typeof rentScheduleSchema>;

export const createRentScheduleSchema = z.object({
  validFrom: isoDateSchema,
  coldRentCents: nonNegativeCentsSchema,
  operatingCostAdvanceCents: nonNegativeCentsSchema.default(0),
  heatingAdvanceCents: nonNegativeCentsSchema.default(0),
  otherCostsCents: nonNegativeCentsSchema.default(0),
  reason: z.string().trim().nullable().optional(),
  notes: z.string().trim().nullable().optional(),
});
export type CreateRentScheduleInput = z.infer<typeof createRentScheduleSchema>;

export const updateRentScheduleSchema = createRentScheduleSchema.partial();
export type UpdateRentScheduleInput = z.infer<typeof updateRentScheduleSchema>;

export const leaseTenantInputSchema = z.object({
  tenantId: z.number().int().positive(),
  role: tenantRoleSchema.default('primary'),
});
export type LeaseTenantInput = z.infer<typeof leaseTenantInputSchema>;

export const createLeaseSchema = z
  .object({
    unitId: z.number().int().positive('Einheit ist erforderlich.'),
    startDate: isoDateSchema,
    endDate: optionalIsoDateSchema,
    noticeDate: optionalIsoDateSchema,
    paymentDay: z.number().int().min(1).max(28).default(3),
    depositCents: nonNegativeCentsSchema.default(0),
    depositPaidCents: nonNegativeCentsSchema.default(0),
    depositStatus: depositStatusSchema.default('open'),
    depositAccountInfo: z.string().trim().nullable().optional(),
    personCount: z.number().int().min(1, 'Mindestens 1 Person erforderlich.').default(1),
    status: leaseStatusSchema.default('active'),
    notes: z.string().trim().nullable().optional(),
    tenants: z
      .array(leaseTenantInputSchema)
      .min(1, 'Mindestens ein Mieter muss zugeordnet werden.')
      .refine(
        (list) => list.some((t) => t.role === 'primary'),
        'Mindestens ein Hauptmieter muss ausgewählt sein.'
      ),
    initialRentSchedule: z.object({
      coldRentCents: nonNegativeCentsSchema,
      operatingCostAdvanceCents: nonNegativeCentsSchema.default(0),
      heatingAdvanceCents: nonNegativeCentsSchema.default(0),
      otherCostsCents: nonNegativeCentsSchema.default(0),
      reason: z.string().trim().nullable().optional(),
      notes: z.string().trim().nullable().optional(),
    }),
  })
  .refine(
    (data) => !data.endDate || data.endDate >= data.startDate,
    {
      message: 'Mietende darf nicht vor Mietbeginn liegen.',
      path: ['endDate'],
    }
  );
export type CreateLeaseInput = z.infer<typeof createLeaseSchema>;

export const updateLeaseSchema = z
  .object({
    startDate: isoDateSchema.optional(),
    endDate: optionalIsoDateSchema,
    noticeDate: optionalIsoDateSchema,
    paymentDay: z.number().int().min(1).max(28).optional(),
    depositCents: nonNegativeCentsSchema.optional(),
    depositPaidCents: nonNegativeCentsSchema.optional(),
    depositStatus: depositStatusSchema.optional(),
    depositAccountInfo: z.string().trim().nullable().optional(),
    personCount: z.number().int().min(1).optional(),
    status: leaseStatusSchema.optional(),
    notes: z.string().trim().nullable().optional(),
    tenants: z
      .array(leaseTenantInputSchema)
      .min(1, 'Mindestens ein Mieter muss zugeordnet werden.')
      .refine(
        (list) => list.some((t) => t.role === 'primary'),
        'Mindestens ein Hauptmieter muss ausgewählt sein.'
      )
      .optional(),
  })
  .refine(
    (data) => !data.startDate || !data.endDate || data.endDate >= data.startDate,
    {
      message: 'Mietende darf nicht vor Mietbeginn liegen.',
      path: ['endDate'],
    }
  );
export type UpdateLeaseInput = z.infer<typeof updateLeaseSchema>;

export interface LeaseTenantInfo {
  tenantId: number;
  role: TenantRole;
  salutation: string | null;
  firstName: string;
  lastName: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  iban: string | null;
  bic: string | null;
}

export interface LeaseCurrentRent {
  validFrom: string;
  coldRentCents: number;
  operatingCostAdvanceCents: number;
  heatingAdvanceCents: number;
  otherCostsCents: number;
  totalWarmRentCents: number;
}

export interface LeaseDetail {
  id: number;
  unitId: number;
  unitCode: string;
  unitName: string;
  unitType: UnitType;
  unitAreaSqm: number;
  startDate: string;
  endDate: string | null;
  noticeDate: string | null;
  paymentDay: number;
  depositCents: number;
  depositPaidCents: number;
  depositStatus: DepositStatus;
  depositAccountInfo: string | null;
  personCount: number;
  status: LeaseStatus;
  notes: string | null;
  tenants: LeaseTenantInfo[];
  rentSchedules: RentSchedule[];
  currentRent: LeaseCurrentRent | null;
  createdAt: string;
  updatedAt: string;
}

export interface UnitWithCurrentLease extends Unit {
  currentLease: {
    id: number;
    status: LeaseStatus;
    startDate: string;
    endDate: string | null;
    depositStatus: DepositStatus;
    personCount: number;
    tenantNames: string[];
    currentRent: LeaseCurrentRent | null;
  } | null;
}

export interface UnitDetail extends Unit {
  leases: LeaseDetail[];
}

export interface TenantLeaseSummary {
  leaseId: number;
  unitId: number;
  unitCode: string;
  unitName: string;
  role: TenantRole;
  status: LeaseStatus;
  startDate: string;
  endDate: string | null;
  currentWarmRentCents: number | null;
}

export interface TenantWithLeases extends Tenant {
  fullName: string;
  activeUnitLabels: string[];
  leases: TenantLeaseSummary[];
}

export interface DashboardAlert {
  type:
    | 'vacant'
    | 'terminated'
    | 'deposit_open'
    | 'rent_overdue'
    | 'meter_calibration'
    | 'maintenance_urgent'
    | 'calendar_due';
  severity: 'info' | 'warning';
  title: string;
  description: string;
  linkTo: string;
}

export interface DashboardSummary {
  property: Property;
  counts: {
    totalUnits: number;
    apartmentCount: number;
    otherUnitCount: number;
    rentedApartments: number;
    vacantApartments: number;
    ownerOccupiedApartments: number;
    occupancyRatePercent: number;
  };
  areas: {
    totalLivingAreaSqm: number;
    rentedLivingAreaSqm: number;
  };
  monthlyTarget: {
    coldRentCents: number;
    operatingAdvanceCents: number;
    heatingAdvanceCents: number;
    otherCostsCents: number;
    totalWarmRentCents: number;
  };
  deposits: {
    totalExpectedCents: number;
    totalPaidCents: number;
    openCount: number;
    openCents: number;
  };
  currentMonthPayments: {
    billingMonth: string;
    totalDueCents: number;
    totalPaidCents: number;
    totalOpenCents: number;
    paidCount: number;
    partialCount: number;
    openCount: number;
    overdueCount: number;
    unassignedTransactionsCount: number;
  };
  currentYearExpenses: {
    year: number;
    totalCents: number;
    allocatableCents: number;
    nonAllocatableCents: number;
    count: number;
  };
  maintenance: {
    openTicketsCount: number;
    urgentTicketsCount: number;
    upcomingEventsCount: number;
    overdueEventsCount: number;
  };
  alerts: DashboardAlert[];
  units: UnitWithCurrentLease[];
}

export const contactCategorySchema = z.enum([
  'property_manager',
  'owner',
  'craftsman',
  'service_provider',
  'utility',
  'insurance',
  'authority',
  'other',
]);
export type ContactCategory = z.infer<typeof contactCategorySchema>;

export const contactTypeSchema = z.enum(['company', 'person']);
export type ContactType = z.infer<typeof contactTypeSchema>;

export const contactSchema = z.object({
  id: z.number().int(),
  category: contactCategorySchema,
  contactType: contactTypeSchema,
  companyName: z.string().nullable(),
  salutation: z.string().nullable(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  displayName: z.string(),
  trade: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  mobile: z.string().nullable(),
  website: z.string().nullable(),
  street: z.string().nullable(),
  postalCode: z.string().nullable(),
  city: z.string().nullable(),
  iban: z.string().nullable(),
  bic: z.string().nullable(),
  customerNumber: z.string().nullable(),
  creditorNumber: z.string().nullable(),
  notes: z.string().nullable(),
  isFavorite: z.boolean(),
  openTicketsCount: z.number().int().optional(),
  totalTicketsCount: z.number().int().optional(),
  googleResourceName: z.string().nullable().optional(),
  googleSyncedAt: z.string().nullable().optional(),
  googleNeedsCategory: z.boolean().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Contact = z.infer<typeof contactSchema>;

const contactBaseSchema = z.object({
  category: contactCategorySchema,
  contactType: contactTypeSchema.default('company'),
  companyName: z.string().trim().nullable().optional(),
  salutation: z.string().trim().nullable().optional(),
  firstName: z.string().trim().nullable().optional(),
  lastName: z.string().trim().nullable().optional(),
  trade: z.string().trim().nullable().optional(),
  email: z.string().trim().nullable().optional(),
  phone: z.string().trim().nullable().optional(),
  mobile: z.string().trim().nullable().optional(),
  website: z.string().trim().nullable().optional(),
  street: z.string().trim().nullable().optional(),
  postalCode: z.string().trim().nullable().optional(),
  city: z.string().trim().nullable().optional(),
  iban: z.string().trim().nullable().optional(),
  bic: z.string().trim().nullable().optional(),
  customerNumber: z.string().trim().nullable().optional(),
  creditorNumber: z.string().trim().nullable().optional(),
  notes: z.string().trim().nullable().optional(),
  isFavorite: z.boolean().default(false),
});

export const createContactSchema = contactBaseSchema.refine(
  (data) =>
    Boolean(
      (data.companyName && data.companyName.trim()) ||
        (data.lastName && data.lastName.trim()) ||
        (data.firstName && data.firstName.trim())
    ),
  {
    message: 'Bitte mindestens einen Firmennamen oder einen Vor-/Nachnamen angeben.',
    path: ['companyName'],
  }
);
export type CreateContactInput = z.infer<typeof createContactSchema>;

export const updateContactSchema = contactBaseSchema.partial();
export type UpdateContactInput = z.infer<typeof updateContactSchema>;

// =============================================================================
// Phase 2: Mietzahlungen, CSV-Kontoauszugsimport, Kaution & Mahnwesen
// =============================================================================

export const billingMonthRegex = /^\d{4}-(0[1-9]|1[0-2])$/;

export const billingMonthSchema = z
  .string()
  .regex(billingMonthRegex, 'Monat muss im Format JJJJ-MM angegeben werden (z. B. 2026-12).');

export const positiveCentsSchema = z
  .number()
  .int('Betrag muss in ganzen Cent angegeben werden.')
  .min(1, 'Betrag muss größer als 0 sein.');

export const chargeStatusSchema = z.enum(['paid', 'partial', 'open', 'overdue']);
export type ChargeStatus = z.infer<typeof chargeStatusSchema>;

export const bankTransactionSourceSchema = z.enum(['manual', 'csv_import']);
export type BankTransactionSource = z.infer<typeof bankTransactionSourceSchema>;

export const bankTransactionStatusSchema = z.enum([
  'unassigned',
  'partial',
  'assigned',
  'ignored',
]);
export type BankTransactionStatus = z.infer<typeof bankTransactionStatusSchema>;

export const depositTransactionTypeSchema = z.enum([
  'payment_in',
  'interest',
  'payout',
  'retention',
]);
export type DepositTransactionType = z.infer<typeof depositTransactionTypeSchema>;

export const dunningLevelSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export type DunningLevel = z.infer<typeof dunningLevelSchema>;

export const dunningStatusSchema = z.enum(['created', 'sent', 'settled']);
export type DunningStatus = z.infer<typeof dunningStatusSchema>;

export const generateRentChargesSchema = z.object({
  billingMonth: billingMonthSchema,
});
export type GenerateRentChargesInput = z.infer<typeof generateRentChargesSchema>;

export const updateRentChargeSchema = z.object({
  dueDate: isoDateSchema.optional(),
  coldRentCents: nonNegativeCentsSchema.optional(),
  operatingCostAdvanceCents: nonNegativeCentsSchema.optional(),
  heatingAdvanceCents: nonNegativeCentsSchema.optional(),
  otherCostsCents: nonNegativeCentsSchema.optional(),
  totalDueCents: nonNegativeCentsSchema.optional(),
  notes: z.string().trim().nullable().optional(),
});
export type UpdateRentChargeInput = z.infer<typeof updateRentChargeSchema>;

export const recordManualPaymentSchema = z.object({
  paymentDate: isoDateSchema,
  amountCents: positiveCentsSchema,
  counterpartyName: z.string().trim().nullable().optional(),
  purpose: z.string().trim().nullable().optional(),
  notes: z.string().trim().nullable().optional(),
});
export type RecordManualPaymentInput = z.infer<typeof recordManualPaymentSchema>;

export const csvImportSchema = z.object({
  csvText: z.string().min(1, 'CSV-Daten dürfen nicht leer sein.'),
});
export type CsvImportInput = z.infer<typeof csvImportSchema>;

export const allocateBankTransactionSchema = z.object({
  allocations: z
    .array(
      z.object({
        rentChargeId: z.number().int().positive(),
        amountCents: positiveCentsSchema,
        notes: z.string().trim().nullable().optional(),
      })
    )
    .min(1, 'Mindestens eine Zuordnung ist erforderlich.'),
});
export type AllocateBankTransactionInput = z.infer<typeof allocateBankTransactionSchema>;

export const allocateBankTransactionDepositSchema = z.object({
  leaseId: z.number().int().positive('Mietvertrag ist erforderlich.'),
  transactionType: depositTransactionTypeSchema.default('payment_in'),
  amountCents: positiveCentsSchema,
  notes: z.string().trim().nullable().optional(),
});
export type AllocateBankTransactionDepositInput = z.infer<
  typeof allocateBankTransactionDepositSchema
>;

export const updateBankTransactionSchema = z.object({
  status: z.enum(['unassigned', 'ignored']).optional(),
  notes: z.string().trim().nullable().optional(),
});
export type UpdateBankTransactionInput = z.infer<typeof updateBankTransactionSchema>;

export const createDepositTransactionSchema = z.object({
  transactionType: depositTransactionTypeSchema,
  transactionDate: isoDateSchema,
  amountCents: positiveCentsSchema,
  bankTransactionId: z.number().int().positive().nullable().optional(),
  notes: z.string().trim().nullable().optional(),
});
export type CreateDepositTransactionInput = z.infer<typeof createDepositTransactionSchema>;

export const createDunningNoticeSchema = z.object({
  leaseId: z.number().int().positive('Mietvertrag ist erforderlich.'),
  level: dunningLevelSchema,
  noticeDate: isoDateSchema,
  dueDate: isoDateSchema,
  feeCents: nonNegativeCentsSchema.default(0),
  chargeIds: z
    .array(z.number().int().positive())
    .min(1, 'Mindestens ein offener Posten muss ausgewählt werden.'),
  notes: z.string().trim().nullable().optional(),
});
export type CreateDunningNoticeInput = z.infer<typeof createDunningNoticeSchema>;

export const updateDunningNoticeSchema = z.object({
  status: dunningStatusSchema.optional(),
  notes: z.string().trim().nullable().optional(),
});
export type UpdateDunningNoticeInput = z.infer<typeof updateDunningNoticeSchema>;

export interface RentChargeAllocation {
  id: number;
  bankTransactionId: number;
  amountCents: number;
  bookingDate: string;
  source: BankTransactionSource;
  counterpartyName: string | null;
  purpose: string | null;
  notes: string | null;
  createdAt: string;
}

export interface RentChargeDetail {
  id: number;
  leaseId: number;
  unitId: number;
  unitCode: string;
  unitName: string;
  tenantNames: string[];
  billingMonth: string;
  dueDate: string;
  coldRentCents: number;
  operatingCostAdvanceCents: number;
  heatingAdvanceCents: number;
  otherCostsCents: number;
  totalDueCents: number;
  paidCents: number;
  openCents: number;
  overpaidCents: number;
  status: ChargeStatus;
  notes: string | null;
  allocations: RentChargeAllocation[];
  createdAt: string;
  updatedAt: string;
}

export interface MonthlyRentOverview {
  billingMonth: string;
  summary: {
    totalCharges: number;
    totalDueCents: number;
    totalPaidCents: number;
    totalOpenCents: number;
    paidCount: number;
    partialCount: number;
    openCount: number;
    overdueCount: number;
  };
  charges: RentChargeDetail[];
}

export interface GenerateRentChargesResult {
  billingMonth: string;
  createdCount: number;
  skippedCount: number;
  overview: MonthlyRentOverview;
}

export interface BankTransactionSuggestion {
  type: 'rent_charge' | 'deposit';
  rentChargeId: number | null;
  leaseId: number;
  unitCode: string;
  unitName: string;
  tenantNames: string[];
  billingMonth: string | null;
  openCents: number;
  score: number;
  confidence: 'high' | 'medium' | 'low';
  reasons: string[];
}

export interface BankTransactionAllocationInfo {
  id: number;
  kind: 'rent' | 'deposit' | 'expense';
  rentChargeId: number | null;
  leaseId: number | null;
  expenseId: number | null;
  expenseTitle: string | null;
  unitCode: string | null;
  billingMonth: string | null;
  depositTransactionType: DepositTransactionType | null;
  amountCents: number;
  notes: string | null;
}

export interface BankTransactionDetail {
  id: number;
  bookingDate: string;
  valueDate: string | null;
  amountCents: number;
  allocatedCents: number;
  remainingCents: number;
  counterpartyName: string | null;
  counterpartyIban: string | null;
  purpose: string | null;
  source: BankTransactionSource;
  importBatchId: string | null;
  status: BankTransactionStatus;
  notes: string | null;
  allocations: BankTransactionAllocationInfo[];
  suggestions: BankTransactionSuggestion[];
  createdAt: string;
  updatedAt: string;
}

export interface CsvImportResult {
  batchId: string;
  totalRows: number;
  importedCount: number;
  duplicateCount: number;
  skippedCount: number;
  transactions: BankTransactionDetail[];
}

export interface DepositTransaction {
  id: number;
  leaseId: number;
  bankTransactionId: number | null;
  transactionType: DepositTransactionType;
  transactionDate: string;
  amountCents: number;
  notes: string | null;
  createdAt: string;
}

export interface LeaseDepositSummary {
  leaseId: number;
  unitId: number;
  unitCode: string;
  unitName: string;
  tenantNames: string[];
  leaseStatus: LeaseStatus;
  expectedCents: number;
  paidInCents: number;
  interestCents: number;
  payoutCents: number;
  retentionCents: number;
  heldCents: number;
  openCents: number;
  depositStatus: DepositStatus;
  depositAccountInfo: string | null;
  transactions: DepositTransaction[];
}

export interface DepositOverviewItem {
  leaseId: number;
  unitId: number;
  unitCode: string;
  unitName: string;
  tenantNames: string[];
  leaseStatus: LeaseStatus;
  expectedCents: number;
  paidInCents: number;
  interestCents: number;
  payoutCents: number;
  retentionCents: number;
  heldCents: number;
  openCents: number;
  depositStatus: DepositStatus;
  transactionCount: number;
}

export interface DunningIncludedCharge {
  chargeId: number;
  billingMonth: string;
  dueDate: string;
  totalDueCents: number;
  paidCents: number;
  openCents: number;
}

export interface DunningNoticeDetail {
  id: number;
  leaseId: number;
  unitId: number;
  unitCode: string;
  unitName: string;
  tenantNames: string[];
  level: DunningLevel;
  noticeDate: string;
  dueDate: string;
  principalCents: number;
  feeCents: number;
  totalCents: number;
  includedChargeIds: number[];
  includedCharges: DunningIncludedCharge[];
  status: DunningStatus;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OverdueLeaseSummary {
  leaseId: number;
  unitId: number;
  unitCode: string;
  unitName: string;
  tenantNames: string[];
  totalOverdueCents: number;
  oldestDueDate: string;
  maxDaysOverdue: number;
  lastDunningLevel: DunningLevel | null;
  lastDunningDate: string | null;
  recommendedLevel: DunningLevel;
  overdueCharges: Array<{
    chargeId: number;
    billingMonth: string;
    dueDate: string;
    totalDueCents: number;
    paidCents: number;
    openCents: number;
    daysOverdue: number;
  }>;
}

// =============================================================================
// Phase 3: Ausgaben (§ 2 BetrKV), Belegablage (Dokumente) & Zähler/Ablesungen
// =============================================================================

export const anlageVCategorySchema = z.enum([
  'grundsteuer_abgaben',
  'betriebskosten',
  'versicherungen',
  'erhaltungsaufwand',
  'verwaltungskosten',
  'schuldzinsen',
  'sonstige_werbungskosten',
]);
export type AnlageVCategory = z.infer<typeof anlageVCategorySchema>;

export interface CostCategory {
  id: number;
  code: string;
  name: string;
  betrkvParagraph: string | null;
  isAllocatable: boolean;
  defaultAllocationKey: AllocationKey;
  anlageVCategory: AnlageVCategory | null;
  isActive: boolean;
  sortOrder: number;
  expenseCount: number;
}

export const createCostCategorySchema = z.object({
  code: z.string().trim().min(1).max(60).optional(),
  name: z.string().trim().min(1, 'Name der Kostenart ist erforderlich.'),
  betrkvParagraph: z.string().trim().nullable().optional(),
  isAllocatable: z.boolean().default(true),
  defaultAllocationKey: allocationKeySchema.default('area_sqm'),
  anlageVCategory: anlageVCategorySchema.nullable().optional(),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().default(300),
});
export type CreateCostCategoryInput = z.infer<typeof createCostCategorySchema>;

export const updateCostCategorySchema = createCostCategorySchema.partial();
export type UpdateCostCategoryInput = z.infer<typeof updateCostCategorySchema>;

export const createExpenseSchema = z
  .object({
    costCategoryId: z.number().int().positive('Kostenart ist erforderlich.'),
    unitId: z.number().int().positive().nullable().optional(),
    contactId: z.number().int().positive().nullable().optional(),
    bankTransactionId: z.number().int().positive().nullable().optional(),
    title: z.string().trim().min(1, 'Bezeichnung ist erforderlich.'),
    vendorName: z.string().trim().nullable().optional(),
    invoiceNumber: z.string().trim().nullable().optional(),
    invoiceDate: optionalIsoDateSchema,
    paymentDate: isoDateSchema,
    servicePeriodStart: isoDateSchema,
    servicePeriodEnd: isoDateSchema,
    amountCents: positiveCentsSchema,
    isAllocatable: z.boolean().optional(),
    allocationKey: allocationKeySchema.optional(),
    notes: z.string().trim().nullable().optional(),
  })
  .refine((data) => data.servicePeriodEnd >= data.servicePeriodStart, {
    message: 'Ende des Leistungszeitraums darf nicht vor dem Beginn liegen.',
    path: ['servicePeriodEnd'],
  });
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;

export const updateExpenseSchema = z
  .object({
    costCategoryId: z.number().int().positive().optional(),
    unitId: z.number().int().positive().nullable().optional(),
    contactId: z.number().int().positive().nullable().optional(),
    bankTransactionId: z.number().int().positive().nullable().optional(),
    title: z.string().trim().min(1, 'Bezeichnung darf nicht leer sein.').optional(),
    vendorName: z.string().trim().nullable().optional(),
    invoiceNumber: z.string().trim().nullable().optional(),
    invoiceDate: optionalIsoDateSchema,
    paymentDate: isoDateSchema.optional(),
    servicePeriodStart: isoDateSchema.optional(),
    servicePeriodEnd: isoDateSchema.optional(),
    amountCents: positiveCentsSchema.optional(),
    isAllocatable: z.boolean().optional(),
    allocationKey: allocationKeySchema.optional(),
    notes: z.string().trim().nullable().optional(),
  })
  .refine(
    (data) =>
      !data.servicePeriodStart ||
      !data.servicePeriodEnd ||
      data.servicePeriodEnd >= data.servicePeriodStart,
    {
      message: 'Ende des Leistungszeitraums darf nicht vor dem Beginn liegen.',
      path: ['servicePeriodEnd'],
    }
  );
export type UpdateExpenseInput = z.infer<typeof updateExpenseSchema>;

export interface ExpenseDocumentRef {
  id: number;
  title: string;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
}

export interface ExpenseDetail {
  id: number;
  propertyId: number;
  costCategoryId: number;
  costCategoryName: string;
  costCategoryCode: string;
  betrkvParagraph: string | null;
  unitId: number | null;
  unitCode: string | null;
  unitName: string | null;
  contactId: number | null;
  contactDisplayName: string | null;
  bankTransactionId: number | null;
  title: string;
  vendorName: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  paymentDate: string;
  servicePeriodStart: string;
  servicePeriodEnd: string;
  amountCents: number;
  isAllocatable: boolean;
  allocationKey: AllocationKey;
  notes: string | null;
  documents: ExpenseDocumentRef[];
  createdAt: string;
  updatedAt: string;
}

export interface ExpenseListResponse {
  summary: {
    totalCents: number;
    allocatableCents: number;
    nonAllocatableCents: number;
    count: number;
    withDocumentCount: number;
  };
  expenses: ExpenseDetail[];
}

export const extractExpenseDocumentSchema = z.object({
  fileName: z.string().trim().min(1, 'Dateiname ist erforderlich.').max(255),
  mimeType: z.string().trim().max(120).optional().default('application/octet-stream'),
  contentBase64: z.string().min(1, 'Dateiinhalt darf nicht leer sein.'),
});
export type ExtractExpenseDocumentInput = z.infer<typeof extractExpenseDocumentSchema>;

export type ExpenseDocumentExtractionSource =
  | 'zugferd_xml'
  | 'xrechnung_xml'
  | 'pdf_text'
  | 'none';

export interface ExpenseDocumentExtractionSuggestions {
  title: string | null;
  vendorName: string | null;
  contactId: number | null;
  contactDisplayName: string | null;
  costCategoryId: number | null;
  costCategoryName: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  paymentDate: string | null;
  servicePeriodStart: string | null;
  servicePeriodEnd: string | null;
  amountCents: number | null;
  bankTransactionId: number | null;
  bankTransactionLabel: string | null;
  iban: string | null;
}

export interface ExpenseDocumentExtractionResult {
  source: ExpenseDocumentExtractionSource;
  sourceLabel: string;
  extractedFields: string[];
  warnings: string[];
  allocatabilityFlags: AllocatabilityKeywordHit[];
  suggestions: ExpenseDocumentExtractionSuggestions;
}

export const documentCategorySchema = z.enum([
  'invoice',
  'lease_contract',
  'protocol',
  'utility_bill',
  'correspondence',
  'insurance',
  'tax',
  'meter_reading',
  'maintenance',
  'energy_certificate',
  'house_rules',
  'guide',
  'other',
]);
export type DocumentCategory = z.infer<typeof documentCategorySchema>;

export const uploadDocumentSchema = z.object({
  title: z.string().trim().min(1, 'Dokumenttitel ist erforderlich.'),
  category: documentCategorySchema.default('other'),
  fileName: z.string().trim().min(1, 'Dateiname ist erforderlich.'),
  mimeType: z
    .string()
    .trim()
    .min(1, 'MIME-Typ ist erforderlich.')
    .regex(
      /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i,
      'Ungültiger MIME-Typ.'
    ),
  contentBase64: z.string().min(1, 'Dateiinhalt darf nicht leer sein.'),
  documentDate: optionalIsoDateSchema,
  expenseId: z.number().int().positive().nullable().optional(),
  unitId: z.number().int().positive().nullable().optional(),
  leaseId: z.number().int().positive().nullable().optional(),
  tenantId: z.number().int().positive().nullable().optional(),
  meterReadingId: z.number().int().positive().nullable().optional(),
  meterReadingIds: z.array(z.number().int().positive()).max(50).optional(),
  maintenanceTicketId: z.number().int().positive().nullable().optional(),
  notes: z.string().trim().nullable().optional(),
});
export type UploadDocumentInput = z.infer<typeof uploadDocumentSchema>;

export const updateDocumentSchema = z.object({
  title: z.string().trim().min(1, 'Dokumenttitel darf nicht leer sein.').optional(),
  category: documentCategorySchema.optional(),
  documentDate: optionalIsoDateSchema,
  expenseId: z.number().int().positive().nullable().optional(),
  unitId: z.number().int().positive().nullable().optional(),
  leaseId: z.number().int().positive().nullable().optional(),
  tenantId: z.number().int().positive().nullable().optional(),
  meterReadingId: z.number().int().positive().nullable().optional(),
  meterReadingIds: z.array(z.number().int().positive()).max(50).optional(),
  maintenanceTicketId: z.number().int().positive().nullable().optional(),
  notes: z.string().trim().nullable().optional(),
});
export type UpdateDocumentInput = z.infer<typeof updateDocumentSchema>;

export interface DocumentDetail {
  id: number;
  title: string;
  category: DocumentCategory;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256: string;
  documentDate: string | null;
  expenseId: number | null;
  expenseTitle: string | null;
  unitId: number | null;
  unitCode: string | null;
  unitName: string | null;
  leaseId: number | null;
  leaseLabel: string | null;
  tenantId: number | null;
  tenantName: string | null;
  meterReadingId: number | null;
  meterReadingIds: number[];
  maintenanceTicketId: number | null;
  maintenanceTicketTitle: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export const meterTypeSchema = z.enum([
  'electricity',
  'cold_water',
  'hot_water',
  'heating',
  'gas',
  'other',
]);
export type MeterType = z.infer<typeof meterTypeSchema>;

export const meterReadingTypeSchema = z.enum([
  'regular',
  'initial',
  'move_in',
  'move_out',
  'meter_change',
  'final',
]);
export type MeterReadingType = z.infer<typeof meterReadingTypeSchema>;

export const createMeterSchema = z
  .object({
    unitId: z.number().int().positive().nullable().optional(),
    meterType: meterTypeSchema,
    meterNumber: z.string().trim().min(1, 'Zählernummer ist erforderlich.'),
    location: z.string().trim().nullable().optional(),
    measurementUnit: z.string().trim().min(1, 'Messeinheit ist erforderlich.'),
    installedAt: optionalIsoDateSchema,
    deinstalledAt: optionalIsoDateSchema,
    calibrationValidUntil: optionalIsoDateSchema,
    isActive: z.boolean().default(true),
    notes: z.string().trim().nullable().optional(),
  })
  .refine(
    (data) => !data.installedAt || !data.deinstalledAt || data.deinstalledAt >= data.installedAt,
    {
      message: 'Ausbaudatum darf nicht vor dem Einbaudatum liegen.',
      path: ['deinstalledAt'],
    }
  );
export type CreateMeterInput = z.infer<typeof createMeterSchema>;

export const updateMeterSchema = z
  .object({
    unitId: z.number().int().positive().nullable().optional(),
    meterType: meterTypeSchema.optional(),
    meterNumber: z.string().trim().min(1, 'Zählernummer darf nicht leer sein.').optional(),
    location: z.string().trim().nullable().optional(),
    measurementUnit: z.string().trim().min(1, 'Messeinheit darf nicht leer sein.').optional(),
    installedAt: optionalIsoDateSchema,
    deinstalledAt: optionalIsoDateSchema,
    calibrationValidUntil: optionalIsoDateSchema,
    isActive: z.boolean().optional(),
    notes: z.string().trim().nullable().optional(),
  })
  .refine(
    (data) => !data.installedAt || !data.deinstalledAt || data.deinstalledAt >= data.installedAt,
    {
      message: 'Ausbaudatum darf nicht vor dem Einbaudatum liegen.',
      path: ['deinstalledAt'],
    }
  );
export type UpdateMeterInput = z.infer<typeof updateMeterSchema>;

export const createMeterReadingSchema = z.object({
  readingDate: isoDateSchema,
  readingValue: z.number().min(0, 'Zählerstand darf nicht negativ sein.'),
  readingType: meterReadingTypeSchema.default('regular'),
  readerName: z.string().trim().nullable().optional(),
  notes: z.string().trim().nullable().optional(),
});
export type CreateMeterReadingInput = z.infer<typeof createMeterReadingSchema>;

export const updateMeterReadingSchema = createMeterReadingSchema.partial();
export type UpdateMeterReadingInput = z.infer<typeof updateMeterReadingSchema>;

export interface MeterReadingDetail {
  id: number;
  meterId: number;
  readingDate: string;
  readingValue: number;
  readingType: MeterReadingType;
  readerName: string | null;
  notes: string | null;
  consumptionSincePrevious: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface MeterDetail {
  id: number;
  propertyId: number;
  unitId: number | null;
  unitCode: string | null;
  unitName: string | null;
  meterType: MeterType;
  meterNumber: string;
  location: string | null;
  measurementUnit: string;
  installedAt: string | null;
  deinstalledAt: string | null;
  calibrationValidUntil: string | null;
  isActive: boolean;
  notes: string | null;
  readingCount: number;
  latestReading: MeterReadingDetail | null;
  previousReading: MeterReadingDetail | null;
  lastConsumption: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface MeterWithReadings extends MeterDetail {
  readings: MeterReadingDetail[];
}

// =============================================================================
// Phase 4: Nebenkostenabrechnung
// =============================================================================

export const utilitySettlementStatusSchema = z.enum(['draft', 'calculated', 'finalized']);
export type UtilitySettlementStatus = z.infer<typeof utilitySettlementStatusSchema>;

export const utilityAdvanceBasisSchema = z.enum(['scheduled', 'paid']);
export type UtilityAdvanceBasis = z.infer<typeof utilityAdvanceBasisSchema>;

export const utilityStatementLineTypeSchema = z.enum(['operating', 'external_heating']);
export type UtilityStatementLineType = z.infer<typeof utilityStatementLineTypeSchema>;

function diffDaysInclusiveIso(startIso: string, endIso: string): number {
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  const s = Date.UTC(sy, sm - 1, sd);
  const e = Date.UTC(ey, em - 1, ed);
  return Math.floor((e - s) / 86_400_000) + 1;
}

export const createUtilitySettlementSchema = z
  .object({
    title: z.string().trim().min(1, 'Titel der Abrechnung ist erforderlich.'),
    billingYear: z.number().int().min(2000).max(2100),
    periodStart: isoDateSchema,
    periodEnd: isoDateSchema,
    settlementDate: isoDateSchema,
    paymentDueDate: isoDateSchema,
    advanceBasis: utilityAdvanceBasisSchema.default('scheduled'),
    notes: z.string().trim().nullable().optional(),
  })
  .refine((d) => d.periodEnd >= d.periodStart, {
    message: 'Ende des Abrechnungszeitraums darf nicht vor dem Beginn liegen.',
    path: ['periodEnd'],
  })
  .refine((d) => diffDaysInclusiveIso(d.periodStart, d.periodEnd) <= 366, {
    message: 'Abrechnungszeitraum darf maximal 366 Tage umfassen (§ 556 Abs. 3 BGB).',
    path: ['periodEnd'],
  })
  .refine((d) => d.paymentDueDate >= d.settlementDate, {
    message: 'Zahlungsziel darf nicht vor dem Abrechnungsdatum liegen.',
    path: ['paymentDueDate'],
  });
export type CreateUtilitySettlementInput = z.infer<typeof createUtilitySettlementSchema>;

export const updateUtilitySettlementSchema = z
  .object({
    title: z.string().trim().min(1, 'Titel darf nicht leer sein.').optional(),
    periodStart: isoDateSchema.optional(),
    periodEnd: isoDateSchema.optional(),
    settlementDate: isoDateSchema.optional(),
    paymentDueDate: isoDateSchema.optional(),
    advanceBasis: utilityAdvanceBasisSchema.optional(),
    notes: z.string().trim().nullable().optional(),
  })
  .refine(
    (d) => !d.periodStart || !d.periodEnd || d.periodEnd >= d.periodStart,
    {
      message: 'Ende des Abrechnungszeitraums darf nicht vor dem Beginn liegen.',
      path: ['periodEnd'],
    }
  )
  .refine(
    (d) =>
      !d.periodStart ||
      !d.periodEnd ||
      diffDaysInclusiveIso(d.periodStart, d.periodEnd) <= 366,
    {
      message: 'Abrechnungszeitraum darf maximal 366 Tage umfassen (§ 556 Abs. 3 BGB).',
      path: ['periodEnd'],
    }
  )
  .refine(
    (d) => !d.settlementDate || !d.paymentDueDate || d.paymentDueDate >= d.settlementDate,
    {
      message: 'Zahlungsziel darf nicht vor dem Abrechnungsdatum liegen.',
      path: ['paymentDueDate'],
    }
  );
export type UpdateUtilitySettlementInput = z.infer<typeof updateUtilitySettlementSchema>;

export const updateUtilityCostItemSchema = z.object({
  label: z.string().trim().min(1, 'Bezeichnung darf nicht leer sein.').optional(),
  allocationKey: allocationKeySchema.optional(),
  totalAmountCents: nonNegativeCentsSchema.optional(),
  included: z.boolean().optional(),
  notes: z.string().trim().nullable().optional(),
});
export type UpdateUtilityCostItemInput = z.infer<typeof updateUtilityCostItemSchema>;

export const createUtilityExternalCostSchema = z.object({
  costCategoryId: z.number().int().positive('Kostenart ist erforderlich.'),
  unitId: z.number().int().positive('Einheit ist erforderlich.'),
  leaseId: z.number().int().positive().nullable().optional(),
  providerName: z.string().trim().nullable().optional(),
  consumptionValue: z.number().min(0, 'Verbrauch darf nicht negativ sein.').nullable().optional(),
  consumptionUnit: z.string().trim().nullable().optional(),
  baseCostCents: nonNegativeCentsSchema.default(0),
  consumptionCostCents: nonNegativeCentsSchema.default(0),
  totalCostCents: nonNegativeCentsSchema.optional(),
  notes: z.string().trim().nullable().optional(),
});
export type CreateUtilityExternalCostInput = z.infer<typeof createUtilityExternalCostSchema>;

export const updateUtilityExternalCostSchema = createUtilityExternalCostSchema.partial();
export type UpdateUtilityExternalCostInput = z.infer<typeof updateUtilityExternalCostSchema>;

export const prefillExternalCostsSchema = z.object({
  costCategoryId: z.number().int().positive('Kostenart ist erforderlich.'),
  providerName: z.string().trim().nullable().optional(),
  consumptionUnit: z.string().trim().nullable().optional(),
});
export type PrefillExternalCostsInput = z.infer<typeof prefillExternalCostsSchema>;

export const updateUtilityStatementSchema = z.object({
  advanceAdjustmentCents: z.number().int('Korrekturbetrag muss in ganzen Cent angegeben werden.').optional(),
  notes: z.string().trim().nullable().optional(),
});
export type UpdateUtilityStatementInput = z.infer<typeof updateUtilityStatementSchema>;

export interface UtilitySettlementSummary {
  id: number;
  propertyId: number;
  title: string;
  billingYear: number;
  periodStart: string;
  periodEnd: string;
  totalPeriodDays: number;
  settlementDate: string;
  paymentDueDate: string;
  advanceBasis: UtilityAdvanceBasis;
  status: UtilitySettlementStatus;
  notes: string | null;
  calculatedAt: string | null;
  finalizedAt: string | null;
  totalOperatingCostCents: number;
  totalExternalCostCents: number;
  totalCostCents: number;
  tenantShareCents: number;
  vacancyShareCents: number;
  totalAdvanceCents: number;
  totalBalanceCents: number;
  statementCount: number;
  tenantStatementCount: number;
  vacancyStatementCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface UtilitySettlementCostItem {
  id: number;
  settlementId: number;
  costCategoryId: number;
  costCategoryCode: string;
  costCategoryName: string;
  unitId: number | null;
  unitCode: string | null;
  unitName: string | null;
  label: string;
  betrkvParagraph: string | null;
  allocationKey: AllocationKey;
  totalAmountCents: number;
  sourceExpenseIds: number[];
  included: boolean;
  notes: string | null;
  sortOrder: number;
}

export interface UtilityExternalCost {
  id: number;
  settlementId: number;
  costCategoryId: number;
  costCategoryCode: string;
  costCategoryName: string;
  unitId: number;
  unitCode: string;
  unitName: string;
  leaseId: number | null;
  leaseTenantNames: string[];
  providerName: string | null;
  consumptionValue: number | null;
  consumptionUnit: string | null;
  baseCostCents: number;
  consumptionCostCents: number;
  totalCostCents: number;
  notes: string | null;
}

export interface UtilityExternalBookedSummary {
  totalBookedCents: number;
  totalEnteredCents: number;
  differenceCents: number;
  expenseCount: number;
}

export interface UtilityOccupancySlicePreview {
  unitId: number;
  unitCode: string;
  unitName: string;
  unitAreaSqm: number;
  leaseId: number | null;
  isVacancy: boolean;
  label: string;
  periodStart: string;
  periodEnd: string;
  occupancyDays: number;
  totalPeriodDays: number;
  personCount: number;
}

export interface UtilityStatementLine {
  id: number;
  statementId: number;
  costCategoryId: number | null;
  lineType: UtilityStatementLineType;
  label: string;
  betrkvParagraph: string | null;
  allocationKey: AllocationKey;
  totalCostCents: number;
  totalBasisLabel: string;
  unitShareLabel: string;
  shareRatio: number;
  allocatedCents: number;
  sortOrder: number;
}

export interface UtilityStatementDetail {
  id: number;
  settlementId: number;
  unitId: number;
  unitCode: string;
  unitName: string;
  leaseId: number | null;
  isVacancy: boolean;
  recipientName: string;
  periodStart: string;
  periodEnd: string;
  occupancyDays: number;
  totalPeriodDays: number;
  unitAreaSqm: number;
  personCount: number;
  operatingCostCents: number;
  heatingCostCents: number;
  totalCostCents: number;
  operatingAdvanceCents: number;
  heatingAdvanceCents: number;
  advanceAdjustmentCents: number;
  totalAdvanceCents: number;
  balanceCents: number;
  documentId: number | null;
  notes: string | null;
  lines: UtilityStatementLine[];
}

export interface UtilitySettlementWarning {
  code: string;
  message: string;
  severity: 'info' | 'warning';
}

export interface UtilitySettlementDetail extends UtilitySettlementSummary {
  costItems: UtilitySettlementCostItem[];
  externalCosts: UtilityExternalCost[];
  externalBookedSummary: UtilityExternalBookedSummary;
  occupancyPreview: UtilityOccupancySlicePreview[];
  statements: UtilityStatementDetail[];
  warnings: UtilitySettlementWarning[];
}


// =============================================================================
// Phase 5: Instandhaltung, Fristenkalender, Übergabeprotokolle & Schreiben
// =============================================================================

export const maintenanceCategorySchema = z.enum([
  'repair',
  'maintenance',
  'inspection',
  'damage',
  'modernization',
  'other',
]);
export type MaintenanceCategory = z.infer<typeof maintenanceCategorySchema>;

export const maintenancePrioritySchema = z.enum(['low', 'normal', 'high', 'urgent']);
export type MaintenancePriority = z.infer<typeof maintenancePrioritySchema>;

export const maintenanceStatusSchema = z.enum([
  'open',
  'in_progress',
  'waiting',
  'completed',
  'cancelled',
]);
export type MaintenanceStatus = z.infer<typeof maintenanceStatusSchema>;

export const createMaintenanceTicketSchema = z.object({
  unitId: z.number().int().positive().nullable().optional(),
  tenantId: z.number().int().positive().nullable().optional(),
  contactId: z.number().int().positive().nullable().optional(),
  expenseId: z.number().int().positive().nullable().optional(),
  title: z.string().trim().min(1, 'Titel ist erforderlich.'),
  description: z.string().trim().nullable().optional(),
  category: maintenanceCategorySchema.default('repair'),
  priority: maintenancePrioritySchema.default('normal'),
  status: maintenanceStatusSchema.default('open'),
  reportedDate: isoDateSchema,
  dueDate: optionalIsoDateSchema,
  scheduledDate: optionalIsoDateSchema,
  completedDate: optionalIsoDateSchema,
  estimatedCostCents: nonNegativeCentsSchema.nullable().optional(),
  actualCostCents: nonNegativeCentsSchema.nullable().optional(),
  notes: z.string().trim().nullable().optional(),
});
export type CreateMaintenanceTicketInput = z.infer<typeof createMaintenanceTicketSchema>;

export const updateMaintenanceTicketSchema = createMaintenanceTicketSchema.partial();
export type UpdateMaintenanceTicketInput = z.infer<typeof updateMaintenanceTicketSchema>;

export interface MaintenanceTicketDetail {
  id: number;
  propertyId: number;
  unitId: number | null;
  unitCode: string | null;
  unitName: string | null;
  tenantId: number | null;
  tenantName: string | null;
  contactId: number | null;
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  expenseId: number | null;
  expenseTitle: string | null;
  expenseAmountCents: number | null;
  title: string;
  description: string | null;
  category: MaintenanceCategory;
  priority: MaintenancePriority;
  status: MaintenanceStatus;
  reportedDate: string;
  dueDate: string | null;
  scheduledDate: string | null;
  completedDate: string | null;
  estimatedCostCents: number | null;
  actualCostCents: number | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export const calendarEventTypeSchema = z.enum([
  'deadline',
  'appointment',
  'inspection',
  'maintenance',
  'lease_notice',
  'rent_increase',
  'utility_deadline',
  'other',
]);
export type CalendarEventType = z.infer<typeof calendarEventTypeSchema>;

export const calendarRecurrenceSchema = z.enum(['none', 'monthly', 'quarterly', 'yearly']);
export type CalendarRecurrence = z.infer<typeof calendarRecurrenceSchema>;

export const calendarEventStatusSchema = z.enum(['open', 'done', 'cancelled']);
export type CalendarEventStatus = z.infer<typeof calendarEventStatusSchema>;

const optionalEventTimeSchema = z
  .union([
    z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Uhrzeit muss im Format HH:MM angegeben werden.'),
    z.literal(''),
    z.null(),
  ])
  .transform((v) => (v === '' ? null : v))
  .optional();

export const createCalendarEventSchema = z.object({
  title: z.string().trim().min(1, 'Titel ist erforderlich.'),
  eventType: calendarEventTypeSchema.default('deadline'),
  eventDate: isoDateSchema,
  eventTime: optionalEventTimeSchema,
  reminderDays: z.number().int().min(0).max(365).default(14),
  recurrence: calendarRecurrenceSchema.default('none'),
  status: calendarEventStatusSchema.default('open'),
  unitId: z.number().int().positive().nullable().optional(),
  leaseId: z.number().int().positive().nullable().optional(),
  contactId: z.number().int().positive().nullable().optional(),
  ticketId: z.number().int().positive().nullable().optional(),
  notes: z.string().trim().nullable().optional(),
});
export type CreateCalendarEventInput = z.infer<typeof createCalendarEventSchema>;

export const updateCalendarEventSchema = createCalendarEventSchema.partial();
export type UpdateCalendarEventInput = z.infer<typeof updateCalendarEventSchema>;

export interface CalendarEventDetail {
  id: number;
  propertyId: number;
  title: string;
  eventType: CalendarEventType;
  eventDate: string;
  eventTime: string | null;
  reminderDays: number;
  recurrence: CalendarRecurrence;
  status: CalendarEventStatus;
  completedAt: string | null;
  unitId: number | null;
  unitCode: string | null;
  unitName: string | null;
  leaseId: number | null;
  leaseLabel: string | null;
  contactId: number | null;
  contactName: string | null;
  ticketId: number | null;
  ticketTitle: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export type CalendarUrgency = 'overdue' | 'soon' | 'upcoming' | 'done';

export interface CalendarTimelineItem {
  source: 'manual' | 'auto';
  id: string;
  eventDate: string;
  eventTime: string | null;
  title: string;
  subtitle: string | null;
  eventType: CalendarEventType;
  status: CalendarEventStatus;
  urgency: CalendarUrgency;
  recurrence: CalendarRecurrence;
  linkTo: string | null;
  manualEvent?: CalendarEventDetail;
}

export const handoverProtocolTypeSchema = z.enum(['move_in', 'move_out', 'interim']);
export type HandoverProtocolType = z.infer<typeof handoverProtocolTypeSchema>;

export const handoverRoomConditionSchema = z.enum(['good', 'used', 'defects']);
export type HandoverRoomCondition = z.infer<typeof handoverRoomConditionSchema>;

export const handoverKeyItemSchema = z.object({
  label: z.string().trim().min(1, 'Schlüsselbezeichnung ist erforderlich.'),
  count: z.number().int().min(0).default(1),
  keyNumber: z.string().trim().nullable().optional(),
  notes: z.string().trim().nullable().optional(),
});
export type HandoverKeyItem = z.infer<typeof handoverKeyItemSchema>;

export const handoverMeterItemSchema = z.object({
  meterId: z.number().int().positive().nullable().optional(),
  meterType: meterTypeSchema,
  meterNumber: z.string().trim().min(1, 'Zählernummer ist erforderlich.'),
  readingValue: z.number().min(0, 'Zählerstand darf nicht negativ sein.'),
  measurementUnit: z.string().trim().min(1).default('kWh'),
  location: z.string().trim().nullable().optional(),
});
export type HandoverMeterItem = z.infer<typeof handoverMeterItemSchema>;

export const handoverRoomItemSchema = z.object({
  roomName: z.string().trim().min(1, 'Raumbezeichnung ist erforderlich.'),
  condition: handoverRoomConditionSchema.default('good'),
  defects: z.string().trim().nullable().optional(),
  notes: z.string().trim().nullable().optional(),
});
export type HandoverRoomItem = z.infer<typeof handoverRoomItemSchema>;

export const handoverInventoryItemSchema = z.object({
  itemName: z.string().trim().min(1, 'Bezeichnung ist erforderlich.'),
  quantity: z.number().int().min(1).default(1),
  brandModel: z.string().trim().nullable().optional(),
  condition: handoverRoomConditionSchema.default('good'),
  notes: z.string().trim().nullable().optional(),
});
export type HandoverInventoryItem = z.infer<typeof handoverInventoryItemSchema>;

export const createHandoverProtocolSchema = z.object({
  unitId: z.number().int().positive('Einheit ist erforderlich.'),
  leaseId: z.number().int().positive().nullable().optional(),
  protocolType: handoverProtocolTypeSchema,
  protocolDate: isoDateSchema,
  landlordRepresentative: z.string().trim().nullable().optional(),
  tenantNames: z.string().trim().nullable().optional(),
  witnessNames: z.string().trim().nullable().optional(),
  keys: z.array(handoverKeyItemSchema).default([]),
  meters: z.array(handoverMeterItemSchema).default([]),
  rooms: z.array(handoverRoomItemSchema).default([]),
  inventory: z.array(handoverInventoryItemSchema).default([]),
  generalNotes: z.string().trim().nullable().optional(),
  agreements: z.string().trim().nullable().optional(),
  syncMeterReadings: z.boolean().optional().default(false),
});
export type CreateHandoverProtocolInput = z.infer<typeof createHandoverProtocolSchema>;

export const updateHandoverProtocolSchema = createHandoverProtocolSchema.partial();
export type UpdateHandoverProtocolInput = z.infer<typeof updateHandoverProtocolSchema>;

export interface HandoverProtocolDetail {
  id: number;
  propertyId: number;
  unitId: number;
  unitCode: string;
  unitName: string;
  leaseId: number | null;
  leaseLabel: string | null;
  protocolType: HandoverProtocolType;
  protocolDate: string;
  landlordRepresentative: string | null;
  tenantNames: string | null;
  witnessNames: string | null;
  keys: HandoverKeyItem[];
  meters: HandoverMeterItem[];
  rooms: HandoverRoomItem[];
  inventory: HandoverInventoryItem[];
  generalNotes: string | null;
  agreements: string | null;
  documentId: number | null;
  createdAt: string;
  updatedAt: string;
}

export const letterTypeSchema = z.enum([
  'rent_increase',
  'termination_confirmation',
  'landlord_certificate',
  'advance_adjustment',
  'appointment_notice',
  'warning',
  'privacy_notice',
  'deposit_confirmation',
  'welcome_info',
  'heating_ventilation_guide',
  'house_rules',
  'sepa_mandate',
  'general',
]);
export type LetterType = z.infer<typeof letterTypeSchema>;

export const letterStatusSchema = z.enum(['draft', 'finalized', 'sent']);
export type LetterStatus = z.infer<typeof letterStatusSchema>;

export const letterMetadataSchema = z
  .object({
    currentColdRentCents: nonNegativeCentsSchema.optional(),
    newColdRentCents: nonNegativeCentsSchema.optional(),
    increaseCents: z.number().int().optional(),
    increasePercent: z.number().optional(),
    effectiveDate: isoDateSchema.optional(),
    consentDeadline: z.string().nullable().optional(),
    justification: z.string().trim().nullable().optional(),
    appliedRentScheduleId: z.number().int().positive().nullable().optional(),
    moveInDate: z.string().nullable().optional(),
    moveOutDate: z.string().nullable().optional(),
    currentAdvanceCents: nonNegativeCentsSchema.optional(),
    newAdvanceCents: nonNegativeCentsSchema.optional(),
    depositExpectedCents: nonNegativeCentsSchema.optional(),
    depositPaidCents: nonNegativeCentsSchema.optional(),
    depositOpenCents: nonNegativeCentsSchema.optional(),
    depositPaymentDate: z.string().nullable().optional(),
    depositAccountInfo: z.string().trim().nullable().optional(),
    creditorId: z.string().trim().nullable().optional(),
    mandateReference: z.string().trim().nullable().optional(),
    accountHolder: z.string().trim().nullable().optional(),
    debtorIban: z.string().trim().nullable().optional(),
    debtorBic: z.string().trim().nullable().optional(),
  })
  .passthrough()
  .nullable()
  .optional();
export type LetterMetadata = z.infer<typeof letterMetadataSchema>;

export const createLetterSchema = z.object({
  letterType: letterTypeSchema,
  status: letterStatusSchema.default('draft'),
  unitId: z.number().int().positive().nullable().optional(),
  leaseId: z.number().int().positive().nullable().optional(),
  tenantId: z.number().int().positive().nullable().optional(),
  contactId: z.number().int().positive().nullable().optional(),
  letterDate: isoDateSchema,
  recipientName: z.string().trim().min(1, 'Empfängername ist erforderlich.'),
  recipientAddress: z.string().trim().nullable().optional(),
  subject: z.string().trim().min(1, 'Betreff ist erforderlich.'),
  salutation: z.string().trim().min(1, 'Anrede ist erforderlich.'),
  body: z.string().trim().min(1, 'Brieftext ist erforderlich.'),
  closing: z.string().trim().default('Mit freundlichen Grüßen'),
  metadata: letterMetadataSchema,
});
export type CreateLetterInput = z.infer<typeof createLetterSchema>;

export const updateLetterSchema = createLetterSchema.partial();
export type UpdateLetterInput = z.infer<typeof updateLetterSchema>;

export interface LetterDetail {
  id: number;
  propertyId: number;
  letterType: LetterType;
  status: LetterStatus;
  unitId: number | null;
  unitCode: string | null;
  unitName: string | null;
  leaseId: number | null;
  tenantId: number | null;
  tenantName: string | null;
  contactId: number | null;
  contactName: string | null;
  letterDate: string;
  recipientName: string;
  recipientAddress: string | null;
  subject: string;
  salutation: string;
  body: string;
  closing: string;
  metadata: NonNullable<LetterMetadata> | null;
  documentId: number | null;
  createdAt: string;
  updatedAt: string;
}

export const moveInChecklistItemKeySchema = z.enum([
  'lease_contract',
  'energy_certificate',
  'privacy_notice',
  'landlord_certificate',
  'deposit_confirmation',
  'handover_protocol',
  'house_rules',
  'welcome_info',
  'heating_ventilation_guide',
  'manuals_and_smoke_detectors',
  'sepa_mandate',
]);
export type MoveInChecklistItemKey = z.infer<typeof moveInChecklistItemKeySchema>;

export const updateMoveInChecklistItemSchema = z.object({
  isDone: z.boolean(),
  doneDate: optionalIsoDateSchema,
  notes: z.string().trim().max(500).nullable().optional(),
});
export type UpdateMoveInChecklistItemInput = z.infer<typeof updateMoveInChecklistItemSchema>;

export interface MoveInChecklistDetectedSource {
  kind: 'letter' | 'protocol' | 'document';
  id: number;
  label: string;
  url: string;
}

export interface MoveInChecklistItemDetail {
  itemKey: MoveInChecklistItemKey;
  label: string;
  hint: string;
  isMandatory: boolean;
  isDone: boolean;
  doneDate: string | null;
  notes: string | null;
  actionKind: 'create_letter' | 'create_protocol' | 'upload_document';
  actionLetterType?: LetterType;
  actionDocumentCategory?: DocumentCategory;
  detectedSource: MoveInChecklistDetectedSource | null;
  updatedAt: string | null;
}

export interface LeaseMoveInChecklistSummary {
  leaseId: number;
  items: MoveInChecklistItemDetail[];
  stats: {
    totalCount: number;
    doneCount: number;
    mandatoryCount: number;
    mandatoryDoneCount: number;
  };
}

// =============================================================================
// Phase 6: Steuer (Anlage V), Reporting, ZIP-Backup & Optionaler Passwortschutz
// =============================================================================

export const taxYearSettingsSchema = z.object({
  afaCents: nonNegativeCentsSchema.default(0),
  otherIncomeCents: nonNegativeCentsSchema.default(0),
  otherIncomeNote: z.string().trim().max(300).nullable().optional(),
  utilityRefundsCents: nonNegativeCentsSchema.default(0),
  notes: z.string().trim().max(2000).nullable().optional(),
});
export type UpsertTaxYearSettingsInput = z.infer<typeof taxYearSettingsSchema>;

export interface TaxYearSettings {
  taxYear: number;
  afaCents: number;
  otherIncomeCents: number;
  otherIncomeNote: string | null;
  utilityRefundsCents: number;
  notes: string | null;
  updatedAt: string | null;
}

export interface AnlageVExpenseCategorySummary {
  category: AnlageVCategory;
  label: string;
  anlageVLine: string;
  expenseCount: number;
  totalCents: number;
  sharePercent: number;
}

export interface AnlageVExpenseLineItem {
  id: number;
  paymentDate: string;
  servicePeriodStart: string;
  servicePeriodEnd: string;
  title: string;
  vendorName: string | null;
  invoiceNumber: string | null;
  costCategoryName: string;
  anlageVCategory: AnlageVCategory;
  unitCode: string | null;
  amountCents: number;
  isAllocatable: boolean;
}

export interface AnlageVIncomeLineItem {
  allocationId: number;
  bookingDate: string;
  billingMonth: string;
  unitCode: string;
  unitName: string;
  unitType: UnitType;
  tenantNames: string[];
  totalAmountCents: number;
  coldRentCents: number;
  utilityAdvanceCents: number;
  counterpartyName: string | null;
}

export interface MonthlyCashflowPoint {
  month: string;
  monthLabel: string;
  billedRentCents: number;
  incomeCents: number;
  expenseCents: number;
  netCents: number;
  collectionRatePercent: number;
}

export interface AnlageVReport {
  year: number;
  property: {
    name: string;
    street: string | null;
    postalCode: string | null;
    city: string | null;
    landlordName: string | null;
    taxNumber: string | null;
  };
  settings: TaxYearSettings;
  income: {
    coldRentApartmentsCents: number;
    coldRentOtherUnitsCents: number;
    utilityAdvancesReceivedCents: number;
    utilityRefundsCents: number;
    otherIncomeCents: number;
    otherIncomeNote: string | null;
    totalIncomeCents: number;
    paymentCount: number;
  };
  expenses: {
    afaCents: number;
    categories: AnlageVExpenseCategorySummary[];
    totalOperatingAndOtherExpensesCents: number;
    totalExpensesCents: number;
    expenseCount: number;
  };
  netResultCents: number;
  plausibility: {
    unassignedIncomeCount: number;
    unassignedIncomeCents: number;
    missingTaxNumber: boolean;
    depositInflowCents: number;
    depositPayoutCents: number;
  };
  monthlyCashflow: MonthlyCashflowPoint[];
  expenseItems: AnlageVExpenseLineItem[];
  incomeItems: AnlageVIncomeLineItem[];
}

export interface BackupStatus {
  dbSizeBytes: number;
  dbIsInMemory: boolean;
  documentCount: number;
  documentsTotalBytes: number;
  lastBackupAt: string | null;
}

export interface SafetyBackupItem {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

export interface BackupInspectResult {
  encrypted: boolean;
  decrypted: boolean;
  encryptionMethod: string | null;
  entryCount: number;
  createdAt: string | null;
  propertyName: string | null;
  dbSizeBytes: number | null;
  documentFilesCount: number | null;
  documentRecordsCount: number | null;
  unitsCount: number | null;
  tenantsCount: number | null;
  leasesCount: number | null;
  expensesCount: number | null;
  backupAuthEnabled: boolean | null;
  pendingMigrations: string[];
  warnings: string[];
}

export interface BackupRestoreResult {
  restoredAt: string;
  propertyName: string;
  unitsCount: number;
  tenantsCount: number;
  leasesCount: number;
  expensesCount: number;
  documentFilesCount: number;
  documentRecordsCount: number;
  appliedMigrations: string[];
  requiresRelogin: boolean;
  safetyBackup: SafetyBackupItem;
}

export const backupDownloadSchema = z.object({
  password: z
    .string()
    .min(8, 'Das Backup-Passwort muss mindestens 8 Zeichen lang sein.')
    .max(200, 'Das Backup-Passwort darf maximal 200 Zeichen lang sein.')
    .optional(),
});
export type BackupDownloadInput = z.infer<typeof backupDownloadSchema>;

export interface AuthStatus {
  enabled: boolean;
  authenticated: boolean;
  updatedAt: string | null;
}

export interface AuthLoginResponse {
  enabled: boolean;
  authenticated: boolean;
  token?: string;
}

export interface NetworkInfoResponse {
  host: string;
  port: number;
  urls: string[];
  isLoopbackOnly: boolean;
}

export interface MobileOtaManifest {
  available: boolean;
  version: string;
  sha256: string;
  sizeBytes: number;
  builtAt: string;
  downloadPath: string;
}

export const authLoginSchema = z.object({
  password: z.string().min(1, 'Passwort ist erforderlich.'),
  returnToken: z.boolean().optional(),
  mobileSession: z.boolean().optional(),
});
export type AuthLoginInput = z.infer<typeof authLoginSchema>;

export const authLogoutSchema = z
  .object({
    scope: z.enum(['device', 'all']).optional(),
  })
  .optional();
export type AuthLogoutInput = z.infer<typeof authLogoutSchema>;

export const authSetupSchema = z.object({
  password: z
    .string()
    .min(6, 'Passwort muss mindestens 6 Zeichen lang sein.')
    .max(200, 'Passwort darf maximal 200 Zeichen lang sein.'),
});
export type AuthSetupInput = z.infer<typeof authSetupSchema>;

export const authChangePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Aktuelles Passwort ist erforderlich.'),
  newPassword: z
    .string()
    .min(6, 'Neues Passwort muss mindestens 6 Zeichen lang sein.')
    .max(200, 'Neues Passwort darf maximal 200 Zeichen lang sein.'),
});
export type AuthChangePasswordInput = z.infer<typeof authChangePasswordSchema>;

export const authDisableSchema = z.object({
  currentPassword: z.string().min(1, 'Aktuelles Passwort ist erforderlich.'),
});
export type AuthDisableInput = z.infer<typeof authDisableSchema>;

// =============================================================================
// Google Kontakte Einweg-Sync (Label -> Hausverwaltung)
// =============================================================================

export const googleContactGroupSchema = z.object({
  resourceName: z.string(),
  name: z.string(),
  memberCount: z.number().int().min(0),
});
export type GoogleContactGroup = z.infer<typeof googleContactGroupSchema>;

export const googleContactsConfigStatusSchema = z.object({
  clientId: z.string(),
  hasClientSecret: z.boolean(),
  connected: z.boolean(),
  accountEmail: z.string().nullable(),
  groupResourceName: z.string().nullable(),
  groupName: z.string().nullable(),
  defaultCategory: contactCategorySchema,
  autoSyncEnabled: z.boolean(),
  autoSyncIntervalMinutes: z.number().int().min(5).max(1440),
  lastSyncAt: z.string().nullable(),
  lastSyncStatus: z.enum(['success', 'error']).nullable(),
  lastSyncSummary: z.string().nullable(),
  lastSyncError: z.string().nullable(),
  linkedTenantsCount: z.number().int().min(0),
  ignoredCount: z.number().int().min(0),
});
export type GoogleContactsConfigStatus = z.infer<typeof googleContactsConfigStatusSchema>;

export const updateGoogleContactsConfigSchema = z.object({
  clientId: z.string().trim().optional(),
  clientSecret: z.string().trim().optional(),
  groupResourceName: z.string().trim().nullable().optional(),
  groupName: z.string().trim().nullable().optional(),
  defaultCategory: contactCategorySchema.optional(),
  autoSyncEnabled: z.boolean().optional(),
  autoSyncIntervalMinutes: z
    .number()
    .int('Intervall muss eine ganze Zahl in Minuten sein.')
    .min(5, 'Das Synchronisations-Intervall muss mindestens 5 Minuten betragen.')
    .max(1440, 'Das Synchronisations-Intervall darf maximal 1440 Minuten (24 Std.) betragen.')
    .optional(),
});
export type UpdateGoogleContactsConfigInput = z.infer<typeof updateGoogleContactsConfigSchema>;

export const googleSyncPreviewContactOptionSchema = z.object({
  id: z.number().int().positive(),
  displayName: z.string(),
  email: z.string().nullable(),
  category: contactCategorySchema,
  alreadyLinked: z.boolean(),
});
export type GoogleSyncPreviewContactOption = z.infer<typeof googleSyncPreviewContactOptionSchema>;

export const googleSyncPreviewTenantOptionSchema = z.object({
  id: z.number().int().positive(),
  fullName: z.string(),
  email: z.string().nullable(),
  alreadyLinked: z.boolean(),
});
export type GoogleSyncPreviewTenantOption = z.infer<typeof googleSyncPreviewTenantOptionSchema>;

export const googleSyncPreviewNewContactSchema = z.object({
  resourceName: z.string(),
  displayName: z.string(),
  companyName: z.string().nullable(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  mobile: z.string().nullable(),
  city: z.string().nullable(),
  suggestedCategory: contactCategorySchema,
  suggestedAction: z.enum(['contact', 'link_contact', 'link_tenant']),
  suggestedContactId: z.number().int().positive().nullable(),
  suggestedContactName: z.string().nullable(),
  suggestedTenantId: z.number().int().positive().nullable(),
  suggestedTenantName: z.string().nullable(),
});
export type GoogleSyncPreviewNewContact = z.infer<typeof googleSyncPreviewNewContactSchema>;

export const googleSyncPreviewSchema = z.object({
  newContacts: z.array(googleSyncPreviewNewContactSchema),
  updateCount: z.number().int().min(0),
  tenantUpdateCount: z.number().int().min(0),
  unchangedCount: z.number().int().min(0),
  removedFromLabelCount: z.number().int().min(0),
  skippedWithoutNameCount: z.number().int().min(0),
  ignoredCount: z.number().int().min(0),
  availableContacts: z.array(googleSyncPreviewContactOptionSchema),
  availableTenants: z.array(googleSyncPreviewTenantOptionSchema),
});
export type GoogleSyncPreview = z.infer<typeof googleSyncPreviewSchema>;

export const runGoogleSyncInputSchema = z.object({
  categoryOverrides: z.record(z.string(), contactCategorySchema).optional(),
  contactLinks: z.record(z.string(), z.number().int().positive()).optional(),
  tenantLinks: z.record(z.string(), z.number().int().positive()).optional(),
  ignoreResourceNames: z.array(z.string().min(1)).optional(),
});
export type RunGoogleSyncInput = z.infer<typeof runGoogleSyncInputSchema>;

export const googleSyncResultSchema = z.object({
  createdCount: z.number().int().min(0),
  updatedCount: z.number().int().min(0),
  linkedContactsCount: z.number().int().min(0),
  linkedTenantsCount: z.number().int().min(0),
  updatedTenantsCount: z.number().int().min(0),
  unchangedCount: z.number().int().min(0),
  removedFromLabelCount: z.number().int().min(0),
  skippedWithoutNameCount: z.number().int().min(0),
  ignoredCount: z.number().int().min(0),
  syncedAt: z.string(),
  summary: z.string(),
});
export type GoogleSyncResult = z.infer<typeof googleSyncResultSchema>;

// =============================================================================
// KI-Vision-Einstellungen & Zählerfoto-Erkennung
// =============================================================================

export const aiVisionProviderSchema = z.enum([
  'disabled',
  'gemini',
  'openai',
  'openai_compatible',
]);
export type AiVisionProvider = z.infer<typeof aiVisionProviderSchema>;

export const aiVisionConfigStatusSchema = z.object({
  provider: aiVisionProviderSchema,
  model: z.string(),
  baseUrl: z.string().nullable(),
  hasApiKey: z.boolean(),
  apiKeyPreview: z.string().nullable(),
  configured: z.boolean(),
  updatedAt: z.string().nullable(),
});
export type AiVisionConfigStatus = z.infer<typeof aiVisionConfigStatusSchema>;

export const updateAiVisionConfigSchema = z.object({
  provider: aiVisionProviderSchema,
  model: z.string().trim().max(120, 'Modellname ist zu lang.').optional(),
  baseUrl: z.string().trim().max(500, 'Basis-URL ist zu lang.').nullable().optional(),
  apiKey: z.string().trim().max(500, 'API-Schlüssel ist zu lang.').optional(),
  clearApiKey: z.boolean().optional(),
});
export type UpdateAiVisionConfigInput = z.infer<typeof updateAiVisionConfigSchema>;

export const aiVisionTestResultSchema = z.object({
  ok: z.boolean(),
  provider: aiVisionProviderSchema,
  model: z.string(),
  message: z.string(),
  latencyMs: z.number().int().min(0),
});
export type AiVisionTestResult = z.infer<typeof aiVisionTestResultSchema>;

export const listAiVisionModelsInputSchema = z.object({
  provider: aiVisionProviderSchema,
  baseUrl: z.string().trim().max(500, 'Basis-URL ist zu lang.').nullable().optional(),
  apiKey: z.string().trim().max(500, 'API-Schlüssel ist zu lang.').optional(),
});
export type ListAiVisionModelsInput = z.infer<typeof listAiVisionModelsInputSchema>;

export const aiVisionModelOptionSchema = z.object({
  id: z.string(),
  displayName: z.string().nullable(),
});
export type AiVisionModelOption = z.infer<typeof aiVisionModelOptionSchema>;

export const listAiVisionModelsResultSchema = z.object({
  provider: aiVisionProviderSchema,
  models: z.array(aiVisionModelOptionSchema),
});
export type ListAiVisionModelsResult = z.infer<typeof listAiVisionModelsResultSchema>;

export const meterPhotoUploadItemSchema = z.object({
  fileName: z.string().trim().min(1, 'Dateiname ist erforderlich.').max(255),
  mimeType: z
    .string()
    .trim()
    .min(1, 'MIME-Typ ist erforderlich.')
    .regex(/^image\/[a-z0-9!#$&^_.+-]+$/i, 'Nur Bilddateien (JPEG, PNG, WebP) werden unterstützt.'),
  contentBase64: z.string().min(1, 'Bilddaten dürfen nicht leer sein.'),
  capturedDate: optionalIsoDateSchema,
});
export type MeterPhotoUploadItem = z.infer<typeof meterPhotoUploadItemSchema>;

export const extractMeterReadingsInputSchema = z.object({
  photos: z
    .array(meterPhotoUploadItemSchema)
    .min(1, 'Bitte mindestens ein Zählerfoto auswählen.')
    .max(10, 'Es können maximal 10 Fotos gleichzeitig analysiert werden.'),
});
export type ExtractMeterReadingsInput = z.infer<typeof extractMeterReadingsInputSchema>;

export const meterPhotoMatchMethodSchema = z.enum([
  'exact',
  'normalized',
  'fuzzy',
  'unmatched',
]);
export type MeterPhotoMatchMethod = z.infer<typeof meterPhotoMatchMethodSchema>;

export const meterPhotoConfidenceSchema = z.enum(['high', 'medium', 'low']);
export type MeterPhotoConfidence = z.infer<typeof meterPhotoConfidenceSchema>;

export const extractedMeterReadingCandidateSchema = z.object({
  candidateId: z.string(),
  photoIndex: z.number().int().min(0),
  photoFileName: z.string(),
  capturedDate: isoDateSchema,
  detectedMeterNumber: z.string().nullable(),
  detectedReadingValue: z.number().min(0).nullable(),
  detectedUnit: z.string().nullable(),
  detectedMeterType: meterTypeSchema.nullable(),
  obisCode: z.string().nullable(),
  confidence: meterPhotoConfidenceSchema,
  aiNote: z.string().nullable(),
  matchedMeterId: z.number().int().positive().nullable(),
  matchedMeterNumber: z.string().nullable(),
  matchedMeterType: meterTypeSchema.nullable(),
  matchedMeasurementUnit: z.string().nullable(),
  matchedUnitLabel: z.string().nullable(),
  matchedLocation: z.string().nullable(),
  matchMethod: meterPhotoMatchMethodSchema,
  previousReadingValue: z.number().nullable(),
  previousReadingDate: z.string().nullable(),
  computedConsumption: z.number().nullable(),
  warnings: z.array(z.string()),
});
export type ExtractedMeterReadingCandidate = z.infer<typeof extractedMeterReadingCandidateSchema>;

export const extractMeterReadingsPhotoErrorSchema = z.object({
  photoIndex: z.number().int().min(0),
  photoFileName: z.string(),
  error: z.string(),
});
export type ExtractMeterReadingsPhotoError = z.infer<typeof extractMeterReadingsPhotoErrorSchema>;

export const extractMeterReadingsResultSchema = z.object({
  provider: aiVisionProviderSchema,
  model: z.string(),
  photoCount: z.number().int().min(1),
  candidates: z.array(extractedMeterReadingCandidateSchema),
  photoErrors: z.array(extractMeterReadingsPhotoErrorSchema),
  warnings: z.array(z.string()),
});
export type ExtractMeterReadingsResult = z.infer<typeof extractMeterReadingsResultSchema>;

export const batchMeterReadingEntrySchema = z.object({
  meterId: z.number().int().positive('Zähler muss ausgewählt sein.'),
  readingDate: isoDateSchema,
  readingValue: z
    .number()
    .finite('Zählerstand muss eine gültige Zahl sein.')
    .min(0, 'Zählerstand darf nicht negativ sein.'),
  readingType: meterReadingTypeSchema.default('regular'),
  readerName: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  photoIndex: z.number().int().min(0).max(9).nullable().optional(),
});
export type BatchMeterReadingEntry = z.infer<typeof batchMeterReadingEntrySchema>;

export const batchCreateMeterReadingsInputSchema = z.object({
  entries: z
    .array(batchMeterReadingEntrySchema)
    .min(1, 'Mindestens eine Zählerablesung muss zum Speichern ausgewählt sein.')
    .max(50, 'Maximal 50 Ablesungen pro Speichervorgang.'),
  attachPhotos: z.boolean().default(true),
  photos: z.array(meterPhotoUploadItemSchema).max(10).optional().default([]),
});
export type BatchCreateMeterReadingsInput = z.infer<typeof batchCreateMeterReadingsInputSchema>;

export const batchCreateMeterReadingsResultSchema = z.object({
  createdCount: z.number().int().min(0),
  attachedPhotoCount: z.number().int().min(0),
  createdReadingIds: z.array(z.number().int().positive()),
  attachedDocumentIds: z.array(z.number().int().positive()),
});
export type BatchCreateMeterReadingsResult = z.infer<typeof batchCreateMeterReadingsResultSchema>;
