<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    title,
    eyebrow,
    actions,
    children,
    class: className = ''
  }: {
    title?: string;
    eyebrow?: string;
    actions?: Snippet;
    children?: Snippet;
    class?: string;
  } = $props();
</script>

<svelte:options runes />
<div class={`glass-panel rounded-2xl p-5 shadow-soft ${className}`}>
  {#if title || eyebrow || actions}
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        {#if eyebrow}
          <div class="text-[0.65rem] uppercase tracking-[0.2em] text-muted">{eyebrow}</div>
        {/if}
        {#if title}
          <div class="text-lg font-semibold text-ink">{title}</div>
        {/if}
      </div>
      {#if actions}
        <div class="flex items-center gap-2">{@render actions?.()}</div>
      {/if}
    </div>
  {/if}
  <div class="mt-4">{@render children?.()}</div>
</div>
