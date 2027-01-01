import type {
  AiVisionConfigStatus,
  AiVisionTestResult,
  AllocateBankTransactionDepositInput,
  AllocateBankTransactionInput,
  AnlageVReport,
  AuthStatus,
  BackupInspectResult,
  BackupRestoreResult,
  BackupStatus,
  BankTransactionDetail,
  BankTransactionStatus,
  BatchCreateMeterReadingsInput,
  BatchCreateMeterReadingsResult,
  CalendarEventDetail,
  CalendarEventStatus,
  CalendarEventType,
  CalendarTimelineItem,
  ChargeStatus,
  Contact,
  ContactCategory,
  CostCategory,
  CreateCalendarEventInput,
  CreateContactInput,
  CreateCostCategoryInput,
  CreateDepositTransactionInput,
  CreateDunningNoticeInput,
  CreateExpenseInput,
  CreateHandoverProtocolInput,
  CreateLeaseInput,
  CreateLetterInput,
  CreateMaintenanceTicketInput,
  CreateMeterInput,
  CreateMeterReadingInput,
  CreateRentScheduleInput,
  CreateTenantInput,
  CreateUnitInput,
  CreateUtilityExternalCostInput,
  CreateUtilitySettlementInput,
  CsvImportResult,
  DashboardSummary,
  DepositOverviewItem,
  DocumentCategory,
  DocumentDetail,
  DunningNoticeDetail,
  ExpenseDetail,
  ExpenseDocumentExtractionResult,
  ExpenseListResponse,
  ExtractExpenseDocumentInput,
  ExtractMeterReadingsInput,
  ExtractMeterReadingsResult,
  GenerateRentChargesResult,
  GoogleContactGroup,
  GoogleContactsConfigStatus,
  GoogleSyncPreview,
  GoogleSyncResult,
  HandoverProtocolDetail,
  HandoverProtocolType,
  LeaseDepositSummary,
  LeaseDetail,
  LeaseMoveInChecklistSummary,
  LeaseStatus,
  LetterDetail,
  LetterStatus,
  LetterType,
  ListAiVisionModelsInput,
  ListAiVisionModelsResult,
  MaintenanceCategory,
  MaintenancePriority,
  MaintenanceStatus,
  MaintenanceTicketDetail,
  MeterDetail,
  MeterType,
  MeterWithReadings,
  MobileOtaManifest,
  MonthlyRentOverview,
  MoveInChecklistItemKey,
  NetworkInfoResponse,
  OverdueLeaseSummary,
  PrefillExternalCostsInput,
  Property,
  RecordManualPaymentInput,
  RentChargeDetail,
  RentSchedule,
  RunGoogleSyncInput,
  SafetyBackupItem,
  TaxYearSettings,
  TenantWithLeases,
  Unit,
  UnitDetail,
  UnitStatus,
  UnitType,
  UnitWithCurrentLease,
  UpdateAiVisionConfigInput,
  UpdateBankTransactionInput,
  UpdateCalendarEventInput,
  UpdateContactInput,
  UpdateCostCategoryInput,
  UpdateDocumentInput,
  UpdateDunningNoticeInput,
  UpdateExpenseInput,
  UpdateGoogleContactsConfigInput,
  UpdateHandoverProtocolInput,
  UpdateLeaseInput,
  UpdateLetterInput,
  UpdateMaintenanceTicketInput,
  UpdateMeterInput,
  UpdateMeterReadingInput,
  UpdateMoveInChecklistItemInput,
  UpdateRentChargeInput,
  UpdateRentScheduleInput,
  UpdateTenantInput,
  UpdateUnitInput,
  UpdateUtilityCostItemInput,
  UpdateUtilityExternalCostInput,
  UpdateUtilitySettlementInput,
  UpdateUtilityStatementInput,
  UploadDocumentInput,
  UpsertPropertyInput,
  UpsertTaxYearSettingsInput,
  UtilitySettlementDetail,
  UtilitySettlementSummary,
} from '@hausverwaltung/shared';

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  if (init?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(url, {
    ...init,
    headers: {
      ...headers,
      ...(init?.headers as Record<string, string> | undefined),
    },
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      if (res.ok) {
        throw new ApiError(res.status, 'Ungültige Serverantwort (kein gültiges JSON).');
      }
      data = null;
    }
  }

  const isPasswordCheckEndpoint =
    url.startsWith('/api/auth/login') ||
    url.startsWith('/api/auth/change-password') ||
    url.startsWith('/api/auth/disable');

  if (!res.ok) {
    if (res.status === 401 && !isPasswordCheckEndpoint && typeof window !== 'undefined') {
      window.dispatchEvent(new Event('hv:unauthorized'));
    }
    const errObj = data as { error?: unknown } | null;
    const message =
      (errObj && typeof errObj.error === 'string' && errObj.error) ||
      `Anfrage fehlgeschlagen (${res.status})`;
    throw new ApiError(res.status, message);
  }

  return data as T;
}

function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

async function sendBackupZip<T>(url: string, file: File, password?: string): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/octet-stream',
  };
  if (password && password.length > 0) {
    headers['X-Backup-Password-B64'] = encodeUtf8Base64(password);
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: file,
  });

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      if (res.ok) {
        throw new ApiError(res.status, 'Ungültige Serverantwort (kein gültiges JSON).');
      }
      data = null;
    }
  }

  if (!res.ok) {
    if (res.status === 401 && typeof window !== 'undefined') {
      window.dispatchEvent(new Event('hv:unauthorized'));
    }
    const errObj = data as { error?: unknown } | null;
    const message =
      (errObj && typeof errObj.error === 'string' && errObj.error) ||
      `Anfrage fehlgeschlagen (${res.status})`;
    throw new ApiError(res.status, message);
  }

  return data as T;
}

export const api = {
  getDashboard: () => request<DashboardSummary>('/api/dashboard'),

  getProperty: () => request<Property>('/api/property'),
  updateProperty: (input: UpsertPropertyInput) =>
    request<Property>('/api/property', {
      method: 'PUT',
      body: JSON.stringify(input),
    }),

  listUnits: (filters?: { unitType?: UnitType; status?: UnitStatus; search?: string }) => {
    const params = new URLSearchParams();
    if (filters?.unitType) params.set('unitType', filters.unitType);
    if (filters?.status) params.set('status', filters.status);
    if (filters?.search) params.set('search', filters.search);
    const qs = params.toString();
    return request<UnitWithCurrentLease[]>(`/api/units${qs ? `?${qs}` : ''}`);
  },
  getUnit: (id: number) => request<UnitDetail>(`/api/units/${id}`),
  createUnit: (input: CreateUnitInput) =>
    request<Unit>('/api/units', { method: 'POST', body: JSON.stringify(input) }),
  updateUnit: (id: number, input: UpdateUnitInput) =>
    request<Unit>(`/api/units/${id}`, { method: 'PUT', body: JSON.stringify(input) }),
  deleteUnit: (id: number) =>
    request<void>(`/api/units/${id}`, { method: 'DELETE' }),

  listTenants: (search?: string) => {
    const qs = search ? `?search=${encodeURIComponent(search)}` : '';
    return request<TenantWithLeases[]>(`/api/tenants${qs}`);
  },
  getTenant: (id: number) => request<TenantWithLeases>(`/api/tenants/${id}`),
  createTenant: (input: CreateTenantInput) =>
    request<TenantWithLeases>('/api/tenants', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateTenant: (id: number, input: UpdateTenantInput) =>
    request<TenantWithLeases>(`/api/tenants/${id}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  deleteTenant: (id: number) =>
    request<void>(`/api/tenants/${id}`, { method: 'DELETE' }),

  listContacts: (filters?: {
    category?: ContactCategory;
    search?: string;
    favoritesOnly?: boolean;
  }) => {
    const params = new URLSearchParams();
    if (filters?.category) params.set('category', filters.category);
    if (filters?.search) params.set('search', filters.search);
    if (filters?.favoritesOnly) params.set('favoritesOnly', 'true');
    const qs = params.toString();
    return request<Contact[]>(`/api/contacts${qs ? `?${qs}` : ''}`);
  },
  getContact: (id: number) => request<Contact>(`/api/contacts/${id}`),
  createContact: (input: CreateContactInput) =>
    request<Contact>('/api/contacts', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateContact: (id: number, input: UpdateContactInput) =>
    request<Contact>(`/api/contacts/${id}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  deleteContact: (id: number) =>
    request<void>(`/api/contacts/${id}`, { method: 'DELETE' }),

  getGoogleContactsStatus: () =>
    request<GoogleContactsConfigStatus>('/api/contacts/google/status'),
  updateGoogleContactsConfig: (input: UpdateGoogleContactsConfigInput) =>
    request<GoogleContactsConfigStatus>('/api/contacts/google/config', {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  startGoogleContactsAuth: (origin: string) =>
    request<{ authUrl: string }>('/api/contacts/google/auth/start', {
      method: 'POST',
      body: JSON.stringify({ origin }),
    }),
  disconnectGoogleContacts: () =>
    request<GoogleContactsConfigStatus>('/api/contacts/google/disconnect', {
      method: 'POST',
    }),
  listGoogleContactGroups: () =>
    request<GoogleContactGroup[]>('/api/contacts/google/labels'),
  previewGoogleContactsSync: () =>
    request<GoogleSyncPreview>('/api/contacts/google/preview', {
      method: 'POST',
    }),
  syncGoogleContacts: (input?: RunGoogleSyncInput) =>
    request<GoogleSyncResult>('/api/contacts/google/sync', {
      method: 'POST',
      body: JSON.stringify(input ?? {}),
    }),
  clearIgnoredGoogleContacts: () =>
    request<GoogleContactsConfigStatus>('/api/contacts/google/ignored', {
      method: 'DELETE',
    }),

  listLeases: (filters?: { status?: LeaseStatus; unitId?: number; search?: string }) => {
    const params = new URLSearchParams();
    if (filters?.status) params.set('status', filters.status);
    if (filters?.unitId) params.set('unitId', String(filters.unitId));
    if (filters?.search) params.set('search', filters.search);
    const qs = params.toString();
    return request<LeaseDetail[]>(`/api/leases${qs ? `?${qs}` : ''}`);
  },
  getLease: (id: number) => request<LeaseDetail>(`/api/leases/${id}`),
  createLease: (input: CreateLeaseInput) =>
    request<LeaseDetail>('/api/leases', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateLease: (id: number, input: UpdateLeaseInput) =>
    request<LeaseDetail>(`/api/leases/${id}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  deleteLease: (id: number) =>
    request<void>(`/api/leases/${id}`, { method: 'DELETE' }),

  addRentSchedule: (leaseId: number, input: CreateRentScheduleInput) =>
    request<LeaseDetail>(`/api/leases/${leaseId}/rent-schedules`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateRentSchedule: (leaseId: number, scheduleId: number, input: UpdateRentScheduleInput) =>
    request<LeaseDetail>(`/api/leases/${leaseId}/rent-schedules/${scheduleId}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  deleteRentSchedule: (leaseId: number, scheduleId: number) =>
    request<LeaseDetail>(`/api/leases/${leaseId}/rent-schedules/${scheduleId}`, {
      method: 'DELETE',
    }),

  getLeaseMoveInChecklist: (leaseId: number) =>
    request<LeaseMoveInChecklistSummary>(`/api/leases/${leaseId}/move-in-checklist`),
  updateLeaseMoveInChecklistItem: (
    leaseId: number,
    itemKey: MoveInChecklistItemKey,
    input: UpdateMoveInChecklistItemInput
  ) =>
    request<LeaseMoveInChecklistSummary>(`/api/leases/${leaseId}/move-in-checklist/${itemKey}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  getLeaseMoveInPackageUrl: (leaseId: number) => `/api/leases/${leaseId}/move-in-package`,
  downloadLeaseMoveInPackage: async (
    leaseId: number
  ): Promise<{ blob: Blob; filename: string }> => {
    const res = await fetch(`/api/leases/${leaseId}/move-in-package`);
    if (!res.ok) {
      if (res.status === 401 && typeof window !== 'undefined') {
        window.dispatchEvent(new Event('hv:unauthorized'));
      }
      const text = await res.text();
      let message = `Einzugspaket konnte nicht heruntergeladen werden (${res.status})`;
      if (text) {
        try {
          const errObj = JSON.parse(text) as { error?: unknown } | null;
          if (errObj && typeof errObj.error === 'string' && errObj.error) {
            message = errObj.error;
          }
        } catch {
          // Non-JSON error response; keep fallback message
        }
      }
      throw new ApiError(res.status, message);
    }
    const blob = await res.blob();
    const disposition = res.headers.get('Content-Disposition') ?? '';
    const match = /filename="([^"]+)"/.exec(disposition);
    const filename = match?.[1] ?? `Einzugspaket_MV_${leaseId}.zip`;
    return { blob, filename };
  },

  getNetworkInfo: () => request<NetworkInfoResponse>('/api/system/network-info'),
  getMobileOtaManifest: () => request<MobileOtaManifest>('/api/mobile/ota/manifest'),
  seedDemoData: () =>
    request<{ createdUnits: number; createdTenants: number; createdLeases: number }>(
      '/api/system/seed-demo',
      { method: 'POST' }
    ),

  // Phase 2: Sollstellungen & Mietzahlungen
  getRentCharges: (filters: {
    month: string;
    leaseId?: number;
    status?: ChargeStatus;
    search?: string;
  }) => {
    const params = new URLSearchParams();
    params.set('month', filters.month);
    if (filters.leaseId) params.set('leaseId', String(filters.leaseId));
    if (filters.status) params.set('status', filters.status);
    if (filters.search) params.set('search', filters.search);
    return request<MonthlyRentOverview>(`/api/rent-charges?${params.toString()}`);
  },
  generateRentCharges: (billingMonth: string) =>
    request<GenerateRentChargesResult>('/api/rent-charges/generate', {
      method: 'POST',
      body: JSON.stringify({ billingMonth }),
    }),
  updateRentCharge: (id: number, input: UpdateRentChargeInput) =>
    request<RentChargeDetail>(`/api/rent-charges/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  deleteRentCharge: (id: number) =>
    request<void>(`/api/rent-charges/${id}`, { method: 'DELETE' }),
  recordManualPayment: (chargeId: number, input: RecordManualPaymentInput) =>
    request<RentChargeDetail>(`/api/rent-charges/${chargeId}/payments`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  deletePaymentAllocation: (allocationId: number) =>
    request<void>(`/api/payment-allocations/${allocationId}`, { method: 'DELETE' }),

  // Phase 2: Kontoauszug & CSV-Import
  listBankTransactions: (filters?: { status?: BankTransactionStatus; search?: string }) => {
    const params = new URLSearchParams();
    if (filters?.status) params.set('status', filters.status);
    if (filters?.search) params.set('search', filters.search);
    const qs = params.toString();
    return request<BankTransactionDetail[]>(`/api/bank-transactions${qs ? `?${qs}` : ''}`);
  },
  importBankCsv: (csvText: string) =>
    request<CsvImportResult>('/api/bank-transactions/import-csv', {
      method: 'POST',
      body: JSON.stringify({ csvText }),
    }),
  allocateBankTransaction: (txId: number, input: AllocateBankTransactionInput) =>
    request<BankTransactionDetail>(`/api/bank-transactions/${txId}/allocate`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  allocateBankTransactionDeposit: (txId: number, input: AllocateBankTransactionDepositInput) =>
    request<BankTransactionDetail>(`/api/bank-transactions/${txId}/allocate-deposit`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateBankTransaction: (txId: number, input: UpdateBankTransactionInput) =>
    request<BankTransactionDetail>(`/api/bank-transactions/${txId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  deleteBankTransaction: (txId: number) =>
    request<void>(`/api/bank-transactions/${txId}`, { method: 'DELETE' }),

  // Phase 2: Kautionsbuchungen
  listDepositOverview: () => request<DepositOverviewItem[]>('/api/deposits'),
  getLeaseDeposits: (leaseId: number) =>
    request<LeaseDepositSummary>(`/api/leases/${leaseId}/deposits`),
  createDepositTransaction: (leaseId: number, input: CreateDepositTransactionInput) =>
    request<LeaseDepositSummary>(`/api/leases/${leaseId}/deposits`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  deleteDepositTransaction: (txId: number) =>
    request<LeaseDepositSummary>(`/api/deposit-transactions/${txId}`, { method: 'DELETE' }),

  // Phase 2: Mahnwesen
  listOverdueLeases: () => request<OverdueLeaseSummary[]>('/api/dunning/overdue'),
  listDunningNotices: (leaseId?: number) => {
    const qs = leaseId ? `?leaseId=${leaseId}` : '';
    return request<DunningNoticeDetail[]>(`/api/dunning${qs}`);
  },
  createDunningNotice: (input: CreateDunningNoticeInput) =>
    request<DunningNoticeDetail>('/api/dunning', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateDunningNotice: (id: number, input: UpdateDunningNoticeInput) =>
    request<DunningNoticeDetail>(`/api/dunning/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  deleteDunningNotice: (id: number) =>
    request<void>(`/api/dunning/${id}`, { method: 'DELETE' }),
  getDunningPdfUrl: (id: number) => `/api/dunning/${id}/pdf`,

  // Phase 3: Kostenarten (§ 2 BetrKV)
  listCostCategories: (filters?: { includeInactive?: boolean; allocatableOnly?: boolean }) => {
    const params = new URLSearchParams();
    if (filters?.includeInactive) params.set('includeInactive', 'true');
    if (filters?.allocatableOnly) params.set('allocatableOnly', 'true');
    const qs = params.toString();
    return request<CostCategory[]>(`/api/cost-categories${qs ? `?${qs}` : ''}`);
  },
  createCostCategory: (input: CreateCostCategoryInput) =>
    request<CostCategory>('/api/cost-categories', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateCostCategory: (id: number, input: UpdateCostCategoryInput) =>
    request<CostCategory>(`/api/cost-categories/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  deleteCostCategory: (id: number) =>
    request<void>(`/api/cost-categories/${id}`, { method: 'DELETE' }),

  // Phase 3: Ausgaben
  listExpenses: (filters?: {
    year?: number | 'all';
    dateBasis?: 'payment' | 'service';
    costCategoryId?: number;
    unitId?: number | 'house';
    allocatable?: boolean;
    search?: string;
  }) => {
    const params = new URLSearchParams();
    if (filters?.year !== undefined) params.set('year', String(filters.year));
    if (filters?.dateBasis) params.set('dateBasis', filters.dateBasis);
    if (filters?.costCategoryId) params.set('costCategoryId', String(filters.costCategoryId));
    if (filters?.unitId !== undefined) params.set('unitId', String(filters.unitId));
    if (filters?.allocatable !== undefined) params.set('allocatable', String(filters.allocatable));
    if (filters?.search) params.set('search', filters.search);
    const qs = params.toString();
    return request<ExpenseListResponse>(`/api/expenses${qs ? `?${qs}` : ''}`);
  },
  getExpense: (id: number) => request<ExpenseDetail>(`/api/expenses/${id}`),
  createExpense: (input: CreateExpenseInput) =>
    request<ExpenseDetail>('/api/expenses', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  extractExpenseFromDocument: (input: ExtractExpenseDocumentInput) =>
    request<ExpenseDocumentExtractionResult>('/api/expenses/extract-from-document', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateExpense: (id: number, input: UpdateExpenseInput) =>
    request<ExpenseDetail>(`/api/expenses/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  deleteExpense: (id: number) =>
    request<void>(`/api/expenses/${id}`, { method: 'DELETE' }),

  // Phase 3: Belege & Dokumente
  listDocuments: (filters?: {
    category?: DocumentCategory;
    expenseId?: number;
    unitId?: number;
    leaseId?: number;
    tenantId?: number;
    meterReadingId?: number;
    maintenanceTicketId?: number;
    search?: string;
  }) => {
    const params = new URLSearchParams();
    if (filters?.category) params.set('category', filters.category);
    if (filters?.expenseId) params.set('expenseId', String(filters.expenseId));
    if (filters?.unitId) params.set('unitId', String(filters.unitId));
    if (filters?.leaseId) params.set('leaseId', String(filters.leaseId));
    if (filters?.tenantId) params.set('tenantId', String(filters.tenantId));
    if (filters?.meterReadingId) params.set('meterReadingId', String(filters.meterReadingId));
    if (filters?.maintenanceTicketId) {
      params.set('maintenanceTicketId', String(filters.maintenanceTicketId));
    }
    if (filters?.search) params.set('search', filters.search);
    const qs = params.toString();
    return request<DocumentDetail[]>(`/api/documents${qs ? `?${qs}` : ''}`);
  },
  uploadDocument: (input: UploadDocumentInput) =>
    request<DocumentDetail>('/api/documents', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateDocument: (id: number, input: UpdateDocumentInput) =>
    request<DocumentDetail>(`/api/documents/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  deleteDocument: (id: number) =>
    request<void>(`/api/documents/${id}`, { method: 'DELETE' }),
  getDocumentFileUrl: (id: number, download = false) =>
    `/api/documents/${id}/file${download ? '?download=1' : ''}`,

  // Phase 3: Zähler & Ablesungen
  listMeters: (filters?: {
    unitId?: number | 'house';
    meterType?: MeterType;
    includeInactive?: boolean;
    search?: string;
  }) => {
    const params = new URLSearchParams();
    if (filters?.unitId !== undefined) params.set('unitId', String(filters.unitId));
    if (filters?.meterType) params.set('meterType', filters.meterType);
    if (filters?.includeInactive) params.set('includeInactive', 'true');
    if (filters?.search) params.set('search', filters.search);
    const qs = params.toString();
    return request<MeterDetail[]>(`/api/meters${qs ? `?${qs}` : ''}`);
  },
  getMeter: (id: number) => request<MeterWithReadings>(`/api/meters/${id}`),
  createMeter: (input: CreateMeterInput) =>
    request<MeterWithReadings>('/api/meters', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateMeter: (id: number, input: UpdateMeterInput) =>
    request<MeterWithReadings>(`/api/meters/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  deleteMeter: (id: number) =>
    request<void>(`/api/meters/${id}`, { method: 'DELETE' }),
  createMeterReading: (meterId: number, input: CreateMeterReadingInput) =>
    request<MeterWithReadings>(`/api/meters/${meterId}/readings`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateMeterReading: (readingId: number, input: UpdateMeterReadingInput) =>
    request<MeterWithReadings>(`/api/meter-readings/${readingId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  deleteMeterReading: (readingId: number) =>
    request<MeterWithReadings>(`/api/meter-readings/${readingId}`, { method: 'DELETE' }),
  extractMeterReadingsFromPhotos: (input: ExtractMeterReadingsInput) =>
    request<ExtractMeterReadingsResult>('/api/meters/extract-from-photos', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  createMeterReadingsBatch: (input: BatchCreateMeterReadingsInput) =>
    request<BatchCreateMeterReadingsResult>('/api/meters/readings/batch', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  // KI-Vision-Einstellungen
  getAiVisionConfig: () => request<AiVisionConfigStatus>('/api/settings/ai-vision'),
  updateAiVisionConfig: (input: UpdateAiVisionConfigInput) =>
    request<AiVisionConfigStatus>('/api/settings/ai-vision', {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  testAiVisionConnection: () =>
    request<AiVisionTestResult>('/api/settings/ai-vision/test', {
      method: 'POST',
    }),
  listAiVisionModels: (input: ListAiVisionModelsInput) =>
    request<ListAiVisionModelsResult>('/api/settings/ai-vision/models', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  // Phase 4: Nebenkostenabrechnung
  listUtilitySettlements: () =>
    request<UtilitySettlementSummary[]>('/api/utility-settlements'),
  getUtilitySettlement: (id: number) =>
    request<UtilitySettlementDetail>(`/api/utility-settlements/${id}`),
  createUtilitySettlement: (input: CreateUtilitySettlementInput) =>
    request<UtilitySettlementDetail>('/api/utility-settlements', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateUtilitySettlement: (id: number, input: UpdateUtilitySettlementInput) =>
    request<UtilitySettlementDetail>(`/api/utility-settlements/${id}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  deleteUtilitySettlement: (id: number) =>
    request<void>(`/api/utility-settlements/${id}`, { method: 'DELETE' }),
  syncUtilitySettlementExpenses: (id: number) =>
    request<UtilitySettlementDetail>(`/api/utility-settlements/${id}/sync-expenses`, {
      method: 'POST',
    }),
  updateUtilityCostItem: (
    settlementId: number,
    itemId: number,
    input: UpdateUtilityCostItemInput
  ) =>
    request<UtilitySettlementDetail>(
      `/api/utility-settlements/${settlementId}/cost-items/${itemId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      }
    ),
  createUtilityExternalCost: (
    settlementId: number,
    input: CreateUtilityExternalCostInput
  ) =>
    request<UtilitySettlementDetail>(
      `/api/utility-settlements/${settlementId}/external-costs`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    ),
  prefillUtilityExternalCosts: (
    settlementId: number,
    input: PrefillExternalCostsInput
  ) =>
    request<UtilitySettlementDetail>(
      `/api/utility-settlements/${settlementId}/external-costs/prefill`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    ),
  updateUtilityExternalCost: (
    settlementId: number,
    extId: number,
    input: UpdateUtilityExternalCostInput
  ) =>
    request<UtilitySettlementDetail>(
      `/api/utility-settlements/${settlementId}/external-costs/${extId}`,
      {
        method: 'PUT',
        body: JSON.stringify(input),
      }
    ),
  deleteUtilityExternalCost: (settlementId: number, extId: number) =>
    request<UtilitySettlementDetail>(
      `/api/utility-settlements/${settlementId}/external-costs/${extId}`,
      {
        method: 'DELETE',
      }
    ),
  calculateUtilitySettlement: (settlementId: number) =>
    request<UtilitySettlementDetail>(`/api/utility-settlements/${settlementId}/calculate`, {
      method: 'POST',
    }),
  updateUtilityStatement: (
    settlementId: number,
    statementId: number,
    input: UpdateUtilityStatementInput
  ) =>
    request<UtilitySettlementDetail>(
      `/api/utility-settlements/${settlementId}/statements/${statementId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      }
    ),
  finalizeUtilitySettlement: (settlementId: number) =>
    request<UtilitySettlementDetail>(`/api/utility-settlements/${settlementId}/finalize`, {
      method: 'POST',
    }),
  reopenUtilitySettlement: (settlementId: number) =>
    request<UtilitySettlementDetail>(`/api/utility-settlements/${settlementId}/reopen`, {
      method: 'POST',
    }),
  archiveUtilityStatementPdf: (settlementId: number, statementId: number) =>
    request<UtilitySettlementDetail>(
      `/api/utility-settlements/${settlementId}/statements/${statementId}/archive`,
      {
        method: 'POST',
      }
    ),
  getUtilityStatementPdfUrl: (settlementId: number, statementId: number) =>
    `/api/utility-settlements/${settlementId}/statements/${statementId}/pdf`,

  // Phase 5: Instandhaltung / Reparatur-Tickets
  listMaintenanceTickets: (filters?: {
    status?: MaintenanceStatus;
    priority?: MaintenancePriority;
    category?: MaintenanceCategory;
    unitId?: number;
    contactId?: number;
    onlyOpen?: boolean;
    search?: string;
  }) => {
    const params = new URLSearchParams();
    if (filters?.status) params.set('status', filters.status);
    if (filters?.priority) params.set('priority', filters.priority);
    if (filters?.category) params.set('category', filters.category);
    if (filters?.unitId !== undefined) params.set('unitId', String(filters.unitId));
    if (filters?.contactId !== undefined) params.set('contactId', String(filters.contactId));
    if (filters?.onlyOpen) params.set('onlyOpen', 'true');
    if (filters?.search) params.set('search', filters.search);
    const qs = params.toString();
    return request<MaintenanceTicketDetail[]>(`/api/maintenance-tickets${qs ? `?${qs}` : ''}`);
  },
  getMaintenanceTicket: (id: number) =>
    request<MaintenanceTicketDetail>(`/api/maintenance-tickets/${id}`),
  createMaintenanceTicket: (input: CreateMaintenanceTicketInput) =>
    request<MaintenanceTicketDetail>('/api/maintenance-tickets', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateMaintenanceTicket: (id: number, input: UpdateMaintenanceTicketInput) =>
    request<MaintenanceTicketDetail>(`/api/maintenance-tickets/${id}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  deleteMaintenanceTicket: (id: number) =>
    request<void>(`/api/maintenance-tickets/${id}`, { method: 'DELETE' }),

  // Phase 5: Fristenkalender
  listCalendarEvents: (filters?: {
    status?: CalendarEventStatus;
    eventType?: CalendarEventType;
    fromDate?: string;
    toDate?: string;
  }) => {
    const params = new URLSearchParams();
    if (filters?.status) params.set('status', filters.status);
    if (filters?.eventType) params.set('eventType', filters.eventType);
    if (filters?.fromDate) params.set('fromDate', filters.fromDate);
    if (filters?.toDate) params.set('toDate', filters.toDate);
    const qs = params.toString();
    return request<CalendarEventDetail[]>(`/api/calendar-events${qs ? `?${qs}` : ''}`);
  },
  getCalendarTimeline: (filters?: {
    status?: CalendarEventStatus;
    eventType?: CalendarEventType;
    fromDate?: string;
    toDate?: string;
    includeAuto?: boolean;
  }) => {
    const params = new URLSearchParams();
    if (filters?.status) params.set('status', filters.status);
    if (filters?.eventType) params.set('eventType', filters.eventType);
    if (filters?.fromDate) params.set('fromDate', filters.fromDate);
    if (filters?.toDate) params.set('toDate', filters.toDate);
    if (filters?.includeAuto !== undefined) {
      params.set('includeAuto', filters.includeAuto ? 'true' : 'false');
    }
    const qs = params.toString();
    return request<CalendarTimelineItem[]>(`/api/calendar-events/timeline${qs ? `?${qs}` : ''}`);
  },
  createCalendarEvent: (input: CreateCalendarEventInput) =>
    request<CalendarEventDetail>('/api/calendar-events', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateCalendarEvent: (id: number, input: UpdateCalendarEventInput) =>
    request<CalendarEventDetail>(`/api/calendar-events/${id}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  completeCalendarEvent: (id: number) =>
    request<{ completed: CalendarEventDetail; nextEvent: CalendarEventDetail | null }>(
      `/api/calendar-events/${id}/complete`,
      { method: 'POST' }
    ),
  deleteCalendarEvent: (id: number) =>
    request<void>(`/api/calendar-events/${id}`, { method: 'DELETE' }),

  // Phase 5: Übergabeprotokolle
  listHandoverProtocols: (filters?: {
    unitId?: number;
    leaseId?: number;
    protocolType?: HandoverProtocolType;
  }) => {
    const params = new URLSearchParams();
    if (filters?.unitId !== undefined) params.set('unitId', String(filters.unitId));
    if (filters?.leaseId !== undefined) params.set('leaseId', String(filters.leaseId));
    if (filters?.protocolType) params.set('protocolType', filters.protocolType);
    const qs = params.toString();
    return request<HandoverProtocolDetail[]>(`/api/handover-protocols${qs ? `?${qs}` : ''}`);
  },
  getHandoverProtocol: (id: number) =>
    request<HandoverProtocolDetail>(`/api/handover-protocols/${id}`),
  createHandoverProtocol: (input: CreateHandoverProtocolInput) =>
    request<HandoverProtocolDetail>('/api/handover-protocols', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateHandoverProtocol: (id: number, input: UpdateHandoverProtocolInput) =>
    request<HandoverProtocolDetail>(`/api/handover-protocols/${id}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  deleteHandoverProtocol: (id: number) =>
    request<void>(`/api/handover-protocols/${id}`, { method: 'DELETE' }),
  handoverProtocolPdfUrl: (id: number, download = false) =>
    `/api/handover-protocols/${id}/pdf${download ? '?download=1' : ''}`,
  archiveHandoverProtocol: (id: number) =>
    request<HandoverProtocolDetail>(`/api/handover-protocols/${id}/archive`, {
      method: 'POST',
    }),

  // Phase 5: Schreiben & Mieterhöhungen
  listLetters: (filters?: {
    letterType?: LetterType;
    status?: LetterStatus;
    leaseId?: number;
    unitId?: number;
  }) => {
    const params = new URLSearchParams();
    if (filters?.letterType) params.set('letterType', filters.letterType);
    if (filters?.status) params.set('status', filters.status);
    if (filters?.leaseId !== undefined) params.set('leaseId', String(filters.leaseId));
    if (filters?.unitId !== undefined) params.set('unitId', String(filters.unitId));
    const qs = params.toString();
    return request<LetterDetail[]>(`/api/letters${qs ? `?${qs}` : ''}`);
  },
  getLetter: (id: number) => request<LetterDetail>(`/api/letters/${id}`),
  createLetter: (input: CreateLetterInput) =>
    request<LetterDetail>('/api/letters', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateLetter: (id: number, input: UpdateLetterInput) =>
    request<LetterDetail>(`/api/letters/${id}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  deleteLetter: (id: number) =>
    request<void>(`/api/letters/${id}`, { method: 'DELETE' }),
  letterPdfUrl: (id: number, download = false) =>
    `/api/letters/${id}/pdf${download ? '?download=1' : ''}`,
  archiveLetter: (id: number) =>
    request<LetterDetail>(`/api/letters/${id}/archive`, { method: 'POST' }),
  applyRentIncreaseFromLetter: (id: number) =>
    request<{ letter: LetterDetail; rentSchedule: RentSchedule }>(
      `/api/letters/${id}/apply-rent-increase`,
      { method: 'POST' }
    ),

  // Phase 6: Steuer (Anlage V) & Reporting
  listTaxYears: () => request<number[]>('/api/tax/years'),
  getAnlageVReport: (year: number) =>
    request<AnlageVReport>(`/api/tax/anlage-v?year=${year}`),
  updateTaxYearSettings: (year: number, input: UpsertTaxYearSettingsInput) =>
    request<TaxYearSettings>(`/api/tax/anlage-v/${year}/settings`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  archiveAnlageVPdf: (year: number) =>
    request<DocumentDetail>(`/api/tax/anlage-v/${year}/archive`, {
      method: 'POST',
    }),
  getAnlageVPdfUrl: (year: number, download = false) =>
    `/api/tax/anlage-v/${year}/pdf${download ? '?download=1' : ''}`,
  getAnlageVCsvUrl: (year: number) => `/api/tax/anlage-v/${year}/csv`,

  // Phase 6: ZIP-Backup & Wiederherstellung
  getBackupStatus: () => request<BackupStatus>('/api/backup/status'),
  getBackupDownloadUrl: () => '/api/backup/download',
  downloadBackup: async (
    password?: string
  ): Promise<{ blob: Blob; filename: string; encrypted: boolean }> => {
    const res = await fetch('/api/backup/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(password ? { password } : {}),
    });

    if (!res.ok) {
      if (res.status === 401 && typeof window !== 'undefined') {
        window.dispatchEvent(new Event('hv:unauthorized'));
      }
      const text = await res.text();
      let message = `Backup-Download fehlgeschlagen (${res.status})`;
      if (text) {
        try {
          const errObj = JSON.parse(text) as { error?: unknown } | null;
          if (errObj && typeof errObj.error === 'string' && errObj.error) {
            message = errObj.error;
          }
        } catch {
          // Non-JSON error response; keep fallback message
        }
      }
      throw new ApiError(res.status, message);
    }

    const blob = await res.blob();
    const disposition = res.headers.get('Content-Disposition') ?? '';
    const match = /filename="([^"]+)"/.exec(disposition);
    const filename = match?.[1] ?? 'hausverwaltung-backup.zip';
    const encrypted = res.headers.get('X-Backup-Encrypted') === 'true';

    return { blob, filename, encrypted };
  },
  inspectBackup: (file: File, password?: string) =>
    sendBackupZip<BackupInspectResult>('/api/backup/restore/inspect', file, password),
  restoreBackup: (file: File, password?: string) =>
    sendBackupZip<BackupRestoreResult>('/api/backup/restore', file, password),
  listSafetyBackups: () => request<SafetyBackupItem[]>('/api/backup/safety-backups'),
  downloadSafetyBackup: async (filename: string): Promise<{ blob: Blob; filename: string }> => {
    const res = await fetch(`/api/backup/safety-backups/${encodeURIComponent(filename)}`);
    if (!res.ok) {
      if (res.status === 401 && typeof window !== 'undefined') {
        window.dispatchEvent(new Event('hv:unauthorized'));
      }
      const text = await res.text();
      let message = `Sicherheitsbackup konnte nicht heruntergeladen werden (${res.status})`;
      if (text) {
        try {
          const errObj = JSON.parse(text) as { error?: unknown } | null;
          if (errObj && typeof errObj.error === 'string' && errObj.error) {
            message = errObj.error;
          }
        } catch {
          // Non-JSON error response; keep fallback message
        }
      }
      throw new ApiError(res.status, message);
    }
    const blob = await res.blob();
    return { blob, filename };
  },
  restoreSafetyBackup: (filename: string) =>
    request<BackupRestoreResult>(
      `/api/backup/safety-backups/${encodeURIComponent(filename)}/restore`,
      { method: 'POST' }
    ),
  deleteSafetyBackup: (filename: string) =>
    request<void>(`/api/backup/safety-backups/${encodeURIComponent(filename)}`, {
      method: 'DELETE',
    }),

  // Phase 6: Optionaler Passwortschutz
  getAuthStatus: () => request<AuthStatus>('/api/auth/status'),
  login: (password: string) =>
    request<AuthStatus>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  logout: () =>
    request<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    }),
  setupPassword: (password: string) =>
    request<AuthStatus>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<AuthStatus>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  disablePassword: (currentPassword: string) =>
    request<AuthStatus>('/api/auth/disable', {
      method: 'POST',
      body: JSON.stringify({ currentPassword }),
    }),
};
