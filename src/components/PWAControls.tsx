import React, { useState } from 'react';
import { Download, RefreshCw, Smartphone, WifiOff, X } from 'lucide-react';
import {
  useOnlineStatus,
  usePWAInstall,
  useServiceWorkerUpdate,
} from '../hooks/usePWA';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="flex min-h-[44px] sm:min-h-[40px] w-full sm:w-auto max-w-full items-center justify-center gap-2 rounded-lg border border-teal-700 bg-teal-50 px-3 py-2 text-center text-xs font-semibold leading-snug text-teal-800 shadow-2xs transition-all hover:bg-teal-100 active:scale-[0.98] sm:whitespace-nowrap shrink-0"
      >
        <Download className="h-4 w-4 shrink-0" />
        <span>Hametraka eo amin’ny fitaovana</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="flex min-h-[44px] sm:min-h-[40px] w-full sm:w-auto max-w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-center text-xs font-semibold leading-snug text-slate-700 shadow-2xs transition-all hover:bg-slate-50 active:scale-[0.98] sm:whitespace-nowrap shrink-0"
        >
          <Smartphone className="h-4 w-4 text-teal-700 shrink-0" />
          <span>Torolalana fametrahana</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xl">
              <div className="flex items-center justify-between gap-2">
                <h3 id="ios-install-title" className="tv-card-title min-w-0">
                  Fametrahana eo amin’ny finday na takelaka
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Hanakatona ny torolalana"
                  className="tv-btn-icon"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-3 space-y-2 text-sm text-slate-600 list-decimal pl-5">
                <li>Tsindrio ny bokotra fizarana eo ambany na eo ambonin’ny fitetezana.</li>
                <li>Safidio ny « Ampio eo amin’ny efijery fandraisana ».</li>
                <li>Tsindrio ny « Ampio » mba hampiasa azy toy ny rindran-kajy mahaleotena.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full tv-btn-primary"
              >
                Mazava
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-16 left-2.5 right-2.5 max-w-[calc(100vw-1.25rem)] sm:right-auto z-40 flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] sm:text-xs font-medium text-amber-900 shadow-sm lg:bottom-4 lg:left-72"
    >
      <WifiOff className="h-4 w-4 shrink-0 text-amber-700" />
      <span className="min-w-0 break-words">Tsy misy aterineto — Miasa amin’ny tahiry eto an-toerana aloha.</span>
    </div>
  );
};

export const PWAUpdateBanner: React.FC = () => {
  const { needRefresh, applyUpdate } = useServiceWorkerUpdate();
  if (!needRefresh) return null;

  return (
    <div
      role="alert"
      className="fixed top-3 left-2.5 right-2.5 max-w-[calc(100vw-1.25rem)] sm:left-auto sm:top-4 sm:right-4 sm:max-w-md z-50 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 rounded-xl border border-teal-200 bg-white px-3.5 py-2.5 sm:px-4 sm:py-3 text-xs sm:text-sm text-slate-800 shadow-lg"
    >
      <div className="flex items-center gap-2 min-w-0">
        <RefreshCw className="h-4 w-4 text-teal-700 shrink-0" />
        <span className="min-w-0 break-words">Misy fanavaozana vaovao vonona (tsy manova ny angonao).</span>
      </div>
      <button
        type="button"
        onClick={applyUpdate}
        className="tv-btn-primary min-h-[38px] px-3 py-1.5 whitespace-nowrap shrink-0 w-full sm:w-auto"
      >
        Havaozy izao
      </button>
    </div>
  );
};

interface SyncStatusBadgeProps {
  status: 'offline' | 'online_local' | 'syncing' | 'synced' | 'pending' | 'error';
  pendingCount: number;
  mode: 'local' | 'cloud';
  onRetrySync?: () => void;
}

export const SyncStatusBadge: React.FC<SyncStatusBadgeProps> = ({
  status,
  pendingCount,
  mode,
  onRetrySync,
}) => {
  if (status === 'offline') {
    return (
      <span
        role="status"
        data-testid="sync-status-badge"
        data-sync-state="offline"
        className="inline-flex min-h-[36px] sm:min-h-[34px] items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-1.5 min-[360px]:px-2 sm:px-2.5 py-1 text-[10.5px] min-[360px]:text-[11px] sm:text-xs font-medium text-amber-900 whitespace-nowrap shrink-0"
      >
        <WifiOff className="h-3.5 w-3.5 text-amber-700 shrink-0" />
        <span className="hidden sm:inline">
          Tsy misy aterineto{pendingCount > 0 ? ` (${pendingCount} miandry)` : ''}
        </span>
        <span className="sm:hidden">
          Tsy an-tambajotra{pendingCount > 0 ? ` · ${pendingCount}` : ''}
        </span>
      </span>
    );
  }

  if (status === 'syncing') {
    return (
      <span
        role="status"
        data-testid="sync-status-badge"
        data-sync-state="syncing"
        className="inline-flex min-h-[36px] sm:min-h-[34px] items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-1.5 min-[360px]:px-2 sm:px-2.5 py-1 text-[10.5px] min-[360px]:text-[11px] sm:text-xs font-medium text-teal-900 whitespace-nowrap shrink-0"
      >
        <RefreshCw className="h-3.5 w-3.5 animate-spin text-teal-700 shrink-0" />
        <span>Mampifanaraka...</span>
      </span>
    );
  }

  if (status === 'error') {
    return (
      <button
        type="button"
        onClick={onRetrySync}
        data-testid="sync-status-badge"
        data-sync-state="error"
        className="inline-flex min-h-[36px] sm:min-h-[34px] items-center gap-1 rounded-lg border border-red-300 bg-red-50 px-1.5 min-[360px]:px-2 sm:px-2.5 py-1 text-[10.5px] min-[360px]:text-[11px] sm:text-xs font-semibold text-red-800 shadow-2xs transition-colors hover:bg-red-100 active:scale-[0.97] whitespace-nowrap shrink-0"
      >
        <RefreshCw className="h-3.5 w-3.5 text-red-700 shrink-0" />
        <span className="hidden sm:inline">
          Miandry fampifanarahana ({pendingCount})
        </span>
        <span className="sm:hidden">Andramo ({pendingCount})</span>
      </button>
    );
  }

  if (status === 'pending' && mode === 'cloud') {
    return (
      <button
        type="button"
        onClick={onRetrySync}
        data-testid="sync-status-badge"
        data-sync-state="pending"
        className="inline-flex min-h-[36px] sm:min-h-[34px] items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-1.5 min-[360px]:px-2 sm:px-2.5 py-1 text-[10.5px] min-[360px]:text-[11px] sm:text-xs font-semibold text-amber-900 shadow-2xs transition-colors hover:bg-amber-100 active:scale-[0.97] whitespace-nowrap shrink-0"
      >
        <RefreshCw className="h-3.5 w-3.5 text-amber-700 shrink-0" />
        <span>Miandry ({pendingCount})</span>
      </button>
    );
  }

  if (status === 'synced' && mode === 'cloud') {
    return (
      <span
        role="status"
        data-testid="sync-status-badge"
        data-sync-state="synced"
        className="inline-flex min-h-[36px] sm:min-h-[34px] items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-1.5 min-[360px]:px-2 sm:px-2.5 py-1 text-[10.5px] min-[360px]:text-[11px] sm:text-xs font-medium text-emerald-900 whitespace-nowrap shrink-0"
      >
        <span className="h-2 w-2 rounded-full bg-emerald-600 shrink-0" />
        <span className="hidden sm:inline">Nifandrindra</span>
        <span className="sm:hidden">Voatahiry</span>
      </span>
    );
  }

  return (
    <span
      role="status"
      data-testid="sync-status-badge"
      data-sync-state="online_local"
      className="inline-flex min-h-[36px] sm:min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-1.5 min-[360px]:px-2 sm:px-2.5 py-1 text-[10.5px] min-[360px]:text-[11px] sm:text-xs font-medium text-slate-700 whitespace-nowrap shrink-0"
    >
      <span className="h-2 w-2 rounded-full bg-teal-600 shrink-0" />
      <span className="hidden sm:inline">Miasa an-tambajotra</span>
      <span className="sm:hidden">An-toerana</span>
    </span>
  );
};
