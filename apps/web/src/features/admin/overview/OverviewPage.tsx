import { useQuery } from '@tanstack/react-query';
import type { AdminOverview } from '@theatre-buddy/contracts';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Skeleton } from '../../../design-system/Skeleton';
import { EmptyState, QueryError } from '../../../design-system/States';
import { formatTime } from '../../../lib/format';
import { fetchOverview, overviewKey } from './api';
import { money, occupancyText, percent } from './overview-format';
import { SalesChart } from './SalesChart';

/** Refreshes while open, so the numbers follow sales during the day. */
const REFRESH_MS = 60_000;

const STATUS_LABELS: Record<AdminOverview['shows'][number]['status'], string> = {
  SCHEDULED: 'Scheduled',
  ON_SALE: 'On sale',
  SALES_CLOSED: 'Sales closed',
  CANCELLED: 'Cancelled',
  COMPLETED: 'Completed',
};

/** /admin: today's shows, occupancy and sales for the theatres the user can see. */
export function OverviewPage() {
  const overview = useQuery({
    queryKey: overviewKey,
    queryFn: ({ signal }) => fetchOverview({ signal }),
    refetchInterval: REFRESH_MS,
  });

  return (
    <section className="flex flex-col gap-8">
      <title>Overview – Admin – Theatre Buddy</title>
      <header>
        <h1 className="font-display text-3xl font-bold">Overview</h1>
        <p className="text-sm text-projector-muted">
          {overview.data
            ? overview.data.scope.allTheatres
              ? `Today across all ${overview.data.scope.venueCount} theatres.`
              : `Today at your ${overview.data.scope.venueCount === 1 ? 'theatre' : `${overview.data.scope.venueCount} theatres`}.`
            : 'Today at a glance.'}
        </p>
      </header>
      {overview.isPending ? (
        <div aria-label="Loading the overview" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : overview.isError ? (
        <QueryError error={overview.error} onRetry={() => void overview.refetch()} />
      ) : overview.data.scope.venueCount === 0 ? (
        <EmptyState title="You don't have a theatre yet">
          Ask a platform admin to give you access to your theatre.
        </EmptyState>
      ) : (
        <OverviewBody data={overview.data} />
      )}
    </section>
  );
}

function Tile({ label, value, detail }: { label: string; value: string; detail: ReactNode }) {
  return (
    <div className="rounded-lg bg-house-900 p-4">
      <p className="text-sm text-projector-muted">{label}</p>
      <p className="mt-1 font-display text-3xl font-bold tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-projector-muted">{detail}</p>
    </div>
  );
}

function OverviewBody({ data }: { data: AdminOverview }) {
  const { today } = data;
  const sales = data.sales[0];
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile
          label="Shows today"
          value={String(today.shows)}
          detail={`${today.onSale} on sale${today.cancelled ? `, ${today.cancelled} cancelled` : ''}`}
        />
        <Tile
          label="Occupancy today"
          value={percent(today.occupancy)}
          detail={`${today.seatsSold} of ${today.capacity} seats sold`}
        />
        <Tile
          label="Sales today"
          value={sales ? money(sales.today.grossMinor, sales.currency) : '–'}
          detail={
            sales
              ? `${sales.today.bookings} bookings, ${sales.today.tickets} tickets`
              : 'No sales yet'
          }
        />
        <Tile
          label="Sales, last 7 days"
          value={sales ? money(sales.last7Days.grossMinor, sales.currency) : '–'}
          detail={
            sales
              ? `${sales.last7Days.bookings} bookings, ${sales.last7Days.tickets} tickets`
              : 'No sales in the last 7 days'
          }
        />
      </div>
      {data.sales.length > 0 && (
        <section aria-labelledby="overview-sales-title" className="flex flex-col gap-3">
          <h2 id="overview-sales-title" className="font-display text-2xl font-bold">
            Sales
          </h2>
          <div className="grid gap-6 lg:grid-cols-2">
            {data.sales.map((s) => (
              <SalesChart key={s.currency} sales={s} />
            ))}
          </div>
        </section>
      )}
      <section aria-labelledby="overview-shows-title" className="flex flex-col gap-3">
        <h2 id="overview-shows-title" className="font-display text-2xl font-bold">
          Today's shows
        </h2>
        {data.shows.length === 0 ? (
          <EmptyState title="No shows today">Shows scheduled for today appear here.</EmptyState>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-house-700">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Today's shows</caption>
              <thead className="bg-house-900 text-projector-muted">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Time
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Movie
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Theatre and hall
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Occupancy
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.shows.map((show) => (
                  <tr key={show.id} className="border-t border-house-700">
                    <td className="px-4 py-2 whitespace-nowrap tabular-nums">
                      {formatTime(show.startsAt, show.venue.timezone)}
                    </td>
                    <td className="px-4 py-2">
                      {show.eventTitle}{' '}
                      <span className="text-xs text-projector-muted">{show.format}</span>
                    </td>
                    <td className="px-4 py-2">
                      <Link
                        to={`/admin/theatres/${show.venue.id}`}
                        className="hover:text-signal-text"
                      >
                        {show.venue.name}
                      </Link>
                      <span className="text-projector-muted"> · {show.hall.name}</span>
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap">{STATUS_LABELS[show.status]}</td>
                    <td className="px-4 py-2">
                      <OccupancyBar
                        value={show.occupancy}
                        text={occupancyText(show.booked, show.capacity)}
                        held={show.held}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function OccupancyBar({ value, text, held }: { value: number | null; text: string; held: number }) {
  return (
    <div className="flex min-w-40 items-center gap-2">
      {value !== null && (
        <div aria-hidden="true" className="h-2 w-20 overflow-hidden rounded-full bg-house-800">
          <div
            className="h-full rounded-full bg-aisle"
            style={{ width: `${Math.round(value * 100)}%` }}
          />
        </div>
      )}
      <span className="text-xs whitespace-nowrap">
        {value !== null && <span className="font-semibold">{percent(value)} </span>}
        <span className="text-projector-muted">
          {text}
          {held > 0 && `, ${held} being reserved`}
        </span>
      </span>
    </div>
  );
}
