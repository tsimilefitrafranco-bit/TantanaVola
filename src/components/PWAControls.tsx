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
        className="flex min-h-[40px] items-center gap-2 rounded-lg border border-teal-700 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-800 transition-colors hover:bg-teal-100 whitespace-nowrap shrink-0"
      >
        <Download className="h-4 w-4" />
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
          className="flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <Smartphone className="h-4 w-4 text-teal-700" />
          <span>Torolalana fametrahana</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
              <div className="flex items-center justify-between">
                <h3 id="ios-install-title" className="text-base font-semibold text-slate-900">
                  Fametrahana eo amin’ny finday na takelaka
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Hanakatona ny torolalana"
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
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
                className="mt-5 w-full min-h-[44px] rounded-lg bg-teal-700 py-2 text-sm font-medium text-white hover:bg-teal-800"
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
      className="fixed bottom-20 left-4 z-40 flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 shadow-sm lg:bottom-4 lg:left-72"
    >
      <WifiOff className="h-4 w-4 shrink-0 text-amber-700" />
      <span>Tsy misy aterineto — Miasa amin’ny tahiry eto an-toerana aloha.</span>
    </div>
  );
};

export const PWAUpdateBanner: React.FC = () => {
  const { needRefresh, applyUpdate } = useServiceWorkerUpdate();
  if (!needRefresh) return null;

  return (
    <div
      role="alert"
      className="fixed top-4 right-4 z-50 flex items-center gap-3 rounded-xl border border-teal-200 bg-white px-4 py-3 text-sm text-slate-800 shadow-lg"
    >
      <RefreshCw className="h-4 w-4 text-teal-700 shrink-0" />
      <span>Misy fanavaozana vaovao vonona (tsy manova ny angonao).</span>
      <button
        type="button"
        onClick={applyUpdate}
        className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
      >
        Havaozy izao
      </button>
    </div>
  );
};

interface SyncStatusBadgeProps {
  status: 'offline' | 'online_local' | 'syncing' | 'synced' | 'pending' | 'error';
  pendingCount: number;
  mode: 'local' | 'gas';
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
        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900 whitespace-nowrap shrink-0"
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
        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-medium text-teal-900 whitespace-nowrap shrink-0"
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
        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-800 hover:bg-red-100 whitespace-nowrap shrink-0"
      >
        <RefreshCw className="h-3.5 w-3.5 text-red-700 shrink-0" />
        <span className="hidden sm:inline">
          Miandry fampifanarahana ({pendingCount})
        </span>
        <span className="sm:hidden">Andramo ({pendingCount})</span>
      </button>
    );
  }

  if (status === 'pending' && mode === 'gas') {
    return (
      <button
        type="button"
        onClick={onRetrySync}
        data-testid="sync-status-badge"
        data-sync-state="pending"
        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0"
      >
        <RefreshCw className="h-3.5 w-3.5 text-amber-700 shrink-0" />
        <span>Miandry ({pendingCount})</span>
      </button>
    );
  }

  if (status === 'synced' && mode === 'gas') {
    return (
      <span
        role="status"
        data-testid="sync-status-badge"
        data-sync-state="synced"
        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-900 whitespace-nowrap shrink-0"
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
      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0"
    >
      <span className="h-2 w-2 rounded-full bg-teal-600 shrink-0" />
      <span className="hidden sm:inline">Miasa an-tambajotra</span>
      <span className="sm:hidden">An-toerana</span>
    </span>
  );
};

