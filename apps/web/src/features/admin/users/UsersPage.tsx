import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { USER_ROLES, USER_STATUSES, type AdminUserListItem } from '@theatre-buddy/contracts';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button } from '../../../design-system/Button';
import { Skeleton } from '../../../design-system/Skeleton';
import { EmptyState, QueryError } from '../../../design-system/States';
import { TextField } from '../../../design-system/TextField';
import { fetchUsers, peopleKeys, ROLE_LABELS, type UserFilters } from './api';
import { Badge, DataTable, formatInstant, headCell, Pager, SelectField } from './PeopleUi';
import { usePagedCursor } from './usePagedCursor';

/** Reads the filters from the URL, ignoring values the API would reject. */
export function filtersFromParams(params: URLSearchParams): UserFilters {
  const role = params.get('role');
  const status = params.get('status');
  return {
    q: params.get('q')?.trim() || undefined,
    role: USER_ROLES.find((r) => r === role),
    status: USER_STATUSES.find((s) => s === status),
  };
}

export function RoleBadge({ role }: { role: AdminUserListItem['role'] }) {
  return <Badge tone={role === 'PLATFORM_ADMIN' ? 'accent' : 'neutral'}>{ROLE_LABELS[role]}</Badge>;
}

export function StatusBadge({ status }: { status: AdminUserListItem['status'] }) {
  return status === 'ACTIVE' ? (
    <Badge tone="good">Active</Badge>
  ) : (
    <Badge tone="bad">Suspended</Badge>
  );
}

function FilterForm({ filters }: { filters: UserFilters }) {
  const [, setParams] = useSearchParams();
  const [q, setQ] = useState(filters.q ?? '');
  const update = (next: UserFilters) =>
    setParams(Object.fromEntries(Object.entries(next).filter(([, v]) => v)));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    update({ ...filters, q: q.trim() || undefined });
  };
  return (
    <form
      role="search"
      aria-label="Find users"
      onSubmit={submit}
      className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end"
    >
      <TextField
        label="Name or email"
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="e.g. asha@"
      />
      <SelectField
        label="Role"
        value={filters.role ?? ''}
        onChange={(e) => update({ ...filters, role: USER_ROLES.find((r) => r === e.target.value) })}
      >
        <option value="">All roles</option>
        {USER_ROLES.map((role) => (
          <option key={role} value={role}>
            {ROLE_LABELS[role]}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="Status"
        value={filters.status ?? ''}
        onChange={(e) =>
          update({ ...filters, status: USER_STATUSES.find((s) => s === e.target.value) })
        }
      >
        <option value="">Any status</option>
        <option value="ACTIVE">Active</option>
        <option value="SUSPENDED">Suspended</option>
      </SelectField>
      <Button type="submit">Search</Button>
    </form>
  );
}

function UsersTable({ users }: { users: AdminUserListItem[] }) {
  return (
    <DataTable caption="Users">
      <thead>
        <tr>
          <th scope="col" className={headCell}>
            User
          </th>
          <th scope="col" className={headCell}>
            Role
          </th>
          <th scope="col" className={headCell}>
            Status
          </th>
          <th scope="col" className={`${headCell} text-right`}>
            Theatres
          </th>
          <th scope="col" className={headCell}>
            Last sign-in
          </th>
          <th scope="col" className={headCell}>
            Joined
          </th>
        </tr>
      </thead>
      <tbody>
        {users.map((user) => (
          <tr key={user.id} className="hover:bg-house-900">
            <td>
              <Link
                to={`/admin/users/${user.id}`}
                className="font-semibold text-projector underline-offset-2 hover:underline"
              >
                {user.fullName}
              </Link>
              <span className="block text-projector-muted">{user.email}</span>
            </td>
            <td>
              <RoleBadge role={user.role} />
            </td>
            <td>
              <StatusBadge status={user.status} />
            </td>
            <td className="tabular text-right">{user.staffRoleCount || '—'}</td>
            <td className="text-projector-muted">{formatInstant(user.lastLoginAt)}</td>
            <td className="text-projector-muted">{formatInstant(user.createdAt)}</td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

/** `/admin/users`: search, filter and page through every account. */
export function UsersPage() {
  const [params] = useSearchParams();
  const filters = filtersFromParams(params);
  const paging = usePagedCursor(JSON.stringify(filters));
  const users = useQuery({
    queryKey: peopleKeys.users(filters, paging.cursor),
    queryFn: ({ signal }) => fetchUsers(filters, paging.cursor, { signal }),
    placeholderData: keepPreviousData,
  });

  return (
    <section className="flex flex-col gap-6">
      <title>Users – Admin – Theatre Buddy</title>
      <header>
        <h1 className="font-display text-3xl font-bold">Users</h1>
        <p className="mt-1 text-projector-muted">
          Find an account to change its role, suspend it or assign it to a theatre.
        </p>
      </header>
      {/* Remounting on URL change keeps the search box in step with back/forward navigation. */}
      <FilterForm key={params.toString()} filters={filters} />
      <div aria-live="polite" aria-busy={users.isFetching}>
        {users.isPending ? (
          <div aria-label="Loading users" className="flex flex-col gap-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : users.isError ? (
          <QueryError error={users.error} onRetry={() => void users.refetch()} />
        ) : users.data.items.length === 0 ? (
          <EmptyState title="No users match">
            <p>Try another name or email, or clear the filters.</p>
          </EmptyState>
        ) : (
          <>
            <UsersTable users={users.data.items} />
            <Pager
              hasPrevious={paging.hasPrevious}
              hasNext={users.data.nextCursor !== null}
              onPrevious={paging.previous}
              onNext={() => users.data.nextCursor && paging.next(users.data.nextCursor)}
              busy={users.isFetching}
            />
          </>
        )}
      </div>
    </section>
  );
}
