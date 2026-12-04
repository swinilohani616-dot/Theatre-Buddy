import { Link } from 'react-router';
import { useReadiness } from './useReadiness';

/** Small footer link that shows whether the service is reachable. */
export function ApiStatusIndicator() {
  const { data, isPending, isError } = useReadiness();

  const state = isPending
    ? { label: 'Checking service', dot: 'bg-ink-faint' }
    : isError
      ? { label: 'Service offline', dot: 'bg-danger' }
      : data.status === 'ok'
        ? { label: 'Service online', dot: 'bg-success' }
        : { label: 'Service having problems', dot: 'bg-danger' };

  return (
    <Link
      to="/status"
      className="inline-flex items-center gap-2 rounded-sm font-ui text-sm text-ink-muted transition-colors hover:text-gold-soft"
    >
      <span aria-hidden="true" className={`size-2 rounded-full ${state.dot}`} />
      {state.label}
    </Link>
  );
}
