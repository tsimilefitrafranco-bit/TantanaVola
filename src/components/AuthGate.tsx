import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  UserPlus,
  WifiOff,
} from 'lucide-react';
import type { AuthenticatedUser } from '../types/finance';
import {
  bootstrapAdminAccount,
  loginWithEmailPassword,
  registerCustomerRequest,
  requestPasswordRecovery,
  resetPasswordWithToken,
} from '../lib/authClient';
import { useFormAutoScrollFocus } from '../hooks/useFormAutoScrollFocus';

interface AuthGateProps {
  isOnline: boolean;
  needsAdminSetup: boolean;
  initialResetToken?: string;
  initialMode?: 'login' | 'register';
  sessionNotice?: string | null;
  onBackToLanding?: () => void;
  onAuthenticated: (user: AuthenticatedUser) => Promise<void>;
  onAdminBootstrapped: (user: AuthenticatedUser) => Promise<void>;
}

type AuthScreenMode = 'login' | 'register' | 'forgot' | 'reset' | 'admin_setup';

export const AuthGate: React.FC<AuthGateProps> = ({
  isOnline,
  needsAdminSetup,
  initialResetToken,
  initialMode = 'login',
  sessionNotice,
  onBackToLanding,
  onAuthenticated,
  onAdminBootstrapped,
}) => {
  const [mode, setMode] = useState<AuthScreenMode>(
    initialResetToken ? 'reset' : initialMode
  );
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [setupKey, setSetupKey] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [sellerCode, setSellerCode] = useState('');
  const [resetToken, setResetToken] = useState(initialResetToken || '');

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(sessionNotice || null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [modeTrigger, setModeTrigger] = useState(0);

  const authFormRef = useFormAutoScrollFocus(
    true,
    `${mode}-${modeTrigger}`,
    { onlyScrollIfNeeded: true }
  );

  useEffect(() => {
    if (sessionNotice) {
      setErrorMsg(sessionNotice);
    }
  }, [sessionNotice]);

  useEffect(() => {
    if (initialResetToken) {
      setResetToken(initialResetToken);
      setMode('reset');
    }
  }, [initialResetToken]);

  useEffect(() => {
    if (!initialResetToken) {
      setMode((prev) =>
        prev === 'login' || prev === 'register' ? initialMode : prev
      );
    }
  }, [initialMode, initialResetToken]);

  const switchMode = (next: AuthScreenMode) => {
    setMode(next);
    setModeTrigger((n) => n + 1);
    setErrorMsg(null);
    setSuccessMsg(null);
    setPassword('');
    setConfirmPassword('');
    if (next !== 'admin_setup') {
      setSetupKey('');
    }
  };

  const handleAdminSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!setupKey.trim()) {
      setErrorMsg('Ampidiro ny kaody fananganana mpitantana avy amin’ny lohamilina.');
      return;
    }
    if (!email.trim() || !fullName.trim()) {
      setErrorMsg('Ampidiro ny anarana sy ny adiresy mailaka mpitantana.');
      return;
    }
    if (password.length < 8) {
      setErrorMsg('Tokony ho tarehin-tsoratra 8 fara-fahakeliny ny teny miafina.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Tsy mitovy ny teny miafina roa nampidirinao.');
      return;
    }

    setBusy(true);
    const res = await bootstrapAdminAccount({
      email: email.trim(),
      fullName: fullName.trim(),
      password,
      setupKey: setupKey.trim(),
    });
    setBusy(false);

    if (!res.ok || !res.data?.user) {
      setErrorMsg(res.messageMg || 'Tsy tontosa ny fananganana kaonty mpitantana.');
      return;
    }
    await onAdminBootstrapped(res.data.user);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!isOnline) {
      setErrorMsg(
        'Tsy misy aterineto — Mila miditra an-tambajotra aloha ianao hanamarinana ny kaonty.'
      );
      return;
    }
    if (!email.trim() || !password) {
      setErrorMsg('Ampidiro ny mailaka sy ny teny miafina.');
      return;
    }

    setBusy(true);
    const res = await loginWithEmailPassword({
      email: email.trim(),
      password,
    });
    setBusy(false);

    if (!res.ok || !res.data?.user) {
      setErrorMsg(res.messageMg || 'Tsy nahomby ny fidirana.');
      return;
    }

    await onAuthenticated(res.data.user);
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!fullName.trim() || !email.trim()) {
      setErrorMsg('Soraty ny anarana feno sy ny mailakao.');
      return;
    }
    if (password.length < 8) {
      setErrorMsg('Tokony ho tarehin-tsoratra 8 fara-fahakeliny ny teny miafina.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Tsy mitovy ny teny miafina roa nampidirinao.');
      return;
    }

    setBusy(true);
    const trimmedCode = sellerCode.trim().toUpperCase();
    const res = await registerCustomerRequest({
      email: email.trim(),
      fullName: fullName.trim(),
      password,
      ...(trimmedCode ? { sellerCode: trimmedCode } : {}),
    });
    setBusy(false);

    if (!res.ok) {
      setErrorMsg(res.messageMg || 'Tsy tontosa ny fangatahana kaonty.');
      return;
    }
    setPassword('');
    setConfirmPassword('');
    setSellerCode('');
    setSuccessMsg(
      res.messageMg ||
        'Voaray ny fangatahana. Mila fankatoavana avy amin’ny mpitantana aloha vao afaka miditra.'
    );
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!email.trim()) {
      setErrorMsg('Ampidiro ny adiresy mailakao.');
      return;
    }
    setBusy(true);
    const res = await requestPasswordRecovery(email.trim());
    setBusy(false);

    if (!res.ok) {
      setErrorMsg(res.messageMg || 'Tsy tontosa ny fangatahana.');
      return;
    }
    setSuccessMsg(
      res.messageMg ||
        'Voaray ny fangatahana. Raha manana kaody fanavaozana avy amin’ny mpitantana na mailaka ianao dia ampidiro etsy ambany.'
    );
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!resetToken.trim()) {
      setErrorMsg('Ampidiro ny kaody fanavaozana teny miafina.');
      return;
    }
    if (password.length < 8) {
      setErrorMsg('Tokony ho tarehin-tsoratra 8 fara-fahakeliny ny teny miafina vaovao.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Tsy mitovy ny teny miafina roa nampidirinao.');
      return;
    }

    setBusy(true);
    const res = await resetPasswordWithToken({
      token: resetToken.trim(),
      newPassword: password,
    });
    setBusy(false);

    if (!res.ok) {
      setErrorMsg(res.messageMg || 'Tsy manan-kery na efa tapitra ny kaody fanavaozana.');
      return;
    }
    setPassword('');
    setConfirmPassword('');
    setResetToken('');
    setMode('login');
    setSuccessMsg(
      res.messageMg || 'Voaova ny teny miafinao. Afaka miditra amin’ny kaontinao ianao izao.'
    );
  };

  return (
    <div className="min-h-screen w-full max-w-full bg-slate-50 flex flex-col justify-center px-3 py-6 sm:px-6 sm:py-12">
      <div className="mx-auto w-full max-w-md min-w-0">
        {onBackToLanding && (
          <div className="mb-3">
            <button
              type="button"
              onClick={onBackToLanding}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-200/60 hover:text-slate-900"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span>Hiverina any amin’ny fandraisana</span>
            </button>
          </div>
        )}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-8 shadow-sm space-y-5">
          {/* Header */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white">
              <Lock className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
                TantanaVola
              </h1>
              <p className="text-xs text-slate-500 break-words">
                Fitantanana vola manokana — Fidirana voaaro ho an’ny mpanjifa nahazo alalana
              </p>
            </div>
          </div>

          {!isOnline && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900"
            >
              <WifiOff className="h-4 w-4 shrink-0 mt-0.5" />
              <span className="break-words">
                Tsy misy aterineto ankehitriny. Mila aterineto aloha ny fidirana voalohany na ny fanamarinana alalana.
              </span>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800 break-words"
            >
              {errorMsg}
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="rounded-lg border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-xs font-medium text-teal-900 break-words"
            >
              {successMsg}
            </div>
          )}

          {mode === 'admin_setup' && needsAdminSetup ? (
            <form ref={authFormRef} onSubmit={handleAdminSetupSubmit} className="space-y-4">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 py-1"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Hiverina amin’ny fidirana</span>
              </button>

              <div className="rounded-lg border border-teal-200 bg-teal-50/70 p-3 text-xs text-teal-900 space-y-1">
                <p className="font-semibold">Fananganana mpitantana fototra (mila kaody lohamilina)</p>
                <p className="text-teal-800 break-words">
                  Ny tompon’ny lohamilina manana ny <span className="font-mono font-semibold">ADMIN_SETUP_KEY</span> ihany no afaka mamorona ny kaonty mpitantana voalohany.
                </p>
              </div>

              <div className="min-w-0">
                <label htmlFor="setup-key" className="block text-xs font-medium text-slate-700">
                  Kaody fananganana avy amin’ny lohamilina (ADMIN_SETUP_KEY)
                </label>
                <input
                  id="setup-key"
                  type="password"
                  required
                  autoComplete="off"
                  value={setupKey}
                  onChange={(e) => setSetupKey(e.target.value)}
                  placeholder="Ampidiro ny kaody avy amin’ny lohamilina"
                  className="tv-input font-mono text-xs"
                />
              </div>

              <div className="min-w-0">
                <label htmlFor="setup-name" className="block text-xs font-medium text-slate-700">
                  Anaran’ny mpitantana
                </label>
                <input
                  id="setup-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Anarana feno"
                  className="tv-input"
                />
              </div>

              <div className="min-w-0">
                <label htmlFor="setup-email" className="block text-xs font-medium text-slate-700">
                  Mailaka mpitantana
                </label>
                <input
                  id="setup-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="mpitantana@ohatra.mg"
                  className="tv-input"
                />
              </div>

              <div className="min-w-0">
                <label htmlFor="setup-pass" className="block text-xs font-medium text-slate-700">
                  Teny miafina (8 tarehin-tsoratra farafahakeliny)
                </label>
                <input
                  id="setup-pass"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="tv-input"
                />
              </div>

              <div className="min-w-0">
                <label htmlFor="setup-confirm" className="block text-xs font-medium text-slate-700">
                  Hamafiso ny teny miafina
                </label>
                <input
                  id="setup-confirm"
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
                <span>{busy ? 'Manangana...' : 'Hanangana ny kaonty mpitantana'}</span>
                <ArrowRight className="h-4 w-4 shrink-0" />
              </button>
            </form>
          ) : (
            <>
              {/* Mode Switcher Tabs for Login / Register */}
              {(mode === 'login' || mode === 'register') && (
                <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className={`min-h-[40px] rounded-md px-2 py-1.5 text-xs font-semibold transition-colors ${
                      mode === 'login'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'bg-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Hiditra
                  </button>
                  <button
                    type="button"
                    onClick={() => switchMode('register')}
                    className={`min-h-[40px] rounded-md px-2 py-1.5 text-xs font-semibold transition-colors ${
                      mode === 'register'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'bg-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Hangataka kaonty
                  </button>
                </div>
              )}

              {mode === 'login' && (
                <form ref={authFormRef} onSubmit={handleLoginSubmit} className="space-y-4">
                  <div className="min-w-0">
                    <label htmlFor="auth-email" className="block text-xs font-medium text-slate-700">
                      Adiresy mailaka
                    </label>
                    <input
                      id="auth-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="anarana@ohatra.mg"
                      className="tv-input"
                    />
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <label htmlFor="auth-password" className="block text-xs font-medium text-slate-700">
                        Teny miafina
                      </label>
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        className="text-xs font-medium text-teal-800 hover:underline py-1"
                      >
                        Adino ny teny miafina?
                      </button>
                    </div>
                    <input
                      id="auth-password"
                      type="password"
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="tv-input"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="tv-btn-primary w-full text-sm"
                  >
                    <span>{busy ? 'Manamarina...' : 'Hiditra ao amin’ny TantanaVola'}</span>
                    <ArrowRight className="h-4 w-4 shrink-0" />
                  </button>
                </form>
              )}

              {mode === 'register' && (
                <form ref={authFormRef} onSubmit={handleRegisterSubmit} className="space-y-4">
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Ho an’ny mpanjifa efa nividy ny fampiharana: rehefa vita ny fangatahana dia mila fankatoavana avy amin’ny mpitantana aloha vao misokatra ny fidirana.
                  </p>

                  <div className="min-w-0">
                    <label htmlFor="reg-name" className="block text-xs font-medium text-slate-700">
                      Anarana feno
                    </label>
                    <input
                      id="reg-name"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Ohatra: Ravo Andriamanalina"
                      className="tv-input"
                    />
                  </div>

                  <div className="min-w-0">
                    <label htmlFor="reg-email" className="block text-xs font-medium text-slate-700">
                      Adiresy mailaka
                    </label>
                    <input
                      id="reg-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="anarana@ohatra.mg"
                      className="tv-input"
                    />
                  </div>

                  <div className="min-w-0">
                    <label htmlFor="reg-pass" className="block text-xs font-medium text-slate-700">
                      Teny miafina (8 tarehin-tsoratra farafahakeliny)
                    </label>
                    <input
                      id="reg-pass"
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="tv-input"
                    />
                  </div>

                  <div className="min-w-0">
                    <label htmlFor="reg-confirm" className="block text-xs font-medium text-slate-700">
                      Hamafiso ny teny miafina
                    </label>
                    <input
                      id="reg-confirm"
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="tv-input"
                    />
                  </div>

                  <div className="min-w-0">
                    <label htmlFor="reg-seller-code" className="block text-xs font-medium text-slate-700">
                      Kaodin’ny mpivarotra (raha misy)
                    </label>
                    <input
                      id="reg-seller-code"
                      type="text"
                      autoComplete="off"
                      value={sellerCode}
                      onChange={(e) => setSellerCode(e.target.value)}
                      placeholder="Ohatra: TV-AB12-CD34 (tsy voatery)"
                      className="tv-input font-mono uppercase"
                    />
                    <p className="mt-1 text-[11px] text-slate-500">
                      Avelao ho foana raha nividy na nahita ny TantanaVola tsy miankina tamin’ny mpivarotra ianao.
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="tv-btn-primary w-full text-sm"
                  >
                    <UserPlus className="h-4 w-4 shrink-0" />
                    <span>{busy ? 'Mandefa...' : 'Alefa ny fangatahana kaonty'}</span>
                  </button>
                </form>
              )}

              {mode === 'forgot' && (
                <form ref={authFormRef} onSubmit={handleForgotSubmit} className="space-y-4">
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 py-1"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Hiverina amin’ny fidirana</span>
                  </button>

                  <div className="space-y-1.5">
                    <h2 className="text-sm font-bold text-slate-900">
                      Fanavaozana teny miafina
                    </h2>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Soraty eto ny adiresy mailakao handefasana fangatahana. Raha tsy mbola voarindra ny fandefasana mailaka mandeha ho azy dia azonao atao koa ny mangataka teny miafina vonjimaika na rohy fanavaozana amin’ny mpitantana TantanaVola.
                    </p>
                  </div>

                  <div className="min-w-0">
                    <label htmlFor="forgot-email" className="block text-xs font-medium text-slate-700">
                      Adiresy mailaka
                    </label>
                    <input
                      id="forgot-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="anarana@ohatra.mg"
                      className="tv-input"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="tv-btn-primary w-full text-sm"
                  >
                    <Mail className="h-4 w-4 shrink-0" />
                    <span>{busy ? 'Mandefa...' : 'Handefa fangatahana fanavaozana'}</span>
                  </button>

                  <div className="border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() => switchMode('reset')}
                      className="tv-btn-secondary w-full text-xs"
                    >
                      <KeyRound className="h-3.5 w-3.5 shrink-0" />
                      <span>Efa manana kaody fanavaozana aho</span>
                    </button>
                  </div>
                </form>
              )}

              {mode === 'reset' && (
                <form ref={authFormRef} onSubmit={handleResetSubmit} className="space-y-4">
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 py-1"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Hiverina amin’ny fidirana</span>
                  </button>

                  <div className="space-y-1">
                    <h2 className="text-sm font-bold text-slate-900">
                      Hametraka teny miafina vaovao
                    </h2>
                    <p className="text-xs text-slate-600">
                      Ampidiro ny kaody fanavaozana sy ny teny miafina vaovao (8 tarehin-tsoratra farafahakeliny).
                    </p>
                  </div>

                  <div className="min-w-0">
                    <label htmlFor="reset-token" className="block text-xs font-medium text-slate-700">
                      Kaody fanavaozana
                    </label>
                    <input
                      id="reset-token"
                      type="text"
                      required
                      value={resetToken}
                      onChange={(e) => setResetToken(e.target.value)}
                      placeholder="Kaody avy amin’ny rohy na mpitantana"
                      className="tv-input font-mono text-xs"
                    />
                  </div>

                  <div className="min-w-0">
                    <label htmlFor="reset-pass" className="block text-xs font-medium text-slate-700">
                      Teny miafina vaovao
                    </label>
                    <input
                      id="reset-pass"
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="tv-input"
                    />
                  </div>

                  <div className="min-w-0">
                    <label htmlFor="reset-confirm" className="block text-xs font-medium text-slate-700">
                      Hamafiso ny teny miafina vaovao
                    </label>
                    <input
                      id="reset-confirm"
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
                    <KeyRound className="h-4 w-4 shrink-0" />
                    <span>{busy ? 'Manova...' : 'Tehirizo ny teny miafina vaovao'}</span>
                  </button>
                </form>
              )}

              {needsAdminSetup && mode === 'login' && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 space-y-2">
                  <p className="leading-relaxed break-words">
                    Mbola tsy misy mpitantana voafaritra ao amin’ny lohamilina. Ampidiro <span className="font-mono">ADMIN_EMAIL</span> sy <span className="font-mono">ADMIN_PASSWORD</span> eo amin’ny lohamilina, na ampiasao ny kaody fananganana tokana.
                  </p>
                  <button
                    type="button"
                    onClick={() => switchMode('admin_setup')}
                    className="text-xs font-semibold text-teal-800 hover:underline py-0.5 text-left"
                  >
                    Fananganana mpitantana (mila kaody lohamilina)
                  </button>
                </div>
              )}
            </>
          )}

          <div className="flex items-start gap-2 border-t border-slate-100 pt-4 text-xs text-slate-500">
            <ShieldCheck className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" />
            <span className="leading-relaxed">
              Voaaro eo amin’ny lohamilina ny fanamarinana alalana, ary mitokana tanteraka ny angon’ny mpanjifa tsirairay.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
