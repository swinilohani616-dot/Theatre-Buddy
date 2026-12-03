import type { SchedulePreviewResponse } from '@theatre-buddy/contracts';
import { formatDateTime } from '../../../../lib/format';
import { skipReasonText } from '../model';

/** Every show the schedule would create, and why any would be skipped. */
export function SchedulePreviewTable({ preview }: { preview: SchedulePreviewResponse }) {
  return (
    <div className="flex flex-col gap-3">
      <p role="status" className="font-semibold">
        {preview.createCount} {preview.createCount === 1 ? 'show' : 'shows'} will be created
        {preview.skipCount > 0 && `, ${preview.skipCount} skipped`}.
      </p>
      <div className="max-h-[50dvh] overflow-auto rounded-lg bg-house-900">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Schedule preview</caption>
          <thead className="sticky top-0 bg-house-900 text-projector-muted">
            <tr>
              <th scope="col" className="p-3">
                Show time
              </th>
              <th scope="col" className="p-3">
                Result
              </th>
            </tr>
          </thead>
          <tbody>
            {preview.occurrences.map((o) => {
              const reason = skipReasonText(o, preview.timezone);
              return (
                <tr key={o.startsAt} className="border-t border-house-800">
                  <td className="p-3 whitespace-nowrap">
                    {formatDateTime(o.startsAt, preview.timezone)}
                  </td>
                  <td className={`p-3 ${reason ? 'text-danger' : 'text-success'}`}>
                    {reason ?? 'Will be created'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
