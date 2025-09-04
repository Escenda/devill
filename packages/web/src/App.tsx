import React from 'react';
import dayjs from 'dayjs';
import {
  defaultSettings,
  computeTotals,
  computeDay,
  formatCurrency,
  taxLabel,
  formatBreaks,
  genDays,
  formatDate,
  addDays,
  updateDay,
  updateBreak,
  addBreak,
  removeBreak,
  type DayRow,
  type Product,
  type Settings,
  type ItemTaxOverride,
} from '@seikyu/shared';
import {
  RouterProvider,
  createRouter,
  createRootRoute,
  createRoute,
  Link,
  Outlet,
} from '@tanstack/react-router';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { EnumSelect } from '@/components/typed/enum-select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

type State = {
  year: number;
  month: number;
  settings: Settings;
  days: DayRow[];
  products: Product[];
};

type InvoiceSummary = {
  id: string;
  invoiceNo: string;
  createdAt: string;
  totals: { invoice: { net: number; tax: number; gross: number } };
};

// 日付行生成は shared のユーティリティを使用

const StateContext = React.createContext<{
  state: State;
  setState: React.Dispatch<React.SetStateAction<State>>;
  genDays: (y: number, m: number) => DayRow[];
} | null>(null);

// TaxMode の選択は Typed Select を使用するため型ガードは不要

function useAppState() {
  const ctx = React.useContext(StateContext);
  if (!ctx) throw new Error('useAppState must be used within StateContext.Provider');
  return ctx;
}

function Root() {
  const initial = React.useMemo<State>(() => {
    try {
      const raw = localStorage.getItem('seikyu_state');
      if (raw) return JSON.parse(raw) as State;
    } catch {}
    const now = dayjs();
    return {
      year: now.year(),
      month: now.month() + 1,
      settings: defaultSettings(),
      days: genDays(now.year(), now.month() + 1),
      products: [],
    };
  }, []);
  const [state, setState] = React.useState<State>(initial);
  const [invoices, setInvoices] = React.useState<InvoiceSummary[]>([]);
  const [selectedId, setSelectedId] = React.useState<string | ''>(() => {
    return localStorage.getItem('seikyu_selected_id') || '';
  });

  // 初回ロード時に一覧をサーバから取得
  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/invoices');
        if (res.ok) {
          const list = (await res.json()) as InvoiceSummary[];
          setInvoices(list);
          const q = new URLSearchParams(location.search).get('invoice') || selectedId;
          if (q) {
            // 詳細を取得して状態に反映
            const r = await fetch(`/api/invoices/${q}`);
            if (r.ok) {
              const rec = await r.json();
              setState({
                year: rec.year,
                month: rec.month,
                settings: rec.settings,
                days: rec.days,
                products: rec.products || [],
              });
              setSelectedId(q);
              localStorage.setItem('seikyu_selected_id', q);
            }
          }
        }
      } catch {}
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  React.useEffect(() => {
    try {
      localStorage.setItem('seikyu_state', JSON.stringify(state));
    } catch {}
  }, [state]);

  return (
    <StateContext.Provider value={{ state, setState, genDays }}>
      <div className="min-h-dvh bg-background text-foreground">
        {/* モバイル時のみ上部バー */}
        <header className="md:hidden border-b bg-background">
          <div className="container flex h-14 items-center justify-between gap-2">
            <h1 className="text-base font-semibold tracking-tight">SeikyuBoard</h1>
            <nav className="flex items-center gap-1 text-base">
              <Button asChild variant="ghost" className="h-9 px-3">
                <Link to="/" activeProps={{ className: 'font-semibold underline' }}>日報</Link>
              </Button>
              <Button asChild variant="ghost" className="h-9 px-3">
                <Link to="/settings" activeProps={{ className: 'font-semibold underline' }}>設定</Link>
              </Button>
              <Button asChild variant="ghost" className="h-9 px-3">
                <Link to="/preview" activeProps={{ className: 'font-semibold underline' }}>プレビュー</Link>
              </Button>
            </nav>
          </div>
        </header>

        {/* デスクトップ: 左ナビ + 右メイン */}
        <div className="mx-auto max-w-screen-2xl md:flex">
          <aside className="hidden md:flex w-64 shrink-0 sticky top-0 h-dvh border-r bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60">
            <div className="flex flex-col gap-4 w-full p-4">
              <div className="text-sm font-semibold tracking-tight">SeikyuBoard</div>
              <div className="text-xs text-muted-foreground">請求書</div>
              <select
                className="border rounded px-2 py-1 text-sm bg-background"
                value={selectedId}
                onChange={async (e) => {
                  const id = e.target.value;
                  setSelectedId(id);
                  localStorage.setItem('seikyu_selected_id', id);
                  if (id) {
                    const r = await fetch(`/api/invoices/${id}`);
                    if (r.ok) {
                      const rec = await r.json();
                      setState({ year: rec.year, month: rec.month, settings: rec.settings, days: rec.days, products: rec.products || [] });
                      const usp = new URLSearchParams(location.search);
                      usp.set('invoice', id);
                      history.replaceState(null, '', `?${usp.toString()}`);
                    }
                  }
                }}
              >
                <option value="">（新規作成）</option>
                {invoices.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.invoiceNo || inv.id} / {dayjs(inv.createdAt).format('YYYY-MM-DD')}
                  </option>
                ))}
              </select>
              <Button
                variant="secondary"
                className="h-8"
                onClick={async () => {
                  try { const res = await fetch('/api/invoices'); if (res.ok) setInvoices(await res.json()); } catch {}
                }}
              >更新</Button>

              <div className="mt-2 flex flex-col gap-1">
                <Link
                  to="/"
                  activeProps={{ className: 'font-semibold text-foreground bg-accent' }}
                  className="block rounded px-3 py-2 text-base text-muted-foreground hover:text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring transition-colors"
                >
                  日報
                </Link>
                <Link
                  to="/settings"
                  activeProps={{ className: 'font-semibold text-foreground bg-accent' }}
                  className="block rounded px-3 py-2 text-base text-muted-foreground hover:text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring transition-colors"
                >
                  設定
                </Link>
                <Link
                  to="/preview"
                  activeProps={{ className: 'font-semibold text-foreground bg-accent' }}
                  className="block rounded px-3 py-2 text-base text-muted-foreground hover:text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring transition-colors"
                >
                  プレビュー
                </Link>
              </div>

              <Button
                className="mt-auto"
                onClick={async () => {
                  const sid = localStorage.getItem('seikyu_selected_id') || '';
                  if (sid) {
                    // 既存レコードを上書き保存してからPDF
                    const res = await fetch(`/api/invoices/${sid}`, {
                      method: 'PUT',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ year: state.year, month: state.month, settings: state.settings, days: state.days, products: state.products }),
                    });
                    if (res.ok) { window.open(`/api/invoices/${sid}/pdf`, '_blank'); }
                    return;
                  }
                  // 新規作成してPDF
                  const res2 = await fetch('/api/invoices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ year: state.year, month: state.month, settings: state.settings, days: state.days, products: state.products }) });
                  if (res2.ok) { const rec = await res2.json(); localStorage.setItem('seikyu_selected_id', rec.id); window.open(`/api/invoices/${rec.id}/pdf`, '_blank'); }
                }}
              >PDF</Button>
            </div>
          </aside>
          <main className="flex-1 p-4 md:p-6">
            <Outlet />
          </main>
        </div>
      </div>
    </StateContext.Provider>
  );
}

const RootRoute = createRootRoute({ component: Root });

function IndexPage() {
  const { state, setState, genDays } = useAppState();
  const totals = React.useMemo(
    () => computeTotals(state.days, state.settings, state.products),
    [state]
  );
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">集計</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Label htmlFor="year">年</Label>
            <Input
              id="year"
              type="number"
              className="w-28"
              value={state.year}
              onChange={(e) => setState((s) => ({ ...s, year: Number(e.target.value) || s.year }))}
            />
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="month">月</Label>
            <Input
              id="month"
              type="number"
              className="w-24 font-mono tabular-nums"
              min={1}
              max={12}
              value={state.month}
              onChange={(e) =>
                setState((s) => ({
                  ...s,
                  month: Math.min(12, Math.max(1, Number(e.target.value) || s.month)),
                }))
              }
            />
          </div>
          <Button onClick={() => setState((s) => ({ ...s, days: genDays(s.year, s.month) }))}>
            日付行を生成
          </Button>
          <div className="ml-auto text-sm text-muted-foreground">
            合計 稼働: <b>{totals.totalHours.toFixed(2)} h</b> / 請求基礎:{' '}
            <b>{totals.hourlyAmount.toLocaleString('ja-JP')}</b>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">日次入力</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>日付</TableHead>
                <TableHead>開始</TableHead>
                <TableHead>終了</TableHead>
                <TableHead>休憩（複数可）</TableHead>
                <TableHead>作業内容</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {state.days.map((d, i) => (
                <TableRow key={d.date} className="odd:bg-muted/30">
                  <TableCell className="whitespace-nowrap text-muted-foreground">
                    {d.date}
                  </TableCell>
                  <TableCell>
                    <Input
                      type="time"
                      step={60}
                      min="00:00"
                      max="23:59"
                      placeholder="HH:MM"
                      value={d.start}
                      onChange={(e) =>
                        setState((s) => ({
                          ...s,
                          days: updateDay(s.days, i, { start: e.target.value }),
                        }))
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <Input
                      type="time"
                      step={60}
                      min="00:00"
                      max="23:59"
                      placeholder="HH:MM"
                      value={d.end}
                      onChange={(e) =>
                        setState((s) => ({
                          ...s,
                          days: updateDay(s.days, i, { end: e.target.value }),
                        }))
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <div className="space-y-2">
                      {(d.breaks || []).map((b, bi) => (
                        <div key={bi} className="flex items-center gap-2">
                          <Input
                            type="time"
                            step={60}
                            min="00:00"
                            max="23:59"
                            className="w-24 font-mono tabular-nums"
                            placeholder="開始"
                            value={b.start}
                            onChange={(e) =>
                              setState((s) => ({
                                ...s,
                                days: updateBreak(s.days, i, bi, { start: e.target.value }),
                              }))
                            }
                          />
                          <span>–</span>
                          <Input
                            type="time"
                            step={60}
                            min="00:00"
                            max="23:59"
                            className="w-24 font-mono tabular-nums"
                            placeholder="終了"
                            value={b.end}
                            onChange={(e) =>
                              setState((s) => ({
                                ...s,
                                days: updateBreak(s.days, i, bi, { end: e.target.value }),
                              }))
                            }
                          />
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setState((s) => ({ ...s, days: removeBreak(s.days, i, bi) }))
                            }
                          >
                            削除
                          </Button>
                        </div>
                      ))}
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setState((s) => ({ ...s, days: addBreak(s.days, i) }))}
                        className="w-full"
                      >
                        +休憩
                      </Button>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Input
                      value={d.note || ''}
                      onChange={(e) =>
                        setState((s) => ({
                          ...s,
                          days: updateDay(s.days, i, { note: e.target.value }),
                        }))
                      }
                      className="w-64"
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

function SettingsPage() {
  const { state, setState } = useAppState();
  const s = state.settings;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">設定</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="space-y-2">
            <Label htmlFor="currency">通貨</Label>
            <EnumSelect
              value={s.currencySymbol}
              onValueChange={(val) => setState((v) => ({ ...v, settings: { ...v.settings, currencySymbol: val } }))}
              options={[
                { value: '¥', label: '円 (¥)' },
                { value: '$', label: 'USドル ($)' },
                { value: '€', label: 'ユーロ (€)' },
                { value: '£', label: 'ポンド (£)' },
              ]}
              triggerProps={{ id: 'currency' }}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="hourly">時間単価</Label>
            <Input
              id="hourly"
              type="number"
              value={s.hourlyRate}
              onChange={(e) => setState((v) => ({ ...v, settings: { ...v.settings, hourlyRate: Number(e.target.value) || 0 } }))}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="taxRate">税率(%)</Label>
            <Input
              id="taxRate"
              type="number"
              value={Math.round(s.taxRate * 100)}
              onChange={(e) => setState((v) => ({ ...v, settings: { ...v.settings, taxRate: Math.max(0, Number(e.target.value) || 10) / 100 } }))}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="taxMode">税モード</Label>
            <EnumSelect
              value={s.taxMode}
              onValueChange={(val) => setState((v) => ({ ...v, settings: { ...v.settings, taxMode: val } }))}
              options={[
                { value: 'exclusive', label: '外税' },
                { value: 'inclusive', label: '内税' },
              ]}
              triggerProps={{ id: 'taxMode' }}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="hourlyItemName">日報ベースの品目名</Label>
            <Input
              id="hourlyItemName"
              value={s.hourlyItemName || ''}
              onChange={(e) => setState((v) => ({ ...v, settings: { ...v.settings, hourlyItemName: e.target.value } }))}
              placeholder="例: 作業費（時間単価）"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="hourlyTax">日報ベースの税区分</Label>
            <EnumSelect
              value={s.hourlyTaxOverride || 'global'}
              onValueChange={(val) => setState((v) => ({ ...v, settings: { ...v.settings, hourlyTaxOverride: val as any } }))}
              options={[
                { value: 'global', label: '全体設定に従う' },
                { value: 'exclusive', label: '外税（個別指定）' },
                { value: 'inclusive', label: '内税（個別指定）' },
                { value: 'none', label: '非課税' },
              ]}
              triggerProps={{ id: 'hourlyTax' }}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="regno">登録番号</Label>
            <Input
              id="regno"
              value={s.issuer.registrationNumber || ''}
              onChange={(e) => setState((v) => ({ ...v, settings: { ...v.settings, issuer: { ...v.settings.issuer, registrationNumber: e.target.value } } }))}
              placeholder="例: T1234567890123"
            />
          </div>
          <div className="space-y-2 md:col-span-3" />
          <div className="md:col-span-3 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label>発行者（自分）</Label>
              <div className="grid grid-cols-1 gap-2">
                <Input
                  placeholder="氏名/屋号"
                  value={s.issuer.name}
                  onChange={(e) => setState((v) => ({ ...v, settings: { ...v.settings, issuer: { ...v.settings.issuer, name: e.target.value } } }))}
                />
                <Input
                  placeholder="住所"
                  value={s.issuer.address}
                  onChange={(e) => setState((v) => ({ ...v, settings: { ...v.settings, issuer: { ...v.settings.issuer, address: e.target.value } } }))}
                />
                <Input
                  placeholder="電話番号"
                  value={s.issuer.phone}
                  onChange={(e) => setState((v) => ({ ...v, settings: { ...v.settings, issuer: { ...v.settings.issuer, phone: e.target.value } } }))}
                />
                <Input
                  placeholder="メール"
                  value={s.issuer.email}
                  onChange={(e) => setState((v) => ({ ...v, settings: { ...v.settings, issuer: { ...v.settings.issuer, email: e.target.value } } }))}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>請求先（相手）</Label>
              <div className="grid grid-cols-1 gap-2">
                <Input
                  placeholder="会社名"
                  value={s.client.company}
                  onChange={(e) => setState((v) => ({ ...v, settings: { ...v.settings, client: { ...v.settings.client, company: e.target.value } } }))}
                />
                <Input
                  placeholder="部署（任意）"
                  value={s.client.dept || ''}
                  onChange={(e) => setState((v) => ({ ...v, settings: { ...v.settings, client: { ...v.settings.client, dept: e.target.value } } }))}
                />
                <Input
                  placeholder="担当者（任意）"
                  value={s.client.person || ''}
                  onChange={(e) => setState((v) => ({ ...v, settings: { ...v.settings, client: { ...v.settings.client, person: e.target.value } } }))}
                />
                <Input
                  placeholder="住所（任意）"
                  value={s.client.address || ''}
                  onChange={(e) => setState((v) => ({ ...v, settings: { ...v.settings, client: { ...v.settings.client, address: e.target.value } } }))}
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">明細（追加費目）</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>品目</TableHead>
                <TableHead className="text-right">単価</TableHead>
                <TableHead className="text-right">数量</TableHead>
                <TableHead>単位</TableHead>
                <TableHead>税区分</TableHead>
                <TableHead className="text-right">税率(%)</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {state.products.map((p, i) => (
                <TableRow key={p.id}>
                  <TableCell>
                    <Input value={p.name} onChange={(e) => setState((v) => ({ ...v, products: v.products.map((x, idx) => (idx === i ? { ...x, name: e.target.value } : x)) }))} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Input type="number" value={p.unitPrice} onChange={(e) => setState((v) => ({ ...v, products: v.products.map((x, idx) => (idx === i ? { ...x, unitPrice: Number(e.target.value) || 0 } : x)) }))} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Input type="number" value={p.qty} onChange={(e) => setState((v) => ({ ...v, products: v.products.map((x, idx) => (idx === i ? { ...x, qty: Number(e.target.value) || 0 } : x)) }))} />
                  </TableCell>
                  <TableCell>
                    <Input value={p.unit} onChange={(e) => setState((v) => ({ ...v, products: v.products.map((x, idx) => (idx === i ? { ...x, unit: e.target.value } : x)) }))} />
                  </TableCell>
                  <TableCell>
                    <EnumSelect
                      value={p.taxOverride || 'global'}
                      onValueChange={(val) => setState((v) => ({ ...v, products: v.products.map((x, idx) => (idx === i ? { ...x, taxOverride: val as ItemTaxOverride } : x)) }))}
                      options={[
                        { value: 'global', label: '全体設定' },
                        { value: 'exclusive', label: '外税' },
                        { value: 'inclusive', label: '内税' },
                        { value: 'none', label: '非課税' },
                      ]}
                    />
                  </TableCell>
                  <TableCell className="text-right">
                    <Input
                      type="number"
                      value={p.taxRateOverride == null ? '' : String(Math.round((p.taxRateOverride || 0) * 100))}
                      placeholder={String(Math.round(s.taxRate * 100))}
                      onChange={(e) =>
                        setState((v) => ({
                          ...v,
                          products: v.products.map((x, idx) =>
                            idx === i
                              ? {
                                  ...x,
                                  taxRateOverride:
                                    e.target.value === '' ? null : Math.max(0, Number(e.target.value) || 0) / 100,
                                }
                              : x
                          ),
                        }))
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <Button variant="outline" size="sm" onClick={() => setState((v) => ({ ...v, products: v.products.filter((_, idx) => idx !== i) }))}>
                      削除
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex justify-end">
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                setState((v) => ({
                  ...v,
                  products: [
                    ...v.products,
                    { id: String(Date.now()), name: '', unit: '式', qty: 1, unitPrice: 0, taxOverride: 'global', taxRateOverride: null },
                  ],
                }))
              }
            >
              + 行を追加
            </Button>
          </div>
        </CardContent>
      </Card>
      <div className="flex justify-end gap-2">
        <Button
          onClick={async () => {
            const sid = localStorage.getItem('seikyu_selected_id') || '';
            if (sid) {
              const res = await fetch(`/api/invoices/${sid}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ year: state.year, month: state.month, settings: state.settings, days: state.days, products: state.products }),
              });
              if (res.ok) {
                // 一覧を更新
                try { const r = await fetch('/api/invoices'); if (r.ok) { /* 更新だけ */ } } catch {}
              }
              return;
            }
            const res2 = await fetch('/api/invoices', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ year: state.year, month: state.month, settings: state.settings, days: state.days, products: state.products }),
            });
            if (res2.ok) {
              const rec = await res2.json();
              localStorage.setItem('seikyu_selected_id', rec.id);
            }
          }}
        >
          保存
        </Button>
      </div>
    </div>
  );
}

const indexRoute = createRoute({
  getParentRoute: () => RootRoute,
  path: '/',
  component: IndexPage,
});
const settingsRoute = createRoute({
  getParentRoute: () => RootRoute,
  path: '/settings',
  component: SettingsPage,
});
function PreviewPage() {
  const { state } = useAppState();
  const totals = React.useMemo(
    () => computeTotals(state.days, state.settings, state.products),
    [state]
  );
  const cur = (n: number) => formatCurrency(n, state.settings.currencySymbol);
  const issueDate = dayjs().format('YYYY-MM-DD');
  const dueDate = formatDate(addDays(new Date(), state.settings.invoiceDueDays || 0), 'YYYY-MM-DD');
  const taxLabelLocal = (o: 'global' | 'exclusive' | 'inclusive' | 'none') =>
    taxLabel(o, state.settings.taxMode, { globalText: '全体設定' });

  async function handlePdf() {
    try {
      const sid = localStorage.getItem('seikyu_selected_id') || '';
      if (sid) {
        const res = await fetch(`/api/invoices/${sid}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ year: state.year, month: state.month, settings: state.settings, days: state.days, products: state.products }),
        });
        if (!res.ok) throw new Error('請求書の更新に失敗しました');
        window.open(`/api/invoices/${sid}/pdf`, '_blank');
        return;
      }
      const res2 = await fetch('/api/invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year: state.year, month: state.month, settings: state.settings, days: state.days, products: state.products }),
      });
      if (!res2.ok) throw new Error('請求書の保存に失敗しました');
      const rec = (await res2.json()) as { id: string };
      localStorage.setItem('seikyu_selected_id', rec.id);
      const usp = new URLSearchParams(location.search);
      usp.set('invoice', rec.id);
      history.replaceState(null, '', `?${usp.toString()}`);
      window.open(`/api/invoices/${rec.id}/pdf`, '_blank');
    } catch (e) {
      alert((e as Error).message);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{state.settings.invoiceTitle}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="text-sm text-muted-foreground flex flex-wrap gap-4">
            <div>
              対象: {state.year}年 {state.month}月
            </div>
            <div>発行日: {issueDate}</div>
            <div>支払期限: {dueDate}</div>
            <div>
              請求番号: {state.settings.invoiceNumberPrefix}
              <span className="text-muted-foreground">(未発番)</span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <div>
              <div className="font-medium">発行者</div>
              <div className="text-sm text-muted-foreground whitespace-pre-wrap">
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
              <div className="font-medium">請求先</div>
              <div className="text-sm text-muted-foreground whitespace-pre-wrap">
                {state.settings.client.company}
                {state.settings.client.dept ? ` / ${state.settings.client.dept}` : ''}
                {state.settings.client.person ? ` / ${state.settings.client.person}` : ''}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div className="rounded-md border p-3 text-sm">
              <div className="text-muted-foreground">税抜</div>
              <div className="text-lg font-semibold">{cur(totals.invoice.net)}</div>
            </div>
            <div className="rounded-md border p-3 text-sm">
              <div className="text-muted-foreground">消費税</div>
              <div className="text-lg font-semibold">{cur(totals.invoice.tax)}</div>
            </div>
            <div className="rounded-md border p-3 text-sm">
              <div className="text-muted-foreground">税込合計</div>
              <div className="text-lg font-semibold">{cur(totals.invoice.gross)}</div>
            </div>
          </div>

          <div>
            <div className="font-medium mb-2">明細</div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>品目</TableHead>
                  <TableHead className="text-right">単価</TableHead>
                  <TableHead className="text-right">数量</TableHead>
                  <TableHead className="text-right">金額</TableHead>
                  <TableHead className="text-right">税区分</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow className="odd:bg-muted/30">
                  <TableCell>{state.settings.hourlyItemName || '作業費（時間単価）'}</TableCell>
                  <TableCell className="text-right">{cur(state.settings.hourlyRate)}</TableCell>
                  <TableCell className="text-right">{totals.totalHours.toFixed(2)} h</TableCell>
                  <TableCell className="text-right">{cur(totals.hourlyAmount)}</TableCell>
                  <TableCell className="text-right">{taxLabelLocal(state.settings.hourlyTaxOverride || 'global')}</TableCell>
                </TableRow>
                {totals.productLines.map((pl) => (
                  <TableRow key={pl.id} className="odd:bg-muted/30">
                    <TableCell>{pl.name}</TableCell>
                    <TableCell className="text-right">{cur(pl.unitPrice)}</TableCell>
                    <TableCell className="text-right">
                      {pl.qty}
                      {pl.unit}
                    </TableCell>
                    <TableCell className="text-right">{cur(pl.lineAmount)}</TableCell>
                    <TableCell className="text-right">{taxLabelLocal(pl.taxOverride)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div>
            <div className="font-medium mb-2">日報（タイムシート）</div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>日付</TableHead>
                  <TableHead>開始</TableHead>
                  <TableHead>終了</TableHead>
                <TableHead>休憩</TableHead>
                <TableHead>作業内容</TableHead>
                <TableHead className="text-right">稼働(h)</TableHead>
                <TableHead className="text-right">金額</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {state.days.map((d, i) => {
                  const start = d.start || '';
                  const end = d.end || '';
                  const breaks = formatBreaks(d.breaks, ', ');
                  const desc = d.note || '';
                  // 1行の金額・時間は shared の day計算を再利用してもよいが、合計からの逆算でも可
                  return (
                    <TableRow key={d.date} className="odd:bg-muted/30">
                      <TableCell className="text-muted-foreground whitespace-nowrap">
                        {d.date}
                      </TableCell>
                      <TableCell>{start}</TableCell>
                      <TableCell>{end}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{breaks}</TableCell>
                    <TableCell className="text-sm">{desc}</TableCell>
                      <TableCell className="text-right">
                        {(
                          computeDay(state.days, state.settings.hourlyRate)[i]?.netHours ?? 0
                        ).toFixed(2)}
                      </TableCell>
                      <TableCell className="text-right">
                        {cur(
                          Math.round(
                            (computeDay(state.days, state.settings.hourlyRate)[i]?.netHours ?? 0) *
                              (state.settings.hourlyRate || 0)
                          )
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          <div className="flex gap-2 justify-end">
            <Button variant="outline" onClick={handlePdf}>
              PDFを新規生成して開く
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

const previewRoute = createRoute({
  getParentRoute: () => RootRoute,
  path: '/preview',
  component: PreviewPage,
});

const routeTree = RootRoute.addChildren([indexRoute, settingsRoute, previewRoute]);
const router = createRouter({ routeTree, defaultPreload: 'intent' });
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

export default function App() {
  return <RouterProvider router={router} />;
}








