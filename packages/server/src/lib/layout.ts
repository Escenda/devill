export type LayoutProfile = {
  name: string
  MARGIN: number
  GRID: number
  FONT_BASE: number
  FONT_EMPH: number
  SUM_BOX_HEIGHT: number
  PAY_BOX_HEIGHT: number
  ATTN_GAP: number
  COMPANY_GAP: number
  invoiceCols: number[] // [品目, 単価, 数量, 税区分, 税率, 金額]
  timesheetCols: number[] // [日付, 時間帯, 休憩, 作業内容, 稼働, 金額]
}

const base: Omit<LayoutProfile, 'name'> = {
  MARGIN: 40,
  GRID: 8,
  FONT_BASE: 8,
  FONT_EMPH: 12,
  SUM_BOX_HEIGHT: 70,
  PAY_BOX_HEIGHT: 70,
  ATTN_GAP: 10,
  COMPANY_GAP: 10,
  invoiceCols: [200, 80, 60, 60, 45, 70],
  timesheetCols: [70, 80, 50, 205, 50, 60],
}

const profiles: Record<string, LayoutProfile> = {
  default: { name: 'default', ...base },
}

export function getLayoutProfile(name?: string): LayoutProfile {
  if (!name) return profiles.default
  return profiles[name] ?? profiles.default
}

