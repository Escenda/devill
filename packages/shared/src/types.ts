export type TaxMode = 'exclusive' | 'inclusive';
export type ItemTaxOverride = 'global' | 'exclusive' | 'inclusive' | 'none';

export type Break = { start: string; end: string };
export type DayRow = { date: string; start: string; end: string; breaks: Break[]; note?: string };

export type Settings = {
  currencySymbol: string;
  taxRate: number; // 0.1 for 10%
  taxMode: TaxMode;
  hourlyRate: number;
  invoiceDueDays: number;
  invoiceTitle: string;
  invoiceNumberPrefix: string;
  invoiceSubject?: string;
  hourlyItemName?: string;
  hourlyTaxOverride?: ItemTaxOverride;
  issuer: {
    name: string;
    address: string;
    phone: string;
    email: string;
    bank: string;
    bankDetails?: {
      bankName?: string;
      bankCode?: string;
      branch?: string;
      branchCode?: string;
      accountType?: '普通' | '当座' | '貯蓄' | 'その他';
      accountNumber?: string;
      accountHolder?: string;
    };
    registrationNumber?: string;
    note?: string;
  };
  client: { company: string; dept?: string; person?: string; address?: string };
};

export type Product = {
  id: string;
  name: string;
  unit: string;
  qty: number;
  unitPrice: number;
  taxOverride: ItemTaxOverride; // 税モード: global/exclusive/inclusive/none
  taxRateOverride?: number | null; // 個別税率（null/undefinedなら全体設定）
};

export type DayComputed = {
  workMin: number;
  breakMin: number;
  netMin: number;
  netHours: number;
  amount: number;
};

export type Totals = {
  totalHours: number;
  hourlyAmount: number;
  productLines: Array<
    Product & { lineAmount: number; appliedTaxRate: number; appliedTaxMode: 'exclusive' | 'inclusive' | 'none' }
  >;
  invoice: { net: number; tax: number; gross: number };
};

export type InvoiceInput = {
  year: number;
  month: number; // 1-12
  settings: Settings;
  days: DayRow[];
  products: Product[];
};

export type InvoiceRecord = InvoiceInput & {
  id: string;
  createdAt: string; // ISO
  invoiceNo: string;
  dueDate: string; // ISO
  totals: Totals;
};

