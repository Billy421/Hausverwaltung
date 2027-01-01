import type {
  AiVisionConfigStatus,
  AuthLoginResponse,
  AuthStatus,
  BatchCreateMeterReadingsInput,
  BatchCreateMeterReadingsResult,
  CalendarEventDetail,
  CalendarEventStatus,
  CalendarTimelineItem,
  Contact,
  CostCategory,
  CreateCalendarEventInput,
  CreateExpenseInput,
  CreateMaintenanceTicketInput,
  CreateMeterReadingInput,
  DashboardSummary,
  DocumentCategory,
  DocumentDetail,
  ExpenseDetail,
  ExpenseDocumentExtractionResult,
  ExpenseListResponse,
  ExtractExpenseDocumentInput,
  ExtractMeterReadingsInput,
  ExtractMeterReadingsResult,
  MaintenanceTicketDetail,
  MeterDetail,
  MeterWithReadings,
  MobileOtaManifest,
  Property,
  TenantWithLeases,
  UnitWithCurrentLease,
  UpdateContactInput,
  UpdateMaintenanceTicketInput,
  UpdateTenantInput,
  UploadDocumentInput,
} from '@hausverwaltung/shared';
import { normalizeServerUrl, storage } from './storage';

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export interface HealthResponse {
  status: string;
  app?: string;
  version?: string;
  phase?: number;
  timestamp?: string;
}

export const UNAUTHORIZED_EVENT = 'hv-mobile:unauthorized';

async function resolveBaseUrl(overrideBaseUrl?: string): Promise<string> {
  if (overrideBaseUrl !== undefined) {
    return normalizeServerUrl(overrideBaseUrl);
  }
  return storage.getServerUrl();
}

export function buildApiUrl(baseUrl: string, path: string): string {
  const normalizedBase = normalizeServerUrl(baseUrl);
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return normalizedBase ? `${normalizedBase}${normalizedPath}` : normalizedPath;
}

async function request<T>(
  path: string,
  init?: RequestInit,
  options?: { baseUrl?: string; skipAuthEvent?: boolean; timeoutMs?: number }
): Promise<T> {
  const baseUrl = await resolveBaseUrl(options?.baseUrl);
  const url = buildApiUrl(baseUrl, path);
  const token = await storage.getAuthToken();

  const headers: Record<string, string> = {};
  if (init?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const timeoutMs = options?.timeoutMs ?? 20_000;
  const res = await fetch(url, {
    ...init,
    signal: init?.signal ?? AbortSignal.timeout(timeoutMs),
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

  if (!res.ok) {
    if (
      res.status === 401 &&
      !options?.skipAuthEvent &&
      !path.startsWith('/api/auth/login') &&
      typeof window !== 'undefined'
    ) {
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    }
    const errObj = data as { error?: unknown } | null;
    const message =
      (errObj && typeof errObj.error === 'string' && errObj.error) ||
      `Anfrage fehlgeschlagen (${res.status})`;
    throw new ApiError(res.status, message);
  }

  return data as T;
}

export function isNetworkOrServerError(err: unknown): boolean {
  if (err instanceof ApiError) {
    return err.status >= 500 || err.status === 0;
  }
  if (err instanceof TypeError) {
    return true;
  }
  if (err instanceof DOMException && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
    return true;
  }
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return (
    msg.includes('failed to fetch') ||
    msg.includes('network') ||
    msg.includes('timeout') ||
    msg.includes('abort') ||
    msg.includes('unable to resolve host')
  );
}

export const mobileApi = {
  checkHealth: async (baseUrl: string): Promise<HealthResponse> => {
    const res = await request<HealthResponse>(
      '/api/health',
      { method: 'GET' },
      { baseUrl, skipAuthEvent: true, timeoutMs: 8_000 }
    );
    if (!res || res.status !== 'ok') {
      throw new ApiError(0, 'Der Server hat nicht wie ein Hausverwaltung-Server geantwortet.');
    }
    return res;
  },

  getAuthStatus: (baseUrl?: string) =>
    request<AuthStatus>('/api/auth/status', { method: 'GET' }, { baseUrl, skipAuthEvent: true, timeoutMs: 8_000 }),

  getMobileOtaManifest: (baseUrl?: string) =>
    request<MobileOtaManifest>(
      '/api/mobile/ota/manifest',
      { method: 'GET' },
      { baseUrl, skipAuthEvent: true, timeoutMs: 8_000 }
    ),

  login: async (password: string, baseUrl?: string): Promise<AuthLoginResponse> => {
    const res = await request<AuthLoginResponse>(
      '/api/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ password, returnToken: true, mobileSession: true }),
      },
      { baseUrl, skipAuthEvent: true }
    );
    if (res.token) {
      await storage.setAuthToken(res.token);
    }
    return res;
  },

  logoutDevice: async (): Promise<void> => {
    try {
      await request<{ ok: boolean }>(
        '/api/auth/logout',
        {
          method: 'POST',
          body: JSON.stringify({ scope: 'device' }),
        },
        { skipAuthEvent: true, timeoutMs: 5_000 }
      );
    } catch {
      // Token lokal trotzdem entfernen
    }
    await storage.setAuthToken(null);
  },

  getDashboard: () => request<DashboardSummary>('/api/dashboard'),
  getProperty: () => request<Property>('/api/property'),
  listUnits: () => request<UnitWithCurrentLease[]>('/api/units'),
  listTenants: () => request<TenantWithLeases[]>('/api/tenants'),
  updateTenant: (id: number, input: UpdateTenantInput) =>
    request<TenantWithLeases>(`/api/tenants/${id}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  listContacts: () => request<Contact[]>('/api/contacts'),
  updateContact: (id: number, input: UpdateContactInput) =>
    request<Contact>(`/api/contacts/${id}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),

  listMeters: (filters?: { includeInactive?: boolean }) => {
    const qs = filters?.includeInactive ? '?includeInactive=true' : '';
    return request<MeterDetail[]>(`/api/meters${qs}`);
  },
  getMeter: (id: number) => request<MeterWithReadings>(`/api/meters/${id}`),
  createMeterReading: (meterId: number, input: CreateMeterReadingInput) =>
    request<MeterWithReadings>(`/api/meters/${meterId}/readings`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  getAiVisionConfig: () => request<AiVisionConfigStatus>('/api/settings/ai-vision'),
  extractMeterReadingsFromPhotos: (input: ExtractMeterReadingsInput) =>
    request<ExtractMeterReadingsResult>(
      '/api/meters/extract-from-photos',
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
      { timeoutMs: 90_000 }
    ),
  createMeterReadingsBatch: (input: BatchCreateMeterReadingsInput) =>
    request<BatchCreateMeterReadingsResult>(
      '/api/meters/readings/batch',
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
      { timeoutMs: 60_000 }
    ),

  listCostCategories: () => request<CostCategory[]>('/api/cost-categories'),
  listExpenses: (filters?: { year?: number | 'all' }) => {
    const params = new URLSearchParams();
    if (filters?.year !== undefined) params.set('year', String(filters.year));
    const qs = params.toString();
    return request<ExpenseListResponse>(`/api/expenses${qs ? `?${qs}` : ''}`);
  },
  createExpense: (input: CreateExpenseInput) =>
    request<ExpenseDetail>('/api/expenses', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  extractExpenseFromDocument: (input: ExtractExpenseDocumentInput) =>
    request<ExpenseDocumentExtractionResult>(
      '/api/expenses/extract-from-document',
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
      { timeoutMs: 30_000 }
    ),

  listDocuments: (filters?: {
    category?: DocumentCategory;
    expenseId?: number;
    meterReadingId?: number;
    maintenanceTicketId?: number;
  }) => {
    const params = new URLSearchParams();
    if (filters?.category) params.set('category', filters.category);
    if (filters?.expenseId !== undefined) params.set('expenseId', String(filters.expenseId));
    if (filters?.meterReadingId !== undefined) {
      params.set('meterReadingId', String(filters.meterReadingId));
    }
    if (filters?.maintenanceTicketId !== undefined) {
      params.set('maintenanceTicketId', String(filters.maintenanceTicketId));
    }
    const qs = params.toString();
    return request<DocumentDetail[]>(`/api/documents${qs ? `?${qs}` : ''}`);
  },
  uploadDocument: (input: UploadDocumentInput) =>
    request<DocumentDetail>(
      '/api/documents',
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
      { timeoutMs: 45_000 }
    ),
  deleteDocument: (id: number) =>
    request<void>(`/api/documents/${id}`, { method: 'DELETE' }),
  fetchDocumentBlobUrl: async (documentId: number): Promise<string> => {
    const baseUrl = await storage.getServerUrl();
    const token = await storage.getAuthToken();
    const url = buildApiUrl(baseUrl, `/api/documents/${documentId}/file`);
    const headers: Record<string, string> = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    const res = await fetch(url, { headers });
    if (!res.ok) {
      throw new ApiError(res.status, 'Datei konnte nicht geladen werden.');
    }
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  },

  listMaintenanceTickets: (filters?: { onlyOpen?: boolean }) => {
    const qs = filters?.onlyOpen ? '?onlyOpen=true' : '';
    return request<MaintenanceTicketDetail[]>(`/api/maintenance-tickets${qs}`);
  },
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

  getCalendarTimeline: (filters?: { status?: CalendarEventStatus; fromDate?: string; toDate?: string }) => {
    const params = new URLSearchParams();
    if (filters?.status) params.set('status', filters.status);
    if (filters?.fromDate) params.set('fromDate', filters.fromDate);
    if (filters?.toDate) params.set('toDate', filters.toDate);
    const qs = params.toString();
    return request<CalendarTimelineItem[]>(`/api/calendar-events/timeline${qs ? `?${qs}` : ''}`);
  },
  createCalendarEvent: (input: CreateCalendarEventInput) =>
    request<CalendarEventDetail>('/api/calendar-events', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  completeCalendarEvent: (id: number) =>
    request<CalendarEventDetail>(`/api/calendar-events/${id}/complete`, {
      method: 'POST',
    }),
};
