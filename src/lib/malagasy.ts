import type {
  AccountType,
  DebtStatus,
  ExpenseCategory,
  ExpenseFrequency,
  ExpenseObligation,
  ExpensePriority,
  ExpenseStatus,
  IncomeSource,
  IncomeStatus,
  SavingsCategory,
} from '../types/finance';

export const MALAGASY_MONTHS = [
  'Janoary',
  'Febroary',
  'Martsa',
  'Aprily',
  'Mey',
  'Jona',
  'Jolay',
  'Aogositra',
  'Septambra',
  'Oktobra',
  'Novambra',
  'Desambra',
] as const;

export const MALAGASY_DAYS_SHORT = [
  'Alah',
  'Alats',
  'Tal',
  'Alar',
  'Alak',
  'Zom',
  'Asab',
] as const;

export function formatAriary(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  const formatted = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${sign}${formatted} Ar`;
}

export function formatDateMg(isoDate?: string): string {
  if (!isoDate) return 'Tsy voafaritra';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return isoDate;
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const monthName = MALAGASY_MONTHS[monthIdx] ?? match[2];
  return `${day} ${monthName} ${year}`;
}

export function formatShortDateMg(isoDate?: string): string {
  if (!isoDate) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return isoDate;
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const monthName = (MALAGASY_MONTHS[monthIdx] ?? match[2]).slice(0, 3);
  return `${day} ${monthName}`;
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  cash: 'Vola an-tanana',
  mobile: 'Kaonty finday',
  bank: 'Kaonty banky',
};

export const INCOME_SOURCE_LABELS: Record<IncomeSource, string> = {
  salary: 'Karama isam-bolana',
  business: 'Vola avy amin’ny fandraharahana',
  sales: 'Varotra',
  freelance: 'Asa mahaleotena',
  side_activity: 'Asa fanampiny',
  from_person: 'Vola avy amin’olon-kafa',
  other: 'Loharano hafa',
};

export const INCOME_STATUS_LABELS: Record<IncomeStatus, string> = {
  received: 'Efa azo',
  expected: 'Mbola andrasana',
};

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  housing: 'Trano sy kojakoja',
  education: 'Zanaka sy fianarana',
  food_daily: 'Sakafo sy filana andavanandro',
  debts_obligations: 'Trosa sy adidy',
  leisure: 'Fialamboly sy tsy tena ilaina',
  savings_dev: 'Tahiry sy fampivoarana tena',
};

export const EXPENSE_SUBCATEGORIES: Record<ExpenseCategory, string[]> = {
  housing: [
    'Hofa-trano',
    'Jiro',
    'Rano',
    'Aterineto',
    'Fanamboarana trano',
  ],
  education: [
    'Saram-pianarana',
    'Fitaovam-pianarana',
    'Sakafon’ny ankizy',
    'Tsakitsaky',
    'Fitaterana',
    'Fandaniana hafa momba ny fianarana',
  ],
  food_daily: [
    'Sakafo',
    'Kojakoja an-tokantrano',
    'Fitaterana',
    'Filana andavanandro',
  ],
  debts_obligations: [
    'Famerenana trosa',
    'Adidy amin’ny fianakaviana',
    'Adidy ara-bola hafa',
  ],
  leisure: [
    'Fialamboly',
    'Fialan-tsasatra',
    'Zavatra mahafinaritra',
    'Fividianana raitra',
    'Fandaniana tsy maika',
  ],
  savings_dev: [
    'Tahiry vonjy taitra',
    'Tahiry manokana',
    'Renivola fandraharahana',
    'Fampiasam-bola',
    'Fampivoarana tena',
  ],
};

export const EXPENSE_PRIORITY_LABELS: Record<ExpensePriority, string> = {
  urgent: 'Maika indrindra',
  essential: 'Ilaina',
  flexible: 'Azo ahemotra',
};

export const EXPENSE_OBLIGATION_LABELS: Record<ExpenseObligation, string> = {
  mandatory: 'Tsy maintsy atao',
  optional: 'Azo safidiana',
};

export const EXPENSE_FREQUENCY_LABELS: Record<ExpenseFrequency, string> = {
  once: 'Indray mandeha',
  daily: 'Isan’andro',
  weekly: 'Isan-kerinandro',
  monthly: 'Isam-bolana',
  yearly: 'Isan-taona',
  custom: 'Elanelam-potoana manokana',
};

export const EXPENSE_STATUS_LABELS: Record<ExpenseStatus, string> = {
  planned: 'Efa nomanina',
  partial: 'Naloa ampahany',
  paid: 'Efa naloa',
  overdue: 'Tara fandoavana',
};

export const DEBT_STATUS_LABELS: Record<DebtStatus, string> = {
  unpaid: 'Mbola tsy voaloa',
  partial: 'Voaloa ampahany',
  paid: 'Voaloa tanteraka',
  overdue: 'Tara fandoavana',
};

export const SAVINGS_CATEGORY_LABELS: Record<SavingsCategory, string> = {
  house: 'Tahiry ho an’ny trano',
  education: 'Fianaran’ny zanaka',
  equipment: 'Fitaovana ilaina',
  business: 'Fandraharahana',
  emergency: 'Tahiry vonjy taitra',
  personal: 'Tetikasa manokana',
};
