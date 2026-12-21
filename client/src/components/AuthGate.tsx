import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Lock, RefreshCw } from 'lucide-react';
import { api, ApiError } from '../lib/api';

export function AuthGate({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [password, setPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const {
    data: authStatus,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['auth-status'],
    queryFn: api.getAuthStatus,
    retry: false,
  });

  useEffect(() => {
    const onUnauthorized = () => {
      queryClient.invalidateQueries({ queryKey: ['auth-status'] });
    };
    window.addEventListener('hv:unauthorized', onUnauthorized);
    return () => window.removeEventListener('hv:unauthorized', onUnauthorized);
  }, [queryClient]);

  const loginMutation = useMutation({
    mutationFn: (pw: string) => api.login(pw),
    onSuccess: async () => {
      setPassword('');
      setErrorMessage(null);
      await queryClient.invalidateQueries();
    },
    onError: (err) => {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Anmeldung fehlgeschlagen.'
      );
    },
  });

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50 text-sm text-slate-500">
        Lade Anwendung…
      </div>
    );
  }

  if (isError || !authStatus) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50 px-4">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-slate-900">
                Verbindung zum Server fehlgeschlagen
              </h1>
              <p className="text-xs text-slate-500">
                {error instanceof ApiError
                  ? error.message
                  : 'Der Anmeldestatus konnte nicht geprüft werden. Bitte prüfen Sie, ob der Server erreichbar ist.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isFetching}
            onClick={() => {
              void refetch();
            }}
            className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
            {isFetching ? 'Wird geprüft…' : 'Erneut versuchen'}
          </button>
        </div>
      </div>
    );
  }

  if (authStatus?.enabled && !authStatus.authenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50 px-4">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-700 text-white">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-slate-900">
                Hausverwaltung – Zugangsschutz
              </h1>
              <p className="text-xs text-slate-500">
                Bitte geben Sie das lokale Zugangspasswort ein.
              </p>
            </div>
          </div>

          <form
            className="mt-6 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!password) return;
              loginMutation.mutate(password);
            }}
          >
            <div>
              <label
                htmlFor="hv-login-password"
                className="block text-sm font-medium text-slate-700"
              >
                Passwort
              </label>
              <input
                id="hv-login-password"
                name="password"
                type="password"
                autoComplete="current-password"
                autoFocus
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                placeholder="Passwort eingeben"
              />
            </div>

            {errorMessage && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {errorMessage}
              </div>
            )}

            <button
              type="submit"
              disabled={loginMutation.isPending || !password}
              className="w-full rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {loginMutation.isPending ? 'Wird geprüft…' : 'Anmelden'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
