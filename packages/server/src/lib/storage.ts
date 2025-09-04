import { promises as fs } from 'fs';
import path from 'path';
import { nanoid } from 'nanoid';
import { InvoiceInput, InvoiceRecord, computeTotals, addDays, toISO } from '@seikyu/shared';

const DATA_DIR = path.resolve('data');
const INVOICE_DIR = path.join(DATA_DIR, 'invoices');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

type State = {
  invoiceCounters: Record<string, number>; // prefix -> counter
};

async function ensureDirs() {
  await fs.mkdir(INVOICE_DIR, { recursive: true });
}

async function loadState(): Promise<State> {
  await ensureDirs();
  try {
    const raw = await fs.readFile(STATE_FILE, 'utf-8');
    return JSON.parse(raw) as State;
  } catch {
    return { invoiceCounters: {} };
  }
}

async function saveState(s: State) {
  await ensureDirs();
  await fs.writeFile(STATE_FILE, JSON.stringify(s, null, 2), 'utf-8');
}

export async function allocateInvoiceNo(prefix: string): Promise<string> {
  const state = await loadState();
  const cur = state.invoiceCounters[prefix] || 0;
  const next = cur + 1;
  state.invoiceCounters[prefix] = next;
  await saveState(state);
  return `${prefix}${String(next).padStart(3, '0')}`;
}

export async function saveInvoice(input: InvoiceInput): Promise<InvoiceRecord> {
  await ensureDirs();
  const id = nanoid(12);
  const createdAt = new Date().toISOString();
  const totals = computeTotals(input.days, input.settings, input.products);
  const invoiceNo = await allocateInvoiceNo(input.settings.invoiceNumberPrefix);
  const dueDate = toISO(addDays(createdAt, input.settings.invoiceDueDays || 0));
  const rec: InvoiceRecord = { ...input, id, createdAt, totals, invoiceNo, dueDate };
  const jsonPath = path.join(INVOICE_DIR, `${id}.json`);
  await fs.writeFile(jsonPath, JSON.stringify(rec, null, 2), 'utf-8');
  return rec;
}

export async function updateInvoice(id: string, input: InvoiceInput): Promise<InvoiceRecord | null> {
  await ensureDirs();
  const existing = await loadInvoice(id);
  if (!existing) return null;
  const createdAt = existing.createdAt;
  const totals = computeTotals(input.days, input.settings, input.products);
  const dueDate = toISO(addDays(createdAt, input.settings.invoiceDueDays || 0));
  const rec: InvoiceRecord = {
    ...input,
    id,
    createdAt,
    invoiceNo: existing.invoiceNo,
    dueDate,
    totals,
  };
  const jsonPath = path.join(INVOICE_DIR, `${id}.json`);
  await fs.writeFile(jsonPath, JSON.stringify(rec, null, 2), 'utf-8');
  return rec;
}

export async function loadInvoice(id: string): Promise<InvoiceRecord | null> {
  try {
    const p = path.join(INVOICE_DIR, `${id}.json`);
    const raw = await fs.readFile(p, 'utf-8');
    return JSON.parse(raw) as InvoiceRecord;
  } catch {
    return null;
  }
}

export async function listInvoices(): Promise<
  Array<Pick<InvoiceRecord, 'id' | 'invoiceNo' | 'createdAt' | 'totals'>>
> {
  await ensureDirs();
  const files = await fs.readdir(INVOICE_DIR);
  const ids = files
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.replace(/\.json$/, ''))
    .sort();
  const out: Array<Pick<InvoiceRecord, 'id' | 'invoiceNo' | 'createdAt' | 'totals'>> = [];
  for (const id of ids) {
    const rec = await loadInvoice(id);
    if (rec)
      out.push({
        id: rec.id,
        invoiceNo: rec.invoiceNo,
        createdAt: rec.createdAt,
        totals: rec.totals,
      });
  }
  return out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export const paths = { DATA_DIR, INVOICE_DIR };
