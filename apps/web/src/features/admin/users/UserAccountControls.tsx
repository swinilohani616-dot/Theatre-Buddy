import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  USER_ROLES,
  type AdminUserDetail,
  type UpdateAdminUserRequest,
  type UserRole,
} from '@theatre-buddy/contracts';
import { useState } from 'react';
import { InlineAlert } from '../../../design-system/InlineAlert';
import { useSession } from '../../../auth/session';
import { peopleKeys, ROLE_LABELS, updateUser } from './api';
import { ConfirmButton } from './ConfirmButton';
import { errorMessage, SelectField } from './PeopleUi';

/**
 * Role and suspension controls. The API enforces the safety rules (no self-demotion, never
 * the last platform admin); the page explains them up front for one's own account.
 */
export function UserAccountControls({ user }: { user: AdminUserDetail }) {
  const queryClient = useQueryClient();
  const { user: me } = useSession();
  const isSelf = me?.id === user.id;
  const [role, setRole] = useState<UserRole>(user.role);
  const [done, setDone] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (change: UpdateAdminUserRequest) => updateUser(user.id, change),
    onSuccess: (updated, change) => {
      queryClient.setQueryData(peopleKeys.user(user.id), updated);
      void queryClient.invalidateQueries({ queryKey: peopleKeys.usersAll });
      setDone(
        change.status === 'SUSPENDED'
          ? `${updated.fullName} is suspended and has been signed out everywhere.`
          : change.status === 'ACTIVE'
            ? `${updated.fullName} can sign in again.`
            : `${updated.fullName} is now ${ROLE_LABELS[updated.role].toLowerCase()}.`,
      );
    },
    onMutate: () => setDone(null),
  });

  return (
    <section aria-labelledby="account-heading" className="rounded-lg bg-house-900 p-5">
      <h2 id="account-heading" className="font-display text-xl font-bold">
        Account
      </h2>
      {isSelf && (
        <p className="mt-2 text-sm text-projector-muted">
          This is your account. Another platform admin has to change your role or suspend you.
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <SelectField
          label="Role"
          value={role}
          disabled={isSelf || mutation.isPending}
          onChange={(e) => setRole(e.target.value as UserRole)}
        >
          {USER_ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </SelectField>
        <ConfirmButton
          label="Change role"
          question={`Make ${user.fullName} ${ROLE_LABELS[role].toLowerCase()}?`}
          confirmLabel="Change role"
          disabled={isSelf || role === user.role}
          busy={mutation.isPending}
          onConfirm={() => mutation.mutate({ role })}
        />
      </div>
      <div className="mt-4 border-t border-house-800 pt-4">
        {user.status === 'ACTIVE' ? (
          <ConfirmButton
            label="Suspend account"
            question="They will be signed out everywhere and cannot sign in. Suspend?"
            confirmLabel="Suspend"
            disabled={isSelf}
            busy={mutation.isPending}
            onConfirm={() => mutation.mutate({ status: 'SUSPENDED' })}
          />
        ) : (
          <ConfirmButton
            label="Reactivate account"
            question="They will be able to sign in again. Reactivate?"
            confirmLabel="Reactivate"
            variant="primary"
            busy={mutation.isPending}
            onConfirm={() => mutation.mutate({ status: 'ACTIVE' })}
          />
        )}
      </div>
      <div className="mt-4 empty:hidden">
        {mutation.isError && (
          <InlineAlert tone="danger" title="That change was not made">
            {errorMessage(mutation.error)}
          </InlineAlert>
        )}
        {done && <InlineAlert tone="success" title={done} />}
      </div>
    </section>
  );
}
