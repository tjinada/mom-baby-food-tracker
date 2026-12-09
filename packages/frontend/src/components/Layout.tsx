import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Apple, CloudOff, Home, PlusCircle, Settings as SettingsIcon } from 'lucide-react';
import { flushQueue, onQueueChange, pendingCount } from '@/lib/offlineQueue';
import { PWAUpdatePrompt } from './PWAUpdatePrompt';
import { DialogHost, Toaster } from './feedback';

const NAV = [
  { to: '/', icon: Home, label: 'Today', end: true },
  { to: '/log', icon: PlusCircle, label: 'Log' },
  { to: '/foods', icon: Apple, label: 'Foods' },
  { to: '/settings', icon: SettingsIcon, label: 'Settings' },
];

export function Layout() {
  const qc = useQueryClient();
  const [online, setOnline] = useState(navigator.onLine);
  const [pending, setPending] = useState(pendingCount());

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

  return (
    <div className="mx-auto flex min-h-[100dvh] max-w-lg flex-col">
      <PWAUpdatePrompt />
      <Toaster />
      <DialogHost />
      {(!online || pending > 0) && (
        <div className="flex items-center gap-2 bg-amber-100 px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] text-sm text-amber-900">
          <CloudOff className="h-4 w-4" />
          {online ? `Syncing ${pending} saved entr${pending === 1 ? 'y' : 'ies'}…` : `Offline. ${pending ? `${pending} waiting to sync.` : 'Entries will sync later.'}`}
        </div>
      )}
      <main className="flex-1 px-5 pb-24">
        <Outlet />
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-surface pb-[max(0.25rem,calc(env(safe-area-inset-bottom)-1rem))]">
        <div className="mx-auto grid h-14 max-w-lg grid-cols-4">
          {NAV.map(({ to, icon: Icon, label, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              aria-label={label}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-0.5 text-[11px] ${isActive ? 'font-bold text-primary-700' : 'font-medium text-slate-500'}`
              }
            >
              {({ isActive }) => (
                <>
                  <span className={`flex h-7 w-14 items-center justify-center rounded-full transition-colors ${isActive ? 'bg-primary-100' : ''}`}>
                    <Icon className="h-[22px] w-[22px]" strokeWidth={isActive ? 2.5 : 2} />
                  </span>
                  {label}
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
