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

  useEffect(() => {
    setFullName(ledger.profile.fullName);
    setHousehold(ledger.profile.householdLabel);
    setIncomeTarget(String(ledger.profile.monthlyIncomeTarget));
    setSavingsTarget(String(ledger.profile.monthlySavingsTarget));
  }, [activeConfig.customerId, ledger.profile]);

  const copyTextSafely = async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback for restricted iframes or non-HTTPS origins
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(ta);
      return copied;
    } catch {
      return false;
    }
  };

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
    try {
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
    } catch {
      setGasStatusMsg('Tsy afaka nangataka alalana fampahatsiahivana teto amin’ity fitetezana ity.');
    }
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
          Fandrindrana, Fiarovana ary Google Sheets
        </h2>
        <p className="mt-1 tv-page-desc">
          Fiarovana amin’ny teny miafina, fampifandraisana amin’ny Google Drive sy Google Sheets manokana, fampahatsiahivana, ary fitahirizana.
        </p>
      </div>

      {gasStatusMsg && (
        <div
          role="status"
          className="rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 sm:px-4 sm:py-3 text-xs sm:text-sm text-teal-900 break-words"
        >
          {gasStatusMsg}
        </div>
      )}

      {/* Profile & Notification Settings */}
      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleSaveProfile}
          className="tv-card space-y-4"
        >
          <h3 className="tv-card-title">
            Mombamomba ny mpampiasa
          </h3>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-4">
            <div>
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
            <div>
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
                className="tv-input font-mono"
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
                className="tv-input font-mono"
              />
            </div>
          </div>
          <button
            type="submit"
            className="tv-btn-primary w-full sm:w-auto"
          >
            Tehirizo ny mombamomba
          </button>
        </form>

        {/* Notifications Settings */}
        <div className="tv-card space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="tv-card-title">
              Fandrindrana ny fampahatsiahivana
            </h3>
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

      {/* Client-Owned Google Sheets & Apps Script Configuration */}
      <div className="tv-card space-y-5 sm:space-y-6">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5 min-w-0">
            <Cloud className="h-5 w-5 text-teal-700 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h3 className="tv-card-title">
                Tahiry manokana eo amin’ny Google Sheets & Google Apps Script
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Ny mpanjifa tsirairay dia manana ny takelaka Google Sheets sy ny lohamilina manokana ao amin’ny kaonty Google-ny.
              </p>
            </div>
          </div>
          <div className="text-xs text-slate-600 rounded-lg bg-slate-50 border border-slate-200/80 px-3 py-2 sm:bg-transparent sm:border-0 sm:p-0">
            Kaonty miasa: <span className="font-mono font-semibold text-slate-900">{activeConfig.customerId}</span> ·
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

        <form onSubmit={handleSaveGasConfig} className="space-y-4">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3 sm:gap-4">
            <div>
              <label htmlFor="cfg-name" className="block text-xs font-medium text-slate-700">
                Anaran’ny kaonty mpanjifa
              </label>
              <input
                id="cfg-name"
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="tv-input"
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
                className="tv-select"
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
                className="tv-input font-mono text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:flex sm:flex-wrap sm:items-center gap-2">
            <button
              type="submit"
              className="tv-btn-primary"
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
                  className="tv-btn-secondary"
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
                  className="inline-flex min-h-[44px] sm:min-h-[40px] items-center justify-center rounded-lg border-2 border-teal-700 bg-teal-50/60 px-3.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 active:scale-[0.98] disabled:opacity-50"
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
                  className="tv-btn-secondary"
                >
                  <RefreshCw className="h-3.5 w-3.5 shrink-0" />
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
                  className="tv-btn-secondary"
                >
                  Hisintona avy any amin’ny Google Sheets
                </button>
              </>
            )}
          </div>
        </form>

        {/* Step-by-step Onboarding & Code.gs download */}
        <div className="border-t border-slate-100 pt-4 sm:pt-5 space-y-3">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <h4 className="text-sm font-semibold text-slate-900">
              Torolalana fananganana Google Apps Script (Code.gs)
            </h4>
            <div className="grid grid-cols-1 min-[380px]:grid-cols-3 sm:flex sm:flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  const ok = await copyTextSafely(APPS_SCRIPT_CODE_GS);
                  if (ok) {
                    setCopiedCode(true);
                    setTimeout(() => setCopiedCode(false), 2000);
                  } else {
                    setGasStatusMsg('Tsy afaka nandika ho azy; tsindrio ny « Alaivo ny Code.gs » na « Jereo ny kaody ».');
                  }
                }}
                className="tv-btn-secondary min-h-[40px] sm:min-h-[36px] px-3"
              >
                {copiedCode ? <Check className="h-3.5 w-3.5 text-teal-700 shrink-0" /> : <Copy className="h-3.5 w-3.5 shrink-0" />}
                <span>{copiedCode ? 'Voakopy' : 'Adikao ny Code.gs'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadCodeGs}
                className="tv-btn-secondary min-h-[40px] sm:min-h-[36px] px-3"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span>Alaivo ny Code.gs</span>
              </button>
              <button
                type="button"
                onClick={() => setShowCodeModal((v) => !v)}
                className="tv-btn-secondary min-h-[40px] sm:min-h-[36px] px-3"
              >
                {showCodeModal ? 'Afeno ny kaody' : 'Jereo ny kaody'}
              </button>
            </div>
          </div>
          <ol className="list-decimal pl-5 space-y-1.5 text-xs text-slate-600 leading-relaxed">
            <li>Sokafy ny Google Drive-nao ary mamorona Google Sheets vaovao na mandehana any amin’ny Apps Script.</li>
            <li>Adikao ao anatin’ny tetikasa Apps Script ny kaody « Code.gs » eto ambony.</li>
            <li>Avoahy ho fampiharana an-tranonkala (mandeha amin’ny anaranao, misokatra ho an’ny fampiharana — voaaro amin’ny teny miafina sy famantarana mpanjifa ao anatiny).</li>
            <li>Ampidiro eto ny adiresy azo ary tsindrio ny « Amboary ny takelaka Google Sheets ».</li>
          </ol>

          {showCodeModal && (
            <pre className="max-h-64 overflow-auto rounded-lg border border-slate-200 bg-slate-900 p-3.5 sm:p-4 font-mono text-xs text-slate-100">
              {APPS_SCRIPT_CODE_GS}
            </pre>
          )}
        </div>
      </div>

      {/* Personal Access Link, QR Code & Multi-Customer Switcher */}
      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
        <div className="tv-card space-y-4">
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-teal-700 shrink-0" />
            <h3 className="tv-card-title">
              Rohy manokana sy kaody QR ho an’ny mpanjifa
            </h3>
          </div>
          <p className="text-xs text-slate-600">
            Manamora ny fidirana amin’ny fitaovana hafa ity rohy ity (tsy misy teny miafina mihitsy ao anatiny; mbola takiana ny teny miafina rehefa misokatra).
          </p>

          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
            {qrSvg && (
              <div
                className="rounded-xl border border-slate-200 bg-white p-2 shrink-0 mx-auto sm:mx-0"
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
                className="tv-input bg-slate-50 font-mono text-xs text-slate-700"
              />
              <button
                type="button"
                onClick={async () => {
                  const ok = await copyTextSafely(personalUrl);
                  if (ok) {
                    setCopiedLink(true);
                    setTimeout(() => setCopiedLink(false), 2000);
                  } else {
                    setGasStatusMsg('Tsy afaka nandika ho azy ny rohy; adikao mivantana avy eo amin’ny saha etsy ambony.');
                  }
                }}
                className="tv-btn-secondary w-full sm:w-auto"
              >
                {copiedLink ? <Check className="h-3.5 w-3.5 text-teal-700 shrink-0" /> : <Copy className="h-3.5 w-3.5 shrink-0" />}
                <span>{copiedLink ? 'Voakopy ny rohy' : 'Adikao ny rohy'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Security PIN */}
        <form
          onSubmit={handlePinSubmit}
          className="tv-card space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Shield className="h-4 w-4 text-teal-700 shrink-0" />
              <h3 className="tv-card-title">
                Fiarovana amin’ny teny miafina
              </h3>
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
                className="tv-input"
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
                className="tv-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2">
            <button
              type="submit"
              className="tv-btn-primary w-full sm:w-auto"
            >
              <KeyRound className="h-3.5 w-3.5 shrink-0" />
              <span>Apetraho na ovao ny teny miafina</span>
            </button>
            {activeConfig.pinEnabled && (
              <button
                type="button"
                onClick={async () => {
                  await onSetPin(null);
                  setPinMsg('Nesorina ny hidy teny miafina.');
                }}
                className="tv-btn-secondary w-full sm:w-auto"
              >
                Esory ny hidy
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Multi-Customer Switcher & Backup */}
      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
        <div className="tv-card space-y-4">
          <div className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-teal-700 shrink-0" />
            <h3 className="tv-card-title">
              Kaonty mpanjifa mitokana (Fiarovana fanavahana)
            </h3>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-700">Safidio ny kaonty mpanjifa:</p>
            <div className="grid grid-cols-1 min-[380px]:flex min-[380px]:flex-wrap gap-2">
              {allConfigs.map((cfg) => (
                <button
                  key={cfg.customerId}
                  type="button"
                  onClick={() => onSwitchCustomer(cfg.customerId)}
                  className={`min-h-[44px] sm:min-h-[38px] rounded-lg border px-3 py-2 text-xs font-medium text-left transition-colors active:scale-[0.98] ${
                    cfg.customerId === activeConfig.customerId
                      ? 'border-teal-700 bg-teal-50 text-teal-900 font-semibold shadow-2xs'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-400'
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
                className="tv-input mt-0 font-mono text-xs"
              />
              <input
                type="text"
                value={newCustName}
                onChange={(e) => setNewCustName(e.target.value)}
                placeholder="Anaran’ny mpanjifa"
                aria-label="Anaran’ny mpanjifa vaovao"
                className="tv-input mt-0 text-xs sm:text-sm"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <select
                value={newCustMode}
                onChange={(e) => setNewCustMode(e.target.value as 'local' | 'gas')}
                aria-label="Fomba fitahirizana mpanjifa vaovao"
                className="tv-select mt-0 text-xs sm:text-sm"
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
                  className="tv-input mt-0 font-mono text-xs"
                />
              )}
            </div>
            <button
              type="submit"
              className="tv-btn-dark w-full sm:w-auto"
            >
              Mamorona kaonty vaovao
            </button>
          </form>
        </div>

        {/* Data Portability, Backup & Sample Data */}
        <div className="tv-card space-y-4">
          <h3 className="tv-card-title">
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
