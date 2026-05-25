// Pass-1 signup form. Client Component — owns input state and the
// submit-side-effect. Submits to POST /api/v1/auth/signup; on 2xx redirects
// to the owner dashboard. On error renders the envelope's `error.message`
// (plus, for Validation errors, the Zod issue paths).
//
// Per D10 the form is "just a consumer of the headless module's API." A
// future React Native app or WhatsApp bot will hit the same endpoint with
// the same envelope contract.

'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { BUSINESS_TYPES, type BusinessType } from '@/modules/iams';

interface ZodIssue {
  path: (string | number)[];
  message: string;
}

interface ErrorEnvelope {
  error?: { code: string; message: string; details?: { issues?: ZodIssue[] } };
}

export default function SignupPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [businessType, setBusinessType] = useState<BusinessType>('store');
  const [submitting, setSubmitting] = useState(false);
  const [topError, setTopError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setTopError(null);
    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, name, businessName, businessType }),
      });
      const body = (await res.json().catch(() => ({}))) as ErrorEnvelope;
      if (!res.ok) {
        const message = body.error?.message ?? `Signup failed (${res.status}).`;
        setTopError(message);
        const issues = body.error?.details?.issues;
        if (issues) {
          const fe: Record<string, string> = {};
          for (const issue of issues) {
            const field = String(issue.path[0] ?? '');
            if (field && !fe[field]) fe[field] = issue.message;
          }
          setFieldErrors(fe);
        }
        setSubmitting(false);
        return;
      }
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      setTopError(err instanceof Error ? err.message : 'Network error.');
      setSubmitting(false);
    }
  }

  return (
    <main style={styles.main}>
      <h1 style={styles.h1}>Create your ExSol account</h1>
      <p style={styles.subtitle}>You&apos;ll be the owner of your new shop.</p>

      <form onSubmit={onSubmit} style={styles.form} noValidate>
        <Field label="Your name" error={fieldErrors.name}>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            autoComplete="name"
            style={styles.input}
          />
        </Field>

        <Field label="Email" error={fieldErrors.email}>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
            style={styles.input}
          />
        </Field>

        <Field label="Password" error={fieldErrors.password}>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={8}
            autoComplete="new-password"
            style={styles.input}
          />
        </Field>

        <Field label="Business name" error={fieldErrors.businessName}>
          <input
            type="text"
            value={businessName}
            onChange={(e) => setBusinessName(e.target.value)}
            required
            style={styles.input}
          />
        </Field>

        <Field label="Business type" error={fieldErrors.businessType}>
          <select
            value={businessType}
            onChange={(e) => setBusinessType(e.target.value as BusinessType)}
            style={styles.input}
          >
            {BUSINESS_TYPES.map((bt) => (
              <option key={bt} value={bt}>
                {bt}
              </option>
            ))}
          </select>
        </Field>

        {topError ? (
          <div role="alert" style={styles.error}>
            {topError}
          </div>
        ) : null}

        <button type="submit" disabled={submitting} style={styles.button}>
          {submitting ? 'Creating account…' : 'Create account'}
        </button>
      </form>
    </main>
  );
}

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label style={styles.field}>
      <span style={styles.label}>{label}</span>
      {children}
      {error ? <span style={styles.fieldError}>{error}</span> : null}
    </label>
  );
}

const styles = {
  main: {
    maxWidth: 420,
    margin: '4rem auto',
    padding: '0 1.5rem',
    fontFamily: 'system-ui, sans-serif',
  },
  h1: { fontSize: '1.5rem', margin: 0 },
  subtitle: { color: '#666', marginTop: '0.25rem' },
  form: { display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '2rem' },
  field: { display: 'flex', flexDirection: 'column', gap: '0.25rem' },
  label: { fontSize: '0.875rem', color: '#444' },
  input: {
    padding: '0.5rem 0.75rem',
    border: '1px solid #ccc',
    borderRadius: 4,
    fontSize: '1rem',
  },
  fieldError: { fontSize: '0.75rem', color: '#c00' },
  error: {
    padding: '0.75rem',
    background: '#fee',
    border: '1px solid #f99',
    borderRadius: 4,
    color: '#900',
  },
  button: {
    padding: '0.625rem 1rem',
    background: '#0070f3',
    color: 'white',
    border: 'none',
    borderRadius: 4,
    fontSize: '1rem',
    cursor: 'pointer',
  },
} as const;
