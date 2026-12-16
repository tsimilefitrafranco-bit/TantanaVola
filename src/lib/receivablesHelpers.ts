import type {
  OrdinaryExpenseCategory,
  OrdinaryExpenseStatus,
  OrdinaryReceivableRecord,
  ReceivableRecord,
  RepaymentRecord,
} from '../types/finance';
import { diffDays, resolveDebtStatus, roundMoney } from './finance';
import { todayIsoDate } from './malagasy';

export const ORDINARY_EXPENSE_CATEGORY_LABELS: Record<OrdinaryExpenseCategory, string> = {
  rent: 'Hofan-trano',
  electricity: 'Jiro',
  water: 'Rano',
  internet: 'Internet',
  school: 'Écolage',
  other: 'Fandaniana hafa',
};

export const ORDINARY_EXPENSE_STATUS_LABELS: Record<OrdinaryExpenseStatus, string> = {
  unpaid: 'Mbola tsy voaomana',
  collected: 'Efa voaray / voaomana',
  paid: 'Efa naloa',
};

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

export interface EnrichedOrdinaryExpenseItem extends OrdinaryReceivableRecord {
  isOverdue: boolean;
}

export function calculateOrdinaryExpensesSummary(
  ordinaryReceivables: OrdinaryReceivableRecord[] = [],
  referenceDate: string = todayIsoDate()
) {
  let totalToPrepare = 0;
  let totalCompleted = 0;
  let overdueCount = 0;
  let activeCount = 0;

  const items: EnrichedOrdinaryExpenseItem[] = ordinaryReceivables.map((item) => {
    const amt = Math.max(0, roundMoney(item.amount));
    const isOverdue =
      item.status === 'unpaid' &&
      Boolean(item.dueDate) &&
      diffDays(referenceDate, item.dueDate) < 0;

    if (item.status === 'unpaid') {
      totalToPrepare = roundMoney(totalToPrepare + amt);
      activeCount++;
      if (isOverdue) overdueCount++;
    } else {
      totalCompleted = roundMoney(totalCompleted + amt);
    }

    return {
      ...item,
      isOverdue,
    };
  });

  return {
    totalToPrepare,
    totalCompleted,
    overdueCount,
    activeCount,
    items,
  };
}
