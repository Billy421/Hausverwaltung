import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthGate } from '../src/components/AuthGate';
import { api, ApiError } from '../src/lib/api';

vi.mock('../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/api')>();
  return {
    ...actual,
    api: {
      ...actual.api,
      getAuthStatus: vi.fn(),
      login: vi.fn(),
    },
  };
});

function renderWithQuery(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

describe('AuthGate', () => {
  beforeEach(() => {
    vi.mocked(api.getAuthStatus).mockReset();
    vi.mocked(api.login).mockReset();
  });

  it('renders children when password protection is disabled', async () => {
    vi.mocked(api.getAuthStatus).mockResolvedValue({
      enabled: false,
      authenticated: true,
      updatedAt: null,
    });

    renderWithQuery(
      <AuthGate>
        <div>Geheimer Inhalt</div>
      </AuthGate>
    );

    expect(await screen.findByText('Geheimer Inhalt')).toBeInTheDocument();
  });

  it('stays locked on auth required, shows login error, and unlocks after successful login', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getAuthStatus)
      .mockResolvedValueOnce({ enabled: true, authenticated: false, updatedAt: '2026-12-19T10:00:00Z' })
      .mockResolvedValueOnce({ enabled: true, authenticated: true, updatedAt: '2026-12-19T10:00:00Z' });
    vi.mocked(api.login)
      .mockRejectedValueOnce(new ApiError(401, 'Ungültiges Passwort.'))
      .mockResolvedValueOnce({ enabled: true, authenticated: true });

    renderWithQuery(
      <AuthGate>
        <div>Geheimer Inhalt</div>
      </AuthGate>
    );

    const pwInput = await screen.findByLabelText('Passwort');
    expect(screen.queryByText('Geheimer Inhalt')).not.toBeInTheDocument();

    await user.type(pwInput, 'falsch');
    await user.click(screen.getByRole('button', { name: 'Anmelden' }));
    expect(await screen.findByText('Ungültiges Passwort.')).toBeInTheDocument();

    await user.clear(pwInput);
    await user.type(pwInput, 'richtig');
    await user.click(screen.getByRole('button', { name: 'Anmelden' }));

    await waitFor(() => {
      expect(screen.getByText('Geheimer Inhalt')).toBeInTheDocument();
    });
  });

  it('fails closed when /api/auth/status fails and allows retry', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getAuthStatus)
      .mockRejectedValueOnce(new ApiError(500, 'Server nicht erreichbar'))
      .mockResolvedValueOnce({ enabled: false, authenticated: true, updatedAt: null });

    renderWithQuery(
      <AuthGate>
        <div>Geheimer Inhalt</div>
      </AuthGate>
    );

    expect(await screen.findByText('Verbindung zum Server fehlgeschlagen')).toBeInTheDocument();
    expect(screen.queryByText('Geheimer Inhalt')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByText('Geheimer Inhalt')).toBeInTheDocument();
  });
});
