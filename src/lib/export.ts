import { jsPDF } from 'jspdf';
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

export function downloadSummaryPdf(
  ledger: LedgerData,
  summary: DashboardSummary,
  events: HistoryEvent[]
) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = 18;

  const line = (text: string, size = 10, bold = false) => {
    if (y > 275) {
      doc.addPage();
      y = 18;
    }
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.text(text, 15, y);
    y += size * 0.55 + 2;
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

  line('TANTARAN\'NY FIKIRAKIRANA VOLA (FARANY)', 12, true);
  for (const ev of events.slice(0, 35)) {
    line(
      `${ev.date} | ${ev.title.slice(0, 32)} | ${ev.categoryLabel.slice(0, 22)} | ${formatAriary(ev.amount)}`,
      9
    );
  }

  doc.save(`tantanavola-tatitra-${todayIsoDate()}.pdf`);
}
