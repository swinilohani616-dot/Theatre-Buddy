import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router';
import { logout } from '../api/auth';
import { useSession } from '../auth/session';
import { buttonClasses, IconButton } from '../design-system/Button';
import { Icon } from '../design-system/Icon';
import { Wordmark } from '../design-system/Wordmark';
import { canUseAdmin } from '../features/admin/access';
import { useCity } from '../features/discovery/useCity';

/** Secondary-row links on the ink bar: bone-muted, bone with a signal underline when active. */
const navClass = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-10 items-center rounded-sm text-sm transition-colors duration-[120ms] ${
    isActive
      ? 'font-semibold text-bone shadow-[inset_0_-2px_0_var(--color-signal)]'
      : 'text-bone-muted hover:text-bone'
  }`;

/** Links in the paper panels (account menu, mobile menu). */
const panelLinkClass =
  'flex min-h-11 items-center rounded-md px-3 text-sm text-ink hover:bg-sunk aria-[current=page]:font-semibold';

function CityPicker({ tone }: { tone: 'ink' | 'paper' }) {
  const { cities, city, setCityId } = useCity();
  const id = useId();
  if (cities.length === 0) return null;
  const onInk = tone === 'ink';
  return (
    <div className={`flex flex-col gap-1.5 text-sm ${onInk ? 'text-bone' : 'text-ink'}`}>
      <label htmlFor={id} className={onInk ? 'sr-only' : 'font-medium'}>
        City
      </label>
      <div className="relative flex items-center">
        <Icon name="pin" size={18} className="pointer-events-none absolute left-2" />
        <select
          id={id}
          value={city?.id ?? ''}
          onChange={(e) => setCityId(e.target.value)}
          className={`min-h-11 cursor-pointer appearance-none rounded-md py-1.5 pr-8 pl-8 md:min-h-10 ${
            onInk
              ? 'bg-transparent text-bone hover:bg-ink-soft [&>option]:bg-paper [&>option]:text-ink'
              : 'w-full border border-line bg-paper text-ink'
          }`}
        >
          {cities.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <Icon name="chevron-down" size={16} className="pointer-events-none absolute right-2" />
      </div>
    </div>
  );
}

function HeaderSearch({ open, inputId }: { open: boolean; inputId: string }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [value, setValue] = useState(params.get('q') ?? '');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const q = value.trim();
    if (q) void navigate(`/search?q=${encodeURIComponent(q)}`);
  }

  return (
    <form role="search" onSubmit={onSubmit} className="focus-on-light relative w-full">
      {/* The label keeps its earlier wording until the discovery tests move to the new one. */}
      <label htmlFor={inputId} className="sr-only">
        Search movies and theatres
      </label>
      <Icon
        name="search"
        size={18}
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted"
      />
      <input
        ref={inputRef}
        id={inputId}
        type="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Search for movies and cinemas"
        enterKeyHint="search"
        className="min-h-11 w-full rounded-md border border-transparent bg-paper py-2 pr-3 pl-10 text-sm text-ink placeholder:text-ink-muted md:min-h-10"
      />
    </form>
  );
}

function firstName(fullName: string) {
  return fullName.split(' ')[0] ?? fullName;
}

/**
 * Closes a popover on Escape (returning focus to its button) and on a click outside it.
 */
function useDismiss(
  open: boolean,
  close: () => void,
  container: RefObject<HTMLElement | null>,
  button: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        close();
        button.current?.focus();
      }
    }
    function onPointer(event: PointerEvent) {
      if (!container.current?.contains(event.target as Node)) close();
    }
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open, close, container, button]);
}

function AccountMenu() {
  const { user } = useSession();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, containerRef, buttonRef);
  if (!user) return null;

  async function onSignOut() {
    setOpen(false);
    await logout().catch(() => undefined);
    await navigate('/', { replace: true });
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`Account menu for ${user.fullName}`}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-11 items-center gap-2 rounded-full py-1 pr-2 pl-1 text-sm text-bone hover:bg-ink-soft"
      >
        <span
          aria-hidden="true"
          className="flex size-8 items-center justify-center rounded-full bg-bone font-semibold text-ink"
        >
          {user.fullName.charAt(0).toUpperCase()}
        </span>
        <span className="hidden max-w-32 truncate lg:inline">{firstName(user.fullName)}</span>
        <Icon name="chevron-down" size={16} className="hidden lg:block" />
      </button>
      {open && (
        <div
          id={panelId}
          className="focus-on-light absolute top-full right-0 z-40 mt-2 w-64 rounded-lg border border-line bg-paper p-2 text-ink shadow-[0_12px_32px_-12px_rgb(13_13_13/0.35)]"
        >
          <div className="border-b border-line px-3 pt-1 pb-3">
            <p className="truncate font-semibold">{user.fullName}</p>
            <p className="truncate text-sm text-ink-muted">{user.email}</p>
          </div>
          <ul className="flex flex-col gap-0.5 pt-2">
            <li>
              <NavLink to="/bookings" className={panelLinkClass} onClick={close}>
                My bookings
              </NavLink>
            </li>
            <li>
              <NavLink to="/account" className={panelLinkClass} onClick={close}>
                Your account
              </NavLink>
            </li>
            {canUseAdmin(user) && (
              <li>
                <NavLink to="/admin" className={panelLinkClass} onClick={close}>
                  Admin
                </NavLink>
              </li>
            )}
            <li className="mt-1 border-t border-line pt-1">
              <button
                type="button"
                onClick={() => void onSignOut()}
                className={`${panelLinkClass} w-full text-left`}
              >
                Sign out
              </button>
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}

function AccountArea() {
  const { status, user } = useSession();
  if (status === 'unknown') return <span className="w-11" aria-hidden="true" />;
  if (status === 'authenticated' && user) return <AccountMenu />;
  return (
    <Link to="/login" className={buttonClasses('primary', 'px-3.5 md:min-h-10', 'sm')}>
      Sign in
    </Link>
  );
}

/** Links of the secondary row. Staff also get Admin; signed-in people get My bookings. */
function useNavItems(): { to: string; label: string; end?: boolean }[] {
  const { user, status } = useSession();
  const items: { to: string; label: string; end?: boolean }[] = [
    { to: '/movies', label: 'Movies' },
    { to: '/theatres', label: 'Cinemas' },
  ];
  if (status === 'authenticated' && user) {
    items.push({ to: '/bookings', label: 'My bookings', end: true });
    if (canUseAdmin(user)) items.push({ to: '/admin', label: 'Admin' });
  }
  return items;
}

function MobileMenu({ id, onClose }: { id: string; onClose: () => void }) {
  const items = useNavItems();
  return (
    <div
      id={id}
      className="focus-on-light border-t border-ink-soft bg-paper px-4 pt-3 pb-5 text-ink md:hidden"
    >
      <nav aria-label="Main">
        <ul className="flex flex-col gap-0.5">
          {items.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                end={item.end ?? false}
                className={panelLinkClass}
                onClick={onClose}
              >
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className="mt-3 border-t border-line px-3 pt-4">
        <CityPicker tone="paper" />
      </div>
    </div>
  );
}

function HeaderBar({ children }: { children: ReactNode }) {
  return <div className="mx-auto flex w-full max-w-7xl items-center px-4 sm:px-6">{children}</div>;
}

/**
 * The ink top bar: wordmark, search, city and account; below it a slim row with the main
 * sections. Under 768 px the search becomes an icon button that opens a full-width field,
 * and the sections and city move into a menu.
 */
function SiteHeaderInner() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const menuId = useId();
  const searchId = useId();
  const items = useNavItems();

  return (
    <header className="focus-on-dark sticky top-0 z-30 bg-ink text-bone">
      <HeaderBar>
        <div className="flex min-h-16 w-full items-center gap-2 md:gap-6">
          <IconButton
            tone="ink"
            label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            aria-controls={menuId}
            onClick={() => {
              setMenuOpen((o) => !o);
              setSearchOpen(false);
            }}
            className="-ml-2 md:hidden"
          >
            <Icon name={menuOpen ? 'close' : 'menu'} />
          </IconButton>
          <Link
            to="/"
            className="flex min-h-11 items-center rounded-sm"
            aria-label="Theatre Buddy home"
          >
            <Wordmark />
          </Link>
          <div className="hidden max-w-xl flex-1 md:block">
            <HeaderSearch open={false} inputId={searchId} />
          </div>
          <div className="ml-auto flex items-center gap-1 md:gap-4">
            <IconButton
              tone="ink"
              label={searchOpen ? 'Close search' : 'Open search'}
              aria-expanded={searchOpen}
              aria-controls={`${searchId}-mobile`}
              onClick={() => {
                setSearchOpen((o) => !o);
                setMenuOpen(false);
              }}
              className="md:hidden"
            >
              <Icon name={searchOpen ? 'close' : 'search'} />
            </IconButton>
            <div className="hidden md:block">
              <CityPicker tone="ink" />
            </div>
            <AccountArea />
          </div>
        </div>
      </HeaderBar>
      {searchOpen && (
        <div id={`${searchId}-mobile`} className="px-4 pb-3 md:hidden">
          <HeaderSearch open inputId={`${searchId}-m`} />
        </div>
      )}
      {menuOpen && <MobileMenu id={menuId} onClose={() => setMenuOpen(false)} />}
      <div className="hidden border-t border-ink-soft md:block">
        <HeaderBar>
          <nav aria-label="Main" className="w-full">
            <ul className="flex items-center gap-6">
              {items.map((item, index) => (
                <li
                  key={item.to}
                  className={index === 2 ? 'ml-auto' : undefined /* account links sit right */}
                >
                  <NavLink to={item.to} end={item.end ?? false} className={navClass}>
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
        </HeaderBar>
      </div>
    </header>
  );
}

/** Re-mounted on every navigation, so menus close and the search box follows `?q=`. */
export function SiteHeader() {
  const location = useLocation();
  return <SiteHeaderInner key={`${location.pathname}${location.search}`} />;
}
