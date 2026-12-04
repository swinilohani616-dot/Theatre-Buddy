import { updateProfileSchema } from '@theatre-buddy/contracts';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { logout, updateProfile } from '../api/auth';
import { Button } from '../design-system/Button';
import { InlineAlert } from '../design-system/InlineAlert';
import { TextField } from '../design-system/TextField';
import { formText, serverErrors, zodFieldErrors, type FieldErrors } from './form-errors';
import { useSession } from './session';

export function AccountPage() {
  const { user } = useSession();
  const navigate = useNavigate();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  if (!user) return null; // RequireAuth guarantees a user

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const phone = formText(form, 'phone');
    const parsed = updateProfileSchema.safeParse({
      fullName: form.get('fullName'),
      phone: phone || null,
    });
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    setSaving(true);
    setErrors({});
    setMessage(null);
    try {
      await updateProfile(parsed.data);
      setMessage({ tone: 'success', text: 'Profile saved' });
    } catch (error) {
      const result = serverErrors(error);
      setErrors(result.fields);
      if (result.message) setMessage({ tone: 'danger', text: result.message });
    } finally {
      setSaving(false);
    }
  }

  async function onSignOut() {
    await logout().catch(() => undefined);
    await navigate('/', { replace: true });
  }

  return (
    <section className="mx-auto w-full max-w-xl px-6 py-12">
      <title>Your account – Theatre Buddy</title>
      <h1 className="font-display text-5xl font-light tracking-[-0.015em]">Your account</h1>
      <p className="mt-2 text-projector-muted">Signed in as {user.email}</p>

      <form onSubmit={(e) => void onSubmit(e)} noValidate className="mt-8 flex flex-col gap-5">
        {message && <InlineAlert tone={message.tone} title={message.text} />}
        <TextField
          label="Full name"
          name="fullName"
          defaultValue={user.fullName}
          autoComplete="name"
          error={errors.fullName}
        />
        <TextField
          label="Phone"
          name="phone"
          type="tel"
          defaultValue={user.phone ?? ''}
          autoComplete="tel"
          hint="International format, for example +919800000000. Leave empty to remove."
          error={errors.phone}
        />
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving…' : 'Save changes'}
          </Button>
          <Button variant="secondary" onClick={() => void onSignOut()}>
            Sign out
          </Button>
        </div>
      </form>

      <h2 className="mt-12 font-display text-2xl font-light">Your bookings</h2>
      <p className="mt-2 text-sm text-projector-muted">
        Your tickets, payments and cancellations are in{' '}
        <Link to="/bookings" className="underline">
          My bookings
        </Link>
        .
      </p>
    </section>
  );
}
