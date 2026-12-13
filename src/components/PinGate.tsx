import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck, ArrowRight } from 'lucide-react';
import type { CustomerConfig } from '../types/finance';
import { checkPinRateLimit } from '../lib/security';

interface PinGateProps {
  config: CustomerConfig;
  onUnlock: (pin: string) => Promise<{ ok: boolean; errorMg?: string }>;
}

export const PinGate: React.FC<PinGateProps> = ({ config, onUnlock }) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const limit = checkPinRateLimit(config.failedAttempts, config.lockedUntil, nowMs);

  useEffect(() => {
    if (limit.allowed) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [limit.allowed]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!limit.allowed) return;
    if (!pin.trim()) {
      setError('Ampidiro ny teny miafina azafady.');
      return;
    }
    setSubmitting(true);
    setError(null);
    const res = await onUnlock(pin.trim());
    setSubmitting(false);
    if (!res.ok) {
      setError(res.errorMg || 'Diso ny teny miafina.');
      setPin('');
      setNowMs(Date.now());
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-700 text-white">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">TantanaVola</h1>
            <p className="text-xs text-slate-500">
              {config.customerName} · {config.customerId}
            </p>
          </div>
        </div>

        <h2 className="mt-6 text-lg font-semibold text-slate-900">
          Fanamarinana teny miafina
        </h2>
        <p className="mt-1.5 text-sm text-slate-600">
          Mba hiarovana ny mombamomba ny volanao, ampidiro ny kaody miafina alohan’ny hijerena ny angona.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label
              htmlFor="pin-unlock-input"
              className="block text-sm font-medium text-slate-700"
            >
              Teny miafina (isa na teny)
            </label>
            <input
              id="pin-unlock-input"
              type="password"
              autoFocus
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              disabled={!limit.allowed || submitting}
              placeholder="Ampidiro eto ny kaody miafina"
              className="mt-1.5 w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15 disabled:bg-slate-100"
            />
          </div>

          {!limit.allowed && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
            >
              Voahidy vetivety ny fidirana noho ny fanandramana diso matetika. Andraso{' '}
              <span className="font-mono font-semibold tabular-nums">
                {limit.lockedSecondsRemaining} segondra
              </span>
              .
            </div>
          )}

          {error && limit.allowed && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
            >
              {error} (Fanandramana sisa: {limit.remainingAttempts})
            </div>
          )}

          <button
            type="submit"
            disabled={!limit.allowed || submitting}
            className="flex w-full min-h-[44px] items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-50"
          >
            <span>{submitting ? 'Manamarina...' : 'Hanokatra ny kaonty'}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        <div className="mt-6 flex items-center gap-2 border-t border-slate-100 pt-4 text-xs text-slate-500">
          <ShieldCheck className="h-4 w-4 text-teal-700 shrink-0" />
          <span>
            Voamarina amin’ny fomba miafina voasivana eto amin’ny fitaovanao sy ny tahiry manokana.
          </span>
        </div>
      </div>
    </div>
  );
};
