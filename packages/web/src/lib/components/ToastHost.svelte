<script lang="ts">
  import type { Toast, ToastTone } from '$lib/state/toast';

  let {
    toasts,
    onDismiss
  }: {
    toasts: Toast[];
    onDismiss: (id: string) => void;
  } = $props();

  const toneClasses: Record<ToastTone, string> = {
    success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    error: 'border-rose-200 bg-rose-50 text-rose-900',
    info: 'border-slate-200 bg-white text-ink'
  };
</script>

<svelte:options runes />
<div class="fixed right-4 top-4 z-50 space-y-2">
  {#each toasts as toast (toast.id)}
    <div class={`flex items-start gap-3 rounded-xl border px-3 py-2 shadow-soft ${toneClasses[toast.tone]}`}>
      <div class="text-sm font-medium">{toast.message}</div>
      <button
        class="ml-auto text-xs uppercase tracking-widest text-muted"
        onclick={() => onDismiss(toast.id)}
      >
        Close
      </button>
    </div>
  {/each}
</div>
