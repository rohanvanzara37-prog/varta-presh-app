import type { QuantCandle } from './apexQuantEngine';

export interface SmartMoneyZone {
  id: string;
  kind: 'OB_BULL' | 'OB_BEAR' | 'FVG_BULL' | 'FVG_BEAR' | 'HTF_1H_OB_BULL' | 'HTF_1H_OB_BEAR';
  label: string;
  low: number;
  high: number;
  mid: number;
  timeSec: number;
}

export interface EqualLiquidityMagnet {
  id: string;
  side: 'EQH' | 'EQL';
  label: string;
  price: number;
  touches: number;
}

export interface AutoFibGoldenZone {
  direction: 'UP' | 'DOWN';
  swingHigh: number;
  swingLow: number;
  fib618: number;
  fib705: number;
  fib786: number;
}

export interface OrbSessionBox {
  label: string;
  tfLabel: 'ORB 15M' | 'ORB 30M';
  high: number;
  low: number;
  startSec: number;
  endSec: number;
}

export interface ActiveKillzoneInfo {
  name: 'Asia' | 'London' | 'NY Overlap' | 'NY Late';
  labelHi: string;
  isActiveKillzone: boolean;
  toneClass: string;
}

export interface SmartMoneyAutoDrawings {
  pdh: number | null;
  pdl: number | null;
  pdc: number | null;
  pwh: number | null;
  pwl: number | null;
  nyMidnightOpen: number | null;
  orb15m: OrbSessionBox | null;
  orb30m: OrbSessionBox | null;
  killzone: ActiveKillzoneInfo;
  unmitigatedZones: SmartMoneyZone[];
  equalMagnets: EqualLiquidityMagnet[];
  goldenFib: AutoFibGoldenZone | null;
  htf1hZones: SmartMoneyZone[];
}

function getSec(bar: QuantCandle): number {
  const raw = Number((bar as { time?: number }).time ?? 0);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return raw > 10_000_000_000 ? Math.floor(raw / 1000) : Math.floor(raw);
}

function roundTo(v: number, prec: number): number {
  return Number(v.toFixed(prec));
}

export function getActiveKillzoneInfo(nowMs = Date.now()): ActiveKillzoneInfo {
  const hUtc = new Date(nowMs).getUTCHours();
  if (hUtc >= 0 && hUtc < 7) {
    return {
      name: 'Asia',
      labelHi: 'Asia रेंज (00–07 UTC)',
      isActiveKillzone: false,
      toneClass: 'text-amber-700 bg-amber-50 border-amber-200',
    };
  }
  if (hUtc >= 7 && hUtc < 12) {
    return {
      name: 'London',
      labelHi: 'London किलज़ोन (07–12 UTC)',
      isActiveKillzone: true,
      toneClass: 'text-blue-700 bg-blue-50 border-blue-200',
    };
  }
  if (hUtc >= 12 && hUtc < 16) {
    return {
      name: 'NY Overlap',
      labelHi: 'NY Overlap किलज़ोन (12–16 UTC)',
      isActiveKillzone: true,
      toneClass: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    };
  }
  return {
    name: 'NY Late',
    labelHi: 'NY लेट सेशन (16–00 UTC)',
    isActiveKillzone: false,
    toneClass: 'text-slate-600 bg-slate-50 border-slate-200',
  };
}

function computeAtrQuick(bars: QuantCandle[], period = 14): number {
  if (bars.length < 2) return 0;
  const slice = bars.slice(-(period + 1));
  let sum = 0;
  let cnt = 0;
  for (let i = 1; i < slice.length; i += 1) {
    const tr = Math.max(
      slice[i].high - slice[i].low,
      Math.abs(slice[i].high - slice[i - 1].close),
      Math.abs(slice[i].low - slice[i - 1].close)
    );
    sum += tr;
    cnt += 1;
  }
  return cnt > 0 ? sum / cnt : 0;
}

/**
 * Computes self-cleaning Smart Money auto-drawings from real OHLCV candles.
 * Every Order Block, FVG, and Equal High/Low magnet is tested against subsequent
 * completed candle closes and automatically REMOVED when broken/mitigated.
 */
export function computeSmartMoneyAutoDrawings(
  activeBars: QuantCandle[],
  htf1hBars: QuantCandle[],
  prec: number,
  offset = 0
): SmartMoneyAutoDrawings {
  const shift = (p: number) => roundTo(p + offset, prec);
  const killzone = getActiveKillzoneInfo();

  if (!activeBars || activeBars.length < 10) {
    return {
      pdh: null,
      pdl: null,
      pdc: null,
      pwh: null,
      pwl: null,
      nyMidnightOpen: null,
      orb15m: null,
      orb30m: null,
      killzone,
      unmitigatedZones: [],
      equalMagnets: [],
      goldenFib: null,
      htf1hZones: [],
    };
  }

  const refBars = htf1hBars.length >= 24 ? htf1hBars : activeBars;
  const nowDate = new Date();
  const todayStartSec =
    Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate()) / 1000;
  const yesterdayStartSec = todayStartSec - 86_400;
  const weekAgoSec = todayStartSec - 7 * 86_400;

  // PDH / PDL / PDC from yesterday (or prior 24 bars fallback)
  let prevDayBars = refBars.filter((b) => {
    const t = getSec(b);
    return t >= yesterdayStartSec && t < todayStartSec;
  });
  if (prevDayBars.length < 4 && refBars.length >= 20) {
    prevDayBars = refBars.slice(-48, -12);
  }
  const pdh = prevDayBars.length ? shift(Math.max(...prevDayBars.map((b) => b.high))) : null;
  const pdl = prevDayBars.length ? shift(Math.min(...prevDayBars.map((b) => b.low))) : null;
  const pdc = prevDayBars.length ? shift(prevDayBars[prevDayBars.length - 1].close) : null;

  // PWH / PWL from prior 7 days (or all available older bars)
  let prevWeekBars = refBars.filter((b) => {
    const t = getSec(b);
    return t >= weekAgoSec && t < todayStartSec;
  });
  if (prevWeekBars.length < 8) prevWeekBars = refBars;
  const pwh = prevWeekBars.length ? shift(Math.max(...prevWeekBars.map((b) => b.high))) : null;
  const pwl = prevWeekBars.length ? shift(Math.min(...prevWeekBars.map((b) => b.low))) : null;

  // NY Midnight Open (~05:00 UTC winter / first bar of UTC day fallback)
  const todayBars = activeBars.filter((b) => getSec(b) >= todayStartSec);
  const nyOpenBar =
    todayBars.find((b) => new Date(getSec(b) * 1000).getUTCHours() === 5) ?? todayBars[0];
  const nyMidnightOpen = nyOpenBar ? shift(nyOpenBar.open) : null;

  // ORB 15M & 30M boxes from active session start (07:00 UTC London or 13:30 UTC NY or today start)
  const orbAnchor =
    todayBars.find((b) => new Date(getSec(b) * 1000).getUTCHours() === 13) ??
    todayBars.find((b) => new Date(getSec(b) * 1000).getUTCHours() === 7) ??
    todayBars[0];
  let orb15m: OrbSessionBox | null = null;
  let orb30m: OrbSessionBox | null = null;
  if (orbAnchor) {
    const startSec = getSec(orbAnchor);
    const b15 = todayBars.filter((b) => getSec(b) >= startSec && getSec(b) < startSec + 900);
    const b30 = todayBars.filter((b) => getSec(b) >= startSec && getSec(b) < startSec + 1800);
    if (b15.length >= 1) {
      orb15m = {
        label: 'ORB 15M',
        tfLabel: 'ORB 15M',
        high: shift(Math.max(...b15.map((b) => b.high))),
        low: shift(Math.min(...b15.map((b) => b.low))),
        startSec,
        endSec: startSec + 900,
      };
    }
    if (b30.length >= 1) {
      orb30m = {
        label: 'ORB 30M',
        tfLabel: 'ORB 30M',
        high: shift(Math.max(...b30.map((b) => b.high))),
        low: shift(Math.min(...b30.map((b) => b.low))),
        startSec,
        endSec: startSec + 1800,
      };
    }
  }

  // Unmitigated Order Blocks & FVGs — strictly auto-cleaned if any subsequent candle CLOSES through!
  const scanSlice = activeBars.slice(-90);
  const atr = computeAtrQuick(scanSlice, 14) || scanSlice[scanSlice.length - 1].close * 0.0015;
  const unmitigatedZones: SmartMoneyZone[] = [];

  for (let i = scanSlice.length - 3; i >= 2 && unmitigatedZones.length < 4; i -= 1) {
    const a = scanSlice[i - 2];
    const c = scanSlice[i];
    const subsequent = scanSlice.slice(i + 1);

    // Bullish FVG
    if (c.low > a.high && c.low - a.high >= atr * 0.15) {
      const broken = subsequent.some((s) => s.close < a.high);
      if (!broken) {
        unmitigatedZones.push({
          id: `fvg_bull_${i}`,
          kind: 'FVG_BULL',
          label: 'FVG डिमांड',
          low: shift(a.high),
          high: shift(c.low),
          mid: shift((a.high + c.low) / 2),
          timeSec: getSec(c),
        });
      }
    }
    // Bearish FVG
    else if (c.high < a.low && a.low - c.high >= atr * 0.15) {
      const broken = subsequent.some((s) => s.close > a.low);
      if (!broken) {
        unmitigatedZones.push({
          id: `fvg_bear_${i}`,
          kind: 'FVG_BEAR',
          label: 'FVG सप्लाई',
          low: shift(c.high),
          high: shift(a.low),
          mid: shift((a.low + c.high) / 2),
          timeSec: getSec(c),
        });
      }
    }

    // Order Block before strong impulse
    const base = scanSlice[i - 1];
    const impulse = scanSlice[i];
    const body = Math.abs(impulse.close - impulse.open);
    if (body >= atr * 1.1) {
      if (base.close < base.open && impulse.close > impulse.open) {
        const broken = subsequent.some((s) => s.close < base.low);
        if (!broken && !unmitigatedZones.some((z) => z.kind === 'OB_BULL')) {
          unmitigatedZones.push({
            id: `ob_bull_${i}`,
            kind: 'OB_BULL',
            label: 'OB डिमांड',
            low: shift(base.low),
            high: shift(base.high),
            mid: shift((base.low + base.high) / 2),
            timeSec: getSec(base),
          });
        }
      } else if (base.close > base.open && impulse.close < impulse.open) {
        const broken = subsequent.some((s) => s.close > base.high);
        if (!broken && !unmitigatedZones.some((z) => z.kind === 'OB_BEAR')) {
          unmitigatedZones.push({
            id: `ob_bear_${i}`,
            kind: 'OB_BEAR',
            label: 'OB सप्लाई',
            low: shift(base.low),
            high: shift(base.high),
            mid: shift((base.low + base.high) / 2),
            timeSec: getSec(base),
          });
        }
      }
    }
  }

  // HTF (1H) Unmitigated OB Overlay for 5M chart
  const htf1hZones: SmartMoneyZone[] = [];
  if (htf1hBars.length >= 8) {
    const hSlice = htf1hBars.slice(-40);
    const hAtr = computeAtrQuick(hSlice, 10) || hSlice[hSlice.length - 1].close * 0.002;
    for (let i = hSlice.length - 2; i >= 2 && htf1hZones.length < 2; i -= 1) {
      const base = hSlice[i - 1];
      const next = hSlice[i];
      const sub = hSlice.slice(i + 1);
      if (Math.abs(next.close - next.open) < hAtr * 0.85) continue;
      if (base.close < base.open && next.close > next.open && !sub.some((s) => s.close < base.low)) {
        htf1hZones.push({
          id: `htf_ob_bull_${i}`,
          kind: 'HTF_1H_OB_BULL',
          label: '1H OB डिमांड',
          low: shift(base.low),
          high: shift(base.high),
          mid: shift((base.low + base.high) / 2),
          timeSec: getSec(base),
        });
      } else if (base.close > base.open && next.close < next.open && !sub.some((s) => s.close > base.high)) {
        htf1hZones.push({
          id: `htf_ob_bear_${i}`,
          kind: 'HTF_1H_OB_BEAR',
          label: '1H OB सप्लाई',
          low: shift(base.low),
          high: shift(base.high),
          mid: shift((base.low + base.high) / 2),
          timeSec: getSec(base),
        });
      }
    }
  }

  // Equal Highs / Equal Lows (🧲 लिक्विडिटी मैग्नेट) — auto-removed once swept & closed through
  const equalMagnets: EqualLiquidityMagnet[] = [];
  const tol = Math.max(atr * 0.14, scanSlice[scanSlice.length - 1].close * 0.00025);
  const swingHighs: Array<{ price: number; idx: number }> = [];
  const swingLows: Array<{ price: number; idx: number }> = [];
  for (let i = 2; i < scanSlice.length - 2; i += 1) {
    const b = scanSlice[i];
    if (
      b.high >= scanSlice[i - 1].high &&
      b.high >= scanSlice[i - 2].high &&
      b.high >= scanSlice[i + 1].high &&
      b.high >= scanSlice[i + 2].high
    ) {
      swingHighs.push({ price: b.high, idx: i });
    }
    if (
      b.low <= scanSlice[i - 1].low &&
      b.low <= scanSlice[i - 2].low &&
      b.low <= scanSlice[i + 1].low &&
      b.low <= scanSlice[i + 2].low
    ) {
      swingLows.push({ price: b.low, idx: i });
    }
  }

  // Match EQH pair not yet closed above
  for (let i = swingHighs.length - 1; i >= 1 && equalMagnets.length < 2; i -= 1) {
    const a = swingHighs[i];
    const match = swingHighs.slice(0, i).find((x) => Math.abs(x.price - a.price) <= tol);
    if (match) {
      const avg = (a.price + match.price) / 2;
      const swept = scanSlice.slice(a.idx + 1).some((s) => s.close > avg);
      if (!swept) {
        equalMagnets.push({
          id: `eqh_${a.idx}`,
          side: 'EQH',
          label: 'EQH 🧲 लिक्विडिटी मैग्नेट',
          price: shift(avg),
          touches: 2,
        });
        break;
      }
    }
  }
  // Match EQL pair not yet closed below
  for (let i = swingLows.length - 1; i >= 1 && equalMagnets.length < 3; i -= 1) {
    const a = swingLows[i];
    const match = swingLows.slice(0, i).find((x) => Math.abs(x.price - a.price) <= tol);
    if (match) {
      const avg = (a.price + match.price) / 2;
      const swept = scanSlice.slice(a.idx + 1).some((s) => s.close < avg);
      if (!swept) {
        equalMagnets.push({
          id: `eql_${a.idx}`,
          side: 'EQL',
          label: 'EQL 🧲 लिक्विडिटी मैग्नेट',
          price: shift(avg),
          touches: 2,
        });
        break;
      }
    }
  }

  // Auto Fibonacci Golden Zone (0.618 – 0.786) from latest major swing
  const fibSlice = activeBars.slice(-80);
  let hiIdx = 0;
  let loIdx = 0;
  for (let i = 1; i < fibSlice.length; i += 1) {
    if (fibSlice[i].high > fibSlice[hiIdx].high) hiIdx = i;
    if (fibSlice[i].low < fibSlice[loIdx].low) loIdx = i;
  }
  const swingHigh = fibSlice[hiIdx].high;
  const swingLow = fibSlice[loIdx].low;
  const fibRange = swingHigh - swingLow;
  let goldenFib: AutoFibGoldenZone | null = null;
  if (fibRange > atr * 0.8) {
    const isUp = hiIdx > loIdx;
    goldenFib = isUp
      ? {
          direction: 'UP',
          swingHigh: shift(swingHigh),
          swingLow: shift(swingLow),
          fib618: shift(swingHigh - fibRange * 0.618),
          fib705: shift(swingHigh - fibRange * 0.705),
          fib786: shift(swingHigh - fibRange * 0.786),
        }
      : {
          direction: 'DOWN',
          swingHigh: shift(swingHigh),
          swingLow: shift(swingLow),
          fib618: shift(swingLow + fibRange * 0.618),
          fib705: shift(swingLow + fibRange * 0.705),
          fib786: shift(swingLow + fibRange * 0.786),
        };
  }

  return {
    pdh,
    pdl,
    pdc,
    pwh,
    pwl,
    nyMidnightOpen,
    orb15m,
    orb30m,
    killzone,
    unmitigatedZones,
    equalMagnets,
    goldenFib,
    htf1hZones,
  };
}
