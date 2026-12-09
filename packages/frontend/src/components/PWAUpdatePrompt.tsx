import { useRegisterSW } from 'virtual:pwa-register/react';
import { RefreshCw } from 'lucide-react';

export function PWAUpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      setInterval(() => registration.update(), 30 * 60 * 1000);
      document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && registration.update());
    },
  });
  if (!needRefresh) return null;
  return (
    <div className="fixed left-4 right-4 top-[max(1rem,env(safe-area-inset-top))] z-[60] mx-auto max-w-md rounded-2xl bg-primary-700 p-4 text-white shadow-lg">
      <div className="flex items-center gap-3">
        <RefreshCw className="h-5 w-5 shrink-0" />
        <p className="flex-1 text-sm">A new version is ready.</p>
        <button type="button" className="btn bg-surface px-3 text-sm text-primary-700" onClick={() => updateServiceWorker(true)}>
          Update
        </button>
        <button type="button" className="btn px-2 text-sm text-white/90" onClick={() => setNeedRefresh(false)}>
          Later
        </button>
      </div>
    </div>
  );
}
