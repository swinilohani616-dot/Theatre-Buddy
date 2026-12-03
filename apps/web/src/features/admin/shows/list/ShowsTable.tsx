import { formatMoney, type AdminShowListItem } from '@theatre-buddy/contracts';
import { Link } from 'react-router';
import { formatDateTime } from '../../../../lib/format';
import { ShowStatusBadge } from '../ui/StatusBadge';

interface Props {
  shows: AdminShowListItem[];
  categoryName: (categoryId: string) => string;
  selected: ReadonlySet<string>;
  onToggle: (showId: string) => void;
  onToggleAll: (select: boolean) => void;
}

function SeatSummary({ seats }: { seats: AdminShowListItem['seats'] }) {
  if (!seats) return <span className="text-projector-muted">No seats yet</span>;
  return (
    <span className="tabular">
      {seats.booked} sold · {seats.held} held · {seats.blocked} blocked
      <span className="block text-xs text-projector-muted">of {seats.total} seats</span>
    </span>
  );
}

/** The shows list as a table, with row selection for the bulk actions. */
export function ShowsTable({ shows, categoryName, selected, onToggle, onToggleAll }: Props) {
  const allSelected = shows.length > 0 && shows.every((s) => selected.has(s.id));
  return (
    <div className="overflow-x-auto rounded-lg bg-house-900">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Shows</caption>
        <thead className="border-b border-house-800 text-projector-muted">
          <tr>
            <th scope="col" className="p-3">
              <input
                type="checkbox"
                aria-label="Select all shows"
                checked={allSelected}
                onChange={(event) => onToggleAll(event.target.checked)}
              />
            </th>
            <th scope="col" className="p-3">
              Time
            </th>
            <th scope="col" className="p-3">
              Film
            </th>
            <th scope="col" className="p-3">
              Theatre and hall
            </th>
            <th scope="col" className="p-3">
              Status
            </th>
            <th scope="col" className="p-3">
              Seats
            </th>
            <th scope="col" className="p-3">
              Prices
            </th>
            <th scope="col" className="p-3">
              <span className="sr-only">Links</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {shows.map((show) => {
            const when = formatDateTime(show.startsAt, show.venue.timezone);
            return (
              <tr key={show.id} className="border-b border-house-800 last:border-0">
                <td className="p-3">
                  <input
                    type="checkbox"
                    aria-label={`Select ${show.event.title}, ${when}`}
                    checked={selected.has(show.id)}
                    onChange={() => onToggle(show.id)}
                  />
                </td>
                <td className="p-3 whitespace-nowrap">
                  {when}
                  <span className="block text-xs text-projector-muted">{show.format}</span>
                </td>
                <td className="p-3 font-semibold">{show.event.title}</td>
                <td className="p-3">
                  {show.venue.name}
                  <span className="block text-xs text-projector-muted">{show.hall.name}</span>
                </td>
                <td className="p-3">
                  <ShowStatusBadge status={show.status} />
                </td>
                <td className="p-3">
                  <SeatSummary seats={show.seats} />
                </td>
                <td className="p-3">
                  {show.prices.length === 0 ? (
                    <span className="text-projector-muted">Not priced</span>
                  ) : (
                    <ul className="tabular">
                      {show.prices.map((p) => (
                        <li key={p.categoryId}>
                          {categoryName(p.categoryId)}{' '}
                          {formatMoney({ amountMinor: p.amountMinor, currency: show.currency })}
                        </li>
                      ))}
                    </ul>
                  )}
                </td>
                <td className="p-3 whitespace-nowrap">
                  <Link
                    to={`/admin/shows/${show.id}`}
                    className="text-signal-text hover:underline"
                    aria-label={`Details of ${show.event.title}, ${when}`}
                  >
                    Details
                  </Link>
                  <Link
                    to={`/admin/shows/${show.id}/seats`}
                    className="ml-3 text-signal-text hover:underline"
                    aria-label={`Seats of ${show.event.title}, ${when}`}
                  >
                    Seats
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
