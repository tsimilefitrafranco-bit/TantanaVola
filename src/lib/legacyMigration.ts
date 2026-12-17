import type {
  ExpenseCategory,
  ExpenseRecord,
  LedgerData,
  OrdinaryExpenseCategory,
} from '../types/finance.ts';

function roundMigratedMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

function mapLegacyOrdinaryCategory(cat: OrdinaryExpenseCategory): {
  category: ExpenseCategory;
  subcategory: string;
} {
  switch (cat) {
    case 'rent':
      return { category: 'housing', subcategory: 'Hofa-trano' };
    case 'electricity':
      return { category: 'housing', subcategory: 'Jiro' };
    case 'water':
      return { category: 'housing', subcategory: 'Rano' };
    case 'internet':
      return { category: 'housing', subcategory: 'Aterineto' };
    case 'school':
      return { category: 'education', subcategory: 'Saram-pianarana' };
    default:
      return { category: 'food_daily', subcategory: 'Filana andavanandro' };
  }
}

/**
 * Safely and idempotently migrates legacy `ordinaryReceivables` (ordinary bills mistakenly
 * stored under receivables in an earlier iteration) into `ledger.expenses` under "Fandaniana".
 * Uses deterministic IDs (`migrated-ord-${id}`) and respects tombstones so records are never duplicated
 * or resurrected after deletion.
 */
export function migrateOrdinaryReceivablesToExpenses(
  ledger: LedgerData,
  referenceDate: string = new Date().toISOString().slice(0, 10)
): {
  migrated: LedgerData;
  changed: boolean;
  migratedExpenses: ExpenseRecord[];
} {
  const legacyList = Array.isArray(ledger.ordinaryReceivables)
    ? ledger.ordinaryReceivables
    : [];

  if (legacyList.length === 0) {
    return { migrated: ledger, changed: false, migratedExpenses: [] };
  }

  const existingExpenses = Array.isArray(ledger.expenses) ? ledger.expenses : [];
  const existingIds = new Set(existingExpenses.map((e) => e.id));
  const tombstones = ledger.tombstones ?? {};
  const defaultAccountId = ledger.accounts?.[0]?.id || 'acc-cash-default';
  const nowIso = new Date().toISOString();
  const migratedExpenses: ExpenseRecord[] = [];

  for (const ord of legacyList) {
    if (!ord || typeof ord.id !== 'string' || !ord.id) continue;
    const targetId = `migrated-ord-${ord.id}`;
    if (existingIds.has(targetId) || tombstones[`expenses:${targetId}`]) {
      continue;
    }

    const mapped = mapLegacyOrdinaryCategory(ord.category);
    const amount = Math.max(0, roundMigratedMoney(Number(ord.amount)));
    if (amount <= 0) continue;

    const isPaid = ord.status === 'paid';
    const dueDate =
      typeof ord.dueDate === 'string' && ord.dueDate ? ord.dueDate : referenceDate;
    const isOverdue = !isPaid && dueDate < referenceDate;

    migratedExpenses.push({
      id: targetId,
      name: (typeof ord.title === 'string' && ord.title.trim()) || mapped.subcategory,
      category: mapped.category,
      subcategory: mapped.subcategory,
      plannedAmount: amount,
      actualPaidAmount: isPaid ? amount : 0,
      dueDate,
      paymentDate: isPaid ? dueDate : undefined,
      priority:
        ord.category === 'rent' ||
        ord.category === 'electricity' ||
        ord.category === 'water' ||
        ord.category === 'school'
          ? 'urgent'
          : 'essential',
      obligation: ord.category === 'other' ? 'optional' : 'mandatory',
      frequency: 'once',
      status: isPaid ? 'paid' : isOverdue ? 'overdue' : 'planned',
      accountId: defaultAccountId,
      notes: ord.notes,
      createdAt: ord.createdAt || nowIso,
      updatedAt: ord.updatedAt || ord.createdAt || nowIso,
    });
    existingIds.add(targetId);
  }

  return {
    changed: true,
    migratedExpenses,
    migrated: {
      ...ledger,
      expenses: [...migratedExpenses, ...existingExpenses],
      ordinaryReceivables: [],
      lastUpdatedAt: ledger.lastUpdatedAt || nowIso,
    },
  };
}
