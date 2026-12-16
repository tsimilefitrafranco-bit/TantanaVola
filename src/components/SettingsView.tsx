import React, { useEffect, useState } from 'react';
import {
  Bell,
  Cloud,
  Download,
  KeyRound,
  LogOut,
  RefreshCw,
  Shield,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import type {
  AuthenticatedUser,
  CustomerConfig,
  LedgerData,
  NotificationSettings,
  SyncOperation,
  UserProfile,
} from '../types/finance';
import { changeOwnPassword } from '../lib/authClient';
import { ConfirmDialog } from './ConfirmDialog';

interface SettingsViewProps {
  authUser: AuthenticatedUser;
  activeConfig: CustomerConfig;
  ledger: LedgerData;
  pendingOps: SyncOperation[];
  onUpdateProfile: (profile: UserProfile) => void;
  onUpdateNotificationSettings: (settings: NotificationSettings) => void;
  onSetPin: (pin: string | null) => Promise<void>;
  onTestSyncPing: () => Promise<{ ok: boolean; msg: string }>;
  onSyncNow: () => Promise<{ ok: boolean; msg: string }>;
  onPullFromServer: () => Promise<{ ok: boolean; msg: string }>;
  onUserUpdated: (user: AuthenticatedUser) => Promise<void>;
  onResetEmptyData: () => void;
  onImportBackupJson: (jsonText: string) => { ok: boolean; msg: string };
  onLogout: () => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  authUser,
  activeConfig,
  ledger,
  pendingOps,
  onUpdateProfile,
  onUpdateNotificationSettings,
  onSetPin,
  onTestSyncPing,
  onSyncNow,
  onPullFromServer,
  onUserUpdated,
  onResetEmptyData,
  onImportBackupJson,
  onLogout,
}) => {
  // Profile
  const [fullName, setFullName] = useState(ledger.profile.fullName);
  const [household, setHousehold] = useState(ledger.profile.householdLabel);
  const [incomeTarget, setIncomeTarget] = useState(String(ledger.profile.monthlyIncomeTarget));
  const [savingsTarget, setSavingsTarget] = useState(String(ledger.profile.monthlySavingsTarget));

  // Status feedback
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);

  // Account Password Change
  const [currentPassword, setCurrentPassword] = useState('');
  const [newAcctPassword, setNewAcctPassword] = useState('');
  const [confirmAcctPassword, setConfirmAcctPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Secondary Device PIN Lock
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinMsg, setPinMsg] = useState<string | null>(null);

  // Backup/Restore
  const [confirmAction, setConfirmAction] = useState<'reset' | null>(null);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);

  useEffect(() => {
    setFullName(ledger.profile.fullName);
    setHousehold(ledger.profile.householdLabel);
    setIncomeTarget(String(ledger.profile.monthlyIncomeTarget));
    setSavingsTarget(String(ledger.profile.monthlySavingsTarget));
  }, [activeConfig.customerId, ledger.profile]);

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateProfile({
      fullName: fullName.trim() || 'Mpampiasa',
      householdLabel: household.trim() || 'Tokantrano',
      monthlyIncomeTarget: Math.max(0, Number(incomeTarget) || 0),
      monthlySavingsTarget: Math.max(0, Number(savingsTarget) || 0),
    });
    setStatusMsg('Voatahiry ny mombamomba anao.');
  };

  const handleChangeAccountPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordMsg(null);
    if (newAcctPassword.length < 8) {
      setPasswordMsg({
        ok: false,
        text: 'Tokony ho tarehin-tsoratra 8 fara-fahakeliny ny teny miafina vaovao.',
      });
      return;
    }
    if (newAcctPassword !== confirmAcctPassword) {
      setPasswordMsg({
        ok: false,
        text: 'Tsy mitovy ny teny miafina vaovao roa nampidirinao.',
      });
      return;
    }
    setPasswordBusy(true);
    const res = await changeOwnPassword({
      currentPassword,
      newPassword: newAcctPassword,
    });
    setPasswordBusy(false);
    if (!res.ok) {
      setPasswordMsg({
        ok: false,
        text: res.messageMg || 'Tsy nahomby ny fanovana teny miafina.',
      });
      return;
    }
    if (res.data?.user) {
      await onUserUpdated(res.data.user);
    }
    setCurrentPassword('');
    setNewAcctPassword('');
    setConfirmAcctPassword('');
    setPasswordMsg({
      ok: true,
      text: res.messageMg || 'Voasolo soa aman-tsara ny teny miafin’ny kaontinao.',
    });
  };

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPin.trim().length < 4) {
      setPinMsg('Tokony ho litera na isa 4 fara-fahakeliny ny kaody hidy.');
      return;
    }
    if (newPin !== confirmPin) {
      setPinMsg('Tsy mitovy ny kaody hidy roa nampidirinao.');
      return;
    }
    await onSetPin(newPin.trim());
    setNewPin('');
    setConfirmPin('');
    setPinMsg('Voatahiry ny kaody hidy fanampiny eo amin’ity fitaovana ity.');
  };

  const handleRequestBrowserNotifications = async () => {
    if (typeof Notification === 'undefined') {
      setStatusMsg('Tsy manohana fampahatsiahivana eo amin’ny fitetezana ity fitaovana ity.');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      onUpdateNotificationSettings({
        ...ledger.notificationsSettings,
        pushEnabled: perm === 'granted',
      });
      setStatusMsg(
        perm === 'granted'
          ? 'Efa nekena ny fampahatsiahivana eo amin’ny fitaovana.'
          : 'Tsy nekena ny fampahatsiahivana eo amin’ny fitaovana; mbola mandeha eto anatin’ny rindran-kajy ihany.'
      );
    } catch {
      setStatusMsg('Tsy afaka nangataka alalana fampahatsiahivana teto amin’ity fitetezana ity.');
    }
  };

  const handleExportJsonBackup = () => {
    const payload = JSON.stringify(
      {
        customerId: authUser.id,
        exportedAt: new Date().toISOString(),
        ledger,
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tantanavola-tahiry-${authUser.id}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = onImportBackupJson(String(reader.result || ''));
      setBackupMsg(res.msg);
    };
    reader.onerror = () => {
      setBackupMsg('Tsy afaka namaky ny rakitra tahiry.');
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-5 sm:space-y-7">
      <div className="min-w-0">
        <h2 className="tv-page-title">
          Fandrindrana, Fiarovana ary Tahiry
        </h2>
        <p className="mt-1 tv-page-desc">
          Mombamomba ny kaonty nahazo alalana, fanovana teny miafina, fampifanarahana eo amin’ny tahiry foibe TantanaVola, ary fitahirizana fiarovana.
        </p>
      </div>

      {statusMsg && (
        <div
          role="status"
          className="rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 sm:px-4 sm:py-3 text-xs sm:text-sm text-teal-900 break-words"
        >
          {statusMsg}
        </div>
      )}

      {/* Account License Summary & Logout */}
      <div className="tv-card flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 border border-teal-200 text-teal-800">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <p className="text-sm font-bold text-slate-900 break-words">
              {authUser.fullName}{' '}
              <span className="ml-1 inline-block rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-900">
                {authUser.role === 'admin' ? 'Mpitantana' : 'Mpanjifa nahazo alalana'}
              </span>
            </p>
            <p className="text-xs text-slate-600 font-mono break-all">{authUser.email}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void onLogout()}
          className="tv-btn-danger w-full sm:w-auto shrink-0"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          <span>Hivoaka</span>
        </button>
      </div>

      {/* Profile & Notification Settings */}
      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
        <form onSubmit={handleSaveProfile} className="tv-card space-y-4">
          <h3 className="tv-card-title">Mombamomba ny mpampiasa</h3>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-4">
            <div className="min-w-0">
              <label htmlFor="prof-name" className="block text-xs font-medium text-slate-700">
                Anarana feno
              </label>
              <input
                id="prof-name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="tv-input"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="prof-house" className="block text-xs font-medium text-slate-700">
                Tokantrano na asa
              </label>
              <input
                id="prof-house"
                type="text"
                value={household}
                onChange={(e) => setHousehold(e.target.value)}
                className="tv-input"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="prof-inc" className="block text-xs font-medium text-slate-700">
                Tanjona vola miditra isam-bolana (Ar)
              </label>
              <input
                id="prof-inc"
                type="number"
                min="0"
                value={incomeTarget}
                onChange={(e) => setIncomeTarget(e.target.value)}
                className="tv-input font-mono"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="prof-sav" className="block text-xs font-medium text-slate-700">
                Tanjona tahiry isam-bolana (Ar)
              </label>
              <input
                id="prof-sav"
                type="number"
                min="0"
                value={savingsTarget}
                onChange={(e) => setSavingsTarget(e.target.value)}
                className="tv-input font-mono"
              />
            </div>
          </div>
          <button type="submit" className="tv-btn-primary w-full sm:w-auto">
            Tehirizo ny mombamomba
          </button>
        </form>

        {/* Notifications Settings */}
        <div className="tv-card space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="tv-card-title">Fandrindrana ny fampahatsiahivana</h3>
            <Bell className="h-4 w-4 text-slate-500 shrink-0" />
          </div>

          <div className="space-y-3 text-sm">
            <div>
              <label htmlFor="notif-days" className="block text-xs font-medium text-slate-700">
                Fampahatsiahivana alohan’ny fe-potoana (andro)
              </label>
              <input
                id="notif-days"
                type="number"
                min="1"
                max="30"
                value={ledger.notificationsSettings.leadDays}
                onChange={(e) =>
                  onUpdateNotificationSettings({
                    ...ledger.notificationsSettings,
                    leadDays: Math.max(1, Math.min(30, Number(e.target.value) || 5)),
                  })
                }
                className="tv-input w-full sm:w-32 font-mono"
              />
            </div>

            {(
              [
                ['remindExpenses', 'Fampahatsiahivana fandaniana (hofa-trano, jiro, rano, fianarana)'],
                ['remindDebts', 'Fampahatsiahivana trosa haloaviko'],
                ['remindReceivables', 'Fampahatsiahivana vola mbola horaisina'],
                ['remindSavings', 'Fampahatsiahivana fanatratrarana tahiry'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer py-0.5">
                <input
                  type="checkbox"
                  checked={ledger.notificationsSettings[key]}
                  onChange={(e) =>
                    onUpdateNotificationSettings({
                      ...ledger.notificationsSettings,
                      [key]: e.target.checked,
                    })
                  }
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 shrink-0"
                />
                <span className="leading-snug">{label}</span>
              </label>
            ))}
          </div>

          <button
            type="button"
            onClick={handleRequestBrowserNotifications}
            className="tv-btn-secondary w-full sm:w-auto text-center"
          >
            Hanome alalana fampahatsiahivana eo amin’ny fitaovana
          </button>
        </div>
      </div>

      {/* Centralized TantanaVola Cloud Sync Status */}
      <div className="tv-card space-y-4">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5 min-w-0">
            <Cloud className="h-5 w-5 text-teal-700 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h3 className="tv-card-title">
                Fitahirizana an-tambajotra TantanaVola
              </h3>
              <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">
                Voatahiry sy mitokana ho an’ny kaontinao irery eo amin’ny lohamilina TantanaVola ny angonao rehetra, ary voatahiry eto an-toerana rehefa tsy misy aterineto.
              </p>
            </div>
          </div>
          <div className="min-w-0 max-w-full text-xs text-slate-600 rounded-lg bg-slate-50 border border-slate-200/80 px-3 py-2 break-words">
            Fiandrasana fampifanarahana:{' '}
            <span className="font-mono font-semibold text-slate-900">{pendingOps.length}</span>
            {activeConfig.lastSyncedAt && (
              <span>
                {' '}
                · Farany nifandrindra:{' '}
                <span className="font-mono">
                  {activeConfig.lastSyncedAt.slice(0, 16).replace('T', ' ')}
                </span>
              </span>
            )}
          </div>
        </div>

        {authUser.hasCentralSync && (
          <div className="grid grid-cols-1 sm:flex sm:flex-wrap sm:items-center gap-2">
            <button
              type="button"
              disabled={syncBusy}
              onClick={async () => {
                setSyncBusy(true);
                const res = await onTestSyncPing();
                setStatusMsg(res.msg);
                setSyncBusy(false);
              }}
              className="tv-btn-secondary w-full sm:w-auto"
            >
              Andramo ny fifandraisana
            </button>
            <button
              type="button"
              disabled={syncBusy}
              onClick={async () => {
                setSyncBusy(true);
                const res = await onSyncNow();
                setStatusMsg(res.msg);
                setSyncBusy(false);
              }}
              className="tv-btn-primary w-full sm:w-auto"
            >
              <RefreshCw className="h-3.5 w-3.5 shrink-0" />
              <span>Ampifanaraho izao</span>
            </button>
            <button
              type="button"
              disabled={syncBusy}
              onClick={async () => {
                setSyncBusy(true);
                const res = await onPullFromServer();
                setStatusMsg(res.msg);
                setSyncBusy(false);
              }}
              className="tv-btn-secondary w-full sm:w-auto"
            >
              Hisintona avy any amin’ny lohamilina
            </button>
          </div>
        )}
      </div>

      {/* Password & Security PIN */}
      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
        {/* Account Password Change */}
        <form onSubmit={handleChangeAccountPassword} className="tv-card space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-teal-700 shrink-0" />
            <h3 className="tv-card-title">Hanova ny teny miafin’ny kaonty</h3>
          </div>
          <p className="text-xs text-slate-600">
            Ovay eto ny teny miafina idiranao amin’ity kaonty ity.
          </p>

          {passwordMsg && (
            <p
              role={passwordMsg.ok ? 'status' : 'alert'}
              className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                passwordMsg.ok
                  ? 'border-teal-200 bg-teal-50 text-teal-900'
                  : 'border-red-200 bg-red-50 text-red-800'
              }`}
            >
              {passwordMsg.text}
            </p>
          )}

          <div className="space-y-3">
            <div className="min-w-0">
              <label htmlFor="acct-pw-current" className="block text-xs font-medium text-slate-700">
                Teny miafina ankehitriny
              </label>
              <input
                id="acct-pw-current"
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                className="tv-input"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label htmlFor="acct-pw-new" className="block text-xs font-medium text-slate-700">
                  Teny miafina vaovao
                </label>
                <input
                  id="acct-pw-new"
                  type="password"
                  required
                  minLength={8}
                  value={newAcctPassword}
                  onChange={(e) => setNewAcctPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder="Tarehin-tsoratra 8+"
                  className="tv-input"
                />
              </div>
              <div className="min-w-0">
                <label htmlFor="acct-pw-confirm" className="block text-xs font-medium text-slate-700">
                  Hamafiso ny vaovao
                </label>
                <input
                  id="acct-pw-confirm"
                  type="password"
                  required
                  minLength={8}
                  value={confirmAcctPassword}
                  onChange={(e) => setConfirmAcctPassword(e.target.value)}
                  autoComplete="new-password"
                  className="tv-input"
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={passwordBusy}
            className="tv-btn-primary w-full sm:w-auto"
          >
            {passwordBusy ? 'Manova...' : 'Ovao ny teny miafina'}
          </button>
        </form>

        {/* Secondary Device PIN Lock */}
        <form onSubmit={handlePinSubmit} className="tv-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Shield className="h-4 w-4 text-teal-700 shrink-0" />
              <h3 className="tv-card-title">Hidy fanampiny eo amin’ny fitaovana</h3>
            </div>
            <span className="rounded-md bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-700">
              {activeConfig.pinEnabled ? 'Miasa ankehitriny' : 'Tsy mbola napetraka'}
            </span>
          </div>

          {pinMsg && (
            <p role="status" className="text-xs font-medium text-teal-800">
              {pinMsg}
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <label htmlFor="pin-new" className="block text-xs font-medium text-slate-700">
                Kaody hidy vaovao
              </label>
              <input
                id="pin-new"
                type="password"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                placeholder="4 hatramin’ny 16 tarehin-tsoratra"
                className="tv-input"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="pin-confirm" className="block text-xs font-medium text-slate-700">
                Hamafiso ny kaody
              </label>
              <input
                id="pin-confirm"
                type="password"
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value)}
                className="tv-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2">
            <button type="submit" className="tv-btn-dark w-full sm:w-auto">
              <KeyRound className="h-3.5 w-3.5 shrink-0" />
              <span>Apetraho na ovao ny kaody hidy</span>
            </button>
            {activeConfig.pinEnabled && (
              <button
                type="button"
                onClick={async () => {
                  await onSetPin(null);
                  setPinMsg('Nesorina ny hidy fanampiny eo amin’ny fitaovana.');
                }}
                className="tv-btn-secondary w-full sm:w-auto"
              >
                Esory ny hidy
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Data Portability & Backup */}
      <div className="tv-card space-y-4">
        <h3 className="tv-card-title">Tahiry fiarovana sy fanadiovana</h3>
        <p className="text-xs text-slate-600">
          Azonao atao ny mitahiry dika mitovy amin’ny angonao manontolo na mamerina izany amin’ny fotoana rehetra.
        </p>
        {backupMsg && (
          <p role="status" className="text-xs font-medium text-teal-800">
            {backupMsg}
          </p>
        )}
        <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExportJsonBackup}
            className="tv-btn-secondary w-full sm:w-auto"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span>Alaivo ny tahiry fiarovana</span>
          </button>

          <label className="tv-btn-secondary w-full sm:w-auto cursor-pointer">
            <Upload className="h-3.5 w-3.5 shrink-0" />
            <span>Avereno avy amin’ny rakitra</span>
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleImportFile}
              className="sr-only"
            />
          </label>
        </div>

        <div className="border-t border-slate-100 pt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setConfirmAction('reset')}
            className="tv-btn-danger w-full sm:w-auto"
          >
            Hanadio tanteraka ny angona eto an-toerana
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmAction !== null}
        title="Hanadio tanteraka ny kaonty?"
        message="Hamafa ny firaketana rehetra eto amin’ity kaonty ity ary hanomboka madio."
        confirmLabel="Eny, tohizo"
        danger={true}
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => {
          if (confirmAction === 'reset') onResetEmptyData();
          setConfirmAction(null);
        }}
      />
    </div>
  );
};
