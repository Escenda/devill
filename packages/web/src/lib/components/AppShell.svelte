<script lang="ts">
  import type { Snippet } from 'svelte';
  import { page } from '$app/state';
  import { Button } from 'bits-ui';
  import { formatDate } from '@seikyu/shared';
  import { useInvoiceContext } from '$lib/state/invoice';

  let { children }: { children?: Snippet } = $props();

  const { ui, refreshInvoices, loadInvoice, resetInvoice, saveInvoice } = useInvoiceContext();
  let mobileNavOpen = $state(false);

  const navItems = [
    { label: '日報', href: '/' },
    { label: '設定', href: '/settings' },
    { label: 'プレビュー', href: '/preview' }
  ];

  let currentPath = $derived(page.url.pathname);

  const handleSelect = async (event: Event) => {
    const target = event.currentTarget as HTMLSelectElement;
    const id = target.value;
    if (!id) {
      resetInvoice();
      return;
    }
    await loadInvoice(id);
  };
</script>

<svelte:options runes />
<div class="min-h-dvh">
  <header class="border-b border-border/60 bg-white/70 backdrop-blur md:hidden">
    <div class="flex items-center justify-between gap-2 px-4 py-3">
      <div class="text-sm font-semibold">SeikyuBoard</div>
      <div class="flex items-center gap-2">
        <Button.Root
          class="rounded-full border border-border px-3 py-1 text-xs font-semibold"
          onclick={() => saveInvoice({ openPdf: true })}
        >
          PDF
        </Button.Root>
        <button
          class="rounded-full border border-border px-3 py-1 text-xs font-semibold"
          onclick={() => (mobileNavOpen = !mobileNavOpen)}
        >
          Menu
        </button>
      </div>
    </div>
    {#if mobileNavOpen}
      <div class="border-t border-border/60 bg-white/80 px-4 py-3">
        <div class="space-y-3">
          <div class="space-y-2">
            <div class="text-xs uppercase tracking-[0.2em] text-muted">請求書</div>
            <select
              class="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
              value={ui.selectedId}
              onchange={handleSelect}
            >
              <option value="">(新規作成)</option>
              {#each ui.invoiceList as inv}
                <option value={inv.id}>
                  {inv.invoiceNo || inv.id} / {formatDate(inv.createdAt, 'YYYY-MM-DD')}
                </option>
              {/each}
            </select>
            <Button.Root
              class="w-full rounded-lg border border-border px-3 py-2 text-xs"
              onclick={refreshInvoices}
            >
              更新
            </Button.Root>
          </div>
          <nav class="flex flex-col gap-1">
            {#each navItems as item}
              <a
                href={item.href}
                class={`rounded-lg px-3 py-2 text-sm ${
                  currentPath === item.href
                    ? 'bg-ink text-white'
                    : 'text-muted hover:bg-white/70 hover:text-ink'
                }`}
              >
                {item.label}
              </a>
            {/each}
          </nav>
        </div>
      </div>
    {/if}
  </header>

  <div class="mx-auto max-w-screen-2xl md:flex">
    <aside class="hidden md:flex w-64 shrink-0 flex-col gap-4 border-r border-border/60 bg-white/70 px-4 py-6 backdrop-blur">
      <div>
        <div class="text-sm font-semibold">SeikyuBoard</div>
        <div class="text-xs uppercase tracking-[0.2em] text-muted">請求書</div>
      </div>
      <div class="space-y-2">
        <select
          class="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
          value={ui.selectedId}
          onchange={handleSelect}
        >
          <option value="">(新規作成)</option>
          {#each ui.invoiceList as inv}
            <option value={inv.id}>
              {inv.invoiceNo || inv.id} / {formatDate(inv.createdAt, 'YYYY-MM-DD')}
            </option>
          {/each}
        </select>
        <Button.Root
          class="w-full rounded-lg border border-border px-3 py-2 text-xs"
          onclick={refreshInvoices}
        >
          更新
        </Button.Root>
      </div>

      <nav class="flex flex-col gap-1">
        {#each navItems as item}
          <a
            href={item.href}
            class={`rounded-lg px-3 py-2 text-sm ${
              currentPath === item.href
                ? 'bg-ink text-white'
                : 'text-muted hover:bg-white/70 hover:text-ink'
            }`}
          >
            {item.label}
          </a>
        {/each}
      </nav>

      <div class="mt-auto">
        <Button.Root
          class="w-full rounded-lg bg-ink px-4 py-2 text-xs font-semibold text-white"
          onclick={() => saveInvoice({ openPdf: true })}
        >
          PDF
        </Button.Root>
      </div>
    </aside>

    <main class="flex-1 p-4 md:p-6">{@render children?.()}</main>
  </div>
</div>
