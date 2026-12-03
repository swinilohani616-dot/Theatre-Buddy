import { NavLink, Outlet } from 'react-router';
import { ButtonLink } from '../../design-system/Button';
import { RequireAuth } from '../../auth/RequireAuth';
import { useSession } from '../../auth/session';
import { canUseAdmin, isPlatformAdmin } from './access';

interface NavItem {
  to: string;
  label: string;
  /** Only platform admins see it (the API refuses staff anyway). */
  adminOnly?: boolean;
}

/** One entry per admin section; each section's routes live in its own folder. */
export const ADMIN_NAV: NavItem[] = [
  { to: '/admin', label: 'Overview' },
  { to: '/admin/theatres', label: 'Theatres' },
  { to: '/admin/shows', label: 'Shows' },
  { to: '/admin/bookings', label: 'Bookings' },
  { to: '/admin/coupons', label: 'Coupons', adminOnly: true },
  { to: '/admin/users', label: 'Users', adminOnly: true },
  { to: '/admin/audit', label: 'Audit log', adminOnly: true },
];

const navClass = ({ isActive }: { isActive: boolean }) =>
  `block rounded-md px-3 py-2 text-sm ${
    isActive ? 'bg-house-800 text-projector' : 'text-projector-muted hover:text-projector'
  }`;

/** The admin area: sign-in required, then platform admins and theatre staff only. */
export function AdminLayout() {
  return (
    <RequireAuth>
      <AdminShell />
    </RequireAuth>
  );
}

function AdminShell() {
  const { user } = useSession();
  if (!canUseAdmin(user)) {
    return (
      <section className="mx-auto flex max-w-xl flex-1 flex-col items-center justify-center px-6 py-20 text-center">
        <title>No access – Theatre Buddy</title>
        <h1 className="font-display text-3xl font-bold">You don't have access to admin</h1>
        <p className="mt-3 text-projector-muted">
          The admin area is for theatre staff and platform admins.
        </p>
        <ButtonLink to="/" className="mt-8">
          Go to the home page
        </ButtonLink>
      </section>
    );
  }
  const items = ADMIN_NAV.filter((item) => !item.adminOnly || isPlatformAdmin(user));
  return (
    <div className="mx-auto grid w-full max-w-7xl flex-1 gap-6 px-6 py-8 md:grid-cols-[12rem_minmax(0,1fr)]">
      <nav aria-label="Admin" className="md:sticky md:top-20 md:self-start">
        <p className="mb-2 px-3 font-display text-lg font-bold">Admin</p>
        <ul className="flex flex-wrap gap-1 md:flex-col">
          {items.map((item) => (
            <li key={item.to}>
              <NavLink to={item.to} end={item.to === '/admin'} className={navClass}>
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <main className="min-w-0">
        <Outlet />
      </main>
    </div>
  );
}
