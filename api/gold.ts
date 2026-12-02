import { fetchAllTimePaginatedKlines, type OhlcBar } from './_historyEngine.js';

interface ServerlessReq {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
  url?: string;
}

interface ServerlessRes {
  setHeader: (name: string, value: string) => void;
  status: (code: number) => ServerlessRes;
  json: (body: unknown) => void;
  end: (body?: string) => void;
}

interface SpotIntervalSpec {
  sec: number;
  defaultRange: string;
  tdInterval: string;
  fhResolution: string;
  fhLookbackSec: number;
}

const INTERVAL_SPEC: Record<string, SpotIntervalSpec> = {
  '1m': { sec: 60, defaultRange: '5d', tdInterval: '1min', fhResolution: '1', fhLookbackSec: 2 * 86400 },
  '5m': { sec: 300, defaultRange: '5d', tdInterval: '5min', fhResolution: '5', fhLookbackSec: 5 * 86400 },
  '15m': { sec: 900, defaultRange: '1mo', tdInterval: '15min', fhResolution: '15', fhLookbackSec: 12 * 86400 },
  '30m': { sec: 1800, defaultRange: '1mo', tdInterval: '30min', fhResolution: '30', fhLookbackSec: 24 * 86400 },
  '60m': { sec: 3600, defaultRange: '3mo', tdInterval: '1h', fhResolution: '60', fhLookbackSec: 45 * 86400 },
  '1h': { sec: 3600, defaultRange: '3mo', tdInterval: '1h', fhResolution: '60', fhLookbackSec: 45 * 86400 },
  '4h': { sec: 14400, defaultRange: '6mo', tdInterval: '4h', fhResolution: '60', fhLookbackSec: 160 * 86400 },
  '1d': { sec: 86400, defaultRange: 'max', tdInterval: '1day', fhResolution: 'D', fhLookbackSec: 750 * 86400 },
  '1w': { sec: 604800, defaultRange: 'max', tdInterval: '1week', fhResolution: 'W', fhLookbackSec: 3650 * 86400 },
};

const ALLOWED_RANGES = new Set(['1d', '5d', '1mo', '3mo', '6mo', '1y', '2y', '5y', 'max']);

async function fetchJsonWithTimeout<T>(url: string, ms = 4500, init?: RequestInit): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

function parseUtcTimestampSec(raw: string | number | undefined): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 1e12 ? Math.floor(raw / 1000) : Math.floor(raw);
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    const num = Number(trimmed);
    return num > 1e12 ? Math.floor(num / 1000) : Math.floor(num);
  }
  const isoUtc = trimmed.includes('T')
    ? trimmed.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(trimmed)
      ? trimmed
      : `${trimmed}Z`
    : trimmed.includes(' ')
      ? `${trimmed.replace(' ', 'T')}Z`
      : `${trimmed}T00:00:00Z`;
  const ms = Date.parse(isoUtc);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

function normalizeAndAggregateUtcBars(rawBars: OhlcBar[], intervalSec: number): OhlcBar[] {
  const sortedRaw = rawBars
    .filter(
      (b) =>
        Number.isFinite(b.time) &&
        b.time > 0 &&
        Number.isFinite(b.open) &&
        Number.isFinite(b.high) &&
        Number.isFinite(b.low) &&
        Number.isFinite(b.close) &&
        b.open > 0 &&
        b.high > 0 &&
        b.low > 0 &&
        b.close > 0
    )
    .sort((a, b) => a.time - b.time);

  const byBucket = new Map<number, OhlcBar>();
  for (const bar of sortedRaw) {
    const bucketTime = Math.floor(bar.time / intervalSec) * intervalSec;
    const clampedHigh = Math.max(bar.high, bar.open, bar.close);
    const clampedLow = Math.min(bar.low, bar.open, bar.close);
    const existing = byBucket.get(bucketTime);
    if (!existing) {
      byBucket.set(bucketTime, {
        time: bucketTime,
        open: Number(bar.open.toFixed(2)),
        high: Number(clampedHigh.toFixed(2)),
        low: Number(clampedLow.toFixed(2)),
        close: Number(bar.close.toFixed(2)),
        ...(typeof bar.volume === 'number' && Number.isFinite(bar.volume)
          ? { volume: Number(bar.volume.toFixed(2)) }
          : {}),
      });
    } else {
      existing.high = Number(Math.max(existing.high, clampedHigh).toFixed(2));
      existing.low = Number(Math.min(existing.low, clampedLow).toFixed(2));
      existing.close = Number(bar.close.toFixed(2));
      if (typeof bar.volume === 'number' && Number.isFinite(bar.volume)) {
        existing.volume = Number(((existing.volume ?? 0) + bar.volume).toFixed(2));
      }
    }
  }

  return Array.from(byBucket.values()).sort((a, b) => a.time - b.time);
}

async function fetchTwelveDataXauUsd(
  spec: SpotIntervalSpec,
  apiKey: string
): Promise<{ source: string; candles: OhlcBar[] } | null> {
  const url = `https://api.twelvedata.com/time_series?symbol=XAU/USD&interval=${encodeURIComponent(
    spec.tdInterval
  )}&outputsize=500&timezone=UTC&apikey=${encodeURIComponent(apiKey)}`;

  const data = await fetchJsonWithTimeout<{
    status?: string;
    values?: Array<{ datetime?: string; open?: string; high?: string; low?: string; close?: string }>;
  }>(url, 4800);

  if (data?.status === 'error' || !Array.isArray(data?.values) || data.values.length < 10) return null;

  const rawBars: OhlcBar[] = [];
  for (const row of data.values) {
    const t = parseUtcTimestampSec(row.datetime);
    const open = Number(row.open);
    const high = Number(row.high);
    const low = Number(row.low);
    const close = Number(row.close);
    if (t !== null && [open, high, low, close].every(Number.isFinite)) {
      rawBars.push({ time: t, open, high, low, close });
    }
  }
  const candles = normalizeAndAggregateUtcBars(rawBars, spec.sec);
  return candles.length >= 10 ? { source: 'twelvedata-xauusd', candles } : null;
}

async function fetchFinnhubOandaXauUsd(
  spec: SpotIntervalSpec,
  apiKey: string
): Promise<{ source: string; candles: OhlcBar[] } | null> {
  const toSec = Math.floor(Date.now() / 1000);
  const fromSec = toSec - spec.fhLookbackSec;
  const url = `https://finnhub.io/api/v1/forex/candle?symbol=${encodeURIComponent(
    'OANDA:XAU_USD'
  )}&resolution=${encodeURIComponent(spec.fhResolution)}&from=${fromSec}&to=${toSec}&token=${encodeURIComponent(apiKey)}`;

  const data = await fetchJsonWithTimeout<{
    s?: string;
    t?: number[];
    o?: number[];
    h?: number[];
    l?: number[];
    c?: number[];
  }>(url, 4800);

  if (data?.s !== 'ok' || !Array.isArray(data.t) || data.t.length < 10) return null;

  const rawBars: OhlcBar[] = [];
  for (let i = 0; i < data.t.length; i += 1) {
    const t = data.t[i];
    const open = data.o?.[i];
    const high = data.h?.[i];
    const low = data.l?.[i];
    const close = data.c?.[i];
    if (typeof t === 'number' && typeof open === 'number' && typeof high === 'number' && typeof low === 'number' && typeof close === 'number') {
      rawBars.push({ time: t, open, high, low, close });
    }
  }
  const candles = normalizeAndAggregateUtcBars(rawBars, spec.sec);
  return candles.length >= 10 ? { source: 'finnhub-oanda-xauusd', candles } : null;
}

export default async function handler(req: ServerlessReq, res: ServerlessRes) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  let rawIv = '15m';
  let rawRange = '';
  let rawBefore = typeof req.query?.before === 'string' ? Number(req.query.before) : undefined;
  let rawLimit = typeof req.query?.limit === 'string' ? Number(req.query.limit) : undefined;
  if (typeof req.query?.interval === 'string') rawIv = req.query.interval.trim().toLowerCase();
  if (typeof req.query?.range === 'string') rawRange = req.query.range.trim().toLowerCase();

  if (req.url) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      const ivParam = parsed.searchParams.get('interval');
      const rangeParam = parsed.searchParams.get('range');
      const beforeParam = parsed.searchParams.get('before');
      const limitParam = parsed.searchParams.get('limit');
      if (ivParam && !req.query?.interval) rawIv = ivParam.trim().toLowerCase();
      if (rangeParam && !req.query?.range) rawRange = rangeParam.trim().toLowerCase();
      if (beforeParam && !req.query?.before) rawBefore = Number(beforeParam);
      if (limitParam && !req.query?.limit) rawLimit = Number(limitParam);
    } catch {
      // keep defaults
    }
  }

  const normalizedIv = rawIv === '60m' ? '1h' : rawIv;
  const spec = INTERVAL_SPEC[normalizedIv];
  if (!spec) {
    res.status(400).json({ error: 'Invalid interval. Supported: 1m, 5m, 15m, 30m, 60m, 1h, 4h, 1d, 1w.' });
    return;
  }

  const range = ALLOWED_RANGES.has(rawRange) ? rawRange : spec.defaultRange;
  const before = rawBefore && Number.isFinite(rawBefore) && rawBefore > 0 ? Math.floor(rawBefore) : undefined;
  const limit = rawLimit && Number.isFinite(rawLimit) && rawLimit > 0 ? Math.floor(rawLimit) : 360;

  if (!before && normalizedIv !== '1d' && normalizedIv !== '1w') {
    const tdRaw = process.env.TWELVEDATA_API_KEY?.trim();
    const fhRaw = process.env.FINNHUB_API_KEY?.trim();
    const tdKey = tdRaw && tdRaw !== 'YOUR_API_KEY_HERE' && tdRaw !== 'MY_API_KEY' ? tdRaw : undefined;
    const fhKey = fhRaw && fhRaw !== 'YOUR_API_KEY_HERE' && fhRaw !== 'MY_API_KEY' ? fhRaw : undefined;
    if (tdKey) {
      const td = await fetchTwelveDataXauUsd(spec, tdKey);
      if (td && td.candles.length > 0) {
        res.status(200).json({
          symbol: 'XAUUSD',
          interval: rawIv,
          range,
          timezone: 'UTC',
          source: td.source,
          spotPrice: td.candles[td.candles.length - 1].close,
          candles: td.candles.slice(-limit),
          hasMore: true,
          inceptionDate: 'Aug 2000',
        });
        return;
      }
    }
    if (fhKey) {
      const fh = await fetchFinnhubOandaXauUsd(spec, fhKey);
      if (fh && fh.candles.length > 0) {
        res.status(200).json({
          symbol: 'XAUUSD',
          interval: rawIv,
          range,
          timezone: 'UTC',
          source: fh.source,
          spotPrice: fh.candles[fh.candles.length - 1].close,
          candles: fh.candles.slice(-limit),
          hasMore: true,
          inceptionDate: 'Aug 2000',
        });
        return;
      }
    }
  }

  const result = await fetchAllTimePaginatedKlines('XAUUSD', normalizedIv, { before, limit });
  if (result.candles.length === 0 && !before) {
    res.status(502).json({ error: 'Unable to fetch live Spot Gold CFD (XAU/USD) candles.' });
    return;
  }

  res.status(200).json({
    symbol: 'XAUUSD',
    interval: rawIv,
    range,
    timezone: 'UTC',
    source: result.source,
    spotPrice: result.candles.length > 0 ? result.candles[result.candles.length - 1].close : undefined,
    candles: result.candles,
    hasMore: result.hasMore,
    inceptionDate: result.inceptionDate ?? 'Aug 2000',
  });
}
