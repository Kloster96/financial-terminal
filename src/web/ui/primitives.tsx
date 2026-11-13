import { useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'danger';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-green text-bg hover:brightness-110',
  secondary: 'border border-line bg-panel-raised text-fg hover:border-muted',
  danger: 'border border-red/60 text-red hover:bg-red/10',
};

/** 44 px minimum height: comfortable touch target on phones (spec §2). */
export function Button({ variant = 'primary', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return (
    <button
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${BUTTON_VARIANTS[variant]} ${className}`}
      {...props}
    />
  );
}

export function TextField({ label, error, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string; hint?: string }) {
  const id = useId();
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm text-muted">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className="min-h-11 rounded-md border border-line bg-bg px-3 text-fg outline-none focus:border-cyan aria-invalid:border-red"
        {...props}
      />
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-xs text-red">
          {error}
        </p>
      )}
    </div>
  );
}

/** A titled panel is exposed as a named region, so screen readers can jump between panels. */
export function Panel({ title, children, className = '' }: { title?: string; children: ReactNode; className?: string }) {
  const headingId = useId();
  return (
    <section aria-labelledby={title ? headingId : undefined} className={`rounded-lg border border-line bg-panel p-5 ${className}`}>
      {title && (
        <h2 id={headingId} className="mb-4 text-xs font-semibold tracking-[0.2em] text-muted uppercase">
          {title}
        </h2>
      )}
      {children}
    </section>
  );
}

export function ErrorMessage({ message }: { message: string | undefined }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-md border border-red/40 bg-red/10 px-3 py-2 text-sm text-red">
      {message}
    </p>
  );
}
