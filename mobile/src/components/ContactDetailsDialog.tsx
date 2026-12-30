import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { AlertCircle, X } from 'lucide-react';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_ERROR_MSG =
  'Bitte geben Sie eine gültige E-Mail-Adresse ein (z. B. name@beispiel.de).';

export interface ContactDetailsValues {
  phone: string | null;
  mobile: string | null;
  email: string | null;
}

export interface ContactDetailsDialogProps {
  entityLabel: string;
  displayName: string;
  initialPhone: string | null;
  initialMobile: string | null;
  initialEmail: string | null;
  isOnline: boolean;
  saving: boolean;
  onClose: () => void;
  onSave: (values: ContactDetailsValues) => Promise<void> | void;
}

function validateEmail(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return EMAIL_REGEX.test(trimmed) ? '' : EMAIL_ERROR_MSG;
}

export function ContactDetailsDialog({
  entityLabel,
  displayName,
  initialPhone,
  initialMobile,
  initialEmail,
  isOnline,
  saving,
  onClose,
  onSave,
}: ContactDetailsDialogProps) {
  const titleId = useId();
  const mobileId = useId();
  const phoneId = useId();
  const emailId = useId();
  const emailHintId = useId();
  const emailErrorId = useId();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const savingRef = useRef(saving);
  const onCloseRef = useRef(onClose);

  const [mobile, setMobile] = useState(initialMobile ?? '');
  const [phone, setPhone] = useState(initialPhone ?? '');
  const [email, setEmail] = useState(initialEmail ?? '');
  const [emailTouched, setEmailTouched] = useState(false);
  const [emailError, setEmailError] = useState('');

  useEffect(() => {
    savingRef.current = saving;
  }, [saving]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (typeof dialog.showModal === 'function') {
      if (dialog.isConnected && !dialog.open) {
        try {
          dialog.showModal();
        } catch {
          dialog.setAttribute('open', '');
        }
      }
    } else if (!dialog.open) {
      dialog.setAttribute('open', '');
    }

    const handleCancel = (e: Event) => {
      if (savingRef.current) {
        e.preventDefault();
      }
    };

    const handleClose = () => {
      if (dialog.open) return;
      dialog.returnValue = '';
      if (!savingRef.current) {
        onCloseRef.current();
      }
    };

    dialog.addEventListener('cancel', handleCancel);
    dialog.addEventListener('close', handleClose);

    // Light-dismiss fallback for browsers without HTMLDialogElement closedBy support
    let cleanupFallback: (() => void) | null = null;
    if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
      const isOutside = (e: PointerEvent) => {
        const rect = dialog.getBoundingClientRect();
        return (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        );
      };
      let pressedOutside = false;
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e) && !savingRef.current) {
          if (typeof dialog.close === 'function') {
            dialog.close();
          } else {
            onCloseRef.current();
          }
        }
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      cleanupFallback = () => {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('cancel', handleCancel);
      dialog.removeEventListener('close', handleClose);
      cleanupFallback?.();
    };
  }, []);

  const handleRequestClose = () => {
    if (saving) return;
    const dialog = dialogRef.current;
    if (dialog && dialog.open && typeof dialog.close === 'function') {
      dialog.close();
    } else {
      onClose();
    }
  };

  const applyEmailValidity = (value: string) => {
    const err = validateEmail(value);
    setEmailError(err);
    emailInputRef.current?.setCustomValidity(err);
    return err;
  };

  const handleEmailChange = (next: string) => {
    setEmail(next);
    if (emailError && !validateEmail(next)) {
      setEmailError('');
      emailInputRef.current?.setCustomValidity('');
    }
  };

  const handleEmailBlur = () => {
    if (!emailTouched && email === (initialEmail ?? '')) return;
    setEmailTouched(true);
    applyEmailValidity(email);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setEmailTouched(true);
    const err = applyEmailValidity(email);
    if (err) {
      emailInputRef.current?.focus();
      return;
    }

    await onSave({
      mobile: mobile.trim() || null,
      phone: phone.trim() || null,
      email: email.trim() || null,
    });
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="m-0 mt-auto max-h-none w-full max-w-none border-0 bg-transparent p-0 text-slate-900 sm:m-auto sm:w-[calc(100%-2rem)] sm:max-w-lg"
    >
      <div className="safe-bottom max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl">
        <div className="mb-4 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h1 id={titleId} className="text-base font-semibold text-slate-900">
              Kontaktdaten bearbeiten
            </h1>
            <p className="mt-0.5 truncate text-xs text-slate-500">
              {entityLabel} · {displayName}
            </p>
          </div>
          <button
            type="button"
            onClick={handleRequestClose}
            disabled={saving}
            aria-label="Dialog schließen"
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 disabled:opacity-50"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label htmlFor={mobileId} className="mb-1 block text-xs font-medium text-slate-700">
              Mobil
            </label>
            <input
              id={mobileId}
              name="mobile"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              enterKeyHint="next"
              autoFocus
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              placeholder="z. B. 0170 1234567"
              className="hv-input min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />
          </div>

          <div>
            <label htmlFor={phoneId} className="mb-1 block text-xs font-medium text-slate-700">
              Telefon (Festnetz)
            </label>
            <input
              id={phoneId}
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              enterKeyHint="next"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="z. B. 0251 123456"
              className="hv-input min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />
          </div>

          <div>
            <label htmlFor={emailId} className="mb-1 block text-xs font-medium text-slate-700">
              E-Mail-Adresse
            </label>
            <p id={emailHintId} className="mb-1.5 text-[11px] text-slate-500">
              Format: name@beispiel.de (optional – leer lassen zum Entfernen)
            </p>
            <input
              ref={emailInputRef}
              id={emailId}
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="done"
              value={email}
              onChange={(e) => handleEmailChange(e.target.value)}
              onBlur={handleEmailBlur}
              placeholder="z. B. name@beispiel.de"
              aria-invalid={emailError ? 'true' : 'false'}
              aria-describedby={emailError ? `${emailHintId} ${emailErrorId}` : emailHintId}
              className={`hv-input min-h-[48px] w-full rounded-xl border px-3 text-base text-slate-900 focus:outline-none focus:ring-2 ${
                emailError
                  ? 'border-rose-500 bg-rose-50 focus:border-rose-600 focus:ring-rose-500/20'
                  : 'border-slate-300 bg-white focus:border-emerald-600 focus:ring-emerald-600/20'
              }`}
            />
            {emailError && (
              <p
                id={emailErrorId}
                role="alert"
                className="mt-1.5 flex items-start gap-1.5 text-xs font-medium text-rose-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{emailError}</span>
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleRequestClose}
              disabled={saving}
              className="min-h-[48px] rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 disabled:opacity-50"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[48px] rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-60"
            >
              {saving ? 'Wird gespeichert…' : isOnline ? 'Speichern' : 'Offline speichern'}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
