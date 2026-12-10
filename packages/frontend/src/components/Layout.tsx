import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Apple, BarChart3, CloudOff, Home, Plus, Settings as SettingsIcon, type LucideIcon } from 'lucide-react';
import { flushQueue, onQueueChange, pendingCount } from '@/lib/offlineQueue';
import { setQuickLogOpen, useQuickLogOpen } from '@/lib/appState';
import { cn } from '@/lib/utils';
import { PWAUpdatePrompt } from './PWAUpdatePrompt';
import { DialogHost, Toaster } from './feedback';
import { QuickLogSheet } from './QuickLog';

const LEFT: Array<{ to: string; icon: LucideIcon; label: string; end?: boolean }> = [
  { to: '/', icon: Home, label: 'Today', end: true },
  { to: '/insights', icon: BarChart3, label: 'Insights' },
];
const RIGHT: typeof LEFT = [
  { to: '/foods', icon: Apple, label: 'Foods' },
  { to: '/settings', icon: SettingsIcon, label: 'Settings' },
];

function Tab({ to, icon: Icon, label, end }: (typeof LEFT)[number]) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) => cn('flex min-w-0 flex-col items-center justify-center gap-0.5 text-xs', isActive ? 'font-semibold text-primary-700' : 'font-medium text-slate-600')}
    >
      {({ isActive }) => (
        <>
          <Icon className="h-6 w-6" strokeWidth={isActive ? 2.4 : 1.8} aria-hidden />
          {label}
        </>
      )}
    </NavLink>
  );
}

export function Layout() {
  const qc = useQueryClient();
  const location = useLocation();
  const [online, setOnline] = useState(navigator.onLine);
  const [pending, setPending] = useState(pendingCount());
  const logOpen = useQuickLogOpen();
  // Logging forms are focused screens: the main menu steps aside so there is one bar, the form's own save button
  const focused = location.pathname.startsWith('/log/');

  useEffect(() => {
    const sync = async () => {
      setOnline(navigator.onLine);
      if (navigator.onLine && (await flushQueue()) > 0) qc.invalidateQueries();
    };
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    const off = onQueueChange(setPending);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
      off();
    };
  }, [qc]);

  // Start each screen at the top
  useEffect(() => {
    if (!location.hash) window.scrollTo(0, 0);
  }, [location.pathname, location.search, location.hash]);

  return (
    <div
      className="mx-auto flex min-h-[100dvh] max-w-lg flex-col"
      data-focused={focused || undefined}
      style={{
        ['--sticky-bottom' as string]: focused ? '0px' : 'calc(4rem + 1px + max(0.25rem, calc(env(safe-area-inset-bottom) - 1rem)))',
        ['--sticky-pad' as string]: focused ? 'max(0.75rem, env(safe-area-inset-bottom))' : '0.75rem',
      }}
    >
      <PWAUpdatePrompt />
      <Toaster />
      <DialogHost />
      {(!online || pending > 0) && (
        <div role="status" className="no-print flex items-center gap-2 bg-amber-100 px-5 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] text-sm text-amber-900">
          <CloudOff className="h-4 w-4 shrink-0" aria-hidden />
          {online
            ? `Sending ${pending} entr${pending === 1 ? 'y' : 'ies'} saved on this phone…`
            : pending
              ? `Offline. ${pending} entr${pending === 1 ? 'y is' : 'ies are'} saved on this phone only and not yet in the totals.`
              : 'Offline. New entries are kept on this phone and sent when you are back online.'}
        </div>
      )}
      <main className={cn('flex flex-1 flex-col px-5', focused ? 'pb-0' : 'pb-28')}>
        <Outlet />
      </main>
      <nav aria-label="Main" hidden={focused} className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-surface pb-[max(0.25rem,calc(env(safe-area-inset-bottom)-1rem))]">
        <div className="mx-auto grid h-16 max-w-lg grid-cols-5">
          {LEFT.map((t) => (
            <Tab key={t.to} {...t} />
          ))}
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={logOpen}
            onClick={() => setQuickLogOpen(true)}
            className="group flex flex-col items-center justify-center gap-0.5 text-xs font-semibold text-primary-700"
          >
            <span className="-mt-5 flex h-12 w-12 items-center justify-center rounded-full bg-primary-600 text-white shadow-lg ring-4 ring-surface transition group-active:scale-95">
              <Plus className="h-7 w-7" strokeWidth={2.2} aria-hidden />
            </span>
            Log
          </button>
          {RIGHT.map((t) => (
            <Tab key={t.to} {...t} />
          ))}
        </div>
      </nav>
      <QuickLogSheet open={logOpen} onClose={() => setQuickLogOpen(false)} />
    </div>
  );
}
