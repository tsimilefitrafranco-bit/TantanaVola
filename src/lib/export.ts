import type { DashboardSummary, HistoryEvent, LedgerData } from '../types/finance';
import { formatAriary, formatDateMg, todayIsoDate } from './malagasy';

function sanitizeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  // Guard against spreadsheet formula injection (=, +, -, @, tab, CR)
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildHistoryCsv(
  events: HistoryEvent[],
  ledger: LedgerData
): string {
  const accountMap = new Map(ledger.accounts.map((a) => [a.id, a.name]));
  const headers = [
    'Daty',
    'Lohateny',
    'Sokajy',
    'Karazany',
    'Kaonty',
    'Sata',
    'Vola (Ar)',
  ];

  const kindLabelMap: Record<HistoryEvent['kind'], string> = {
    income: 'Vola miditra',
    expense: 'Vola mivoaka',
    receivable_repayment: 'Vola tafaverina',
    other_receivable_receipt: 'Vola raisina tsotra voaray',
    debt_repayment: 'Trosa naloa',
    savings_deposit: 'Tahiry nampidirina',
    savings_withdraw: 'Tahiry nalaina',
    transfer: 'Famindrana kaonty',
  };

  const rows = events.map((ev) => [
    formatDateMg(ev.date),
    ev.title,
    ev.categoryLabel,
    kindLabelMap[ev.kind] ?? ev.kind,
    accountMap.get(ev.accountId) ?? 'Kaonty',
    ev.statusLabel,
    Math.round(ev.amount),
  ]);

  const csvBody = [
    headers.map(sanitizeCsvCell).join(','),
    ...rows.map((r) => r.map(sanitizeCsvCell).join(',')),
  ].join('\r\n');

  // UTF-8 BOM for clean Malagasy characters in Excel / LibreOffice
  return `\uFEFF${csvBody}`;
}

export function downloadHistoryCsv(events: HistoryEvent[], ledger: LedgerData) {
  const csv = buildHistoryCsv(events, ledger);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `tantanavola-tatitra-${todayIsoDate()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function toPdfSafeText(text: string): string {
  return String(text ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D\u00AB\u00BB]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...');
}

export async function downloadSummaryPdf(
  ledger: LedgerData,
  summary: DashboardSummary,
  events: HistoryEvent[]
) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = 18;

  const line = (text: string, size = 10, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    const wrapped = doc.splitTextToSize(toPdfSafeText(text), 180) as string[];
    const step = size * 0.48 + 2;
    for (const part of wrapped) {
      if (y > 278) {
        doc.addPage();
        y = 18;
      }
      doc.text(part, 15, y);
      y += step;
    }
  };

  line('TANTANAVOLA - TATITRA ARA-BOLA', 16, true);
  line(`Mpampiasa: ${ledger.profile.fullName}`, 10, false);
  line(`Daty nanontana: ${formatDateMg(todayIsoDate())}`, 10, false);
  y += 4;

  line('FAMINTINANA ANKEHITRINY', 12, true);
  line(`Vola ananana ankehitriny: ${formatAriary(summary.availableMoney)}`, 10);
  line(`Vola efa niditra: ${formatAriary(summary.totalIncomeReceived)}`, 10);
  line(`Vola mbola andrasana: ${formatAriary(summary.totalIncomeExpected)}`, 10);
  line(`Vola efa nivoaka: ${formatAriary(summary.totalExpensesPaid)}`, 10);
  line(`Fandaniana mbola nomanina: ${formatAriary(summary.totalUpcomingExpenses)}`, 10);
  line(`Vola mbola horaisina: ${formatAriary(summary.totalReceivablesOutstanding)}`, 10);
  line(`Trosa mbola haloavina: ${formatAriary(summary.totalDebtsOutstanding)}`, 10);
  line(`Tahiry voaangona: ${formatAriary(summary.totalSavings)}`, 10);
  line(`Vola azo ampiasaina am-pilaminana: ${formatAriary(summary.safelySpendable)}`, 10, true);
  y += 6;

  line("TANTARAN'NY FIKIRAKIRANA VOLA (FARANY)", 12, true);
  for (const ev of events.slice(0, 35)) {
    line(
      `${ev.date} | ${ev.title.slice(0, 32)} | ${ev.categoryLabel.slice(0, 22)} | ${formatAriary(ev.amount)}`,
      9
    );
  }

  doc.save(`tantanavola-tatitra-${todayIsoDate()}.pdf`);
}
