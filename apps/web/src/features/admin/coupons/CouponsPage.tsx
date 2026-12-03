import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { COUPON_STATUSES, type AdminCoupon } from '@theatre-buddy/contracts';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { Button } from '../../../design-system/Button';
import { InlineAlert } from '../../../design-system/InlineAlert';
import { Skeleton } from '../../../design-system/Skeleton';
import { EmptyState, QueryError } from '../../../design-system/States';
import { TextField } from '../../../design-system/TextField';
import { ConfirmButton } from '../users/ConfirmButton';
import {
  Badge,
  DataTable,
  errorMessage,
  formatInstant,
  headCell,
  Pager,
  SelectField,
} from '../users/PeopleUi';
import { usePagedCursor } from '../users/usePagedCursor';
import { couponKeys, fetchCoupons, updateCoupon, type CouponFilters } from './api';
import { describeDiscount, formatInr } from './coupon-form';
import { CouponForm } from './CouponForm';

function conditions(c: AdminCoupon): string {
  const parts = [
    c.minOrderMinor !== null ? `Orders from ${formatInr(c.minOrderMinor)}` : null,
    c.venue ? `At ${c.venue.name}` : null,
    c.event ? `For ${c.event.title}` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : 'Any order';
}

function validity(c: AdminCoupon): string {
  if (!c.validFrom && !c.validUntil) return 'Always';
  if (!c.validUntil) return `From ${formatInstant(c.validFrom)}`;
  if (!c.validFrom) return `Until ${formatInstant(c.validUntil)}`;
  return `${formatInstant(c.validFrom)} – ${formatInstant(c.validUntil)}`;
}

function usage(c: AdminCoupon): string {
  const used = c.usage.redeemed + c.usage.reserved;
  const total = c.usageLimitTotal === null ? '' : ` of ${c.usageLimitTotal}`;
  const perUser = c.usageLimitPerUser === null ? '' : ` · ${c.usageLimitPerUser} per customer`;
  return `${used}${total}${perUser}`;
}

function CouponRow({ coupon, onEdit }: { coupon: AdminCoupon; onEdit: () => void }) {
  const queryClient = useQueryClient();
  const toggle = useMutation({
    mutationFn: () =>
      updateCoupon(coupon.id, { status: coupon.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: couponKeys.all }),
  });
  return (
    <tr className="align-top hover:bg-house-900">
      <td>
        <span className="font-mono font-semibold">{coupon.code}</span>
        {coupon.description && (
          <span className="block text-projector-muted">{coupon.description}</span>
        )}
      </td>
      <td>{describeDiscount(coupon.discount)}</td>
      <td className="text-projector-muted">{conditions(coupon)}</td>
      <td className="text-projector-muted">{validity(coupon)}</td>
      <td className="tabular">
        {usage(coupon)}
        {coupon.usage.reserved > 0 && (
          <span className="block text-xs text-projector-muted">
            {coupon.usage.reserved} in checkout
          </span>
        )}
      </td>
      <td>
        {coupon.status === 'ACTIVE' ? <Badge tone="good">Active</Badge> : <Badge>Inactive</Badge>}
      </td>
      <td>
        <div className="flex flex-col items-end gap-2">
          <Button variant="secondary" onClick={onEdit} aria-label={`Edit ${coupon.code}`}>
            Edit
          </Button>
          {coupon.status === 'ACTIVE' ? (
            <ConfirmButton
              label="Deactivate"
              variant="ghost"
              question={`Stop ${coupon.code} working at checkout?`}
              confirmLabel="Deactivate"
              busy={toggle.isPending}
              onConfirm={() => toggle.mutate()}
            />
          ) : (
            <Button variant="ghost" disabled={toggle.isPending} onClick={() => toggle.mutate()}>
              Activate
            </Button>
          )}
          {toggle.isError && (
            <p role="alert" className="text-sm text-danger">
              {errorMessage(toggle.error)}
            </p>
          )}
        </div>
      </td>
    </tr>
  );
}

function Filters({ filters }: { filters: CouponFilters }) {
  const [, setParams] = useSearchParams();
  const [q, setQ] = useState(filters.q ?? '');
  const apply = (next: CouponFilters) =>
    setParams(Object.fromEntries(Object.entries(next).filter(([, v]) => v)));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    apply({ ...filters, q: q.trim() || undefined });
  };
  return (
    <form
      role="search"
      aria-label="Find coupons"
      onSubmit={submit}
      className="flex flex-wrap items-end gap-3"
    >
      <TextField label="Code" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
      <SelectField
        label="Status"
        value={filters.status ?? ''}
        onChange={(e) =>
          apply({ ...filters, status: COUPON_STATUSES.find((s) => s === e.target.value) })
        }
      >
        <option value="">Any status</option>
        <option value="ACTIVE">Active</option>
        <option value="INACTIVE">Inactive</option>
      </SelectField>
      <Button type="submit" variant="secondary">
        Search
      </Button>
    </form>
  );
}

/** `/admin/coupons`: discount codes, their rules and how often they are used. */
export function CouponsPage() {
  const [params] = useSearchParams();
  const status = params.get('status');
  const filters: CouponFilters = {
    q: params.get('q')?.trim() || undefined,
    status: COUPON_STATUSES.find((s) => s === status),
  };
  const paging = usePagedCursor(JSON.stringify(filters));
  const [editing, setEditing] = useState<AdminCoupon | 'new' | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const list = useQuery({
    queryKey: couponKeys.list(filters, paging.cursor),
    queryFn: ({ signal }) => fetchCoupons(filters, paging.cursor, { signal }),
    placeholderData: keepPreviousData,
  });

  return (
    <section className="flex flex-col gap-6">
      <title>Coupons – Admin – Theatre Buddy</title>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold">Coupons</h1>
          <p className="mt-1 text-projector-muted">
            Discount codes customers enter at checkout. Usage counts paid bookings and checkouts in
            progress.
          </p>
        </div>
        {editing === null && (
          <Button
            onClick={() => {
              setSaved(null);
              setEditing('new');
            }}
          >
            New coupon
          </Button>
        )}
      </header>
      {editing !== null && (
        <CouponForm
          key={editing === 'new' ? 'new' : editing.id}
          coupon={editing === 'new' ? null : editing}
          onCancel={() => setEditing(null)}
          onDone={(coupon) => {
            setEditing(null);
            setSaved(`${coupon.code} is saved.`);
          }}
        />
      )}
      {saved && <InlineAlert tone="success" title={saved} />}
      <Filters key={params.toString()} filters={filters} />
      <div aria-live="polite" aria-busy={list.isFetching}>
        {list.isPending ? (
          <div aria-label="Loading coupons" className="flex flex-col gap-2">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        ) : list.isError ? (
          <QueryError error={list.error} onRetry={() => void list.refetch()} />
        ) : list.data.items.length === 0 ? (
          <EmptyState title={filters.q || filters.status ? 'No coupons match' : 'No coupons yet'}>
            <p>Create one with "New coupon".</p>
          </EmptyState>
        ) : (
          <>
            <DataTable caption="Coupons">
              <thead>
                <tr>
                  <th scope="col" className={headCell}>
                    Code
                  </th>
                  <th scope="col" className={headCell}>
                    Discount
                  </th>
                  <th scope="col" className={headCell}>
                    Conditions
                  </th>
                  <th scope="col" className={headCell}>
                    Valid
                  </th>
                  <th scope="col" className={headCell}>
                    Used
                  </th>
                  <th scope="col" className={headCell}>
                    Status
                  </th>
                  <th scope="col" className={headCell}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.data.items.map((coupon) => (
                  <CouponRow
                    key={coupon.id}
                    coupon={coupon}
                    onEdit={() => {
                      setSaved(null);
                      setEditing(coupon);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                  />
                ))}
              </tbody>
            </DataTable>
            <Pager
              hasPrevious={paging.hasPrevious}
              hasNext={list.data.nextCursor !== null}
              onPrevious={paging.previous}
              onNext={() => list.data.nextCursor && paging.next(list.data.nextCursor)}
              busy={list.isFetching}
            />
          </>
        )}
      </div>
    </section>
  );
}
