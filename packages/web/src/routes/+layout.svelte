<script lang="ts">
  import '../app.css';
  import { QueryClient, QueryClientProvider } from '@tanstack/svelte-query';
  import LayoutShell from '$lib/components/LayoutShell.svelte';

  let { children } = $props();

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 10000,
        refetchOnWindowFocus: false,
        retry: 1
      }
    }
  });
</script>

<svelte:options runes />
<QueryClientProvider client={queryClient}>
  <LayoutShell>
    {@render children?.()}
  </LayoutShell>
</QueryClientProvider>
