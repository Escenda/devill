<script lang="ts">
  import type { ItemTaxOverride, Product } from '@seikyu/shared';
  import Card from '$lib/components/Card.svelte';
  import { useInvoiceContext } from '$lib/state/invoice';

  const { state, saveInvoice } = useInvoiceContext();

  const updateSettings = (patch: Partial<typeof state.settings>) => {
    state.settings = { ...state.settings, ...patch };
  };

  const updateIssuer = (patch: Partial<typeof state.settings.issuer>) => {
    state.settings = {
      ...state.settings,
      issuer: { ...state.settings.issuer, ...patch }
    };
  };

  const updateClient = (patch: Partial<typeof state.settings.client>) => {
    state.settings = {
      ...state.settings,
      client: { ...state.settings.client, ...patch }
    };
  };

  const updateProduct = (index: number, patch: Partial<Product>) => {
    state.products = state.products.map((item, idx) => (idx === index ? { ...item, ...patch } : item));
  };

  const addProduct = () => {
    state.products = [
      ...state.products,
      {
        id: String(Date.now()),
        name: '',
        unit: '式',
        qty: 1,
        unitPrice: 0,
        taxOverride: 'global',
        taxRateOverride: null
      }
    ];
  };

  const removeProduct = (index: number) => {
    state.products = state.products.filter((_, idx) => idx !== index);
  };
</script>

<svelte:options runes />
<div class="space-y-4">
  <Card title="設定">
    <div class="grid grid-cols-1 gap-4 md:grid-cols-3">
      <div class="space-y-2">
        <label class="text-sm text-muted" for="currency">通貨</label>
        <select
          id="currency"
          class="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
          value={state.settings.currencySymbol}
          onchange={(event) => {
            const target = event.currentTarget as HTMLSelectElement;
            updateSettings({ currencySymbol: target.value });
          }}
        >
          <option value="¥">円 (¥)</option>
          <option value="$">USドル ($)</option>
          <option value="€">ユーロ (€)</option>
          <option value="£">ポンド (£)</option>
        </select>
      </div>
      <div class="space-y-2">
        <label class="text-sm text-muted" for="hourly">時間単価</label>
        <input
          id="hourly"
          type="number"
          class="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
          value={state.settings.hourlyRate}
          oninput={(event) => {
            const target = event.currentTarget as HTMLInputElement;
            updateSettings({ hourlyRate: Number(target.value) || 0 });
          }}
        />
      </div>
      <div class="space-y-2">
        <label class="text-sm text-muted" for="taxRate">税率(%)</label>
        <input
          id="taxRate"
          type="number"
          class="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
          value={Math.round(state.settings.taxRate * 100)}
          oninput={(event) => {
            const target = event.currentTarget as HTMLInputElement;
            const value = Math.max(0, Number(target.value) || 0);
            updateSettings({ taxRate: value / 100 });
          }}
        />
      </div>
      <div class="space-y-2">
        <label class="text-sm text-muted" for="taxMode">税モード</label>
        <select
          id="taxMode"
          class="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
          value={state.settings.taxMode}
          onchange={(event) => {
            const target = event.currentTarget as HTMLSelectElement;
            updateSettings({ taxMode: target.value as 'exclusive' | 'inclusive' });
          }}
        >
          <option value="exclusive">外税</option>
          <option value="inclusive">内税</option>
        </select>
      </div>
      <div class="space-y-2">
        <label class="text-sm text-muted" for="hourlyItemName">日報ベースの品目名</label>
        <input
          id="hourlyItemName"
          class="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
          value={state.settings.hourlyItemName ?? ''}
          placeholder="例: 作業費（時間単価）"
          oninput={(event) => {
            const target = event.currentTarget as HTMLInputElement;
            updateSettings({ hourlyItemName: target.value });
          }}
        />
      </div>
      <div class="space-y-2">
        <label class="text-sm text-muted" for="hourlyTax">日報ベースの税区分</label>
        <select
          id="hourlyTax"
          class="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
          value={state.settings.hourlyTaxOverride ?? 'global'}
          onchange={(event) => {
            const target = event.currentTarget as HTMLSelectElement;
            updateSettings({ hourlyTaxOverride: target.value as ItemTaxOverride });
          }}
        >
          <option value="global">全体設定に従う</option>
          <option value="exclusive">外税（個別指定）</option>
          <option value="inclusive">内税（個別指定）</option>
          <option value="none">非課税</option>
        </select>
      </div>
      <div class="space-y-2">
        <label class="text-sm text-muted" for="regno">登録番号</label>
        <input
          id="regno"
          class="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
          value={state.settings.issuer.registrationNumber ?? ''}
          placeholder="例: T1234567890123"
          oninput={(event) => {
            const target = event.currentTarget as HTMLInputElement;
            updateIssuer({ registrationNumber: target.value });
          }}
        />
      </div>
    </div>

    <div class="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2">
      <div class="space-y-3">
        <div class="text-sm font-semibold">発行者（自分）</div>
        <div class="grid gap-2">
          <input
            class="rounded-lg border border-border bg-white px-3 py-2 text-sm"
            placeholder="氏名/屋号"
            value={state.settings.issuer.name}
            oninput={(event) => {
              const target = event.currentTarget as HTMLInputElement;
              updateIssuer({ name: target.value });
            }}
          />
          <input
            class="rounded-lg border border-border bg-white px-3 py-2 text-sm"
            placeholder="住所"
            value={state.settings.issuer.address}
            oninput={(event) => {
              const target = event.currentTarget as HTMLInputElement;
              updateIssuer({ address: target.value });
            }}
          />
          <input
            class="rounded-lg border border-border bg-white px-3 py-2 text-sm"
            placeholder="電話番号"
            value={state.settings.issuer.phone}
            oninput={(event) => {
              const target = event.currentTarget as HTMLInputElement;
              updateIssuer({ phone: target.value });
            }}
          />
          <input
            class="rounded-lg border border-border bg-white px-3 py-2 text-sm"
            placeholder="メール"
            value={state.settings.issuer.email}
            oninput={(event) => {
              const target = event.currentTarget as HTMLInputElement;
              updateIssuer({ email: target.value });
            }}
          />
        </div>
      </div>

      <div class="space-y-3">
        <div class="text-sm font-semibold">請求先（相手）</div>
        <div class="grid gap-2">
          <input
            class="rounded-lg border border-border bg-white px-3 py-2 text-sm"
            placeholder="会社名"
            value={state.settings.client.company}
            oninput={(event) => {
              const target = event.currentTarget as HTMLInputElement;
              updateClient({ company: target.value });
            }}
          />
          <input
            class="rounded-lg border border-border bg-white px-3 py-2 text-sm"
            placeholder="部署（任意）"
            value={state.settings.client.dept ?? ''}
            oninput={(event) => {
              const target = event.currentTarget as HTMLInputElement;
              updateClient({ dept: target.value });
            }}
          />
          <input
            class="rounded-lg border border-border bg-white px-3 py-2 text-sm"
            placeholder="担当者（任意）"
            value={state.settings.client.person ?? ''}
            oninput={(event) => {
              const target = event.currentTarget as HTMLInputElement;
              updateClient({ person: target.value });
            }}
          />
          <input
            class="rounded-lg border border-border bg-white px-3 py-2 text-sm"
            placeholder="住所（任意）"
            value={state.settings.client.address ?? ''}
            oninput={(event) => {
              const target = event.currentTarget as HTMLInputElement;
              updateClient({ address: target.value });
            }}
          />
        </div>
      </div>
    </div>
  </Card>

  <Card title="明細（追加費目）">
    <div class="overflow-x-auto">
      <table class="w-full min-w-[980px] border-separate border-spacing-y-2 text-sm">
        <thead class="text-left text-xs uppercase tracking-[0.2em] text-muted">
          <tr>
            <th class="px-3">品目</th>
            <th class="px-3 text-right">単価</th>
            <th class="px-3 text-right">数量</th>
            <th class="px-3">単位</th>
            <th class="px-3">税区分</th>
            <th class="px-3 text-right">税率(%)</th>
            <th class="px-3"></th>
          </tr>
        </thead>
        <tbody>
          {#each state.products as item, index (item.id)}
            <tr class="rounded-xl bg-white/70">
              <td class="px-3 py-2">
                <input
                  class="w-full rounded-lg border border-border bg-white px-3 py-1 text-sm"
                  value={item.name}
                  oninput={(event) => {
                    const target = event.currentTarget as HTMLInputElement;
                    updateProduct(index, { name: target.value });
                  }}
                />
              </td>
              <td class="px-3 py-2 text-right">
                <input
                  type="number"
                  class="w-24 rounded-lg border border-border bg-white px-3 py-1 text-sm text-right"
                  value={item.unitPrice}
                  oninput={(event) => {
                    const target = event.currentTarget as HTMLInputElement;
                    updateProduct(index, { unitPrice: Number(target.value) || 0 });
                  }}
                />
              </td>
              <td class="px-3 py-2 text-right">
                <input
                  type="number"
                  class="w-20 rounded-lg border border-border bg-white px-3 py-1 text-sm text-right"
                  value={item.qty}
                  oninput={(event) => {
                    const target = event.currentTarget as HTMLInputElement;
                    updateProduct(index, { qty: Number(target.value) || 0 });
                  }}
                />
              </td>
              <td class="px-3 py-2">
                <input
                  class="w-20 rounded-lg border border-border bg-white px-3 py-1 text-sm"
                  value={item.unit}
                  oninput={(event) => {
                    const target = event.currentTarget as HTMLInputElement;
                    updateProduct(index, { unit: target.value });
                  }}
                />
              </td>
              <td class="px-3 py-2">
                <select
                  class="w-full rounded-lg border border-border bg-white px-3 py-1 text-sm"
                  value={item.taxOverride}
                  onchange={(event) => {
                    const target = event.currentTarget as HTMLSelectElement;
                    updateProduct(index, { taxOverride: target.value as ItemTaxOverride });
                  }}
                >
                  <option value="global">全体設定</option>
                  <option value="exclusive">外税</option>
                  <option value="inclusive">内税</option>
                  <option value="none">非課税</option>
                </select>
              </td>
              <td class="px-3 py-2 text-right">
                <input
                  type="number"
                  class="w-24 rounded-lg border border-border bg-white px-3 py-1 text-sm text-right"
                  value={item.taxRateOverride == null ? '' : String(Math.round((item.taxRateOverride || 0) * 100))}
                  placeholder={String(Math.round(state.settings.taxRate * 100))}
                  oninput={(event) => {
                    const target = event.currentTarget as HTMLInputElement;
                    const value = target.value === '' ? null : Math.max(0, Number(target.value) || 0) / 100;
                    updateProduct(index, { taxRateOverride: value });
                  }}
                />
              </td>
              <td class="px-3 py-2 text-right">
                <button
                  class="rounded-lg border border-border px-2 py-1 text-xs"
                  onclick={() => removeProduct(index)}
                >
                  削除
                </button>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <div class="mt-3 flex justify-end">
      <button class="rounded-lg border border-border px-3 py-2 text-xs" onclick={addProduct}>
        + 行を追加
      </button>
    </div>
  </Card>

  <div class="flex justify-end">
    <button
      class="rounded-lg bg-ink px-4 py-2 text-xs font-semibold text-white"
      onclick={() => saveInvoice()}
    >
      保存
    </button>
  </div>
</div>
