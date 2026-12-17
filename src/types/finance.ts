export type AppSection =
  | 'dashboard'
  | 'income'
  | 'receivables'
  | 'expenses'
  | 'savings'
  | 'plan'
  | 'reports'
  | 'settings'
  | 'admin';

export type UserRole = 'admin' | 'customer';
export type AccountLicenseStatus = 'pending' | 'active' | 'suspended' | 'revoked';
export type LegacyMigrationStatus = 'not_needed' | 'pending' | 'migrated' | 'failed';
export type CommissionMode = 'fixed' | 'percent';
export type CommissionStatus = 'pending' | 'approved' | 'paid' | 'cancelled';

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: AccountLicenseStatus;
  purchaseType: 'one_time';
  hasCentralSync: boolean;
  mustChangePassword: boolean;
  activatedAt?: string;
  lastLoginAt?: string;
  lastSyncedAt?: string;
  createdAt: string;
}

export interface AdminCustomerItem {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: AccountLicenseStatus;
  purchaseType: 'one_time';
  hasPendingResetRequest: boolean;
  mustChangePassword: boolean;
  tempPasswordExpiresAt?: number;
  referredBySellerId?: string;
  referredBySellerCode?: string;
  referredBySellerName?: string;
  purchaseConfirmed: boolean;
  purchaseConfirmedAt?: string;
  purchaseAmount?: number;
  hasLegacyGasBinding: boolean;
  legacyMigrationStatus: LegacyMigrationStatus;
  legacyMigrationError?: string;
  legacyMigratedAt?: string;
  activatedAt?: string;
  revokedAt?: string;
  lastLoginAt?: string;
  lastSyncedAt?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SellerItem {
  id: string;
  fullName: string;
  email?: string;
  phone?: string;
  code: string;
  active: boolean;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  totalReferredCustomers: number;
  approvedCustomersCount: number;
  pendingCustomersCount: number;
  eligibleCommissionTotal: number;
  approvedCommissionTotal: number;
  paidCommissionTotal: number;
  unpaidCommissionTotal: number;
  commissionCount: number;
}

export interface CommissionConfig {
  mode: CommissionMode;
  fixedAmount: number;
  percentage: number;
  defaultPurchaseAmount: number;
  updatedAt?: string;
}

export interface CommissionItem {
  id: string;
  sellerId: string;
  sellerName: string;
  sellerCode: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerRegisteredAt: string;
  customerApprovedAt: string;
  purchaseConfirmed: boolean;
  purchaseAmount: number;
  commissionMode: CommissionMode;
  commissionRateApplied: number;
  amount: number;
  status: CommissionStatus;
  notes?: string;
  approvedAt?: string;
  paidAt?: string;
  cancelledAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type AuditActionType =
  | 'customer_created'
  | 'customer_approved'
  | 'customer_suspended'
  | 'customer_reactivated'
  | 'customer_blocked'
  | 'customer_updated'
  | 'customer_deleted'
  | 'password_reset_temp'
  | 'password_reset_token'
  | 'password_forgot_request'
  | 'password_changed'
  | 'backup_exported'
  | 'backup_restored'
  | 'seller_created'
  | 'seller_updated'
  | 'seller_activated'
  | 'seller_deactivated'
  | 'commission_config_updated'
  | 'commission_created'
  | 'commission_approved'
  | 'commission_paid'
  | 'commission_cancelled'
  | 'commission_updated'
  | 'legacy_migration_succeeded'
  | 'legacy_migration_failed';

export interface AuditLogItem {
  id: string;
  timestamp: string;
  actorId: string;
  actorEmail: string;
  action: AuditActionType;
  targetUserId?: string;
  targetEmail?: string;
  summaryMg: string;
}

export interface OfflineAuthSession {
  user: AuthenticatedUser;
  verifiedAt: string;
  offlineExpiresAt: number;
}

export type OverviewPeriod = 'daily' | 'weekly' | 'monthly';

export type AccountType = 'cash' | 'mobile' | 'bank';

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  initialBalance: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type IncomeSource =
  | 'salary'
  | 'business'
  | 'sales'
  | 'freelance'
  | 'side_activity'
  | 'from_person'
  | 'other';

export type IncomeStatus = 'received' | 'expected';

export interface IncomeRecord {
  id: string;
  title: string;
  source: IncomeSource;
  amount: number;
  status: IncomeStatus;
  date: string;
  accountId: string;
  notes?: string;
  linkedRepaymentId?: string;
  createdAt: string;
  updatedAt: string;
}

export type ExpenseCategory =
  | 'housing'
  | 'education'
  | 'food_daily'
  | 'debts_obligations'
  | 'leisure'
  | 'savings_dev';

export type ExpensePriority = 'urgent' | 'essential' | 'flexible';
export type ExpenseObligation = 'mandatory' | 'optional';
export type ExpenseFrequency =
  | 'once'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'yearly'
  | 'custom';
export type ExpenseStatus = 'planned' | 'partial' | 'paid' | 'overdue';

export interface ExpenseRecord {
  id: string;
  name: string;
  category: ExpenseCategory;
  subcategory: string;
  plannedAmount: number;
  actualPaidAmount: number;
  dueDate: string;
  paymentDate?: string;
  priority: ExpensePriority;
  obligation: ExpenseObligation;
  frequency: ExpenseFrequency;
  customIntervalDays?: number;
  status: ExpenseStatus;
  accountId: string;
  notes?: string;
  linkedRepaymentId?: string;
  createdAt: string;
  updatedAt: string;
}

export type DebtStatus = 'unpaid' | 'partial' | 'paid' | 'overdue';

export interface ReceivableRecord {
  id: string;
  debtorName: string;
  phone?: string;
  originalAmount: number;
  repaidAmount: number;
  reason: string;
  createdDate: string;
  expectedDate: string;
  status: DebtStatus;
  notes?: string;
  updatedAt: string;
}

/** @deprecated Legacy model migrated automatically into ExpenseRecord. */
export type OrdinaryExpenseCategory =
  | 'rent'
  | 'electricity'
  | 'water'
  | 'internet'
  | 'school'
  | 'other';

/** @deprecated Legacy model migrated automatically into ExpenseRecord. */
export type OrdinaryExpenseStatus = 'unpaid' | 'collected' | 'paid';

/** @deprecated Legacy model migrated automatically into ExpenseRecord. */
export interface OrdinaryReceivableRecord {
  id: string;
  title: string;
  category: OrdinaryExpenseCategory;
  amount: number;
  dueDate: string;
  status: OrdinaryExpenseStatus;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type OtherReceivableSource =
  | 'salary'
  | 'business'
  | 'service'
  | 'bonus'
  | 'sales'
  | 'other';

export type OtherReceivableStatus = 'pending' | 'partial' | 'received' | 'overdue';

export interface OtherReceivableRecord {
  id: string;
  title: string;
  source: OtherReceivableSource;
  payer: string;
  expectedAmount: number;
  receivedAmount: number;
  expectedDate: string;
  status: OtherReceivableStatus;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DebtRecord {
  id: string;
  creditorName: string;
  phone?: string;
  originalAmount: number;
  paidAmount: number;
  reason: string;
  createdDate: string;
  dueDate: string;
  status: DebtStatus;
  notes?: string;
  updatedAt: string;
}

export interface RepaymentRecord {
  id: string;
  targetType: 'receivable' | 'debt' | 'other_receivable';
  targetId: string;
  amount: number;
  date: string;
  accountId: string;
  notes?: string;
  createdAt: string;
}

export type SavingsCategory =
  | 'house'
  | 'education'
  | 'equipment'
  | 'business'
  | 'emergency'
  | 'personal';

export interface SavingsGoal {
  id: string;
  title: string;
  category: SavingsCategory;
  targetAmount: number;
  targetDate: string;
  accountId: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SavingsTransaction {
  id: string;
  goalId: string;
  type: 'deposit' | 'withdraw';
  amount: number;
  date: string;
  accountId: string;
  reason?: string;
  createdAt: string;
}

export interface AccountTransfer {
  id: string;
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  date: string;
  notes?: string;
  createdAt: string;
}

export type NotificationKind =
  | 'rent'
  | 'utility'
  | 'school'
  | 'debt'
  | 'receivable'
  | 'savings'
  | 'overdue';

export type NotificationSeverity = 'info' | 'warning' | 'danger';

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  message: string;
  dueDate: string;
  severity: NotificationSeverity;
  read: boolean;
  relatedId: string;
}

export interface HistoryEvent {
  id: string;
  timestamp: string;
  date: string;
  kind:
    | 'income'
    | 'expense'
    | 'receivable_repayment'
    | 'other_receivable_receipt'
    | 'debt_repayment'
    | 'savings_deposit'
    | 'savings_withdraw'
    | 'transfer';
  title: string;
  amount: number;
  accountId: string;
  categoryLabel: string;
  statusLabel: string;
  refId: string;
}

export interface ThreeMonthPlanState {
  startDate: string;
  baselineAvailable: number;
  baselineMonthlyExpense: number;
  baselineSavingsRate: number;
  baselineNonEssentialShare: number;
  completedChecklistIds: string[];
}

export interface NotificationSettings {
  enabled: boolean;
  leadDays: number;
  pushEnabled: boolean;
  remindExpenses: boolean;
  remindDebts: boolean;
  remindReceivables: boolean;
  remindSavings: boolean;
}

export interface UserProfile {
  fullName: string;
  householdLabel: string;
  monthlyIncomeTarget: number;
  monthlySavingsTarget: number;
}

export type SyncEntity =
  | 'accounts'
  | 'incomes'
  | 'expenses'
  | 'receivables'
  | 'otherReceivables'
  | 'ordinaryReceivables'
  | 'debts'
  | 'repayments'
  | 'savingsGoals'
  | 'savingsTransactions'
  | 'transfers'
  | 'profile'
  | 'plan'
  | 'notificationsSettings';

export type SyncStatusState =
  | 'offline'
  | 'online_local'
  | 'syncing'
  | 'synced'
  | 'pending'
  | 'error';

export interface CustomerConfig {
  customerId: string;
  customerName: string;
  mode: 'local' | 'cloud';
  backendVersion: string;
  pinEnabled: boolean;
  pinHash?: string;
  pinSalt?: string;
  failedAttempts: number;
  lockedUntil?: number;
  lastSyncedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SyncOperation {
  opId: string;
  entity: SyncEntity | string;
  action: 'upsert' | 'delete';
  recordId: string;
  payload?: unknown;
  createdAt: string;
  updatedAt?: string;
  attempts: number;
  lastError?: string;
}

export interface LedgerData {
  profile: UserProfile;
  accounts: Account[];
  incomes: IncomeRecord[];
  expenses: ExpenseRecord[];
  receivables: ReceivableRecord[];
  otherReceivables?: OtherReceivableRecord[];
  /** @deprecated Migrated automatically into expenses. */
  ordinaryReceivables?: OrdinaryReceivableRecord[];
  debts: DebtRecord[];
  repayments: RepaymentRecord[];
  savingsGoals: SavingsGoal[];
  savingsTransactions: SavingsTransaction[];
  transfers: AccountTransfer[];
  readNotificationIds: string[];
  notificationsSettings: NotificationSettings;
  plan: ThreeMonthPlanState;
  tombstones?: Record<string, string>;
  lastUpdatedAt: string;
}

export interface DashboardSummary {
  totalInitialBalance: number;
  totalIncomeReceived: number;
  totalIncomeExpected: number;
  totalExpensesPaid: number;
  totalUpcomingExpenses: number;
  totalReceivablesOutstanding: number;
  totalDebtsOutstanding: number;
  totalSavings: number;
  availableMoney: number;
  reservedMandatory: number;
  safelySpendable: number;
  periodIncome: number;
  periodExpenses: number;
  periodSavings: number;
  accountBalances: Record<string, number>;
}

export interface FinancialAdviceItem {
  id: string;
  severity: 'info' | 'warning' | 'danger' | 'positive';
  title: string;
  explanation: string;
  metricText: string;
}
