import {
  ALLOWED_KLINE_INTERVALS,
  KLINE_SYMBOL_MAP,
  fetchAllTimePaginatedKlines,
} from './_historyEngine.js';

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

export default async function handler(req: ServerlessReq, res: ServerlessRes) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  let rawSym = typeof req.query?.symbol === 'string' ? req.query.symbol.trim().toUpperCase() : 'XAUUSD';
  let rawIv = typeof req.query?.interval === 'string' ? req.query.interval.trim().toLowerCase() : '15m';
  let rawBefore = typeof req.query?.before === 'string' ? Number(req.query.before) : undefined;
  let rawLimit = typeof req.query?.limit === 'string' ? Number(req.query.limit) : undefined;

  if (req.url) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      const s = parsed.searchParams.get('symbol');
      const iv = parsed.searchParams.get('interval');
      const b = parsed.searchParams.get('before');
      const l = parsed.searchParams.get('limit');
      if (s && !req.query?.symbol) rawSym = s.trim().toUpperCase();
      if (iv && !req.query?.interval) rawIv = iv.trim().toLowerCase();
      if (b && !req.query?.before) rawBefore = Number(b);
      if (l && !req.query?.limit) rawLimit = Number(l);
    } catch {
      // keep query defaults
    }
  }

  const normalizedIv = rawIv === '60m' ? '1h' : rawIv;
  const spec = KLINE_SYMBOL_MAP[rawSym];
  if (!spec || !ALLOWED_KLINE_INTERVALS.has(normalizedIv)) {
    res.status(400).json({ error: 'Invalid symbol or interval.' });
    return;
  }

  const before = rawBefore && Number.isFinite(rawBefore) && rawBefore > 0 ? Math.floor(rawBefore) : undefined;
  const limit = rawLimit && Number.isFinite(rawLimit) && rawLimit > 0 ? Math.floor(rawLimit) : 360;

  try {
    const { source, candles, hasMore, inceptionDate } = await fetchAllTimePaginatedKlines(rawSym, normalizedIv, {
      before,
      limit,
    });
    if (candles.length === 0 && !before) {
      res.status(502).json({ error: `Unable to fetch live candles for ${rawSym}.` });
      return;
    }

    res.status(200).json({
      symbol: rawSym,
      interval: normalizedIv,
      source,
      candles,
      hasMore,
      inceptionDate,
    });
  } catch {
    res.status(502).json({ error: `Unable to fetch candles for ${rawSym}.` });
  }
}
