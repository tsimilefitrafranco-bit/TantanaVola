import type {
  AppNotification,
  DashboardSummary,
  DebtRecord,
  DebtStatus,
  ExpenseRecord,
  ExpenseStatus,
  FinancialAdviceItem,
  HistoryEvent,
  LedgerData,
  OverviewPeriod,
  ReceivableRecord,
  SavingsGoal,
} from '../types/finance';
import {
  EXPENSE_CATEGORY_LABELS,
  INCOME_SOURCE_LABELS,
  formatAriary,
  formatDateMg,
  todayIsoDate,
} from './malagasy';

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

export function diffDays(fromIso: string, toIso: string): number {
  const from = new Date(`${fromIso.slice(0, 10)}T00:00:00Z`).getTime();
  const to = new Date(`${toIso.slice(0, 10)}T00:00:00Z`).getTime();
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  return Math.round((to - from) / (1000 * 60 * 60 * 24));
}

export function addDaysIso(baseIso: string, days: number): string {
  const dt = new Date(`${baseIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(dt.getTime())) return baseIso;
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function addMonthsIso(baseIso: string, months: number): string {
  const dt = new Date(`${baseIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(dt.getTime())) return baseIso;
  dt.setUTCMonth(dt.getUTCMonth() + months);
  return dt.toISOString().slice(0, 10);
}

export function resolveDebtStatus(
  originalAmount: number,
  paidOrRepaidAmount: number,
  dueDate: string,
  referenceDate: string = todayIsoDate()
): DebtStatus {
  const remaining = roundMoney(originalAmount - paidOrRepaidAmount);
  if (remaining <= 0) return 'paid';
  if (dueDate && diffDays(referenceDate, dueDate) < 0) return 'overdue';
  if (paidOrRepaidAmount > 0) return 'partial';
  return 'unpaid';
}

export function resolveExpenseStatus(
  plannedAmount: number,
  actualPaidAmount: number,
  dueDate: string,
  referenceDate: string = todayIsoDate()
): ExpenseStatus {
  if (actualPaidAmount >= plannedAmount && plannedAmount > 0) return 'paid';
  if (dueDate && diffDays(referenceDate, dueDate) < 0) return 'overdue';
  if (actualPaidAmount > 0) return 'partial';
  return 'planned';
}

export function isDateInPeriod(
  isoDate: string,
  period: OverviewPeriod,
  referenceDate: string = todayIsoDate()
): boolean {
  if (!isoDate) return false;
  const target = isoDate.slice(0, 10);
  const ref = referenceDate.slice(0, 10);
  if (period === 'daily') {
    return target === ref;
  }
  if (period === 'weekly') {
    const delta = diffDays(target, ref);
    return delta >= 0 && delta <= 6;
  }
  return target.slice(0, 7) === ref.slice(0, 7);
}

export function calculateDashboardSummary(
  ledger: LedgerData,
  period: OverviewPeriod = 'monthly',
  referenceDate: string = todayIsoDate()
): DashboardSummary {
  const accountBalances: Record<string, number> = {};
  let totalInitialBalance = 0;

  for (const acc of ledger.accounts) {
    const init = roundMoney(acc.initialBalance);
    accountBalances[acc.id] = init;
    totalInitialBalance = roundMoney(totalInitialBalance + init);
  }

  let totalIncomeReceived = 0;
  let totalIncomeExpected = 0;
  let periodIncome = 0;

  for (const inc of ledger.incomes) {
    const amt = roundMoney(inc.amount);
    if (inc.status === 'received') {
      totalIncomeReceived = roundMoney(totalIncomeReceived + amt);
      accountBalances[inc.accountId] = roundMoney(
        (accountBalances[inc.accountId] ?? 0) + amt
      );
      if (isDateInPeriod(inc.date, period, referenceDate)) {
        periodIncome = roundMoney(periodIncome + amt);
      }
    } else {
      totalIncomeExpected = roundMoney(totalIncomeExpected + amt);
    }
  }

  let totalExpensesPaid = 0;
  let totalUpcomingExpenses = 0;
  let reservedMandatory = 0;
  let periodExpenses = 0;

  for (const exp of ledger.expenses) {
    const paid = roundMoney(exp.actualPaidAmount);
    const planned = roundMoney(exp.plannedAmount);
    const remaining = Math.max(0, roundMoney(planned - paid));
    const effectiveStatus = resolveExpenseStatus(planned, paid, exp.dueDate, referenceDate);

    if (paid > 0) {
      totalExpensesPaid = roundMoney(totalExpensesPaid + paid);
      accountBalances[exp.accountId] = roundMoney(
        (accountBalances[exp.accountId] ?? 0) - paid
      );
      const paidDate = exp.paymentDate || exp.dueDate;
      if (isDateInPeriod(paidDate, period, referenceDate)) {
        periodExpenses = roundMoney(periodExpenses + paid);
      }
    }

    if (effectiveStatus !== 'paid' && remaining > 0) {
      totalUpcomingExpenses = roundMoney(totalUpcomingExpenses + remaining);
      // Reserve mandatory expenses due within 30 days or already overdue
      const daysUntilDue = diffDays(referenceDate, exp.dueDate);
      if (exp.obligation === 'mandatory' && daysUntilDue <= 30) {
        reservedMandatory = roundMoney(reservedMandatory + remaining);
      }
    }
  }

  // Transfers move money between own accounts without altering total income/expenses
  for (const tr of ledger.transfers) {
    const amt = roundMoney(tr.amount);
    accountBalances[tr.fromAccountId] = roundMoney(
      (accountBalances[tr.fromAccountId] ?? 0) - amt
    );
    accountBalances[tr.toAccountId] = roundMoney(
      (accountBalances[tr.toAccountId] ?? 0) + amt
    );
  }

  let totalReceivablesOutstanding = 0;
  for (const rec of ledger.receivables) {
    const rem = Math.max(0, roundMoney(rec.originalAmount - rec.repaidAmount));
    totalReceivablesOutstanding = roundMoney(totalReceivablesOutstanding + rem);
  }

  let totalOtherReceivablesRemaining = 0;
  for (const other of ledger.otherReceivables ?? []) {
    const rem = Math.max(0, roundMoney(other.expectedAmount - other.receivedAmount));
    totalOtherReceivablesRemaining = roundMoney(totalOtherReceivablesRemaining + rem);
  }

  let totalDebtsOutstanding = 0;
  let immediateDebtsDue = 0;
  for (const debt of ledger.debts) {
    const rem = Math.max(0, roundMoney(debt.originalAmount - debt.paidAmount));
    totalDebtsOutstanding = roundMoney(totalDebtsOutstanding + rem);
    const daysUntilDue = diffDays(referenceDate, debt.dueDate);
    if (rem > 0 && daysUntilDue <= 14) {
      immediateDebtsDue = roundMoney(immediateDebtsDue + rem);
    }
  }

  let totalSavings = 0;
  let periodSavings = 0;
  for (const st of ledger.savingsTransactions) {
    const amt = roundMoney(st.amount);
    if (st.type === 'deposit') {
      totalSavings = roundMoney(totalSavings + amt);
      accountBalances[st.accountId] = roundMoney(
        (accountBalances[st.accountId] ?? 0) - amt
      );
      if (isDateInPeriod(st.date, period, referenceDate)) {
        periodSavings = roundMoney(periodSavings + amt);
      }
    } else {
      totalSavings = roundMoney(Math.max(0, totalSavings - amt));
      accountBalances[st.accountId] = roundMoney(
        (accountBalances[st.accountId] ?? 0) + amt
      );
      if (isDateInPeriod(st.date, period, referenceDate)) {
        periodSavings = roundMoney(periodSavings - amt);
      }
    }
  }

  // Core formula from Section 6: Initial balance + Actual income received - Actual expenses paid
  // Note: Savings deposits are held in dedicated savings reserves, so available cash in spending accounts is availableMoney - totalSavings.
  const availableMoney = roundMoney(
    totalInitialBalance + totalIncomeReceived - totalExpensesPaid
  );

  // Safely spendable money accounts for savings reserves, upcoming mandatory obligations, and immediate debts due
  const safelySpendable = roundMoney(
    availableMoney - totalSavings - reservedMandatory - immediateDebtsDue
  );

  return {
    totalInitialBalance,
    totalIncomeReceived,
    totalIncomeExpected: roundMoney(
      totalIncomeExpected + totalReceivablesOutstanding + totalOtherReceivablesRemaining
    ),
    totalExpensesPaid,
    totalUpcomingExpenses,
    totalReceivablesOutstanding,
    totalDebtsOutstanding,
    totalSavings,
    availableMoney,
    reservedMandatory,
    safelySpendable,
    periodIncome,
    periodExpenses,
    periodSavings,
    accountBalances,
  };
}

export function calculateSavingsGoalStats(
  goal: SavingsGoal,
  ledger: LedgerData,
  referenceDate: string = todayIsoDate()
) {
  const txns = ledger.savingsTransactions.filter((t) => t.goalId === goal.id);
  let saved = 0;
  let firstDepositDate: string | null = null;
  for (const t of txns) {
    if (t.type === 'deposit') {
      saved = roundMoney(saved + t.amount);
      if (!firstDepositDate || t.date < firstDepositDate) {
        firstDepositDate = t.date;
      }
    } else {
      saved = roundMoney(Math.max(0, saved - t.amount));
    }
  }
  const remaining = Math.max(0, roundMoney(goal.targetAmount - saved));
  const percent =
    goal.targetAmount > 0
      ? Math.min(100, Math.round((saved / goal.targetAmount) * 1000) / 10)
      : 0;

  let estimatedCompletionDate: string | null = null;
  if (remaining === 0 && saved > 0) {
    estimatedCompletionDate = referenceDate;
  } else if (saved > 0 && firstDepositDate) {
    const elapsedDays = Math.max(7, diffDays(firstDepositDate, referenceDate));
    const dailyRate = saved / elapsedDays;
    if (dailyRate > 0) {
      const daysNeeded = Math.ceil(remaining / dailyRate);
      if (daysNeeded <= 3650) {
        estimatedCompletionDate = addDaysIso(referenceDate, daysNeeded);
      }
    }
  }

  return {
    saved,
    remaining,
    percent,
    estimatedCompletionDate,
    txCount: txns.length,
  };
}

export function computeNextDueDate(exp: ExpenseRecord): string | null {
  switch (exp.frequency) {
    case 'once':
      return null;
    case 'daily':
      return addDaysIso(exp.dueDate, 1);
    case 'weekly':
      return addDaysIso(exp.dueDate, 7);
    case 'monthly':
      return addMonthsIso(exp.dueDate, 1);
    case 'yearly':
      return addMonthsIso(exp.dueDate, 12);
    case 'custom':
      return addDaysIso(exp.dueDate, Math.max(1, exp.customIntervalDays || 14));
  }
}

export function computeReminders(
  ledger: LedgerData,
  referenceDate: string = todayIsoDate()
): AppNotification[] {
  const leadDays = ledger.notificationsSettings.leadDays || 5;
  const readSet = new Set(ledger.readNotificationIds);
  const items: AppNotification[] = [];

  if (ledger.notificationsSettings.remindExpenses) {
    for (const exp of ledger.expenses) {
      const remaining = roundMoney(exp.plannedAmount - exp.actualPaidAmount);
      if (remaining <= 0) continue;
      const days = diffDays(referenceDate, exp.dueDate);
      const subLower = exp.subcategory.toLowerCase();
      let kind: AppNotification['kind'] = 'utility';
      if (subLower.includes('hofa')) kind = 'rent';
      else if (subLower.includes('fianarana') || exp.category === 'education') kind = 'school';
      else if (exp.category === 'debts_obligations') kind = 'debt';

      if (days < 0) {
        const id = `exp-overdue-${exp.id}`;
        items.push({
          id,
          kind: 'overdue',
          title: `Fandaniana tara: ${exp.name}`,
          message: `Tokony ho naloa tamin’ny ${formatDateMg(exp.dueDate)} (${formatAriary(remaining)} sisa).`,
          dueDate: exp.dueDate,
          severity: 'danger',
          read: readSet.has(id),
          relatedId: exp.id,
        });
      } else if (days <= leadDays) {
        const id = `exp-due-${exp.id}`;
        items.push({
          id,
          kind,
          title: `Fandoavana mananontanona: ${exp.name}`,
          message:
            days === 0
              ? `Androany ny fe-potoana farany (${formatAriary(remaining)}).`
              : `Ao anatin’ny ${days} andro (${formatDateMg(exp.dueDate)}) — ${formatAriary(remaining)}.`,
          dueDate: exp.dueDate,
          severity: days <= 1 ? 'danger' : 'warning',
          read: readSet.has(id),
          relatedId: exp.id,
        });
      }
    }
  }

  if (ledger.notificationsSettings.remindDebts) {
    for (const debt of ledger.debts) {
      const remaining = roundMoney(debt.originalAmount - debt.paidAmount);
      if (remaining <= 0) continue;
      const days = diffDays(referenceDate, debt.dueDate);
      if (days < 0) {
        const id = `debt-overdue-${debt.id}`;
        items.push({
          id,
          kind: 'overdue',
          title: `Trosa tara haloavana: ${debt.creditorName}`,
          message: `Sisa tsy voaloa ${formatAriary(remaining)} (fe-potoana ${formatDateMg(debt.dueDate)}).`,
          dueDate: debt.dueDate,
          severity: 'danger',
          read: readSet.has(id),
          relatedId: debt.id,
        });
      } else if (days <= leadDays) {
        const id = `debt-due-${debt.id}`;
        items.push({
          id,
          kind: 'debt',
          title: `Famerenana trosa: ${debt.creditorName}`,
          message: `Tokony haverina amin’ny ${formatDateMg(debt.dueDate)} (${formatAriary(remaining)}).`,
          dueDate: debt.dueDate,
          severity: 'warning',
          read: readSet.has(id),
          relatedId: debt.id,
        });
      }
    }
  }

  if (ledger.notificationsSettings.remindReceivables) {
    for (const rec of ledger.receivables) {
      const remaining = roundMoney(rec.originalAmount - rec.repaidAmount);
      if (remaining <= 0) continue;
      const days = diffDays(referenceDate, rec.expectedDate);
      if (days < 0) {
        const id = `rec-overdue-${rec.id}`;
        items.push({
          id,
          kind: 'receivable',
          title: `Vola mbola tsy tafaverina: ${rec.debtorName}`,
          message: `Tokony ho voaray tamin’ny ${formatDateMg(rec.expectedDate)} (${formatAriary(remaining)}).`,
          dueDate: rec.expectedDate,
          severity: 'warning',
          read: readSet.has(id),
          relatedId: rec.id,
        });
      } else if (days <= leadDays) {
        const id = `rec-due-${rec.id}`;
        items.push({
          id,
          kind: 'receivable',
          title: `Vola tokony horaisina: ${rec.debtorName}`,
          message: `Andrasana amin’ny ${formatDateMg(rec.expectedDate)} (${formatAriary(remaining)}).`,
          dueDate: rec.expectedDate,
          severity: 'info',
          read: readSet.has(id),
          relatedId: rec.id,
        });
      }
    }

    for (const other of ledger.otherReceivables ?? []) {
      const remaining = roundMoney(other.expectedAmount - other.receivedAmount);
      if (remaining <= 0) continue;
      const days = diffDays(referenceDate, other.expectedDate);
      if (days < 0) {
        const id = `other-rec-overdue-${other.id}`;
        items.push({
          id,
          kind: 'receivable',
          title: `Vola raisina tsotra tara: ${other.title}`,
          message: `Tokony ho voaray avy amin’ny ${other.payer} tamin’ny ${formatDateMg(other.expectedDate)} (${formatAriary(remaining)}).`,
          dueDate: other.expectedDate,
          severity: 'warning',
          read: readSet.has(id),
          relatedId: other.id,
        });
      } else if (days <= leadDays) {
        const id = `other-rec-due-${other.id}`;
        items.push({
          id,
          kind: 'receivable',
          title: `Vola raisina tsotra andrasana: ${other.title}`,
          message: `Avy amin’ny ${other.payer} amin’ny ${formatDateMg(other.expectedDate)} (${formatAriary(remaining)}).`,
          dueDate: other.expectedDate,
          severity: 'info',
          read: readSet.has(id),
          relatedId: other.id,
        });
      }
    }
  }

  if (ledger.notificationsSettings.remindSavings) {
    for (const goal of ledger.savingsGoals) {
      const stats = calculateSavingsGoalStats(goal, ledger, referenceDate);
      if (stats.remaining > 0 && goal.targetDate) {
        const days = diffDays(referenceDate, goal.targetDate);
        if (days >= 0 && days <= 14) {
          const id = `sav-due-${goal.id}`;
          items.push({
            id,
            kind: 'savings',
            title: `Fanatratrarana tahiry: ${goal.title}`,
            message: `Mila ${formatAriary(stats.remaining)} sisa alohan’ny ${formatDateMg(goal.targetDate)}.`,
            dueDate: goal.targetDate,
            severity: 'info',
            read: readSet.has(id),
            relatedId: goal.id,
          });
        }
      }
    }
  }

  return items.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

export function generateFinancialAdvice(
  ledger: LedgerData,
  summary: DashboardSummary,
  referenceDate: string = todayIsoDate()
): FinancialAdviceItem[] {
  const advice: FinancialAdviceItem[] = [];
  const currentMonth = referenceDate.slice(0, 7);
  const prevMonthDate = addMonthsIso(`${currentMonth}-01`, -1).slice(0, 7);

  // 1. Safely spendable & cash-flow warning
  if (summary.safelySpendable < 0) {
    advice.push({
      id: 'adv-cashflow-deficit',
      severity: 'danger',
      title: 'Tandremo ny tsy fahampian’ny vola eo am-pelatanana',
      explanation: `Ny fandaniana tsy maintsy atao sy ny trosa mananontanona (${formatAriary(
        summary.reservedMandatory
      )}) ary ny tahiry voatokana dia mihoatra ny vola ananana ankehitriny (${formatAriary(
        summary.availableMoney
      )}). Ahena na ahemory aloha ny fandaniana azo safidiana ary araho akaiky ny vola tokony horaisina.`,
      metricText: `Tsy ampy ${formatAriary(Math.abs(summary.safelySpendable))}`,
    });
  } else {
    advice.push({
      id: 'adv-safe-spend',
      severity: 'positive',
      title: 'Vola azo ampiasaina am-pilaminana',
      explanation: `Rehefa nesorina ny tahiry voatokana (${formatAriary(
        summary.totalSavings
      )}) sy ny adidy tsy maintsy atao ao anatin’ny 30 andro (${formatAriary(
        summary.reservedMandatory
      )}), dia io no ambiny azo ampiasaina tsy manimba ny fandaminana.`,
      metricText: formatAriary(summary.safelySpendable),
    });
  }

  // 2. Planned expenses vs received + expected income
  if (
    summary.totalUpcomingExpenses >
    summary.availableMoney - summary.totalSavings + summary.totalIncomeExpected
  ) {
    advice.push({
      id: 'adv-planned-exceeds',
      severity: 'warning',
      title: 'Mihoatra ny vola antenaina ny fandaniana efa nomanina',
      explanation: `Ny totalin’ny fandaniana mbola haloavana (${formatAriary(
        summary.totalUpcomingExpenses
      )}) dia mihoatra ny vola ananana sy ny vola mbola andrasana. Mila jerena indray ny laharam-pahamehana amin’ny zavatra azo ahemotra.`,
      metricText: formatAriary(summary.totalUpcomingExpenses),
    });
  }

  // 3. Category spending surge compared to previous month
  const currentByCat: Record<string, number> = {};
  const prevByCat: Record<string, number> = {};
  for (const exp of ledger.expenses) {
    if (exp.actualPaidAmount <= 0) continue;
    const d = (exp.paymentDate || exp.dueDate).slice(0, 7);
    if (d === currentMonth) {
      currentByCat[exp.category] = roundMoney(
        (currentByCat[exp.category] ?? 0) + exp.actualPaidAmount
      );
    } else if (d === prevMonthDate) {
      prevByCat[exp.category] = roundMoney(
        (prevByCat[exp.category] ?? 0) + exp.actualPaidAmount
      );
    }
  }

  for (const [cat, currAmt] of Object.entries(currentByCat)) {
    const prevAmt = prevByCat[cat] ?? 0;
    if (prevAmt > 0 && currAmt > prevAmt * 1.15) {
      const pct = Math.round(((currAmt - prevAmt) / prevAmt) * 100);
      advice.push({
        id: `adv-cat-increase-${cat}`,
        severity: 'warning',
        title: `Nitombo ny fandaniana: ${
          EXPENSE_CATEGORY_LABELS[cat as keyof typeof EXPENSE_CATEGORY_LABELS] ?? cat
        }`,
        explanation: `Niakatra ${pct}% raha oharina tamin’ny volana lasa (${formatAriary(
          prevAmt
        )} nankany amin’ny ${formatAriary(currAmt)}).`,
        metricText: `+${pct}%`,
      });
    }
  }

  // 4. Overdue receivables alert
  const overdueRecs = ledger.receivables.filter(
    (r) =>
      r.originalAmount - r.repaidAmount > 0 &&
      r.expectedDate &&
      diffDays(referenceDate, r.expectedDate) < 0
  );
  if (overdueRecs.length > 0) {
    const overdueSum = overdueRecs.reduce(
      (sum, r) => roundMoney(sum + (r.originalAmount - r.repaidAmount)),
      0
    );
    advice.push({
      id: 'adv-overdue-receivables',
      severity: 'warning',
      title: `Misy vola ${overdueRecs.length} tara fiverenana`,
      explanation: `Misy olona ${overdueRecs.length} tokony efa namerina vola mitentina ${formatAriary(
        overdueSum
      )}. Ny fanaraha-maso ireo dia hanamafy ny vola eo am-pelatanana.`,
      metricText: formatAriary(overdueSum),
    });
  }

  // 5. Realistic savings suggestion from current surplus
  const monthlyReceived = ledger.incomes
    .filter((i) => i.status === 'received' && i.date.slice(0, 7) === currentMonth)
    .reduce((sum, i) => roundMoney(sum + i.amount), 0);
  const monthlyPaid = ledger.expenses
    .filter(
      (e) =>
        e.actualPaidAmount > 0 &&
        (e.paymentDate || e.dueDate).slice(0, 7) === currentMonth
    )
    .reduce((sum, e) => roundMoney(sum + e.actualPaidAmount), 0);
  const monthlySurplus = roundMoney(monthlyReceived - monthlyPaid);

  if (monthlySurplus > 0) {
    const suggestedSave = Math.round(monthlySurplus * 0.2);
    advice.push({
      id: 'adv-savings-suggestion',
      severity: 'info',
      title: 'Tolo-kevitra tahiry azo tanterahina',
      explanation: `Misy ambim-bola ${formatAriary(
        monthlySurplus
      )} amin’ity volana ity. Ny fanokanana ny 20% (${formatAriary(
        suggestedSave
      )}) ho amin’ny tahiry dia hanafaingana ny tanjonao nefa tsy manery ny filana andavanandro.`,
      metricText: formatAriary(suggestedSave),
    });
  }

  return advice;
}

export function buildHistoryEvents(ledger: LedgerData): HistoryEvent[] {
  const events: HistoryEvent[] = [];

  for (const inc of ledger.incomes) {
    events.push({
      id: `hist-inc-${inc.id}`,
      timestamp: inc.updatedAt || inc.createdAt,
      date: inc.date,
      kind: 'income',
      title: inc.title,
      amount: inc.amount,
      accountId: inc.accountId,
      categoryLabel: INCOME_SOURCE_LABELS[inc.source] ?? inc.source,
      statusLabel: inc.status === 'received' ? 'Efa azo' : 'Mbola andrasana',
      refId: inc.id,
    });
  }

  for (const exp of ledger.expenses) {
    const amt = exp.actualPaidAmount > 0 ? exp.actualPaidAmount : exp.plannedAmount;
    const status = resolveExpenseStatus(
      exp.plannedAmount,
      exp.actualPaidAmount,
      exp.dueDate
    );
    const statusMap: Record<ExpenseStatus, string> = {
      planned: 'Efa nomanina',
      partial: 'Naloa ampahany',
      paid: 'Efa naloa',
      overdue: 'Tara fandoavana',
    };
    events.push({
      id: `hist-exp-${exp.id}`,
      timestamp: exp.updatedAt || exp.createdAt,
      date: exp.paymentDate || exp.dueDate,
      kind: 'expense',
      title: exp.name,
      amount: amt,
      accountId: exp.accountId,
      categoryLabel: EXPENSE_CATEGORY_LABELS[exp.category],
      statusLabel: statusMap[status],
      refId: exp.id,
    });
  }

  for (const rep of ledger.repayments) {
    if (rep.targetType === 'other_receivable') {
      const target = (ledger.otherReceivables ?? []).find((o) => o.id === rep.targetId);
      events.push({
        id: `hist-rep-${rep.id}`,
        timestamp: rep.createdAt,
        date: rep.date,
        kind: 'other_receivable_receipt',
        title: target ? `Vola voaray: ${target.title}` : 'Vola raisina tsotra voaray',
        amount: rep.amount,
        accountId: rep.accountId,
        categoryLabel: 'Vola raisina tsotra',
        statusLabel: 'Voaray',
        refId: rep.id,
      });
    } else {
      events.push({
        id: `hist-rep-${rep.id}`,
        timestamp: rep.createdAt,
        date: rep.date,
        kind: rep.targetType === 'receivable' ? 'receivable_repayment' : 'debt_repayment',
        title:
          rep.targetType === 'receivable'
            ? 'Famerenana vola noraisina'
            : 'Famerenana trosa naloa',
        amount: rep.amount,
        accountId: rep.accountId,
        categoryLabel: 'Famerenana trosa',
        statusLabel: 'Vita',
        refId: rep.id,
      });
    }
  }

  for (const st of ledger.savingsTransactions) {
    const goal = ledger.savingsGoals.find((g) => g.id === st.goalId);
    events.push({
      id: `hist-sav-${st.id}`,
      timestamp: st.createdAt,
      date: st.date,
      kind: st.type === 'deposit' ? 'savings_deposit' : 'savings_withdraw',
      title: `${st.type === 'deposit' ? 'Nanangona tahiry' : 'Naka tahiry'}: ${
        goal?.title ?? 'Tahiry'
      }`,
      amount: st.amount,
      accountId: st.accountId,
      categoryLabel: 'Tahiry',
      statusLabel: 'Voarakitra',
      refId: st.id,
    });
  }

  for (const tr of ledger.transfers) {
    events.push({
      id: `hist-tr-${tr.id}`,
      timestamp: tr.createdAt,
      date: tr.date,
      kind: 'transfer',
      title: 'Famindrana anaty kaonty manokana',
      amount: tr.amount,
      accountId: tr.fromAccountId,
      categoryLabel: 'Famindrana kaonty',
      statusLabel: 'Tsy miditra na mivoaka',
      refId: tr.id,
    });
  }

  return events.sort((a, b) => {
    const dateDiff = b.date.localeCompare(a.date);
    if (dateDiff !== 0) return dateDiff;
    return b.timestamp.localeCompare(a.timestamp);
  });
}

export function evaluateThreeMonthPlan(
  ledger: LedgerData,
  summary: DashboardSummary
) {
  const received = Math.max(1, summary.totalIncomeReceived);
  const currentSavingsRate = Math.min(
    100,
    Math.round((summary.totalSavings / received) * 1000) / 10
  );

  const leisurePaid = ledger.expenses
    .filter((e) => e.category === 'leisure')
    .reduce((s, e) => roundMoney(s + e.actualPaidAmount), 0);
  const totalPaid = Math.max(1, summary.totalExpensesPaid);
  const currentNonEssentialShare =
    Math.round((leisurePaid / totalPaid) * 1000) / 10;

  const autoCompleted: Record<string, boolean> = {
    m1_income: ledger.incomes.length > 0,
    m1_expenses: ledger.expenses.length > 0,
    m1_leisure_audit: ledger.expenses.some((e) => e.category === 'leisure'),
    m1_debts: ledger.debts.length > 0 || ledger.receivables.length > 0,
    m1_baseline: ledger.accounts.length > 0,
    m2_cut_leisure:
      currentNonEssentialShare <= Math.max(10, ledger.plan.baselineNonEssentialShare),
    m2_planned_budget: ledger.expenses.some((e) => e.status === 'planned' || e.status === 'paid'),
    m2_recover_receivables: ledger.repayments.some((r) => r.targetType === 'receivable'),
    m2_pay_debts: ledger.repayments.some((r) => r.targetType === 'debt'),
    m2_savings_consistency: ledger.savingsTransactions.some((t) => t.type === 'deposit'),
    m3_compare_baseline: ledger.plan.completedChecklistIds.includes('m3_compare_baseline'),
    m3_savings_progress: summary.totalSavings > 0,
    m3_new_goals: ledger.savingsGoals.length >= 2,
  };

  const mergedCompleted = new Set([
    ...ledger.plan.completedChecklistIds,
    ...Object.entries(autoCompleted)
      .filter(([, v]) => v)
      .map(([k]) => k),
  ]);

  const totalItems = 13;
  const organizationScore = Math.round((mergedCompleted.size / totalItems) * 100);

  return {
    currentSavingsRate,
    currentNonEssentialShare,
    organizationScore,
    mergedCompleted: Array.from(mergedCompleted),
    savingsDelta: roundMoney(currentSavingsRate - ledger.plan.baselineSavingsRate),
    nonEssentialDelta: roundMoney(
      currentNonEssentialShare - ledger.plan.baselineNonEssentialShare
    ),
  };
}
