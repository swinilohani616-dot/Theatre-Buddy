import { useState, type FormEvent } from 'react';
import { Link, NavLink, useNavigate, useSearchParams } from 'react-router';
import { useSession } from '../auth/session';
import { Wordmark } from '../design-system/Wordmark';
import { canUseAdmin } from '../features/admin/access';
import { useCity } from '../features/discovery/useCity';

const navClass = ({ isActive }: { isActive: boolean }) =>
  `rounded-sm px-1 py-1 text-sm ${isActive ? 'text-projector' : 'text-projector-muted hover:text-projector'}`;

function CityPicker() {
  const { cities, city, setCityId } = useCity();
  if (cities.length === 0) return null;
  return (
    <label className="flex items-center gap-2 text-sm text-projector-muted">
      <span className="sr-only sm:not-sr-only">City</span>
      <select
        value={city?.id ?? ''}
        onChange={(e) => setCityId(e.target.value)}
        className="rounded-md border border-house-600 bg-house-800 px-2 py-1.5 text-projector"
      >
        {cities.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function HeaderSearch() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [value, setValue] = useState(params.get('q') ?? '');

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const q = value.trim();
    if (q) void navigate(`/search?q=${encodeURIComponent(q)}`);
  }

  return (
    <form role="search" onSubmit={onSubmit} className="w-full sm:w-64">
      <label htmlFor="site-search" className="sr-only">
        Search movies and theatres
      </label>
      <input
        id="site-search"
        type="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Search movies and theatres"
        className="w-full rounded-md border border-house-600 bg-house-800 px-3 py-1.5 text-sm text-projector placeholder:text-projector-muted/70"
      />
    </form>
  );
}

function AccountLink() {
  const { status, user } = useSession();
  if (status === 'unknown') return <span className="w-16" aria-hidden="true" />;
  if (status === 'authenticated' && user) {
    return (
      <>
        {canUseAdmin(user) && (
          <NavLink to="/admin" className={navClass}>
            Admin
          </NavLink>
        )}
        <NavLink to="/bookings" className={navClass}>
          My bookings
        </NavLink>
        <NavLink to="/account" className={navClass}>
          {user.fullName.split(' ')[0]}
        </NavLink>
      </>
    );
  }
  return (
    <NavLink to="/login" className={navClass}>
      Sign in
    </NavLink>
  );
}

export function SiteHeader() {
  return (
    <header className="border-b border-house-800">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-6 py-3">
        <Link to="/" className="rounded-sm" aria-label="Theatre Buddy home">
          <Wordmark />
        </Link>
        <nav aria-label="Main" className="flex items-center gap-4">
          <NavLink to="/movies" className={navClass}>
            Movies
          </NavLink>
          <NavLink to="/theatres" className={navClass}>
            Theatres
          </NavLink>
        </nav>
        <div className="order-last w-full sm:order-none sm:ml-auto sm:w-auto">
          <HeaderSearch />
        </div>
        <div className="ml-auto flex items-center gap-4 sm:ml-0">
          <CityPicker />
          <AccountLink />
        </div>
      </div>
    </header>
  );
}
