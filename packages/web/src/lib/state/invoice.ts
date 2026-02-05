import { getContext, setContext } from 'svelte';
import type { InvoiceInput, InvoiceRecord, Settings } from '@seikyu/shared';
import type { ToastTone } from '$lib/state/toast';

export type InvoiceSummary = Pick<InvoiceRecord, 'id' | 'invoiceNo' | 'createdAt' | 'totals'>;

export type PendingFlags = {
  save: boolean;
  load: boolean;
  pdf: boolean;
  refresh: boolean;
};

export type InvoiceUiState = {
  selectedId: string;
  invoiceList: InvoiceSummary[];
  pending: PendingFlags;
  defaults: Settings | null;
  hydrated: boolean;
};

export type InvoiceContext = {
  state: InvoiceInput;
  ui: InvoiceUiState;
  applyInvoice: (input: InvoiceInput) => void;
  resetInvoice: () => void;
  refreshInvoices: () => Promise<void>;
  loadInvoice: (id: string) => Promise<void>;
  saveInvoice: (opts?: { openPdf?: boolean }) => Promise<void>;
  toast: (message: string, tone?: ToastTone) => void;
};

const INVOICE_CONTEXT = Symbol('invoice-context');

export const setInvoiceContext = (value: InvoiceContext) => {
  setContext(INVOICE_CONTEXT, value);
};

export const useInvoiceContext = () => {
  const ctx = getContext<InvoiceContext>(INVOICE_CONTEXT);
  if (!ctx) throw new Error('InvoiceContext is not available');
  return ctx;
};
