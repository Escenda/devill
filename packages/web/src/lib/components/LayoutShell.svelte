<script lang="ts">
  import type { Snippet } from 'svelte';
  import { createQuery } from '@tanstack/svelte-query';
  import { toStore } from 'svelte/store';
  import { browser } from '$app/environment';
  import { page } from '$app/state';
  import { defaultSettings, genDays, type InvoiceInput, type InvoiceRecord, type Settings } from '@seikyu/shared';
  import { fetchJson } from '$lib/api/client';
  import { setInvoiceContext, type InvoiceSummary } from '$lib/state/invoice';
  import type { Toast, ToastTone } from '$lib/state/toast';
  import AppShell from '$lib/components/AppShell.svelte';
  import ToastHost from '$lib/components/ToastHost.svelte';

  let { children }: { children?: Snippet } = $props();

  const now = new Date();
  const fallbackSettings = defaultSettings();
  const cloneSettings = (input: Settings) => JSON.parse(JSON.stringify(input)) as Settings;

  let invoiceState = $state<InvoiceInput>({
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    settings: cloneSettings(fallbackSettings),
    days: genDays(now.getFullYear(), now.getMonth() + 1),
    products: []
  });

  let ui = $state({
    selectedId: '',
    invoiceList: [] as InvoiceSummary[],
    pending: {
      save: false,
      load: false,
      pdf: false,
      refresh: false
    },
    defaults: null as Settings | null,
    hydrated: false
  });

  let toasts = $state<Toast[]>([]);
  const toastTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let listErrorNotified = $state(false);

  const toast = (message: string, tone: ToastTone = 'info') => {
    const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    toasts = [...toasts, { id, message, tone }];
    const timer = setTimeout(() => {
      dismissToast(id);
    }, 4000);
    toastTimers.set(id, timer);
  };

  const dismissToast = (id: string) => {
    const timer = toastTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimers.delete(id);
    }
    toasts = toasts.filter((t) => t.id !== id);
  };

  const baseQuery = (key: string[], path: string) =>
    toStore(() => ({
      queryKey: key,
      queryFn: () => fetchJson(path),
      enabled: browser
    }));

  const invoicesQuery = createQuery(baseQuery(['invoices'], '/api/invoices'));
  const defaultsQuery = createQuery(baseQuery(['config', 'defaults'], '/api/config/defaults'));

  const applyInvoice = (input: InvoiceInput) => {
    invoiceState.year = input.year;
    invoiceState.month = input.month;
    invoiceState.settings = input.settings;
    invoiceState.days = input.days;
    invoiceState.products = input.products ?? [];
  };

  const updateUrl = (id?: string) => {
    if (!browser) return;
    const url = new URL(page.url);
    if (id) {
      url.searchParams.set('invoice', id);
    } else {
      url.searchParams.delete('invoice');
    }
    history.replaceState(null, '', url);
  };

  const resetInvoice = () => {
    const current = new Date();
    const settings = cloneSettings(ui.defaults ?? fallbackSettings);
    invoiceState.year = current.getFullYear();
    invoiceState.month = current.getMonth() + 1;
    invoiceState.settings = settings;
    invoiceState.days = genDays(invoiceState.year, invoiceState.month);
    invoiceState.products = [];
    ui.selectedId = '';
    updateUrl();
  };

  const refreshInvoices = async () => {
    ui.pending.refresh = true;
    try {
      const refetch = (invoicesQuery as { refetch?: () => Promise<unknown> }).refetch;
      if (typeof refetch === 'function') {
        await refetch();
      } else {
        const list = await fetchJson<InvoiceSummary[]>('/api/invoices');
        ui.invoiceList = list;
      }
    } catch (error) {
      toast('請求書一覧の取得に失敗しました', 'error');
    } finally {
      ui.pending.refresh = false;
    }
  };

  const loadInvoice = async (id: string) => {
    if (!id) return;
    ui.pending.load = true;
    try {
      const rec = await fetchJson<InvoiceRecord>(`/api/invoices/${id}`);
      applyInvoice(rec);
      ui.selectedId = rec.id;
      updateUrl(rec.id);
    } catch (error) {
      toast('請求書の読み込みに失敗しました', 'error');
    } finally {
      ui.pending.load = false;
    }
  };

  const saveInvoice = async (opts?: { openPdf?: boolean }) => {
    ui.pending.save = true;
    if (opts?.openPdf) ui.pending.pdf = true;
    try {
      const normalizedProducts = invoiceState.products.map((product) => ({
        ...product,
        taxRateOverride: product.taxRateOverride == null ? undefined : product.taxRateOverride
      }));
      const payload: InvoiceInput = {
        year: invoiceState.year,
        month: invoiceState.month,
        settings: invoiceState.settings,
        days: invoiceState.days,
        products: normalizedProducts
      };

      let rec: InvoiceRecord;
      if (ui.selectedId) {
        rec = await fetchJson<InvoiceRecord>(`/api/invoices/${ui.selectedId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      } else {
        rec = await fetchJson<InvoiceRecord>('/api/invoices', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      }

      ui.selectedId = rec.id;
      applyInvoice(rec);
      updateUrl(rec.id);
      await refreshInvoices();

      if (opts?.openPdf) {
        window.open(`/api/invoices/${rec.id}/pdf`, '_blank');
      }

      toast('保存しました', 'success');
    } catch (error) {
      toast('保存に失敗しました', 'error');
    } finally {
      ui.pending.save = false;
      ui.pending.pdf = false;
    }
  };

  $effect(() => {
    const data = $invoicesQuery.data as InvoiceSummary[] | undefined;
    if (Array.isArray(data)) {
      ui.invoiceList = data;
    }
  });

  $effect(() => {
    if ($invoicesQuery.isError && !listErrorNotified) {
      toast('請求書一覧の取得に失敗しました', 'error');
      listErrorNotified = true;
    } else if (!$invoicesQuery.isError && listErrorNotified) {
      listErrorNotified = false;
    }
  });

  $effect(() => {
    if ($defaultsQuery.data) {
      ui.defaults = $defaultsQuery.data as Settings;
    } else if ($defaultsQuery.isError) {
      ui.defaults = fallbackSettings;
    }
  });

  $effect(() => {
    if (!browser || ui.hydrated) return;
    const defaultsReady = !!ui.defaults || $defaultsQuery.isError;
    const raw = localStorage.getItem('seikyu_state');
    const storedId = localStorage.getItem('seikyu_selected_id') ?? '';
    const urlId = page.url.searchParams.get('invoice') ?? '';

    if (!raw && !defaultsReady) return;

    if (raw) {
      try {
        const parsed = JSON.parse(raw) as InvoiceInput;
        applyInvoice(parsed);
      } catch {
        resetInvoice();
      }
    } else {
      resetInvoice();
    }

    ui.selectedId = urlId || storedId;
    ui.hydrated = true;

    if (ui.selectedId) {
      void loadInvoice(ui.selectedId);
    }
  });

  $effect(() => {
    if (!browser || !ui.hydrated) return;
    localStorage.setItem('seikyu_state', JSON.stringify(invoiceState));
    localStorage.setItem('seikyu_selected_id', ui.selectedId);
  });

  setInvoiceContext({
    state: invoiceState,
    ui,
    applyInvoice,
    resetInvoice,
    refreshInvoices,
    loadInvoice,
    saveInvoice,
    toast
  });
</script>

<svelte:options runes />
<AppShell>
  {@render children?.()}
</AppShell>
<ToastHost toasts={toasts} onDismiss={dismissToast} />
