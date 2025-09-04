import type { InvoiceRecord } from '@seikyu/shared'

function normalizeVisible(name: string): string {
  return name.replace(/_/g, ' ').replace(/\(/g, '（').replace(/\)/g, '）')
}

function sanitize(name: string): string {
  const v = normalizeVisible(name)
  return v.replace(/[\\/:*?\"<>|]/g, '_').replace(/\s+/g, ' ').trim()
}

export function buildInvoicePdfFilename(inv: InvoiceRecord): string {
  // 例: 請求書_2025年8月分_木ノ上アーリヤ.pdf
  const ym = `${inv.year}年${inv.month}月分`
  const issuer = sanitize(inv.settings.issuer.name).replace(/\s+/g, '')
  const title = '請求書'
  return `${title}_${ym}_${issuer}.pdf`
}

export function contentDispositionInlineUtf8(filename: string): string {
  const fallback = 'invoice.pdf'
  const encoded = encodeURIComponent(filename)
  return `inline; filename="${fallback}"; filename*=UTF-8''${encoded}`
}
