import React, { useState } from 'react';
import { ArrowRight, KeyRound, Lock, LogOut, ShieldCheck } from 'lucide-react';
import type { AuthenticatedUser } from '../types/finance';
import { changeOwnPassword } from '../lib/authClient';

interface ForcedPasswordChangeGateProps {
  user: AuthenticatedUser;
  onPasswordChanged: (updatedUser: AuthenticatedUser) => Promise<void>;
  onLogout: () => Promise<void>;
}

export const ForcedPasswordChangeGate: React.FC<ForcedPasswordChangeGateProps> = ({
  user,
  onPasswordChanged,
  onLogout,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!currentPassword) {
      setErrorMsg('Ampidiro ny teny miafina vonjimaika nampiasainao teo.');
      return;
    }
    if (newPassword.length < 8) {
      setErrorMsg('Tokony ho tarehin-tsoratra 8 fara-fahakeliny ny teny miafina vaovao.');
      return;
    }
    if (newPassword === currentPassword) {
      setErrorMsg('Tsy maintsy misafidy teny miafina vaovao hafa noho ny teny miafina vonjimaika ianao.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Tsy mitovy ny teny miafina vaovao roa nampidirinao.');
      return;
    }

    setBusy(true);
    const res = await changeOwnPassword({ currentPassword, newPassword });
    setBusy(false);

    if (!res.ok) {
      setErrorMsg(res.messageMg || 'Tsy nahomby ny fanovana teny miafina.');
      return;
    }

    const nextUser: AuthenticatedUser = res.data?.user ?? {
      ...user,
      mustChangePassword: false,
    };
    await onPasswordChanged(nextUser);
  };

  return (
    <div className="min-h-screen w-full max-w-full bg-slate-50 flex flex-col justify-center px-3 py-6 sm:px-6 sm:py-12">
      <div className="mx-auto w-full max-w-md min-w-0">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-8 shadow-sm space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-600 text-white">
                <KeyRound className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900">
                  Fanovana teny miafina voatery
                </h1>
                <p className="text-xs text-slate-500 truncate">{user.email}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void onLogout()}
              className="tv-btn-secondary min-h-[38px] px-3 text-xs shrink-0"
            >
              <LogOut className="h-3.5 w-3.5 shrink-0" />
              <span>Hivoaka</span>
            </button>
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950 leading-relaxed">
            Niditra tamin’ny teny miafina vonjimaika ianao. Noho ny fiarovana ny kaontinao dia tsy maintsy mamorona teny miafina manokana vaovao aloha vao afaka miditra amin’ny tahirim-bolanao.
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800 break-words"
            >
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="min-w-0">
              <label htmlFor="force-pw-cur" className="block text-xs font-medium text-slate-700">
                Teny miafina vonjimaika ankehitriny
              </label>
              <input
                id="force-pw-cur"
                type="password"
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="tv-input"
              />
            </div>

            <div className="min-w-0">
              <label htmlFor="force-pw-new" className="block text-xs font-medium text-slate-700">
                Teny miafina vaovao (8+ tarehin-tsoratra)
              </label>
              <input
                id="force-pw-new"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="tv-input"
              />
            </div>

            <div className="min-w-0">
              <label htmlFor="force-pw-confirm" className="block text-xs font-medium text-slate-700">
                Hamafiso ny teny miafina vaovao
              </label>
              <input
                id="force-pw-confirm"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="tv-input"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="tv-btn-primary w-full text-sm"
            >
              <Lock className="h-4 w-4 shrink-0" />
              <span>{busy ? 'Mitahiry...' : 'Tehirizo ary midira amin’ny TantanaVola'}</span>
              <ArrowRight className="h-4 w-4 shrink-0" />
            </button>
          </form>

          <div className="flex items-start gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
            <ShieldCheck className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" />
            <span>
              Avy hatrany dia voaaro sy mitokana ho anao irery ny angona ara-bolanao.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
