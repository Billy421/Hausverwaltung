import { useEffect, useState } from 'react';
import { formatCentsInput, parseEuroToCents } from '@hausverwaltung/shared';

interface EuroInputProps {
  id?: string;
  valueCents: number;
  onChangeCents: (cents: number) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
}

export function EuroInput({
  id,
  valueCents,
  onChangeCents,
  placeholder = '0,00',
  required = false,
  disabled = false,
  className,
}: EuroInputProps) {
  const [text, setText] = useState(() => formatCentsInput(valueCents));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setText(formatCentsInput(valueCents));
    }
  }, [valueCents, focused]);

  return (
    <div className="relative">
      <input
        id={id}
        type="text"
        inputMode="decimal"
        value={text}
        disabled={disabled}
        required={required}
        placeholder={placeholder}
        onFocus={() => setFocused(true)}
        onChange={(e) => {
          const val = e.target.value;
          setText(val);
          const parsed = parseEuroToCents(val);
          if (parsed !== null) {
            onChangeCents(parsed);
          } else if (val.trim() === '') {
            onChangeCents(0);
          }
        }}
        onBlur={() => {
          setFocused(false);
          const parsed = parseEuroToCents(text);
          if (parsed !== null) {
            onChangeCents(parsed);
            setText(formatCentsInput(parsed));
          } else {
            setText(formatCentsInput(valueCents));
          }
        }}
        className={`w-full rounded-lg border py-2 pl-3 pr-8 text-right text-sm tabular-nums text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 disabled:bg-slate-100 ${className ?? 'border-slate-300 bg-white'}`}
      />
      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-slate-400">
        €
      </span>
    </div>
  );
}
