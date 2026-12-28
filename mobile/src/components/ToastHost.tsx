import { X } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function ToastHost() {
  const { toasts, dismissToast } = useApp();
  if (toasts.length === 0) return null;

  const styles = {
    success: 'border-emerald-300 bg-emerald-50 text-emerald-900',
    info: 'border-slate-300 bg-white text-slate-900',
    warning: 'border-amber-300 bg-amber-50 text-amber-900',
    error: 'border-rose-300 bg-rose-50 text-rose-900',
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2 px-4">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className={`pointer-events-auto flex w-full max-w-md items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg ${styles[toast.kind]}`}
        >
          <span>{toast.text}</span>
          <button
            type="button"
            aria-label="Meldung schließen"
            onClick={() => dismissToast(toast.id)}
            className="shrink-0 rounded-full p-1 opacity-70 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
