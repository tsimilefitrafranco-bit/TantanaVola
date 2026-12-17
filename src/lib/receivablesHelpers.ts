import type {
  IncomeSource,
  OtherReceivableRecord,
  OtherReceivableSource,
  OtherReceivableStatus,
  ReceivableRecord,
  RepaymentRecord,
} from '../types/finance';
import { diffDays, resolveDebtStatus, roundMoney } from './finance';
import { todayIsoDate } from './malagasy';
export { migrateOrdinaryReceivablesToExpenses } from './legacyMigration';

export const OTHER_RECEIVABLE_SOURCE_LABELS: Record<OtherReceivableSource, string> = {
  salary: 'Karama',
  business: 'Fandraharahana',
  service: 'Tolotra / Asa',
  bonus: 'Tambiny / Prime',
  sales: 'Varotra',
  other: 'Fidiram-bola hafa',
};

export const OTHER_RECEIVABLE_STATUS_LABELS: Record<OtherReceivableStatus, string> = {
  pending: 'Mbola tsy voaray',
  partial: 'Voaray ampahany',
  received: 'Voaray tanteraka',
  overdue: 'Tara fe-potoana',
};

export function mapOtherReceivableSourceToIncomeSource(
  source: OtherReceivableSource
): IncomeSource {
  switch (source) {
    case 'salary':
      return 'salary';
    case 'business':
      return 'business';
    case 'sales':
      return 'sales';
    case 'service':
      return 'freelance';
    case 'bonus':
      return 'side_activity';
    default:
      return 'other';
  }
}

export function resolveOtherReceivableStatus(
  expectedAmount: number,
  receivedAmount: number,
  expectedDate: string,
  referenceDate: string = todayIsoDate()
): OtherReceivableStatus {
  const remaining = roundMoney(expectedAmount - receivedAmount);
  if (remaining <= 0) return 'received';
  if (expectedDate && diffDays(referenceDate, expectedDate) < 0) return 'overdue';
  if (receivedAmount > 0) return 'partial';
  return 'pending';
}

export interface EnrichedReceivableItem extends ReceivableRecord {
  remaining: number;
  history: RepaymentRecord[];
}

export function calculateDebtReceivablesSummary(
  receivables: ReceivableRecord[],
  repayments: RepaymentRecord[],
  referenceDate: string = todayIsoDate()
) {
  let totalOwed = 0;
  let totalRepaid = 0;
  let totalRemaining = 0;
  let overdueCount = 0;

  const items: EnrichedReceivableItem[] = receivables.map((r) => {
    const remaining = Math.max(0, roundMoney(r.originalAmount - r.repaidAmount));
    const status = resolveDebtStatus(
      r.originalAmount,
      r.repaidAmount,
      r.expectedDate,
      referenceDate
    );
    const history = repayments
      .filter((rep) => rep.targetType === 'receivable' && rep.targetId === r.id)
      .sort((a, b) => b.date.localeCompare(a.date));

    totalOwed = roundMoney(totalOwed + r.originalAmount);
    totalRepaid = roundMoney(totalRepaid + r.repaidAmount);
    totalRemaining = roundMoney(totalRemaining + remaining);
    if (status === 'overdue') overdueCount++;

    return {
      ...r,
      remaining,
      status,
      history,
    };
  });

  return {
    totalOwed,
    totalRepaid,
    totalRemaining,
    overdueCount,
    items,
  };
}

export interface EnrichedOtherReceivableItem extends OtherReceivableRecord {
  remaining: number;
  history: RepaymentRecord[];
}

export function calculateOtherReceivablesSummary(
  otherReceivables: OtherReceivableRecord[] = [],
  repayments: RepaymentRecord[] = [],
  referenceDate: string = todayIsoDate()
) {
  let totalExpected = 0;
  let totalReceived = 0;
  let totalRemaining = 0;
  let overdueCount = 0;
  let activeCount = 0;

  const items: EnrichedOtherReceivableItem[] = otherReceivables.map((item) => {
    const expected = Math.max(0, roundMoney(item.expectedAmount));
    const received = Math.min(expected, Math.max(0, roundMoney(item.receivedAmount)));
    const remaining = Math.max(0, roundMoney(expected - received));
    const status = resolveOtherReceivableStatus(
      expected,
      received,
      item.expectedDate,
      referenceDate
    );
    const history = repayments
      .filter((rep) => rep.targetType === 'other_receivable' && rep.targetId === item.id)
      .sort((a, b) => b.date.localeCompare(a.date));

    totalExpected = roundMoney(totalExpected + expected);
    totalReceived = roundMoney(totalReceived + received);
    totalRemaining = roundMoney(totalRemaining + remaining);
    if (remaining > 0) activeCount++;
    if (status === 'overdue') overdueCount++;

    return {
      ...item,
      expectedAmount: expected,
      receivedAmount: received,
      remaining,
      status,
      history,
    };
  });

  return {
    totalExpected,
    totalReceived,
    totalRemaining,
    overdueCount,
    activeCount,
    items,
  };
}
