import { useState, type ReactNode, type SelectHTMLAttributes } from 'react';
import { fieldId } from './validation';

/**
 * Compact labelled inputs for the layout editor. Each input's id comes from its spec path
 * (`fieldId`), so the validation report can move focus to the field it is talking about,
 * and its error is wired up with `aria-invalid` / `aria-describedby`.
 */

const inputClass = (error: string | undefined) =>
  `w-full rounded-md border bg-house-800 px-2.5 py-1.5 text-sm text-projector ${
    error ? 'border-danger' : 'border-house-600'
  }`;

function FieldShell({
  id,
  label,
  error,
  hint,
  children,
  className = '',
}: {
  id: string;
  label: string;
  error: string | undefined;
  hint?: string | undefined;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex min-w-0 flex-col gap-1 ${className}`}>
      <label htmlFor={id} className="text-xs font-medium text-projector-muted">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-xs text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-projector-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

const describedBy = (id: string, error: string | undefined, hint: string | undefined) =>
  error ? `${id}-error` : hint ? `${id}-hint` : undefined;

const format = (value: number) => (Number.isFinite(value) ? String(value) : '');
const parse = (text: string) => (text.trim() === '' ? Number.NaN : Number(text));

interface NumberFieldProps {
  path: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
  error?: string | undefined;
  hint?: string | undefined;
  step?: number;
  min?: number;
  max?: number;
  className?: string;
  disabled?: boolean;
}

/**
 * A number input that keeps what the user typed ("1." or "") while reporting the parsed
 * value (NaN when not a number, which validation reports as "Enter a number").
 */
export function NumberField({
  path,
  label,
  value,
  onChange,
  error,
  hint,
  step = 0.05,
  min,
  max,
  className,
  disabled,
}: NumberFieldProps) {
  const id = fieldId(path);
  const [text, setText] = useState(format(value));
  const [shown, setShown] = useState(value);
  // The value changed from outside (generator, loading a version): show it.
  if (!Object.is(value, shown)) {
    setShown(value);
    if (!Object.is(parse(text), value)) setText(format(value));
  }
  return (
    <FieldShell id={id} label={label} error={error} hint={hint} className={className}>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        step={step}
        min={min}
        max={max}
        disabled={disabled}
        value={text}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, error, hint)}
        onChange={(event) => {
          setText(event.target.value);
          const next = parse(event.target.value);
          setShown(next);
          onChange(next);
        }}
        className={inputClass(error)}
      />
    </FieldShell>
  );
}

interface TextInputProps {
  path: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
  hint?: string | undefined;
  className?: string;
  placeholder?: string;
  uppercase?: boolean;
}

export function TextInput({
  path,
  label,
  value,
  onChange,
  error,
  hint,
  className,
  placeholder,
  uppercase,
}: TextInputProps) {
  const id = fieldId(path);
  return (
    <FieldShell id={id} label={label} error={error} hint={hint} className={className}>
      <input
        id={id}
        value={value}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, error, hint)}
        onChange={(event) =>
          onChange(uppercase ? event.target.value.toUpperCase() : event.target.value)
        }
        className={inputClass(error)}
      />
    </FieldShell>
  );
}

interface SelectFieldProps extends Omit<
  SelectHTMLAttributes<HTMLSelectElement>,
  'id' | 'onChange' | 'value'
> {
  path: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  error?: string | undefined;
}

export function SelectField({
  path,
  label,
  value,
  onChange,
  options,
  error,
  className,
  ...props
}: SelectFieldProps) {
  const id = fieldId(path);
  return (
    <FieldShell id={id} label={label} error={error} className={className}>
      <select
        id={id}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, error, undefined)}
        onChange={(event) => onChange(event.target.value)}
        className={inputClass(error)}
        {...props}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </FieldShell>
  );
}
