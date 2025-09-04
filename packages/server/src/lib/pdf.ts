import PDFDocument from 'pdfkit';
import fs from 'fs';
import path from 'path';
import {
  InvoiceRecord,
  DayRow,
  computeDay,
  formatCurrency,
  formatBreaks,
  formatDate,
  formatMinutesHM,
} from '@seikyu/shared';
import { getLayoutProfile } from './layout';

export type PdfOptions = {
  outPath?: string; // if omitted, return Buffer
  fontPath?: string; // path to TTF/OTF font (Japanese)
  profileName?: string;
  debug?: boolean;
};

function text(
  doc: PDFKit.PDFDocument,
  s: string,
  x: number,
  y: number,
  opts: PDFKit.Mixins.TextOptions = {}
) {
  doc.text(s, x, y, opts);
}


function clipText(doc: PDFKit.PDFDocument, s: string, maxWidth: number): string {
  if (!s) return ''
  let t = s
  const w = Math.max(0, maxWidth)
  if (doc.widthOfString(t) <= w) return t
  while (t.length > 0 && doc.widthOfString(t + '…') > w) {
    t = t.slice(0, -1)
  }
  return t.length === 0 ? '' : t + '…'
}function drawKeyValue(
  doc: PDFKit.PDFDocument,
  label: string,
  value: string,
  x: number,
  y: number,
  w = 260
) {
  doc.fontSize(8).fillColor('#000');
  text(doc, label, x, y);
  doc.fontSize(8).fillColor('#000');
  text(doc, value, x, y + 12, { width: w });
}

type Col = { label: string; width: number; align?: 'left' | 'right' };

function formatHHmmFromMinutes(min: number): string {
  const m = Math.max(0, Math.round(min || 0));
  const h = String(Math.floor(m / 60)).padStart(2, '0');
  const mm = String(m % 60).padStart(2, '0');
  return `${h}:${mm}`;
}

// セル内のテキストをテキスト実高さベースで縦中央に配置
function drawCenteredCell(
  doc: PDFKit.PDFDocument,
  s: string,
  x: number,
  y: number,
  w: number,
  rowH: number,
  align: 'left' | 'right' = 'left',
  charSpacing = 0
) {
  const content = clipText(doc, String(s ?? ''), w);
  const h = Math.min(rowH - 2, Math.ceil(doc.heightOfString(content, { width: w, align })));
  const ty = y + Math.max(0, (rowH - h) / 2);
  text(doc, content, x, ty, { width: w, align, lineBreak: false, characterSpacing: charSpacing });
}

function drawTableHeader(doc: PDFKit.PDFDocument, cols: Col[], x: number, y: number, fontSize: number) {
  doc
    .rect(
      x,
      y,
      cols.reduce((a, c) => a + c.width, 0),
      20
    )
    .fillAndStroke('#f3f4f6', '#e5e7eb');
  doc.fillColor('#000').fontSize(fontSize);
  let cx = x + 6;
  for (const c of cols) {
    const a: 'left' | 'right' = (c.align as any) === 'right' ? 'right' : 'left';
    drawCenteredCell(doc, c.label, cx, y, c.width - 12, 20, a, 0);
    cx += c.width;
  }
  doc.fillColor('#000');
}

function drawRow(
  doc: PDFKit.PDFDocument,
  vals: string[],
  cols: Col[],
  x: number,
  y: number,
  opts?: { zebra?: boolean; lineWidthBottom?: number; autoHeight?: boolean }
): number {
  const totalW = cols.reduce((a, c) => a + c.width, 0)
  const baseRowH = 20
  let rowH = baseRowH
  if (opts?.autoHeight) {
    // 可変行高: 各セルの高さを測り最大値を採用
    const heights = vals.map((v, i) => {
      const w = cols[i].width - 12
      return doc.heightOfString(v ?? '', { width: w, align: cols[i].align || 'left' })
    })
    rowH = Math.max(baseRowH, Math.ceil(Math.max(0, ...heights)))
  }
  if (opts?.zebra) {
    doc.rect(x, y, totalW, rowH).fill('#fafafa')
    doc.fillColor('#000')
  }
  let cx = x + 6
  doc.fontSize(8)
  for (let i = 0; i < vals.length; i++) {
    const w = cols[i].width
    const align = cols[i].align || 'left'
    drawCenteredCell(doc, String(vals[i] ?? ''), cx, y, w - 12, rowH, align, 0.15)
    cx += w
  }
  // 罫線（下線の太さを可変に）
  doc.save()
  if (opts?.lineWidthBottom) doc.lineWidth(opts.lineWidthBottom)
  doc.rect(x, y, totalW, rowH).stroke('#e5e7eb')
  doc.restore()
  return rowH
}

// taxLabelは@seikyu/sharedのformatへ集約

type PdfPageLike = {
  width: number;
  height: number;
  margins?: { left?: number; right?: number; top?: number; bottom?: number };
  _pageBufferIndex?: number; // internal
};

function getCurrentPage(doc: PDFKit.PDFDocument): PdfPageLike | undefined {
  const d = doc as unknown as { page?: PdfPageLike };
  return d.page;
}

function drawPageNumber(doc: PDFKit.PDFDocument, pageNo?: number) {
  const page = getCurrentPage(doc);
  const pageWidth = page?.width ?? 595; // A4 width pt fallback
  const margin = page?.margins?.left ?? 40;
  const width = pageWidth - margin * 2;
  const n = pageNo ?? (page?._pageBufferIndex ?? 0) + 1;
  doc
    .fontSize(9)
    .fillColor('#000')
    .text(`Page ${n}`, margin, (page?.height ?? 842) - 30, { width, align: 'center' });
  doc.fillColor('#000');
}

export async function renderInvoicePdf(
  inv: InvoiceRecord,
  opts: PdfOptions = {}
): Promise<Buffer | void> {
  const profile = getLayoutProfile(opts.profileName)
  const MARGIN = profile.MARGIN;
  const PAGE_W = 595;
  const CONTENT_W = PAGE_W - MARGIN * 2 - 16;
  const doc = new PDFDocument({ size: 'A4', margin: MARGIN });
  const chunks: Buffer[] = [];
  const outPath = opts.outPath;

  // Font handling（太字切替と色=黒を統一）
  const fontPath = opts.fontPath && fs.existsSync(opts.fontPath) ? opts.fontPath : undefined;
  let hasBody = false;
  let hasBodyBold = false;
  let hasBodyLight = false;
  let hasBodyExtraLight = false;
  if (fontPath) {
    try { doc.registerFont('Body', fontPath); hasBody = true; } catch {}
    // 太字候補を複数パターンで探索（Medium/SemiBold/Bold の順で軽めを優先、otf/ttf両対応）
    const dir = path.dirname(fontPath);
    const base = path.basename(fontPath).replace(/\.(otf|ttf)$/i, '').replace(/-(Regular|Medium)$/i, '');
    const styles = ['Medium', 'SemiBold', 'Bold'];
    const exts = ['otf', 'ttf'];
    for (const st of styles) {
      for (const ext of exts) {
        const cand = path.join(dir, `${base}-${st}.${ext}`);
        if (fs.existsSync(cand)) {
          try { doc.registerFont('BodyBold', cand); hasBodyBold = true; } catch {}
          if (hasBodyBold) break;
        }
      }
      if (hasBodyBold) break;
    }
    // 細字候補（ExtraLight優先 → Light → DemiLight）
    const lightStyles = ['Thin', 'ExtraLight', 'Light', 'DemiLight'];
    for (const st of lightStyles) {
      for (const ext of exts) {
        const cand = path.join(dir, `${base}-${st}.${ext}`);
        if (fs.existsSync(cand)) {
          try {
            if (st === 'ExtraLight') { doc.registerFont('BodyExtraLight', cand); hasBodyExtraLight = true; }
            else { doc.registerFont('BodyLight', cand); hasBodyLight = true; }
          } catch {}
          if (hasBodyExtraLight || hasBodyLight) break;
        }
      }
      if (hasBodyExtraLight || hasBodyLight) break;
    }
  }
  function setFont(bold: boolean, size: number) {
    if (bold) {
      if (hasBodyBold) doc.font('BodyBold'); else if (hasBody) doc.font('Body'); else doc.font('Helvetica-Bold');
    } else {
      if (hasBodyExtraLight) doc.font('BodyExtraLight');
      else if (hasBodyLight) doc.font('BodyLight');
      else if (hasBody) doc.font('Body');
      else doc.font('Helvetica');
    }
    doc.fontSize(size).fillColor('#000');
  }

  const { settings } = inv;
  const sym = settings.currencySymbol || '¥';

  // ===== Header layout =====
  // 中央タイトル（太字＋大）
  const title = settings.invoiceTitle || '御請求書';
  setFont(true, profile.FONT_EMPH);
  doc.text(title, MARGIN, MARGIN, { width: CONTENT_W, align: 'center' });

  // 右寄せ発行日（コロンで区切り）
  const GRID = profile.GRID;
  const infoY = MARGIN + GRID / 2;
  setFont(false, profile.FONT_BASE);
  const dateText = `発行日：${formatDate(inv.createdAt)}`;
  text(doc, dateText, MARGIN, infoY, { width: CONTENT_W, align: 'right' });

  // 宛先（左）/発行者（右） 2カラム独立フロー
  const partyTop = infoY + GRID * 10;
  const leftW = CONTENT_W * 0.52;
  const rightX = MARGIN + leftW + GRID * 2 + 16; // ガター広め（可読性向上）

  // テキスト高さを測る小ユーティリティ
  const heightOf = (s: string, w: number, fs: number) => {
    setFont(false, fs);
    return doc.heightOfString(s || '', { width: w });
  };

  // 左パネル（宛先）: 会社名→部署→担当者（御中/様）→段落余白→住所
  let leftBottom = partyTop;
  {
    const c = settings.client;
    let py = partyTop;
    const attn = c.person ? `${c.person} 様` : null;
    if (c.company) { setFont(true, profile.FONT_EMPH); text(doc, c.company + (attn ? '' : ' 御中'), MARGIN, py, { width: leftW - 20 }); py += 14 + (((profile as any).COMPANY_GAP) ?? 0); }
    if (c.dept)    { setFont(false, profile.FONT_BASE); text(doc, c.dept,    MARGIN, py, { width: leftW - 20 }); py += 16; }
    if (attn) { setFont(false, profile.FONT_BASE); text(doc, attn, MARGIN, py, { width: leftW - 20 }); py += 12; }
    // 氏名（または御中）の下に段落余白（可読性向上）
    py += profile.ATTN_GAP;
    if (c.address) {
      setFont(false, profile.FONT_BASE);
      const h = heightOf(c.address, leftW - 20, profile.FONT_BASE);
      text(doc, c.address, MARGIN, py, { width: leftW - 20, lineGap: 2 });
      py += Math.max(12, h);
    }
    leftBottom = py;
  }

  // 右パネル（発行者）: 氏名→住所→連絡先→登録番号（一定の行送り）
  let rightBottom = partyTop;
  {
    const w = CONTENT_W - leftW - GRID * 2;
    let py = partyTop;
    setFont(true, profile.FONT_EMPH); text(doc, settings.issuer.name, rightX, py, { width: w }); py += 14;
    // 氏名→住所の間にも段落余白を付与
    py += profile.ATTN_GAP;
    if (settings.issuer.address) { setFont(false, profile.FONT_BASE); text(doc, settings.issuer.address, rightX, py, { width: w, lineGap: 2 }); py += 16; }
    // 連絡先は別々の行として一定行送りで描画
    const lineH = 14;
    if (settings.issuer.email) {
      setFont(false, profile.FONT_BASE);
      text(doc, `メール：${settings.issuer.email}`, rightX, py, { width: w });
      py += lineH;
    }
    if (settings.issuer.phone) {
      setFont(false, profile.FONT_BASE);
      text(doc, `電話番号：${settings.issuer.phone}`, rightX, py, { width: w });
      py += lineH;
    }
    setFont(false, profile.FONT_BASE); text(doc, `登録番号：${settings.issuer.registrationNumber || '-'}`, rightX, py, { width: w });
    rightBottom = py + 8;
  }

  // 合計金額合計（黒枠）と振込情報（灰枠）を1:1で並べる
  // カラムの長い方の直下から開始
  const sumY = Math.max(leftBottom, rightBottom) + GRID * 3;
  const halfW = (CONTENT_W - GRID) / 2; // グリッド間隔
  // 左: 合計
  doc.rect(MARGIN, sumY, halfW, profile.SUM_BOX_HEIGHT).stroke('#111827');
  setFont(true, profile.FONT_EMPH); text(doc, '合計金額（税込）', MARGIN + 10, sumY + 10);
  setFont(true, profile.FONT_EMPH); text(doc, formatCurrency(inv.totals.invoice.gross, sym), MARGIN + 10, sumY + 30);
  // 右: 振込情報
  const payX = MARGIN + halfW + GRID + 16;
  doc.rect(payX, sumY, halfW, profile.PAY_BOX_HEIGHT).stroke('#e5e7eb');
  setFont(true, profile.FONT_BASE); text(doc, '振込情報', payX + 10, sumY + 10);
  setFont(false, profile.FONT_BASE);
  const bd = settings.issuer.bankDetails;
  // 支払期限
  const dueDateText = `支払期限：${formatDate(inv.dueDate)}`;
  
  // 振込先情報
  const bankLines: string[] = [];
  const destParts: string[] = [];
  if (bd?.bankName) destParts.push(bd.bankName);
  if (bd?.branch) destParts.push(bd.branch);
  if (bd?.accountType) destParts.push(String(bd.accountType));
  if (bd?.accountNumber) destParts.push(String(bd.accountNumber));
  let dest = destParts.join(' ').trim();
  if (!dest && settings.issuer.bank) dest = String(settings.issuer.bank);
  if (dest) bankLines.push(`振込先：${dest}`);
  // 詳細（可能なら内訳表示）
  const bankLine = [bd?.bankName, bd?.branch].filter(Boolean).join(' ');
  if (bankLine) bankLines.push(`金融機関：${bankLine}`);
  if (bd?.accountType || bd?.accountNumber) bankLines.push(`口座：${bd?.accountType ?? ''} ${bd?.accountNumber ?? ''}`.trim());
  if (bd?.accountHolder) bankLines.push(`名義：${bd.accountHolder}`);
  const bankText = bankLines.length
    ? bankLines.join('\n')
    : settings.issuer.bank ? `振込先：${settings.issuer.bank}` : '';
  // 支払期限を先に描画
  text(doc, dueDateText, payX + 10, sumY + 25, { width: halfW - 20 });
  // 振込先情報を支払期限の下に描画
  if (bankText) {
    text(doc, bankText, payX + 10, sumY + 40, { width: halfW - 20 });
  }
  doc.fillColor('#000');

  // Line items (hourly + products)
  // 件名
  const subjY = sumY + Math.max(profile.SUM_BOX_HEIGHT, profile.PAY_BOX_HEIGHT) + GRID * 2;
  if (settings.invoiceSubject) {
    setFont(true, profile.FONT_EMPH); text(doc, `件名：${settings.invoiceSubject}`, MARGIN, subjY);
  }
  // 明細テーブル
  const tableX = MARGIN,
    tableY = subjY + 8;
  const cols: Col[] = [
    { label: '品目', width: profile.invoiceCols[0], align: 'left' },
    { label: '単価', width: profile.invoiceCols[1], align: 'right' },
    { label: '数量', width: profile.invoiceCols[2], align: 'right' },
    { label: '税区分', width: profile.invoiceCols[3], align: 'right' },
    { label: '税率', width: profile.invoiceCols[4], align: 'right' },
    { label: '金額', width: profile.invoiceCols[5], align: 'right' },
  ];
  setFont(true, profile.FONT_BASE); drawTableHeader(doc, cols, tableX, tableY, profile.FONT_BASE); setFont(false, profile.FONT_BASE); let y = tableY + 20;
  // 現在のページインデックス（0始まり）
  let pageIndex = 0;

  // Hourly line（先頭）
  const hours = Math.round(inv.totals.totalHours * 100) / 100;
  const hourAmount = inv.totals.hourlyAmount;
  setFont(false, profile.FONT_BASE);
  // 見出し行（値は空）
  y += drawRow(
    doc,
    [ `${settings.hourlyItemName || '作業費（時間単価）'}`, '', '', '', '', '' ],
    cols,
    tableX,
    y,
    { zebra: true, autoHeight: true }
  );

  // 時間・分で内訳表示（インデント付き）
  {
    const totalMin = Math.round(inv.totals.totalHours * 60);
    const hPart = Math.floor(totalMin / 60);
    const mPart = totalMin % 60;
    const hourAmountSplit = settings.hourlyRate * hPart;
    const minuteAmountSplit = hourAmount - hourAmountSplit;

    // 税区分ラベル（hourly override適用）
    const hourlyOverride = settings.hourlyTaxOverride || 'global';
    const appliedMode = hourlyOverride === 'global' ? settings.taxMode : (hourlyOverride as any);
    const modeLabel = hourlyOverride === 'none' ? '非課税' : (appliedMode === 'inclusive' ? '内税' : '外税');
    const rateLabel = hourlyOverride === 'none' ? '-' : `${Math.round(settings.taxRate * 100)}%`;

    // 時間行（インデント）
    y += drawRow(
      doc,
      [ `　　${settings.hourlyItemName || '作業費'}（時間のみ）`, (settings.hourlyRate>0? formatCurrency(settings.hourlyRate, sym) : ''), formatHHmmFromMinutes(hPart * 60), (settings.hourlyRate>0? modeLabel : ''), (settings.hourlyRate>0? rateLabel : ''), (settings.hourlyRate>0? formatCurrency(hourAmountSplit, sym) : '') ],
      cols,
      tableX,
      y,
      { zebra: false, autoHeight: true }
    );

    // 分行（インデント）
    y += drawRow(
      doc,
      [ `　　${settings.hourlyItemName || '作業費'}（分のみ）`, (settings.hourlyRate>0? formatCurrency(settings.hourlyRate, sym) : ''), formatHHmmFromMinutes(mPart), (settings.hourlyRate>0? modeLabel : ''), (settings.hourlyRate>0? rateLabel : ''), (settings.hourlyRate>0? formatCurrency(minuteAmountSplit, sym) : '') ],
      cols,
      tableX,
      y,
      { zebra: true, autoHeight: true }
    );
  }

  // Product lines
  for (let idx = 0; idx < inv.totals.productLines.length; idx++) {
    const p = inv.totals.productLines[idx]
    const appliedMode = (p as any).appliedTaxMode ?? ((p.taxOverride || 'global') === 'none'
      ? 'none'
      : (p.taxOverride || 'global') === 'global'
      ? settings.taxMode
      : (p.taxOverride as 'exclusive' | 'inclusive'))
    const appliedRate = (p as any).appliedTaxRate ?? (p.taxRateOverride == null ? settings.taxRate : p.taxRateOverride)
    // 改ページ余白チェック（可変行高前にざっくり。描画後も再チェック）
    if (y > 740) {
      drawPageNumber(doc, pageIndex + 1)
      doc.addPage()
      pageIndex += 1
      setFont(true, profile.FONT_BASE); drawTableHeader(doc, cols, tableX, 40, profile.FONT_BASE); setFont(false, profile.FONT_BASE)
      y = 60
    }
    setFont(false, profile.FONT_BASE);
    const h = drawRow(
      doc,
      [
        `${p.name || '追加費目'}`,
        formatCurrency(p.unitPrice, sym),
        `${p.qty} ${p.unit}`,
        `${appliedMode === 'none' ? '非課税' : appliedMode === 'inclusive' ? '内税' : '外税'}`,
        `${appliedMode === 'none' ? '-' : Math.round(appliedRate * 100) + '%'}`,
        formatCurrency(p.lineAmount, sym),
      ],
      cols,
      tableX,
      y,
      { zebra: idx % 2 === 1, autoHeight: true }
    );
    y += h
    // 明細がページ下部に到達したら改ページしてヘッダを引き継ぐ
    if (y > 740) {
      drawPageNumber(doc, pageIndex + 1)
      doc.addPage();
      pageIndex += 1
      setFont(true, profile.FONT_BASE); drawTableHeader(doc, cols, tableX, 40, profile.FONT_BASE); setFont(false, profile.FONT_BASE)
      y = 60
    }
  }
  // 最低10行まで空行を追加
  const renderedRows = 1 + inv.totals.productLines.length; // hourly + products
  for (let k = renderedRows; k < 10; k++) {
    drawRow(doc, ['', '', '', '', '', ''], cols, tableX, y, { zebra: k % 2 === 0 });
    y += 20;
    if (y > 740) {
      drawPageNumber(doc, pageIndex + 1);
      doc.addPage();
      pageIndex += 1;
      setFont(true, profile.FONT_BASE); drawTableHeader(doc, cols, tableX, 40, profile.FONT_BASE); setFont(false, profile.FONT_BASE);
      y = 60;
    }
  }

  // 小計・税・合計（右側のシンプル表）＋ 税別内訳（左側のテーブル）
  // 横並びに配置するため、左右の幅を調整
  const rowH = 20;
  const totalsBoxW = 240; // 右側: 合計ボックスの総幅（外枠のみ）
  const tbxX = MARGIN + CONTENT_W - totalsBoxW + 16;
  const tbxY = y + 16;
  const gapX = GRID * 2; // 左右ボックスの間隔
  const rateBoxW = 260; // 左側: 税別内訳テーブルの幅
  const rbxX = Math.max(MARGIN, tbxX - gapX - rateBoxW);
  const rbxY = tbxY;
  // 税率別内訳を動的に算出（時間単価行 + 追加費目）
  const buckets = new Map<number, { net: number; tax: number }>()
  // 時間単価行
  {
    const hourAmount = inv.totals.hourlyAmount
    const rate = settings.taxRate
    const hourlyOverride = settings.hourlyTaxOverride || 'global'
    const mode = hourlyOverride === 'global' ? settings.taxMode : (hourlyOverride as any)
    if (hourlyOverride !== 'none' && (mode === 'inclusive' || mode === 'exclusive')) {
      const t = (amount: number, r: number) => {
        if (mode === 'inclusive') {
          const gross = amount
          const net = Math.round(gross / (1 + r))
          const tax = gross - net
          return { net, tax }
        } else {
          const net = amount
          const tax = Math.round(net * r)
          return { net, tax }
        }
      }
      const v = t(hourAmount, rate)
      const cur = buckets.get(rate) || { net: 0, tax: 0 }
      buckets.set(rate, { net: cur.net + v.net, tax: cur.tax + v.tax })
    }
  }
  // 追加費目
  for (const pl of inv.totals.productLines) {
    const appliedMode = (pl as any).appliedTaxMode ?? ((pl.taxOverride || 'global') === 'none'
      ? 'none'
      : (pl.taxOverride || 'global') === 'global'
      ? settings.taxMode
      : (pl.taxOverride as 'exclusive' | 'inclusive'))
    const r = (pl as any).appliedTaxRate ?? (pl.taxRateOverride == null ? settings.taxRate : pl.taxRateOverride)
    if (appliedMode === 'none') continue
    const v = ((): { net: number; tax: number } => {
      if (appliedMode === 'inclusive') {
        const gross = pl.lineAmount
        const net = Math.round(gross / (1 + r))
        const tax = gross - net
        return { net, tax }
      } else {
        const net = pl.lineAmount
        const tax = Math.round(net * r)
        return { net, tax }
      }
    })()
    const cur = buckets.get(r) || { net: 0, tax: 0 }
    buckets.set(r, { net: cur.net + v.net, tax: cur.tax + v.tax })
  }

  // 左: 税別内訳テーブル（ヘッダ + 各税率 + 非課税）
  let nonTaxNet = 0;
  for (const pl of inv.totals.productLines) {
    const appliedMode = (pl as any).appliedTaxMode ?? ((pl.taxOverride || 'global') === 'none'
      ? 'none'
      : (pl.taxOverride || 'global') === 'global'
      ? settings.taxMode
      : (pl.taxOverride as 'exclusive' | 'inclusive'))
    if (appliedMode === 'none') nonTaxNet += pl.lineAmount;
  }
  const rateRows = [...buckets.entries()].sort((a, b) => b[0] - a[0]).map(([rate, v]) => ({
    label: `${Math.round(rate * 100)}%対象`, net: v.net, tax: v.tax,
  }));
  if (nonTaxNet > 0) rateRows.push({ label: '非課税', net: nonTaxNet, tax: 0 });
  const rHeader = ['税別内訳', '小計（税抜金額）', '小計（税のみ）'];
  const rColW: [number, number, number] = [rateBoxW - 160, 80, 80];
  // 外枠
  const rBoxH = rowH * (1 + rateRows.length);
  doc.rect(rbxX, rbxY, rateBoxW, rBoxH).stroke('#e5e7eb');
  // ヘッダ帯
  doc.rect(rbxX, rbxY, rateBoxW, rowH).fillAndStroke('#f3f4f6', '#e5e7eb');
  setFont(true, profile.FONT_BASE);
  let rx = rbxX + 8;
  drawCenteredCell(doc, rHeader[0], rx, rbxY, rColW[0] - 16, rowH, 'left', 0); rx += rColW[0];
  drawCenteredCell(doc, rHeader[1], rx, rbxY, rColW[1] - 16, rowH, 'right', 0); rx += rColW[1];
  drawCenteredCell(doc, rHeader[2], rx, rbxY, rColW[2] - 16, rowH, 'right', 0);
  // 区切り線（ヘッダ下）
  doc.moveTo(rbxX, rbxY + rowH).lineTo(rbxX + rateBoxW, rbxY + rowH).stroke('#e5e7eb');
  // 行描画
  let ry = rbxY + rowH;
  setFont(false, profile.FONT_BASE);
  for (const r of rateRows) {
    // 罫線（行ごとの下線）
    doc.moveTo(rbxX, ry + rowH).lineTo(rbxX + rateBoxW, ry + rowH).stroke('#e5e7eb');
    let cx = rbxX + 8;
    drawCenteredCell(doc, r.label, cx, ry, rColW[0] - 16, rowH, 'left'); cx += rColW[0];
    drawCenteredCell(doc, formatCurrency(r.net, sym), cx, ry, rColW[1] - 16, rowH, 'right', 0.1); cx += rColW[1];
    drawCenteredCell(doc, formatCurrency(r.tax, sym), cx, ry, rColW[2] - 16, rowH, 'right', 0.1);
    ry += rowH;
  }
  
  // 右: 合計表（2カラム: 項目 | 金額） — 外枠のみ
  const totColW: [number, number] = [totalsBoxW - 120, 120];
  const totRows: Array<[string, string, boolean]> = [
    ['明細小計', formatCurrency(inv.totals.invoice.net, sym), false],
    ['消費税', formatCurrency(inv.totals.invoice.tax, sym), false],
    ['合計', formatCurrency(inv.totals.invoice.gross, sym), true],
  ];
  let by = tbxY;
  // 行ごとの高さ（合計行だけ少し高めにして視認性と中央寄せを両立）
  const totHeights = totRows.map(([, , emph]) => (emph ? rowH + 6 : rowH));
  // 外枠のみ一括描画
  const totBoxH = totHeights.reduce((a, b) => a + b, 0);
  // 外枠
  doc.rect(tbxX, tbxY, totalsBoxW, totBoxH).stroke('#e5e7eb');
  // 行ごとの横線（内側）
  {
    let acc = 0;
    for (let r = 0; r < totRows.length - 1; r++) {
      acc += totHeights[r];
      const yLine = tbxY + acc;
      doc.moveTo(tbxX, yLine).lineTo(tbxX + totalsBoxW, yLine).stroke('#e5e7eb');
    }
  }
  for (let r = 0; r < totRows.length; r++) {
    const [label, amount, emph] = totRows[r];
    const rh = totHeights[r];
    const fs = emph ? profile.FONT_EMPH : profile.FONT_BASE;
    setFont(emph, fs);
    drawCenteredCell(doc, label, tbxX + 8, by, totColW[0] - 16, rh, 'left', 0.1);
    setFont(false, profile.FONT_BASE);
    drawCenteredCell(doc, amount, tbxX + totColW[0] + 8, by, totColW[1] - 16, rh, 'right', 0.1);
    by += rh;
  }

  // Timesheet page
  doc.addPage();
  setFont(true, profile.FONT_EMPH); doc.text('日報', { align: 'left' });
  doc.moveDown(0.5);
  setFont(false, 8);
  const totalHHmm = formatHHmmFromMinutes(Math.round(hours * 60));
  doc.text(`${inv.year}年${inv.month}月 / 合計 ${totalHHmm}`, { align: 'left' });

  const tCols: Col[] = [
    { label: '日付', width: profile.timesheetCols[0], align: 'left' },
    { label: '時間帯', width: profile.timesheetCols[1], align: 'left' },
    { label: '休憩', width: profile.timesheetCols[2], align: 'left' },
    { label: '作業内容', width: profile.timesheetCols[3], align: 'left' },
    { label: '稼働', width: profile.timesheetCols[4], align: 'right' },
    { label: '金額', width: profile.timesheetCols[5], align: 'right' },
  ];
  const tx = 40,
    ty = 100;
  setFont(true, profile.FONT_BASE); drawTableHeader(doc, tCols, tx, ty, profile.FONT_BASE); setFont(false, profile.FONT_BASE);
  const computed = computeDay(inv.days, inv.settings.hourlyRate);
  let ty2 = ty + 20;
  inv.days.forEach((row: DayRow, i: number) => {
    const c = computed[i];
    if (!c) return;
    const br = formatHHmmFromMinutes(c.breakMin);
    const desc = row.note || '';
    drawRow(
      doc,
      [
        formatDate(row.date),
        `${row.start || ''} – ${row.end || ''}`,
        br,
        desc,
        formatHHmmFromMinutes(c.netMin),
        formatCurrency(c.amount, sym),
      ],
      tCols,
      tx,
      ty2,
      { zebra: i % 2 === 0 }
    );
    ty2 += 20;
    if (ty2 > 760) {
      drawPageNumber(doc, pageIndex + 1);
      doc.addPage();
      pageIndex += 1;
      drawTableHeader(doc, tCols, tx, 40, profile.FONT_BASE);
      ty2 = 60;
    }
  });

  // Output
  return await new Promise<Buffer | void>((resolve, reject) => {
    if (outPath) {
      const ws = fs.createWriteStream(outPath);
      doc.pipe(ws);
      ws.on('finish', () => resolve());
      ws.on('error', reject);
      doc.end();
    } else {
      doc.on('data', (c) => chunks.push(Buffer.from(c)));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      doc.end();
    }
  });
}




























