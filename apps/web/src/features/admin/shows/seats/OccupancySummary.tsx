import type { ShowOccupancy } from '@theatre-buddy/contracts';

/** Seat counts by state, overall and per category. */
export function OccupancySummary({ occupancy }: { occupancy: ShowOccupancy }) {
  const { counts } = occupancy;
  return (
    <section aria-label="Seat counts" className="flex flex-col gap-2 text-sm">
      <dl className="grid grid-cols-4 gap-2 text-center">
        {(
          [
            ['Available', counts.available],
            ['Held', counts.held],
            ['Booked', counts.booked],
            ['Blocked', counts.blocked],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="rounded-md bg-house-800 p-2">
            <dt className="text-xs text-projector-muted">{label}</dt>
            <dd className="tabular text-lg font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      {occupancy.byCategory.length > 1 && (
        <table className="w-full text-left">
          <caption className="sr-only">By category</caption>
          <thead className="text-xs text-projector-muted">
            <tr>
              <th scope="col">Category</th>
              <th scope="col">Booked</th>
              <th scope="col">Held</th>
              <th scope="col">Blocked</th>
              <th scope="col">Free</th>
            </tr>
          </thead>
          <tbody className="tabular">
            {occupancy.byCategory.map((c) => (
              <tr key={c.categoryId}>
                <th scope="row" className="font-normal">
                  {c.name}
                </th>
                <td>{c.booked}</td>
                <td>{c.held}</td>
                <td>{c.blocked}</td>
                <td>{c.available}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
