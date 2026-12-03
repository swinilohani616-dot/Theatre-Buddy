import { useSearchParams } from 'react-router';
import { upcomingDates } from '../../lib/format';

const DAYS = 7;

/**
 * Selected date from `?date=` (shareable URL), limited to the next 7 days in the given
 * time zone; defaults to today there.
 */
export function useDateParam(timeZone: string) {
  const [params, setParams] = useSearchParams();
  const dates = upcomingDates(timeZone, DAYS);
  const requested = params.get('date');
  const date = requested && dates.includes(requested) ? requested : dates[0]!;

  const setDate = (next: string) => {
    setParams(
      (current) => {
        const copy = new URLSearchParams(current);
        if (next === dates[0]) copy.delete('date');
        else copy.set('date', next);
        return copy;
      },
      { replace: true },
    );
  };
  return { date, dates, setDate };
}
