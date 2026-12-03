import { useQuery } from '@tanstack/react-query';
import { formatMoney, type AdminUserDetail } from '@theatre-buddy/contracts';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError } from '../../../api/client';
import { ButtonLink } from '../../../design-system/Button';
import { Skeleton } from '../../../design-system/Skeleton';
import { EmptyState, QueryError } from '../../../design-system/States';
import { formatDateTime } from '../../../lib/format';
import { fetchUser, peopleKeys } from './api';
import { DataTable, formatInstant, headCell } from './PeopleUi';
import { UserAccountControls } from './UserAccountControls';
import { UserStaffRoles } from './UserStaffRoles';
import { RoleBadge, StatusBadge } from './UsersPage';

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-projector-muted">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Profile({ user }: { user: AdminUserDetail }) {
  return (
    <dl className="grid gap-4 rounded-lg bg-house-900 p-5 sm:grid-cols-3">
      <Fact label="Phone">{user.phone ?? '—'}</Fact>
      <Fact label="Joined">{formatInstant(user.createdAt)}</Fact>
      <Fact label="Last sign-in">{formatInstant(user.lastLoginAt)}</Fact>
      <Fact label="Email verified">{user.emailVerifiedAt ? 'Yes' : 'No'}</Fact>
      <Fact label="Signed-in devices">{user.activeSessionCount}</Fact>
      <Fact label="Sign-in lock">
        {user.lockedUntil ? `Locked until ${formatInstant(user.lockedUntil)}` : 'Not locked'}
      </Fact>
    </dl>
  );
}

function RecentBookings({ user }: { user: AdminUserDetail }) {
  const { total, confirmed, recent } = user.bookings;
  return (
    <section aria-labelledby="bookings-heading" className="flex flex-col gap-3">
      <h2 id="bookings-heading" className="font-display text-xl font-bold">
        Bookings
      </h2>
      <p className="text-sm text-projector-muted">
        {total === 0
          ? 'No bookings yet.'
          : `${total} booking${total === 1 ? '' : 's'}, ${confirmed} confirmed. Latest ${recent.length}:`}
      </p>
      {recent.length > 0 && (
        <DataTable caption="Latest bookings">
          <thead>
            <tr>
              <th scope="col" className={headCell}>
                Reference
              </th>
              <th scope="col" className={headCell}>
                Show
              </th>
              <th scope="col" className={headCell}>
                Status
              </th>
              <th scope="col" className={`${headCell} text-right`}>
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {recent.map((b) => (
              <tr key={b.bookingId}>
                <td>
                  <Link
                    to={`/admin/bookings/${b.bookingId}`}
                    className="font-mono underline-offset-2 hover:underline"
                  >
                    {b.bookingRef}
                  </Link>
                </td>
                <td>
                  {b.eventTitle}
                  <span className="block text-projector-muted">
                    {b.venueName} · {formatDateTime(b.startsAt, b.timezone)}
                  </span>
                </td>
                <td>{b.status.replace(/_/g, ' ').toLowerCase()}</td>
                <td className="tabular text-right">{formatMoney(b.total)}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
    </section>
  );
}

function SignIns({ user }: { user: AdminUserDetail }) {
  return (
    <section aria-labelledby="signins-heading" className="flex flex-col gap-3">
      <h2 id="signins-heading" className="font-display text-xl font-bold">
        Recent sign-ins
      </h2>
      {user.signIns.length === 0 ? (
        <p className="text-sm text-projector-muted">No sign-ins recorded.</p>
      ) : (
        <DataTable caption="Recent sign-ins">
          <thead>
            <tr>
              <th scope="col" className={headCell}>
                Signed in
              </th>
              <th scope="col" className={headCell}>
                Last active
              </th>
              <th scope="col" className={headCell}>
                Device
              </th>
              <th scope="col" className={headCell}>
                Session
              </th>
            </tr>
          </thead>
          <tbody>
            {user.signIns.map((s) => (
              <tr key={s.signedInAt}>
                <td>{formatInstant(s.signedInAt)}</td>
                <td>{formatInstant(s.lastActiveAt)}</td>
                <td className="max-w-xs truncate text-projector-muted" title={s.userAgent ?? ''}>
                  {s.userAgent ?? 'Unknown'}
                  {s.ip && <span className="block">{s.ip}</span>}
                </td>
                <td>
                  {s.active
                    ? 'Active'
                    : s.revokeReason
                      ? `Ended (${s.revokeReason.replace(/_/g, ' ').toLowerCase()})`
                      : 'Ended'}
                </td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
    </section>
  );
}

/** `/admin/users/:userId`: one account, with role, suspension and staff controls. */
export function UserDetailPage() {
  const { userId = '' } = useParams();
  const user = useQuery({
    queryKey: peopleKeys.user(userId),
    queryFn: ({ signal }) => fetchUser(userId, { signal }),
  });

  if (user.isPending) {
    return (
      <div aria-label="Loading user" className="flex flex-col gap-4">
        <Skeleton className="h-10 w-1/2" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }
  if (user.isError) {
    if (user.error instanceof ApiError && user.error.code === 'NOT_FOUND') {
      return (
        <EmptyState title="This user does not exist">
          <ButtonLink to="/admin/users" variant="secondary" className="mt-4">
            Back to users
          </ButtonLink>
        </EmptyState>
      );
    }
    return <QueryError error={user.error} onRetry={() => void user.refetch()} />;
  }

  const data = user.data;
  return (
    <article className="flex flex-col gap-6">
      <title>{`${data.fullName} – Users – Admin – Theatre Buddy`}</title>
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link to="/admin/users" className="text-projector-muted hover:text-projector">
          ← Users
        </Link>
      </nav>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold">{data.fullName}</h1>
          <p className="text-projector-muted">{data.email}</p>
          <p className="mt-2 flex gap-2">
            <RoleBadge role={data.role} />
            <StatusBadge status={data.status} />
          </p>
        </div>
        <ButtonLink variant="secondary" to={`/admin/audit?entityType=user&entityId=${data.id}`}>
          Audit history
        </ButtonLink>
      </header>
      <Profile user={data} />
      <div className="grid gap-6 lg:grid-cols-2">
        <UserAccountControls user={data} />
        <UserStaffRoles user={data} />
      </div>
      <RecentBookings user={data} />
      <SignIns user={data} />
    </article>
  );
}
