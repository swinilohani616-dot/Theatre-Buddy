import { Link } from 'react-router';
import { useReadiness } from './useReadiness';

/** Small footer link that shows whether the service is reachable. */
export function ApiStatusIndicator() {
  const { data, isPending, isError } = useReadiness();

  const state = isPending
    ? { label: 'Checking service', dot: 'bg-house-500' }
    : isError
      ? { label: 'Service offline', dot: 'bg-danger' }
      : data.status === 'ok'
        ? { label: 'Service online', dot: 'bg-success' }
        : { label: 'Service having problems', dot: 'bg-danger' };

  return (
    <Link
      to="/status"
      className="inline-flex items-center gap-2 rounded-sm text-sm text-projector-muted hover:text-projector"
    >
      <span aria-hidden="true" className={`size-2 rounded-full ${state.dot}`} />
      {state.label}
    </Link>
  );
}
