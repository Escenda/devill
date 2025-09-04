import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import path from 'path';
import fs from 'fs';
import { z } from 'zod';
import { defaultSettings, InvoiceInput } from '@seikyu/shared';
import { listInvoices, loadInvoice, saveInvoice, updateInvoice, paths as storePaths } from './lib/storage';
import { renderInvoicePdf } from './lib/pdf';
import { buildInvoicePdfFilename, contentDispositionInlineUtf8 } from './lib/filename';

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(morgan('dev'));

// Serve built web app if available
const webDist = path.resolve('..', 'web', 'dist');
if (fs.existsSync(webDist)) {
  app.use('/', express.static(webDist));
}

function findDefaultFontPath(): string | undefined {
  const assets = path.resolve('assets');
  const prefer = [
    'NotoSansCJKjp-Regular.otf',
    'NotoSansJP-Regular.otf',
    'NotoSansCJKjp-Regular.ttf',
    'NotoSansJP-Regular.ttf',
  ];
  for (const name of prefer) {
    const p = path.join(assets, name);
    if (fs.existsSync(p)) return p;
  }
  try {
    const files = fs.readdirSync(assets);
    const m = files.find((f) => /Noto.*(CJK|JP).*Regular\.(otf|ttf)$/i.test(f));
    if (m) return path.join(assets, m);
  } catch {}
  return undefined;
}

const Break = z.object({ start: z.string().default(''), end: z.string().default('') });
const DayRow = z.object({
  date: z.string(),
  start: z.string().default(''),
  end: z.string().default(''),
  breaks: z.array(Break).default([]),
  note: z.string().optional(),
});
const Settings = z.object({
  currencySymbol: z.string().default('¥'),
  taxRate: z.number().min(0).max(1).default(0.1),
  taxMode: z.enum(['exclusive', 'inclusive']).default('exclusive'),
  hourlyRate: z.number().min(0).default(0),
  invoiceDueDays: z.number().min(0).default(28),
  invoiceTitle: z.string().default('請求書'),
  invoiceNumberPrefix: z.string().default('INV-'),
  invoiceSubject: z.string().default(''),
  hourlyItemName: z.string().default('作業費（時間単価）'),
  hourlyTaxOverride: z.enum(['global', 'exclusive', 'inclusive', 'none']).default('global'),
  issuer: z.object({
    name: z.string(),
    address: z.string().default(''),
    phone: z.string().default(''),
    email: z.string().default(''),
    bank: z.string().default(''),
    bankDetails: z
      .object({
        bankName: z.string().optional(),
        bankCode: z.string().optional(),
        branch: z.string().optional(),
        branchCode: z.string().optional(),
        accountType: z.enum(['普通', '当座', '貯蓄', 'その他']).optional(),
        accountNumber: z.string().optional(),
        accountHolder: z.string().optional(),
      })
      .optional(),
    registrationNumber: z.string().default(''),
    note: z.string().optional(),
  }),
  client: z.object({
    company: z.string(),
    dept: z.string().optional(),
    person: z.string().optional(),
    address: z.string().optional(),
  }),
});
const Product = z.object({
  id: z.string(),
  name: z.string().default(''),
  unit: z.string().default('式'),
  qty: z.number().default(1),
  unitPrice: z.number().default(0),
  taxOverride: z.enum(['global', 'exclusive', 'inclusive', 'none']).default('global'),
  taxRateOverride: z.number().min(0).max(1).optional(),
});

const InputSchema = z.object({
  year: z.number().int().min(2000).max(2100),
  month: z.number().int().min(1).max(12),
  settings: Settings,
  days: z.array(DayRow),
  products: z.array(Product).default([]),
});

app.get('/healthz', (_req, res) => res.json({ ok: true }));
app.get('/api/config/defaults', (_req, res) => res.json(defaultSettings()));

app.get('/api/invoices', async (_req, res) => res.json(await listInvoices()));
app.get('/api/invoices/:id', async (req, res) => {
  const rec = await loadInvoice(req.params.id);
  if (!rec) return res.status(404).json({ error: 'not_found' });
  res.json(rec);
});

app.get('/api/invoices/:id/pdf', async (req, res) => {
  const rec = await loadInvoice(req.params.id);
  if (!rec) return res.status(404).json({ error: 'not_found' });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', contentDispositionInlineUtf8(buildInvoicePdfFilename(rec)));
  const defaultFontPath = findDefaultFontPath();
  const buf = await renderInvoicePdf(rec, { fontPath: defaultFontPath, profileName: String(req.query.profile||''||'').toLowerCase()||undefined, debug: String(req.query.debug||'0')==='1' });
  if (buf) return res.send(buf);
  return res.status(500).json({ error: 'pdf_failed' });
});

app.post('/api/validate', async (req, res) => {
  const parsed = InputSchema.safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ error: 'bad_request', issues: parsed.error.issues });
  const input = parsed.data as InvoiceInput;
  const { computeTotals } = await import('@seikyu/shared');
  const totals = computeTotals(input.days, input.settings, input.products);
  res.json({ totals });
});

app.post('/api/invoices', async (req, res) => {
  const parsed = InputSchema.safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ error: 'bad_request', issues: parsed.error.issues });
  const input = parsed.data as InvoiceInput;
  const rec = await saveInvoice(input);
  if ((req.query.pdf ?? '0') === '1') {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', contentDispositionInlineUtf8(buildInvoicePdfFilename(rec)));
    const defaultFontPath = findDefaultFontPath();
    const buf = await renderInvoicePdf(rec, { fontPath: defaultFontPath, profileName: String(req.query.profile||''||'').toLowerCase()||undefined, debug: String(req.query.debug||'0')==='1' });
    if (buf) return res.send(buf);
    return res.status(500).json({ error: 'pdf_failed' });
  }
  res.status(201).json(rec);
});

app.put('/api/invoices/:id', async (req, res) => {
  const parsed = InputSchema.safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ error: 'bad_request', issues: parsed.error.issues });
  const input = parsed.data as InvoiceInput;
  const id = req.params.id;
  const rec = await updateInvoice(id, input);
  if (!rec) return res.status(404).json({ error: 'not_found' });
  res.json(rec);
});

const PORT = process.env.PORT || 3333;
app.listen(PORT, () => {
  console.log(`[seikyu-board] listening on http://localhost:${PORT}`);
  console.log(`data dir: ${storePaths.DATA_DIR}`);
  const fp = findDefaultFontPath();
  console.log(`font: ${fp ?? 'Helvetica (fallback)'}`);
});
