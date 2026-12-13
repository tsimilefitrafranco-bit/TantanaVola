import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Bell,
  Check,
  Cloud,
  Copy,
  Download,
  KeyRound,
  Link2,
  RefreshCw,
  Shield,
  Upload,
  UserPlus,
} from 'lucide-react';
import type {
  CustomerConfig,
  LedgerData,
  NotificationSettings,
  SyncOperation,
  UserProfile,
} from '../types/finance';
import { APPS_SCRIPT_CODE_GS } from '../lib/appsScriptTemplate';
import {
  encodeCustomerLinkPayload,
  isCustomerIdValid,
  isWebAppUrlValid,
} from '../lib/security';
import { ConfirmDialog } from './ConfirmDialog';

interface SettingsViewProps {
  activeConfig: CustomerConfig;
  allConfigs: CustomerConfig[];
  ledger: LedgerData;
  pendingOps: SyncOperation[];
  sessionToken: string | null;
  onUpdateProfile: (profile: UserProfile) => void;
  onUpdateNotificationSettings: (settings: NotificationSettings) => void;
  onSaveCustomerConfig: (cfg: CustomerConfig) => Promise<void>;
  onSwitchCustomer: (customerId: string) => Promise<void>;
  onCreateCustomer: (
    customerId: string,
    customerName: string,
    mode: 'local' | 'gas',
    webAppUrl: string
  ) => Promise<void>;
  onSetPin: (pin: string | null) => Promise<void>;
  onTestGasPing: () => Promise<{ ok: boolean; msg: string }>;
  onInitGasDb: (pinForInit: string) => Promise<{ ok: boolean; msg: string }>;
  onSyncNow: () => Promise<{ ok: boolean; msg: string }>;
  onPullFromGas: () => Promise<{ ok: boolean; msg: string }>;
  onResetEmptyData: () => void;
  onImportBackupJson: (jsonText: string) => { ok: boolean; msg: string };
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  activeConfig,
  allConfigs,
  ledger,
  pendingOps,
  onUpdateProfile,
  onUpdateNotificationSettings,
  onSaveCustomerConfig,
  onSwitchCustomer,
  onCreateCustomer,
  onSetPin,
  onTestGasPing,
  onInitGasDb,
  onSyncNow,
  onPullFromGas,
  onResetEmptyData,
  onImportBackupJson,
}) => {
  // Profile
  const [fullName, setFullName] = useState(ledger.profile.fullName);
  const [household, setHousehold] = useState(ledger.profile.householdLabel);
  const [incomeTarget, setIncomeTarget] = useState(String(ledger.profile.monthlyIncomeTarget));
  const [savingsTarget, setSavingsTarget] = useState(String(ledger.profile.monthlySavingsTarget));

  // GAS Config
  const [mode, setMode] = useState<'local' | 'gas'>(activeConfig.mode);
  const [webAppUrl, setWebAppUrl] = useState(activeConfig.webAppUrl);
  const [customerName, setCustomerName] = useState(activeConfig.customerName);
  const [gasStatusMsg, setGasStatusMsg] = useState<string | null>(null);
  const [gasBusy, setGasBusy] = useState(false);

  // PIN Security
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinMsg, setPinMsg] = useState<string | null>(null);

  // New Customer
  const [newCustId, setNewCustId] = useState('');
  const [newCustName, setNewCustName] = useState('');
  const [newCustMode, setNewCustMode] = useState<'local' | 'gas'>('local');
  const [newCustUrl, setNewCustUrl] = useState('');
  const [custMsg, setCustMsg] = useState<string | null>(null);

  // Code.gs & QR Code
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [qrSvg, setQrSvg] = useState<string>('');
  const [showCodeModal, setShowCodeModal] = useState(false);

  // Backup/Restore
  const [confirmAction, setConfirmAction] = useState<'reset' | null>(null);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);

  useEffect(() => {
    setMode(activeConfig.mode);
    setWebAppUrl(activeConfig.webAppUrl);
    setCustomerName(activeConfig.customerName);
  }, [activeConfig]);

  const personalUrl = (() => {
    const encoded = encodeCustomerLinkPayload({
      v: 1,
      cid: activeConfig.customerId,
      name: customerName || activeConfig.customerName,
      mode,
      url: mode === 'gas' ? webAppUrl : undefined,
    });
    const base =
      typeof window !== 'undefined'
        ? `${window.location.origin}${window.location.pathname}`
        : 'https://tantanavola.app/';
    return `${base}?c=${encoded}`;
  })();

  useEffect(() => {
    QRCode.toString(personalUrl, { type: 'svg', width: 168, margin: 1 })
      .then((svg) => setQrSvg(svg))
      .catch(() => setQrSvg(''));
  }, [personalUrl]);

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateProfile({
      fullName: fullName.trim() || 'Mpampiasa',
      householdLabel: household.trim() || 'Tokantrano',
      monthlyIncomeTarget: Math.max(0, Number(incomeTarget) || 0),
      monthlySavingsTarget: Math.max(0, Number(savingsTarget) || 0),
    });
    setGasStatusMsg('Voatahiry ny mombamomba anao.');
  };

  const handleSaveGasConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'gas' && !isWebAppUrlValid(webAppUrl)) {
      setGasStatusMsg(
        'Tsy ara-dalàna ny adiresy HTTPS Google Apps Script (tokony hanomboka amin’ny https://script.google.com/...).'
      );
      return;
    }
    await onSaveCustomerConfig({
      ...activeConfig,
      customerName: customerName.trim() || activeConfig.customerName,
      mode,
      webAppUrl: mode === 'gas' ? webAppUrl.trim() : '',
      updatedAt: new Date().toISOString(),
    });
    setGasStatusMsg('Voatahiry ny fandrindrana ny tahiry.');
  };

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPin.trim().length < 4) {
      setPinMsg('Tokony ho litera na isa 4 fara-fahakeliny ny teny miafina.');
      return;
    }
    if (newPin !== confirmPin) {
      setPinMsg('Tsy mitovy ny teny miafina roa nampidirinao.');
      return;
    }
    await onSetPin(newPin.trim());
    setNewPin('');
    setConfirmPin('');
    setPinMsg('Voatahiry sy voaaro ny teny miafina vaovao.');
  };

  const handleCreateCustomerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isCustomerIdValid(newCustId)) {
      setCustMsg('Litera, isa, « - » na « _ » ihany (3 hatramin’ny 48 tarehin-tsoratra).');
      return;
    }
    if (!newCustName.trim()) {
      setCustMsg('Soraty ny anaran’ny mpanjifa.');
      return;
    }
    if (newCustMode === 'gas' && !isWebAppUrlValid(newCustUrl)) {
      setCustMsg('Tsy ara-dalàna ny adiresy Google Apps Script.');
      return;
    }
    await onCreateCustomer(
      newCustId.trim(),
      newCustName.trim(),
      newCustMode,
      newCustUrl.trim()
    );
    setNewCustId('');
    setNewCustName('');
    setNewCustUrl('');
    setCustMsg('Voaforona sy nosokafana ny kaonty mpanjifa vaovao.');
  };

  const handleRequestBrowserNotifications = async () => {
    if (typeof Notification === 'undefined') {
      setGasStatusMsg('Tsy manohana fampahatsiahivana eo amin’ny fitetezana ity fitaovana ity.');
      return;
    }
    const perm = await Notification.requestPermission();
    onUpdateNotificationSettings({
      ...ledger.notificationsSettings,
      pushEnabled: perm === 'granted',
    });
    setGasStatusMsg(
      perm === 'granted'
        ? 'Efa nekena ny fampahatsiahivana eo amin’ny fitaovana.'
        : 'Tsy nekena ny fampahatsiahivana eo amin’ny fitaovana; mbola mandeha eto anatin’ny rindran-kajy ihany.'
    );
  };

  const handleDownloadCodeGs = () => {
    const blob = new Blob([APPS_SCRIPT_CODE_GS], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Code.gs';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportJsonBackup = () => {
    const payload = JSON.stringify(
      {
        customerId: activeConfig.customerId,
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
    a.download = `tantanavola-tahiry-${activeConfig.customerId}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = onImportBackupJson(String(reader.result || ''));
      setBackupMsg(res.msg);
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">
          Fandrindrana, Fiarovana ary Google Sheets
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Fiarovana amin’ny teny miafina, fampifandraisana amin’ny Google Drive sy Google Sheets manokana, fampahatsiahivana, ary fitahirizana.
        </p>
      </div>

      {gasStatusMsg && (
        <div
          role="status"
          className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-900"
        >
          {gasStatusMsg}
        </div>
      )}

      {/* Profile & Notification Settings */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleSaveProfile}
          className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
        >
          <h3 className="text-base font-semibold text-slate-900">
            Mombamomba ny mpampiasa
          </h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="prof-name" className="block text-xs font-medium text-slate-700">
                Anarana feno
              </label>
              <input
                id="prof-name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="prof-house" className="block text-xs font-medium text-slate-700">
                Tokantrano na asa
              </label>
              <input
                id="prof-house"
                type="text"
                value={household}
                onChange={(e) => setHousehold(e.target.value)}
                className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="prof-inc" className="block text-xs font-medium text-slate-700">
                Tanjona vola miditra isam-bolana (Ar)
              </label>
              <input
                id="prof-inc"
                type="number"
                min="0"
                value={incomeTarget}
                onChange={(e) => setIncomeTarget(e.target.value)}
                className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-300 px-3 font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="prof-sav" className="block text-xs font-medium text-slate-700">
                Tanjona tahiry isam-bolana (Ar)
              </label>
              <input
                id="prof-sav"
                type="number"
                min="0"
                value={savingsTarget}
                onChange={(e) => setSavingsTarget(e.target.value)}
                className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-300 px-3 font-mono text-sm"
              />
            </div>
          </div>
          <button
            type="submit"
            className="min-h-[40px] rounded-lg bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800"
          >
            Tehirizo ny mombamomba
          </button>
        </form>

        {/* Notifications Settings */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">
              Fandrindrana ny fampahatsiahivana
            </h3>
            <Bell className="h-4 w-4 text-slate-500" />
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
                className="mt-1 w-28 min-h-[38px] rounded-lg border border-slate-300 px-3 font-mono text-sm"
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
              <label key={key} className="flex items-center gap-2.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={ledger.notificationsSettings[key]}
                  onChange={(e) =>
                    onUpdateNotificationSettings({
                      ...ledger.notificationsSettings,
                      [key]: e.target.checked,
                    })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>

          <button
            type="button"
            onClick={handleRequestBrowserNotifications}
            className="min-h-[38px] rounded-lg border border-slate-200 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Hanome alalana fampahatsiahivana eo amin’ny fitaovana
          </button>
        </div>
      </div>

      {/* Client-Owned Google Sheets & Apps Script Configuration */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <Cloud className="h-5 w-5 text-teal-700" />
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Tahiry manokana eo amin’ny Google Sheets & Google Apps Script
              </h3>
              <p className="text-xs text-slate-500">
                Ny mpanjifa tsirairay dia manana ny takelaka Google Sheets sy ny lohamilina manokana ao amin’ny kaonty Google-ny.
              </p>
            </div>
          </div>
          <div className="text-xs text-slate-600">
            Kaonty miasa: <span className="font-mono font-semibold">{activeConfig.customerId}</span> ·
            Fiandrasana fampifanarahana:{' '}
            <span className="font-mono font-semibold">{pendingOps.length}</span>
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

        <form onSubmit={handleSaveGasConfig} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="cfg-name" className="block text-xs font-medium text-slate-700">
                Anaran’ny kaonty mpanjifa
              </label>
              <input
                id="cfg-name"
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="cfg-mode" className="block text-xs font-medium text-slate-700">
                Fomba fitahirizana
              </label>
              <select
                id="cfg-mode"
                value={mode}
                onChange={(e) => setMode(e.target.value as 'local' | 'gas')}
                className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                <option value="local">Eto an-toerana (tsy mila aterineto)</option>
                <option value="gas">Google Sheets manokana (Apps Script)</option>
              </select>
            </div>
            <div>
              <label htmlFor="cfg-url" className="block text-xs font-medium text-slate-700">
                Adiresy Google Apps Script
              </label>
              <input
                id="cfg-url"
                type="url"
                value={webAppUrl}
                onChange={(e) => setWebAppUrl(e.target.value)}
                disabled={mode !== 'gas'}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-300 px-3 font-mono text-xs disabled:bg-slate-100"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              className="min-h-[38px] rounded-lg bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800"
            >
              Tehirizo ny fandrindrana
            </button>
            {mode === 'gas' && (
              <>
                <button
                  type="button"
                  disabled={gasBusy}
                  onClick={async () => {
                    setGasBusy(true);
                    const res = await onTestGasPing();
                    setGasStatusMsg(res.msg);
                    setGasBusy(false);
                  }}
                  className="min-h-[38px] rounded-lg border border-slate-200 px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Andramo ny fifandraisana
                </button>
                <button
                  type="button"
                  disabled={gasBusy}
                  onClick={async () => {
                    const pinForInit = newPin.trim() || '1234';
                    setGasBusy(true);
                    const res = await onInitGasDb(pinForInit);
                    setGasStatusMsg(res.msg);
                    setGasBusy(false);
                  }}
                  className="min-h-[38px] rounded-lg border border-teal-700 px-3.5 text-xs font-semibold text-teal-800 hover:bg-teal-50"
                >
                  Amboary ny takelaka Google Sheets
                </button>
                <button
                  type="button"
                  disabled={gasBusy}
                  onClick={async () => {
                    setGasBusy(true);
                    const res = await onSyncNow();
                    setGasStatusMsg(res.msg);
                    setGasBusy(false);
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Ampifanaraho izao</span>
                </button>
                <button
                  type="button"
                  disabled={gasBusy}
                  onClick={async () => {
                    setGasBusy(true);
                    const res = await onPullFromGas();
                    setGasStatusMsg(res.msg);
                    setGasBusy(false);
                  }}
                  className="min-h-[38px] rounded-lg border border-slate-200 px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Hisintona avy any amin’ny Google Sheets
                </button>
              </>
            )}
          </div>
        </form>

        {/* Step-by-step Onboarding & Code.gs download */}
        <div className="border-t border-slate-100 pt-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-slate-900">
              Torolalana fananganana Google Apps Script (Code.gs)
            </h4>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard?.writeText(APPS_SCRIPT_CODE_GS);
                  setCopiedCode(true);
                  setTimeout(() => setCopiedCode(false), 2000);
                }}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {copiedCode ? <Check className="h-3.5 w-3.5 text-teal-700" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedCode ? 'Voakopy' : 'Adikao ny Code.gs'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadCodeGs}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Alaivo ny rakitra Code.gs</span>
              </button>
              <button
                type="button"
                onClick={() => setShowCodeModal((v) => !v)}
                className="min-h-[36px] rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {showCodeModal ? 'Afeno ny kaody' : 'Jereo ny kaody'}
              </button>
            </div>
          </div>
          <ol className="list-decimal pl-5 space-y-1 text-xs text-slate-600">
            <li>Sokafy ny Google Drive-nao ary mamorona Google Sheets vaovao na mandehana any amin’ny Apps Script.</li>
            <li>Adikao ao anatin’ny tetikasa Apps Script ny kaody « Code.gs » eto ambony.</li>
            <li>Avoahy ho fampiharana an-tranonkala (mandeha amin’ny anaranao, misokatra ho an’ny fampiharana — voaaro amin’ny teny miafina sy famantarana mpanjifa ao anatiny).</li>
            <li>Ampidiro eto ny adiresy azo ary tsindrio ny « Amboary ny takelaka Google Sheets ».</li>
          </ol>

          {showCodeModal && (
            <pre className="max-h-64 overflow-auto rounded-lg border border-slate-200 bg-slate-900 p-4 font-mono text-xs text-slate-100">
              {APPS_SCRIPT_CODE_GS}
            </pre>
          )}
        </div>
      </div>

      {/* Personal Access Link, QR Code & Multi-Customer Switcher */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-teal-700" />
            <h3 className="text-base font-semibold text-slate-900">
              Rohy manokana sy kaody QR ho an’ny mpanjifa
            </h3>
          </div>
          <p className="text-xs text-slate-600">
            Manamora ny fidirana amin’ny fitaovana hafa ity rohy ity (tsy misy teny miafina mihitsy ao anatiny; mbola takiana ny teny miafina rehefa misokatra).
          </p>

          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
            {qrSvg && (
              <div
                className="rounded-xl border border-slate-200 bg-white p-2 shrink-0"
                dangerouslySetInnerHTML={{ __html: qrSvg }}
                aria-label="Kaody QR ho an’ny fidirana manokana"
              />
            )}
            <div className="min-w-0 flex-1 space-y-2 w-full">
              <label htmlFor="personal-url" className="block text-xs font-medium text-slate-700">
                Rohy fidirana manokana
              </label>
              <input
                id="personal-url"
                type="text"
                readOnly
                value={personalUrl}
                className="w-full min-h-[38px] rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-700"
              />
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard?.writeText(personalUrl);
                  setCopiedLink(true);
                  setTimeout(() => setCopiedLink(false), 2000);
                }}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {copiedLink ? <Check className="h-3.5 w-3.5 text-teal-700" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedLink ? 'Voakopy ny rohy' : 'Adikao ny rohy'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Security PIN */}
        <form
          onSubmit={handlePinSubmit}
          className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-teal-700" />
              <h3 className="text-base font-semibold text-slate-900">
                Fiarovana amin’ny teny miafina
              </h3>
            </div>
            <span className="text-xs font-medium text-slate-600">
              {activeConfig.pinEnabled ? 'Miasa ankehitriny' : 'Tsy mbola napetraka'}
            </span>
          </div>

          {pinMsg && (
            <p role="status" className="text-xs font-medium text-teal-800">
              {pinMsg}
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="pin-new" className="block text-xs font-medium text-slate-700">
                Teny miafina vaovao
              </label>
              <input
                id="pin-new"
                type="password"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                placeholder="4 hatramin’ny 16 tarehin-tsoratra"
                className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="pin-confirm" className="block text-xs font-medium text-slate-700">
                Hamafiso ny teny miafina
              </label>
              <input
                id="pin-confirm"
                type="password"
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value)}
                className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Apetraho na ovao ny teny miafina</span>
            </button>
            {activeConfig.pinEnabled && (
              <button
                type="button"
                onClick={async () => {
                  await onSetPin(null);
                  setPinMsg('Nesorina ny hidy teny miafina.');
                }}
                className="min-h-[38px] rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Esory ny hidy
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Multi-Customer Switcher & Backup */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-teal-700" />
            <h3 className="text-base font-semibold text-slate-900">
              Kaonty mpanjifa mitokana (Fiarovana fanavahana)
            </h3>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-700">Safidio ny kaonty mpanjifa:</p>
            <div className="flex flex-wrap gap-2">
              {allConfigs.map((cfg) => (
                <button
                  key={cfg.customerId}
                  type="button"
                  onClick={() => onSwitchCustomer(cfg.customerId)}
                  className={`min-h-[36px] rounded-lg border px-3 text-xs font-medium ${
                    cfg.customerId === activeConfig.customerId
                      ? 'border-teal-700 bg-teal-50 text-teal-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {cfg.customerName} ({cfg.customerId})
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleCreateCustomerSubmit} className="space-y-3 border-t border-slate-100 pt-4">
            <p className="text-xs font-semibold text-slate-800">Hanampy mpanjifa vaovao mitokana</p>
            {custMsg && (
              <p role="status" className="text-xs font-medium text-teal-800">
                {custMsg}
              </p>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="text"
                value={newCustId}
                onChange={(e) => setNewCustId(e.target.value)}
                placeholder="Famantarana (oh: mpanjifa-b)"
                aria-label="Famantarana mpanjifa vaovao"
                className="min-h-[38px] rounded-lg border border-slate-300 px-3 font-mono text-xs"
              />
              <input
                type="text"
                value={newCustName}
                onChange={(e) => setNewCustName(e.target.value)}
                placeholder="Anaran’ny mpanjifa"
                aria-label="Anaran’ny mpanjifa vaovao"
                className="min-h-[38px] rounded-lg border border-slate-300 px-3 text-xs"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <select
                value={newCustMode}
                onChange={(e) => setNewCustMode(e.target.value as 'local' | 'gas')}
                aria-label="Fomba fitahirizana mpanjifa vaovao"
                className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
              >
                <option value="local">Tahiry eto an-toerana</option>
                <option value="gas">Google Sheets manokana</option>
              </select>
              {newCustMode === 'gas' && (
                <input
                  type="url"
                  value={newCustUrl}
                  onChange={(e) => setNewCustUrl(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  aria-label="Adiresy Apps Script mpanjifa vaovao"
                  className="min-h-[38px] rounded-lg border border-slate-300 px-3 font-mono text-xs"
                />
              )}
            </div>
            <button
              type="submit"
              className="min-h-[38px] rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Mamorona kaonty vaovao
            </button>
          </form>
        </div>

        {/* Data Portability, Backup & Sample Data */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <h3 className="text-base font-semibold text-slate-900">
            Tahiry fiarovana sy fanombohana
          </h3>
          <p className="text-xs text-slate-600">
            Azonao atao ny mitahiry dika mitovy amin’ny angonao manontolo na mamerina izany amin’ny fotoana rehetra.
          </p>
          {backupMsg && (
            <p role="status" className="text-xs font-medium text-teal-800">
              {backupMsg}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleExportJsonBackup}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Alaivo ny tahiry fiarovana</span>
            </button>

            <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              <Upload className="h-3.5 w-3.5" />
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
              className="min-h-[38px] rounded-lg border border-red-200 px-3.5 text-xs font-medium text-red-700 hover:bg-red-50"
            >
              Hanadio tanteraka ny kaonty
            </button>
          </div>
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
