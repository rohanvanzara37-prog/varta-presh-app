import React, { memo, useCallback, useEffect, useRef } from 'react';
import type { IChartApi, ISeriesApi, Time, UTCTimestamp } from 'lightweight-charts';
import type { ThemeMode } from '../types/news';
import {
  calcBollingerSqueezeTimes,
  calcCvdFootprintEngine,
  calcHtfKeyZones,
  calcIchimokuSeries,
  calcLiquidityMagnetZones,
  calcLuxAlgoEngine,
  calcOrbAndExhaustion,
  calcRsiDivergenceEngine,
  calcSupertrendSeries,
  calcVwapBandsSeries,
  computeVisibleVolumeProfile,
  filterValidCandles,
  type ChartStructureOverlayData,
  type CvdFootprintSummary,
  type HtfKeyZoneItem,
  type IchimokuPoint,
  type LiquidityMagnetPool,
  type LiveTickDeltaEntry,
  type LuxAlgoEngineOutput,
  type OrbExhaustionOutput,
  type RsiDivergenceItem,
  type SupertrendPoint,
  type TerminalCandle,
  type VolumeProfileBucket,
  type VwapBandPoint,
} from '../utils/chartAnalysis';
import {
  DEFAULT_CHART_INDICATOR_SETTINGS,
  type ChartDrawingItem,
  type ChartIndicatorSettings,
  type ElliottWyckoffData,
  type FibConfluenceData,
  type GhostPath,
  type KeyLevelMarkers,
  type LiquidityPool,
  type OrderFlowMetrics,
  type SpikeCatalystMarker,
  type ZoneMitigationItem,
} from '../utils/institutionalEngine';

import {
  getAutoDrawingHandles,
  type AutoDrawingItem,
} from '../utils/autoDrawingsEngine';
import {
  calcAnchoredVwapSeries,
  calcLiquidityVolumeHeatmap,
  calcMtfSmcEngine,
  calcSmtAndMidnightOpen,
  calcSweepAndGoldenPocket,
  detectProChartPatterns,
  type AnchoredVwapOutput,
  type MtfSmcOutput,
  type ProChartPattern,
  type SmtAndMidnightOutput,
  type SweepAndFibOutput,
  type VolumeClusterBand,
} from '../utils/proIndicatorsEngine';
import { getBidAskPrices, type BrokerSimMode } from '../utils/demoAccount';
import type { SmcSymbol } from './ProSmcTerminal';

interface PlacedBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function boxesOverlap(a: PlacedBox, b: PlacedBox, pad = 4): boolean {
  return !(
    a.x2 + pad < b.x1 ||
    a.x1 - pad > b.x2 ||
    a.y2 + pad < b.y1 ||
    a.y1 - pad > b.y2
  );
}

export interface UserTrendline {
  id: string;
  symbol: string;
  t1: UTCTimestamp;
  p1: number;
  t2: UTCTimestamp;
  p2: number;
  color?: string;
}

interface ChartCanvasOverlayProps {
  redrawRef?: React.MutableRefObject<(() => void) | null>;
  chart: IChartApi | null;
  candleSeries: ISeriesApi<'Candlestick', Time> | ISeriesApi<'Line', Time> | null;
  candles: TerminalCandle[];
  candlesRef?: React.MutableRefObject<TerminalCandle[]>;
  onTapAiEntry?: () => void;
  symbol: string;
  timeframe: string;
  structure: ChartStructureOverlayData | null;
  autoDrawings?: AutoDrawingItem[];
  selectedAutoDrawingId?: string | null;
  bbUpper: Array<{ time: UTCTimestamp; value: number }>;
  bbLower: Array<{ time: UTCTimestamp; value: number }>;
  showBollinger: boolean;
  showVolumeProfile: boolean;
  showSupportResistance: boolean;
  showPatterns: boolean;
  showSwingLabels: boolean;
  showBosChoch: boolean;
  showKeyLevels?: boolean;
  showLiquidityPools?: boolean;
  showFibWaves?: boolean;
  showGhostCandles?: boolean;
  showSupertrend?: boolean;
  showIchimoku?: boolean;
  showVwapBands?: boolean;
  showKillzones?: boolean;
  showLuxAlgo?: boolean;
  showCvdFootprint?: boolean;
  showLiquidityMagnet?: boolean;
  showLiquidityHeatmap?: boolean;
  showHtfZones?: boolean;
  showOrbExhaustion?: boolean;
  showSmcLite?: boolean;
  showRsiDivergence?: boolean;
  showProPatterns?: boolean;
  showAnchoredVwap?: boolean;
  showMtfSmc?: boolean;
  showSweepFibZone?: boolean;
  showSmtMidnight?: boolean;
  smtCorrCandles?: TerminalCandle[];
  smtCorrLabel?: string;
  liveDeltaMap?: Map<number, LiveTickDeltaEntry>;
  liveDeltaVersion?: number;
  focusMode?: boolean;
  keyLevels?: KeyLevelMarkers | null;
  liquidityPools?: LiquidityPool[];
  orderFlow?: OrderFlowMetrics | null;
  fibData?: FibConfluenceData | null;
  elliottWyckoff?: ElliottWyckoffData | null;
  zoneMitigations?: ZoneMitigationItem[];
  ghostPath?: GhostPath | null;
  aiTradeSetup?: ChartAiTradeSetupOverlay | null;
  spikeMarkers?: SpikeCatalystMarker[];
  userTrendlines?: UserTrendline[];
  userDrawings?: ChartDrawingItem[];
  selectedUserDrawingId?: string | null;
  liveDrawPreview?: {
    type: Exclude<ChartDrawingItem['type'], never>;
    t1: UTCTimestamp;
    p1: number;
    t2?: UTCTimestamp;
    p2?: number;
    color?: string;
    snappedWick?: boolean;
  } | null;
  hoverMagnetPoint?: {
    time: UTCTimestamp;
    price: number;
    snappedWick?: boolean;
  } | null;
  pendingTrendPoint?: { t1: UTCTimestamp; p1: number } | null;
  pipSize?: number;
  contractSize?: number;
  defaultLot?: number;
  precision: number;
  themeMode: ThemeMode;
  livePrice: number | null;
  livePriceRef?: React.MutableRefObject<number | null>;
  isBullTick: boolean;
  isBullTickRef?: React.MutableRefObject<boolean>;
  simMode?: BrokerSimMode;
  hideBidAskLines?: boolean;
  hideWatermark?: boolean;
  keySupportResistance?: { support: number; resistance: number } | null;
  indicatorSettings?: ChartIndicatorSettings;
}

export interface ChartAiTradeSetupOverlay {
  actionable: boolean;
  direction: 'BUY' | 'SELL' | 'WAIT';
  entry: number | null;
  sl: number | null;
  tp1: number | null;
  tp2: number | null;
  isLocked?: boolean;
}

interface CachedVp {
  key: string;
  buckets: VolumeProfileBucket[];
  pocPrice: number | null;
  vahPrice: number | null;
  valPrice: number | null;
  maxVol: number;
}

const ChartCanvasOverlayInner: React.FC<ChartCanvasOverlayProps> = (props) => {
  const { redrawRef } = props;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const aiEntryBtnRef = useRef<HTMLButtonElement | null>(null);
  const propsRef = useRef<ChartCanvasOverlayProps>(props);
  propsRef.current = props;

  const vpCacheRef = useRef<CachedVp | null>(null);
  const supertrendCacheRef = useRef<{ key: string; points: SupertrendPoint[] } | null>(null);
  const ichimokuCacheRef = useRef<{ key: string; points: IchimokuPoint[] } | null>(null);
  const vwapCacheRef = useRef<{ key: string; points: VwapBandPoint[] } | null>(null);
  const squeezeCacheRef = useRef<{ key: string; map: Map<number, boolean> } | null>(null);
  const luxAlgoCacheRef = useRef<{ key: string; data: LuxAlgoEngineOutput } | null>(null);
  const cvdCacheRef = useRef<{ key: string; data: CvdFootprintSummary } | null>(null);
  const magnetCacheRef = useRef<{ key: string; data: LiquidityMagnetPool[] } | null>(null);
  const htfZoneCacheRef = useRef<{ key: string; data: HtfKeyZoneItem[] } | null>(null);
  const orbCacheRef = useRef<{ key: string; data: OrbExhaustionOutput } | null>(null);
  const rsiDivCacheRef = useRef<{ key: string; data: RsiDivergenceItem[] } | null>(null);
  const proPatternsCacheRef = useRef<{ key: string; data: ProChartPattern[] } | null>(null);
  const anchoredVwapCacheRef = useRef<{ key: string; data: AnchoredVwapOutput } | null>(null);
  const mtfSmcCacheRef = useRef<{ key: string; data: MtfSmcOutput } | null>(null);
  const sweepFibCacheRef = useRef<{ key: string; data: SweepAndFibOutput } | null>(null);
  const volHeatCacheRef = useRef<{ key: string; data: VolumeClusterBand[] } | null>(null);
  const smtCacheRef = useRef<{ key: string; data: SmtAndMidnightOutput } | null>(null);
  const textWidthCacheRef = useRef<Map<string, number>>(new Map());
  const cachedFontKeyRef = useRef<string>('');

  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    const {
      chart,
      candleSeries,
      candles: candlesProp,
      candlesRef,
      onTapAiEntry,
      symbol,
      timeframe,
      structure,
      autoDrawings,
      selectedAutoDrawingId = null,
      bbUpper,
      bbLower,
      showBollinger,
      showVolumeProfile,
      showSupportResistance,
      showPatterns,
      showSwingLabels,
      showBosChoch,
      showKeyLevels = false,
      showLiquidityPools = false,
      showFibWaves = false,
      showGhostCandles = false,
      showSupertrend = false,
      showIchimoku = false,
      showVwapBands = false,
      showKillzones = false,
      showLuxAlgo = false,
      showCvdFootprint = false,
      showLiquidityMagnet = false,
      showLiquidityHeatmap = false,
      showHtfZones = false,
      showOrbExhaustion = false,
      showSmcLite = false,
      showRsiDivergence = false,
      showProPatterns = false,
      showAnchoredVwap = false,
      showMtfSmc = false,
      showSweepFibZone = false,
      showSmtMidnight = false,
      smtCorrCandles = [],
      smtCorrLabel = '',
      liveDeltaMap,
      liveDeltaVersion = 0,
      focusMode = false,
      keyLevels = null,
      liquidityPools = [],
      orderFlow = null,
      fibData = null,
      elliottWyckoff = null,
      zoneMitigations = [],
      ghostPath = null,
      aiTradeSetup = null,
      spikeMarkers = [],
      userTrendlines = [],
      userDrawings = [],
      selectedUserDrawingId = null,
      liveDrawPreview = null,
      hoverMagnetPoint = null,
      pendingTrendPoint = null,
      pipSize = 0.1,
      contractSize = 100,
      defaultLot = 0.1,
      precision,
      themeMode,
      livePrice,
      livePriceRef,
      isBullTick,
      isBullTickRef,
      simMode = 'real',
      hideBidAskLines = false,
      hideWatermark = true,
      keySupportResistance = null,
      indicatorSettings = DEFAULT_CHART_INDICATOR_SETTINGS,
    } = propsRef.current;

    const rawCandles =
      candlesRef?.current && candlesRef.current.length > 0 ? candlesRef.current : candlesProp;
    const candles = filterValidCandles(rawCandles);
    const activeLivePrice = livePriceRef?.current ?? livePrice;
    const activeBullTick = isBullTickRef?.current ?? isBullTick;
    const indCfg = indicatorSettings ?? DEFAULT_CHART_INDICATOR_SETTINGS;

    if (!canvas || !canvas.isConnected || !chart || !candleSeries) {
      if (aiEntryBtnRef.current && aiEntryBtnRef.current.style.display !== 'none') {
        aiEntryBtnRef.current.style.display = 'none';
      }
      return;
    }

    let pane: { width: number; height: number } | null = null;
    try {
      pane = chart.paneSize(0);
    } catch {
      return;
    }
    const parentEl = canvas.parentElement;
    const rawW = pane && pane.width > 0 ? pane.width : (parentEl?.clientWidth ? Math.max(40, parentEl.clientWidth - 78) : 0);
    const rawH = pane && pane.height > 0 ? pane.height : (parentEl?.clientHeight ? Math.max(40, parentEl.clientHeight - 24) : 0);
    if (rawW <= 0 || rawH <= 0) return;

    const width = Math.floor(rawW);
    const height = Math.floor(rawH);
    const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    const isCompactMobile = width < 460;
    const targetW = Math.floor(width * dpr);
    const targetH = Math.floor(height * dpr);

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const styleW = `${width}px`;
    const styleH = `${height}px`;
    if (canvas.style.width !== styleW) canvas.style.width = styleW;
    if (canvas.style.height !== styleH) canvas.style.height = styleH;

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    let ts: ReturnType<IChartApi['timeScale']>;
    try {
      ts = chart.timeScale();
    } catch {
      return;
    }
    const isLight = themeMode === 'light';
    const plotRight = Math.max(40, width);
    const placedBoxes: PlacedBox[] = [];
    const usedRightYs: number[] = [];
    let aiEntryHitBox: PlacedBox | null = null;

    // Subtle Centered Pair Watermark (hidden when requested, e.g. AI Analysis clean canvas)
    if (!hideWatermark) {
      const displayWatermarkPair =
        symbol === 'XAUUSD'
          ? 'XAU/USD'
          : symbol === 'XAGUSD'
            ? 'XAG/USD'
            : symbol === 'EURUSD'
              ? 'EUR/USD'
              : symbol === 'GBPUSD'
                ? 'GBP/USD'
                : symbol === 'USDJPY'
                  ? 'USD/JPY'
                  : symbol === 'AUDUSD'
                    ? 'AUD/USD'
                    : symbol === 'USDCAD'
                      ? 'USD/CAD'
                      : symbol.endsWith('USDT')
                        ? `${symbol.replace('USDT', '')}/USD`
                        : symbol;
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isLight ? 'rgba(51, 65, 85, 0.08)' : 'rgba(248, 250, 252, 0.06)';
      ctx.font = `800 ${Math.min(34, Math.max(18, Math.round(width * 0.05)))}px "Inter", system-ui, sans-serif`;
      ctx.fillText(`${displayWatermarkPair} • ${timeframe.toUpperCase()}`, width * 0.5, height * 0.48);
      ctx.restore();
    }

    const stepSec =
      candles.length >= 2
        ? Math.max(1, Number(candles[candles.length - 1].time) - Number(candles[candles.length - 2].time))
        : 60;

    const toY = (price: number): number | null => {
      const y = candleSeries.priceToCoordinate(price);
      if (y === null || !Number.isFinite(Number(y))) return null;
      return Number(y);
    };

    const visLogicalRange = ts.getVisibleLogicalRange();
    const toX = (time: UTCTimestamp): number | null => {
      const x = ts.timeToCoordinate(time);
      if (x !== null && Number.isFinite(Number(x))) return Number(x);
      if (candles.length > 0) {
        const target = Number(time);
        let logical: number;
        const firstT = Number(candles[0].time);
        const lastIdx = candles.length - 1;
        const lastT = Number(candles[lastIdx].time);
        if (target <= firstT) {
          logical = (target - firstT) / stepSec;
        } else if (target >= lastT) {
          logical = lastIdx + (target - lastT) / stepSec;
        } else {
          let lo = 0;
          let hi = lastIdx;
          while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const mt = Number(candles[mid].time);
            if (mt === target) {
              lo = mid;
              hi = mid;
              break;
            }
            if (mt < target) lo = mid + 1;
            else hi = mid - 1;
          }
          if (lo === hi) {
            logical = lo;
          } else {
            const i0 = Math.max(0, hi);
            const i1 = Math.min(lastIdx, lo);
            const t0 = Number(candles[i0].time);
            const t1 = Number(candles[i1].time);
            const frac = t1 > t0 ? (target - t0) / (t1 - t0) : 0;
            logical = i0 + frac;
          }
        }
        const lx = ts.logicalToCoordinate(logical as never);
        if (lx !== null && Number.isFinite(Number(lx))) return Number(lx);
        if (visLogicalRange) {
          const span = visLogicalRange.to - visLogicalRange.from;
          if (span > 1e-6) {
            return ((logical - visLogicalRange.from) / span) * width;
          }
        }
      }
      return null;
    };

    const liveY = activeLivePrice !== null ? toY(activeLivePrice) : null;
    const clampedLiveCenterY =
      liveY !== null ? Math.max(17, Math.min(Math.max(17, height - 17), liveY)) : null;
    const LIVE_PILL_CLEARANCE = 26;

    const canPlaceRightTag = (y: number, minGap = 18): boolean => {
      if (y < 14 || y > height - 14) return false;
      if (clampedLiveCenterY !== null && Math.abs(y - clampedLiveCenterY) < LIVE_PILL_CLEARANCE) {
        return false;
      }
      const gap = Math.max(16, minGap);
      for (let i = 0; i < usedRightYs.length; i += 1) {
        if (Math.abs(usedRightYs[i] - y) < gap) return false;
      }
      return true;
    };

    const resolveNonBlockingY = (rawY: number, minGap = 26): number => {
      const clamped = Math.max(12, Math.min(height - 12, rawY));
      const guardGap = Math.max(LIVE_PILL_CLEARANCE, minGap);
      if (clampedLiveCenterY === null || Math.abs(clamped - clampedLiveCenterY) >= guardGap) {
        return clamped;
      }
      const above = clampedLiveCenterY - guardGap;
      const below = clampedLiveCenterY + guardGap;
      if (clamped <= clampedLiveCenterY && above >= 12) return above;
      if (below <= height - 12) return below;
      if (above >= 12) return above;
      return clamped;
    };

    const tryPlaceRightTagY = (rawY: number, minGap = 18): number | null => {
      if (rawY < 10 || rawY > height - 10) return null;
      if (canPlaceRightTag(rawY, minGap)) {
        usedRightYs.push(rawY);
        return rawY;
      }
      const step = Math.max(17, minGap);
      const jump = clampedLiveCenterY !== null && Math.abs(rawY - clampedLiveCenterY) < LIVE_PILL_CLEARANCE
        ? LIVE_PILL_CLEARANCE
        : step;
      const offsets = [
        -jump,
        jump,
        -(jump + step),
        jump + step,
        -(jump + step * 2),
        jump + step * 2,
        -(jump + step * 3),
        jump + step * 3,
      ];
      for (const off of offsets) {
        const base =
          clampedLiveCenterY !== null && Math.abs(rawY - clampedLiveCenterY) < LIVE_PILL_CLEARANCE
            ? clampedLiveCenterY
            : rawY;
        const cand = base + off;
        if (cand >= 12 && cand <= height - 12 && canPlaceRightTag(cand, minGap)) {
          usedRightYs.push(cand);
          return cand;
        }
      }
      return null;
    };

    const measureCached = (text: string, fontSize: number): number => {
      const font = `700 ${fontSize}px "Inter", "Roboto", system-ui, sans-serif`;
      if (cachedFontKeyRef.current !== font) {
        ctx.font = font;
        cachedFontKeyRef.current = font;
      }
      const key = `${fontSize}:${text}`;
      const cache = textWidthCacheRef.current;
      const hit = cache.get(key);
      if (hit !== undefined) return hit;
      const w = ctx.measureText(text).width;
      if (cache.size > 400) cache.clear();
      cache.set(key, w);
      return w;
    };

    const drawPillLabel = (
      text: string,
      cx: number,
      cy: number,
      bg: string,
      border: string,
      fg: string,
      options?: { checkCollision?: boolean; align?: 'center' | 'right' | 'left'; fontSize?: number }
    ): PlacedBox | null => {
      const fontSize = options?.fontSize ?? 9.5;
      const textW = measureCached(text, fontSize);
      const padX = 5;
      const boxW = Math.ceil(textW + padX * 2);
      const boxH = fontSize + 5;

      if (!Number.isFinite(cx) || !Number.isFinite(cy)) return null;
      if (cy < -14 || cy > height + 14) return null;
      if (options?.align !== 'right' && (cx < -32 || cx > plotRight + 32)) return null;

      let x1 = cx - boxW / 2;
      if (options?.align === 'right') x1 = cx - boxW;
      else if (options?.align === 'left') x1 = cx;

      // Reserve clean margin inside plotRight (total >= 82px from full chart right edge including 78px axis)
      x1 = Math.max(6, Math.min(plotRight - boxW - 8, x1));
      let adjustedCy = cy;
      if (
        clampedLiveCenterY !== null &&
        Math.abs(adjustedCy - clampedLiveCenterY) < LIVE_PILL_CLEARANCE &&
        x1 + boxW >= plotRight - 150
      ) {
        adjustedCy = resolveNonBlockingY(adjustedCy, LIVE_PILL_CLEARANCE);
      }
      const y1 = Math.max(4, Math.min(height - boxH - 4, adjustedCy - boxH / 2));
      const candidate: PlacedBox = { x1, y1, x2: x1 + boxW, y2: y1 + boxH };

      if (options?.checkCollision !== false) {
        for (let i = 0; i < placedBoxes.length; i += 1) {
          if (boxesOverlap(candidate, placedBoxes[i], 6)) return null;
        }
      }
      placedBoxes.push(candidate);

      ctx.beginPath();
      const r = Math.min(4, boxW / 2, boxH / 2);
      ctx.moveTo(x1 + r, y1);
      ctx.lineTo(x1 + boxW - r, y1);
      ctx.quadraticCurveTo(x1 + boxW, y1, x1 + boxW, y1 + r);
      ctx.lineTo(x1 + boxW, y1 + boxH - r);
      ctx.quadraticCurveTo(x1 + boxW, y1 + boxH, x1 + boxW - r, y1 + boxH);
      ctx.lineTo(x1 + r, y1 + boxH);
      ctx.quadraticCurveTo(x1, y1 + boxH, x1, y1 + boxH - r);
      ctx.lineTo(x1, y1 + r);
      ctx.quadraticCurveTo(x1, y1, x1 + r, y1);
      ctx.closePath();
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.lineWidth = 1.25;
      ctx.strokeStyle = border;
      ctx.stroke();

      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x1 + boxW / 2, y1 + boxH / 2 + 0.5);
      return candidate;
    };

    // Reserve top-left (AI Signal / Bid-Ask pill) and bottom-left (Close countdown / zoom bar) safe zones
    placedBoxes.push({ x1: 0, y1: 0, x2: Math.min(width - 40, 152), y2: 44 });
    placedBoxes.push({ x1: 0, y1: Math.max(0, height - 58), x2: Math.min(width - 40, 165), y2: height });

    if (!focusMode) {
      try {
      const latestCandle = candles.length > 0 ? candles[candles.length - 1] : null;
      const seriesCacheKey = `${symbol}:${timeframe}:${candles.length}:${latestCandle?.time ?? 0}:${latestCandle?.high ?? 0}:${latestCandle?.low ?? 0}:${latestCandle?.close ?? 0}`;

      // 0. ICT Killzones & Previous Session High/Low (Asian 00-05, London 08-11, NY 13-16 UTC)
      if (showKillzones && candles.length >= 20 && timeframe !== '1d' && timeframe !== '1w') {
        const range = ts.getVisibleLogicalRange();
        const fromIdx = range ? Math.max(0, Math.floor(range.from) - 10) : Math.max(0, candles.length - 180);
        const toIdx = range ? Math.min(candles.length - 1, Math.ceil(range.to) + 4) : candles.length - 1;

        interface KillzoneBucket {
          id: string;
          kind: 'asia' | 'ldn' | 'ny';
          shortName: string;
          label: string;
          color: string;
          bg: string;
          startT: UTCTimestamp;
          endT: UTCTimestamp;
          high: number;
          low: number;
          inVisibleRange: boolean;
        }
        const kzMap = new Map<string, KillzoneBucket>();
        const kzOrder: KillzoneBucket[] = [];

        for (let i = 0; i < candles.length; i += 1) {
          const bar = candles[i];
          const dt = new Date(Number(bar.time) * 1000);
          const dayKey = dt.toISOString().slice(0, 10);
          const utcH = dt.getUTCHours();

          let kzSpec: {
            key: string;
            kind: 'asia' | 'ldn' | 'ny';
            shortName: string;
            label: string;
            color: string;
            bg: string;
          } | null = null;
          if (utcH >= 0 && utcH < 5) {
            kzSpec = {
              key: `asia:${dayKey}`,
              kind: 'asia',
              shortName: 'Asia',
              label: 'ASIA KZ',
              color: '#F59E0B',
              bg: isLight ? 'rgba(245, 158, 11, 0.08)' : 'rgba(245, 158, 11, 0.10)',
            };
          } else if (utcH >= 8 && utcH < 11) {
            kzSpec = {
              key: `ldn:${dayKey}`,
              kind: 'ldn',
              shortName: 'LDN',
              label: 'LDN KZ',
              color: '#0284C7',
              bg: isLight ? 'rgba(2, 132, 199, 0.08)' : 'rgba(56, 189, 248, 0.10)',
            };
          } else if (utcH >= 13 && utcH < 16) {
            kzSpec = {
              key: `ny:${dayKey}`,
              kind: 'ny',
              shortName: 'NY',
              label: 'NY KZ',
              color: '#10B981',
              bg: isLight ? 'rgba(16, 185, 129, 0.08)' : 'rgba(16, 185, 129, 0.10)',
            };
          }
          if (!kzSpec) continue;

          const isVis = i >= fromIdx && i <= toIdx;
          const existing = kzMap.get(kzSpec.key);
          if (!existing) {
            const bucket: KillzoneBucket = {
              id: kzSpec.key,
              kind: kzSpec.kind,
              shortName: kzSpec.shortName,
              label: kzSpec.label,
              color: kzSpec.color,
              bg: kzSpec.bg,
              startT: bar.time,
              endT: bar.time,
              high: bar.high,
              low: bar.low,
              inVisibleRange: isVis,
            };
            kzMap.set(kzSpec.key, bucket);
            kzOrder.push(bucket);
          } else {
            existing.endT = bar.time;
            if (bar.high > existing.high) existing.high = bar.high;
            if (bar.low < existing.low) existing.low = bar.low;
            if (isVis) existing.inVisibleRange = true;
          }
        }

        for (const kz of kzOrder) {
          if (!kz.inVisibleRange) continue;
          const x1 = toX(kz.startT);
          const x2Raw = toX(kz.endT);
          const y1 = toY(kz.high);
          const y2 = toY(kz.low);
          if (x1 === null || x2Raw === null || y1 === null || y2 === null) continue;
          const xStart = Math.max(0, Math.min(x1, x2Raw) - 4);
          const xEnd = Math.min(plotRight, Math.max(x1, x2Raw) + 8);
          const boxW = xEnd - xStart;
          if (boxW < 6) continue;
          const topY = Math.min(y1, y2);
          const boxH = Math.max(10, Math.abs(y2 - y1));

          ctx.save();
          ctx.fillStyle = kz.bg;
          ctx.fillRect(xStart, topY, boxW, boxH);
          ctx.setLineDash([4, 3]);
          ctx.strokeStyle = kz.color;
          ctx.lineWidth = 1;
          ctx.globalAlpha = 0.65;
          ctx.strokeRect(xStart, topY, boxW, boxH);
          ctx.restore();

          if (boxW >= 28 && topY >= 14 && topY <= height - 16) {
            drawPillLabel(
              kz.label,
              Math.min(plotRight - 28, xStart + boxW * 0.5),
              Math.max(16, topY - 8),
              isLight ? 'rgba(255,255,255,0.92)' : 'rgba(15,22,38,0.90)',
              kz.color,
              kz.color,
              { fontSize: 7.5, checkCollision: false }
            );
          }
        }

        // Previous completed session High / Low horizontal reference lines
        const latestBar = candles[candles.length - 1];
        const latestUtcH = latestBar ? new Date(Number(latestBar.time) * 1000).getUTCHours() : -1;
        const latestDayKey = latestBar ? new Date(Number(latestBar.time) * 1000).toISOString().slice(0, 10) : '';
        const sessionKinds: Array<{ kind: 'asia' | 'ldn' | 'ny'; activeNow: boolean }> = [
          { kind: 'asia', activeNow: latestUtcH >= 0 && latestUtcH < 5 },
          { kind: 'ldn', activeNow: latestUtcH >= 8 && latestUtcH < 11 },
          { kind: 'ny', activeNow: latestUtcH >= 13 && latestUtcH < 16 },
        ];

        for (const sk of sessionKinds) {
          const matches = kzOrder.filter((k) => k.kind === sk.kind);
          if (matches.length === 0) continue;
          let prevSession = matches[matches.length - 1];
          if (sk.activeNow && prevSession.id === `${sk.kind}:${latestDayKey}`) {
            if (matches.length < 2) continue;
            prevSession = matches[matches.length - 2];
          }
          const xStartRaw = toX(prevSession.endT);
          const xStart = xStartRaw !== null ? Math.max(0, Math.min(plotRight - 40, xStartRaw)) : 0;
          const levels = [
            { tag: `Prev ${prevSession.shortName} H`, price: prevSession.high, color: prevSession.color },
            { tag: `Prev ${prevSession.shortName} L`, price: prevSession.low, color: prevSession.color },
          ];
          for (const lv of levels) {
            const py = toY(lv.price);
            if (py === null || py < 10 || py > height - 10) continue;
            ctx.save();
            ctx.strokeStyle = lv.color;
            ctx.globalAlpha = 0.78;
            ctx.lineWidth = 1.05;
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.moveTo(xStart, py);
            ctx.lineTo(plotRight, py);
            ctx.stroke();
            ctx.restore();

            if (canPlaceRightTag(py, 15)) {
              usedRightYs.push(py);
              drawPillLabel(
                `${lv.tag} ${lv.price.toFixed(precision)}`,
                plotRight - 6,
                py,
                isLight ? 'rgba(255,255,255,0.95)' : 'rgba(15,22,38,0.92)',
                lv.color,
                lv.color,
                { align: 'right', fontSize: 7.5 }
              );
            }
          }
        }
      }

      // 1. Bollinger Bands Translucent Ribbon Fill + Squeeze Dots
      if (showBollinger && bbUpper.length >= 2 && bbLower.length >= 2) {
        const range = ts.getVisibleLogicalRange();
        const total = bbUpper.length;
        const start = range ? Math.max(0, Math.floor(range.from) - 20) : 0;
        const end = range ? Math.min(total - 1, Math.ceil(range.to) + 5) : total - 1;
        const upperPts: Array<{ x: number; y: number }> = [];
        const lowerPts: Array<{ x: number; y: number }> = [];
        const squeezeDots: Array<{ x: number; y: number }> = [];

        let sqCache = squeezeCacheRef.current;
        const sqKey = `${seriesCacheKey}:${indCfg.bbPeriod}:${indCfg.bbStdDev}`;
        if (!sqCache || sqCache.key !== sqKey) {
          sqCache = { key: sqKey, map: calcBollingerSqueezeTimes(candles, indCfg.bbPeriod, indCfg.bbStdDev, 1.5) };
          squeezeCacheRef.current = sqCache;
        }

        for (let i = start; i <= end; i += 1) {
          const u = bbUpper[i];
          const l = bbLower[i];
          if (!u || !l) continue;
          const x = toX(u.time);
          const yu = toY(u.value);
          const yl = toY(l.value);
          if (x !== null && yu !== null && yl !== null) {
            upperPts.push({ x, y: yu });
            lowerPts.push({ x, y: yl });
            if (sqCache.map.get(Number(u.time))) {
              squeezeDots.push({ x, y: (yu + yl) * 0.5 });
            }
          }
        }

        if (upperPts.length >= 2) {
          ctx.beginPath();
          ctx.moveTo(upperPts[0].x, upperPts[0].y);
          for (let i = 1; i < upperPts.length; i += 1) {
            ctx.lineTo(upperPts[i].x, upperPts[i].y);
          }
          for (let i = lowerPts.length - 1; i >= 0; i -= 1) {
            ctx.lineTo(lowerPts[i].x, lowerPts[i].y);
          }
          ctx.closePath();
          ctx.fillStyle = isLight ? 'rgba(59, 130, 246, 0.08)' : 'rgba(96, 165, 250, 0.08)';
          ctx.fill();
        }

        if (squeezeDots.length > 0) {
          ctx.save();
          ctx.fillStyle = '#F59E0B';
          for (const dot of squeezeDots) {
            ctx.beginPath();
            ctx.arc(dot.x, dot.y, 2.2, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
          const lastBbTime = bbUpper[bbUpper.length - 1]?.time;
          if (lastBbTime && sqCache.map.get(Number(lastBbTime))) {
            const lastDot = squeezeDots[squeezeDots.length - 1];
            if (lastDot) {
              drawPillLabel(
                'SQUEEZE',
                Math.min(plotRight - 36, lastDot.x),
                Math.max(18, lastDot.y - 12),
                isLight ? 'rgba(255,251,235,0.95)' : 'rgba(15,22,38,0.92)',
                '#F59E0B',
                '#D97706',
                { fontSize: 7.5 }
              );
            }
          }
        }
      }

      // 1B. VWAP Bands (Session VWAP + SD 1 & SD 2)
      if (showVwapBands && candles.length >= 3) {
        let vwCache = vwapCacheRef.current;
        if (!vwCache || vwCache.key !== seriesCacheKey) {
          vwCache = { key: seriesCacheKey, points: calcVwapBandsSeries(candles) };
          vwapCacheRef.current = vwCache;
        }
        const pts = vwCache.points;
        if (pts.length >= 2) {
          const range = ts.getVisibleLogicalRange();
          const start = range ? Math.max(0, Math.floor(range.from) - 10) : 0;
          const end = range ? Math.min(pts.length - 1, Math.ceil(range.to) + 5) : pts.length - 1;

          const vwapCoords: Array<{ x: number; y: number }> = [];
          const sd1Up: Array<{ x: number; y: number }> = [];
          const sd1Dn: Array<{ x: number; y: number }> = [];
          const sd2Up: Array<{ x: number; y: number }> = [];
          const sd2Dn: Array<{ x: number; y: number }> = [];

          for (let i = start; i <= end; i += 1) {
            const pt = pts[i];
            const x = toX(pt.time);
            if (x === null || x < -40 || x > plotRight + 40) continue;
            const yV = toY(pt.vwap);
            const yU1 = toY(pt.sd1Upper);
            const yL1 = toY(pt.sd1Lower);
            const yU2 = toY(pt.sd2Upper);
            const yL2 = toY(pt.sd2Lower);
            if (yV !== null) vwapCoords.push({ x, y: yV });
            if (yU1 !== null && yL1 !== null) {
              sd1Up.push({ x, y: yU1 });
              sd1Dn.push({ x, y: yL1 });
            }
            if (yU2 !== null && yL2 !== null) {
              sd2Up.push({ x, y: yU2 });
              sd2Dn.push({ x, y: yL2 });
            }
          }

          if (sd2Up.length >= 2) {
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(sd2Up[0].x, sd2Up[0].y);
            for (let i = 1; i < sd2Up.length; i += 1) ctx.lineTo(sd2Up[i].x, sd2Up[i].y);
            for (let i = sd2Dn.length - 1; i >= 0; i -= 1) ctx.lineTo(sd2Dn[i].x, sd2Dn[i].y);
            ctx.closePath();
            ctx.fillStyle = isLight ? 'rgba(6, 182, 212, 0.06)' : 'rgba(34, 211, 238, 0.06)';
            ctx.fill();

            ctx.setLineDash([4, 3]);
            ctx.strokeStyle = 'rgba(6, 182, 212, 0.55)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(sd2Up[0].x, sd2Up[0].y);
            for (let i = 1; i < sd2Up.length; i += 1) ctx.lineTo(sd2Up[i].x, sd2Up[i].y);
            ctx.moveTo(sd2Dn[0].x, sd2Dn[0].y);
            for (let i = 1; i < sd2Dn.length; i += 1) ctx.lineTo(sd2Dn[i].x, sd2Dn[i].y);
            ctx.stroke();
            ctx.restore();
          }

          if (sd1Up.length >= 2) {
            ctx.save();
            ctx.fillStyle = isLight ? 'rgba(6, 182, 212, 0.08)' : 'rgba(34, 211, 238, 0.08)';
            ctx.beginPath();
            ctx.moveTo(sd1Up[0].x, sd1Up[0].y);
            for (let i = 1; i < sd1Up.length; i += 1) ctx.lineTo(sd1Up[i].x, sd1Up[i].y);
            for (let i = sd1Dn.length - 1; i >= 0; i -= 1) ctx.lineTo(sd1Dn[i].x, sd1Dn[i].y);
            ctx.closePath();
            ctx.fill();

            ctx.setLineDash([2, 2]);
            ctx.strokeStyle = 'rgba(6, 182, 212, 0.72)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(sd1Up[0].x, sd1Up[0].y);
            for (let i = 1; i < sd1Up.length; i += 1) ctx.lineTo(sd1Up[i].x, sd1Up[i].y);
            ctx.moveTo(sd1Dn[0].x, sd1Dn[0].y);
            for (let i = 1; i < sd1Dn.length; i += 1) ctx.lineTo(sd1Dn[i].x, sd1Dn[i].y);
            ctx.stroke();
            ctx.restore();
          }

          if (vwapCoords.length >= 2) {
            ctx.save();
            ctx.strokeStyle = '#06B6D4';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.moveTo(vwapCoords[0].x, vwapCoords[0].y);
            for (let i = 1; i < vwapCoords.length; i += 1) ctx.lineTo(vwapCoords[i].x, vwapCoords[i].y);
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      // 1C. Ichimoku Cloud (Kumo Fill + Tenkan + Kijun + Chikou)
      if (showIchimoku && candles.length >= 16) {
        let ichiCache = ichimokuCacheRef.current;
        if (!ichiCache || ichiCache.key !== seriesCacheKey) {
          ichiCache = { key: seriesCacheKey, points: calcIchimokuSeries(candles) };
          ichimokuCacheRef.current = ichiCache;
        }
        const pts = ichiCache.points;
        if (pts.length >= 2) {
          const range = ts.getVisibleLogicalRange();
          const start = range ? Math.max(0, Math.floor(range.from) - 10) : 0;
          const end = range ? Math.min(pts.length - 1, Math.ceil(range.to) + 5) : pts.length - 1;

          // Kumo Cloud Segment Shading
          for (let i = start + 1; i <= end; i += 1) {
            const prev = pts[i - 1];
            const curr = pts[i];
            if (prev.spanA === null || prev.spanB === null || curr.spanA === null || curr.spanB === null) {
              continue;
            }
            const x1 = toX(prev.time);
            const x2 = toX(curr.time);
            const yA1 = toY(prev.spanA);
            const yB1 = toY(prev.spanB);
            const yA2 = toY(curr.spanA);
            const yB2 = toY(curr.spanB);
            if (x1 === null || x2 === null || yA1 === null || yB1 === null || yA2 === null || yB2 === null) {
              continue;
            }
            const bullCloud = (curr.spanA + prev.spanA) >= (curr.spanB + prev.spanB);
            ctx.beginPath();
            ctx.moveTo(x1, yA1);
            ctx.lineTo(x2, yA2);
            ctx.lineTo(x2, yB2);
            ctx.lineTo(x1, yB1);
            ctx.closePath();
            ctx.fillStyle = bullCloud
              ? isLight
                ? 'rgba(16, 185, 129, 0.14)'
                : 'rgba(16, 185, 129, 0.16)'
              : isLight
                ? 'rgba(244, 63, 94, 0.14)'
                : 'rgba(244, 63, 94, 0.16)';
            ctx.fill();
          }

          const drawIchiLine = (
            selector: (p: IchimokuPoint) => number | null,
            color: string,
            lineWidth: number,
            dashed = false
          ) => {
            ctx.save();
            ctx.strokeStyle = color;
            ctx.lineWidth = lineWidth;
            if (dashed) ctx.setLineDash([3, 3]);
            ctx.beginPath();
            let started = false;
            for (let i = start; i <= end; i += 1) {
              const v = selector(pts[i]);
              if (v === null) {
                started = false;
                continue;
              }
              const x = toX(pts[i].time);
              const y = toY(v);
              if (x === null || y === null) {
                started = false;
                continue;
              }
              if (!started) {
                ctx.moveTo(x, y);
                started = true;
              } else {
                ctx.lineTo(x, y);
              }
            }
            ctx.stroke();
            ctx.restore();
          };

          drawIchiLine((p) => p.spanA, 'rgba(16, 185, 129, 0.72)', 1);
          drawIchiLine((p) => p.spanB, 'rgba(244, 63, 94, 0.72)', 1);
          drawIchiLine((p) => p.tenkan, '#0284C7', 1.4);
          drawIchiLine((p) => p.kijun, '#F59E0B', 1.5);
          drawIchiLine((p) => p.chikou, 'rgba(139, 92, 246, 0.72)', 1.1, true);
        }
      }

      // 1D. Supertrend + Buy/Sell Signal Pills
      if (showSupertrend && candles.length >= 14) {
        let stCache = supertrendCacheRef.current;
        const stKey = `${seriesCacheKey}:${indCfg.supertrendPeriod}:${indCfg.supertrendMult}`;
        if (!stCache || stCache.key !== stKey) {
          stCache = {
            key: stKey,
            points: calcSupertrendSeries(candles, indCfg.supertrendPeriod, indCfg.supertrendMult),
          };
          supertrendCacheRef.current = stCache;
        }
        const pts = stCache.points;
        const stUpCol = indCfg.supertrendUpColor || '#10B981';
        const stDnCol = indCfg.supertrendDownColor || '#F43F5E';
        if (pts.length >= 2) {
          const candleMap = new Map<number, TerminalCandle>(candles.map((c) => [Number(c.time), c]));
          ctx.save();
          ctx.lineWidth = indCfg.lineWidth || 2;
          for (let i = 1; i < pts.length; i += 1) {
            const p0 = pts[i - 1];
            const p1 = pts[i];
            const x0 = toX(p0.time);
            const y0 = toY(p0.value);
            const x1 = toX(p1.time);
            const y1 = toY(p1.value);
            if (x0 === null || y0 === null || x1 === null || y1 === null) continue;
            if (x1 < -40 || x0 > plotRight + 40) continue;
            ctx.strokeStyle = p1.trend === 1 ? stUpCol : stDnCol;
            ctx.beginPath();
            if (p0.trend === p1.trend) {
              ctx.moveTo(x0, y0);
              ctx.lineTo(x1, y1);
            } else {
              ctx.moveTo(x1, y1);
              ctx.lineTo(x1 + 2, y1);
            }
            ctx.stroke();
          }
          ctx.restore();

          // Render Buy / Sell reversal flip dots & badges
          for (let i = 0; i < pts.length; i += 1) {
            const p = pts[i];
            if (!p.signal) continue;
            const x = toX(p.time);
            if (x === null || x < 12 || x > plotRight - 14) continue;
            const isBuy = p.signal === 'BUY';
            const yBand = toY(p.value);
            if (yBand !== null && yBand >= 8 && yBand <= height - 8) {
              ctx.save();
              ctx.fillStyle = isBuy ? stUpCol : stDnCol;
              ctx.strokeStyle = isLight ? '#FFFFFF' : '#0F172A';
              ctx.lineWidth = 1.4;
              ctx.beginPath();
              ctx.arc(x, yBand, 3.2, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
              ctx.restore();
            }
            if (!indCfg.showOverlayLabels) continue;
            const bar = candleMap.get(Number(p.time));
            const anchorPrice = bar ? (isBuy ? bar.low : bar.high) : p.value;
            const y = toY(anchorPrice);
            if (y === null || y < 14 || y > height - 14) continue;
            drawPillLabel(
              isBuy ? 'BUY' : 'SELL',
              x,
              isBuy ? y + 14 : y - 14,
              isBuy ? stUpCol : stDnCol,
              isBuy ? stUpCol : stDnCol,
              '#FFFFFF',
              { fontSize: 8 }
            );
          }
        }
      }

      // 1E. LuxAlgo-Style Smart Signal & Dynamic Cloud Engine (Cloud + Confirmed BUY/SELL + Entry/SL/TP1/TP2)
      if (showLuxAlgo && candles.length >= 28) {
        let luxCache = luxAlgoCacheRef.current;
        const luxKey = `${seriesCacheKey}:${precision}`;
        if (!luxCache || luxCache.key !== luxKey) {
          luxCache = { key: luxKey, data: calcLuxAlgoEngine(candles, precision) };
          luxAlgoCacheRef.current = luxCache;
        }
        const { cloud, signals, activeLevels } = luxCache.data;
        if (cloud.length >= 2) {
          // Draw smooth emerald / crimson ATR volatility cloud segments
          for (let i = 1; i < cloud.length; i += 1) {
            const p0 = cloud[i - 1];
            const p1 = cloud[i];
            const x0 = toX(p0.time);
            const x1 = toX(p1.time);
            if (x0 === null || x1 === null || x1 < -40 || x0 > plotRight + 40) continue;
            const yU0 = toY(p0.upper);
            const yL0 = toY(p0.lower);
            const yU1 = toY(p1.upper);
            const yL1 = toY(p1.lower);
            const yF0 = toY(p0.fast);
            const yF1 = toY(p1.fast);
            const yS0 = toY(p0.slow);
            const yS1 = toY(p1.slow);
            if (yU0 === null || yL0 === null || yU1 === null || yL1 === null) continue;

            const bull = p1.trend === 1;
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(x0, yU0);
            ctx.lineTo(x1, yU1);
            ctx.lineTo(x1, yL1);
            ctx.lineTo(x0, yL0);
            ctx.closePath();
            ctx.fillStyle = bull
              ? isLight
                ? 'rgba(16, 185, 129, 0.13)'
                : 'rgba(16, 185, 129, 0.16)'
              : isLight
                ? 'rgba(244, 63, 94, 0.13)'
                : 'rgba(244, 63, 94, 0.16)';
            ctx.fill();

            ctx.strokeStyle = bull ? 'rgba(16, 185, 129, 0.52)' : 'rgba(244, 63, 94, 0.52)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(x0, yU0);
            ctx.lineTo(x1, yU1);
            ctx.moveTo(x0, yL0);
            ctx.lineTo(x1, yL1);
            ctx.stroke();

            if (yF0 !== null && yF1 !== null && yS0 !== null && yS1 !== null) {
              ctx.strokeStyle = bull ? '#10B981' : '#F43F5E';
              ctx.lineWidth = 1.6;
              ctx.beginPath();
              ctx.moveTo(x0, yF0);
              ctx.lineTo(x1, yF1);
              ctx.stroke();

              ctx.strokeStyle = bull ? 'rgba(5, 150, 105, 0.7)' : 'rgba(225, 29, 72, 0.7)';
              ctx.lineWidth = 1.25;
              ctx.beginPath();
              ctx.moveTo(x0, yS0);
              ctx.lineTo(x1, yS1);
              ctx.stroke();
            }
            ctx.restore();
          }

          // Plot high-confirmation BUY / SELL badges
          const maxSignals = isCompactMobile ? 4 : 8;
          const visibleSignals = signals.slice(-maxSignals);
          for (const sig of visibleSignals) {
            const x = toX(sig.time);
            const y = toY(sig.price);
            if (x === null || y === null || x < 14 || x > plotRight - 14) continue;
            if (y < 14 || y > height - 14) continue;
            const isBuy = sig.side === 'BUY';
            drawPillLabel(
              isBuy ? '▲ BUY' : '▼ SELL',
              x,
              isBuy ? y + 16 : y - 16,
              isBuy ? '#10B981' : '#F43F5E',
              isBuy ? '#059669' : '#E11D48',
              '#FFFFFF',
              { fontSize: 8.5 }
            );
          }

          // Draw auto Entry / SL / TP1 / TP2 levels for latest confirmed signal
          if (activeLevels) {
            const xStartRaw = toX(activeLevels.signalTime);
            const xStart = xStartRaw !== null ? Math.max(0, Math.min(plotRight - 40, xStartRaw)) : Math.max(0, plotRight * 0.45);
            const levelRows = [
              { label: 'ENTRY', price: activeLevels.entry, color: '#0284C7', dashed: false },
              { label: 'SL', price: activeLevels.sl, color: '#F43F5E', dashed: true },
              { label: 'TP1', price: activeLevels.tp1, color: '#10B981', dashed: true },
              { label: 'TP2', price: activeLevels.tp2, color: '#059669', dashed: true },
            ];
            for (const row of levelRows) {
              const py = toY(row.price);
              if (py === null || py < 8 || py > height - 8) continue;
              ctx.save();
              ctx.strokeStyle = row.color;
              ctx.lineWidth = row.label === 'ENTRY' ? 1.4 : 1.15;
              if (row.dashed) ctx.setLineDash([5, 3]);
              ctx.beginPath();
              ctx.moveTo(xStart, py);
              ctx.lineTo(plotRight, py);
              ctx.stroke();
              ctx.restore();

              if (canPlaceRightTag(py, 15)) {
                usedRightYs.push(py);
                drawPillLabel(
                  `${row.label} ${row.price.toFixed(precision)}`,
                  plotRight - 6,
                  py,
                  isLight ? 'rgba(255,255,255,0.96)' : 'rgba(15,22,38,0.92)',
                  row.color,
                  row.color,
                  { align: 'right', fontSize: 8 }
                );
              }
            }
          }
        }
      }

      // 1F. Institutional Footprint Imbalance Candle Highlights (CVD Order-Flow)
      if (showCvdFootprint && candles.length >= 6) {
        let cvdCache = cvdCacheRef.current;
        const cvdKey = `${seriesCacheKey}:v${liveDeltaVersion}`;
        if (!cvdCache || cvdCache.key !== cvdKey) {
          cvdCache = { key: cvdKey, data: calcCvdFootprintEngine(candles, liveDeltaMap) };
          cvdCacheRef.current = cvdCache;
        }
        const range = ts.getVisibleLogicalRange();
        const fromIdx = range ? Math.max(0, Math.floor(range.from) - 2) : Math.max(0, candles.length - 80);
        const toIdx = range ? Math.min(candles.length - 1, Math.ceil(range.to) + 2) : candles.length - 1;
        const stepPx =
          candles.length >= 2 && toX(candles[candles.length - 1].time) !== null && toX(candles[candles.length - 2].time) !== null
            ? Math.abs((toX(candles[candles.length - 1].time) ?? 0) - (toX(candles[candles.length - 2].time) ?? 0))
            : 8;
        const halfBarW = Math.max(2.5, Math.min(8, stepPx * 0.36));

        for (let i = fromIdx; i <= toIdx; i += 1) {
          const bar = candles[i];
          const imb = cvdCache.data.imbalanceByTime.get(Number(bar.time));
          if (!imb) continue;
          const x = toX(bar.time);
          const yHi = toY(bar.high);
          const yLo = toY(bar.low);
          if (x === null || yHi === null || yLo === null || x < 4 || x > plotRight - 4) continue;
          const isBuyImb = imb === 'BUY';
          const boxTop = Math.min(yHi, yLo) - 2;
          const boxH = Math.max(6, Math.abs(yLo - yHi) + 4);

          ctx.save();
          ctx.fillStyle = isBuyImb ? 'rgba(16, 185, 129, 0.14)' : 'rgba(244, 63, 94, 0.14)';
          ctx.strokeStyle = isBuyImb ? '#10B981' : '#F43F5E';
          ctx.lineWidth = 1;
          ctx.fillRect(x - halfBarW - 1.5, boxTop, halfBarW * 2 + 3, boxH);
          ctx.strokeRect(x - halfBarW - 1.5, boxTop, halfBarW * 2 + 3, boxH);
          ctx.restore();

          if (i >= toIdx - 18) {
            drawPillLabel(
              isBuyImb ? '▲ Δ' : '▼ Δ',
              x,
              isBuyImb ? yLo + 13 : yHi - 13,
              isLight ? 'rgba(255,255,255,0.94)' : 'rgba(15,22,38,0.92)',
              isBuyImb ? '#10B981' : '#F43F5E',
              isBuyImb ? '#059669' : '#E11D48',
              { fontSize: 7.5 }
            );
          }
        }
      }

      // 1G. Multi-Timeframe (HTF 1H/4H/1D) Projected Key Structure Zones
      if (showHtfZones && candles.length >= 24) {
        let htfCache = htfZoneCacheRef.current;
        const htfKey = `${seriesCacheKey}:${precision}`;
        if (!htfCache || htfCache.key !== htfKey) {
          htfCache = { key: htfKey, data: calcHtfKeyZones(candles, timeframe, precision) };
          htfZoneCacheRef.current = htfCache;
        }
        for (const z of htfCache.data) {
          const xStart = Math.max(0, Math.min(plotRight - 48, toX(z.startTime) ?? 0));
          if (z.kind === 'EQ') {
            const yEq = toY(z.mid);
            if (yEq === null || yEq < 10 || yEq > height - 10) continue;
            ctx.save();
            ctx.strokeStyle = '#8B5CF6';
            ctx.lineWidth = 1.1;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(xStart, yEq);
            ctx.lineTo(plotRight, yEq);
            ctx.stroke();
            ctx.restore();
            if (canPlaceRightTag(yEq, 15)) {
              usedRightYs.push(yEq);
              drawPillLabel(
                `${z.label} ${z.mid.toFixed(precision)}`,
                plotRight - 6,
                yEq,
                isLight ? 'rgba(255,255,255,0.95)' : 'rgba(15,22,38,0.92)',
                '#8B5CF6',
                '#7C3AED',
                { align: 'right', fontSize: 8 }
              );
            }
            continue;
          }
          const yTop = toY(z.high);
          const yBot = toY(z.low);
          if (yTop === null || yBot === null) continue;
          const top = Math.min(yTop, yBot);
          const boxH = Math.max(4, Math.abs(yBot - yTop));
          if (top > height - 8 || top + boxH < 8) continue;
          const isSupply = z.kind === 'SUPPLY';
          ctx.save();
          ctx.fillStyle = isSupply
            ? isLight ? 'rgba(244, 63, 94, 0.085)' : 'rgba(244, 63, 94, 0.13)'
            : isLight ? 'rgba(16, 185, 129, 0.085)' : 'rgba(16, 185, 129, 0.13)';
          ctx.strokeStyle = isSupply ? 'rgba(225, 29, 72, 0.55)' : 'rgba(5, 150, 105, 0.55)';
          ctx.lineWidth = 1;
          ctx.setLineDash([5, 3]);
          ctx.fillRect(xStart, top, plotRight - xStart, boxH);
          ctx.strokeRect(xStart, top, plotRight - xStart, boxH);
          ctx.restore();
          const midY = top + boxH * 0.5;
          if (canPlaceRightTag(midY, 15)) {
            usedRightYs.push(midY);
            drawPillLabel(
              `${z.label} • ${z.mid.toFixed(precision)}`,
              plotRight - 6,
              midY,
              isLight ? 'rgba(255,255,255,0.96)' : 'rgba(15,22,38,0.94)',
              isSupply ? '#E11D48' : '#059669',
              isSupply ? '#E11D48' : '#059669',
              { align: 'right', fontSize: 8 }
            );
          }
        }
      }

      // 1H. Liquidity Magnet & Stop-Hunt Trap Predictor
      if (showLiquidityMagnet && candles.length >= 24) {
        let magCache = magnetCacheRef.current;
        const magKey = `${seriesCacheKey}:${precision}`;
        if (!magCache || magCache.key !== magKey) {
          magCache = { key: magKey, data: calcLiquidityMagnetZones(candles, precision) };
          magnetCacheRef.current = magCache;
        }
        for (const m of magCache.data) {
          const yLine = toY(m.price);
          const yTrapLow = toY(m.trapLow);
          const yTrapHigh = toY(m.trapHigh);
          if (yLine === null || yLine < 8 || yLine > height - 8) continue;
          const xStart = Math.max(0, Math.min(plotRight - 56, toX(m.startTime) ?? 0));
          const isBsl = m.kind === 'BSL';
          const accent = isBsl ? '#D97706' : '#0284C7';
          // Probable stop-hunt / reversal trap zone shaded band beyond the magnet pool
          if (yTrapLow !== null && yTrapHigh !== null) {
            const trapTop = Math.min(yTrapLow, yTrapHigh);
            const trapH = Math.max(5, Math.abs(yTrapHigh - yTrapLow));
            ctx.save();
            ctx.fillStyle = isBsl
              ? isLight ? 'rgba(245, 158, 11, 0.14)' : 'rgba(245, 158, 11, 0.18)'
              : isLight ? 'rgba(2, 132, 199, 0.14)' : 'rgba(56, 189, 248, 0.18)';
            ctx.fillRect(xStart, trapTop, plotRight - xStart, trapH);
            ctx.restore();
          }
          ctx.save();
          ctx.strokeStyle = accent;
          ctx.lineWidth = m.strength === 'STRONG' ? 1.6 : 1.25;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(xStart, yLine);
          ctx.lineTo(plotRight, yLine);
          ctx.stroke();
          ctx.restore();

          // Magnet marker dot at origin
          if (xStart > 12 && xStart < plotRight - 24) {
            ctx.save();
            ctx.fillStyle = accent;
            ctx.beginPath();
            ctx.arc(xStart, yLine, 3, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          if (canPlaceRightTag(yLine, 16)) {
            usedRightYs.push(yLine);
            drawPillLabel(
              `${m.label} ${m.price.toFixed(precision)}`,
              plotRight - 6,
              yLine,
              isLight ? 'rgba(255,251,235,0.97)' : 'rgba(15,22,38,0.94)',
              accent,
              accent,
              { align: 'right', fontSize: 8 }
            );
          }
        }
      }

      // 1I. Session Opening Range Breakout (ORB) & Momentum Exhaustion Alert
      if (showOrbExhaustion && candles.length >= 20) {
        let orbCache = orbCacheRef.current;
        if (!orbCache || orbCache.key !== seriesCacheKey) {
          orbCache = { key: seriesCacheKey, data: calcOrbAndExhaustion(candles) };
          orbCacheRef.current = orbCache;
        }
        const orb = orbCache.data;
        if (orb.orbHigh !== null && orb.orbLow !== null) {
          const xStart = Math.max(0, Math.min(plotRight - 42, (orb.sessionStartTime ? toX(orb.sessionStartTime) : null) ?? Math.max(0, plotRight - 140)));
          const yH = toY(orb.orbHigh);
          const yL = toY(orb.orbLow);
          if (yH !== null && yL !== null) {
            const top = Math.min(yH, yL);
            const hBox = Math.max(2, Math.abs(yL - yH));
            ctx.save();
            ctx.fillStyle = isLight ? 'rgba(14, 165, 233, 0.07)' : 'rgba(56, 189, 248, 0.09)';
            ctx.fillRect(xStart, top, plotRight - xStart, hBox);
            ctx.strokeStyle = '#0284C7';
            ctx.lineWidth = 1.25;
            ctx.setLineDash([5, 3]);
            ctx.beginPath();
            ctx.moveTo(xStart, yH);
            ctx.lineTo(plotRight, yH);
            ctx.moveTo(xStart, yL);
            ctx.lineTo(plotRight, yL);
            ctx.stroke();
            ctx.restore();

            const shortSess = orb.sessionName === 'NEW YORK' ? 'NY' : orb.sessionName === 'LONDON' ? 'LDN' : 'ASIA';
            if (yH >= 10 && yH <= height - 10) {
              drawPillLabel(
                `${shortSess} ORB H ${orb.orbHigh.toFixed(precision)}${orb.breakoutState === 'BREAKOUT UP' ? ' · BO↑' : ''}`,
                xStart + 4,
                yH,
                isLight ? 'rgba(255,255,255,0.95)' : 'rgba(15,22,38,0.92)',
                '#0284C7',
                '#0284C7',
                { align: 'left', fontSize: 8 }
              );
            }
            if (yL >= 10 && yL <= height - 10) {
              drawPillLabel(
                `${shortSess} ORB L ${orb.orbLow.toFixed(precision)}${orb.breakoutState === 'BREAKOUT DOWN' ? ' · BO↓' : ''}`,
                xStart + 4,
                yL,
                isLight ? 'rgba(255,255,255,0.95)' : 'rgba(15,22,38,0.92)',
                '#0284C7',
                '#0284C7',
                { align: 'left', fontSize: 8 }
              );
            }
          }
        }

        if (orb.exhaustion.active && orb.exhaustion.candleTime !== null && orb.exhaustion.price !== null) {
          const exX = toX(orb.exhaustion.candleTime);
          const exY = toY(orb.exhaustion.price);
          if (exX !== null && exY !== null && exX >= 14 && exX <= plotRight - 14 && exY >= 14 && exY <= height - 14) {
            const isTop = orb.exhaustion.kind === 'BULLISH EXHAUSTION';
            drawPillLabel(
              orb.exhaustion.label,
              Math.min(plotRight - 42, Math.max(42, exX)),
              isTop ? Math.max(16, exY - 18) : Math.min(height - 16, exY + 18),
              isTop ? '#FFF1F2' : '#ECFDF5',
              isTop ? '#E11D48' : '#059669',
              isTop ? '#BE123C' : '#047857',
              { fontSize: 8 }
            );
          }
        }
      }

      // 2. Visible Range Volume Profile (VPVR: 24-bucket blue/yellow bars, solid red POC, dashed VAH/VAL)
      if (showVolumeProfile && candles.length >= 20) {
        const range = ts.getVisibleLogicalRange();
        const fromIdx = range ? Math.max(0, Math.floor(range.from)) : 0;
        const toIdx = range ? Math.min(candles.length - 1, Math.ceil(range.to)) : candles.length - 1;
        const firstBar = candles[0];
        const fromBar = candles[fromIdx];
        const toBar = candles[toIdx];
        const lastBar = candles[candles.length - 1];
        const vpKey = `${symbol}:${timeframe}:${firstBar?.time ?? 0}:${fromBar?.time ?? 0}:${toBar?.time ?? 0}:${lastBar?.time ?? 0}:${lastBar?.close ?? 0}:${candles.length}:${fromIdx}:${toIdx}`;

        let vp = vpCacheRef.current;
        if (!vp || vp.key !== vpKey) {
          const visible = candles.slice(fromIdx, toIdx + 1);
          const computed = computeVisibleVolumeProfile(visible.length > 0 ? visible : candles, 24);
          vp = { key: vpKey, ...computed };
          vpCacheRef.current = vp;
        }

        if (vp.maxVol > 0) {
          const maxBarW = Math.min(86, width * 0.19);
          ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(148, 163, 184, 0.12)';
          ctx.fillRect(plotRight - 1, 8, 1, Math.max(20, height - 16));

          for (let i = 0; i < vp.buckets.length; i += 1) {
            const b = vp.buckets[i];
            const yTop = toY(b.high);
            const yBot = toY(b.low);
            if (yTop === null || yBot === null) continue;
            const y = Math.min(yTop, yBot);
            const h = Math.max(2, Math.abs(yBot - yTop) - 1);
            const bullW = (b.bullVol / vp.maxVol) * maxBarW;
            const bearW = (b.bearVol / vp.maxVol) * maxBarW;
            const inValueArea =
              vp.vahPrice !== null &&
              vp.valPrice !== null &&
              b.high >= vp.valPrice &&
              b.low <= vp.vahPrice;

            if (bearW > 0) {
              ctx.fillStyle = b.isPoc
                ? isLight ? 'rgba(234, 179, 8, 0.65)' : 'rgba(250, 204, 21, 0.62)'
                : inValueArea
                  ? isLight ? 'rgba(234, 179, 8, 0.42)' : 'rgba(250, 204, 21, 0.40)'
                  : isLight ? 'rgba(234, 179, 8, 0.22)' : 'rgba(250, 204, 21, 0.20)';
              ctx.fillRect(plotRight - bullW - bearW, y, bearW, h);
            }
            if (bullW > 0) {
              ctx.fillStyle = b.isPoc
                ? isLight ? 'rgba(37, 99, 235, 0.65)' : 'rgba(59, 130, 246, 0.65)'
                : inValueArea
                  ? isLight ? 'rgba(37, 99, 235, 0.42)' : 'rgba(59, 130, 246, 0.42)'
                  : isLight ? 'rgba(37, 99, 235, 0.22)' : 'rgba(59, 130, 246, 0.22)';
              ctx.fillRect(plotRight - bullW, y, bullW, h);
            }
          }
        }

        const vpMarkers = [
          { label: 'POC', price: vp.pocPrice, color: '#EF4444' },
          { label: 'VAH', price: vp.vahPrice, color: isLight ? '#2563EB' : '#60A5FA' },
          { label: 'VAL', price: vp.valPrice, color: isLight ? '#2563EB' : '#60A5FA' },
        ];
        for (const m of vpMarkers) {
          if (m.price === null) continue;
          const py = toY(m.price);
          if (py !== null && py >= 6 && py <= height - 6) {
            ctx.save();
            ctx.setLineDash(m.label === 'POC' ? [] : [4, 3]);
            ctx.strokeStyle = m.color;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(0, py);
            ctx.lineTo(plotRight, py);
            ctx.stroke();
            ctx.restore();

            if (m.label === 'POC') {
              const tagY = tryPlaceRightTagY(py - 10, 16);
              if (tagY !== null) {
                drawPillLabel(
                  `POC ${m.price.toFixed(precision)}`,
                  plotRight - 8,
                  tagY,
                  isLight ? 'rgba(254,242,242,0.96)' : 'rgba(17,22,33,0.94)',
                  '#EF4444',
                  '#DC2626',
                  { align: 'right', fontSize: 8.5 }
                );
              }
            } else if (m.label === 'VAH' || m.label === 'VAL') {
              const tagY = tryPlaceRightTagY(py, 15);
              if (tagY !== null) {
                drawPillLabel(
                  `${m.label} ${m.price.toFixed(precision)}`,
                  plotRight - 8,
                  tagY,
                  isLight ? 'rgba(239,246,255,0.95)' : 'rgba(15,22,38,0.92)',
                  m.color,
                  m.color,
                  { align: 'right', fontSize: 7.5 }
                );
              }
            }
          }
        }
      }

      // 2B. Key Session & Institutional Levels (PDH/PDL, Weekly Open, Asian H/L, Session VWAP, ORB)
      if (showKeyLevels && keyLevels) {
        const lvlList = [
          { tag: 'PDH', price: keyLevels.pdh, color: '#F23645' },
          { tag: 'PDL', price: keyLevels.pdl, color: '#089981' },
          { tag: 'W.Open', price: keyLevels.weeklyOpen, color: '#8B5CF6' },
          { tag: 'Asia H', price: keyLevels.asianHigh, color: '#F59E0B' },
          { tag: 'Asia L', price: keyLevels.asianLow, color: '#F59E0B' },
          { tag: 'VWAP', price: keyLevels.sessionVwap, color: '#0284C7' },
        ];
        for (const item of lvlList) {
          if (item.price === null) continue;
          const y = toY(item.price);
          if (y === null || y < 8 || y > height - 8) continue;
          ctx.save();
          ctx.strokeStyle = item.color;
          ctx.lineWidth = 0.9;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(plotRight, y);
          ctx.stroke();
          ctx.restore();

          drawPillLabel(
            `${item.tag} ${item.price.toFixed(precision)}`,
            12,
            y,
            isLight ? 'rgba(255,255,255,0.92)' : 'rgba(13,17,23,0.88)',
            item.color,
            item.color,
            { align: 'left', fontSize: 8.5 }
          );
        }

        // London/NY ORB Box
        if (keyLevels.orbHigh !== null && keyLevels.orbLow !== null && candles.length >= 16) {
          const yH = toY(keyLevels.orbHigh);
          const yL = toY(keyLevels.orbLow);
          const xStart = toX(candles[Math.max(0, candles.length - 16)].time) ?? 0;
          if (yH !== null && yL !== null) {
            ctx.fillStyle = 'rgba(2, 132, 199, 0.07)';
            ctx.fillRect(Math.max(0, xStart), Math.min(yH, yL), Math.max(20, plotRight - Math.max(0, xStart)), Math.abs(yL - yH));
          }
        }
      }

      const hasUnifiedAutoDrawings = Array.isArray(autoDrawings);

      // 2C. Liquidity Heatmap Pools (legacy path when autoDrawings is not used)
      if (!hasUnifiedAutoDrawings && showLiquidityPools && liquidityPools.length > 0) {
        for (const pool of liquidityPools) {
          const y = toY(pool.price);
          const x1 = Math.max(0, toX(pool.tStart) ?? 0);
          if (y === null || y < 6 || y > height - 6) continue;
          const bandColor = pool.kind === 'BSL' ? 'rgba(242, 54, 69, 0.20)' : 'rgba(8, 153, 129, 0.20)';
          const strokeColor = pool.kind === 'BSL' ? '#F23645' : '#089981';
          ctx.fillStyle = bandColor;
          ctx.fillRect(x1, y - 5, Math.max(24, plotRight - x1), 10);
          ctx.save();
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = pool.swept ? 1.5 : 1;
          ctx.setLineDash([4, 2]);
          ctx.beginPath();
          ctx.moveTo(x1, y);
          ctx.lineTo(plotRight, y);
          ctx.stroke();
          ctx.restore();

          const poolTagY = tryPlaceRightTagY(y, 17);
          if (poolTagY !== null) {
            drawPillLabel(
              pool.label,
              plotRight - 8,
              poolTagY,
              isLight ? 'rgba(255,255,255,0.95)' : 'rgba(13,17,23,0.92)',
              strokeColor,
              strokeColor,
              { align: 'right', fontSize: 8.5 }
            );
          }
        }
      }

      // 2D. Order Flow Volume Spike Triangles
      if (showLiquidityPools && orderFlow && orderFlow.volumeSpikeIndices.length > 0) {
        for (const idx of orderFlow.volumeSpikeIndices) {
          const bar = candles[idx];
          if (!bar) continue;
          const x = toX(bar.time);
          const y = toY(bar.close >= bar.open ? bar.low : bar.high);
          if (x === null || y === null || x < 4 || x > plotRight - 4) continue;
          const bull = bar.close >= bar.open;
          ctx.save();
          ctx.fillStyle = bull ? '#089981' : '#F23645';
          ctx.beginPath();
          if (bull) {
            ctx.moveTo(x, y + 6);
            ctx.lineTo(x - 4, y + 13);
            ctx.lineTo(x + 4, y + 13);
          } else {
            ctx.moveTo(x, y - 6);
            ctx.lineTo(x - 4, y - 13);
            ctx.lineTo(x + 4, y - 13);
          }
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }

      // 2E. Fibonacci Levels (legacy path when autoDrawings is not used)
      if (!hasUnifiedAutoDrawings && showFibWaves && fibData) {
        for (const lvl of fibData.levels) {
          const y = toY(lvl.price);
          if (y === null || y < 8 || y > height - 8) continue;
          const isGolden = Math.abs(lvl.ratio - 0.618) < 0.005;
          const isHalf = Math.abs(lvl.ratio - 0.5) < 0.005;
          const color = isGolden ? '#F59E0B' : '#C084FC';
          const badgeText = isGolden
            ? `61.8% Golden • ${lvl.price.toFixed(precision)}`
            : isHalf
              ? `50.0% • ${lvl.price.toFixed(precision)}`
              : `${(lvl.ratio * 100).toFixed(1)}% • ${lvl.price.toFixed(precision)}`;
          ctx.save();
          ctx.globalAlpha = 1;
          ctx.strokeStyle = color;
          ctx.lineWidth = 2;
          ctx.setLineDash(isGolden ? [] : [8, 4]);
          ctx.beginPath();
          ctx.moveTo(0, Math.round(y) + 0.5);
          ctx.lineTo(plotRight, Math.round(y) + 0.5);
          ctx.stroke();
          ctx.restore();

          drawPillLabel(
            badgeText,
            10,
            y,
            isLight ? 'rgba(255,255,255,0.96)' : '#0F1626',
            color,
            isLight ? '#131722' : '#FFFFFF',
            { align: 'left', fontSize: 9, checkCollision: false }
          );
        }

        // Vertical Fibonacci Time Zones
        for (const tz of fibData.timeZones) {
          const x = toX(tz);
          if (x === null || x < 4 || x > plotRight - 4) continue;
          ctx.save();
          ctx.strokeStyle = 'rgba(168, 85, 247, 0.35)';
          ctx.lineWidth = 1;
          ctx.setLineDash([2, 4]);
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, height);
          ctx.stroke();
          ctx.restore();
        }
      }

      if (showFibWaves && elliottWyckoff) {
        if (elliottWyckoff.harmonicPattern && elliottWyckoff.harmonicPattern.points.length >= 5) {
          const pts = elliottWyckoff.harmonicPattern.points
            .map((p) => ({ x: toX(p.time), y: toY(p.price), label: p.label }))
            .filter((p): p is { x: number; y: number; label: string } => p.x !== null && p.y !== null);
          if (pts.length >= 4) {
            ctx.save();
            ctx.strokeStyle = 'rgba(168, 85, 247, 0.55)';
            ctx.lineWidth = 1.25;
            ctx.setLineDash([4, 2]);
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
            ctx.stroke();
            ctx.restore();
          }
        }

        for (const w of elliottWyckoff.waves) {
          const x = toX(w.time);
          const y = toY(w.price);
          if (x === null || y === null || x < 10 || x > plotRight - 10) continue;
          drawPillLabel(
            w.label,
            x,
            y - 16,
            isLight ? 'rgba(255,255,255,0.95)' : 'rgba(13,17,23,0.92)',
            '#8B5CF6',
            '#8B5CF6',
            { fontSize: 8.5 }
          );
        }
      }

      // 3A. Unified Editable AI Auto Chart Drawing Engine Layer
      if (hasUnifiedAutoDrawings && autoDrawings) {
        for (const item of autoDrawings) {
          const isSelected = selectedAutoDrawingId === item.id;

          if (item.kind === 'channel') {
            const x1 = toX(item.t1);
            const y1 = toY(item.p1);
            const x2 = toX(item.t2);
            const y2 = toY(item.p2);
            const l1 = item.p3 ?? item.p1;
            const l2 = item.p2 - (item.p1 - l1);
            const yl1 = toY(l1);
            const yl2 = toY(l2);
            if (x1 !== null && y1 !== null && x2 !== null && y2 !== null && yl1 !== null && yl2 !== null) {
              const ym1 = (y1 + yl1) / 2;
              const ym2 = (y2 + yl2) / 2;

              ctx.save();
              ctx.beginPath();
              ctx.moveTo(x1, y1);
              ctx.lineTo(x2, y2);
              ctx.lineTo(x2, yl2);
              ctx.lineTo(x1, yl1);
              ctx.closePath();
              ctx.fillStyle = isLight ? 'rgba(2, 132, 199, 0.065)' : 'rgba(56, 189, 248, 0.08)';
              if (item.bias === 'Bullish') {
                ctx.fillStyle = isLight ? 'rgba(16, 185, 129, 0.065)' : 'rgba(16, 185, 129, 0.085)';
              } else if (item.bias === 'Bearish') {
                ctx.fillStyle = isLight ? 'rgba(244, 63, 94, 0.065)' : 'rgba(244, 63, 94, 0.085)';
              }
              ctx.fill();

              // Upper & lower parallel channel borders
              ctx.strokeStyle = item.color;
              ctx.lineWidth = isSelected ? 2.4 : 1.5;
              if (item.dashed) ctx.setLineDash([6, 4]);
              ctx.beginPath();
              ctx.moveTo(x1, y1);
              ctx.lineTo(x2, y2);
              ctx.moveTo(x1, yl1);
              ctx.lineTo(x2, yl2);
              ctx.stroke();

              // 50% Equilibrium Midline
              ctx.setLineDash([4, 4]);
              ctx.globalAlpha = 0.55;
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(x1, ym1);
              ctx.lineTo(x2, ym2);
              ctx.stroke();
              ctx.restore();

              const badgeX = (x1 + x2) / 2;
              const badgeY = Math.min(y1, y2) - 12;
              if (badgeX >= 10 && badgeX <= plotRight - 10 && badgeY >= 6 && badgeY <= height - 6) {
                drawPillLabel(
                  item.label,
                  Math.min(plotRight - 42, badgeX),
                  badgeY,
                  isLight ? 'rgba(255,255,255,0.94)' : 'rgba(15,22,38,0.92)',
                  item.color,
                  item.color,
                  { fontSize: 8.5 }
                );
              }
            }
          } else if (item.kind === 'zone') {
            const rawX1 = toX(item.t1);
            const rawX2 = toX(item.t2);
            const x1 = rawX1 ?? 0;
            const x2 = Math.min(plotRight, (rawX2 ?? plotRight) + 28);
            const yTop = toY(item.p1);
            const yBot = toY(item.p2);
            if (yTop !== null && yBot !== null && x2 > 0 && x1 <= plotRight) {
              const rawDrawY = Math.min(yTop, yBot);
              const rawDrawBot = Math.max(yTop, yBot);
              if (rawDrawBot >= 0 && rawDrawY <= height) {
                const drawX1 = Math.max(0, x1);
                const drawY = rawDrawY;
                const drawH = Math.max(3, rawDrawBot - rawDrawY);
                const drawW = Math.max(10, x2 - drawX1);
                const isBull = item.bias === 'Bullish';
                const isMit = Boolean(item.mitigated);

                ctx.save();
                ctx.fillStyle = isMit
                  ? 'rgba(148, 163, 184, 0.06)'
                  : isBull
                    ? 'rgba(16, 185, 129, 0.12)'
                    : 'rgba(244, 63, 94, 0.12)';
                ctx.strokeStyle = isSelected
                  ? '#F59E0B'
                  : isMit
                    ? 'rgba(148, 163, 184, 0.45)'
                    : item.color;
                ctx.lineWidth = isSelected ? 2 : 1.1;
                if (item.dashed) ctx.setLineDash([4, 3]);
                ctx.fillRect(drawX1, drawY, drawW, drawH);
                ctx.strokeRect(drawX1, drawY, drawW, drawH);
                ctx.restore();

                const midY = drawY + drawH / 2;
                if ((drawH >= 6 || isSelected) && midY >= 6 && midY <= height - 6) {
                  const tag = isMit
                    ? `${item.label} (Mit)`
                    : item.subLabel
                      ? `${item.label} ${item.subLabel}`
                      : item.label;
                  drawPillLabel(
                    tag,
                    Math.min(plotRight - 42, drawX1 + 10),
                    midY,
                    isLight ? 'rgba(255,255,255,0.92)' : 'rgba(13,17,23,0.9)',
                    isMit ? 'rgba(148, 163, 184, 0.7)' : item.color,
                    isMit ? '#64748B' : item.color,
                    { align: 'left', fontSize: 8 }
                  );
                }
              }
            }
          } else if (item.kind === 'sr') {
            const y = toY(item.p1);
            if (y !== null && y >= 8 && y <= height - 8) {
              ctx.save();
              ctx.globalAlpha = isSelected ? 1 : 0.85;
              ctx.strokeStyle = isSelected ? '#F59E0B' : item.color;
              ctx.lineWidth = isSelected ? 2.2 : 1.5;
              if (item.dashed) ctx.setLineDash([5, 4]);
              ctx.beginPath();
              ctx.moveTo(0, y);
              ctx.lineTo(plotRight, y);
              ctx.stroke();
              ctx.restore();

              drawPillLabel(
                isCompactMobile
                  ? `${item.label} ${item.p1.toFixed(precision)}`
                  : `${item.label} • ${item.p1.toFixed(precision)}`,
                8,
                y,
                isLight ? 'rgba(255,255,255,0.94)' : 'rgba(15,22,38,0.92)',
                isSelected ? '#F59E0B' : item.color,
                isLight ? '#0F172A' : '#FFFFFF',
                { align: 'left', fontSize: isCompactMobile ? 8.5 : 9 }
              );
            }
          } else if (item.kind === 'trendline') {
            const x1 = toX(item.t1);
            const y1 = toY(item.p1);
            const x2 = toX(item.t2);
            const y2 = toY(item.p2);
            if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
              ctx.save();
              ctx.globalAlpha = isSelected ? 1 : 0.78;
              ctx.strokeStyle = isSelected ? '#F59E0B' : item.color;
              ctx.lineWidth = isSelected ? 2.4 : 1.65;
              if (item.dashed) ctx.setLineDash([6, 4]);
              ctx.beginPath();
              ctx.moveTo(x1, y1);
              ctx.lineTo(x2, y2);
              ctx.stroke();
              ctx.restore();
            }
          } else if (item.kind === 'fib' && item.fibLevels) {
            const ax1 = toX(item.t1);
            const ay1 = toY(item.p1);
            const ax2 = toX(item.t2);
            const ay2 = toY(item.p2);
            const fibStartX =
              ax1 !== null && ax2 !== null
                ? Math.max(0, Math.min(ax1, ax2) - 10)
                : Math.max(0, plotRight * 0.25);

            if (ax1 !== null && ay1 !== null && ax2 !== null && ay2 !== null) {
              ctx.save();
              ctx.strokeStyle = isSelected ? '#F59E0B' : 'rgba(192, 132, 252, 0.7)';
              ctx.lineWidth = isSelected ? 2 : 1.25;
              ctx.setLineDash([3, 3]);
              ctx.beginPath();
              ctx.moveTo(ax1, ay1);
              ctx.lineTo(ax2, ay2);
              ctx.stroke();
              ctx.restore();
            }

            // Golden pocket 0.5 - 0.618 soft fill
            const lvl50 = item.fibLevels.find((l) => Math.abs(l.ratio - 0.5) < 0.005);
            const lvl618 = item.fibLevels.find((l) => Math.abs(l.ratio - 0.618) < 0.005);
            if (lvl50 && lvl618) {
              const y50 = toY(lvl50.price);
              const y618 = toY(lvl618.price);
              if (y50 !== null && y618 !== null) {
                ctx.fillStyle = isLight ? 'rgba(245, 158, 11, 0.08)' : 'rgba(245, 158, 11, 0.11)';
                ctx.fillRect(
                  fibStartX,
                  Math.min(y50, y618),
                  Math.max(18, plotRight - fibStartX),
                  Math.abs(y618 - y50)
                );
              }
            }

            for (const lvl of item.fibLevels) {
              const y = toY(lvl.price);
              if (y === null || y < 8 || y > height - 8) continue;
              const isGolden = Math.abs(lvl.ratio - 0.618) < 0.005;
              const isHalf = Math.abs(lvl.ratio - 0.5) < 0.005;
              const isExtremum = lvl.ratio === 0 || lvl.ratio === 1;
              const col = isGolden ? '#F59E0B' : isHalf ? '#10B981' : item.color;
              ctx.save();
              ctx.globalAlpha = isExtremum ? 0.55 : isGolden || isSelected ? 0.95 : 0.72;
              ctx.strokeStyle = col;
              ctx.lineWidth = isGolden || isSelected ? 1.7 : 1.1;
              if (!isGolden && item.dashed !== false) ctx.setLineDash([5, 4]);
              ctx.beginPath();
              ctx.moveTo(fibStartX, Math.round(y) + 0.5);
              ctx.lineTo(plotRight, Math.round(y) + 0.5);
              ctx.stroke();
              ctx.restore();

              if (!isCompactMobile || isGolden || isHalf || isSelected) {
                const fibTagY = tryPlaceRightTagY(y, 16);
                if (fibTagY !== null) {
                  const badgeText = isGolden
                    ? `61.8% • ${lvl.price.toFixed(precision)}`
                    : `${(lvl.ratio * 100).toFixed(lvl.ratio === 0 || lvl.ratio === 1 ? 0 : 1)}%`;
                  drawPillLabel(
                    badgeText,
                    plotRight - 6,
                    fibTagY,
                    isLight ? 'rgba(255,255,255,0.95)' : 'rgba(15,22,38,0.92)',
                    col,
                    isLight ? '#0F172A' : '#FFFFFF',
                    { align: 'right', fontSize: 8 }
                  );
                }
              }
            }
          } else if (item.kind === 'pattern' && item.polylines) {
            for (const ln of item.polylines) {
              const pts: Array<{ x: number; y: number }> = [];
              for (const p of ln.points) {
                const x = toX(p.time);
                const y = toY(p.price);
                if (x !== null && y !== null) pts.push({ x, y });
              }
              if (pts.length < 2) continue;
              ctx.save();
              ctx.strokeStyle = isSelected ? '#F59E0B' : ln.color;
              ctx.lineWidth = isSelected ? 2.4 : ln.width ?? 1.7;
              if (ln.dashed) ctx.setLineDash([5, 4]);
              ctx.beginPath();
              ctx.moveTo(pts[0].x, pts[0].y);
              for (let j = 1; j < pts.length; j += 1) ctx.lineTo(pts[j].x, pts[j].y);
              ctx.stroke();
              ctx.restore();
            }

            if (item.badgePoint) {
              const bx = toX(item.badgePoint.time);
              const by = toY(item.badgePoint.price);
              if (bx !== null && by !== null && bx >= 20 && bx <= plotRight - 20) {
                const offsetY = item.badgePoint.position === 'above' ? by - 24 : by + 24;
                drawPillLabel(
                  item.label,
                  bx,
                  offsetY,
                  isLight ? 'rgba(255,255,255,0.96)' : 'rgba(13,17,23,0.94)',
                  isSelected ? '#F59E0B' : item.color,
                  isSelected ? '#F59E0B' : item.color,
                  { fontSize: 9 }
                );
              }
            }
          } else if (item.kind === 'structure_break') {
            const x1 = toX(item.t1);
            const x2 = toX(item.t2);
            const y = toY(item.p1);
            if (x1 !== null && x2 !== null && y !== null && x2 >= 0 && x1 <= plotRight && y >= 6 && y <= height - 6) {
              const clampedX1 = Math.max(0, x1);
              const clampedX2 = Math.min(plotRight, x2);
              if (clampedX2 - clampedX1 >= 4) {
                ctx.save();
                ctx.strokeStyle = isSelected ? '#F59E0B' : item.color;
                ctx.lineWidth = isSelected ? 2.2 : item.label === 'CHoCH' ? 1.6 : 1.15;
                if (item.dashed) ctx.setLineDash([4, 3]);
                ctx.beginPath();
                ctx.moveTo(clampedX1, y);
                ctx.lineTo(clampedX2, y);
                ctx.stroke();
                ctx.restore();

                drawPillLabel(
                  item.label,
                  (clampedX1 + clampedX2) / 2,
                  item.direction === 'bull' ? y - 10 : y + 10,
                  isLight ? 'rgba(255,255,255,0.94)' : 'rgba(13,17,23,0.92)',
                  isSelected ? '#F59E0B' : item.color,
                  isSelected ? '#F59E0B' : item.color,
                  { fontSize: 8 }
                );
              }
            }
          } else if (item.kind === 'liquidity_line') {
            const y = toY(item.p1);
            const x1 = Math.max(0, toX(item.t1) ?? 0);
            if (y !== null && y >= 6 && y <= height - 6) {
              ctx.save();
              ctx.fillStyle = item.bias === 'Bearish' ? 'rgba(244, 63, 94, 0.14)' : 'rgba(16, 185, 129, 0.14)';
              ctx.fillRect(x1, y - 4, Math.max(20, plotRight - x1), 8);
              ctx.strokeStyle = isSelected ? '#F59E0B' : item.color;
              ctx.lineWidth = isSelected ? 2 : 1.1;
              if (item.dashed !== false) ctx.setLineDash([4, 3]);
              ctx.beginPath();
              ctx.moveTo(x1, y);
              ctx.lineTo(plotRight, y);
              ctx.stroke();
              ctx.restore();

              const liqTagY = tryPlaceRightTagY(y, 16);
              if (liqTagY !== null) {
                drawPillLabel(
                  item.label,
                  plotRight - 8,
                  liqTagY,
                  isLight ? 'rgba(255,255,255,0.95)' : 'rgba(13,17,23,0.92)',
                  isSelected ? '#F59E0B' : item.color,
                  isSelected ? '#F59E0B' : item.color,
                  { align: 'right', fontSize: 8 }
                );
              }
            }
          } else if (item.kind === 'liquidity_sweep') {
            const lx = toX(item.t1);
            const ly = toY(item.p1);
            if (lx !== null && ly !== null && lx >= 0 && lx <= plotRight) {
              const isBear = item.direction === 'bear';
              ctx.save();
              ctx.strokeStyle = item.color;
              ctx.lineWidth = 1.2;
              ctx.setLineDash([2, 2]);
              ctx.beginPath();
              ctx.moveTo(lx, ly + (isBear ? -16 : 16));
              ctx.lineTo(lx, ly);
              ctx.stroke();
              ctx.restore();

              drawPillLabel(
                isCompactMobile ? '💧 LIQ' : '💧 LIQ SWEEP',
                lx,
                isBear ? ly - 20 : ly + 20,
                isLight ? 'rgba(255,255,255,0.95)' : 'rgba(13,17,23,0.92)',
                item.color,
                item.color,
                { fontSize: 8 }
              );
            }
          }

          // TradingView-style Circular Anchor Drag Handles when selected
          if (isSelected) {
            const handles = getAutoDrawingHandles(item, toX, toY, plotRight);
            for (const h of handles) {
              ctx.save();
              ctx.shadowColor = 'rgba(245, 158, 11, 0.55)';
              ctx.shadowBlur = 6;
              ctx.fillStyle = isLight ? '#FFFFFF' : '#0F1626';
              ctx.strokeStyle = item.locked ? '#94A3B8' : '#F59E0B';
              ctx.lineWidth = 2.25;
              ctx.beginPath();
              ctx.arc(h.x, h.y, 5.5, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
              ctx.restore();
            }
          }
        }
      }

      // 3B. Structure Rendering (SMC Lite or Legacy when autoDrawings prop is omitted)
      if (structure) {
        if (showSmcLite || (!hasUnifiedAutoDrawings && showBosChoch)) {
          const obMitMap = new Map<number, ZoneMitigationItem>();
          for (const zm of zoneMitigations) {
            obMitMap.set(zm.tStart, zm);
          }

          const obList = showSmcLite
            ? structure.orderBlocks.filter((ob) => !ob.mitigated && !obMitMap.get(ob.startTime)?.mitigated).slice(-4)
            : structure.orderBlocks;

          for (let i = 0; i < obList.length; i += 1) {
            const ob = obList[i];
            const mit = obMitMap.get(ob.startTime);
            const isMitigated = ob.mitigated || Boolean(mit?.mitigated);
            const x1 = toX(ob.startTime) ?? 0;
            const x2 = Math.min(plotRight, (toX(ob.endTime) ?? plotRight) + 28);
            const yTop = toY(ob.high);
            const yBot = toY(ob.low);
            if (yTop === null || yBot === null || x2 <= 0 || x1 > plotRight) continue;
            const drawY = Math.min(yTop, yBot);
            const drawBot = Math.max(yTop, yBot);
            if (drawBot < 0 || drawY > height) continue;
            const drawX1 = Math.max(0, x1);
            const drawH = Math.max(3, drawBot - drawY);
            const isBull = ob.type === 'Bullish';

            ctx.fillStyle = isMitigated
              ? 'rgba(148, 163, 184, 0.06)'
              : isBull
                ? 'rgba(5, 150, 105, 0.12)'
                : 'rgba(220, 38, 38, 0.12)';
            ctx.strokeStyle = isMitigated
              ? 'rgba(148, 163, 184, 0.25)'
              : isBull
                ? 'rgba(5, 150, 105, 0.45)'
                : 'rgba(220, 38, 38, 0.45)';
            ctx.lineWidth = 1;
            ctx.fillRect(drawX1, drawY, Math.max(8, x2 - drawX1), drawH);
            ctx.strokeRect(drawX1, drawY, Math.max(8, x2 - drawX1), drawH);

            const obMidY = drawY + drawH / 2;
            if (!isMitigated && obMidY >= 6 && obMidY <= height - 6) {
              const fillTag = showSmcLite
                ? (isBull ? 'Bull OB' : 'Bear OB')
                : (mit && mit.fillPct > 0 ? `OB ${mit.fillPct}%` : 'OB');
              drawPillLabel(
                fillTag,
                Math.min(plotRight - 42, drawX1 + 10),
                obMidY,
                isLight ? 'rgba(255,255,255,0.94)' : 'rgba(13,17,23,0.88)',
                isBull ? 'rgba(5, 150, 105, 0.65)' : 'rgba(220, 38, 38, 0.65)',
                isBull ? '#089981' : '#F23645',
                { align: 'left', fontSize: 8 }
              );
            }
          }

          const fvgList = showSmcLite
            ? structure.fvgs.filter((f) => !f.mitigated && !obMitMap.get(f.startTime)?.mitigated).slice(-4)
            : structure.fvgs;

          for (let i = 0; i < fvgList.length; i += 1) {
            const fvg = fvgList[i];
            const mit = obMitMap.get(fvg.startTime);
            const isMitigated = fvg.mitigated || Boolean(mit?.mitigated);
            const x1 = toX(fvg.startTime) ?? 0;
            const x2 = Math.min(plotRight, (toX(fvg.endTime) ?? plotRight) + 20);
            const yTop = toY(fvg.high);
            const yBot = toY(fvg.low);
            if (yTop === null || yBot === null || x2 <= 0 || x1 > plotRight) continue;
            const drawY = Math.min(yTop, yBot);
            const drawBot = Math.max(yTop, yBot);
            if (drawBot < 0 || drawY > height) continue;
            const drawX1 = Math.max(0, x1);
            const drawH = Math.max(2, drawBot - drawY);
            const drawW = Math.max(8, x2 - drawX1);
            const isBull = fvg.type === 'Bullish';

            ctx.fillStyle = isMitigated
              ? 'rgba(148, 163, 184, 0.05)'
              : isBull
                ? 'rgba(8, 153, 129, 0.10)'
                : 'rgba(242, 54, 69, 0.10)';
            ctx.fillRect(drawX1, drawY, drawW, drawH);

            const fvgMidY = drawY + drawH / 2;
            if (!isMitigated && drawH >= 7 && drawW >= 20 && fvgMidY >= 6 && fvgMidY <= height - 6) {
              const fillTag = showSmcLite ? 'FVG' : (mit && mit.fillPct > 0 ? `FVG ${mit.fillPct}%` : 'FVG');
              drawPillLabel(
                fillTag,
                Math.min(plotRight - 36, drawX1 + 10),
                fvgMidY,
                isLight ? 'rgba(255,255,255,0.92)' : 'rgba(13,17,23,0.88)',
                isBull ? 'rgba(8, 153, 129, 0.55)' : 'rgba(242, 54, 69, 0.55)',
                isBull ? '#089981' : '#F23645',
                { align: 'left', fontSize: 7.5 }
              );
            }
          }
        }

        // 4. Support (#00E5FF) & Resistance (#FF4D6D) Horizontal Levels + Non-Overlapping Left-Side Badges
        if (!hasUnifiedAutoDrawings && showSupportResistance) {
          for (let i = 0; i < structure.srLevels.length; i += 1) {
            const sr = structure.srLevels[i];
            const y = toY(sr.price);
            if (y === null || y < 8 || y > height - 8) continue;
            const lineColor = sr.kind === 'support' ? '#00E5FF' : '#FF4D6D';

            ctx.save();
            ctx.globalAlpha = 0.85;
            ctx.strokeStyle = lineColor;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(plotRight, y);
            ctx.stroke();
            ctx.restore();

            drawPillLabel(
              isCompactMobile
                ? `${sr.label} ${sr.price.toFixed(precision)}`
                : `${sr.label} • ${sr.price.toFixed(precision)}`,
              8,
              y,
              isLight ? 'rgba(255,255,255,0.92)' : 'rgba(15,22,38,0.92)',
              lineColor,
              isLight ? '#0F172A' : '#FFFFFF',
              { align: 'left', fontSize: isCompactMobile ? 8.5 : 9 }
            );
          }

          if (Array.isArray(structure.channels)) {
            for (const ch of structure.channels) {
              const x1 = toX(ch.upperPoints[0]?.time);
              const y1 = toY(ch.upperPoints[0]?.price);
              const x2 = toX(ch.upperPoints[1]?.time);
              const y2 = toY(ch.upperPoints[1]?.price);
              const yl1 = toY(ch.lowerPoints[0]?.price);
              const yl2 = toY(ch.lowerPoints[1]?.price);
              if (x1 !== null && y1 !== null && x2 !== null && y2 !== null && yl1 !== null && yl2 !== null) {
                ctx.save();
                ctx.fillStyle = isLight ? 'rgba(2, 132, 199, 0.06)' : 'rgba(56, 189, 248, 0.075)';
                ctx.beginPath();
                ctx.moveTo(x1, y1);
                ctx.lineTo(x2, y2);
                ctx.lineTo(x2, yl2);
                ctx.lineTo(x1, yl1);
                ctx.closePath();
                ctx.fill();
                ctx.strokeStyle = ch.color;
                ctx.lineWidth = 1.3;
                ctx.beginPath();
                ctx.moveTo(x1, y1);
                ctx.lineTo(x2, y2);
                ctx.moveTo(x1, yl1);
                ctx.lineTo(x2, yl2);
                ctx.stroke();
                ctx.restore();
              }
            }
          }

          const hasPatternLines = Boolean(showPatterns && structure.pattern && structure.pattern.lines.length > 0);
          if (!hasPatternLines && Array.isArray(structure.diagonalTrendlines)) {
            for (let i = 0; i < structure.diagonalTrendlines.length; i += 1) {
              const dt = structure.diagonalTrendlines[i];
              const pts: Array<{ x: number; y: number }> = [];
              for (let j = 0; j < dt.points.length; j += 1) {
                const p = dt.points[j];
                const x = toX(p.time);
                const y = toY(p.price);
                if (x !== null && y !== null) pts.push({ x, y });
              }
              if (pts.length < 2) continue;
              ctx.save();
              ctx.globalAlpha = 0.55;
              ctx.strokeStyle = dt.color;
              ctx.lineWidth = 1.35;
              ctx.setLineDash([5, 4]);
              ctx.beginPath();
              ctx.moveTo(pts[0].x, pts[0].y);
              for (let j = 1; j < pts.length; j += 1) ctx.lineTo(pts[j].x, pts[j].y);
              ctx.stroke();
              ctx.restore();
            }
          }
        }

        // 5. Chart Patterns, Candlestick Patterns & Liquidity Sweeps
        if (showPatterns) {
          if (!hasUnifiedAutoDrawings && structure.pattern) {
            for (let i = 0; i < structure.pattern.lines.length; i += 1) {
              const ln = structure.pattern.lines[i];
              const pts: Array<{ x: number; y: number }> = [];
              for (let j = 0; j < ln.points.length; j += 1) {
                const p = ln.points[j];
                const x = toX(p.time);
                const y = toY(p.price);
                if (x !== null && y !== null) pts.push({ x, y });
              }
              if (pts.length < 2) continue;
              ctx.save();
              ctx.strokeStyle = ln.color;
              ctx.lineWidth = ln.width ?? 1.6;
              if (ln.dashed) ctx.setLineDash([5, 4]);
              ctx.beginPath();
              ctx.moveTo(pts[0].x, pts[0].y);
              for (let j = 1; j < pts.length; j += 1) ctx.lineTo(pts[j].x, pts[j].y);
              ctx.stroke();
              ctx.restore();
            }

            const bp = structure.pattern.badgePoint;
            const bx = toX(bp.time);
            const by = toY(bp.price);
            if (bx !== null && by !== null && bx >= 20 && bx <= plotRight - 20) {
              const offsetY = bp.position === 'above' ? by - 26 : by + 26;
              const badgeColor =
                structure.pattern.info.bias === 'Bullish'
                  ? '#089981'
                  : structure.pattern.info.bias === 'Bearish'
                    ? '#F23645'
                    : '#F59E0B';
              drawPillLabel(
                structure.pattern.info.name,
                bx,
                offsetY,
                isLight ? 'rgba(255,255,255,0.95)' : 'rgba(13,17,23,0.94)',
                badgeColor,
                badgeColor,
                { fontSize: 9 }
              );
            }
          }

          if (structure.candlestickPattern) {
            const cp = structure.candlestickPattern;
            const cx = toX(cp.time);
            const cy = toY(cp.price);
            if (cx !== null && cy !== null && cx >= 10 && cx <= plotRight - 10) {
              const isBull = cp.bias === 'Bullish';
              drawPillLabel(
                cp.name,
                cx,
                isBull ? cy + 18 : cy - 18,
                isLight ? 'rgba(255,255,255,0.95)' : 'rgba(13,17,23,0.94)',
                isBull ? '#089981' : '#F23645',
                isBull ? '#089981' : '#F23645',
                { fontSize: 8.5 }
              );
            }
          }

          if (!hasUnifiedAutoDrawings && Array.isArray(structure.liquiditySweeps)) {
            const sweepStart = isCompactMobile
              ? Math.max(0, structure.liquiditySweeps.length - 2)
              : 0;
            for (let i = sweepStart; i < structure.liquiditySweeps.length; i += 1) {
              const lq = structure.liquiditySweeps[i];
              const lx = toX(lq.time);
              const ly = toY(lq.wickPrice);
              if (lx === null || ly === null || lx < 0 || lx > plotRight) continue;
              const isBear = lq.direction === 'bear';
              ctx.save();
              ctx.strokeStyle = lq.color;
              ctx.lineWidth = 1.2;
              ctx.setLineDash([2, 2]);
              ctx.beginPath();
              ctx.moveTo(lx, ly + (isBear ? -18 : 18));
              ctx.lineTo(lx, ly);
              ctx.stroke();
              ctx.restore();

              drawPillLabel(
                isCompactMobile ? lq.label.replace('LIQUIDITY ', 'LIQ ') : lq.label,
                lx,
                isBear ? ly - 22 : ly + 22,
                isLight ? 'rgba(255,255,255,0.95)' : 'rgba(13,17,23,0.92)',
                lq.color,
                lq.color,
                { fontSize: 8 }
              );
            }
          }
        }

        // 6. BOS / CHoCH Break Segments & Labels (SMC Lite or legacy path)
        if (showSmcLite || (!hasUnifiedAutoDrawings && showBosChoch)) {
          const maxBreaks = showSmcLite ? (isCompactMobile ? 4 : 6) : (isCompactMobile ? 2 : structure.breaks.length);
          const breakStart = Math.max(0, structure.breaks.length - maxBreaks);
          for (let i = breakStart; i < structure.breaks.length; i += 1) {
            const seg = structure.breaks[i];
            const x1 = toX(seg.t1);
            const x2 = toX(seg.t2);
            const y = toY(seg.price);
            if (x1 === null || x2 === null || y === null) continue;
            if (x2 < 0 || x1 > plotRight || y < 6 || y > height - 6) continue;
            const clampedX1 = Math.max(0, x1);
            const clampedX2 = Math.min(plotRight, x2);
            if (clampedX2 - clampedX1 < 4) continue;

            ctx.save();
            ctx.strokeStyle = seg.color;
            ctx.lineWidth = seg.kind === 'CHoCH' ? 1.6 : 1.15;
            if (seg.kind !== 'CHoCH') ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.moveTo(clampedX1, y);
            ctx.lineTo(clampedX2, y);
            ctx.stroke();
            ctx.restore();

            drawPillLabel(
              seg.kind,
              (clampedX1 + clampedX2) / 2,
              seg.direction === 'bull' ? y - 10 : y + 10,
              isLight ? 'rgba(255,255,255,0.92)' : 'rgba(13,17,23,0.9)',
              seg.color,
              seg.color,
              { fontSize: 8 }
            );
          }
        }

        // 7. Swing Labels (HH / HL / LH / LL)
        if (showSwingLabels) {
          for (let i = structure.swings.length - 1; i >= 0; i -= 1) {
            const sw = structure.swings[i];
            const x = toX(sw.time);
            const y = toY(sw.price);
            if (x === null || y === null || x < 14 || x > plotRight - 14) continue;
            if (y < 14 || y > height - 14) continue;
            drawPillLabel(
              sw.label,
              x,
              sw.position === 'above' ? y - 14 : y + 14,
              isLight ? 'rgba(255,255,255,0.92)' : 'rgba(13,17,23,0.88)',
              sw.color,
              sw.color,
              { fontSize: 8.5 }
            );
          }
        }
      }

      // 7B. Auto RSI Divergence Trendlines (Thin 1.5px Dashed Lines + Semi-Transparent Bull/Bear Badges)
      if (showRsiDivergence && candles.length >= 24) {
        let divCache = rsiDivCacheRef.current;
        if (!divCache || divCache.key !== seriesCacheKey) {
          divCache = { key: seriesCacheKey, data: calcRsiDivergenceEngine(candles, 14, 4) };
          rsiDivCacheRef.current = divCache;
        }
        for (const div of divCache.data) {
          const x1 = toX(div.t1);
          const y1 = toY(div.p1);
          const x2 = toX(div.t2);
          const y2 = toY(div.p2);
          if (x1 === null || y1 === null || x2 === null || y2 === null) continue;
          if ((x1 < -400 && x2 < -400) || (x1 > plotRight + 400 && x2 > plotRight + 400)) continue;

          const isBull = div.kind === 'BULLISH';
          const color = isBull ? '#10B981' : '#F43F5E';

          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 3]);
          ctx.globalAlpha = 0.85;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();

          ctx.setLineDash([]);
          ctx.globalAlpha = 0.9;
          ctx.fillStyle = color;
          ctx.strokeStyle = isLight ? '#FFFFFF' : '#0F172A';
          ctx.lineWidth = 1.25;
          for (const pt of [
            { x: x1, y: y1 },
            { x: x2, y: y2 },
          ]) {
            if (pt.x >= 0 && pt.x <= plotRight && pt.y >= 4 && pt.y <= height - 4) {
              ctx.beginPath();
              ctx.arc(pt.x, pt.y, 2.8, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }
          }
          ctx.restore();

          if (x2 >= 8 && x2 <= plotRight - 8 && y2 >= 10 && y2 <= height - 10) {
            drawPillLabel(
              isBull ? 'Bull' : 'Bear',
              Math.min(plotRight - 22, Math.max(22, x2)),
              isBull ? Math.min(height - 10, y2 + 16) : Math.max(10, y2 - 16),
              isBull ? 'rgba(16, 185, 129, 0.16)' : 'rgba(244, 63, 94, 0.16)',
              isBull ? 'rgba(16, 185, 129, 0.45)' : 'rgba(244, 63, 94, 0.45)',
              isBull ? (isLight ? '#059669' : '#34D399') : (isLight ? '#E11D48' : '#FB7185'),
              { fontSize: 8 }
            );
          }
        }
      }

      // 7C. Ghost Candles What-If Projected Path (2.5px Glowing Cyan/Gold Vector + Directional Arrowhead)
      if (showGhostCandles && ghostPath && ghostPath.primary.length >= 2) {
        const pPts = ghostPath.primary
          .map((p) => ({ x: toX(p.time), y: toY(p.price) }))
          .filter((p): p is { x: number; y: number } => p.x !== null && p.y !== null);
        if (pPts.length >= 2) {
          const firstPt = pPts[0];
          const lastPt = pPts[pPts.length - 1];
          const prevPt = pPts[pPts.length - 2];
          ctx.save();
          const vecGrad = ctx.createLinearGradient(firstPt.x, firstPt.y, lastPt.x, lastPt.y);
          vecGrad.addColorStop(0, '#00E5FF');
          vecGrad.addColorStop(1, '#F59E0B');
          ctx.strokeStyle = vecGrad;
          ctx.lineWidth = 2.5;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.shadowColor = 'rgba(0, 229, 255, 0.75)';
          ctx.shadowBlur = 8;
          ctx.beginPath();
          ctx.moveTo(firstPt.x, firstPt.y);
          for (let i = 1; i < pPts.length; i += 1) ctx.lineTo(pPts[i].x, pPts[i].y);
          ctx.stroke();

          // Crisp Directional Arrowhead at tip
          const angle = Math.atan2(lastPt.y - prevPt.y, lastPt.x - prevPt.x);
          const headLen = 9;
          ctx.fillStyle = '#F59E0B';
          ctx.shadowColor = 'rgba(245, 158, 11, 0.85)';
          ctx.beginPath();
          ctx.moveTo(lastPt.x, lastPt.y);
          ctx.lineTo(
            lastPt.x - headLen * Math.cos(angle - Math.PI / 6),
            lastPt.y - headLen * Math.sin(angle - Math.PI / 6)
          );
          ctx.lineTo(
            lastPt.x - headLen * Math.cos(angle + Math.PI / 6),
            lastPt.y - headLen * Math.sin(angle + Math.PI / 6)
          );
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        const iPts = ghostPath.invalidation
          .map((p) => ({ x: toX(p.time), y: toY(p.price) }))
          .filter((p): p is { x: number; y: number } => p.x !== null && p.y !== null);
        if (iPts.length >= 2) {
          ctx.save();
          ctx.strokeStyle = '#FF2A5F';
          ctx.lineWidth = 1.6;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(iPts[0].x, iPts[0].y);
          for (let i = 1; i < iPts.length; i += 1) ctx.lineTo(iPts[i].x, iPts[i].y);
          ctx.stroke();
          ctx.restore();
        }
      }

      // 7C-PRO-1. Pro Historical Chart Pattern Detector (Strict 5-bar Swing Geometry, Bounded Start->Breakout)
      if (showProPatterns && candles.length >= 24) {
        let patCache = proPatternsCacheRef.current;
        if (!patCache || patCache.key !== seriesCacheKey) {
          patCache = { key: seriesCacheKey, data: detectProChartPatterns(candles) };
          proPatternsCacheRef.current = patCache;
        }
        for (const pat of patCache.data) {
          let anyLineVisible = false;
          for (const ln of pat.lines) {
            const pts: Array<{ x: number; y: number }> = [];
            for (const p of ln.points) {
              const x = toX(p.time);
              const y = toY(p.price);
              if (x !== null && y !== null) pts.push({ x, y });
            }
            if (pts.length < 2) continue;
            const minX = Math.min(...pts.map((p) => p.x));
            const maxX = Math.max(...pts.map((p) => p.x));
            if (maxX < -30 || minX > plotRight + 30) continue;
            anyLineVisible = true;

            ctx.save();
            ctx.strokeStyle = ln.color;
            ctx.lineWidth = 1.5;
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            if (ln.dashed) ctx.setLineDash([5, 4]);
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let j = 1; j < pts.length; j += 1) ctx.lineTo(pts[j].x, pts[j].y);
            ctx.stroke();

            ctx.setLineDash([]);
            ctx.fillStyle = ln.color;
            for (const pt of [pts[0], pts[pts.length - 1]]) {
              if (pt.x >= 0 && pt.x <= plotRight && pt.y >= 4 && pt.y <= height - 4) {
                ctx.beginPath();
                ctx.arc(pt.x, pt.y, 2.5, 0, Math.PI * 2);
                ctx.fill();
              }
            }
            ctx.restore();
          }

          if (anyLineVisible) {
            const bx = toX(pat.badgePoint.time);
            const by = toY(pat.badgePoint.price);
            if (bx !== null && by !== null && bx >= 16 && bx <= plotRight - 16) {
              const badgeColor = pat.bias === 'Bullish' ? '#16A34A' : '#DC2626';
              drawPillLabel(
                pat.name,
                bx,
                pat.badgePoint.position === 'above' ? by - 20 : by + 20,
                isLight ? 'rgba(255,255,255,0.95)' : 'rgba(15,23,42,0.94)',
                badgeColor,
                badgeColor,
                { fontSize: 8.5 }
              );
            }
          }
        }
      }

      // 7C-PRO-2. Anchored VWAP (Major Visible Swing High & Swing Low Cumulative VWAP)
      if (showAnchoredVwap && candles.length >= 6) {
        const range = ts.getVisibleLogicalRange();
        const fromIdx = range ? Math.max(0, Math.floor(range.from)) : Math.max(0, candles.length - 120);
        const toIdx = range ? Math.min(candles.length - 1, Math.ceil(range.to)) : candles.length - 1;
        const avKey = `${seriesCacheKey}:${fromIdx}:${toIdx}`;
        let avCache = anchoredVwapCacheRef.current;
        if (!avCache || avCache.key !== avKey) {
          avCache = { key: avKey, data: calcAnchoredVwapSeries(candles, fromIdx, toIdx) };
          anchoredVwapCacheRef.current = avCache;
        }
        const avLines = [avCache.data.highAnchor, avCache.data.lowAnchor];
        for (const av of avLines) {
          if (!av || av.points.length < 2) continue;
          const pts: Array<{ x: number; y: number; value: number }> = [];
          for (const p of av.points) {
            const x = toX(p.time);
            const y = toY(p.value);
            if (x !== null && y !== null && x >= -40 && x <= plotRight + 40) {
              pts.push({ x, y, value: p.value });
            }
          }
          if (pts.length < 2) continue;
          ctx.save();
          ctx.strokeStyle = av.color;
          ctx.lineWidth = 1.5;
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let j = 1; j < pts.length; j += 1) ctx.lineTo(pts[j].x, pts[j].y);
          ctx.stroke();

          // Anchor point marker on exact swing high/low bar
          const ax = toX(av.anchorTime);
          const ay = toY(av.anchorPrice);
          if (ax !== null && ay !== null && ax >= 0 && ax <= plotRight) {
            ctx.fillStyle = av.color;
            ctx.strokeStyle = isLight ? '#FFFFFF' : '#0F172A';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(ax, ay, 3.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();

          const lastPt = pts[pts.length - 1];
          const avTagY = lastPt ? tryPlaceRightTagY(lastPt.y, 16) : null;
          if (lastPt && avTagY !== null) {
            drawPillLabel(
              `${av.label} ${lastPt.value.toFixed(precision)}`,
              plotRight - 8,
              avTagY,
              isLight ? 'rgba(255,255,255,0.95)' : 'rgba(15,23,42,0.92)',
              av.color,
              av.color,
              { align: 'right', fontSize: 8 }
            );
          }
        }
      }

      // 7C-PRO-3. Multi-Timeframe SMC (Strict Body-Close BOS/CHoCH + Mitigation-Stopped OB/FVG/IFVG)
      if (showMtfSmc && candles.length >= 20) {
        let smcCache = mtfSmcCacheRef.current;
        if (!smcCache || smcCache.key !== seriesCacheKey) {
          smcCache = { key: seriesCacheKey, data: calcMtfSmcEngine(candles, timeframe) };
          mtfSmcCacheRef.current = smcCache;
        }
        const { breaks, zones } = smcCache.data;

        for (const z of zones) {
          const x1 = toX(z.startTime);
          const x2Raw = toX(z.endTime);
          const yTop = toY(z.high);
          const yBot = toY(z.low);
          if (x1 === null || x2Raw === null || yTop === null || yBot === null) continue;
          if (x2Raw < 0 || x1 > plotRight) continue;
          const drawY = Math.min(yTop, yBot);
          const drawBot = Math.max(yTop, yBot);
          if (drawBot < 0 || drawY > height) continue;
          const drawX1 = Math.max(0, x1);
          const drawX2 = Math.min(plotRight, z.mitigated ? x2Raw : Math.max(x2Raw + 18, drawX1 + 24));
          const drawW = Math.max(6, drawX2 - drawX1);
          const drawH = Math.max(3, drawBot - drawY);

          const isBull = z.direction === 'Bullish';
          const isIfvg = z.category === 'IFVG';
          const baseColor = isIfvg
            ? '#7C3AED'
            : isBull
              ? '#16A34A'
              : '#DC2626';

          ctx.save();
          ctx.fillStyle = z.mitigated
            ? 'rgba(148, 163, 184, 0.06)'
            : isIfvg
              ? 'rgba(124, 58, 237, 0.11)'
              : isBull
                ? 'rgba(22, 163, 74, 0.10)'
                : 'rgba(220, 38, 38, 0.10)';
          ctx.strokeStyle = z.mitigated ? 'rgba(148, 163, 184, 0.35)' : baseColor;
          ctx.lineWidth = 1.5;
          if (z.isHtf || isIfvg) ctx.setLineDash([4, 3]);
          ctx.fillRect(drawX1, drawY, drawW, drawH);
          ctx.strokeRect(drawX1, drawY, drawW, drawH);
          ctx.restore();

          const mtfMidY = drawY + drawH / 2;
          if (!z.mitigated && drawW >= 18 && mtfMidY >= 6 && mtfMidY <= height - 6) {
            drawPillLabel(
              z.label,
              Math.min(plotRight - 48, drawX1 + 6),
              mtfMidY,
              isLight ? 'rgba(255,255,255,0.94)' : 'rgba(15,23,42,0.92)',
              baseColor,
              baseColor,
              { align: 'left', fontSize: 7.5 }
            );
          }
        }

        for (const br of breaks) {
          const x1 = toX(br.t1);
          const x2 = toX(br.t2);
          const y = toY(br.price);
          if (x1 === null || x2 === null || y === null) continue;
          if (x2 < 0 || x1 > plotRight || y < 8 || y > height - 8) continue;
          const cx1 = Math.max(0, x1);
          const cx2 = Math.min(plotRight, x2);
          if (cx2 - cx1 < 6) continue;
          const color = br.direction === 'bull' ? '#16A34A' : '#DC2626';

          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.5;
          if (br.kind !== 'CHoCH') ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(cx1, y);
          ctx.lineTo(cx2, y);
          ctx.stroke();
          ctx.restore();

          drawPillLabel(
            br.kind,
            (cx1 + cx2) * 0.5,
            br.direction === 'bull' ? y - 11 : y + 11,
            isLight ? 'rgba(255,255,255,0.94)' : 'rgba(15,23,42,0.92)',
            color,
            color,
            { fontSize: 8 }
          );
        }
      }

      // 7C-PRO-4. Liquidity Sweep ($$$ Sweep) & Auto Fib Golden Pocket (0.618 - 0.786)
      if (showSweepFibZone && candles.length >= 18) {
        const range = ts.getVisibleLogicalRange();
        const fromIdx = range ? Math.max(0, Math.floor(range.from)) : Math.max(0, candles.length - 120);
        const toIdx = range ? Math.min(candles.length - 1, Math.ceil(range.to)) : candles.length - 1;
        const sfKey = `${seriesCacheKey}:${fromIdx}:${toIdx}`;
        let sfCache = sweepFibCacheRef.current;
        if (!sfCache || sfCache.key !== sfKey) {
          sfCache = { key: sfKey, data: calcSweepAndGoldenPocket(candles, fromIdx, toIdx) };
          sweepFibCacheRef.current = sfCache;
        }

        const { goldenPocket, sweeps } = sfCache.data;
        if (goldenPocket) {
          const xStart = Math.max(0, toX(goldenPocket.startTime) ?? 0);
          const xEnd = Math.min(plotRight, Math.max(xStart + 30, toX(goldenPocket.endTime) ?? plotRight));
          const y618 = toY(goldenPocket.fib618);
          const y705 = toY(goldenPocket.fib705);
          const y786 = toY(goldenPocket.fib786);

          if (y618 !== null && y786 !== null && xEnd > xStart) {
            const topY = Math.min(y618, y786);
            const bandH = Math.max(3, Math.abs(y786 - y618));

            ctx.save();
            ctx.fillStyle = isLight ? 'rgba(217, 119, 6, 0.10)' : 'rgba(245, 158, 11, 0.11)';
            ctx.fillRect(xStart, topY, xEnd - xStart, bandH);

            ctx.strokeStyle = '#D97706';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(xStart, y618);
            ctx.lineTo(xEnd, y618);
            ctx.moveTo(xStart, y786);
            ctx.lineTo(xEnd, y786);
            ctx.stroke();

            if (y705 !== null) {
              ctx.setLineDash([3, 3]);
              ctx.globalAlpha = 0.65;
              ctx.beginPath();
              ctx.moveTo(xStart, y705);
              ctx.lineTo(xEnd, y705);
              ctx.stroke();
            }
            ctx.restore();

            const tag618Y = tryPlaceRightTagY(y618, 15);
            if (tag618Y !== null) {
              drawPillLabel(
                `0.618 ${goldenPocket.fib618.toFixed(precision)}`,
                plotRight - 8,
                tag618Y,
                isLight ? 'rgba(255,251,235,0.95)' : 'rgba(15,23,42,0.92)',
                '#D97706',
                '#B45309',
                { align: 'right', fontSize: 7.5 }
              );
            }
            const tag786Y = tryPlaceRightTagY(y786, 15);
            if (tag786Y !== null) {
              drawPillLabel(
                `0.786 ${goldenPocket.fib786.toFixed(precision)}`,
                plotRight - 8,
                tag786Y,
                isLight ? 'rgba(255,251,235,0.95)' : 'rgba(15,23,42,0.92)',
                '#D97706',
                '#B45309',
                { align: 'right', fontSize: 7.5 }
              );
            }
          }
        }

        for (const sw of sweeps) {
          const sx1 = toX(sw.swingTime);
          const sx2 = toX(sw.sweepTime);
          const syLine = toY(sw.sweptPrice);
          const syWick = toY(sw.wickPrice);
          if (sx1 === null || sx2 === null || syLine === null || syWick === null) continue;
          if (sx2 < 0 || sx1 > plotRight) continue;
          const color = sw.direction === 'bull' ? '#16A34A' : '#DC2626';

          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.5;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(Math.max(0, sx1), syLine);
          ctx.lineTo(Math.min(plotRight, sx2), syLine);
          ctx.stroke();

          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(sx2, syWick, 3.5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();

          drawPillLabel(
            sw.label,
            sx2,
            sw.direction === 'bear' ? syWick - 16 : syWick + 16,
            isLight ? 'rgba(255,255,255,0.95)' : 'rgba(15,23,42,0.92)',
            color,
            color,
            { fontSize: 8 }
          );
        }
      }

      // 7C-PRO-5. SMT Divergence & NY/UTC Midnight Open Levels
      if (showSmtMidnight && candles.length >= 6) {
        const lastCorr = smtCorrCandles[smtCorrCandles.length - 1];
        const smtKey = `${seriesCacheKey}:${smtCorrLabel}:${smtCorrCandles.length}:${lastCorr?.time ?? 0}:${lastCorr?.close ?? 0}`;
        let smtCache = smtCacheRef.current;
        if (!smtCache || smtCache.key !== smtKey) {
          smtCache = {
            key: smtKey,
            data: calcSmtAndMidnightOpen(candles, smtCorrCandles, smtCorrLabel, timeframe),
          };
          smtCacheRef.current = smtCache;
        }

        for (const lv of smtCache.data.midnightLevels) {
          const xStart = Math.max(0, toX(lv.startTime) ?? 0);
          const y = toY(lv.price);
          if (y === null || y < 8 || y > height - 8 || xStart > plotRight - 10) continue;

          ctx.save();
          ctx.strokeStyle = lv.color;
          ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(xStart, y);
          ctx.lineTo(plotRight, y);
          ctx.stroke();
          ctx.restore();

          const midTagY = tryPlaceRightTagY(y, 16);
          if (midTagY !== null) {
            drawPillLabel(
              `${lv.label} ${lv.price.toFixed(precision)}`,
              plotRight - 8,
              midTagY,
              isLight ? 'rgba(255,255,255,0.95)' : 'rgba(15,23,42,0.92)',
              lv.color,
              lv.color,
              { align: 'right', fontSize: 8 }
            );
          }
        }

        for (const div of smtCache.data.divergences) {
          const x1 = toX(div.t1);
          const y1 = toY(div.p1);
          const x2 = toX(div.t2);
          const y2 = toY(div.p2);
          if (x1 === null || y1 === null || x2 === null || y2 === null) continue;
          if (x2 < 0 || x1 > plotRight) continue;
          const color = div.direction === 'bull' ? '#16A34A' : '#DC2626';

          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();

          ctx.fillStyle = color;
          ctx.strokeStyle = isLight ? '#FFFFFF' : '#0F172A';
          ctx.lineWidth = 1.25;
          for (const pt of [
            { x: x1, y: y1 },
            { x: x2, y: y2 },
          ]) {
            if (pt.x >= 0 && pt.x <= plotRight) {
              ctx.beginPath();
              ctx.arc(pt.x, pt.y, 3, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }
          }
          ctx.restore();

          if (x2 >= 16 && x2 <= plotRight - 16) {
            drawPillLabel(
              div.label,
              x2,
              div.direction === 'bull' ? y2 + 16 : y2 - 16,
              isLight ? 'rgba(255,255,255,0.95)' : 'rgba(15,23,42,0.92)',
              color,
              color,
              { fontSize: 8 }
            );
          }
        }
      }
      } catch (overlayErr) {
        console.warn('[TREDAURA Overlay] Guarded indicator exception:', overlayErr);
      }
    }

    // 7D. Thin, Clean AI Risk-to-Reward Guide Lines (SL, ENTRY, TP 1, TP 2) without bulky boxes covering candles
    if (aiTradeSetup && aiTradeSetup.actionable && aiTradeSetup.entry !== null) {
      const { entry, sl, tp1, tp2, isLocked } = aiTradeSetup;
      const liveBarTime = candles[candles.length - 1]?.time;
      const liveBarX = liveBarTime !== undefined ? toX(liveBarTime) : null;
      const boxLeft =
        liveBarX !== null
          ? Math.max(12, Math.min(plotRight - 72, liveBarX + 4))
          : Math.max(12, plotRight - 96);
      const boxRight = plotRight - 2;
      const boxW = Math.max(24, boxRight - boxLeft);

      const rawEntryY = toY(entry);
      const clampY = (y: number | null): number | null =>
        y === null ? null : Math.max(4, Math.min(height - 4, y));

      const drawEdgeLevelTag = (
        label: string,
        y: number,
        fg: string,
        bg: string
      ): PlacedBox => {
        const fontSize = isCompactMobile ? 8.5 : 9;
        const textW = measureCached(label, fontSize);
        const padX = 5;
        const tagW = Math.ceil(textW + padX * 2);
        const tagH = 13;
        const x1 = Math.max(6, plotRight - tagW - 4);
        const y1 = Math.max(4, Math.min(height - tagH - 4, y - tagH / 2));
        ctx.save();
        ctx.fillStyle = bg;
        ctx.beginPath();
        const r = 3;
        ctx.moveTo(x1 + r, y1);
        ctx.lineTo(x1 + tagW - r, y1);
        ctx.quadraticCurveTo(x1 + tagW, y1, x1 + tagW, y1 + r);
        ctx.lineTo(x1 + tagW, y1 + tagH - r);
        ctx.quadraticCurveTo(x1 + tagW, y1 + tagH, x1 + tagW - r, y1 + tagH);
        ctx.lineTo(x1 + r, y1 + tagH);
        ctx.quadraticCurveTo(x1, y1 + tagH, x1, y1 + tagH - r);
        ctx.lineTo(x1, y1 + r);
        ctx.quadraticCurveTo(x1, y1, x1 + r, y1);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = fg;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, x1 + tagW / 2, y1 + tagH / 2 + 0.5);
        ctx.restore();
        return { x1, y1, x2: x1 + tagW, y2: y1 + tagH };
      };

      if (!isLocked && sl !== null && tp1 !== null && tp2 !== null) {
        const yEntryC = clampY(rawEntryY);
        const ySlC = clampY(toY(sl));
        const yTp1C = clampY(toY(tp1));
        const yTp2C = clampY(toY(tp2));

        // Ultra-subtle Risk Shading (ENTRY -> SL)
        if (yEntryC !== null && ySlC !== null && Math.abs(ySlC - yEntryC) >= 2) {
          ctx.save();
          ctx.fillStyle = isLight ? 'rgba(225, 29, 72, 0.06)' : 'rgba(244, 63, 94, 0.10)';
          ctx.fillRect(boxLeft, Math.min(yEntryC, ySlC), boxW, Math.abs(ySlC - yEntryC));
          ctx.restore();
        }

        // Ultra-subtle Reward Shading (ENTRY -> TP 2)
        if (yEntryC !== null && yTp2C !== null && Math.abs(yTp2C - yEntryC) >= 2) {
          ctx.save();
          ctx.fillStyle = isLight ? 'rgba(5, 150, 105, 0.06)' : 'rgba(16, 185, 129, 0.10)';
          ctx.fillRect(boxLeft, Math.min(yEntryC, yTp2C), boxW, Math.abs(yTp2C - yEntryC));
          ctx.restore();
        } else if (yEntryC !== null && yTp1C !== null && Math.abs(yTp1C - yEntryC) >= 2) {
          ctx.save();
          ctx.fillStyle = isLight ? 'rgba(5, 150, 105, 0.06)' : 'rgba(16, 185, 129, 0.10)';
          ctx.fillRect(boxLeft, Math.min(yEntryC, yTp1C), boxW, Math.abs(yTp1C - yEntryC));
          ctx.restore();
        }

        const levelSpecs: Array<{
          label: string;
          price: number;
          color: string;
          bg: string;
          fg: string;
          dashed: boolean;
        }> = [
          { label: 'TP 2', price: tp2, color: '#059669', bg: isLight ? 'rgba(236, 253, 245, 0.94)' : 'rgba(6, 78, 59, 0.92)', fg: isLight ? '#047857' : '#A7F3D0', dashed: true },
          { label: 'TP 1', price: tp1, color: '#10B981', bg: isLight ? 'rgba(236, 253, 245, 0.94)' : 'rgba(6, 78, 59, 0.92)', fg: isLight ? '#047857' : '#A7F3D0', dashed: true },
          { label: 'ENTRY', price: entry, color: '#2563EB', bg: isLight ? 'rgba(239, 246, 255, 0.95)' : 'rgba(30, 58, 138, 0.92)', fg: isLight ? '#1D4ED8' : '#BFDBFE', dashed: false },
          { label: 'SL', price: sl, color: '#E11D48', bg: isLight ? 'rgba(255, 241, 242, 0.94)' : 'rgba(136, 19, 55, 0.92)', fg: isLight ? '#BE123C' : '#FECDD3', dashed: true },
        ];

        const positionedSpecs = levelSpecs
          .map((lv) => ({ lv, rawY: toY(lv.price) }))
          .filter(
            (item): item is { lv: (typeof levelSpecs)[number]; rawY: number } =>
              item.rawY !== null && item.rawY >= 6 && item.rawY <= height - 6
          );

        for (const item of positionedSpecs) {
          ctx.save();
          ctx.strokeStyle = item.lv.color;
          ctx.lineWidth = item.lv.label === 'ENTRY' ? 1.2 : 1;
          if (item.lv.dashed) ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(Math.max(12, boxLeft - 24), Math.round(item.rawY) + 0.5);
          ctx.lineTo(plotRight, Math.round(item.rawY) + 0.5);
          ctx.stroke();
          ctx.restore();
        }

        for (const item of positionedSpecs) {
          const edgeY = tryPlaceRightTagY(item.rawY, 18) ?? resolveNonBlockingY(item.rawY, LIVE_PILL_CLEARANCE);
          const placedTag = drawEdgeLevelTag(item.lv.label, edgeY, item.lv.fg, item.lv.bg);
          if (item.lv.label === 'ENTRY') {
            aiEntryHitBox = placedTag;
          }
        }
      } else if (rawEntryY !== null && rawEntryY >= 6 && rawEntryY <= height - 6) {
        ctx.save();
        ctx.strokeStyle = '#2563EB';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(Math.max(12, boxLeft - 24), Math.round(rawEntryY) + 0.5);
        ctx.lineTo(plotRight, Math.round(rawEntryY) + 0.5);
        ctx.stroke();
        ctx.restore();

        const entryTagY = tryPlaceRightTagY(rawEntryY, 18) ?? resolveNonBlockingY(rawEntryY, LIVE_PILL_CLEARANCE);
        aiEntryHitBox = drawEdgeLevelTag(
          'ENTRY',
          entryTagY,
          isLight ? '#1D4ED8' : '#BFDBFE',
          isLight ? 'rgba(239, 246, 255, 0.95)' : 'rgba(30, 58, 138, 0.92)'
        );
      }
    }

    // 7D-2. Crisp Swing Horizontal Resistance (Red) & Support (Green) Lines
    if (showSupportResistance && keySupportResistance && Number.isFinite(keySupportResistance.support) && Number.isFinite(keySupportResistance.resistance)) {
      const levelsToDraw: Array<{ label: string; price: number; color: string; bg: string; fg: string }> = [
        {
          label: `RES ${keySupportResistance.resistance.toFixed(precision)}`,
          price: keySupportResistance.resistance,
          color: isLight ? 'rgba(225, 29, 72, 0.85)' : 'rgba(251, 113, 133, 0.88)',
          bg: isLight ? 'rgba(255, 241, 242, 0.96)' : 'rgba(136, 19, 55, 0.94)',
          fg: isLight ? '#BE123C' : '#FECDD3',
        },
        {
          label: `SUP ${keySupportResistance.support.toFixed(precision)}`,
          price: keySupportResistance.support,
          color: isLight ? 'rgba(5, 150, 105, 0.85)' : 'rgba(52, 211, 153, 0.88)',
          bg: isLight ? 'rgba(236, 253, 245, 0.96)' : 'rgba(6, 78, 59, 0.94)',
          fg: isLight ? '#047857' : '#A7F3D0',
        },
      ];

      const visibleSr = levelsToDraw
        .map((lv) => ({ lv, ly: toY(lv.price) }))
        .filter((item): item is { lv: (typeof levelsToDraw)[number]; ly: number } => item.ly !== null && item.ly >= 4 && item.ly <= height - 4);

      const safeMinY = isCompactMobile ? 52 : 34;
      const tagH = 14;
      const safeMaxY = Math.max(safeMinY + tagH, height - 38 - tagH);
      const placedTagYs: number[] = [];

      for (const { lv, ly } of visibleSr) {
        ctx.save();
        ctx.strokeStyle = lv.color;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(0, Math.round(ly) + 0.5);
        ctx.lineTo(plotRight, Math.round(ly) + 0.5);
        ctx.stroke();

        const fontSize = isCompactMobile ? 8.5 : 9;
        ctx.font = `600 ${fontSize}px "JetBrains Mono", "Inter", sans-serif`;
        const tw = measureCached(lv.label, fontSize);
        const tagW = Math.ceil(tw + 10);
        const tagX = 8;
        let tagY = Math.max(safeMinY, Math.min(safeMaxY, ly - tagH / 2));
        if (liveY !== null && Math.abs(tagY + tagH / 2 - liveY) < 16) {
          const aboveY = Math.max(safeMinY, liveY - tagH - 6);
          const belowY = Math.min(safeMaxY, liveY + 6);
          tagY = ly <= liveY && aboveY + tagH <= liveY - 4 ? aboveY : belowY;
        }
        for (const usedY of placedTagYs) {
          if (Math.abs(tagY - usedY) < tagH + 4) {
            tagY = Math.min(safeMaxY, usedY + tagH + 4);
          }
        }
        placedTagYs.push(tagY);

        ctx.fillStyle = lv.bg;
        ctx.beginPath();
        const r = 3;
        ctx.moveTo(tagX + r, tagY);
        ctx.lineTo(tagX + tagW - r, tagY);
        ctx.quadraticCurveTo(tagX + tagW, tagY, tagX + tagW, tagY + r);
        ctx.lineTo(tagX + tagW, tagY + tagH - r);
        ctx.quadraticCurveTo(tagX + tagW, tagY + tagH, tagX + tagW - r, tagY + tagH);
        ctx.lineTo(tagX + r, tagY + tagH);
        ctx.quadraticCurveTo(tagX, tagY + tagH, tagX, tagY + tagH - r);
        ctx.lineTo(tagX, tagY + r);
        ctx.quadraticCurveTo(tagX, tagY, tagX + r, tagY);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = lv.fg;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(lv.label, tagX + tagW / 2, tagY + tagH / 2 + 0.5);
        ctx.restore();
      }
    }

    // 7E. Liquidity & Volume Heatmap (>2x Average Volume Cluster Bands + Institutional S/R Walls)
    if (showLiquidityHeatmap && candles.length >= 24 && !focusMode) {
      const latestHeatCandle = candles[candles.length - 1];
      const heatKey = `${symbol}:${timeframe}:${candles.length}:${latestHeatCandle?.time ?? 0}:${latestHeatCandle?.high ?? 0}:${latestHeatCandle?.low ?? 0}:${latestHeatCandle?.close ?? 0}:${precision}`;
      let vhCache = volHeatCacheRef.current;
      if (!vhCache || vhCache.key !== heatKey) {
        vhCache = { key: heatKey, data: calcLiquidityVolumeHeatmap(candles, precision) };
        volHeatCacheRef.current = vhCache;
      }

      for (const band of vhCache.data) {
        const xStart = Math.max(0, toX(band.startTime) ?? 0);
        const yHigh = toY(band.high);
        const yLow = toY(band.low);
        const yMid = toY(band.midPrice);
        if (yHigh === null || yLow === null || yMid === null) continue;
        if (yMid < 6 || yMid > height - 6 || xStart > plotRight - 16) continue;

        const bandTop = Math.max(4, Math.min(yLow, yHigh));
        const bandBot = Math.min(height - 4, Math.max(yLow, yHigh));
        const bandH = Math.max(5, bandBot - bandTop);
        const isRes = band.kind === 'resistance';
        const strokeColor = isRes ? '#DC2626' : '#16A34A';
        const fillAlpha = Math.min(0.18, 0.06 + (band.volRatio - 2.0) * 0.04);

        ctx.save();
        ctx.fillStyle = isRes
          ? `rgba(220, 38, 38, ${fillAlpha.toFixed(2)})`
          : `rgba(22, 163, 74, ${fillAlpha.toFixed(2)})`;
        ctx.fillRect(xStart, bandTop, Math.max(12, plotRight - xStart), bandH);

        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 1.5;
        ctx.globalAlpha = 0.65;
        ctx.beginPath();
        ctx.moveTo(xStart, yMid);
        ctx.lineTo(plotRight, yMid);
        ctx.stroke();

        // High-volume spike wall anchor indicator on the right margin
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = strokeColor;
        ctx.fillRect(plotRight - 4, bandTop, 3, bandH);
        ctx.restore();

        const heatTagY = tryPlaceRightTagY(yMid, 16);
        if (heatTagY !== null) {
          drawPillLabel(
            band.label,
            plotRight - 8,
            heatTagY,
            isLight ? 'rgba(255,255,255,0.95)' : 'rgba(15,23,42,0.92)',
            strokeColor,
            strokeColor,
            { align: 'right', fontSize: 7.5 }
          );
        }
      }
    }

    // 8. Live Price Pulse Anchor + Thin Subtle MT5 Horizontal Bid/Ask Lines (badges on Y-axis only)
    if (activeLivePrice !== null && activeLivePrice > 0 && !focusMode && !hideBidAskLines) {
      const { bid, ask, spread } = getBidAskPrices(symbol as SmcSymbol, activeLivePrice, { simMode });
      const bidY = toY(bid);
      const askY = toY(ask);

      if (askY !== null && askY >= 4 && askY <= height - 4 && spread > 0) {
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = 'rgba(242, 54, 69, 0.45)';
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(0, askY);
        ctx.lineTo(plotRight, askY);
        ctx.stroke();
        ctx.restore();
      }

      if (bidY !== null && bidY >= 4 && bidY <= height - 4) {
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = 'rgba(8, 153, 129, 0.45)';
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(0, bidY);
        ctx.lineTo(plotRight, bidY);
        ctx.stroke();
        ctx.restore();
      }
    }

    if (liveY !== null && liveY >= 0 && liveY <= height && candles.length > 0) {
      const lastBar = candles[candles.length - 1];
      const lastX = toX(lastBar.time);
      const pulseColor = activeBullTick ? '#059669' : '#DC2626';

      const grad = ctx.createLinearGradient(0, liveY, plotRight, liveY);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.65, activeBullTick ? 'rgba(5, 150, 105, 0.10)' : 'rgba(220, 38, 38, 0.10)');
      grad.addColorStop(1, activeBullTick ? 'rgba(5, 150, 105, 0.35)' : 'rgba(220, 38, 38, 0.35)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, liveY - 1.5, plotRight, 3);

      const dotX = lastX !== null && lastX > 12 && lastX < plotRight - 4 ? lastX : plotRight - 6;
      ctx.beginPath();
      ctx.arc(dotX, liveY, 6, 0, Math.PI * 2);
      ctx.fillStyle = activeBullTick ? 'rgba(5, 150, 105, 0.25)' : 'rgba(220, 38, 38, 0.25)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(dotX, liveY, 2.75, 0, Math.PI * 2);
      ctx.fillStyle = pulseColor;
      ctx.fill();
    }

    // 9. TradingView-Style User Drawings + Circular Anchor Handles + Live Preview & Wick-Magnet
    if (!focusMode) {
      const drawAnchorHandle = (hx: number, hy: number, strokeCol: string, radius = 5.5) => {
        ctx.save();
        ctx.beginPath();
        ctx.arc(hx, hy, radius + 2.5, 0, Math.PI * 2);
        ctx.fillStyle = isLight ? 'rgba(37, 99, 235, 0.14)' : 'rgba(96, 165, 250, 0.20)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(hx, hy, radius, 0, Math.PI * 2);
        ctx.fillStyle = isLight ? '#FFFFFF' : '#0F172A';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = strokeCol;
        ctx.stroke();
        ctx.restore();
      };

      const drawMagnetRing = (mx: number, my: number, snappedWick?: boolean) => {
        ctx.save();
        if (snappedWick) {
          ctx.beginPath();
          ctx.arc(mx, my, 8.5, 0, Math.PI * 2);
          ctx.strokeStyle = '#F59E0B';
          ctx.lineWidth = 1.6;
          ctx.setLineDash([2.5, 2]);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(mx, my, 4, 0, Math.PI * 2);
        ctx.fillStyle = snappedWick ? '#F59E0B' : '#2563EB';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = isLight ? '#FFFFFF' : '#0F172A';
        ctx.stroke();
        ctx.restore();
      };

      for (const line of userTrendlines) {
        if (line.symbol !== symbol) continue;
        const x1 = toX(line.t1);
        const y1 = toY(line.p1);
        const x2 = toX(line.t2);
        const y2 = toY(line.p2);
        if (x1 === null || y1 === null || x2 === null || y2 === null) continue;
        const stroke = line.color ?? '#F59E0B';
        ctx.save();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.restore();
      }

      const renderSingleDrawing = (
        dr: {
          id?: string;
          type: ChartDrawingItem['type'];
          t1: UTCTimestamp;
          p1: number;
          t2?: UTCTimestamp;
          p2?: number;
          p3?: number;
          color: string;
          lineStyle?: 'solid' | 'dashed';
          lineWidth?: 1 | 2 | 3;
        },
        isSelected: boolean,
        isPreview: boolean
      ) => {
        const baseW = dr.lineWidth ?? 2;
        const dashed = dr.lineStyle === 'dashed';

        if (dr.type === 'hline') {
          const y = toY(dr.p1);
          if (y === null || y < 4 || y > height - 4) return;
          ctx.save();
          if (isPreview) {
            ctx.globalAlpha = 0.85;
            ctx.setLineDash([5, 3]);
          } else if (dashed) {
            ctx.setLineDash([6, 4]);
          }
          ctx.strokeStyle = dr.color;
          ctx.lineWidth = isSelected ? Math.max(2.4, baseW + 0.6) : baseW;
          ctx.beginPath();
          ctx.moveTo(0, Math.round(y) + 0.5);
          ctx.lineTo(plotRight, Math.round(y) + 0.5);
          ctx.stroke();
          ctx.restore();

          const hTagY =
            tryPlaceRightTagY(y, 18) ??
            resolveNonBlockingY(y, LIVE_PILL_CLEARANCE);
          drawPillLabel(
            `${dr.p1.toFixed(precision)}`,
            plotRight - 8,
            hTagY,
            isLight ? 'rgba(255,255,255,0.96)' : 'rgba(13,17,23,0.92)',
            dr.color,
            dr.color,
            { align: 'right', fontSize: 8.5, checkCollision: !isSelected && !isPreview }
          );
          if (isSelected) {
            const handleX = Math.max(24, Math.min(plotRight - 48, toX(dr.t1) ?? plotRight * 0.48));
            drawAnchorHandle(handleX, y, dr.color);
          }
          return;
        }

        if (dr.type === 'anchored_vwap') {
          const avColor = dr.color || '#06B6D4';
          const startIdx = candles.findIndex((c) => c.time >= dr.t1);
          if (startIdx >= 0) {
            let pv = 0;
            let vv = 0;
            const pts: Array<{ x: number; y: number }> = [];
            for (let i = startIdx; i < candles.length; i += 1) {
              const bar = candles[i];
              const typ = (bar.high + bar.low + bar.close) / 3;
              const vol = bar.volume ?? 100;
              pv += typ * vol;
              vv += vol;
              const av = vv > 0 ? pv / vv : typ;
              const x = toX(bar.time);
              const y = toY(av);
              if (x !== null && y !== null) pts.push({ x, y });
            }
            if (pts.length >= 2) {
              ctx.save();
              if (isPreview) ctx.globalAlpha = 0.85;
              if (dashed) ctx.setLineDash([6, 4]);
              ctx.strokeStyle = avColor;
              ctx.lineWidth = isSelected ? Math.max(2.5, baseW + 0.5) : baseW;
              ctx.beginPath();
              ctx.moveTo(pts[0].x, pts[0].y);
              for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
              ctx.stroke();
              ctx.restore();
              const lastPt = pts[pts.length - 1];
              drawPillLabel('AVWAP', lastPt.x, lastPt.y - 10, '#0B0E14', avColor, avColor, { fontSize: 8 });
            }
          }
          if (isSelected) {
            const ax = toX(dr.t1);
            const ay = toY(dr.p1);
            if (ax !== null && ay !== null) drawAnchorHandle(ax, ay, avColor);
          }
          return;
        }

        const x1 = toX(dr.t1);
        const y1 = toY(dr.p1);
        const x2 = dr.t2 !== undefined ? toX(dr.t2) : null;
        const y2 = dr.p2 !== undefined ? toY(dr.p2) : null;
        if (x1 === null || y1 === null || x2 === null || y2 === null) return;

        if (dr.type === 'trendline') {
          ctx.save();
          if (isPreview) {
            ctx.globalAlpha = 0.88;
            ctx.setLineDash([5, 3]);
          } else if (dashed) {
            ctx.setLineDash([6, 4]);
          }
          ctx.strokeStyle = dr.color;
          ctx.lineWidth = isSelected ? Math.max(2.5, baseW + 0.6) : baseW;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          ctx.restore();
          if (isSelected || isPreview) {
            drawAnchorHandle(x1, y1, dr.color, isPreview ? 4.5 : 5.5);
            if (!isPreview) drawAnchorHandle(x2, y2, dr.color, 5.5);
          }
        } else if (dr.type === 'ruler') {
          const left = Math.min(x1, x2);
          const top = Math.min(y1, y2);
          const rw = Math.max(4, Math.abs(x2 - x1));
          const rh = Math.max(4, Math.abs(y2 - y1));
          const rulerCol = dr.color || '#0284C7';
          ctx.save();
          if (isPreview) ctx.globalAlpha = 0.88;
          if (dashed) ctx.setLineDash([6, 4]);
          ctx.fillStyle = 'rgba(2, 132, 199, 0.14)';
          ctx.strokeStyle = rulerCol;
          ctx.lineWidth = isSelected ? Math.max(2, baseW) : Math.max(1.25, baseW * 0.75);
          ctx.fillRect(left, top, rw, rh);
          ctx.strokeRect(left, top, rw, rh);
          ctx.restore();
          const diff = (dr.p2 ?? dr.p1) - dr.p1;
          const usd = Math.abs(diff) * defaultLot * contractSize;
          drawPillLabel(
            `${diff >= 0 ? '+' : '-'}${Math.abs(diff).toFixed(precision)} pts ($${usd.toFixed(0)})`,
            (x1 + x2) / 2,
            (y1 + y2) / 2,
            '#0B0E14',
            rulerCol,
            '#38BDF8',
            { checkCollision: false, fontSize: 8.5 }
          );
          if (isSelected) {
            drawAnchorHandle(x1, y1, rulerCol);
            drawAnchorHandle(x2, y2, rulerCol);
          }
        } else if (dr.type === 'long_rr' || dr.type === 'short_rr') {
          const isLong = dr.type === 'long_rr';
          const entryP = dr.p1;
          const slP = dr.p2 ?? (isLong ? entryP * 0.996 : entryP * 1.004);
          const tpP = dr.p3 ?? (isLong ? entryP + Math.abs(entryP - slP) * 2 : entryP - Math.abs(slP - entryP) * 2);
          const yEntry = y1;
          const ySl = toY(slP);
          const yTp = toY(tpP);
          if (ySl === null || yTp === null) return;
          const boxLeft = Math.min(x1, x2);
          const boxW = Math.max(36, Math.abs(x2 - x1));
          ctx.save();
          if (isPreview) ctx.globalAlpha = 0.85;
          if (dashed) ctx.setLineDash([5, 3]);
          ctx.fillStyle = 'rgba(8, 153, 129, 0.18)';
          ctx.strokeStyle = 'rgba(8, 153, 129, 0.72)';
          ctx.lineWidth = isSelected ? 1.8 : Math.max(1, baseW * 0.7);
          ctx.fillRect(boxLeft, Math.min(yEntry, yTp), boxW, Math.abs(yTp - yEntry));
          ctx.strokeRect(boxLeft, Math.min(yEntry, yTp), boxW, Math.abs(yTp - yEntry));
          ctx.fillStyle = 'rgba(242, 54, 69, 0.18)';
          ctx.strokeStyle = 'rgba(242, 54, 69, 0.72)';
          ctx.fillRect(boxLeft, Math.min(yEntry, ySl), boxW, Math.abs(ySl - yEntry));
          ctx.strokeRect(boxLeft, Math.min(yEntry, ySl), boxW, Math.abs(ySl - yEntry));
          ctx.restore();
          const rr = Math.abs(tpP - entryP) / Math.max(1e-6, Math.abs(entryP - slP));
          drawPillLabel(
            `${isLong ? 'LONG' : 'SHORT'} 1:${rr.toFixed(1)}R`,
            boxLeft + boxW / 2,
            yEntry,
            '#0B0E14',
            isLong ? '#089981' : '#F23645',
            '#FFFFFF',
            { checkCollision: false, fontSize: 8.5 }
          );
          if (isSelected) {
            drawAnchorHandle(x1, yEntry, '#2563EB');
            drawAnchorHandle(x2, ySl, '#E11D48');
            drawAnchorHandle(x2, yTp, '#059669');
          }
        } else if (dr.type === 'fib') {
          const xLeft = Math.max(0, Math.min(x1, x2));
          const xRight = Math.min(plotRight - 8, Math.max(x1, x2, Math.min(x1, x2) + 60));
          const highP = Math.max(dr.p1, dr.p2 ?? dr.p1);
          const lowP = Math.min(dr.p1, dr.p2 ?? dr.p1);
          const diff = highP - lowP;
          const isUp = (dr.p2 ?? dr.p1) >= dr.p1;
          const fibLevels = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
          const fibAccent = dr.color || '#7C3AED';

          ctx.save();
          if (isPreview) ctx.globalAlpha = 0.85;
          ctx.strokeStyle = fibAccent;
          ctx.lineWidth = isSelected ? 1.8 : 1.25;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();

          if (diff > 0) {
            const p618 = isUp ? highP - diff * 0.618 : lowP + diff * 0.618;
            const p786 = isUp ? highP - diff * 0.786 : lowP + diff * 0.786;
            const y618 = toY(p618);
            const y786 = toY(p786);
            if (y618 !== null && y786 !== null) {
              ctx.setLineDash([]);
              ctx.fillStyle = isLight ? 'rgba(217, 119, 6, 0.10)' : 'rgba(245, 158, 11, 0.14)';
              ctx.fillRect(xLeft, Math.min(y618, y786), Math.max(24, xRight - xLeft), Math.abs(y786 - y618));
            }
          }
          ctx.restore();

          for (const ratio of fibLevels) {
            const lvlP = isUp ? highP - diff * ratio : lowP + diff * ratio;
            const ly = toY(lvlP);
            if (ly === null || ly < 6 || ly > height - 6) continue;
            const isGold = ratio === 0.618 || ratio === 0.786;
            const col = isGold ? '#D97706' : ratio === 0.5 ? '#10B981' : fibAccent;
            ctx.save();
            if (isPreview) ctx.globalAlpha = 0.85;
            ctx.strokeStyle = col;
            ctx.lineWidth = isGold ? Math.max(1.5, baseW * 0.85) : Math.max(1.1, baseW * 0.65);
            if (dashed || !isGold) ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.moveTo(xLeft, Math.round(ly) + 0.5);
            ctx.lineTo(xRight, Math.round(ly) + 0.5);
            ctx.stroke();
            ctx.restore();

            if (!isPreview || ratio === 0 || ratio === 0.5 || ratio === 0.618 || ratio === 1) {
              const nearRightEdge = xRight >= plotRight - 140;
              const fibTagY = nearRightEdge ? resolveNonBlockingY(ly, LIVE_PILL_CLEARANCE) : ly;
              drawPillLabel(
                `${ratio.toFixed(ratio === 0 || ratio === 1 ? 0 : 3)} · ${lvlP.toFixed(precision)}`,
                Math.max(40, xRight - 4),
                fibTagY,
                isLight ? 'rgba(255,255,255,0.95)' : 'rgba(15,23,42,0.94)',
                col,
                col,
                { align: 'right', fontSize: 7.5, checkCollision: !isPreview }
              );
            }
          }
          if (isSelected || isPreview) {
            drawAnchorHandle(x1, y1, fibAccent, isPreview ? 4.5 : 5.5);
            if (!isPreview) drawAnchorHandle(x2, y2, fibAccent, 5.5);
          }
        } else if (dr.type === 'zone_box') {
          const left = Math.min(x1, x2);
          const top = Math.min(y1, y2);
          const bw = Math.max(6, Math.abs(x2 - x1));
          const bh = Math.max(4, Math.abs(y2 - y1));
          const zoneColor = dr.color || '#0284C7';
          ctx.save();
          if (isPreview) ctx.globalAlpha = 0.88;
          if (dashed) ctx.setLineDash([6, 4]);
          ctx.fillStyle = `${zoneColor}22`;
          ctx.strokeStyle = zoneColor;
          ctx.lineWidth = isSelected ? Math.max(2, baseW + 0.5) : baseW;
          ctx.fillRect(left, top, bw, bh);
          ctx.strokeRect(left, top, bw, bh);
          ctx.restore();

          const highZ = Math.max(dr.p1, dr.p2 ?? dr.p1);
          const lowZ = Math.min(dr.p1, dr.p2 ?? dr.p1);
          if (bw >= 28) {
            drawPillLabel(
              `${lowZ.toFixed(precision)}–${highZ.toFixed(precision)}`,
              Math.min(plotRight - 10, left + 6),
              top + bh * 0.5,
              isLight ? 'rgba(255,255,255,0.95)' : 'rgba(15,23,42,0.94)',
              zoneColor,
              zoneColor,
              { align: 'left', fontSize: 7.5, checkCollision: !isSelected && !isPreview }
            );
          }
          if (isSelected || isPreview) {
            drawAnchorHandle(x1, y1, zoneColor, isPreview ? 4.5 : 5.5);
            if (!isPreview) {
              drawAnchorHandle(x2, y2, zoneColor, 5.5);
              drawAnchorHandle(x1, y2, zoneColor, 4.5);
              drawAnchorHandle(x2, y1, zoneColor, 4.5);
            }
          }
        }
      };

      for (const dr of userDrawings) {
        if (dr.symbol !== symbol) continue;
        renderSingleDrawing(dr, dr.id === selectedUserDrawingId, false);
      }

      if (liveDrawPreview) {
        const previewColor =
          liveDrawPreview.color ??
          (liveDrawPreview.type === 'hline'
            ? '#38BDF8'
            : liveDrawPreview.type === 'fib'
              ? '#7C3AED'
              : liveDrawPreview.type === 'zone_box'
                ? '#0284C7'
                : '#2563EB');
        renderSingleDrawing(
          {
            type: liveDrawPreview.type,
            t1: liveDrawPreview.t1,
            p1: liveDrawPreview.p1,
            t2: liveDrawPreview.t2,
            p2: liveDrawPreview.p2,
            color: previewColor,
          },
          false,
          true
        );
        const targetT = liveDrawPreview.t2 ?? liveDrawPreview.t1;
        const targetP = liveDrawPreview.p2 ?? liveDrawPreview.p1;
        const mx = toX(targetT);
        const my = toY(targetP);
        if (mx !== null && my !== null) {
          drawMagnetRing(mx, my, liveDrawPreview.snappedWick);
        }
      } else if (hoverMagnetPoint) {
        const mx = toX(hoverMagnetPoint.time);
        const my = toY(hoverMagnetPoint.price);
        if (mx !== null && my !== null) {
          drawMagnetRing(mx, my, hoverMagnetPoint.snappedWick);
        }
      } else if (pendingTrendPoint) {
        const px = toX(pendingTrendPoint.t1);
        const py = toY(pendingTrendPoint.p1);
        if (px !== null && py !== null) {
          drawAnchorHandle(px, py, '#2563EB', 5);
        }
      }
    }
    // Sync interactive transparent hit button directly over the canvas-drawn ENTRY pill
    const entryBtn = aiEntryBtnRef.current;
    if (entryBtn) {
      if (aiEntryHitBox && onTapAiEntry && aiTradeSetup?.actionable) {
        const w = Math.max(36, Math.ceil(aiEntryHitBox.x2 - aiEntryHitBox.x1));
        const h = Math.max(18, Math.ceil(aiEntryHitBox.y2 - aiEntryHitBox.y1));
        entryBtn.style.display = 'flex';
        entryBtn.style.transform = `translate3d(${Math.floor(aiEntryHitBox.x1)}px, ${Math.floor(aiEntryHitBox.y1 - 2)}px, 0)`;
        entryBtn.style.width = `${w}px`;
        entryBtn.style.height = `${h + 4}px`;
      } else if (entryBtn.style.display !== 'none') {
        entryBtn.style.display = 'none';
      }
    }
  }, []);

  useEffect(() => {
    let rafHandle: number | null = null;
    const scheduleDraw = () => {
      if (rafHandle !== null) return;
      rafHandle = window.requestAnimationFrame(() => {
        rafHandle = null;
        drawFrame();
      });
    };
    if (redrawRef) {
      redrawRef.current = drawFrame;
    }
    scheduleDraw();
    const parentEl = canvasRef.current?.parentElement;
    let ro: ResizeObserver | null = null;
    if (parentEl && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => drawFrame());
      ro.observe(parentEl);
    }
    return () => {
      if (rafHandle !== null) window.cancelAnimationFrame(rafHandle);
      ro?.disconnect();
      if (redrawRef && redrawRef.current === drawFrame) {
        redrawRef.current = null;
      }
    };
  }, [
    redrawRef,
    drawFrame,
    props.chart,
    props.candleSeries,
    props.candles,
    props.symbol,
    props.timeframe,
    props.structure,
    props.autoDrawings,
    props.selectedAutoDrawingId,
    props.bbUpper,
    props.bbLower,
    props.showBollinger,
    props.showVolumeProfile,
    props.showSupportResistance,
    props.showPatterns,
    props.showSwingLabels,
    props.showBosChoch,
    props.showKeyLevels,
    props.showLiquidityPools,
    props.showFibWaves,
    props.showGhostCandles,
    props.showSupertrend,
    props.showIchimoku,
    props.showVwapBands,
    props.showKillzones,
    props.showLuxAlgo,
    props.showCvdFootprint,
    props.showLiquidityMagnet,
    props.showLiquidityHeatmap,
    props.showHtfZones,
    props.showOrbExhaustion,
    props.showSmcLite,
    props.showRsiDivergence,
    props.showProPatterns,
    props.showAnchoredVwap,
    props.showMtfSmc,
    props.showSweepFibZone,
    props.showSmtMidnight,
    props.smtCorrCandles,
    props.smtCorrLabel,
    props.liveDeltaVersion,
    props.focusMode,
    props.keyLevels,
    props.liquidityPools,
    props.orderFlow,
    props.fibData,
    props.elliottWyckoff,
    props.zoneMitigations,
    props.ghostPath,
    props.aiTradeSetup,
    props.keySupportResistance,
    props.hideWatermark,
    props.spikeMarkers,
    props.userTrendlines,
    props.userDrawings,
    props.selectedUserDrawingId,
    props.liveDrawPreview,
    props.hoverMagnetPoint,
    props.pendingTrendPoint,
    props.pipSize,
    props.contractSize,
    props.defaultLot,
    props.precision,
    props.themeMode,
    props.livePrice,
    props.isBullTick,
    props.simMode,
    props.onTapAiEntry,
    props.indicatorSettings,
    props.keySupportResistance,
  ]);

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 z-10"
      />
      <button
        ref={aiEntryBtnRef}
        type="button"
        aria-label="Execute AI Setup at Locked Entry"
        title="Tap to execute AI trade immediately"
        onPointerDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          propsRef.current.onTapAiEntry?.();
        }}
        style={{ display: 'none' }}
        className="pointer-events-auto absolute top-0 left-0 z-[26] cursor-pointer rounded bg-transparent hover:ring-2 hover:ring-[#F59E0B]/80 active:scale-95"
      />
    </>
  );
};

export const ChartCanvasOverlay = memo(ChartCanvasOverlayInner);
