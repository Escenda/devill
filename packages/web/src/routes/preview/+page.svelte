<script lang="ts">
  import {
    computeTotals,
    computeDay,
    formatCurrency,
    formatBreaks,
    formatDate,
    addDays,
    taxLabel
  } from '@seikyu/shared';
  import Card from '$lib/components/Card.svelte';
  import { useInvoiceContext } from '$lib/state/invoice';

  const { state, saveInvoice } = useInvoiceContext();

  let totals = $derived(computeTotals(state.days, state.settings, state.products));
  let dayComputed = $derived(computeDay(state.days, state.settings.hourlyRate));

  let issueDate = $derived(formatDate(new Date(), 'YYYY-MM-DD'));
  let dueDate = $derived(
    formatDate(addDays(new Date(), state.settings.invoiceDueDays || 0), 'YYYY-MM-DD')
  );

  const cur = (value: number) => formatCurrency(value, state.settings.currencySymbol);

  const taxLabelLocal = (override: 'global' | 'exclusive' | 'inclusive' | 'none') =>
    taxLabel(override, state.settings.taxMode, { globalText: '全体設定' });
</script>

<svelte:options runes />
<div class="space-y-4">
  <Card title={state.settings.invoiceTitle ?? '請求書'}>
    <div class="space-y-6">
      <div class="flex flex-wrap gap-4 text-sm text-muted">
        <div>対象: {state.year}年 {state.month}月</div>
        <div>発行日: {issueDate}</div>
        <div>支払期限: {dueDate}</div>
        <div>
          請求番号: {state.settings.invoiceNumberPrefix}
          <span class="text-muted">(未発番)</span>
        </div>
      </div>

      <div class="grid gap-6 md:grid-cols-2">
        <div>
          <div class="text-sm font-semibold">発行者</div>
          <div class="whitespace-pre-wrap text-sm text-muted">
            {state.settings.issuer.name}
            {'\n'}
            {state.settings.issuer.address}
            {'\n'}
            {state.settings.issuer.phone}
            {'\n'}
            {state.settings.issuer.email}
            {'\n'}
            登録番号: {state.settings.issuer.registrationNumber || '-'}
          </div>
        </div>
        <div>
          <div class="text-sm font-semibold">請求先</div>
          <div class="text-sm text-muted">
            {state.settings.client.company}
            {state.settings.client.dept ? ` / ${state.settings.client.dept}` : ''}
            {state.settings.client.person ? ` / ${state.settings.client.person}` : ''}
          </div>
        </div>
      </div>

      <div class="grid gap-4 md:grid-cols-3">
        <div class="rounded-xl border border-border bg-white/70 p-3">
          <div class="text-xs text-muted">税抜</div>
          <div class="text-lg font-semibold">{cur(totals.invoice.net)}</div>
        </div>
        <div class="rounded-xl border border-border bg-white/70 p-3">
          <div class="text-xs text-muted">消費税</div>
          <div class="text-lg font-semibold">{cur(totals.invoice.tax)}</div>
        </div>
        <div class="rounded-xl border border-border bg-white/70 p-3">
          <div class="text-xs text-muted">税込合計</div>
          <div class="text-lg font-semibold">{cur(totals.invoice.gross)}</div>
        </div>
      </div>

      <div>
        <div class="mb-2 text-sm font-semibold">明細</div>
        <div class="overflow-x-auto">
          <table class="w-full min-w-[720px] border-separate border-spacing-y-2 text-sm">
            <thead class="text-left text-xs uppercase tracking-[0.2em] text-muted">
              <tr>
                <th class="px-3">品目</th>
                <th class="px-3 text-right">単価</th>
                <th class="px-3 text-right">数量</th>
                <th class="px-3 text-right">金額</th>
                <th class="px-3 text-right">税区分</th>
              </tr>
            </thead>
            <tbody>
              <tr class="rounded-xl bg-white/70">
                <td class="px-3 py-2">{state.settings.hourlyItemName || '作業費（時間単価）'}</td>
                <td class="px-3 py-2 text-right">{cur(state.settings.hourlyRate)}</td>
                <td class="px-3 py-2 text-right">{totals.totalHours.toFixed(2)} h</td>
                <td class="px-3 py-2 text-right">{cur(totals.hourlyAmount)}</td>
                <td class="px-3 py-2 text-right">
                  {taxLabelLocal(state.settings.hourlyTaxOverride || 'global')}
                </td>
              </tr>
              {#each totals.productLines as line (line.id)}
                <tr class="rounded-xl bg-white/70">
                  <td class="px-3 py-2">{line.name}</td>
                  <td class="px-3 py-2 text-right">{cur(line.unitPrice)}</td>
                  <td class="px-3 py-2 text-right">{line.qty}{line.unit}</td>
                  <td class="px-3 py-2 text-right">{cur(line.lineAmount)}</td>
                  <td class="px-3 py-2 text-right">{taxLabelLocal(line.taxOverride)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <div class="mb-2 text-sm font-semibold">日報（タイムシート）</div>
        <div class="overflow-x-auto">
          <table class="w-full min-w-[900px] border-separate border-spacing-y-2 text-sm">
            <thead class="text-left text-xs uppercase tracking-[0.2em] text-muted">
              <tr>
                <th class="px-3">日付</th>
                <th class="px-3">開始</th>
                <th class="px-3">終了</th>
                <th class="px-3">休憩</th>
                <th class="px-3">作業内容</th>
                <th class="px-3 text-right">稼働(h)</th>
                <th class="px-3 text-right">金額</th>
              </tr>
            </thead>
            <tbody>
              {#each state.days as day, index (day.date)}
                <tr class="rounded-xl bg-white/70">
                  <td class="px-3 py-2 text-muted">{day.date}</td>
                  <td class="px-3 py-2">{day.start}</td>
                  <td class="px-3 py-2">{day.end}</td>
                  <td class="px-3 py-2 text-muted">{formatBreaks(day.breaks, ' / ')}</td>
                  <td class="px-3 py-2">{day.note ?? ''}</td>
                  <td class="px-3 py-2 text-right">{(dayComputed[index]?.netHours ?? 0).toFixed(2)}</td>
                  <td class="px-3 py-2 text-right">
                    {cur(Math.round((dayComputed[index]?.netHours ?? 0) * (state.settings.hourlyRate || 0)))}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </div>

      <div class="flex justify-end">
        <button
          class="rounded-lg border border-border px-4 py-2 text-xs font-semibold"
          onclick={() => saveInvoice({ openPdf: true })}
        >
          PDFを新規生成して開く
        </button>
      </div>
    </div>
  </Card>
</div>
