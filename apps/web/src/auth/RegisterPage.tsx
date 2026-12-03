import { PASSWORD_MIN_LENGTH, registerSchema } from '@theatre-buddy/contracts';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { register } from '../api/auth';
import { Button } from '../design-system/Button';
import { InlineAlert } from '../design-system/InlineAlert';
import { TextField } from '../design-system/TextField';
import { AuthLayout, safeNextPath } from './AuthLayout';
import { formText, serverErrors, zodFieldErrors, type FieldErrors } from './form-errors';

export function RegisterPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNextPath(params.get('next'));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const phone = formText(form, 'phone');
    const parsed = registerSchema.safeParse({
      fullName: form.get('fullName'),
      email: form.get('email'),
      password: form.get('password'),
      ...(phone && { phone }),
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
      await register(parsed.data);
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
    <AuthLayout
      title="Create your account"
      intro="Book seats, keep your tickets in one place, and bring your group along."
    >
      <form onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-5">
        {formError && <InlineAlert tone="danger" title={formError} />}
        <TextField
          label="Full name"
          name="fullName"
          autoComplete="name"
          error={errors.fullName}
          required
        />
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
          autoComplete="new-password"
          hint={`At least ${PASSWORD_MIN_LENGTH} characters. A short phrase works well.`}
          error={errors.password}
          required
        />
        <TextField
          label="Phone (optional)"
          name="phone"
          type="tel"
          autoComplete="tel"
          hint="International format, for example +919800000000"
          error={errors.phone}
        />
        <Button type="submit" disabled={submitting}>
          {submitting ? 'Creating account…' : 'Create account'}
        </Button>
      </form>
      <p className="mt-6 text-sm text-projector-muted">
        Already have an account?{' '}
        <Link
          to={`/login${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`}
          className="text-aisle underline"
        >
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
}
