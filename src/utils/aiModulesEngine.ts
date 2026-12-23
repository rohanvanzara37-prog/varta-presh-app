import type { UTCTimestamp } from 'lightweight-charts';
import type { QuantCandle } from './apexQuantEngine';
import type { TerminalCandle } from './chartAnalysis';
import type { SmcSymbol } from '../components/ProSmcTerminal';
import {
  DEMO_SYMBOL_SPECS,
  calcRequiredMargin,
  type DemoAccountMetrics,
  type DemoPosition,
} from './demoAccount';
import type { WhaleFlowSnapshot } from './globalLivePriceStore';
import { isWeekendForSymbol } from './marketHours';
import { runCandleXrayEngine, type CandleXrayOutput } from './candleXrayEngine';
import {
  calcMtfSmcEngine,
  calcSweepAndGoldenPocket,
  detectProChartPatterns,
  findStrictSwings,
} from './proIndicatorsEngine';
import type { EnrichedCalendarEvent } from './newsCalendarFallback';

export type ModuleSignal = 'BUY' | 'SELL' | 'WAIT';

export type AiModuleId =
  | 'master'
  | 'priceAction'
  | 'smcIct'
  | 'indicators'
  | 'liquidity'
  | 'volumeProfile'
  | 'mtf'
  | 'candleXray'
  | 'patterns'
  | 'supportResistance'
  | 'volatility'
  | 'newsFundamental'
  | 'riskManagement';

export interface BaseModuleResult {
  id: Exclude<AiModuleId, 'master'>;
  name: string;
  shortName: string;
  signal: ModuleSignal;
  checksPassed: number;
  checksTotal: number;
  summary: string;
  evidence: string[];
  hasData: boolean;
}

export interface PriceActionResult extends BaseModuleResult {
  id: 'priceAction';
  structureState: 'Higher Highs & Lows' | 'Lower Highs & Lows' | 'Consolidation / Chop';
  recentSwings: Array<{ kind: 'H' | 'L'; price: number; tag: string }>;
  liveCandle: {
    open: number;
    high: number;
    low: number;
    close: number;
    bodyPct: number;
    upperWickPct: number;
    lowerWickPct: number;
    closeLocPct: number;
    isBull: boolean;
  } | null;
  brokePrevHigh: boolean;
  brokePrevLow: boolean;
}

export interface SmcIctResult extends BaseModuleResult {
  id: 'smcIct';
  dealingHigh: number;
  dealingLow: number;
  equilibrium: number;
  pricePositionPct: number; // 0 = Discount low, 50 = EQ, 100 = Premium high
  zoneTag: 'Discount' | 'Equilibrium' | 'Premium';
  latestBreak: { kind: 'BOS' | 'CHoCH'; direction: 'bull' | 'bear'; price: number } | null;
  zones: Array<{
    id: string;
    category: 'OB' | 'FVG' | 'IFVG';
    direction: 'Bullish' | 'Bearish';
    low: number;
    high: number;
    mitigated: boolean;
  }>;
  goldenPocket: { fib618: number; fib705: number; fib786: number; direction: 'Bullish' | 'Bearish' } | null;
}

export interface IndicatorRow {
  name: string;
  value: string;
  bias: 'Bullish' | 'Bearish' | 'Neutral';
  gaugePct: number; // 0..100 visual position
}

export interface IndicatorsResult extends BaseModuleResult {
  id: 'indicators';
  ema9: number;
  ema20: number;
  ema50: number;
  ema200: number;
  rsi14: number;
  stochK: number;
  stochD: number;
  macdLine: number;
  macdSignal: number;
  macdHist: number;
  bbUpper: number;
  bbMiddle: number;
  bbLower: number;
  bbPctB: number;
  adx14: number;
  avwap: number;
  rows: IndicatorRow[];
}

export interface LiquidityPoolItem {
  side: 'BSL' | 'SSL';
  price: number;
  touches: number;
  distancePct: number;
  status: 'Active' | 'Swept';
}

export interface LiquidityResult extends BaseModuleResult {
  id: 'liquidity';
  pools: LiquidityPoolItem[];
  recentSweeps: Array<{ direction: 'bull' | 'bear'; sweptPrice: number; wickPrice: number; label: string }>;
  nearestBsl: number | null;
  nearestSsl: number | null;
  sessionHigh: number;
  sessionLow: number;
}

export interface VolumeProfileResult extends BaseModuleResult {
  id: 'volumeProfile';
  poc: number;
  vah: number;
  val: number;
  positionLabel: 'Above VAH' | 'Inside Value Area' | 'Below VAL';
  bins: Array<{ price: number; volume: number; pct: number; isPoc: boolean; inValueArea: boolean }>;
  hvnLevels: number[];
  lvnLevels: number[];
  totalVolume: number;
}

export interface MtfRow {
  tf: '5M' | '15M' | '1H' | '4H';
  trend: 'Bullish' | 'Bearish' | 'Neutral';
  emaState: 'EMA 20 > 50' | 'EMA 20 < 50' | 'Flat';
  rsi14: number;
  closeVsEma20Pct: number;
  barCount: number;
}

export interface MultiTimeframeResult extends BaseModuleResult {
  id: 'mtf';
  rows: MtfRow[];
  alignedBull: number;
  alignedBear: number;
}

export interface CandleXrayModuleResult extends BaseModuleResult {
  id: 'candleXray';
  xRay: CandleXrayOutput;
}

export interface DetectedPatternItem {
  name: string;
  category: 'Candlestick' | 'Chart Structure';
  bias: 'Bullish' | 'Bearish' | 'Neutral';
  detail: string;
  invalidation: number | null;
  glyph: 'engulf' | 'pin' | 'doji' | 'double' | 'hs' | 'flag' | 'wedge' | 'inside' | 'star';
}

export interface PatternsResult extends BaseModuleResult {
  id: 'patterns';
  detected: DetectedPatternItem[];
}

export interface SrLevelItem {
  price: number;
  kind: 'Resistance' | 'Pivot' | 'Support';
  source: string;
  touches: number;
  distancePct: number;
}

export interface SupportResistanceResult extends BaseModuleResult {
  id: 'supportResistance';
  levels: SrLevelItem[];
  pivot: number;
  r1: number;
  r2: number;
  s1: number;
  s2: number;
  pdh: number | null;
  pdl: number | null;
  nearestSupport: number | null;
  nearestResistance: number | null;
}

export interface VolatilityResult extends BaseModuleResult {
  id: 'volatility';
  atr14: number;
  atrPct: number;
  bbWidthPct: number;
  bbWidthPercentile: number;
  realizedVolAnnualPct: number;
  currentBarRangePct: number;
  avgBarRangePct: number;
  regime: 'Squeeze' | 'Normal' | 'Elevated' | 'Extreme';
  rangeSparkline: number[];
}

export interface NewsFundamentalResult extends BaseModuleResult {
  id: 'newsFundamental';
  dxyPrice: number | null;
  dxyChangePct: number;
  blackoutActive: boolean;
  blackoutEventTitle: string | null;
  relevantCurrencies: string[];
  events: Array<{
    id: string;
    title: string;
    currency: string;
    impact: 'High' | 'Medium' | 'Low';
    status: 'released' | 'upcoming';
    actual: string;
    forecast: string;
    previous: string;
    outcomeBias: 'Bullish' | 'Bearish' | 'Neutral';
    dateIso: string;
    source: string;
  }>;
  dxyImpactNote: string;
}

export interface RiskManagementResult extends BaseModuleResult {
  id: 'riskManagement';
  walletBalance: number;
  equity: number;
  riskPct: number;
  riskUsd: number;
  recommendedLot: number;
  requiredMargin: number;
  freeMargin: number;
  marginLevelPct: number | null;
  openPositionsCount: number;
  openExposureLots: number;
  floatingPnl: number;
  slDistance: number;
  rrTp1: number;
  rrTp2: number;
  potentialLossUsd: number;
  potentialProfitTp1Usd: number;
  potentialProfitTp2Usd: number;
  executionAllowed: boolean;
}

export interface MasterAiSynthesis {
  symbol: SmcSymbol;
  displaySymbol: string;
  prec: number;
  liveSpot: number | null;
  hasData: boolean;
  isWeekendClosed: boolean;
  updatedAt: number;
  verdict: ModuleSignal;
  plannedSide: 'BUY' | 'SELL';
  buyVotes: number;
  sellVotes: number;
  waitVotes: number;
  totalModules: 12;
  alignedVotes: number;
  entry: number;
  sl: number;
  tp1: number;
  tp2: number;
  rrTp1: number;
  rrTp2: number;
  riskUsd: number;
  recommendedLot: number;
  gateChecks: Array<{ label: string; passed: boolean; detail: string }>;
  evidenceFor: string[];
  evidenceAgainst: string[];
  summary: string;
  modules: {
    priceAction: PriceActionResult;
    smcIct: SmcIctResult;
    indicators: IndicatorsResult;
    liquidity: LiquidityResult;
    volumeProfile: VolumeProfileResult;
    mtf: MultiTimeframeResult;
    candleXray: CandleXrayModuleResult;
    patterns: PatternsResult;
    supportResistance: SupportResistanceResult;
    volatility: VolatilityResult;
    newsFundamental: NewsFundamentalResult;
    riskManagement: RiskManagementResult;
  };
  orderedModules: BaseModuleResult[];
}

export const MODULE_META_LIST: Array<{
  id: AiModuleId;
  label: string;
  shortLabel: string;
  category: string;
}> = [
  { id: 'master', label: 'Master AI', shortLabel: 'Master AI', category: 'Consensus' },
  { id: 'priceAction', label: 'Price Action', shortLabel: 'Price Action', category: 'Structure' },
  { id: 'smcIct', label: 'SMC / ICT', shortLabel: 'SMC / ICT', category: 'Structure' },
  { id: 'indicators', label: 'Indicators', shortLabel: 'Indicators', category: 'Quantitative' },
  { id: 'liquidity', label: 'Liquidity', shortLabel: 'Liquidity', category: 'Structure' },
  { id: 'volumeProfile', label: 'Volume Profile', shortLabel: 'Vol Profile', category: 'Orderflow' },
  { id: 'mtf', label: 'Multi-Timeframe', shortLabel: 'MTF', category: 'Trend' },
  { id: 'candleXray', label: 'Candle X-Ray', shortLabel: 'X-Ray', category: 'Orderflow' },
  { id: 'patterns', label: 'Pattern Recognition', shortLabel: 'Patterns', category: 'Structure' },
  { id: 'supportResistance', label: 'Support / Resistance', shortLabel: 'S/R Levels', category: 'Levels' },
  { id: 'volatility', label: 'Volatility', shortLabel: 'Volatility', category: 'Regime' },
  { id: 'newsFundamental', label: 'News & Fundamental', shortLabel: 'News / Macro', category: 'Macro' },
  { id: 'riskManagement', label: 'Risk Management', shortLabel: 'Risk', category: 'Execution' },
];

export const SYMBOL_DISPLAY_MAP: Record<string, string> = {
  XAUUSD: 'XAU/USD',
  XAGUSD: 'XAG/USD',
  EURUSD: 'EUR/USD',
  GBPUSD: 'GBP/USD',
  BTCUSDT: 'BTC/USDT',
  ETHUSDT: 'ETH/USDT',
  SOLUSDT: 'SOL/USDT',
  USOIL: 'USOIL',
};

export function formatDisplaySymbol(sym: string): string {
  return SYMBOL_DISPLAY_MAP[sym.replace('/', '').toUpperCase()] ?? sym;
}

const SYMBOL_CURRENCIES: Record<string, string[]> = {
  XAUUSD: ['USD', 'XAU'],
  XAGUSD: ['USD', 'XAG'],
  EURUSD: ['EUR', 'USD'],
  GBPUSD: ['GBP', 'USD'],
  USOIL: ['USD', 'OIL'],
  BTCUSDT: ['USD', 'BTC'],
  ETHUSDT: ['USD', 'ETH'],
  SOLUSDT: ['USD', 'SOL'],
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function roundTo(v: number, prec: number): number {
  if (!Number.isFinite(v)) return 0;
  return Number(v.toFixed(prec));
}

function pctDiff(target: number, base: number): number {
  if (!Number.isFinite(target) || !Number.isFinite(base) || base === 0) return 0;
  return ((target - base) / base) * 100;
}

function toTerminalCandles(bars: QuantCandle[]): TerminalCandle[] {
  return bars
    .filter((b) => Number.isFinite(b.time) && Number.isFinite(b.close) && b.close > 0)
    .map((b) => ({
      time: Math.floor(b.time) as UTCTimestamp,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: b.volume ?? 0,
    }));
}

function calcEma(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out = new Array<number>(values.length);
  out[0] = values[0];
  for (let i = 1; i < values.length; i += 1) {
    out[i] = values[i] * k + out[i - 1] * (1 - k);
  }
  return out;
}

function calcRsi(closes: number[], period = 14): number[] {
  const n = closes.length;
  const out = new Array<number>(n).fill(50);
  if (n <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i += 1) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) gain += d;
    else loss -= d;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < n; i += 1) {
    const d = closes[i] - closes[i - 1];
    avgGain = (avgGain * (period - 1) + (d > 0 ? d : 0)) / period;
    avgLoss = (avgLoss * (period - 1) + (d < 0 ? -d : 0)) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

function calcAtr14(bars: QuantCandle[], fallbackPrice: number, prec: number): number {
  if (bars.length < 2) return Math.max(Math.pow(10, -prec) * 4, fallbackPrice * 0.0018);
  const slice = bars.slice(-20);
  let sum = 0;
  let count = 0;
  for (let i = 1; i < slice.length; i += 1) {
    const tr = Math.max(
      slice[i].high - slice[i].low,
      Math.abs(slice[i].high - slice[i - 1].close),
      Math.abs(slice[i].low - slice[i - 1].close)
    );
    if (Number.isFinite(tr) && tr > 0) {
      sum += tr;
      count += 1;
    }
  }
  const avg = count > 0 ? sum / count : fallbackPrice * 0.0018;
  return Math.max(Math.pow(10, -prec) * 3, avg);
}

function calcAdx14(bars: QuantCandle[], period = 14): number {
  if (bars.length < period + 2) return 18;
  const trs: number[] = [];
  const plusDm: number[] = [];
  const minusDm: number[] = [];
  for (let i = 1; i < bars.length; i += 1) {
    const cur = bars[i];
    const prev = bars[i - 1];
    const up = cur.high - prev.high;
    const dn = prev.low - cur.low;
    plusDm.push(up > dn && up > 0 ? up : 0);
    minusDm.push(dn > up && dn > 0 ? dn : 0);
    trs.push(Math.max(cur.high - cur.low, Math.abs(cur.high - prev.close), Math.abs(cur.low - prev.close)));
  }
  const start = Math.max(0, trs.length - period * 2);
  const dxs: number[] = [];
  for (let i = start + period; i <= trs.length; i += 1) {
    const winTr = trs.slice(i - period, i).reduce((a, b) => a + b, 0);
    if (winTr <= 0) continue;
    const pdi = (plusDm.slice(i - period, i).reduce((a, b) => a + b, 0) / winTr) * 100;
    const ndi = (minusDm.slice(i - period, i).reduce((a, b) => a + b, 0) / winTr) * 100;
    const denom = pdi + ndi;
    if (denom > 0) dxs.push((Math.abs(pdi - ndi) / denom) * 100);
  }
  if (dxs.length === 0) return 18;
  return clamp(dxs.reduce((a, b) => a + b, 0) / dxs.length, 0, 100);
}

function calcAnchoredVwap(bars: QuantCandle[]): number {
  const slice = bars.slice(-64);
  if (slice.length === 0) return 0;
  let pv = 0;
  let vv = 0;
  for (const b of slice) {
    const v = Math.max(1, b.volume ?? 10);
    const tp = (b.high + b.low + b.close) / 3;
    pv += tp * v;
    vv += v;
  }
  return vv > 0 ? pv / vv : slice[slice.length - 1].close;
}

function calcStochRsi(closes: number[]): { k: number; d: number } {
  const rsiArr = calcRsi(closes, 14);
  const kArr: number[] = [];
  for (let i = 0; i < rsiArr.length; i += 1) {
    if (i < 13) {
      kArr.push(50);
      continue;
    }
    const win = rsiArr.slice(i - 13, i + 1);
    const lo = Math.min(...win);
    const hi = Math.max(...win);
    kArr.push(hi > lo ? ((rsiArr[i] - lo) / (hi - lo)) * 100 : 50);
  }
  const smoothK = kArr.slice(-3).reduce((a, b) => a + b, 0) / Math.max(1, Math.min(3, kArr.length));
  const smoothD = kArr.slice(-6).reduce((a, b) => a + b, 0) / Math.max(1, Math.min(6, kArr.length));
  return { k: clamp(smoothK, 0, 100), d: clamp(smoothD, 0, 100) };
}

function computeScaledLot(symbol: SmcSymbol, walletBalance: number, riskUsd: number, slDist: number): number {
  const safeBal = Math.max(0, Number.isFinite(walletBalance) ? walletBalance : 0);
  if (safeBal < 25 || riskUsd < 0.35) return 0.01;
  const contract = DEMO_SYMBOL_SPECS[symbol]?.contractSize ?? 1;
  const walletScaledLot =
    symbol === 'XAUUSD'
      ? riskUsd / 112
      : symbol === 'BTCUSDT'
        ? riskUsd / 1200
        : symbol === 'ETHUSDT'
          ? riskUsd / 90
          : symbol === 'SOLUSDT'
            ? riskUsd / 35
            : riskUsd / Math.max(1e-6, Math.max(0.01, slDist) * contract);
  const slCapLot = slDist > 0 ? riskUsd / Math.max(1e-6, slDist * contract) : walletScaledLot;
  const resolved =
    symbol === 'XAUUSD'
      ? Math.max(slCapLot, walletScaledLot)
      : slCapLot >= 0.01
        ? slCapLot
        : walletScaledLot;
  return clamp(Number(resolved.toFixed(2)), 0.01, 5.0);
}

// 1. Price Action Engine
export function analyzePriceAction(bars: QuantCandle[], prec: number): PriceActionResult {
  const hasData = bars.length >= 12;
  if (!hasData) {
    return {
      id: 'priceAction',
      name: 'Price Action',
      shortName: 'Price Action',
      signal: 'WAIT',
      checksPassed: 0,
      checksTotal: 4,
      summary: 'Waiting for sufficient live OHLCV candles to map swing structure.',
      evidence: [],
      hasData: false,
      structureState: 'Consolidation / Chop',
      recentSwings: [],
      liveCandle: null,
      brokePrevHigh: false,
      brokePrevLow: false,
    };
  }
  const tBars = toTerminalCandles(bars);
  const { highs, lows } = findStrictSwings(tBars, 2, 2);
  const last = bars[bars.length - 1];
  const prev = bars[bars.length - 2];
  const rng = Math.max(1e-8, last.high - last.low);
  const body = Math.abs(last.close - last.open);
  const upperWick = Math.max(0, last.high - Math.max(last.open, last.close));
  const lowerWick = Math.max(0, Math.min(last.open, last.close) - last.low);
  const closeLocPct = clamp(((last.close - last.low) / rng) * 100, 0, 100);
  const isBull = last.close >= last.open;
  const brokePrevHigh = last.close > prev.high;
  const brokePrevLow = last.close < prev.low;

  const h1 = highs.at(-1)?.price;
  const h2 = highs.at(-2)?.price;
  const l1 = lows.at(-1)?.price;
  const l2 = lows.at(-2)?.price;
  const hh = h1 !== undefined && h2 !== undefined && h1 > h2;
  const hl = l1 !== undefined && l2 !== undefined && l1 > l2;
  const lh = h1 !== undefined && h2 !== undefined && h1 < h2;
  const ll = l1 !== undefined && l2 !== undefined && l1 < l2;

  const structureState: PriceActionResult['structureState'] =
    hh && hl ? 'Higher Highs & Lows' : lh && ll ? 'Lower Highs & Lows' : 'Consolidation / Chop';

  const recentSwings: PriceActionResult['recentSwings'] = [];
  if (h2 !== undefined) recentSwings.push({ kind: 'H', price: roundTo(h2, prec), tag: 'Prior SH' });
  if (l2 !== undefined) recentSwings.push({ kind: 'L', price: roundTo(l2, prec), tag: 'Prior SL' });
  if (h1 !== undefined) recentSwings.push({ kind: 'H', price: roundTo(h1, prec), tag: hh ? 'HH' : 'LH' });
  if (l1 !== undefined) recentSwings.push({ kind: 'L', price: roundTo(l1, prec), tag: hl ? 'HL' : 'LL' });

  const bullChecks = [hh, hl, brokePrevHigh || closeLocPct >= 62, isBull && body / rng >= 0.4];
  const bearChecks = [lh, ll, brokePrevLow || closeLocPct <= 38, !isBull && body / rng >= 0.4];
  const bCount = bullChecks.filter(Boolean).length;
  const sCount = bearChecks.filter(Boolean).length;

  const signal: ModuleSignal =
    bCount >= 3 && bCount > sCount ? 'BUY' : sCount >= 3 && sCount > bCount ? 'SELL' : 'WAIT';
  const evidence: string[] = [
    `Swing sequence: ${structureState} (${hh ? 'HH' : lh ? 'LH' : 'EQH'} / ${hl ? 'HL' : ll ? 'LL' : 'EQL'}).`,
    `Active candle closed at ${Math.round(closeLocPct)}% of its range with ${Math.round((body / rng) * 100)}% body ratio.`,
    brokePrevHigh
      ? `Close broke above prior bar high (${roundTo(prev.high, prec).toFixed(prec)}).`
      : brokePrevLow
        ? `Close broke below prior bar low (${roundTo(prev.low, prec).toFixed(prec)}).`
        : `Trading inside prior bar range (${roundTo(prev.low, prec).toFixed(prec)}–${roundTo(prev.high, prec).toFixed(prec)}).`,
  ];

  return {
    id: 'priceAction',
    name: 'Price Action',
    shortName: 'Price Action',
    signal,
    checksPassed: signal === 'BUY' ? bCount : signal === 'SELL' ? sCount : Math.max(bCount, sCount),
    checksTotal: 4,
    summary:
      signal === 'BUY'
        ? 'Bullish swing progression with buyers controlling candle closes.'
        : signal === 'SELL'
          ? 'Bearish swing progression with sellers controlling candle closes.'
          : 'Mixed swing structure; wait for a clean break of the latest swing high or low.',
    evidence,
    hasData: true,
    structureState,
    recentSwings,
    liveCandle: {
      open: roundTo(last.open, prec),
      high: roundTo(last.high, prec),
      low: roundTo(last.low, prec),
      close: roundTo(last.close, prec),
      bodyPct: Math.round((body / rng) * 100),
      upperWickPct: Math.round((upperWick / rng) * 100),
      lowerWickPct: Math.round((lowerWick / rng) * 100),
      closeLocPct: Math.round(closeLocPct),
      isBull,
    },
    brokePrevHigh,
    brokePrevLow,
  };
}

// 2. SMC / ICT Engine
export function analyzeSmcIct(bars: QuantCandle[], bars1h: QuantCandle[], spot: number, prec: number): SmcIctResult {
  const hasData = bars.length >= 20 && spot > 0;
  if (!hasData) {
    return {
      id: 'smcIct',
      name: 'SMC / ICT',
      shortName: 'SMC / ICT',
      signal: 'WAIT',
      checksPassed: 0,
      checksTotal: 4,
      summary: 'Waiting for candles to map BOS/CHoCH, Order Blocks, and Fair Value Gaps.',
      evidence: [],
      hasData: false,
      dealingHigh: 0,
      dealingLow: 0,
      equilibrium: 0,
      pricePositionPct: 50,
      zoneTag: 'Equilibrium',
      latestBreak: null,
      zones: [],
      goldenPocket: null,
    };
  }
  const t15 = toTerminalCandles(bars);
  const t1h = toTerminalCandles(bars1h);
  const smc = calcMtfSmcEngine(t15, '15m');
  const smc1h = t1h.length >= 20 ? calcMtfSmcEngine(t1h, '1h') : { breaks: [], zones: [] };
  const gp = calcSweepAndGoldenPocket(t15);
  const rangeSlice = bars.slice(-48);
  const dealingHigh = roundTo(Math.max(...rangeSlice.map((b) => b.high)), prec);
  const dealingLow = roundTo(Math.min(...rangeSlice.map((b) => b.low)), prec);
  const eq = roundTo((dealingHigh + dealingLow) / 2, prec);
  const posPct = clamp(((spot - dealingLow) / Math.max(1e-8, dealingHigh - dealingLow)) * 100, 0, 100);
  const zoneTag: SmcIctResult['zoneTag'] =
    posPct <= 42 ? 'Discount' : posPct >= 58 ? 'Premium' : 'Equilibrium';

  const latestBrk = smc.breaks.at(-1) ?? smc1h.breaks.at(-1) ?? null;
  const activeZones = [...smc1h.zones, ...smc.zones]
    .filter((z) => !z.mitigated)
    .slice(-5)
    .map((z) => ({
      id: z.id,
      category: z.category,
      direction: z.direction,
      low: roundTo(z.low, prec),
      high: roundTo(z.high, prec),
      mitigated: z.mitigated,
    }));

  const bullZones = activeZones.filter((z) => z.direction === 'Bullish').length;
  const bearZones = activeZones.filter((z) => z.direction === 'Bearish').length;
  const bullChecks = [
    latestBrk?.direction === 'bull',
    zoneTag === 'Discount',
    bullZones > bearZones,
    gp.goldenPocket?.direction === 'Bullish',
  ];
  const bearChecks = [
    latestBrk?.direction === 'bear',
    zoneTag === 'Premium',
    bearZones > bullZones,
    gp.goldenPocket?.direction === 'Bearish',
  ];
  const bCount = bullChecks.filter(Boolean).length;
  const sCount = bearChecks.filter(Boolean).length;
  const signal: ModuleSignal =
    bCount >= 2 && bCount > sCount && latestBrk?.direction !== 'bear'
      ? 'BUY'
      : sCount >= 2 && sCount > bCount && latestBrk?.direction !== 'bull'
        ? 'SELL'
        : 'WAIT';

  const evidence: string[] = [
    `Price sits at ${Math.round(posPct)}% of the 48-bar dealing range (${zoneTag} zone, EQ ${eq.toFixed(prec)}).`,
    latestBrk
      ? `Most recent structure break: ${latestBrk.direction === 'bull' ? 'Bullish' : 'Bearish'} ${latestBrk.kind} at ${roundTo(latestBrk.price, prec).toFixed(prec)}.`
      : 'No confirmed BOS or CHoCH break in the current window.',
    `${activeZones.length} unmitigated OB/FVG zones active (${bullZones} bullish, ${bearZones} bearish).`,
  ];

  return {
    id: 'smcIct',
    name: 'SMC / ICT',
    shortName: 'SMC / ICT',
    signal,
    checksPassed: signal === 'BUY' ? bCount : signal === 'SELL' ? sCount : Math.max(bCount, sCount),
    checksTotal: 4,
    summary:
      signal === 'BUY'
        ? 'Institutional structure favors demand-side entries in or below equilibrium.'
        : signal === 'SELL'
          ? 'Institutional structure favors supply-side entries at or above equilibrium.'
          : 'Structure and dealing range are split; wait for mitigation into an OB or FVG.',
    evidence,
    hasData: true,
    dealingHigh,
    dealingLow,
    equilibrium: eq,
    pricePositionPct: Math.round(posPct),
    zoneTag,
    latestBreak: latestBrk
      ? { kind: latestBrk.kind, direction: latestBrk.direction, price: roundTo(latestBrk.price, prec) }
      : null,
    zones: activeZones,
    goldenPocket: gp.goldenPocket
      ? {
          fib618: roundTo(gp.goldenPocket.fib618, prec),
          fib705: roundTo(gp.goldenPocket.fib705, prec),
          fib786: roundTo(gp.goldenPocket.fib786, prec),
          direction: gp.goldenPocket.direction,
        }
      : null,
  };
}

// 3. Quantitative Indicators Engine
export function analyzeIndicators(bars: QuantCandle[], spot: number, prec: number): IndicatorsResult {
  const hasData = bars.length >= 26 && spot > 0;
  if (!hasData) {
    return {
      id: 'indicators',
      name: 'Indicators',
      shortName: 'Indicators',
      signal: 'WAIT',
      checksPassed: 0,
      checksTotal: 6,
      summary: 'Waiting for 26+ candles to calculate EMAs, RSI, MACD, StochRSI, BB, and ADX.',
      evidence: [],
      hasData: false,
      ema9: 0,
      ema20: 0,
      ema50: 0,
      ema200: 0,
      rsi14: 50,
      stochK: 50,
      stochD: 50,
      macdLine: 0,
      macdSignal: 0,
      macdHist: 0,
      bbUpper: 0,
      bbMiddle: 0,
      bbLower: 0,
      bbPctB: 50,
      adx14: 18,
      avwap: 0,
      rows: [],
    };
  }
  const closes = bars.map((b) => b.close);
  const ema9 = roundTo(calcEma(closes, 9).at(-1) ?? spot, prec);
  const ema20 = roundTo(calcEma(closes, 20).at(-1) ?? spot, prec);
  const ema50 = roundTo(calcEma(closes, Math.min(50, closes.length)).at(-1) ?? spot, prec);
  const ema200 = roundTo(calcEma(closes, Math.min(200, closes.length)).at(-1) ?? spot, prec);
  const rsi14 = calcRsi(closes, 14).at(-1) ?? 50;
  const { k: stochK, d: stochD } = calcStochRsi(closes);
  const ema12Arr = calcEma(closes, 12);
  const ema26Arr = calcEma(closes, 26);
  const macdSeries = ema12Arr.map((v, i) => v - ema26Arr[i]);
  const macdSignalArr = calcEma(macdSeries, 9);
  const macdLine = macdSeries.at(-1) ?? 0;
  const macdSignal = macdSignalArr.at(-1) ?? 0;
  const macdHist = macdLine - macdSignal;
  const avwap = roundTo(calcAnchoredVwap(bars), prec);

  const bbWin = closes.slice(-20);
  const bbMean = bbWin.reduce((a, b) => a + b, 0) / bbWin.length;
  const bbVar = bbWin.reduce((a, b) => a + Math.pow(b - bbMean, 2), 0) / bbWin.length;
  const bbStd = Math.sqrt(bbVar);
  const bbUpper = roundTo(bbMean + bbStd * 2, prec);
  const bbLower = roundTo(bbMean - bbStd * 2, prec);
  const bbMiddle = roundTo(bbMean, prec);
  const bbPctB = clamp(((spot - bbLower) / Math.max(1e-8, bbUpper - bbLower)) * 100, 0, 100);
  const adx14 = calcAdx14(bars, 14);

  const emaBull = ema9 >= ema20 && ema20 > ema50;
  const emaBear = ema9 <= ema20 && ema20 < ema50;
  const rsiBull = rsi14 >= 53 && rsi14 < 72;
  const rsiBear = rsi14 <= 47 && rsi14 > 28;
  const stochBull = stochK > stochD && stochK < 85;
  const stochBear = stochK < stochD && stochK > 15;
  const macdBull = macdHist > 0;
  const macdBear = macdHist < 0;
  const vwapBull = spot >= avwap;
  const vwapBear = spot < avwap;
  const trendActive = adx14 >= 20;

  const rows: IndicatorRow[] = [
    {
      name: 'EMA Stack (9/20/50)',
      value: `${ema9.toFixed(prec)} / ${ema20.toFixed(prec)}`,
      bias: emaBull ? 'Bullish' : emaBear ? 'Bearish' : 'Neutral',
      gaugePct: emaBull ? 78 : emaBear ? 22 : 50,
    },
    {
      name: 'RSI (14)',
      value: rsi14.toFixed(1),
      bias: rsi14 > 54 ? 'Bullish' : rsi14 < 46 ? 'Bearish' : 'Neutral',
      gaugePct: clamp(rsi14, 0, 100),
    },
    {
      name: 'StochRSI (K/D)',
      value: `${Math.round(stochK)} / ${Math.round(stochD)}`,
      bias: stochBull ? 'Bullish' : stochBear ? 'Bearish' : 'Neutral',
      gaugePct: clamp(stochK, 0, 100),
    },
    {
      name: 'MACD Histogram',
      value: `${macdHist >= 0 ? '+' : ''}${macdHist.toFixed(prec === 4 ? 5 : 2)}`,
      bias: macdBull ? 'Bullish' : macdBear ? 'Bearish' : 'Neutral',
      gaugePct: macdBull ? 72 : macdBear ? 28 : 50,
    },
    {
      name: 'Bollinger %B (20,2)',
      value: `${Math.round(bbPctB)}%`,
      bias: bbPctB >= 60 ? 'Bullish' : bbPctB <= 40 ? 'Bearish' : 'Neutral',
      gaugePct: bbPctB,
    },
    {
      name: 'Anchored VWAP',
      value: avwap.toFixed(prec),
      bias: vwapBull ? 'Bullish' : 'Bearish',
      gaugePct: vwapBull ? 72 : 28,
    },
    {
      name: 'ADX (14) Strength',
      value: adx14.toFixed(1),
      bias: trendActive ? (emaBull ? 'Bullish' : emaBear ? 'Bearish' : 'Neutral') : 'Neutral',
      gaugePct: clamp((adx14 / 50) * 100, 0, 100),
    },
  ];

  const bCount = [emaBull, rsiBull, stochBull, macdBull, vwapBull, trendActive && emaBull].filter(Boolean).length;
  const sCount = [emaBear, rsiBear, stochBear, macdBear, vwapBear, trendActive && emaBear].filter(Boolean).length;
  const signal: ModuleSignal = bCount >= 4 && bCount > sCount ? 'BUY' : sCount >= 4 && sCount > bCount ? 'SELL' : 'WAIT';

  return {
    id: 'indicators',
    name: 'Indicators',
    shortName: 'Indicators',
    signal,
    checksPassed: signal === 'BUY' ? bCount : signal === 'SELL' ? sCount : Math.max(bCount, sCount),
    checksTotal: 6,
    summary:
      signal === 'BUY'
        ? `${bCount}/6 momentum & trend oscillators align bullishly.`
        : signal === 'SELL'
          ? `${sCount}/6 momentum & trend oscillators align bearishly.`
          : 'Oscillators are mixed or ADX shows a weak trend regime.',
    evidence: [
      `EMA20 (${ema20.toFixed(prec)}) vs EMA50 (${ema50.toFixed(prec)}) & EMA200 (${ema200.toFixed(prec)}).`,
      `RSI(14) at ${rsi14.toFixed(1)}, StochRSI K ${Math.round(stochK)} / D ${Math.round(stochD)}, MACD hist ${macdHist >= 0 ? '+' : ''}${macdHist.toFixed(prec === 4 ? 5 : 2)}.`,
      `ADX(14) reads ${adx14.toFixed(1)} (${trendActive ? 'trending' : 'ranging / weak trend'}).`,
    ],
    hasData: true,
    ema9,
    ema20,
    ema50,
    ema200,
    rsi14,
    stochK,
    stochD,
    macdLine,
    macdSignal,
    macdHist,
    bbUpper,
    bbMiddle,
    bbLower,
    bbPctB,
    adx14,
    avwap,
    rows,
  };
}

// 4. Liquidity Engine
export function analyzeLiquidity(bars: QuantCandle[], spot: number, prec: number): LiquidityResult {
  const hasData = bars.length >= 20 && spot > 0;
  if (!hasData) {
    return {
      id: 'liquidity',
      name: 'Liquidity',
      shortName: 'Liquidity',
      signal: 'WAIT',
      checksPassed: 0,
      checksTotal: 3,
      summary: 'Waiting for price swings to map Buy-Side and Sell-Side Liquidity pools.',
      evidence: [],
      hasData: false,
      pools: [],
      recentSweeps: [],
      nearestBsl: null,
      nearestSsl: null,
      sessionHigh: 0,
      sessionLow: 0,
    };
  }
  const tBars = toTerminalCandles(bars);
  const { highs, lows } = findStrictSwings(tBars, 2, 2);
  const sweepsOut = calcSweepAndGoldenPocket(tBars);
  const tol = spot * 0.0014;
  const cluster = (items: Array<{ price: number }>, side: 'BSL' | 'SSL'): LiquidityPoolItem[] => {
    const groups: Array<{ sum: number; count: number }> = [];
    for (const it of items.slice(-16)) {
      const hit = groups.find((g) => Math.abs(g.sum / g.count - it.price) <= tol);
      if (hit) {
        hit.sum += it.price;
        hit.count += 1;
      } else {
        groups.push({ sum: it.price, count: 1 });
      }
    }
    return groups.map((g) => {
      const price = roundTo(g.sum / g.count, prec);
      const swept = side === 'BSL' ? spot > price : spot < price;
      return {
        side,
        price,
        touches: g.count,
        distancePct: pctDiff(price, spot),
        status: swept ? 'Swept' : 'Active',
      };
    });
  };
  const bslPools = cluster(highs, 'BSL')
    .sort((a, b) => Math.abs(a.distancePct) - Math.abs(b.distancePct))
    .slice(0, 4);
  const sslPools = cluster(lows, 'SSL')
    .sort((a, b) => Math.abs(a.distancePct) - Math.abs(b.distancePct))
    .slice(0, 4);
  const pools = [...bslPools, ...sslPools].sort((a, b) => b.price - a.price);

  const sessionSlice = bars.slice(-96);
  const sessionHigh = roundTo(Math.max(...sessionSlice.map((b) => b.high)), prec);
  const sessionLow = roundTo(Math.min(...sessionSlice.map((b) => b.low)), prec);
  const activeBsl = bslPools.filter((p) => p.price > spot).sort((a, b) => a.price - b.price)[0]?.price ?? null;
  const activeSsl = sslPools.filter((p) => p.price < spot).sort((a, b) => b.price - a.price)[0]?.price ?? null;

  const recentSweeps = sweepsOut.sweeps.slice(-4).map((sw) => ({
    direction: sw.direction,
    sweptPrice: roundTo(sw.sweptPrice, prec),
    wickPrice: roundTo(sw.wickPrice, prec),
    label: sw.label,
  }));
  const latestSweep = recentSweeps.at(-1) ?? null;
  const bslDist = activeBsl ? Math.abs(pctDiff(activeBsl, spot)) : 99;
  const sslDist = activeSsl ? Math.abs(pctDiff(activeSsl, spot)) : 99;

  const bullSignal = latestSweep?.direction === 'bull' || (sslDist < bslDist && sslDist <= 0.35);
  const bearSignal = latestSweep?.direction === 'bear' || (bslDist < sslDist && bslDist <= 0.35);
  const signal: ModuleSignal =
    bullSignal && !bearSignal ? 'BUY' : bearSignal && !bullSignal ? 'SELL' : 'WAIT';

  const evidence: string[] = [
    activeBsl ? `Nearest Buy-Side Liquidity (BSL) at ${activeBsl.toFixed(prec)} (${pctDiff(activeBsl, spot).toFixed(2)}%).` : 'No active BSL above spot in the visible window.',
    activeSsl ? `Nearest Sell-Side Liquidity (SSL) at ${activeSsl.toFixed(prec)} (${pctDiff(activeSsl, spot).toFixed(2)}%).` : 'No active SSL below spot in the visible window.',
    latestSweep
      ? `Recent ${latestSweep.direction === 'bull' ? 'sell-side' : 'buy-side'} liquidity sweep at ${latestSweep.sweptPrice.toFixed(prec)}.`
      : 'No stop-hunt sweep confirmed on recent bars.',
  ];

  return {
    id: 'liquidity',
    name: 'Liquidity',
    shortName: 'Liquidity',
    signal,
    checksPassed: signal === 'WAIT' ? 1 : 2,
    checksTotal: 3,
    summary:
      signal === 'BUY'
        ? 'Sell-side stops swept or tested near demand; upside liquidity draw open.'
        : signal === 'SELL'
          ? 'Buy-side stops swept or tested near supply; downside liquidity draw open.'
          : 'Spot is trading between active BSL and SSL pools without a decisive sweep.',
    evidence,
    hasData: true,
    pools,
    recentSweeps,
    nearestBsl: activeBsl,
    nearestSsl: activeSsl,
    sessionHigh,
    sessionLow,
  };
}

// 5. Volume Profile Engine
export function analyzeVolumeProfile(bars: QuantCandle[], spot: number, prec: number): VolumeProfileResult {
  const hasData = bars.length >= 16 && spot > 0;
  if (!hasData) {
    return {
      id: 'volumeProfile',
      name: 'Volume Profile',
      shortName: 'Vol Profile',
      signal: 'WAIT',
      checksPassed: 0,
      checksTotal: 3,
      summary: 'Waiting for volume data to construct the 24-bin Volume Profile.',
      evidence: [],
      hasData: false,
      poc: 0,
      vah: 0,
      val: 0,
      positionLabel: 'Inside Value Area',
      bins: [],
      hvnLevels: [],
      lvnLevels: [],
      totalVolume: 0,
    };
  }
  const slice = bars.slice(-96);
  const lo = Math.min(...slice.map((b) => b.low));
  const hi = Math.max(...slice.map((b) => b.high));
  const binCount = 24;
  const step = Math.max(1e-8, (hi - lo) / binCount);
  const vols = new Array<number>(binCount).fill(0);
  let totalVolume = 0;

  for (const b of slice) {
    const v = Math.max(1, b.volume ?? 10);
    const tp = (b.high + b.low + b.close) / 3;
    const idx = clamp(Math.floor((tp - lo) / step), 0, binCount - 1);
    vols[idx] += v;
    totalVolume += v;
  }

  let pocIdx = 0;
  for (let i = 1; i < binCount; i += 1) {
    if (vols[i] > vols[pocIdx]) pocIdx = i;
  }
  const maxVol = Math.max(1, vols[pocIdx]);
  const targetVa = totalVolume * 0.7;
  let vaVol = vols[pocIdx];
  let left = pocIdx;
  let right = pocIdx;
  while (vaVol < targetVa && (left > 0 || right < binCount - 1)) {
    const nextL = left > 0 ? vols[left - 1] : -1;
    const nextR = right < binCount - 1 ? vols[right + 1] : -1;
    if (nextR >= nextL && right < binCount - 1) {
      right += 1;
      vaVol += vols[right];
    } else if (left > 0) {
      left -= 1;
      vaVol += vols[left];
    } else {
      break;
    }
  }

  const poc = roundTo(lo + (pocIdx + 0.5) * step, prec);
  const val = roundTo(lo + left * step, prec);
  const vah = roundTo(lo + (right + 1) * step, prec);
  const bins = vols.map((v, i) => ({
    price: roundTo(lo + (i + 0.5) * step, prec),
    volume: Math.round(v),
    pct: Math.round((v / maxVol) * 100),
    isPoc: i === pocIdx,
    inValueArea: i >= left && i <= right,
  }));

  const hvnLevels = bins
    .filter((b) => b.pct >= 72)
    .map((b) => b.price)
    .slice(0, 3);
  const lvnLevels = bins
    .filter((b) => b.pct <= 22 && b.volume > 0)
    .map((b) => b.price)
    .slice(0, 3);

  const positionLabel: VolumeProfileResult['positionLabel'] =
    spot > vah ? 'Above VAH' : spot < val ? 'Below VAL' : 'Inside Value Area';

  const bullCount = (spot > poc ? 1 : 0) + (spot >= vah ? 1 : 0) + (spot > val ? 1 : 0);
  const bearCount = (spot < poc ? 1 : 0) + (spot <= val ? 1 : 0) + (spot < vah ? 1 : 0);
  const signal: ModuleSignal =
    positionLabel === 'Above VAH' ? 'BUY' : positionLabel === 'Below VAL' ? 'SELL' : 'WAIT';

  return {
    id: 'volumeProfile',
    name: 'Volume Profile',
    shortName: 'Vol Profile',
    signal,
    checksPassed: signal === 'BUY' ? bullCount : signal === 'SELL' ? bearCount : 1,
    checksTotal: 3,
    summary:
      positionLabel === 'Above VAH'
        ? `Price accepted above Value Area High (${vah.toFixed(prec)}); bullish auction.`
        : positionLabel === 'Below VAL'
          ? `Price accepted below Value Area Low (${val.toFixed(prec)}); bearish auction.`
          : `Price balancing inside value (${val.toFixed(prec)}–${vah.toFixed(prec)}) around POC ${poc.toFixed(prec)}.`,
    evidence: [
      `Point of Control (POC): ${poc.toFixed(prec)} (highest traded volume node).`,
      `70% Value Area: ${val.toFixed(prec)} (VAL) to ${vah.toFixed(prec)} (VAH).`,
      `Spot position: ${positionLabel} (${pctDiff(spot, poc) >= 0 ? '+' : ''}${pctDiff(spot, poc).toFixed(2)}% vs POC).`,
    ],
    hasData: true,
    poc,
    vah,
    val,
    positionLabel,
    bins,
    hvnLevels,
    lvnLevels,
    totalVolume: Math.round(totalVolume),
  };
}

// 6. Multi-Timeframe Engine
export function analyzeMultiTimeframe(params: {
  c5m: QuantCandle[];
  c15m: QuantCandle[];
  c1h: QuantCandle[];
  c4h: QuantCandle[];
}): MultiTimeframeResult {
  const evalTf = (tf: MtfRow['tf'], bars: QuantCandle[]): MtfRow => {
    const valid = bars.filter((b) => Number.isFinite(b.close) && b.close > 0);
    if (valid.length < 18) {
      return { tf, trend: 'Neutral', emaState: 'Flat', rsi14: 50, closeVsEma20Pct: 0, barCount: valid.length };
    }
    const closes = valid.map((b) => b.close);
    const e20 = calcEma(closes, 20).at(-1) ?? closes.at(-1)!;
    const e50 = calcEma(closes, Math.min(50, Math.max(24, Math.floor(closes.length * 0.7)))).at(-1) ?? closes.at(-1)!;
    const last = closes.at(-1)!;
    const rsi = calcRsi(closes, 14).at(-1) ?? 50;
    const emaState: MtfRow['emaState'] = e20 > e50 ? 'EMA 20 > 50' : e20 < e50 ? 'EMA 20 < 50' : 'Flat';
    const trend: MtfRow['trend'] =
      last > e20 && e20 > e50 ? 'Bullish' : last < e20 && e20 < e50 ? 'Bearish' : last > e50 && e20 >= e50 ? 'Bullish' : last < e50 && e20 <= e50 ? 'Bearish' : 'Neutral';
    return {
      tf,
      trend,
      emaState,
      rsi14: Math.round(rsi),
      closeVsEma20Pct: pctDiff(last, e20),
      barCount: valid.length,
    };
  };

  const rows: MtfRow[] = [
    evalTf('5M', params.c5m),
    evalTf('15M', params.c15m),
    evalTf('1H', params.c1h),
    evalTf('4H', params.c4h),
  ];
  const alignedBull = rows.filter((r) => r.trend === 'Bullish').length;
  const alignedBear = rows.filter((r) => r.trend === 'Bearish').length;
  const hasData = rows.some((r) => r.barCount >= 18);
  const core5m15m1h = rows.slice(0, 3);
  const all3Bull = core5m15m1h.every((r) => r.trend === 'Bullish');
  const all3Bear = core5m15m1h.every((r) => r.trend === 'Bearish');

  const signal: ModuleSignal = all3Bull ? 'BUY' : all3Bear ? 'SELL' : 'WAIT';
  return {
    id: 'mtf',
    name: 'Multi-Timeframe',
    shortName: 'MTF',
    signal,
    checksPassed: signal === 'BUY' ? alignedBull : signal === 'SELL' ? alignedBear : Math.max(alignedBull, alignedBear),
    checksTotal: 4,
    summary: all3Bull
      ? `5M, 15M, and 1H all align bullish (${alignedBull}/4 timeframes up).`
      : all3Bear
        ? `5M, 15M, and 1H all align bearish (${alignedBear}/4 timeframes down).`
        : `Timeframes diverge (${alignedBull} bullish · ${alignedBear} bearish); strict 5M+15M+1H lock active.`,
    evidence: rows.map(
      (r) => `${r.tf}: ${r.trend} (${r.emaState}, RSI ${r.rsi14}, ${r.barCount} bars).`
    ),
    hasData,
    rows,
    alignedBull,
    alignedBear,
  };
}

// 7. Pattern Recognition Engine
export function analyzePatterns(bars: QuantCandle[], prec: number): PatternsResult {
  const hasData = bars.length >= 20;
  if (!hasData) {
    return {
      id: 'patterns',
      name: 'Pattern Recognition',
      shortName: 'Patterns',
      signal: 'WAIT',
      checksPassed: 0,
      checksTotal: 2,
      summary: 'Waiting for candles to scan candlestick and geometric chart formations.',
      evidence: [],
      hasData: false,
      detected: [],
    };
  }
  const detected: DetectedPatternItem[] = [];
  const a = bars[bars.length - 1];
  const b = bars[bars.length - 2];
  const c = bars[bars.length - 3];

  const aRng = Math.max(1e-8, a.high - a.low);
  const aBody = Math.abs(a.close - a.open);
  const aUpper = Math.max(0, a.high - Math.max(a.open, a.close));
  const aLower = Math.max(0, Math.min(a.open, a.close) - a.low);
  const bBody = Math.abs(b.close - b.open);

  if (a.close > a.open && b.close < b.open && a.close >= b.open && a.open <= b.close && aBody > bBody * 0.9) {
    detected.push({
      name: 'Bullish Engulfing',
      category: 'Candlestick',
      bias: 'Bullish',
      detail: 'Active green body completely engulfs the prior red bar.',
      invalidation: roundTo(Math.min(a.low, b.low), prec),
      glyph: 'engulf',
    });
  } else if (a.close < a.open && b.close > b.open && a.open >= b.close && a.close <= b.open && aBody > bBody * 0.9) {
    detected.push({
      name: 'Bearish Engulfing',
      category: 'Candlestick',
      bias: 'Bearish',
      detail: 'Active red body completely engulfs the prior green bar.',
      invalidation: roundTo(Math.max(a.high, b.high), prec),
      glyph: 'engulf',
    });
  }

  if (aLower >= aBody * 2 && aUpper <= aBody * 0.8 && aLower / aRng >= 0.55) {
    detected.push({
      name: 'Bullish Hammer / Pin Bar',
      category: 'Candlestick',
      bias: 'Bullish',
      detail: `Long lower rejection wick (${Math.round((aLower / aRng) * 100)}% of bar range).`,
      invalidation: roundTo(a.low, prec),
      glyph: 'pin',
    });
  } else if (aUpper >= aBody * 2 && aLower <= aBody * 0.8 && aUpper / aRng >= 0.55) {
    detected.push({
      name: 'Shooting Star / Rejection',
      category: 'Candlestick',
      bias: 'Bearish',
      detail: `Long upper rejection wick (${Math.round((aUpper / aRng) * 100)}% of bar range).`,
      invalidation: roundTo(a.high, prec),
      glyph: 'pin',
    });
  }

  if (aBody / aRng <= 0.14) {
    detected.push({
      name: 'Doji Indecision',
      category: 'Candlestick',
      bias: 'Neutral',
      detail: `Tiny body (${Math.round((aBody / aRng) * 100)}%) reflects balanced orderflow.`,
      invalidation: null,
      glyph: 'doji',
    });
  }

  if (a.high <= b.high && a.low >= b.low) {
    detected.push({
      name: 'Inside Bar Compression',
      category: 'Candlestick',
      bias: 'Neutral',
      detail: `Contained inside prior range (${roundTo(b.low, prec).toFixed(prec)}–${roundTo(b.high, prec).toFixed(prec)}).`,
      invalidation: null,
      glyph: 'inside',
    });
  }

  if (c && c.close < c.open && Math.abs(b.close - b.open) < Math.abs(c.close - c.open) * 0.45 && a.close > a.open && a.close > (c.open + c.close) / 2) {
    detected.push({
      name: 'Morning Star',
      category: 'Candlestick',
      bias: 'Bullish',
      detail: 'Three-bar bearish exhaustion reversing above prior midpoint.',
      invalidation: roundTo(Math.min(a.low, b.low, c.low), prec),
      glyph: 'star',
    });
  } else if (c && c.close > c.open && Math.abs(b.close - b.open) < Math.abs(c.close - c.open) * 0.45 && a.close < a.open && a.close < (c.open + c.close) / 2) {
    detected.push({
      name: 'Evening Star',
      category: 'Candlestick',
      bias: 'Bearish',
      detail: 'Three-bar bullish exhaustion reversing below prior midpoint.',
      invalidation: roundTo(Math.max(a.high, b.high, c.high), prec),
      glyph: 'star',
    });
  }

  const structPatterns = detectProChartPatterns(toTerminalCandles(bars));
  for (const p of structPatterns.slice(-4)) {
    const glyph: DetectedPatternItem['glyph'] = p.name.includes('Double')
      ? 'double'
      : p.name.includes('Head')
        ? 'hs'
        : p.name.includes('Flag')
          ? 'flag'
          : 'wedge';
    detected.push({
      name: p.name,
      category: 'Chart Structure',
      bias: p.bias,
      detail: `Geometric ${p.bias.toLowerCase()} formation detected on real OHLCV pivots.`,
      invalidation: roundTo(p.badgePoint.price, prec),
      glyph,
    });
  }

  const bullCount = detected.filter((d) => d.bias === 'Bullish').length;
  const bearCount = detected.filter((d) => d.bias === 'Bearish').length;
  const signal: ModuleSignal = bullCount > bearCount ? 'BUY' : bearCount > bullCount ? 'SELL' : 'WAIT';

  return {
    id: 'patterns',
    name: 'Pattern Recognition',
    shortName: 'Patterns',
    signal,
    checksPassed: Math.max(bullCount, bearCount),
    checksTotal: Math.max(1, detected.length),
    summary:
      detected.length === 0
        ? 'No decisive candlestick or chart structure formation on the active bars.'
        : `${detected.length} active formation(s): ${bullCount} bullish · ${bearCount} bearish.`,
    evidence: detected.slice(0, 4).map((d) => `${d.name} (${d.bias}) — ${d.detail}`),
    hasData: true,
    detected,
  };
}

// 8. Support / Resistance Engine
export function analyzeSupportResistance(
  bars: QuantCandle[],
  bars1h: QuantCandle[],
  spot: number,
  prec: number
): SupportResistanceResult {
  const hasData = bars.length >= 20 && spot > 0;
  if (!hasData) {
    return {
      id: 'supportResistance',
      name: 'Support / Resistance',
      shortName: 'S/R Levels',
      signal: 'WAIT',
      checksPassed: 0,
      checksTotal: 3,
      summary: 'Waiting for pivots to map support, resistance, and daily pivot points.',
      evidence: [],
      hasData: false,
      levels: [],
      pivot: 0,
      r1: 0,
      r2: 0,
      s1: 0,
      s2: 0,
      pdh: null,
      pdl: null,
      nearestSupport: null,
      nearestResistance: null,
    };
  }
  const refBars = bars1h.length >= 24 ? bars1h.slice(-24) : bars.slice(-48);
  const pdh = roundTo(Math.max(...refBars.map((b) => b.high)), prec);
  const pdl = roundTo(Math.min(...refBars.map((b) => b.low)), prec);
  const pdc = refBars.at(-1)!.close;
  const pivot = roundTo((pdh + pdl + pdc) / 3, prec);
  const r1 = roundTo(2 * pivot - pdl, prec);
  const s1 = roundTo(2 * pivot - pdh, prec);
  const r2 = roundTo(pivot + (pdh - pdl), prec);
  const s2 = roundTo(pivot - (pdh - pdl), prec);

  const tBars = toTerminalCandles(bars);
  const { highs, lows } = findStrictSwings(tBars, 2, 2);
  const tol = spot * 0.0018;
  const clusters: Array<{ priceSum: number; count: number; kind: 'Resistance' | 'Support'; source: string }> = [];
  const pushPivot = (price: number, kind: 'Resistance' | 'Support') => {
    const found = clusters.find((c) => Math.abs(c.priceSum / c.count - price) <= tol);
    if (found) {
      found.priceSum += price;
      found.count += 1;
    } else {
      clusters.push({ priceSum: price, count: 1, kind, source: 'Swing Cluster' });
    }
  };
  for (const h of highs.slice(-18)) pushPivot(h.price, 'Resistance');
  for (const l of lows.slice(-18)) pushPivot(l.price, 'Support');

  const rawLevels: SrLevelItem[] = [
    { price: r2, kind: 'Resistance', source: 'Pivot R2', touches: 1, distancePct: pctDiff(r2, spot) },
    { price: r1, kind: 'Resistance', source: 'Pivot R1', touches: 1, distancePct: pctDiff(r1, spot) },
    { price: pdh, kind: 'Resistance', source: '24H High', touches: 1, distancePct: pctDiff(pdh, spot) },
    { price: pivot, kind: 'Pivot', source: 'Daily Pivot', touches: 1, distancePct: pctDiff(pivot, spot) },
    { price: pdl, kind: 'Support', source: '24H Low', touches: 1, distancePct: pctDiff(pdl, spot) },
    { price: s1, kind: 'Support', source: 'Pivot S1', touches: 1, distancePct: pctDiff(s1, spot) },
    { price: s2, kind: 'Support', source: 'Pivot S2', touches: 1, distancePct: pctDiff(s2, spot) },
    ...clusters
      .filter((c) => c.count >= 2)
      .slice(0, 4)
      .map((c) => {
        const p = roundTo(c.priceSum / c.count, prec);
        return {
          price: p,
          kind: p >= spot ? ('Resistance' as const) : ('Support' as const),
          source: 'Swing Cluster',
          touches: c.count,
          distancePct: pctDiff(p, spot),
        };
      }),
  ];

  const deduped = rawLevels
    .sort((a, b) => b.price - a.price)
    .filter((lvl, idx, arr) => idx === 0 || Math.abs(lvl.price - arr[idx - 1].price) > spot * 0.0006);

  const supports = deduped.filter((l) => l.price < spot).sort((a, b) => b.price - a.price);
  const resistances = deduped.filter((l) => l.price > spot).sort((a, b) => a.price - b.price);
  const nearestSupport = supports[0]?.price ?? null;
  const nearestResistance = resistances[0]?.price ?? null;
  const supDist = nearestSupport ? Math.abs(pctDiff(nearestSupport, spot)) : 99;
  const resDist = nearestResistance ? Math.abs(pctDiff(nearestResistance, spot)) : 99;

  const signal: ModuleSignal =
    supDist <= 0.25 && supDist < resDist ? 'BUY' : resDist <= 0.25 && resDist < supDist ? 'SELL' : 'WAIT';

  return {
    id: 'supportResistance',
    name: 'Support / Resistance',
    shortName: 'S/R Levels',
    signal,
    checksPassed: signal === 'WAIT' ? 1 : 2,
    checksTotal: 3,
    summary:
      signal === 'BUY'
        ? `Testing key support at ${nearestSupport?.toFixed(prec)}; watch for bounce confirmation.`
        : signal === 'SELL'
          ? `Testing key resistance at ${nearestResistance?.toFixed(prec)}; watch for rejection.`
          : `Trading in open space between ${nearestSupport?.toFixed(prec) ?? '--'} and ${nearestResistance?.toFixed(prec) ?? '--'}.`,
    evidence: [
      `Daily Pivot: ${pivot.toFixed(prec)} (24H H: ${pdh.toFixed(prec)} / L: ${pdl.toFixed(prec)}).`,
      nearestSupport ? `Nearest floor: ${nearestSupport.toFixed(prec)} (${pctDiff(nearestSupport, spot).toFixed(2)}%).` : 'No close support below.',
      nearestResistance ? `Nearest ceiling: ${nearestResistance.toFixed(prec)} (+${pctDiff(nearestResistance, spot).toFixed(2)}%).` : 'No close resistance above.',
    ],
    hasData: true,
    levels: deduped.slice(0, 10),
    pivot,
    r1,
    r2,
    s1,
    s2,
    pdh,
    pdl,
    nearestSupport,
    nearestResistance,
  };
}

// 9. Volatility Engine
export function analyzeVolatility(bars: QuantCandle[], spot: number, prec: number): VolatilityResult {
  const hasData = bars.length >= 24 && spot > 0;
  if (!hasData) {
    return {
      id: 'volatility',
      name: 'Volatility',
      shortName: 'Volatility',
      signal: 'WAIT',
      checksPassed: 0,
      checksTotal: 2,
      summary: 'Waiting for candles to measure ATR, Bollinger squeeze, and realized volatility.',
      evidence: [],
      hasData: false,
      atr14: 0,
      atrPct: 0,
      bbWidthPct: 0,
      bbWidthPercentile: 50,
      realizedVolAnnualPct: 0,
      currentBarRangePct: 0,
      avgBarRangePct: 0,
      regime: 'Normal',
      rangeSparkline: [],
    };
  }
  const atr14 = roundTo(calcAtr14(bars, spot, prec), prec);
  const atrPct = (atr14 / spot) * 100;
  const closes = bars.map((b) => b.close);
  const bbWidths: number[] = [];
  for (let i = 20; i <= closes.length; i += 1) {
    const win = closes.slice(i - 20, i);
    const mean = win.reduce((a, b) => a + b, 0) / 20;
    const std = Math.sqrt(win.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / 20);
    bbWidths.push(mean > 0 ? ((std * 4) / mean) * 100 : 0);
  }
  const curBbWidth = bbWidths.at(-1) ?? 0;
  const sampleWidths = bbWidths.slice(-60);
  const belowCount = sampleWidths.filter((w) => w <= curBbWidth).length;
  const bbWidthPercentile = Math.round((belowCount / Math.max(1, sampleWidths.length)) * 100);

  const rets: number[] = [];
  for (let i = Math.max(1, closes.length - 30); i < closes.length; i += 1) {
    if (closes[i - 1] > 0 && closes[i] > 0) rets.push(Math.log(closes[i] / closes[i - 1]));
  }
  const rMean = rets.reduce((a, b) => a + b, 0) / Math.max(1, rets.length);
  const rStd = Math.sqrt(rets.reduce((a, b) => a + Math.pow(b - rMean, 2), 0) / Math.max(1, rets.length));
  const realizedVolAnnualPct = rStd * Math.sqrt(96 * 252) * 100;

  const ranges = bars.slice(-24).map((b) => ((b.high - b.low) / Math.max(1e-8, b.close)) * 100);
  const avgBarRangePct = ranges.reduce((a, b) => a + b, 0) / Math.max(1, ranges.length);
  const currentBarRangePct = ranges.at(-1) ?? 0;

  const regime: VolatilityResult['regime'] =
    bbWidthPercentile <= 20
      ? 'Squeeze'
      : bbWidthPercentile >= 88
        ? 'Extreme'
        : bbWidthPercentile >= 68
          ? 'Elevated'
          : 'Normal';

  return {
    id: 'volatility',
    name: 'Volatility',
    shortName: 'Volatility',
    signal: 'WAIT', // Volatility describes regime & risk expansion, not trade direction
    checksPassed: regime === 'Normal' || regime === 'Elevated' ? 2 : 1,
    checksTotal: 2,
    summary:
      regime === 'Squeeze'
        ? `Volatility compression (${bbWidthPercentile}th pct) signals an impending breakout.`
        : regime === 'Extreme'
          ? `Extreme expansion (${bbWidthPercentile}th pct); tighten sizing and avoid chasing.`
          : `${regime} volatility regime (${atrPct.toFixed(2)}% ATR / bar).`,
    evidence: [
      `ATR(14): ${atr14.toFixed(prec)} (${atrPct.toFixed(3)}% of spot).`,
      `Bollinger bandwidth: ${curBbWidth.toFixed(2)}% (${bbWidthPercentile}th percentile of last 60 bars).`,
      `Current bar range ${currentBarRangePct.toFixed(2)}% vs 24-bar avg ${avgBarRangePct.toFixed(2)}%.`,
    ],
    hasData: true,
    atr14,
    atrPct,
    bbWidthPct: curBbWidth,
    bbWidthPercentile,
    realizedVolAnnualPct,
    currentBarRangePct,
    avgBarRangePct,
    regime,
    rangeSparkline: ranges,
  };
}

// 10. News & Fundamental Engine (real /api/calendar-impact + live DXY)
export function analyzeNewsFundamental(params: {
  symbol: SmcSymbol;
  dxyPrice: number | null;
  dxyChangePct: number;
  calendarEvents: EnrichedCalendarEvent[];
}): NewsFundamentalResult {
  const { symbol, dxyPrice, dxyChangePct, calendarEvents } = params;
  const relevantCurrencies = SYMBOL_CURRENCIES[symbol] ?? ['USD'];
  const now = Date.now();
  const displayPair = formatDisplaySymbol(symbol);

  const filtered = calendarEvents
    .filter((ev) => {
      const ccy = ev.currency.toUpperCase();
      return relevantCurrencies.includes(ccy) || ev.impact === 'High';
    })
    .slice(0, 8);

  const blackoutEv = filtered.find((ev) => {
    if (ev.impact !== 'High') return false;
    const diffMin = (ev.timestampMs - now) / 60_000;
    return diffMin >= -25 && diffMin <= 30;
  });

  const releasedRelevant = filtered.filter((e) => e.status === 'released' && e.outcomeBias !== 'Neutral');
  const pairSignalVotes = { bull: 0, bear: 0 };
  for (const ev of releasedRelevant) {
    const match = ev.pairSignals.find((p) => p.pair.toUpperCase().replace('/', '') === symbol.replace('/', ''));
    const dir = match?.direction ?? ev.outcomeBias;
    if (dir === 'Bullish') pairSignalVotes.bull += 1;
    else if (dir === 'Bearish') pairSignalVotes.bear += 1;
  }

  let dxyImpactNote = 'Live DXY quote loading.';
  let dxyBias: ModuleSignal = 'WAIT';
  if (dxyPrice !== null && Number.isFinite(dxyPrice)) {
    const usdInverse = symbol === 'XAUUSD' || symbol === 'XAGUSD' || symbol === 'EURUSD' || symbol === 'GBPUSD' || symbol === 'USOIL' || symbol === 'BTCUSDT' || symbol === 'ETHUSDT' || symbol === 'SOLUSDT';
    if (Math.abs(dxyChangePct) >= 0.15) {
      const dxyUp = dxyChangePct > 0;
      dxyBias = usdInverse ? (dxyUp ? 'SELL' : 'BUY') : dxyUp ? 'BUY' : 'SELL';
      dxyImpactNote = `DXY ${dxyPrice.toFixed(2)} (${dxyChangePct >= 0 ? '+' : ''}${dxyChangePct.toFixed(2)}%) creates ${dxyBias === 'BUY' ? 'tailwinds' : 'headwinds'} for ${displayPair}.`;
    } else {
      dxyImpactNote = `DXY steady at ${dxyPrice.toFixed(2)} (${dxyChangePct >= 0 ? '+' : ''}${dxyChangePct.toFixed(2)}%). Neutral USD pressure.`;
    }
  }

  const macroBull = pairSignalVotes.bull > pairSignalVotes.bear;
  const macroBear = pairSignalVotes.bear > pairSignalVotes.bull;
  const signal: ModuleSignal = blackoutEv
    ? 'WAIT'
    : macroBull && dxyBias !== 'SELL'
      ? 'BUY'
      : macroBear && dxyBias !== 'BUY'
        ? 'SELL'
        : dxyBias;

  const hasData = calendarEvents.length > 0 || dxyPrice !== null;

  return {
    id: 'newsFundamental',
    name: 'News & Fundamental',
    shortName: 'News / Macro',
    signal,
    checksPassed: blackoutEv ? 0 : signal === 'WAIT' ? 1 : 2,
    checksTotal: 2,
    summary: blackoutEv
      ? `High-impact event blackout: ${blackoutEv.title} (${blackoutEv.currency}). Wait for release volatility to settle.`
      : signal === 'BUY'
        ? `Macro flow and DXY favor upside pressure on ${displayPair}.`
        : signal === 'SELL'
          ? `Macro flow and DXY favor downside pressure on ${displayPair}.`
          : `No dominant macro catalyst right now for ${displayPair}.`,
    evidence: [
      dxyImpactNote,
      filtered.length > 0
        ? `Tracking ${filtered.length} live macro events (${filtered.filter((e) => e.impact === 'High').length} high impact).`
        : 'Live economic calendar feed is connecting.',
    ],
    hasData,
    dxyPrice,
    dxyChangePct,
    blackoutActive: Boolean(blackoutEv),
    blackoutEventTitle: blackoutEv?.title ?? null,
    relevantCurrencies,
    events: filtered.map((e) => ({
      id: e.id,
      title: e.title,
      currency: e.currency,
      impact: e.impact,
      status: e.status,
      actual: e.actual,
      forecast: e.forecast,
      previous: e.previous,
      outcomeBias: e.outcomeBias,
      dateIso: e.dateIso,
      source: e.source,
    })),
    dxyImpactNote,
  };
}

// 11. Risk Management Engine
export function analyzeRiskManagement(params: {
  symbol: SmcSymbol;
  walletBalance: number;
  metrics?: DemoAccountMetrics | null;
  openPositions: DemoPosition[];
  entry: number;
  sl: number;
  tp1: number;
  tp2: number;
  riskPct: number;
  isWeekendClosed: boolean;
}): RiskManagementResult {
  const { symbol, walletBalance, metrics, openPositions, entry, sl, tp1, tp2, riskPct, isWeekendClosed } = params;
  const safeBal = Math.max(0, Number.isFinite(walletBalance) ? walletBalance : 0);
  const equity = metrics?.equity ?? safeBal;
  const safeRiskPct = clamp(riskPct, 0.25, 5);
  const riskUsd = Math.floor(safeBal * safeRiskPct + 1e-9) / 100;
  const slDist = Math.abs(entry - sl);
  const tp1Dist = Math.abs(tp1 - entry);
  const tp2Dist = Math.abs(tp2 - entry);
  const recommendedLot = computeScaledLot(symbol, safeBal, riskUsd, slDist);
  const requiredMargin = entry > 0 ? calcRequiredMargin(symbol, recommendedLot, entry, 100) : 0;
  const freeMargin = metrics?.freeMargin ?? Math.max(0, equity - requiredMargin);
  const openExposureLots = openPositions.reduce((s, p) => s + p.lots, 0);
  const floatingPnl = metrics?.floatingPnl ?? 0;
  const rrTp1 = slDist > 0 ? tp1Dist / slDist : 0;
  const rrTp2 = slDist > 0 ? tp2Dist / slDist : 0;
  const spec = DEMO_SYMBOL_SPECS[symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
  const potentialLossUsd = slDist > 0 ? Math.min(riskUsd, Math.max(riskUsd * 0.5, slDist * spec.contractSize * recommendedLot * (symbol === 'XAUUSD' && slDist > 2 ? 0.1 : 1))) : riskUsd;
  const potentialProfitTp1Usd = rrTp1 * potentialLossUsd;
  const potentialProfitTp2Usd = rrTp2 * potentialLossUsd;
  const marginOk = safeBal > 0 && freeMargin >= requiredMargin * 0.8;
  const rrOk = rrTp1 >= 1.5;
  const executionAllowed = !isWeekendClosed && safeBal >= 1 && marginOk && rrOk;

  return {
    id: 'riskManagement',
    name: 'Risk Management',
    shortName: 'Risk',
    signal: executionAllowed ? 'WAIT' : 'WAIT', // Risk gates execution without biasing direction
    checksPassed: [safeBal >= 1, marginOk, rrOk, !isWeekendClosed].filter(Boolean).length,
    checksTotal: 4,
    summary: executionAllowed
      ? `Position sized at ${recommendedLot.toFixed(2)} Lot (${safeRiskPct.toFixed(1)}% = $${riskUsd.toFixed(2)} risk, 1:${rrTp2.toFixed(1)} max R:R).`
      : isWeekendClosed
        ? 'Market closed for weekend; execution paused.'
        : 'Risk checks require attention before executing a live trade.',
    evidence: [
      `Wallet $${safeBal.toFixed(2)} · Risk ${safeRiskPct.toFixed(1)}% = $${riskUsd.toFixed(2)} · Lot ${recommendedLot.toFixed(2)}.`,
      `Reward-to-Risk: 1:${rrTp1.toFixed(2)} (TP1) · 1:${rrTp2.toFixed(2)} (TP2).`,
      `Open exposure: ${openPositions.length} position(s) (${openExposureLots.toFixed(2)} lots, floating ${floatingPnl >= 0 ? '+' : ''}$${floatingPnl.toFixed(2)}).`,
    ],
    hasData: safeBal > 0,
    walletBalance: safeBal,
    equity,
    riskPct: safeRiskPct,
    riskUsd,
    recommendedLot,
    requiredMargin,
    freeMargin,
    marginLevelPct: metrics?.marginLevelPct ?? null,
    openPositionsCount: openPositions.length,
    openExposureLots,
    floatingPnl,
    slDistance: slDist,
    rrTp1,
    rrTp2,
    potentialLossUsd: riskUsd,
    potentialProfitTp1Usd,
    potentialProfitTp2Usd,
    executionAllowed,
  };
}

// MASTER AI — Evidence-based synthesis across ALL 12 independent engines
export function runMasterAiTerminal(params: {
  symbol: SmcSymbol;
  candles5m: QuantCandle[];
  candles15m: QuantCandle[];
  candles1h: QuantCandle[];
  candles4h: QuantCandle[];
  liveSpot: number | null;
  dxyPrice: number | null;
  dxyChangePct: number;
  whaleFlow: WhaleFlowSnapshot | null;
  calendarEvents: EnrichedCalendarEvent[];
  walletBalance: number;
  metrics?: DemoAccountMetrics | null;
  openPositions: DemoPosition[];
  riskPct?: number;
}): MasterAiSynthesis {
  const {
    symbol,
    candles5m,
    candles15m,
    candles1h,
    candles4h,
    liveSpot,
    dxyPrice,
    dxyChangePct,
    whaleFlow,
    calendarEvents,
    walletBalance,
    metrics = null,
    openPositions,
    riskPct = 1.5,
  } = params;

  const prec = DEMO_SYMBOL_SPECS[symbol]?.precision ?? 2;
  const displaySymbol = formatDisplaySymbol(symbol);
  const isWeekendClosed = isWeekendForSymbol(symbol);
  const valid5m = candles5m.filter((b) => Number.isFinite(b.close) && b.close > 0);
  const valid15m = candles15m.filter((b) => Number.isFinite(b.close) && b.close > 0);
  const valid1h = candles1h.filter((b) => Number.isFinite(b.close) && b.close > 0);
  const valid4h = candles4h.filter((b) => Number.isFinite(b.close) && b.close > 0);

  const effectiveSpot =
    liveSpot !== null && Number.isFinite(liveSpot) && liveSpot > 0
      ? liveSpot
      : valid15m.at(-1)?.close ?? null;
  const spot = effectiveSpot ?? 0;
  const hasData = spot > 0 && valid15m.length >= 12;

  const priceAction = analyzePriceAction(valid15m, prec);
  const smcIct = analyzeSmcIct(valid15m, valid1h, spot, prec);
  const indicators = analyzeIndicators(valid15m, spot, prec);
  const liquidity = analyzeLiquidity(valid15m, spot, prec);
  const volumeProfile = analyzeVolumeProfile(valid15m, spot, prec);
  const mtf = analyzeMultiTimeframe({ c5m: valid5m, c15m: valid15m, c1h: valid1h, c4h: valid4h });
  const patterns = analyzePatterns(valid15m, prec);
  const supportResistance = analyzeSupportResistance(valid15m, valid1h, spot, prec);
  const volatility = analyzeVolatility(valid15m, spot, prec);
  const newsFundamental = analyzeNewsFundamental({ symbol, dxyPrice, dxyChangePct, calendarEvents });

  const directionalCandidates = [
    priceAction,
    smcIct,
    indicators,
    liquidity,
    volumeProfile,
    mtf,
    patterns,
    supportResistance,
    newsFundamental,
  ];
  const prelimBuy = directionalCandidates.filter((m) => m.signal === 'BUY').length;
  const prelimSell = directionalCandidates.filter((m) => m.signal === 'SELL').length;
  const prelimSide: 'BUY' | 'SELL' = prelimBuy >= prelimSell ? 'BUY' : 'SELL';

  const atr = volatility.atr14 > 0 ? volatility.atr14 : calcAtr14(valid15m, spot, prec);
  const dirSign = prelimSide === 'BUY' ? 1 : -1;
  const pullbackAnchor =
    hasData && Math.abs(spot - indicators.ema20) <= atr * 1.5 && indicators.ema20 > 0
      ? spot * 0.55 + indicators.ema20 * 0.45
      : spot;
  const entry = roundTo(pullbackAnchor, prec);
  const slDist = Math.max(Math.pow(10, -prec) * 6, atr * 1.25);
  const tp1Dist = slDist * 1.8;
  const tp2Dist = slDist * 3.0;
  const sl = roundTo(Math.max(Math.pow(10, -prec), entry - dirSign * slDist), prec);
  const tp1 = roundTo(Math.max(Math.pow(10, -prec), entry + dirSign * tp1Dist), prec);
  const tp2 = roundTo(Math.max(Math.pow(10, -prec), entry + dirSign * tp2Dist), prec);

  const xRayRaw = runCandleXrayEngine({
    symbol,
    precision: prec,
    candles15m: valid15m,
    liveSpot: effectiveSpot,
    tradeSide: prelimSide,
    sniperEntry: entry,
    sl,
    tp1,
    atr,
    newsAlert: newsFundamental.blackoutActive,
    isChoppy: volatility.regime === 'Squeeze',
    masterCanExecute: false,
    whaleFlow,
  });

  const xRaySignal: ModuleSignal =
    xRayRaw.buyersPct >= 58 ? 'BUY' : xRayRaw.sellersPct >= 58 ? 'SELL' : 'WAIT';
  const candleXray: CandleXrayModuleResult = {
    id: 'candleXray',
    name: 'Candle X-Ray',
    shortName: 'X-Ray',
    signal: xRaySignal,
    checksPassed: xRayRaw.entryChecklistPassed,
    checksTotal: 3,
    summary: `${xRayRaw.buyersPct}% buyers vs ${xRayRaw.sellersPct}% sellers (${xRayRaw.volRatio.toFixed(2)}x volume).`,
    evidence: [
      xRayRaw.isRealOrderflow
        ? `Live @aggTrade orderflow: ${xRayRaw.largeBuyerCount} large buys vs ${xRayRaw.largeSellerCount} large sells.`
        : `Candle delta model: ${xRayRaw.buyersPct}% buyers vs ${xRayRaw.sellersPct}% sellers.`,
      `Flow classification: ${xRayRaw.flowLabelHi}`,
      `Volume ratio: ${xRayRaw.volRatio.toFixed(2)}x average.`,
    ],
    hasData: valid15m.length >= 12,
    xRay: xRayRaw,
  };

  const riskManagement = analyzeRiskManagement({
    symbol,
    walletBalance,
    metrics,
    openPositions,
    entry,
    sl,
    tp1,
    tp2,
    riskPct,
    isWeekendClosed,
  });

  const orderedModules: BaseModuleResult[] = [
    priceAction,
    smcIct,
    indicators,
    liquidity,
    volumeProfile,
    mtf,
    candleXray,
    patterns,
    supportResistance,
    volatility,
    newsFundamental,
    riskManagement,
  ];

  const buyVotes = orderedModules.filter((m) => m.signal === 'BUY').length;
  const sellVotes = orderedModules.filter((m) => m.signal === 'SELL').length;
  const waitVotes = orderedModules.length - buyVotes - sellVotes;

  const mtfAgrees =
    prelimSide === 'BUY' ? mtf.signal !== 'SELL' : mtf.signal !== 'BUY';
  const consensusClear =
    (prelimSide === 'BUY' && buyVotes >= 5 && buyVotes >= sellVotes + 3) ||
    (prelimSide === 'SELL' && sellVotes >= 5 && sellVotes >= buyVotes + 3);
  const volSafe = volatility.regime !== 'Extreme';

  const gateChecks = [
    { label: 'Market Open', passed: !isWeekendClosed, detail: isWeekendClosed ? 'Weekend closed' : 'Live PrimeXBT session' },
    { label: 'Macro Clear', passed: !newsFundamental.blackoutActive, detail: newsFundamental.blackoutActive ? newsFundamental.blackoutEventTitle ?? 'High-impact window' : 'No blackout event' },
    { label: 'Module Consensus', passed: consensusClear, detail: `${buyVotes} BUY · ${sellVotes} SELL · ${waitVotes} WAIT` },
    { label: 'MTF Alignment', passed: mtfAgrees, detail: `${mtf.alignedBull} bull / ${mtf.alignedBear} bear` },
    { label: 'Volatility Regime', passed: volSafe, detail: `${volatility.regime} (${volatility.bbWidthPercentile}th pct)` },
    { label: 'Risk Ready', passed: riskManagement.executionAllowed, detail: `${riskManagement.recommendedLot.toFixed(2)} Lot · $${riskManagement.riskUsd.toFixed(2)} risk` },
  ];

  const allGatesPass = hasData && gateChecks.every((g) => g.passed);
  const verdict: ModuleSignal = allGatesPass ? prelimSide : 'WAIT';
  const plannedSide: 'BUY' | 'SELL' = verdict === 'WAIT' ? prelimSide : verdict;
  const alignedVotes = plannedSide === 'BUY' ? buyVotes : sellVotes;

  const evidenceFor = orderedModules
    .filter((m) => m.signal === plannedSide)
    .map((m) => `${m.name}: ${m.summary}`);
  const evidenceAgainst = orderedModules
    .filter((m) => m.signal !== 'WAIT' && m.signal !== plannedSide)
    .map((m) => `${m.name}: ${m.summary}`);

  const summary = isWeekendClosed
    ? `${displaySymbol} is closed for the weekend. Focus live scanning on BTC/USDT, ETH/USDT, or SOL/USDT.`
    : !hasData
      ? `Loading live OHLCV candles for ${displaySymbol}.`
      : verdict === 'BUY'
        ? `Evidence supports BUY on ${displaySymbol}: ${buyVotes}/12 engines bullish, ${sellVotes} bearish, all 6 institutional gates passed.`
        : verdict === 'SELL'
          ? `Evidence supports SELL on ${displaySymbol}: ${sellVotes}/12 engines bearish, ${buyVotes} bullish, all 6 institutional gates passed.`
          : `Master AI holds WAIT on ${displaySymbol}: ${buyVotes} BUY · ${sellVotes} SELL · ${waitVotes} WAIT. Wait for clean multi-engine agreement.`;

  return {
    symbol,
    displaySymbol,
    prec,
    liveSpot: effectiveSpot,
    hasData,
    isWeekendClosed,
    updatedAt: Date.now(),
    verdict,
    plannedSide,
    buyVotes,
    sellVotes,
    waitVotes,
    totalModules: 12,
    alignedVotes,
    entry,
    sl,
    tp1,
    tp2,
    rrTp1: riskManagement.rrTp1,
    rrTp2: riskManagement.rrTp2,
    riskUsd: riskManagement.riskUsd,
    recommendedLot: riskManagement.recommendedLot,
    gateChecks,
    evidenceFor,
    evidenceAgainst,
    summary,
    modules: {
      priceAction,
      smcIct,
      indicators,
      liquidity,
      volumeProfile,
      mtf,
      candleXray,
      patterns,
      supportResistance,
      volatility,
      newsFundamental,
      riskManagement,
    },
    orderedModules,
  };
}
