<script lang="ts">
  import { browser } from '$app/environment';
  import {
    computeTotals,
    genDays,
    updateDay,
    updateBreak,
    addBreak,
    removeBreak,
    type DayRow
  } from '@seikyu/shared';
  import { fetchJson } from '$lib/api/client';
  import Card from '$lib/components/Card.svelte';
  import { useInvoiceContext } from '$lib/state/invoice';

  const { state: invoiceState, toast } = useInvoiceContext();

  let totals = $derived(computeTotals(invoiceState.days, invoiceState.settings, invoiceState.products));

  type FixedFlags = {
    lockTimes: boolean;
    lockBreaks: boolean;
    lockNote: boolean;
    holiday: boolean;
  };

  const defaultFixed = (): FixedFlags => ({
    lockTimes: false,
    lockBreaks: false,
    lockNote: false,
    holiday: false
  });

  let aiMemo = $state('');
  let aiNotesRaw = $state('設計\n実装\n会議\n資料作成');
  let aiMaxHours = $state('');
  let aiPending = $state(false);
  let fixedByDate = $state<Record<string, FixedFlags>>({});
  let memoHydrated = $state(false);
  let fixedHydrated = $state(false);

  let memoKey = $derived(`seikyu_ai_memo_${invoiceState.year}-${invoiceState.month}`);
  let notesKey = $derived('seikyu_ai_notes_pool');
  let maxHoursKey = $derived(`seikyu_ai_max_hours_${invoiceState.year}-${invoiceState.month}`);
  let fixedKey = $derived(`seikyu_ai_fixed_${invoiceState.year}-${invoiceState.month}`);

  const normalizeFixed = (raw: Record<string, FixedFlags>) => {
    const dates = new Set(invoiceState.days.map((day) => day.date));
    const next: Record<string, FixedFlags> = {};
    for (const [date, flags] of Object.entries(raw)) {
      if (!dates.has(date) || !flags) continue;
      next[date] = { ...defaultFixed(), ...flags };
    }
    return next;
  };

  const setFixed = (date: string, patch: Partial<FixedFlags>) => {
    fixedByDate = {
      ...fixedByDate,
      [date]: { ...defaultFixed(), ...(fixedByDate[date] ?? {}), ...patch }
    };
  };

  const toggleHoliday = (index: number, date: string, enabled: boolean) => {
    if (enabled) {
      const current = invoiceState.days[index];
      invoiceState.days = updateDay(invoiceState.days, index, {
        start: '',
        end: '',
        breaks: [],
        note: current.note?.trim() ? current.note : '休み'
      });
      setFixed(date, { holiday: true, lockTimes: true, lockBreaks: true, lockNote: true });
    } else {
      setFixed(date, { holiday: false, lockTimes: false, lockBreaks: false, lockNote: false });
    }
  };

  const buildFixedPayload = () => {
    return invoiceState.days.flatMap((day) => {
      const fixed = fixedByDate[day.date];
      if (!fixed) return [];
      const locked = fixed.lockTimes || fixed.lockBreaks || fixed.lockNote || fixed.holiday;
      if (!locked) return [];
      return [
        {
          date: day.date,
          start: day.start,
          end: day.end,
          breaks: day.breaks ?? [],
          note: day.note ?? '',
          lockTimes: fixed.lockTimes || fixed.holiday,
          lockBreaks: fixed.lockBreaks || fixed.holiday,
          lockNote: fixed.lockNote || fixed.holiday,
          holiday: fixed.holiday
        }
      ];
    });
  };

  const runAi = async () => {
    if (aiPending) return;
    aiPending = true;
    try {
      const notesPool = aiNotesRaw
        .split(/[,，\n]/)
        .map((entry) => entry.trim())
        .filter(Boolean);
      const maxHoursValue = aiMaxHours.trim().normalize('NFKC').replace(/[^0-9.]/g, '');
      const maxHours = Number(maxHoursValue);
      const payload = {
        year: invoiceState.year,
        month: invoiceState.month,
        days: invoiceState.days,
        memo: aiMemo.trim(),
        fixed: buildFixedPayload(),
        mode: 'day',
        notesPool,
        maxHours: Number.isFinite(maxHours) && maxHours > 0 ? maxHours : undefined
      };
      const result = await fetchJson<{ days: DayRow[] }>('/api/ai/daily', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (Array.isArray(result.days)) {
        invoiceState.days = result.days;
      }
      toast('AIで日次入力を生成しました', 'success');
    } catch {
      toast('AI生成に失敗しました', 'error');
    } finally {
      aiPending = false;
    }
  };

  $effect(() => {
    if (!browser) return;
    memoHydrated = false;
    aiMemo = localStorage.getItem(memoKey) ?? '';
    memoHydrated = true;
  });

  $effect(() => {
    if (!browser || !memoHydrated) return;
    localStorage.setItem(memoKey, aiMemo);
  });

  $effect(() => {
    if (!browser) return;
    const stored = localStorage.getItem(notesKey);
    if (stored) aiNotesRaw = stored;
  });

  $effect(() => {
    if (!browser) return;
    localStorage.setItem(notesKey, aiNotesRaw);
  });

  $effect(() => {
    if (!browser) return;
    const stored = localStorage.getItem(maxHoursKey);
    if (stored) aiMaxHours = stored;
  });

  $effect(() => {
    if (!browser) return;
    if (aiMaxHours) {
      localStorage.setItem(maxHoursKey, aiMaxHours);
    } else {
      localStorage.removeItem(maxHoursKey);
    }
  });

  $effect(() => {
    if (!browser) return;
    fixedHydrated = false;
    const raw = localStorage.getItem(fixedKey);
    if (!raw) {
      fixedByDate = {};
      fixedHydrated = true;
      return;
    }
    try {
      const parsed = JSON.parse(raw) as Record<string, FixedFlags>;
      fixedByDate = normalizeFixed(parsed);
    } catch {
      fixedByDate = {};
    }
    fixedHydrated = true;
  });

  $effect(() => {
    if (!browser || !fixedHydrated) return;
    localStorage.setItem(fixedKey, JSON.stringify(fixedByDate));
  });

  const regenerateDays = () => {
    invoiceState.days = genDays(invoiceState.year, invoiceState.month);
  };

  const updateYear = (event: Event) => {
    const target = event.currentTarget as HTMLInputElement;
    const value = Number(target.value);
    if (!Number.isNaN(value)) invoiceState.year = value;
  };

  const updateMonth = (event: Event) => {
    const target = event.currentTarget as HTMLInputElement;
    const value = Number(target.value);
    if (Number.isNaN(value)) return;
    invoiceState.month = Math.min(12, Math.max(1, value));
  };
</script>

<svelte:options runes />
<div class="space-y-4">
  <Card title="集計">
    <div class="flex flex-wrap items-center gap-3">
      <div class="flex items-center gap-2">
        <label class="text-sm text-muted" for="year">年</label>
        <input
          id="year"
          type="number"
          class="w-28 rounded-lg border border-border bg-white px-3 py-2 text-sm"
          value={invoiceState.year}
          oninput={updateYear}
        />
      </div>
      <div class="flex items-center gap-2">
        <label class="text-sm text-muted" for="month">月</label>
        <input
          id="month"
          type="number"
          class="w-24 rounded-lg border border-border bg-white px-3 py-2 text-sm"
          min="1"
          max="12"
          value={invoiceState.month}
          oninput={updateMonth}
        />
      </div>
      <button
        class="rounded-lg border border-border bg-white px-3 py-2 text-xs font-semibold"
        onclick={regenerateDays}
      >
        日付行を生成
      </button>
      <div class="ml-auto text-sm text-muted">
        合計 稼働: <span class="font-semibold text-ink">{totals.totalHours.toFixed(2)} h</span> /
        請求基礎: <span class="font-semibold text-ink">{totals.hourlyAmount.toLocaleString('ja-JP')}</span>
      </div>
    </div>
  </Card>

  <Card title="AI自動入力">
    <div class="grid gap-4 md:grid-cols-[1fr_auto] md:items-end">
      <div class="space-y-3">
        <div class="space-y-2">
          <label class="text-xs uppercase tracking-[0.2em] text-muted" for="ai-memo">メモ</label>
          <textarea
            id="ai-memo"
            class="min-h-[88px] w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
            placeholder="今月の予定や固定条件（例: 13日の16時〜18時まで定例、24〜31は休み0、合計時間が102時間未満）"
            value={aiMemo}
            oninput={(event) => {
              const target = event.currentTarget as HTMLTextAreaElement;
              aiMemo = target.value;
            }}
          ></textarea>
        </div>
        <div class="grid gap-3 md:grid-cols-2">
          <div class="space-y-2">
            <label class="text-xs uppercase tracking-[0.2em] text-muted" for="ai-notes">作業内容候補</label>
            <textarea
              id="ai-notes"
              class="min-h-[88px] w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
              value={aiNotesRaw}
              oninput={(event) => {
                const target = event.currentTarget as HTMLTextAreaElement;
                aiNotesRaw = target.value;
              }}
            ></textarea>
          </div>
          <div class="space-y-2">
            <label class="text-xs uppercase tracking-[0.2em] text-muted" for="ai-max-hours">
              合計時間上限
            </label>
            <input
              id="ai-max-hours"
              type="number"
              class="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
              placeholder="例: 102"
              value={aiMaxHours}
              oninput={(event) => {
                const target = event.currentTarget as HTMLInputElement;
                aiMaxHours = target.value;
              }}
            />
            <div class="text-xs text-muted">
              固定にチェックした行はAI生成で上書きしません。
            </div>
          </div>
        </div>
      </div>
      <button
        class="h-11 rounded-lg bg-ink px-4 text-sm font-semibold text-white disabled:opacity-60"
        disabled={aiPending}
        onclick={runAi}
      >
        {aiPending ? '生成中...' : 'AIで日次入力を生成'}
      </button>
    </div>
  </Card>

  <Card title="日次入力">
    <div class="overflow-x-auto">
      <table class="w-full min-w-[1040px] border-separate border-spacing-y-2 text-sm">
        <thead class="text-left text-xs uppercase tracking-[0.2em] text-muted">
          <tr>
            <th class="px-3">日付</th>
            <th class="px-3">開始</th>
            <th class="px-3">終了</th>
            <th class="px-3">休憩（複数可）</th>
            <th class="px-3">作業内容</th>
            <th class="px-3">固定</th>
          </tr>
        </thead>
        <tbody class="text-sm">
          {#each invoiceState.days as day, index (day.date)}
            {@const fixed = fixedByDate[day.date] ?? defaultFixed()}
            <tr class="rounded-xl bg-white/70">
              <td class="px-3 py-2 text-muted">{day.date}</td>
              <td class="px-3 py-2">
                <input
                  type="time"
                  step="60"
                  min="00:00"
                  max="23:59"
                  class="w-28 rounded-lg border border-border bg-white px-3 py-1 text-sm"
                  value={day.start}
                  oninput={(event) => {
                    const target = event.currentTarget as HTMLInputElement;
                    invoiceState.days = updateDay(invoiceState.days, index, { start: target.value });
                  }}
                />
              </td>
              <td class="px-3 py-2">
                <input
                  type="time"
                  step="60"
                  min="00:00"
                  max="23:59"
                  class="w-28 rounded-lg border border-border bg-white px-3 py-1 text-sm"
                  value={day.end}
                  oninput={(event) => {
                    const target = event.currentTarget as HTMLInputElement;
                    invoiceState.days = updateDay(invoiceState.days, index, { end: target.value });
                  }}
                />
              </td>
              <td class="px-3 py-2">
                <div class="space-y-2">
                  {#each day.breaks ?? [] as pause, pauseIndex}
                    <div class="flex flex-wrap items-center gap-2">
                      <input
                        type="time"
                        step="60"
                        min="00:00"
                        max="23:59"
                        class="w-24 rounded-lg border border-border bg-white px-3 py-1 text-sm"
                        value={pause.start}
                        oninput={(event) => {
                          const target = event.currentTarget as HTMLInputElement;
                          invoiceState.days = updateBreak(invoiceState.days, index, pauseIndex, { start: target.value });
                        }}
                      />
                      <span class="text-muted">-</span>
                      <input
                        type="time"
                        step="60"
                        min="00:00"
                        max="23:59"
                        class="w-24 rounded-lg border border-border bg-white px-3 py-1 text-sm"
                        value={pause.end}
                        oninput={(event) => {
                          const target = event.currentTarget as HTMLInputElement;
                          invoiceState.days = updateBreak(invoiceState.days, index, pauseIndex, { end: target.value });
                        }}
                      />
                      <button
                        class="rounded-lg border border-border px-2 py-1 text-xs"
                        onclick={() => {
                          invoiceState.days = removeBreak(invoiceState.days, index, pauseIndex);
                        }}
                      >
                        削除
                      </button>
                    </div>
                  {/each}
                  <button
                    class="w-full rounded-lg border border-border px-2 py-1 text-xs"
                    onclick={() => {
                      invoiceState.days = addBreak(invoiceState.days, index);
                    }}
                  >
                    +休憩
                  </button>
                </div>
              </td>
              <td class="px-3 py-2">
                <input
                  class="w-64 rounded-lg border border-border bg-white px-3 py-1 text-sm"
                  value={day.note ?? ''}
                  oninput={(event) => {
                    const target = event.currentTarget as HTMLInputElement;
                    invoiceState.days = updateDay(invoiceState.days, index, { note: target.value });
                  }}
                />
              </td>
              <td class="px-3 py-2">
                <div class="flex flex-col gap-1 text-xs text-muted">
                  <label class="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={fixed.holiday}
                      onchange={(event) => {
                        const target = event.currentTarget as HTMLInputElement;
                        toggleHoliday(index, day.date, target.checked);
                      }}
                    />
                    休日
                  </label>
                  <label class="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={fixed.lockTimes}
                      disabled={fixed.holiday}
                      onchange={(event) => {
                        const target = event.currentTarget as HTMLInputElement;
                        setFixed(day.date, { lockTimes: target.checked });
                      }}
                    />
                    時間
                  </label>
                  <label class="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={fixed.lockBreaks}
                      disabled={fixed.holiday}
                      onchange={(event) => {
                        const target = event.currentTarget as HTMLInputElement;
                        setFixed(day.date, { lockBreaks: target.checked });
                      }}
                    />
                    休憩
                  </label>
                  <label class="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={fixed.lockNote}
                      disabled={fixed.holiday}
                      onchange={(event) => {
                        const target = event.currentTarget as HTMLInputElement;
                        setFixed(day.date, { lockNote: target.checked });
                      }}
                    />
                    内容
                  </label>
                </div>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </Card>
</div>
