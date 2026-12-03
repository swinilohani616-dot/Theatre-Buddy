import { loginSchema } from '@theatre-buddy/contracts';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { login } from '../api/auth';
import { Button } from '../design-system/Button';
import { InlineAlert } from '../design-system/InlineAlert';
import { TextField } from '../design-system/TextField';
import { AuthLayout, safeNextPath } from './AuthLayout';
import { serverErrors, zodFieldErrors, type FieldErrors } from './form-errors';

export function LoginPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNextPath(params.get('next'));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = loginSchema.safeParse({
      email: form.get('email'),
      password: form.get('password'),
    });
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      setFormError(null);
      return;
    }
    setSubmitting(true);
    setErrors({});
    setFormError(null);
    try {
      await login(parsed.data);
      await navigate(next, { replace: true });
    } catch (error) {
      const { fields, message } = serverErrors(error);
      setErrors(fields);
      setFormError(message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout title="Sign in" intro="Sign in to book seats and see your tickets.">
      <form onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-5">
        {formError && <InlineAlert tone="danger" title={formError} />}
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          error={errors.email}
          required
        />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          error={errors.password}
          required
        />
        <Button type="submit" disabled={submitting}>
          {submitting ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
      <p className="mt-6 text-sm text-projector-muted">
        New to Theatre Buddy?{' '}
        <Link
          to={`/register${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`}
          className="text-aisle underline"
        >
          Create an account
        </Link>
      </p>
    </AuthLayout>
  );
}
