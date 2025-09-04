import dayjs from 'dayjs';
import { DayRow, ItemTaxOverride, Settings, TaxMode, Totals } from './types';

export function parseTimeToMinutes(t: string | null | undefined): number | null {
  if (!t) return null;
  if (!/^\d{2}:\d{2}$/.test(t)) return null;
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

export function minutesDiff(startM: number | null, endM: number | null): number {
  if (startM == null || endM == null) return 0;
  let e = endM;
  if (e < startM) e += 24 * 60; // cross midnight
  return Math.max(0, e - startM);
}

export function splitTax(
  amount: number,
  taxRate: number,
  mode: TaxMode
): { net: number; tax: number; gross: number } {
  if (!amount) return { net: 0, tax: 0, gross: 0 };
  if (mode === 'inclusive') {
    const gross = amount;
    const net = Math.round(gross / (1 + taxRate));
    const tax = gross - net;
    return { net, tax, gross };
  } else {
    const net = amount;
    const tax = Math.round(net * taxRate);
    return { net, tax, gross: net + tax };
  }
}

export function computeDay(rows: DayRow[], hourlyRate: number) {
  return rows.map((row) => {
    const s = parseTimeToMinutes(row.start);
    const e = parseTimeToMinutes(row.end);
    const workMin = minutesDiff(s, e);
    const breakMin = (row.breaks || []).reduce(
      (acc, b) => acc + minutesDiff(parseTimeToMinutes(b.start), parseTimeToMinutes(b.end)),
      0
    );
    const netMin = Math.max(0, workMin - breakMin);
    const netHours = netMin / 60;
    const amount = Math.round(netHours * (hourlyRate || 0));
    return { workMin, breakMin, netMin, netHours, amount };
  });
}

export function computeTotals(
  rows: DayRow[],
  settings: Settings,
  products: InvoiceProduct[]
): Totals {
  const dayComputed = computeDay(rows, settings.hourlyRate);
  const totalNetMin = dayComputed.reduce((a, c) => a + c.netMin, 0);
  const totalHours = totalNetMin / 60;
  const hourlyAmount = Math.round(totalHours * (settings.hourlyRate || 0));

  const productLines = products.map((p) => {
    const lineAmount = Math.round((p.unitPrice || 0) * (p.qty || 0));
    const appliedTaxMode: 'exclusive' | 'inclusive' | 'none' =
      (p.taxOverride || 'global') === 'none'
        ? 'none'
        : (p.taxOverride || 'global') === 'global'
        ? settings.taxMode
        : (p.taxOverride as Exclude<ItemTaxOverride, 'global' | 'none'>);
    const appliedTaxRate = p.taxRateOverride == null ? settings.taxRate : p.taxRateOverride;
    return { ...p, lineAmount, appliedTaxMode, appliedTaxRate };
  });

  let net = 0,
    tax = 0,
    gross = 0;
  const hourlyOverride = settings.hourlyTaxOverride || 'global';
  const hourlyMode = hourlyOverride === 'global' ? settings.taxMode : (hourlyOverride === 'none' ? 'exclusive' : hourlyOverride);
  if (hourlyOverride === 'none') {
    net += hourlyAmount;
    gross += hourlyAmount;
  } else {
    const t1 = splitTax(hourlyAmount, settings.taxRate, hourlyMode as TaxMode);
    net += t1.net;
    tax += t1.tax;
    gross += t1.gross;
  }

  for (const pl of productLines) {
    if (pl.appliedTaxMode === 'none') {
      net += pl.lineAmount;
      gross += pl.lineAmount;
    } else {
      const t = splitTax(pl.lineAmount, pl.appliedTaxRate, pl.appliedTaxMode as TaxMode);
      net += t.net;
      tax += t.tax;
      gross += t.gross;
    }
  }

  return { totalHours, hourlyAmount, productLines, invoice: { net, tax, gross } };
}

export function defaultSettings(): Settings {
  const today = dayjs();
  return {
    currencySymbol: '¥',
    taxRate: 0.1,
    taxMode: 'exclusive',
    hourlyRate: 3750,
    invoiceDueDays: 28,
    invoiceTitle: '請求書',
    invoiceNumberPrefix: `INV-${today.format('YYYYMM')}-`,
    invoiceSubject: '',
    hourlyItemName: '作業費（時間単価）',
    hourlyTaxOverride: 'global',
    issuer: {
      name: 'エシェンダ（屋号/氏名）',
      address: '〒000-0000 栃木県足利市…',
      phone: '090-xxxx-xxxx',
      email: 'you@example.com',
      bank: '〇〇銀行 〇〇支店 普通 1234567 エシェンダ',
      registrationNumber: '',
      bankDetails: {
        bankName: '',
        bankCode: '',
        branch: '',
        branchCode: '',
        accountType: '普通',
        accountNumber: '',
        accountHolder: '',
      },
      note: '振込手数料は貴社ご負担にてお願いいたします。',
    },
    client: { company: '〇〇株式会社', dept: '', person: '△△ 様', address: '' },
  };
}

export type InvoiceProduct = {
  id: string;
  name: string;
  unit: string;
  qty: number;
  unitPrice: number;
  taxOverride: ItemTaxOverride;
  taxRateOverride?: number | null;
};

