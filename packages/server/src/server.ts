import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import path from 'path';
import fs from 'fs';
import dayjs from 'dayjs';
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

const AiFixed = z.object({
  date: z.string(),
  start: z.string().optional(),
  end: z.string().optional(),
  breaks: z.array(Break).optional(),
  note: z.string().optional(),
  lockTimes: z.boolean().optional(),
  lockBreaks: z.boolean().optional(),
  lockNote: z.boolean().optional(),
  holiday: z.boolean().optional(),
});

const AiDailyRequest = z.object({
  year: z.number().int().min(2000).max(2100),
  month: z.number().int().min(1).max(12),
  days: z.array(DayRow),
  memo: z.string().optional(),
  fixed: z.array(AiFixed).default([]),
  historyLimit: z.number().int().min(0).max(12).optional(),
  mode: z.enum(['full', 'holiday', 'notes', 'plan', 'day']).optional(),
  notesPool: z.array(z.string()).optional(),
  maxHours: z.number().min(0).max(1000).optional(),
});

const AiDailyJsonSchema = {
  name: 'invoice_daily_entries',
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      days: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            date: { type: 'string' },
            start: { type: 'string' },
            end: { type: 'string' },
            breaks: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  start: { type: 'string' },
                  end: { type: 'string' },
                },
                required: ['start', 'end'],
              },
            },
            note: { type: 'string' },
          },
          required: ['date', 'start', 'end', 'breaks', 'note'],
        },
      },
    },
    required: ['days'],
  },
} as const;

const Weekday = z.enum(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);

const AiPlanSchema = z.object({
  workWeekdays: z.array(Weekday).default(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']),
  workStart: z.string().default('10:00'),
  workEnd: z.string().default('19:00'),
  breaks: z.array(Break).default([{ start: '12:30', end: '13:30' }]),
  holidayDates: z.array(z.string()).default([]),
  notesPool: z.array(z.string()).default([]),
});

const AiPlanJsonSchema = {
  name: 'invoice_schedule_plan',
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      workWeekdays: { type: 'array', items: { type: 'string', enum: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] } },
      workStart: { type: 'string' },
      workEnd: { type: 'string' },
      breaks: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            start: { type: 'string' },
            end: { type: 'string' },
          },
          required: ['start', 'end'],
        },
      },
      holidayDates: { type: 'array', items: { type: 'string' } },
      notesPool: { type: 'array', items: { type: 'string' } },
    },
    required: ['workWeekdays', 'workStart', 'workEnd', 'breaks'],
  },
} as const;

type AiDailyRequest = z.infer<typeof AiDailyRequest>;
type AiFixed = z.infer<typeof AiFixed>;

const LLM_BASE_URL = process.env.LLM_BASE_URL ?? 'http://192.168.1.6:1234';
const LLM_MODEL = process.env.LLM_MODEL ?? 'gpt-oss-120b-heretic-mlx';
const LLM_TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS ?? 45000);
const LLM_LOG = process.env.LLM_LOG !== '0';
const LLM_LOG_MAX = Number(process.env.LLM_LOG_MAX ?? 4000);

const llmLogPath = path.resolve('data', 'llm-debug.log');

const truncateLog = (value: string, max = LLM_LOG_MAX) =>
  value.length > max ? `${value.slice(0, max)}...[truncated]` : value;

const appendLlmLog = async (entry: Record<string, unknown>) => {
  if (!LLM_LOG) return;
  try {
    await fs.promises.mkdir(path.dirname(llmLogPath), { recursive: true });
    const line = JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n';
    await fs.promises.appendFile(llmLogPath, line, 'utf-8');
  } catch (error) {
    console.error('llm_log_failed', error);
  }
};

const normalizeLlmUrl = (base: string) => {
  const trimmed = base.replace(/\/$/, '');
  if (trimmed.includes('/v1/chat/completions')) return trimmed;
  if (trimmed.endsWith('/v1')) return `${trimmed}/chat/completions`;
  return `${trimmed}/v1/chat/completions`;
};

const timeToMinutes = (input?: string) => {
  if (!input) return null;
  const [h, m] = input.split(':').map((v) => Number(v));
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
};

const minutesToTime = (value?: number | null) => {
  if (value == null || Number.isNaN(value)) return '';
  const minutes = Math.max(0, Math.round(value));
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

const summarizeDays = (days: z.infer<typeof DayRow>[]) => {
  const total = days.length || 1;
  const workDays = days.filter((day) => day.start && day.end);
  const workCount = workDays.length;
  const avg = (values: number[]) =>
    values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;

  const startMinutes = workDays.map((d) => timeToMinutes(d.start)).filter((v): v is number => v != null);
  const endMinutes = workDays.map((d) => timeToMinutes(d.end)).filter((v): v is number => v != null);

  const breakMinutes = workDays.map((d) => {
    const breaks = d.breaks ?? [];
    return breaks.reduce((sum, br) => {
      const start = timeToMinutes(br.start);
      const end = timeToMinutes(br.end);
      if (start == null || end == null) return sum;
      return sum + Math.max(0, end - start);
    }, 0);
  });

  const breakCounts = workDays.map((d) => (d.breaks ?? []).length);

  const noteCounts = new Map<string, number>();
  for (const day of workDays) {
    const note = (day.note ?? '').trim();
    if (!note) continue;
    noteCounts.set(note, (noteCounts.get(note) ?? 0) + 1);
  }
  const notes = [...noteCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([note]) => note);

  return {
    workRate: Number((workCount / total).toFixed(3)),
    avgStart: minutesToTime(avg(startMinutes)),
    avgEnd: minutesToTime(avg(endMinutes)),
    avgBreakMin: avg(breakMinutes) != null ? Math.round(avg(breakMinutes)!) : null,
    avgBreakCount: avg(breakCounts) != null ? Math.round(avg(breakCounts)!) : null,
    notes,
  };
};

const summarizeHistory = (history: Array<{ days: z.infer<typeof DayRow>[] }>) => {
  const allDays = history.flatMap((h) => h.days);
  const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const byWeekday = weekdayNames.map((name, index) => {
    const days = allDays.filter((d) => dayjs(d.date).day() === index);
    return { weekday: name, ...summarizeDays(days) };
  });
  const overall = summarizeDays(allDays);
  return { overall, byWeekday };
};

const extractJson = (content: string) => {
  const stripped = content.replace(/<\\|[^>]+\\|>/g, '').trim();
  const trimmed = stripped.trim();
  const unwrapped = trimmed
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .replace(/^final\\s*/i, '')
    .replace(/^json\\s*/i, '')
    .trim();

  const tryParse = (input: string) => {
    if (!input) return null;
    try {
      return JSON.parse(input);
    } catch {
      return null;
    }
  };

  if (unwrapped.startsWith('{') || unwrapped.startsWith('[')) {
    const parsed = tryParse(unwrapped);
    if (parsed) return parsed;
  }

  const start = unwrapped.indexOf('{');
  if (start >= 0) {
    let depth = 0;
    let inString = false;
    let escape = false;
    for (let i = start; i < unwrapped.length; i++) {
      const ch = unwrapped[i];
      if (inString) {
        if (escape) {
          escape = false;
          continue;
        }
        if (ch === '\\\\') {
          escape = true;
          continue;
        }
        if (ch === '\"') inString = false;
        continue;
      }
      if (ch === '\"') {
        inString = true;
        continue;
      }
      if (ch === '{') depth += 1;
      if (ch === '}') depth -= 1;
      if (depth === 0) {
        const candidate = unwrapped.slice(start, i + 1);
        const parsed = tryParse(candidate);
        if (parsed) return parsed;
        break;
      }
    }
  }

  throw new Error('llm_response_not_json');
};

const normalizeDays = (base: z.infer<typeof DayRow>[], generated: z.infer<typeof DayRow>[]) => {
  const map = new Map(generated.map((day) => [day.date, { ...day, breaks: day.breaks ?? [] }]));
  return base.map((day) => map.get(day.date) ?? day);
};

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const weekdayName = (date: string) => WEEKDAYS[dayjs(date).day()];

const applyPlan = (
  base: z.infer<typeof DayRow>[],
  plan: z.infer<typeof AiPlanSchema>
) => {
  const holidaySet = new Set(plan.holidayDates);
  return base.map((day) => {
    const weekday = weekdayName(day.date);
    if (holidaySet.has(day.date)) {
      return { ...day, start: '', end: '', breaks: [], note: '休み' };
    }
    if (plan.workWeekdays.includes(weekday)) {
      return {
        ...day,
        start: plan.workStart,
        end: plan.workEnd,
        breaks: plan.breaks ?? [],
        note: day.note ?? '',
      };
    }
    return { ...day, start: '', end: '', breaks: [], note: '休み' };
  });
};

const applyFixedDays = (
  days: z.infer<typeof DayRow>[],
  fixed: AiFixed[],
  base: z.infer<typeof DayRow>[]
) => {
  const fixedMap = new Map(fixed.map((item) => [item.date, item]));
  const baseMap = new Map(base.map((item) => [item.date, item]));
  return days.map((day) => {
    const locked = fixedMap.get(day.date);
    if (!locked) return day;
    const baseDay = baseMap.get(day.date) ?? day;
    const lockTimes = Boolean(locked.lockTimes || locked.holiday);
    const lockBreaks = Boolean(locked.lockBreaks || locked.holiday);
    const lockNote = Boolean(locked.lockNote || locked.holiday);
    const next = { ...day };
    if (lockTimes) {
      next.start = locked.start ?? baseDay.start;
      next.end = locked.end ?? baseDay.end;
    }
    if (lockBreaks) {
      next.breaks = locked.breaks ?? baseDay.breaks ?? [];
    }
    if (lockNote) {
      next.note = locked.note ?? baseDay.note ?? '';
    }
    if (locked.holiday) {
      next.start = locked.start ?? '';
      next.end = locked.end ?? '';
      next.breaks = locked.breaks ?? [];
      next.note = locked.note ?? next.note ?? '休み';
    }
    return next;
  });
};

const pad2 = (value: number) => String(value).padStart(2, '0');
const normalizeMemo = (memo: string | undefined) => {
  if (!memo) return '';
  return memo
    .normalize('NFKC')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\n');
};
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const roundToStep = (value: number, step: number) => Math.round(value / step) * step;
const hashSeed = (value: string) => {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};
const mulberry32 = (seed: number) => {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), t | 1);
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
};
const pickMinutes = (rng: () => number, min: number, max: number, step = 5) => {
  const value = min + (max - min) * rng();
  return clamp(roundToStep(value, step), min, max);
};
const splitMinutes = (rng: () => number, total: number, count: number, step = 5, minEach = 15) => {
  const minTotal = minEach * count;
  const roundedTotal = Math.max(minTotal, roundToStep(total, step));
  let remaining = roundedTotal - minTotal;
  const parts = Array.from({ length: count }, () => minEach);
  while (remaining >= step) {
    const idx = Math.floor(rng() * count);
    parts[idx] += step;
    remaining -= step;
  }
  return parts;
};

const buildDate = (year: number, month: number, day: number) =>
  `${year}-${pad2(month)}-${pad2(day)}`;

const normalizeNoteToPool = (note: string, pool: string[]) => {
  const trimmed = (note ?? '').trim();
  if (!trimmed) return '';
  if (pool.includes('会議') && /(mtg|定例|ミーティング|会議)/i.test(trimmed)) return '会議';
  if (pool.includes('資料作成') && /資料/.test(trimmed)) return '資料作成';
  if (pool.includes('設計') && /設計|デザイン/.test(trimmed)) return '設計';
  if (pool.includes('実装') && /実装|開発|コーディング/.test(trimmed)) return '実装';
  return trimmed;
};

const extractMustWorkRanges = (memo: string | undefined, year: number, month: number) => {
  const dates = new Set<string>();
  const normalized = normalizeMemo(memo);
  if (!normalized) return dates;
  const sanitized = normalized.replace(
    /\d{1,2}:\d{2}\s*[〜~\\-–—ー]\s*\d{1,2}:\d{2}/g,
    ''
  );
  const rangeRegex =
    /(\d{1,2})\s*[〜~\\-–—ー]\s*(\d{1,2})\s*(?:日|日間|日は|は)?[^\\r\\n]*?(休み0|休み無し|休みなし|休日無し|休日なし|休み|休日)/g;
  for (const match of sanitized.matchAll(rangeRegex)) {
    const start = Number(match[1]);
    const end = Number(match[2]);
    if (Number.isNaN(start) || Number.isNaN(end)) continue;
    if (LLM_LOG) {
      void appendLlmLog({
        type: 'memo_range_match',
        segment: match[0],
        start,
        end,
      });
    }
    const from = Math.min(start, end);
    const to = Math.max(start, end);
    for (let d = from; d <= to; d += 1) {
      dates.add(buildDate(year, month, d));
    }
  }
  return dates;
};

const extractMeetingFixed = (memo: string | undefined, year: number, month: number) => {
  const fixed: AiFixed[] = [];
  const normalized = normalizeMemo(memo);
  if (!normalized) return fixed;
  const timeRegex =
    /(\d{1,2})日[^\d]*(\d{1,2})(?:[:：](\d{2}))?時?\s*[〜~\-–—]\s*(\d{1,2})(?:[:：](\d{2}))?時?(?:まで)?\s*([^\r\n、。]*)/g;
  for (const timeMatch of normalized.matchAll(timeRegex)) {
    const day = Number(timeMatch[1]);
    if (Number.isNaN(day)) continue;
    const startHour = Number(timeMatch[2]);
    const startMin = timeMatch[3] ? Number(timeMatch[3]) : 0;
    const endHour = Number(timeMatch[4]);
    const endMin = timeMatch[5] ? Number(timeMatch[5]) : 0;
    if ([startHour, startMin, endHour, endMin].some((v) => Number.isNaN(v))) continue;
    const timeLabel = `${pad2(startHour)}:${pad2(startMin)}-${pad2(endHour)}:${pad2(endMin)}`;
    const noteRaw = (timeMatch[6] ?? '').replace(/[。．\\.]/g, '').trim();
    const normalizedNote = normalizeNoteToPool(noteRaw, ['会議']);
    const note = normalizedNote ? `${normalizedNote} ${timeLabel}` : `会議 ${timeLabel}`;
    fixed.push({
      date: buildDate(year, month, day),
      breaks: [],
      note,
      lockNote: true,
    });
  }
  return fixed;
};

const parseMemoConstraints = (memo: string | undefined, year: number, month: number) => {
  const result = {
    fixed: [] as AiFixed[],
    mustWorkDates: new Set<string>(),
    notesPool: [] as string[],
    maxHours: undefined as number | undefined,
    maxHoursStrict: false,
    dailyWorkHours: undefined as number | undefined,
    mainHoursRange: undefined as { min: number; max: number } | undefined,
    breakHoursRange: undefined as { min: number; max: number } | undefined,
    varyStartEnd: false,
    mainDaysWeekdayOnly: false,
  };
  const normalized = normalizeMemo(memo);
  if (!normalized) return result;

  const maxStrictMatch = normalized.match(/(\d+(?:\.\d+)?)\s*時間未満/);
  if (maxStrictMatch) {
    const value = Number(maxStrictMatch[1]);
    if (!Number.isNaN(value)) {
      result.maxHours = value;
      result.maxHoursStrict = true;
    }
  } else {
    const maxMatch =
      normalized.match(/上限\s*(\d+(?:\.\d+)?)\s*時間/) ||
      normalized.match(/合計[^\\d]*(\d+(?:\.\d+)?)\s*時間(?:以内|以下|まで)/) ||
      normalized.match(/(\d+(?:\.\d+)?)\s*時間(?:以内|以下)/);
    if (maxMatch) {
      const value = Number(maxMatch[1]);
      if (!Number.isNaN(value)) {
        result.maxHours = value;
        result.maxHoursStrict = false;
      }
    }
  }

  const dailyHoursMatch = normalized.match(/毎日\s*(\d+(?:\.\d+)?)\s*時間/);
  if (dailyHoursMatch) {
    const value = Number(dailyHoursMatch[1]);
    if (!Number.isNaN(value)) result.dailyWorkHours = value;
  }

  const mainRangeMatch =
    normalized.match(/(\d+(?:\.\d+)?)\s*[〜~\-–—]\s*(\d+(?:\.\d+)?)\s*時間.*?(?:メイン|稼働)/) ||
    normalized.match(/(\d+(?:\.\d+)?)\s*[〜~\-–—]\s*(\d+(?:\.\d+)?)\s*時間程度/);
  if (mainRangeMatch) {
    const min = Number(mainRangeMatch[1]);
    const max = Number(mainRangeMatch[2]);
    if (!Number.isNaN(min) && !Number.isNaN(max)) {
      result.mainHoursRange = { min: Math.min(min, max), max: Math.max(min, max) };
    }
  }

  const breakRangeMatch =
    normalized.match(/休憩[^\\d]*(\d+(?:\.\d+)?)\s*[〜~\-–—]\s*(\d+(?:\.\d+)?)\s*時間/) ||
    normalized.match(/(\d+(?:\.\d+)?)\s*[〜~\-–—]\s*(\d+(?:\.\d+)?)\s*時間[^\\n]*休憩/);
  if (breakRangeMatch) {
    const min = Number(breakRangeMatch[1]);
    const max = Number(breakRangeMatch[2]);
    if (!Number.isNaN(min) && !Number.isNaN(max)) {
      result.breakHoursRange = { min: Math.min(min, max), max: Math.max(min, max) };
    }
  }

  if (/バラバラ|変動|日によって/.test(normalized)) {
    result.varyStartEnd = true;
  }
  if (/メインで稼働/.test(normalized)) {
    result.mainDaysWeekdayOnly = true;
  }

  const rangeDates = extractMustWorkRanges(normalized, year, month);
  for (const date of rangeDates) result.mustWorkDates.add(date);

  const lineNotes = normalized
    .split(/\n|,|、/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && line.length <= 8);
  result.notesPool = Array.from(new Set(lineNotes));

  const meetings = extractMeetingFixed(normalized, year, month);
  for (const meeting of meetings) {
    result.fixed.push(meeting);
    result.mustWorkDates.add(meeting.date);
  }

  return result;
};

const mergeFixed = (base: AiFixed[], extra: AiFixed[]) => {
  const map = new Map<string, AiFixed>();
  for (const item of base) {
    map.set(item.date, { ...item });
  }
  for (const item of extra) {
    const prev = map.get(item.date) ?? { date: item.date };
    map.set(item.date, {
      ...prev,
      ...item,
      lockTimes: prev.lockTimes || item.lockTimes,
      lockBreaks: prev.lockBreaks || item.lockBreaks,
      lockNote: prev.lockNote || item.lockNote,
      holiday: prev.holiday || item.holiday,
    });
  }
  return Array.from(map.values());
};

const calcWorkMinutes = (day: z.infer<typeof DayRow>) => {
  const start = timeToMinutes(day.start);
  const end = timeToMinutes(day.end);
  if (start == null || end == null) return 0;
  let minutes = Math.max(0, end - start);
  const breaks = day.breaks ?? [];
  for (const br of breaks) {
    const bStart = timeToMinutes(br.start);
    const bEnd = timeToMinutes(br.end);
    if (bStart == null || bEnd == null) continue;
    minutes -= Math.max(0, bEnd - bStart);
  }
  return Math.max(0, minutes);
};

const setWorkMinutes = (day: z.infer<typeof DayRow>, targetMinutes: number) => {
  const start = timeToMinutes(day.start);
  if (start == null) return day;
  const breaks = day.breaks ?? [];
  const breakMinutes = breaks.reduce((sum, br) => {
    const bStart = timeToMinutes(br.start);
    const bEnd = timeToMinutes(br.end);
    if (bStart == null || bEnd == null) return sum;
    return sum + Math.max(0, bEnd - bStart);
  }, 0);
  const endMin = start + Math.max(0, targetMinutes) + breakMinutes;
  return { ...day, end: minutesToTime(endMin) };
};

const planBreaks = (
  rng: () => number,
  startMin: number,
  endMin: number,
  totalBreakMinutes: number
) => {
  if (totalBreakMinutes <= 0 || endMin <= startMin) return [] as z.infer<typeof Break>[];
  const span = endMin - startMin;
  const breakCount =
    totalBreakMinutes >= 120 ? (rng() < 0.45 ? 3 : 2) : totalBreakMinutes >= 90 ? 2 : 1;
  const durations = splitMinutes(rng, totalBreakMinutes, breakCount, 5, 15);
  const breaks: z.infer<typeof Break>[] = [];
  let cursor = startMin + Math.round(span * 0.2);
  for (let i = 0; i < breakCount; i += 1) {
    const duration = durations[i];
    const ideal = startMin + ((i + 1) / (breakCount + 1)) * span;
    const jitter = (rng() - 0.5) * 30;
    let brStart = roundToStep(ideal - duration / 2 + jitter, 5);
    brStart = clamp(brStart, cursor, endMin - duration);
    const brEnd = brStart + duration;
    breaks.push({ start: minutesToTime(brStart), end: minutesToTime(brEnd) });
    cursor = brEnd + 10;
  }
  return breaks;
};

const planDayTimes = (params: {
  date: string;
  targetWorkMinutes: number;
  breakRange?: { min: number; max: number };
  varyStartEnd: boolean;
  defaultStart: string;
  defaultEnd: string;
  defaultBreaks: z.infer<typeof Break>[];
}) => {
  const {
    date,
    targetWorkMinutes,
    breakRange,
    varyStartEnd,
    defaultStart,
    defaultEnd,
    defaultBreaks,
  } = params;
  const rng = mulberry32(hashSeed(date));
  const defaultStartMin = timeToMinutes(defaultStart) ?? 9 * 60;
  const defaultEndMin = timeToMinutes(defaultEnd) ?? 18 * 60;
  const defaultSpan = Math.max(0, defaultEndMin - defaultStartMin);
  const workMinutes = Math.max(60, Math.round(targetWorkMinutes));
  const breakMin = breakRange ? Math.round(breakRange.min * 60) : 0;
  const breakMax = breakRange ? Math.round(breakRange.max * 60) : 0;
  const totalBreak = breakRange
    ? pickMinutes(rng, Math.min(breakMin, breakMax), Math.max(breakMin, breakMax), 5)
    : 0;
  const span = workMinutes + totalBreak;
  const minStart = 8 * 60;
  const maxStart = 11 * 60 + 30;
  let startMin = varyStartEnd ? pickMinutes(rng, minStart, maxStart, 5) : defaultStartMin;
  if (!varyStartEnd && span > 0 && defaultSpan > 0) {
    const offset = clamp(Math.round(defaultSpan / 4), 0, 60);
    const jittered = defaultStartMin + Math.round((rng() - 0.5) * offset);
    startMin = clamp(jittered, minStart, maxStart);
  }
  let endMin = startMin + span;
  const latestEnd = 22 * 60;
  if (endMin > latestEnd) {
    endMin = latestEnd;
    startMin = Math.max(minStart, endMin - span);
  }
  if (startMin < 6 * 60) {
    startMin = 6 * 60;
    endMin = startMin + span;
  }
  const breaks = breakRange ? planBreaks(rng, startMin, endMin, totalBreak) : defaultBreaks;
  return { start: minutesToTime(startMin), end: minutesToTime(endMin), breaks };
};

const applyNotesPool = (days: z.infer<typeof DayRow>[], pool: string[]) => {
  if (!pool.length) return days;
  return days.map((day, index) => {
    if (!day.start || !day.end) return day;
    if ((day.note ?? '').trim() === '休み') return day;
    const existing = (day.note ?? '').trim();
    if (existing) {
      if (/\d{1,2}:\d{2}/.test(existing)) {
        return { ...day, note: existing };
      }
      const normalized = normalizeNoteToPool(existing, pool);
      return { ...day, note: normalized };
    }
    const primary = pool[index % pool.length];
    const workMinutes = calcWorkMinutes(day);
    const note =
      workMinutes >= 360 && pool.length > 1
        ? `${primary} / ${pool[(index + 1) % pool.length]}`
        : primary;
    return { ...day, note };
  });
};

const enforceMustWork = (days: z.infer<typeof DayRow>[], mustWorkDates: Set<string>) => {
  if (!mustWorkDates.size) return days;
  return days.map((day) => {
    if (!mustWorkDates.has(day.date)) return day;
    if (day.start && day.end) return day;
    return {
      ...day,
      start: '10:00',
      end: '19:00',
      breaks: [{ start: '12:30', end: '13:30' }],
      note: day.note === '休み' ? '' : day.note ?? '',
    };
  });
};

const capTotalHours = (
  days: z.infer<typeof DayRow>[],
  maxHours: number | undefined,
  fixed: AiFixed[],
  mustWorkDates: Set<string>
) => {
  if (!maxHours || maxHours <= 0) return days;
  const fixedDates = new Set(
    fixed.filter((item) => item.lockTimes || item.holiday).map((item) => item.date)
  );
  let total = days.reduce((sum, day) => sum + calcWorkMinutes(day), 0);
  const limit = maxHours * 60;
  if (total <= limit) return days;

  const adjusted = [...days].sort((a, b) => (a.date < b.date ? 1 : -1));
  let remaining = total - limit;

  for (let i = 0; i < adjusted.length && remaining > 0; i += 1) {
    const day = adjusted[i];
    if (!day.start || !day.end) continue;
    if (fixedDates.has(day.date)) continue;
    const workMinutes = calcWorkMinutes(day);
    const minWork = mustWorkDates.has(day.date) ? 60 : 0;
    const reducible = Math.max(0, workMinutes - minWork);
    if (reducible <= 0) continue;
    const reduceBy = Math.min(remaining, reducible);
    const nextWork = workMinutes - reduceBy;
    adjusted[i] = nextWork === 0 ? { ...day, start: '', end: '', breaks: [] } : setWorkMinutes(day, nextWork);
    remaining -= reduceBy;
  }

  const restored = adjusted
    .slice()
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  return restored;
};

const buildLlmMessages = (payload: {
  year: number;
  month: number;
  dates: string[];
  fixed: AiFixed[];
  memo?: string;
  historySummary: ReturnType<typeof summarizeHistory>;
  samples: Array<{ date: string; start: string; end: string; breaks: z.infer<typeof Break>[]; note?: string }>;
  mode: 'full' | 'holiday' | 'notes';
}) => {
  const modeHint =
    payload.mode === 'holiday'
      ? 'Only decide which dates are working days. For working days, set start/end to "09:00"/"18:00" and breaks to a single 12:00-13:00. Use note "".'
      : payload.mode === 'notes'
        ? 'Only fill note fields based on memo/history. Keep start/end/breaks empty.'
        : 'Fill all fields realistically.';

  const system = [
    'You are a scheduling assistant that fills Japanese daily work logs for invoices.',
    'Return JSON only. No markdown, no comments.',
    'Schema: {"days":[{"date":"YYYY-MM-DD","start":"HH:MM","end":"HH:MM","breaks":[{"start":"HH:MM","end":"HH:MM"}],"note":""}]}.',
    'Rules:',
    '- Output must include the same dates as input, in the same YYYY-MM-DD format.',
    '- Use 24h time, empty string for missing start/end.',
    '- breaks is an array (can be empty).',
    '- Respect fixed entries: if lockTimes/lockBreaks/lockNote is true, keep those values exactly.',
    '- If holiday is true, keep it as non-working (start/end empty, breaks empty, note "休み" unless fixed note provided).',
    '- Do not use placeholders like "...", "etc", or omit dates.',
    `Mode: ${payload.mode}. ${modeHint}`,
  ].join('\n');
  const user = JSON.stringify(payload, null, 2);
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
};

const buildPlanMessages = (payload: {
  year: number;
  month: number;
  memo?: string;
  historySummary: ReturnType<typeof summarizeHistory>;
  notesPoolHint: string[];
  mustWorkDates: string[];
  fixed: AiFixed[];
}) => {
  const system = [
    'You design a monthly work schedule plan for Japanese invoices.',
    'Return JSON only. No markdown, no comments.',
    'Schema:',
    '{"workWeekdays":["Mon","Tue","Wed","Thu","Fri"],"workStart":"HH:MM","workEnd":"HH:MM","breaks":[{"start":"HH:MM","end":"HH:MM"}],"holidayDates":["YYYY-MM-DD"],"notesPool":["設計","実装","会議","資料作成"]}',
    'Rules:',
    '- Keep it short and realistic.',
    '- Only include actual dates in holidayDates (no "...", no ranges).',
    '- Respect memo constraints, mustWorkDates, and fixed meetings.',
  ].join('\n');
  const user = JSON.stringify(payload, null, 2);
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
};

const buildDayMessages = (payload: {
  date: string;
  weekday: string;
  memo?: string;
  fixed?: AiFixed;
  mustWork: boolean;
  remainingMinutes?: number | null;
  remainingDays: number;
  defaultStart: string;
  defaultEnd: string;
  defaultBreaks: z.infer<typeof Break>[];
  notesPool: string[];
}) => {
  const system = [
    'You fill a single daily work log for Japanese invoices.',
    'Return JSON only. No markdown, no comments.',
    'Schema: {"days":[{"date":"YYYY-MM-DD","start":"HH:MM","end":"HH:MM","breaks":[{"start":"HH:MM","end":"HH:MM"}],"note":""}]}.',
    'Rules:',
    '- Output exactly one day with the same date.',
    '- Use 24h time, empty string for missing start/end.',
    '- breaks is an array (can be empty).',
    '- Do not use placeholders like "...", "etc".',
    '- If fixed.lockTimes is true, keep start/end as provided.',
    '- If fixed.holiday is true, return start/end empty and note "休み".',
    '- If mustWork is true, start/end must not be empty.',
  ].join('\n');
  const user = JSON.stringify(payload, null, 2);
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
};

const requestPlan = async (
  payload: AiDailyRequest,
  mustWorkDates: Set<string>,
  notesPool: string[],
  combinedFixed: AiFixed[]
) => {
  const historyLimit = payload.historyLimit ?? 6;
  const summaries = await listInvoices();
  const recent = summaries.slice(0, historyLimit);
  const records = await Promise.all(recent.map((item) => loadInvoice(item.id)));
  const history = records
    .filter((rec): rec is NonNullable<typeof rec> => Boolean(rec))
    .map((rec) => ({ year: rec.year, month: rec.month, days: rec.days }));
  const historySummary = summarizeHistory(history);
  const messages = buildPlanMessages({
    year: payload.year,
    month: payload.month,
    memo: payload.memo?.slice(0, 800),
    historySummary,
    notesPoolHint: notesPool,
    mustWorkDates: Array.from(mustWorkDates),
    fixed: combinedFixed,
  });

  const content = await sendLlmRequest(messages, AiPlanJsonSchema, 600);
  const parsedJson = extractJson(content);
  const parsed = AiPlanSchema.safeParse(parsedJson);
  if (!parsed.success) {
    throw new Error('llm_bad_response');
  }
  return parsed.data;
};

const requestDay = async (payload: {
  date: string;
  weekday: string;
  memo?: string;
  fixed?: AiFixed;
  mustWork: boolean;
  remainingMinutes?: number | null;
  remainingDays: number;
  defaultStart: string;
  defaultEnd: string;
  defaultBreaks: z.infer<typeof Break>[];
  notesPool: string[];
}) => {
  const messages = buildDayMessages(payload);
  const content = await sendLlmRequest(messages, AiDailyJsonSchema, 180);
  const parsedJson = extractJson(content);
  const parsed = z.object({ days: z.array(DayRow) }).safeParse(parsedJson);
  if (!parsed.success) throw new Error('llm_bad_response');
  const day = parsed.data.days[0];
  if (!day || day.date !== payload.date) throw new Error('llm_bad_response');
  return day;
};

const generateDayByDay = async (
  payload: AiDailyRequest,
  mustWorkDates: Set<string>,
  combinedFixed: AiFixed[],
  notesPool: string[],
  maxHours: number | undefined,
  memoConstraints: ReturnType<typeof parseMemoConstraints>,
  memoRangeDates: Set<string>,
  meetingDates: Set<string>
) => {
  const historyLimit = payload.historyLimit ?? 6;
  const summaries = await listInvoices();
  const recent = summaries.slice(0, historyLimit);
  const records = await Promise.all(recent.map((item) => loadInvoice(item.id)));
  const history = records
    .filter((rec): rec is NonNullable<typeof rec> => Boolean(rec))
    .map((rec) => ({ year: rec.year, month: rec.month, days: rec.days }));
  const historySummary = summarizeHistory(history);
  const defaultStart = historySummary.overall.avgStart || '10:00';
  const defaultEnd = historySummary.overall.avgEnd || '19:00';
  const defaultBreaks = historySummary.overall.avgBreakCount ? [{ start: '12:30', end: '13:30' }] : [];
  const defaultWorkMinutes = calcWorkMinutes({
    date: '',
    start: defaultStart,
    end: defaultEnd,
    breaks: defaultBreaks,
    note: '',
  });
  const typicalWorkdays = memoConstraints.mainDaysWeekdayOnly
    ? new Set(['Mon', 'Tue', 'Wed', 'Thu', 'Fri'])
    : new Set(
        historySummary.byWeekday
          .filter((item) => (item.workRate ?? 0) >= 0.2)
          .map((item) => item.weekday)
      );

  const fixedMap = new Map(combinedFixed.map((item) => [item.date, item]));
  const hardFixedDates = new Set(
    combinedFixed.filter((item) => item.lockTimes || item.holiday).map((item) => item.date)
  );
  const plannedFixed: AiFixed[] = [];
  const output: z.infer<typeof DayRow>[] = [];
  let remainingMinutes = maxHours ? maxHours * 60 : null;
  const effectiveMustWork = new Set<string>(mustWorkDates);

  const plannedTargets = new Map<string, number>();
  const rangeWorkMinutes =
    memoConstraints.dailyWorkHours != null ? Math.round(memoConstraints.dailyWorkHours * 60) : null;
  if (rangeWorkMinutes != null && memoRangeDates.size) {
    for (const date of memoRangeDates) {
      plannedTargets.set(date, rangeWorkMinutes);
      effectiveMustWork.add(date);
      hardFixedDates.add(date);
    }
  }

  if (memoConstraints.mainHoursRange) {
    const minMain = Math.round(memoConstraints.mainHoursRange.min * 60);
    const maxMain = Math.round(memoConstraints.mainHoursRange.max * 60);
    let remainingBudget =
      remainingMinutes != null ? remainingMinutes - (rangeWorkMinutes ?? 0) * memoRangeDates.size : null;
    if (remainingBudget != null) remainingBudget = Math.max(0, remainingBudget);

    const forcedMainDates = Array.from(meetingDates).filter((date) => !memoRangeDates.has(date));
    const candidateMainDates = payload.days
      .map((day) => day.date)
      .filter((date) => {
        if (memoRangeDates.has(date)) return false;
        if (forcedMainDates.includes(date)) return false;
        if (memoConstraints.mainDaysWeekdayOnly) {
          const weekday = weekdayName(date);
          if (weekday === 'Sat' || weekday === 'Sun') return false;
        }
        return true;
      });

    const assignTarget = (date: string) => {
      if (remainingBudget != null && remainingBudget < minMain) return false;
      const rng = mulberry32(hashSeed(`${date}-main`));
      const maxAllowed = remainingBudget != null ? Math.min(maxMain, remainingBudget) : maxMain;
      const target = pickMinutes(rng, minMain, maxAllowed, 5);
      plannedTargets.set(date, target);
      effectiveMustWork.add(date);
      if (remainingBudget != null) remainingBudget -= target;
      return true;
    };

    for (const date of forcedMainDates) {
      assignTarget(date);
    }

    for (const date of candidateMainDates) {
      if (!assignTarget(date)) break;
    }
  }

  const memo = normalizeMemo(payload.memo);
  const extractMeetingForDate = (date: string) => {
    if (!memo) return null;
    const day = Number(date.split('-')[2]);
    if (Number.isNaN(day)) return null;
    const regex = new RegExp(
      `(?:^|[^\\d])${day}日[^\\d]*(\\d{1,2})(?:[:：](\\d{2}))?時?\\s*[〜~\\-–—]\\s*(\\d{1,2})(?:[:：](\\d{2}))?時?(?:まで)?\\s*([^\\n、。]*)`
    );
    const match = memo.match(regex);
    if (!match) return null;
    const startHour = Number(match[1]);
    const startMin = match[2] ? Number(match[2]) : 0;
    const endHour = Number(match[3]);
    const endMin = match[4] ? Number(match[4]) : 0;
    if ([startHour, startMin, endHour, endMin].some((v) => Number.isNaN(v))) return null;
    const timeLabel = `${pad2(startHour)}:${pad2(startMin)}-${pad2(endHour)}:${pad2(endMin)}`;
    const noteRaw = (match[5] ?? '').replace(/[。．\\.]/g, '').trim();
    const normalizedNote = normalizeNoteToPool(noteRaw, ['会議']);
    const note = normalizedNote ? `${normalizedNote} ${timeLabel}` : `会議 ${timeLabel}`;
    return { date, breaks: [], note, lockNote: true } as AiFixed;
  };

  for (let i = 0; i < payload.days.length; i += 1) {
    const day = payload.days[i];
    let fixed = fixedMap.get(day.date);
    if (!fixed) {
      const fallback = extractMeetingForDate(day.date);
      if (fallback) {
        fixed = fallback;
        fixedMap.set(day.date, fallback);
      }
    }
    let mustWork = effectiveMustWork.has(day.date);
    const weekday = weekdayName(day.date);
    const isRangeWork = memoRangeDates.has(day.date) && memoConstraints.dailyWorkHours != null;
    const allowMain = !memoConstraints.mainDaysWeekdayOnly || (weekday !== 'Sat' && weekday !== 'Sun');
    const shouldPlanMain =
      memoConstraints.mainHoursRange &&
      !isRangeWork &&
      allowMain &&
      plannedTargets.has(day.date);
    const forceHoliday =
      memoConstraints.mainDaysWeekdayOnly &&
      !isRangeWork &&
      !mustWork &&
      (weekday === 'Sat' || weekday === 'Sun');
    if (forceHoliday) {
      const holidayFixed: AiFixed = {
        date: day.date,
        holiday: true,
        lockTimes: true,
        lockBreaks: true,
        lockNote: true,
        note: '休み',
      };
      const mergedHoliday = mergeFixed(fixed ? [fixed] : [], [holidayFixed])[0] ?? holidayFixed;
      fixed = mergedHoliday;
      fixedMap.set(day.date, mergedHoliday);
    }
    const targetWorkMinutes = plannedTargets.get(day.date) ?? (mustWork ? defaultWorkMinutes : null);
    if (targetWorkMinutes != null) {
      const planned = planDayTimes({
        date: day.date,
        targetWorkMinutes: targetWorkMinutes ?? defaultWorkMinutes,
        breakRange: memoConstraints.breakHoursRange,
        varyStartEnd: memoConstraints.varyStartEnd,
        defaultStart,
        defaultEnd,
        defaultBreaks,
      });
      const nextFixed: AiFixed = {
        date: day.date,
        start: planned.start,
        end: planned.end,
        breaks: planned.breaks,
        lockTimes: true,
        lockBreaks: true,
      };
      plannedFixed.push(nextFixed);
      if (isRangeWork) hardFixedDates.add(day.date);
      const merged = mergeFixed(fixed ? [fixed] : [], [nextFixed])[0] ?? nextFixed;
      fixed = merged;
      fixedMap.set(day.date, merged);
      mustWork = true;
    }
    const remainingDays = payload.days.length - i;
    const remainingForPrompt =
      remainingMinutes == null ? null : Math.max(0, Math.round(remainingMinutes));
    let generated = day;

    try {
      await appendLlmLog({
        type: 'llm_day_request',
        date: day.date,
        weekday: weekdayName(day.date),
        mustWork,
        remainingMinutes: remainingForPrompt,
      });
      generated = await requestDay({
        date: day.date,
        weekday: weekdayName(day.date),
        memo: memo ? memo.slice(0, 500) : undefined,
        fixed,
        mustWork,
        remainingMinutes: remainingForPrompt,
        remainingDays,
        defaultStart,
        defaultEnd,
        defaultBreaks,
        notesPool,
      });
      await appendLlmLog({ type: 'llm_day_result', date: day.date, day: generated });
    } catch {
      await appendLlmLog({ type: 'llm_day_fallback', date: day.date });
      generated = {
        ...day,
        start: mustWork ? defaultStart : '',
        end: mustWork ? defaultEnd : '',
        breaks: mustWork ? defaultBreaks : [],
        note: mustWork ? (day.note ?? '') : '休み',
      };
    }

    const fixedForDay = fixed ? mergeFixed(combinedFixed, [fixed]) : combinedFixed;
    let merged = applyFixedDays([generated], fixedForDay, [day])[0];
    merged = enforceMustWork([merged], effectiveMustWork)[0];
    output.push(merged);

    if (remainingMinutes != null) {
      remainingMinutes -= calcWorkMinutes(merged);
    }
  }

  let final = output;
  const capFixed = mergeFixed(
    combinedFixed,
    plannedFixed.filter((item) => hardFixedDates.has(item.date))
  );
  final = capTotalHours(final, maxHours, capFixed, effectiveMustWork);
  final = applyNotesPool(final, notesPool);
  final = enforceMustWork(final, effectiveMustWork);
  return final;
};

const estimateMaxTokens = (count: number, mode: 'full' | 'holiday' | 'notes') => {
  const perDay = mode === 'notes' ? 18 : mode === 'holiday' ? 28 : 55;
  return Math.min(1200, 200 + count * perDay);
};

const sendLlmRequest = async (
  messages: Array<{ role: string; content: string }>,
  schema: typeof AiDailyJsonSchema | typeof AiPlanJsonSchema,
  maxTokens: number
) => {
  await appendLlmLog({
    type: 'llm_request',
    model: LLM_MODEL,
    maxTokens,
    schema: schema.name,
    messages: messages.map((message) => ({
      role: message.role,
      content: truncateLog(message.content),
    })),
  });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), LLM_TIMEOUT_MS);
  const endpoint = normalizeLlmUrl(LLM_BASE_URL);
  try {
    const body = {
      model: LLM_MODEL,
      messages,
      temperature: 0.2,
      max_tokens: maxTokens,
      stream: false,
      response_format: { type: 'json_schema', json_schema: schema },
    };

    let res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errorText = await res.text();
      if (res.status === 400 && errorText.includes('response_format')) {
        res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...body, response_format: { type: 'text' } }),
          signal: controller.signal,
        });
      } else {
        throw new Error(`llm_failed ${res.status}: ${errorText}`);
      }
    }
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`llm_failed ${res.status}: ${text}`);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string }; text?: string }>;
    };
    const choice = data?.choices?.[0];
    const content = choice?.message?.content ?? choice?.text ?? '';
    if (!content) {
      if (process.env.LLM_DEBUG === '1') {
        console.log('[llm-debug] raw response', JSON.stringify(data).slice(0, 800));
      }
      await appendLlmLog({ type: 'llm_empty', raw: JSON.stringify(data).slice(0, 2000) });
      throw new Error('llm_empty');
    }
    if (process.env.LLM_DEBUG === '1') {
      console.log('[llm-debug] response preview', content.slice(0, 500));
    }
    await appendLlmLog({ type: 'llm_response', content: truncateLog(content) });
    return content;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      await appendLlmLog({ type: 'llm_timeout' });
      throw new Error('llm_timeout');
    }
    await appendLlmLog({ type: 'llm_error', error: error instanceof Error ? error.message : String(error) });
    throw error;
  } finally {
    clearTimeout(timeout);
  }
};

const requestLlm = async (payload: AiDailyRequest, mode: 'full' | 'holiday' | 'notes') => {
  const historyLimit = payload.historyLimit ?? 6;
  const summaries = await listInvoices();
  const recent = summaries.slice(0, historyLimit);
  const records = await Promise.all(recent.map((item) => loadInvoice(item.id)));
  const history = records
    .filter((rec): rec is NonNullable<typeof rec> => Boolean(rec))
    .map((rec) => ({ year: rec.year, month: rec.month, days: rec.days }));

  const historySummary = summarizeHistory(history);
  const samples: Array<{ date: string; start: string; end: string; breaks: z.infer<typeof Break>[]; note?: string }> = [];
  for (const rec of history) {
    for (const day of rec.days) {
      if (!day.start && !(day.note ?? '').trim()) continue;
      samples.push({
        date: day.date,
        start: day.start,
        end: day.end,
        breaks: day.breaks ?? [],
        note: day.note ?? '',
      });
      if (samples.length >= 8) break;
    }
    if (samples.length >= 8) break;
  }

  const messages = buildLlmMessages({
    year: payload.year,
    month: payload.month,
    dates: payload.days.map((day) => day.date),
    fixed: payload.fixed,
    memo: payload.memo?.slice(0, 800),
    historySummary,
    samples,
    mode,
  });

  return sendLlmRequest(messages, AiDailyJsonSchema, estimateMaxTokens(payload.days.length, mode));
};

const chunkDays = <T>(items: T[], size: number) => {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
};

const filterFixed = (fixed: AiFixed[], dates: Set<string>) =>
  fixed.filter((item) => dates.has(item.date));

const generateMode = async (payload: AiDailyRequest, mode: 'full' | 'holiday' | 'notes') => {
  const chunks = chunkDays(payload.days, 7);
  const collected: z.infer<typeof DayRow>[] = [];
  for (const chunk of chunks) {
    const dateSet = new Set(chunk.map((day) => day.date));
    const chunkPayload: AiDailyRequest = {
      ...payload,
      days: chunk,
      fixed: filterFixed(payload.fixed, dateSet),
      mode,
    };
    const content = await requestLlm(chunkPayload, mode);
    let parsedJson: unknown;
    try {
      parsedJson = extractJson(content);
    } catch (error) {
      if (process.env.LLM_DEBUG === '1') {
        console.log('[llm-debug] parse-failed', content.slice(0, 800));
      }
      await appendLlmLog({ type: 'llm_parse_failed', mode, content: truncateLog(content) });
      throw error;
    }
    const output = z.object({ days: z.array(DayRow) }).safeParse(parsedJson);
    if (!output.success) {
      throw new Error('llm_bad_response');
    }
    collected.push(...output.data.days);
  }
  return normalizeDays(payload.days, collected);
};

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

app.post('/api/ai/daily', async (req, res) => {
  const parsed = AiDailyRequest.safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ error: 'bad_request', issues: parsed.error.issues });
  const payload = parsed.data;
  try {
    await appendLlmLog({
      type: 'ai_daily_request',
      mode: payload.mode ?? 'day',
      year: payload.year,
      month: payload.month,
      days: payload.days.length,
      fixed: payload.fixed.length,
      memoLength: payload.memo?.length ?? 0,
      notesPool: payload.notesPool?.length ?? 0,
      maxHours: payload.maxHours ?? null,
    });
    const mode = payload.mode ?? 'day';
    const days = payload.days;
    const memoConstraints = parseMemoConstraints(payload.memo, payload.year, payload.month);
    const notesPool = (payload.notesPool && payload.notesPool.length
      ? payload.notesPool
      : memoConstraints.notesPool) ?? [];
    const maxHours = payload.maxHours ?? memoConstraints.maxHours;
    const maxHoursStrict =
      memoConstraints.maxHoursStrict &&
      (payload.maxHours == null || payload.maxHours === memoConstraints.maxHours);
    const effectiveMaxHours =
      maxHoursStrict && typeof maxHours === 'number' ? Math.max(0, maxHours - 1 / 60) : maxHours;
    const memoRangeDates = extractMustWorkRanges(payload.memo, payload.year, payload.month);
    const memoMeetingFixed = extractMeetingFixed(payload.memo, payload.year, payload.month);
    const meetingDates = new Set(memoMeetingFixed.map((item) => item.date));
    const combinedFixed = mergeFixed(payload.fixed, mergeFixed(memoConstraints.fixed, memoMeetingFixed));
    const mustWorkDates = new Set<string>(memoConstraints.mustWorkDates);
    for (const date of memoRangeDates) mustWorkDates.add(date);
    for (const meeting of memoMeetingFixed) mustWorkDates.add(meeting.date);
    for (const fixed of combinedFixed) {
      if (fixed.holiday) {
        mustWorkDates.delete(fixed.date);
        continue;
      }
      mustWorkDates.add(fixed.date);
    }
    await appendLlmLog({
      type: 'ai_daily_constraints',
      mustWorkCount: mustWorkDates.size,
      mustWorkSample: Array.from(mustWorkDates).slice(0, 12),
      fixedCount: combinedFixed.length,
      maxHours: maxHours ?? null,
      maxHoursStrict,
      dailyWorkHours: memoConstraints.dailyWorkHours ?? null,
      mainHoursRange: memoConstraints.mainHoursRange ?? null,
      breakHoursRange: memoConstraints.breakHoursRange ?? null,
      mainDaysWeekdayOnly: memoConstraints.mainDaysWeekdayOnly,
      memoRangeCount: memoRangeDates.size,
    });

    if (mode === 'day') {
      const generated = await generateDayByDay(
        payload,
        mustWorkDates,
        combinedFixed,
        notesPool,
        effectiveMaxHours,
        memoConstraints,
        memoRangeDates,
        meetingDates
      );
      res.json({ days: generated, mode: 'day' });
      return;
    }

    if (mode === 'plan') {
      let plan: z.infer<typeof AiPlanSchema>;
      try {
        plan = await requestPlan(payload, mustWorkDates, notesPool, combinedFixed);
      } catch {
        plan = {
          workWeekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
          workStart: '10:00',
          workEnd: '19:00',
          breaks: [{ start: '12:30', end: '13:30' }],
          holidayDates: [],
          notesPool: [],
        };
      }
      let generated: z.infer<typeof DayRow>[] = applyPlan(days, plan);
      generated = applyFixedDays(generated, combinedFixed, days);
      generated = enforceMustWork(generated, mustWorkDates);
      generated = capTotalHours(generated, effectiveMaxHours, combinedFixed, mustWorkDates);
      const finalNotesPool = notesPool.length ? notesPool : plan.notesPool;
      generated = applyNotesPool(generated, finalNotesPool);
      res.json({ days: generated, mode: 'plan' });
      return;
    }

    if (mode === 'holiday') {
      const normalized = await generateMode(payload, 'holiday');
      let merged = applyFixedDays(normalized, combinedFixed, days);
      merged = enforceMustWork(merged, mustWorkDates);
      merged = capTotalHours(merged, effectiveMaxHours, combinedFixed, mustWorkDates);
      merged = applyNotesPool(merged, notesPool);
      res.json({ days: merged });
      return;
    }

    if (mode === 'notes') {
      const normalized = await generateMode(payload, 'notes');
      let merged = applyFixedDays(normalized, combinedFixed, days);
      merged = enforceMustWork(merged, mustWorkDates);
      merged = capTotalHours(merged, effectiveMaxHours, combinedFixed, mustWorkDates);
      merged = applyNotesPool(merged, notesPool);
      res.json({ days: merged });
      return;
    }

    try {
      const normalized = await generateMode(payload, 'full');
      let merged = applyFixedDays(normalized, combinedFixed, days);
      merged = enforceMustWork(merged, mustWorkDates);
      merged = capTotalHours(merged, effectiveMaxHours, combinedFixed, mustWorkDates);
      merged = applyNotesPool(merged, notesPool);
      res.json({ days: merged });
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message === 'llm_response_not_json' || message === 'llm_bad_response') {
        const holidayNormalized = await generateMode(payload, 'holiday');
        const notesNormalized = await generateMode(payload, 'notes');
        const merged = holidayNormalized.map((day) => {
          const note = notesNormalized.find((d) => d.date === day.date)?.note ?? day.note ?? '';
          return { ...day, note };
        });
        let final = applyFixedDays(merged, combinedFixed, days);
        final = enforceMustWork(final, mustWorkDates);
        final = capTotalHours(final, effectiveMaxHours, combinedFixed, mustWorkDates);
        final = applyNotesPool(final, notesPool);
        res.json({ days: final, mode: 'fallback' });
        return;
      }
      throw error;
    }
  } catch (error) {
    console.error(error);
    const message = error instanceof Error ? error.message : '';
    if (message === 'llm_timeout') {
      res.status(504).json({ error: 'llm_timeout' });
      return;
    }
    if (message.startsWith('llm_failed 400')) {
      res.status(502).json({ error: 'llm_context_too_long' });
      return;
    }
    res.status(502).json({ error: 'llm_failed' });
  }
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
