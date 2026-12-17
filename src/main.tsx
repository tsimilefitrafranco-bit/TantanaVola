import './lib/polyfills';
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

declare global {
  interface Window {
    __TV_APP_MOUNTED__?: boolean;
    __TV_CLEAR_BOOT_RECOVERY__?: () => void;
    __TV_RESET_CACHES_AND_RELOAD__?: () => Promise<void> | void;
  }
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  AppErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: unknown): AppErrorBoundaryState {
    const message = error instanceof Error ? error.message : String(error || '');
    return { hasError: true, errorMessage: message };
  }

  componentDidCatch(error: unknown) {
    if (import.meta.env.DEV) {
      console.error('[TantanaVola ErrorBoundary]', error);
    }
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleClearCachesAndReload = async () => {
    try {
      if (typeof window.__TV_RESET_CACHES_AND_RELOAD__ === 'function') {
        await window.__TV_RESET_CACHES_AND_RELOAD__();
        return;
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((k) => window.caches.delete(k)));
      }
    } catch {
      // Fallback to direct reload below
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen w-full bg-slate-50 text-slate-900 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
          <div className="space-y-1.5">
            <h1 className="text-lg font-bold text-slate-900">
              Nisy olana teo am-panokafana ny TantanaVola
            </h1>
            <p className="text-sm leading-relaxed text-slate-600">
              Mety ho nisy rakitra efa lany daty na tsy tafavoaka tsara tao amin’ny fitetezana. Voatahiry tsara ny angona ara-bolanao.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={this.handleClearCachesAndReload}
              className="tv-btn-primary w-full sm:w-auto"
            >
              Havaozy sy hanadio tahiry
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="tv-btn-secondary w-full sm:w-auto"
            >
              Andramo indray
            </button>
          </div>
        </div>
      </div>
    );
  }
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  );
  window.__TV_APP_MOUNTED__ = true;
  if (typeof window.__TV_CLEAR_BOOT_RECOVERY__ === 'function') {
    window.__TV_CLEAR_BOOT_RECOVERY__();
  }
}
