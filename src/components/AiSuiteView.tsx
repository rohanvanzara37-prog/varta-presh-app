import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  LineStyle,
  TrackingModeExitMode,
  createChart,
  type AutoscaleInfo,
  type IChartApi,
  type ISeriesApi,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { Check, ChevronDown, Clock, Crown, Flame, Lock, RefreshCw, Settings, Sparkles, Volume2, X, Zap } from 'lucide-react';
import type { AppTab, ThemeMode } from '../types/news';
import { ProSmcTerminal, type ExecuteOrderOptions, type SmcSymbol, type SmcTimeframe } from './ProSmcTerminal';
import {
  DEMO_SYMBOL_SPECS,
  LOCKED_DEMO_LEVERAGE,
  calcRequiredMargin,
  type BrokerSimMode,
  type DemoAccountMetrics,
  type DemoClosedTrade,
  type DemoPosition,
} from '../utils/demoAccount';
import {
  analyzeChartStructure,
  calcCvdFootprintEngine,
  calcEmaSeries,
  calcRiskBasedLotSize,
  calcRsiSeries,
  calcVwapBandsSeries,
  computeMultiTimeframeTrend,
  computeVisibleVolumeProfile,
  sanitizeCandles,
  type AiScalpAnalysisState,
  type AiUltraMaxContext,
  type ChartStructureOverlayData,
  type HtfTrendSummary,
  type TerminalCandle,
} from '../utils/chartAnalysis';
import { speakBriefingText } from '../utils/institutionalEngine';
import { apiUrl, wsUrl } from '../utils/apiConfig';
import type { AutoDrawingItem } from '../utils/autoDrawingsEngine';

import { MarketSelectorModal, type MarketSelectorAsset } from './MarketSelectorModal';
import { GoldBotSignalPanel } from './GoldBotSignalPanel';
import {
  computeAndPublishUnifiedSignal,
  computeGoldBotSignal,
  computeSwingSupportResistance,
  publishUnifiedSignal,
  toUnifiedAiScalpState,
} from '../utils/goldBotEngine';
import { publishSymbolTickDirect } from '../utils/liveTickBus';
import {
  getMarketStatusInfo,
  isMarketOpenForSymbol,
} from '../utils/marketHours';
import { buildFallbackCalendarEvents, type FallbackCalendarEvent } from '../utils/newsCalendarFallback';
import { runCandleXrayEngine } from '../utils/candleXrayEngine';
import { buildHindiIndicatorForecast } from '../utils/hindiIndicatorForecast';
import { HindiIndicatorForecastPanel } from './HindiIndicatorForecastPanel';

const EMPTY_NUM_ARRAY: Array<{ time: UTCTimestamp; value: number }> = [];
const EMPTY_AUTO_DRAWINGS: AutoDrawingItem[] = [];

const RADAR_PAIRS: Array<{ symbol: SmcSymbol; label: string; precision: number }> = [
  { symbol: 'XAUUSD', label: 'XAU/USD', precision: 2 },
  { symbol: 'BTCUSDT', label: 'BTC/USD', precision: 2 },
  { symbol: 'ETHUSDT', label: 'ETH/USD', precision: 2 },
  { symbol: 'SOLUSDT', label: 'SOL/USD', precision: 2 },
];

interface RadarScanItem {
  symbol: SmcSymbol;
  label: string;
  scoreCount: number;
  maxCount: number;
  direction: 'BUY' | 'SELL' | 'WAIT';
  actionable: boolean;
}

function getSmtPeerSpec(sym: SmcSymbol): { peerSymbol: SmcSymbol; peerLabel: string } {
  if (sym === 'XAUUSD') return { peerSymbol: 'XAGUSD', peerLabel: 'XAG/USD' };
  if (sym === 'XAGUSD') return { peerSymbol: 'XAUUSD', peerLabel: 'XAU/USD' };
  if (sym === 'BTCUSDT') return { peerSymbol: 'ETHUSDT', peerLabel: 'ETH/USD' };
  if (sym === 'ETHUSDT') return { peerSymbol: 'BTCUSDT', peerLabel: 'BTC/USD' };
  if (sym === 'SOLUSDT' || sym === 'BNBUSDT' || sym === 'XRPUSDT') {
    return { peerSymbol: 'ETHUSDT', peerLabel: 'ETH/USD' };
  }
  if (sym === 'EURUSD') return { peerSymbol: 'GBPUSD', peerLabel: 'GBP/USD' };
  if (sym === 'GBPUSD') return { peerSymbol: 'EURUSD', peerLabel: 'EUR/USD' };
  if (sym === 'NAS100') return { peerSymbol: 'US500', peerLabel: 'US500' };
  return { peerSymbol: 'US500', peerLabel: 'US500' };
}

interface AiSuiteViewProps {
  externalTvSymbol?: string;
  onSelectTvSymbol?: (tvSymbol: string) => void;
  onNavigateTab: (tab: AppTab) => void;
  onSelectSymbolAndJump: (tvSymbol: string) => void;
  themeMode?: ThemeMode;
  demoPositions: DemoPosition[];
  demoHistory?: DemoClosedTrade[];
  demoMetrics: DemoAccountMetrics;
  demoBalance: number;
  demoDefaultLot?: number;
  simMode?: BrokerSimMode;
  onChangeDemoDefaultLot?: (lots: number) => void;
  onExecuteDemoOrder: (
    symbol: SmcSymbol,
    side: 'BUY' | 'SELL',
    lots: number,
    opts?: ExecuteOrderOptions
  ) => string | null;
  onPlaceLimitOrder?: (
    symbol: SmcSymbol,
    side: 'BUY' | 'SELL',
    lots: number,
    limitPrice: number,
    tp?: number,
    sl?: number,
    label?: string
  ) => string | null;
  onPartialCloseDemoPosition?: (positionId: string, pct: 0.25 | 0.5) => void;
  onUpdateDemoPositionTpSl?: (positionId: string, tp: number | undefined, sl: number | undefined) => void;
  onCloseDemoPosition: (positionId: string) => void;
  onApplyAiSetupToTerminal?: (setup: AiScalpAnalysisState, symbol: SmcSymbol) => void;
  onLivePriceTick?: (symbol: SmcSymbol, price: number, isBullHint?: boolean) => void;
  liveSymbolPrices?: Partial<Record<SmcSymbol, number>>;
}

type AiAssetCategory = 'Metals & Oil' | 'Forex' | 'Indices' | 'US Stocks' | 'Indian Stocks' | 'Crypto';

const AI_SUITE_ASSETS: Array<{
  symbol: SmcSymbol;
  tvSymbol: string;
  label: string;
  category: AiAssetCategory;
  precision: number;
  pipSize: number;
}> = [
  // Metals & Oil
  { symbol: 'XAUUSD', tvSymbol: 'OANDA:XAUUSD', label: 'XAU/USD · Gold', category: 'Metals & Oil', precision: 2, pipSize: 0.1 },
  { symbol: 'XAGUSD', tvSymbol: 'OANDA:XAGUSD', label: 'XAG/USD · Silver', category: 'Metals & Oil', precision: 2, pipSize: 0.01 },
  { symbol: 'USOIL', tvSymbol: 'TVC:USOIL', label: 'USOIL · Crude Oil', category: 'Metals & Oil', precision: 2, pipSize: 0.01 },
  // Forex
  { symbol: 'EURUSD', tvSymbol: 'FX:EURUSD', label: 'EUR/USD', category: 'Forex', precision: 4, pipSize: 0.0001 },
  { symbol: 'GBPUSD', tvSymbol: 'FX:GBPUSD', label: 'GBP/USD', category: 'Forex', precision: 4, pipSize: 0.0001 },
  // Crypto
  { symbol: 'BTCUSDT', tvSymbol: 'BINANCE:BTCUSDT', label: 'BTC/USDT · Bitcoin', category: 'Crypto', precision: 2, pipSize: 1 },
  { symbol: 'ETHUSDT', tvSymbol: 'BINANCE:ETHUSDT', label: 'ETH/USDT · Ethereum', category: 'Crypto', precision: 2, pipSize: 0.1 },
  { symbol: 'SOLUSDT', tvSymbol: 'BINANCE:SOLUSDT', label: 'SOL/USDT · Solana', category: 'Crypto', precision: 2, pipSize: 0.01 },
];

const AI_ASSET_CATEGORY_ORDER: AiAssetCategory[] = [
  'Metals & Oil',
  'Forex',
  'Crypto',
];

const AI_TIMEFRAMES: SmcTimeframe[] = ['1m', '5m', '15m', '1h', '4h', '1d'];

const TF_SEC: Record<string, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
};

function getCandleRemainingSec(timeframe: SmcTimeframe): number {
  const tfSec = TF_SEC[timeframe] ?? 60;
  const nowSec = Math.floor(Date.now() / 1000);
  return Math.max(0, tfSec - (nowSec % tfSec));
}

function formatMmSs(totalSec: number): string {
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

interface SmartAiTradeSetup {
  actionable: boolean;
  direction: 'BUY' | 'SELL' | 'WAIT';
  verdict: string;
  confidencePct: number;
  confluenceCount: number;
  entry: number | null;
  sl: number | null;
  tp1: number | null;
  tp2: number | null;
  support: number;
  resistance: number;
  institutionalThesis: string;
  riskNote: string;
  whySignals: Array<{ id: string; text: string; passed: boolean }>;
  drawings: AutoDrawingItem[];
}

function computeSmartAiTradeSetup(params: {
  symbol: SmcSymbol;
  timeframe: SmcTimeframe;
  precision: number;
  candles: TerminalCandle[];
  struct: ChartStructureOverlayData | null;
  mtfBias: HtfTrendSummary | null;
  context?: AiUltraMaxContext | null;
  precomputed?: AiScalpAnalysisState | null;
}): SmartAiTradeSetup {
  const { timeframe, precision, candles, struct, mtfBias, context, precomputed } = params;
  void context;
  const count = candles.length;
  const latest = candles[count - 1] ?? {
    time: Math.floor(Date.now() / 1000) as UTCTimestamp,
    open: 3650,
    high: 3655,
    low: 3648,
    close: 3653.49,
    volume: 1200,
  };
  const currentPrice = latest.close;

  const analysis =
    precomputed ??
    toUnifiedAiScalpState(
      computeGoldBotSignal({
        bars: candles,
        precision,
        struct,
        htfSummary: mtfBias,
        keySr: computeSwingSupportResistance(candles, null, precision),
      }),
      timeframe,
      mtfBias,
      precision
    );

  const windowBars = candles.slice(-Math.min(50, count));
  const highs = windowBars.map((b) => b.high);
  const lows = windowBars.map((b) => b.low);
  const atr = analysis?.atr14 ?? Math.max(currentPrice * 0.0012, 0.0001);

  let rawRes = struct?.smc.resistancePrice ?? Math.max(...highs);
  let rawSupp = struct?.smc.supportPrice ?? Math.min(...lows);
  if (rawRes <= currentPrice + atr * 0.4) rawRes = currentPrice + atr * 2.0;
  if (rawSupp >= currentPrice - atr * 0.4) rawSupp = currentPrice - atr * 2.0;

  const support = Number(rawSupp.toFixed(precision));
  const resistance = Number(rawRes.toFixed(precision));

  const actionable = Boolean(analysis?.actionable && analysis.entry !== null && analysis.sl !== null);
  const direction: 'BUY' | 'SELL' | 'WAIT' = actionable ? analysis!.direction : 'WAIT';
  const verdict = analysis?.verdictLabel ?? 'WAITING FOR 4/7 CONFLUENCE';
  const confidencePct = analysis?.score ?? 25;
  const confluenceCount = analysis?.confluenceCount ?? 0;

  const entry = actionable ? analysis!.entry : null;
  const sl = actionable ? analysis!.sl : null;
  const tp1 = actionable ? analysis!.tp1 : null;
  const tp2 = actionable ? analysis!.tp2 : null;
  const whySignals = analysis?.whySignals ?? [];

  const institutionalThesis = analysis?.reason
    ? analysis.reason
    : 'Monitoring price action across 7 institutional filters. Setup unlocks cleanly as soon as 4/7 confluence factors align.';
  const riskNote =
    actionable && sl !== null
      ? `SL locked beyond Swing ${direction === 'BUY' ? 'Low' : 'High'} (${sl.toFixed(precision)}). TP1 books 50% + moves SL to Break-Even -> Rest trails to TP2.`
      : 'Fewer than 4/7 institutional filters aligned — waiting for confluence confirmation.';

  const drawings: AutoDrawingItem[] = [];

  return {
    actionable,
    direction,
    verdict,
    confidencePct,
    confluenceCount,
    entry,
    sl,
    tp1,
    tp2,
    support,
    resistance,
    institutionalThesis,
    riskNote,
    whySignals,
    drawings,
  };
}

interface MtfSnapshotEntry {
  tf: '1m' | '5m' | '15m' | '1h' | '4h';
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  changePct: number;
  volRatio: number;
}

function summarizeTfMomentumAndVolume(
  tf: MtfSnapshotEntry['tf'],
  bars: TerminalCandle[],
  fallbackBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = 'NEUTRAL'
): MtfSnapshotEntry {
  if (bars.length < 15) {
    return { tf, bias: fallbackBias, changePct: 0, volRatio: 1 };
  }
  const tail = bars.slice(-80);
  const ema20 = calcEmaSeries(tail, 20);
  const ema50 = calcEmaSeries(tail, 50);
  const last = tail[tail.length - 1];
  const e20 = ema20[ema20.length - 1]?.value ?? last.close;
  const e50 = ema50[ema50.length - 1]?.value ?? last.close;
  const recentOpen = tail[Math.max(0, tail.length - 6)].open;
  const changePct = recentOpen > 0 ? ((last.close - recentOpen) / recentOpen) * 100 : 0;

  const avgVolSample = tail.slice(-21, -1);
  const avgVol =
    avgVolSample.length > 0
      ? avgVolSample.reduce((s, b) => s + Math.max(1, b.volume ?? 0), 0) / avgVolSample.length
      : 1;
  const volRatio = avgVol > 0 ? Math.max(0.1, (last.volume ?? avgVol) / avgVol) : 1;

  let bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = fallbackBias;
  if (last.close > e20 && e20 > e50 && changePct >= -0.02) bias = 'BULLISH';
  else if (last.close < e20 && e20 < e50 && changePct <= 0.02) bias = 'BEARISH';
  else if (last.close > e20 && changePct > 0.03) bias = 'BULLISH';
  else if (last.close < e20 && changePct < -0.03) bias = 'BEARISH';
  else bias = 'NEUTRAL';

  return {
    tf,
    bias,
    changePct: Number(changePct.toFixed(3)),
    volRatio: Number(volRatio.toFixed(2)),
  };
}

function computeKeySupportResistanceFromCandles(
  activeBars: TerminalCandle[],
  htfBars15m: TerminalCandle[],
  precision: number
): { support: number; resistance: number } | null {
  return computeSwingSupportResistance(activeBars, htfBars15m, precision);
}

interface DeepAiAnalysisResult {
  key: string;
  actionable: boolean;
  direction: 'BUY' | 'SELL' | 'WAIT';
  verdict: string;
  confidencePct: number;
  confluenceCount: number;
  keySupport?: number | null;
  keyResistance?: number | null;
  entry: number | null;
  sl: number | null;
  tp1: number | null;
  tp2: number | null;
  institutionalThesis: string;
  riskNote: string;
  whySignals: Array<{ id: string; text: string; passed: boolean }>;
  model: string;
  thesisSource?: 'gemini' | 'groq' | 'local';
  analyzedAt: string;
}

type AiConnectionStatus = 'idle' | 'analyzing' | 'retrying' | 'connected' | 'error';

const AI_PLAN_STORAGE_KEY = 'tredaura_ai_plan_v1';
const AI_ENGINE_PREFS_KEY = 'tredaura_ai_engine_v1';
const FREE_DAILY_AI_SCANS = 3;

interface AiEnginePrefs {
  liveCommentary: boolean;
  preferredProvider: 'auto' | 'gemini' | 'groq';
  focus: 'balanced' | 'flow';
  defaultRiskPct: 1 | 2;
}

const DEFAULT_AI_ENGINE_PREFS: AiEnginePrefs = {
  liveCommentary: true,
  preferredProvider: 'auto',
  focus: 'balanced',
  defaultRiskPct: 1,
};

function loadAiEnginePrefs(): AiEnginePrefs {
  try {
    const raw = localStorage.getItem(AI_ENGINE_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AiEnginePrefs>;
      return {
        liveCommentary: parsed.liveCommentary !== false,
        preferredProvider:
          parsed.preferredProvider === 'gemini' || parsed.preferredProvider === 'groq'
            ? parsed.preferredProvider
            : 'auto',
        focus: parsed.focus === 'flow' ? 'flow' : 'balanced',
        defaultRiskPct: parsed.defaultRiskPct === 2 ? 2 : 1,
      };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_AI_ENGINE_PREFS;
}

function saveAiEnginePrefs(prefs: AiEnginePrefs): void {
  try {
    localStorage.setItem(AI_ENGINE_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

interface AiPlanStorageState {
  isPro: boolean;
  dateKey: string;
  scansUsedToday: number;
  limitLocked: boolean;
}

function getTodayLocalDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function loadAiPlanState(): AiPlanStorageState {
  const today = getTodayLocalDateKey();
  try {
    const raw = localStorage.getItem(AI_PLAN_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AiPlanStorageState>;
      const isPro = Boolean(parsed.isPro);
      if (parsed.dateKey === today) {
        const used = typeof parsed.scansUsedToday === 'number' && Number.isFinite(parsed.scansUsedToday)
          ? Math.max(1, Math.min(FREE_DAILY_AI_SCANS, Math.floor(parsed.scansUsedToday)))
          : 1;
        return {
          isPro,
          dateKey: today,
          scansUsedToday: used,
          limitLocked: !isPro && Boolean(parsed.limitLocked),
        };
      }
      return { isPro, dateKey: today, scansUsedToday: 1, limitLocked: false };
    }
  } catch {
    // ignore storage errors
  }
  return { isPro: false, dateKey: today, scansUsedToday: 1, limitLocked: false };
}

function saveAiPlanState(state: AiPlanStorageState): void {
  try {
    localStorage.setItem(AI_PLAN_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export const AiSuiteView: React.FC<AiSuiteViewProps> = ({
  externalTvSymbol,
  onSelectTvSymbol,
  themeMode = 'light',
  demoPositions = [],
  demoHistory = [],
  demoBalance,
  demoMetrics,
  demoDefaultLot = 0.1,
  simMode = 'real',
  onChangeDemoDefaultLot,
  onExecuteDemoOrder,
  onPlaceLimitOrder,
  onPartialCloseDemoPosition,
  onUpdateDemoPositionTpSl,
  onCloseDemoPosition,
  onLivePriceTick,
  liveSymbolPrices,
}) => {
  const [aiEnginePrefs, setAiEnginePrefs] = useState<AiEnginePrefs>(() => loadAiEnginePrefs());
  const [engineSettingsOpen, setEngineSettingsOpen] = useState<boolean>(false);
  const [aiServerStatus, setAiServerStatus] = useState<{
    geminiConfigured: boolean;
    groqConfigured: boolean;
  } | null>(null);
  const [riskPct, setRiskPct] = useState<1 | 2>(() => loadAiEnginePrefs().defaultRiskPct);
  const equityForRisk = demoMetrics.equity > 0 ? demoMetrics.equity : demoBalance;

  const mapTvToAiSymbol = useCallback((tvSym?: string): SmcSymbol | null => {
    if (!tvSym) return null;
    const u = tvSym.toUpperCase();
    const matched = AI_SUITE_ASSETS.find(
      (a) => a.tvSymbol.toUpperCase() === u || a.symbol.toUpperCase() === u || u.endsWith(`:${a.symbol.toUpperCase()}`)
    );
    return matched ? matched.symbol : null;
  }, []);

  const [symbol, setSymbol] = useState<SmcSymbol>(
    () => mapTvToAiSymbol(externalTvSymbol) ?? 'BTCUSDT'
  );
  useEffect(() => {
    const mapped = mapTvToAiSymbol(externalTvSymbol);
    if (mapped && mapped !== symbol) {
      setSymbol(mapped);
    }
  }, [externalTvSymbol, mapTvToAiSymbol, symbol]);
  const [timeframe, setTimeframe] = useState<SmcTimeframe>('1m');
  const [candles, setCandles] = useState<TerminalCandle[]>([]);
  const [structureOverlay, setStructureOverlay] = useState<ChartStructureOverlayData | null>(null);
  const [htfSummary, setHtfSummary] = useState<HtfTrendSummary | null>(null);
  const [keySrZones, setKeySrZones] = useState<{ support: number; resistance: number } | null>(null);
  const [aiAnalysis, setAiAnalysis] = useState<AiScalpAnalysisState | null>(null);
  const [geminiAnalysis, setGeminiAnalysis] = useState<DeepAiAnalysisResult | null>(null);
  const [aiStatus, setAiStatus] = useState<AiConnectionStatus>('idle');
  const [aiRetryAttempt, setAiRetryAttempt] = useState<number>(0);
  const [aiError, setAiError] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [liveGaugePrice, setLiveGaugePrice] = useState<number | null>(null);
  const [scanBump, setScanBump] = useState<number>(0);
  const [execNotice, setExecNotice] = useState<string | null>(null);
  const [tradeToast, setTradeToast] = useState<string | null>(null);
  const [tradeConfirmBusy, setTradeConfirmBusy] = useState<boolean>(false);
  const [isLiveFeed, setIsLiveFeed] = useState<boolean>(false);
  const [nowSec, setNowSec] = useState<number>(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);
  const [marketPickerOpen, setMarketPickerOpen] = useState<boolean>(false);
  const [aiPlan, setAiPlan] = useState<AiPlanStorageState>(() => loadAiPlanState());
  const [pricingModalOpen, setPricingModalOpen] = useState<boolean>(false);
  const [isScrolledHistory, setIsScrolledHistory] = useState<boolean>(false);
  const [radarItems, setRadarItems] = useState<RadarScanItem[]>(() =>
    RADAR_PAIRS.map((p) => ({
      symbol: p.symbol,
      label: p.label,
      scoreCount: 0,
      maxCount: 8,
      direction: 'WAIT',
      actionable: false,
    }))
  );
  const calendarEventsRef = useRef<FallbackCalendarEvent[]>(buildFallbackCalendarEvents());
  const smtCandlesRef = useRef<TerminalCandle[] | null>(null);
  const smtPeerLabelRef = useRef<string>('XAG/USD');

  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const chartApiRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick', Time> | null>(null);
  const overlayRedrawRef = useRef<(() => void) | null>(null);
  const axisSyncRef = useRef<((overridePrice?: number, overrideBull?: boolean) => void) | null>(null);
  const livePriceRef = useRef<number | null>(null);
  const isBullTickRef = useRef<boolean>(true);
  const headerPriceRef = useRef<HTMLSpanElement | null>(null);
  const headerRangeRef = useRef<HTMLSpanElement | null>(null);
  const headerCandlePillRef = useRef<HTMLSpanElement | null>(null);
  const countdownTextRef = useRef<HTMLSpanElement | null>(null);
  const goldAnchorRef = useRef<number | null>(null);
  const lastRealWsTickAtRef = useRef<number>(0);
  const lastGaugeSyncAtRef = useRef<number>(0);
  const priceLinesRef = useRef<Array<ReturnType<ISeriesApi<'Candlestick', Time>['createPriceLine']>>>([]);
  const isInteractingRef = useRef<boolean>(false);
  const isMouseDraggingRef = useRef<boolean>(false);
  const isDraggingPriceAxisRef = useRef<boolean>(false);
  const manualPriceScaleRef = useRef<boolean>(false);
  const isScrolledHistoryRef = useRef<boolean>(false);
  const hasUserInteractedRef = useRef<boolean>(false);
  const shiftOnNewBarRef = useRef<boolean>(true);
  const lockedLogicalRangeRef = useRef<{ from: number; to: number } | null>(null);
  const isProgrammaticRangeRef = useRef<boolean>(false);
  const lastPriceLineBullRef = useRef<boolean | null>(null);
  const lastLoadedKeyRef = useRef<string>('');
  const loadAbortRef = useRef<AbortController | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);
  const candlesRef = useRef<TerminalCandle[]>([]);
  const lockedSetupRef = useRef<DeepAiAnalysisResult | null>(null);
  const htfSummaryRef = useRef<HtfTrendSummary | null>(null);
  htfSummaryRef.current = htfSummary;
  const executeLockRef = useRef<boolean>(false);
  const executeCooldownTimerRef = useRef<number | null>(null);
  const tradeToastTimerRef = useRef<number | null>(null);
  const symbolRef = useRef<SmcSymbol>(symbol);
  symbolRef.current = symbol;
  const timeframeRef = useRef<SmcTimeframe>(timeframe);
  timeframeRef.current = timeframe;
  const hasMoreHistoryRef = useRef<boolean>(true);
  const apiExhaustedForHistoryRef = useRef<boolean>(false);
  const isLoadingHistoryRef = useRef<boolean>(false);
  const historicalLoadedRef = useRef<boolean>(false);
  const loadMoreHistoryRef = useRef<(() => Promise<void>) | null>(null);
  const historyAbortRef = useRef<AbortController | null>(null);
  const lastPriceLineSigRef = useRef<string>('');
  const lastAutoscaleBoundsSigRef = useRef<string>('');
  const goldPaxgBasisRef = useRef<{ offset: number; calibrated: boolean }>({ offset: 0, calibrated: false });
  const fitRafRef = useRef<number | null>(null);
  const loadFitRafRef = useRef<number | null>(null);
  const loadFitTimerRef = useRef<number | null>(null);
  const loadFitSettleTimerRef = useRef<number | null>(null);
  const aiOverlayRafRef = useRef<number | null>(null);
  const forceNextScanRef = useRef<boolean>(false);
  const aiResultCacheRef = useRef<
    Map<string, { result: DeepAiAnalysisResult; candleTime: number; cachedAt: number }>
  >(new Map());
  const aiAutoscaleLevelsRef = useRef<{
    actionable: boolean;
    entry: number | null;
    sl: number | null;
    tp1: number | null;
    tp2: number | null;
    isLocked: boolean;
  }>({
    actionable: false,
    entry: null,
    sl: null,
    tp1: null,
    tp2: null,
    isLocked: false,
  });

  // Clear any stuck legacy cached errors on mount
  useEffect(() => {
    setAiError(null);
    setExecNotice(null);
    try {
      const legacyKeys = [
        'tredaura_ai_error',
        'tredaura_ai_error_v1',
        'tredaura_ai_last_error',
        'tredaura_ai_quota_error',
      ];
      for (const k of legacyKeys) {
        localStorage.removeItem(k);
        sessionStorage.removeItem(k);
      }
    } catch {
      // ignore storage cleanup errors
    }
  }, []);

  const activeAssetSpec = AI_SUITE_ASSETS.find((a) => a.symbol === symbol) ?? AI_SUITE_ASSETS[0];
  const marketStatus = useMemo(() => getMarketStatusInfo(symbol), [symbol]);
  const isDark = themeMode === 'dark';

  const fitRecentCandles = useCallback((barsCount?: number) => {
    const chart = chartApiRef.current;
    const container = chartContainerRef.current;
    const total = barsCount ?? candlesRef.current.length;
    if (!chart || total <= 0) return;

    let width = container?.clientWidth || 340;
    let height = container?.clientHeight || 240;
    try {
      const cw = Math.floor(container?.clientWidth || 0);
      const ch = Math.floor(container?.clientHeight || 0);
      if (cw > 20 && ch > 20) {
        chart.resize(cw, ch);
        width = cw;
        height = ch;
      } else {
        width = chart.paneSize(0).width || 340;
      }
      void height;

      hasUserInteractedRef.current = false;
      isScrolledHistoryRef.current = false;
      lockedLogicalRangeRef.current = null;
      shiftOnNewBarRef.current = false;
      manualPriceScaleRef.current = false;
      setIsScrolledHistory(false);

      const scaleMinW = width < 400 ? 74 : 86;
      const plotWidth = Math.max(120, width - scaleMinW);
      const rightPad = 25;
      const visibleBars = Math.min(total, 40);
      const idealSpacing = Math.max(9, Math.min(14, plotWidth / (visibleBars + 4)));
      const fitCount = Math.max(12, Math.min(total, Math.floor(plotWidth / idealSpacing) - 4));

      chart.timeScale().applyOptions({
        barSpacing: idealSpacing,
        minBarSpacing: 0.5,
        rightOffset: rightPad,
        fixLeftEdge: false,
        fixRightEdge: false,
        shiftVisibleRangeOnNewBar: false,
      });
      chart.priceScale('right').applyOptions({
        autoScale: true,
        minimumWidth: scaleMinW,
        scaleMargins: { top: 0.15, bottom: 0.15 },
      });

      isProgrammaticRangeRef.current = true;
      try {
        chart.timeScale().setVisibleLogicalRange({
          from: Math.max(0, total - fitCount),
          to: total - 1 + 4,
        });
      } finally {
        isProgrammaticRangeRef.current = false;
      }
      window.requestAnimationFrame(() => {
        chartApiRef.current?.priceScale('right').applyOptions({ autoScale: false });
      });
    } catch {
      return;
    }

    if (fitRafRef.current !== null) window.cancelAnimationFrame(fitRafRef.current);
    fitRafRef.current = window.requestAnimationFrame(() => {
      fitRafRef.current = null;
      if (chartApiRef.current !== chart) return;
      overlayRedrawRef.current?.();
      axisSyncRef.current?.();
    });
  }, []);

  const updateVisiblePriceScale = useCallback(() => {
    const chart = chartApiRef.current;
    const series = candleSeriesRef.current;
    const allCandles = candlesRef.current;
    if (!chart || !series || allCandles.length === 0 || manualPriceScaleRef.current || isDraggingPriceAxisRef.current) return;

    const logicalRange = chart.timeScale().getVisibleLogicalRange();
    if (!logicalRange) return;

    const fromIdx = Math.max(0, Math.floor(logicalRange.from));
    const toIdx = Math.min(allCandles.length - 1, Math.ceil(logicalRange.to));

    let minP = Infinity;
    let maxP = -Infinity;

    for (let i = fromIdx; i <= toIdx; i++) {
      const c = allCandles[i];
      if (c) {
        if (c.low < minP) minP = c.low;
        if (c.high > maxP) maxP = c.high;
      }
    }

    if (minP !== Infinity && maxP !== -Infinity && maxP > minP) {
      const span = maxP - minP;
      const padding = Math.max(span * 0.10, 0.0001);
      try {
        chart.priceScale('right').applyOptions({ autoScale: false });
        chart.priceScale('right').setVisibleRange({
          from: minP - padding,
          to: maxP + padding,
        });
      } catch {
        // ignore
      }
    }
  }, []);

  useEffect(() => {
    if (candles.length > 0) {
      updateVisiblePriceScale();
    }
  }, [candles, timeframe, symbol, updateVisiblePriceScale]);

  useEffect(() => {
    const syncCountdown = () => {
      const el = countdownTextRef.current;
      if (!el) return;
      const next = isMarketOpenForSymbol(symbol)
        ? `Close ${formatMmSs(getCandleRemainingSec(timeframe))}`
        : 'CLOSED';
      if (el.textContent !== next) el.textContent = next;
    };
    syncCountdown();
    if (!isMarketOpenForSymbol(symbol)) return;
    const timer = window.setInterval(syncCountdown, 1000);
    return () => window.clearInterval(timer);
  }, [symbol, timeframe]);

  // Initialize Lightweight Chart instance with explicit Android WebView resize handling
  useEffect(() => {
    const el = chartContainerRef.current;
    if (!el) return;

    const initW = Math.max(260, Math.floor(el.clientWidth || window.innerWidth - 16));
    const initH = Math.max(200, Math.floor(el.clientHeight || 260));

    const chart = createChart(el, {
      width: initW,
      height: initH,
      autoSize: false,
      layout: {
        background: { type: ColorType.Solid, color: isDark ? '#060911' : '#FFFFFF' },
        textColor: isDark ? '#FFFFFF' : '#0F172A',
        fontFamily: '"Inter", "Roboto", -apple-system, BlinkMacSystemFont, sans-serif',
        fontSize: 10,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: isDark ? '#1E293B' : '#E2E8F0' },
        horzLines: { color: isDark ? '#1E293B' : '#E2E8F0' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: 'rgba(37, 99, 235, 0.35)',
          labelBackgroundColor: isDark ? '#0F1626' : '#0F172A',
        },
        horzLine: {
          color: 'rgba(37, 99, 235, 0.35)',
          labelBackgroundColor: isDark ? '#0F1626' : '#0F172A',
        },
      },
      trackingMode: {
        exitMode: TrackingModeExitMode.OnTouchEnd,
      },
      handleScroll: {
        horzTouchDrag: true,
        vertTouchDrag: true,
        mouseWheel: true,
        pressedMouseMove: true,
      },
      handleScale: {
        mouseWheel: true,
        pinch: true,
        axisPressedMouseMove: {
          time: true,
          price: true,
        },
        axisDoubleClickReset: {
          time: true,
          price: true,
        },
      },
      kineticScroll: {
        touch: true,
        mouse: true,
      },
      timeScale: {
        borderColor: isDark ? 'rgba(255, 255, 255, 0.25)' : '#E5E7EB',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 25,
        barSpacing: 7,
        minBarSpacing: 0.5,
        maxBarSpacing: 36,
        fixLeftEdge: false,
        fixRightEdge: false,
        lockVisibleTimeRangeOnResize: false,
        shiftVisibleRangeOnNewBar: false,
      },
      rightPriceScale: {
        borderColor: isDark ? 'rgba(255, 255, 255, 0.25)' : '#E5E7EB',
        autoScale: false,
        ticksVisible: true,
        entireTextOnly: true,
        alignLabels: true,
        minimumWidth: initW < 400 ? 74 : 86,
        scaleMargins: { top: 0.20, bottom: 0.20 },
      },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#10B981',
      downColor: '#F43F5E',
      borderUpColor: '#059669',
      borderDownColor: '#E11D48',
      borderVisible: true,
      wickVisible: true,
      wickUpColor: '#059669',
      wickDownColor: '#E11D48',
      priceLineVisible: true,
      priceLineWidth: 1,
      priceLineStyle: LineStyle.Dashed,
      priceLineColor: '#10B981',
      lastValueVisible: false,
      autoscaleInfoProvider: (original: () => AutoscaleInfo | null) => {
        const res = original();
        const setup = aiAutoscaleLevelsRef.current;
        if (!res || !res.priceRange || !setup.actionable || setup.entry === null) {
          return res;
        }
        const targetPrices: number[] = [setup.entry];
        if (!setup.isLocked) {
          if (setup.sl !== null) targetPrices.push(setup.sl);
          if (setup.tp1 !== null) targetPrices.push(setup.tp1);
          if (setup.tp2 !== null) targetPrices.push(setup.tp2);
        }
        const valid = targetPrices.filter((p) => Number.isFinite(p) && p > 0);
        if (valid.length === 0) return res;
        const setupMin = Math.min(...valid);
        const setupMax = Math.max(...valid);
        return {
          ...res,
          priceRange: {
            minValue: Math.min(res.priceRange.minValue, setupMin),
            maxValue: Math.max(res.priceRange.maxValue, setupMax),
          },
        };
      },
    });
    candleSeries.priceScale().applyOptions({
      autoScale: false,
      scaleMargins: { top: 0.20, bottom: 0.20 },
    });

    chartApiRef.current = chart;
    candleSeriesRef.current = candleSeries;

    el.style.touchAction = 'none';
    el.querySelectorAll<HTMLElement>('.tv-lightweight-charts, table, td, canvas').forEach((node) => {
      node.style.touchAction = 'none';
    });

    let chartDisposed = false;
    let rafId: number | null = null;
    let crosshairRafId: number | null = null;
    const scheduleOverlay = () => {
      if (chartDisposed || chartApiRef.current !== chart || rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (chartDisposed || chartApiRef.current !== chart) return;
        overlayRedrawRef.current?.();
        axisSyncRef.current?.();
      });
    };

    const updateAxisDragFlag = (clientX: number | undefined) => {
      if (chartDisposed || chartApiRef.current !== chart || typeof clientX !== 'number') {
        isDraggingPriceAxisRef.current = false;
        return;
      }
      try {
        const rect = el.getBoundingClientRect();
        const paneW = chart.paneSize(0).width || Math.max(120, rect.width - 78);
        isDraggingPriceAxisRef.current = clientX - rect.left >= paneW - 8;
      } catch {
        isDraggingPriceAxisRef.current = false;
      }
    };

    const getCurrentPriceVisibleRange = (): { from: number; to: number } | null => {
      if (chartDisposed || chartApiRef.current !== chart) return null;
      try {
        const direct = chart.priceScale('right').getVisibleRange();
        if (direct && Number.isFinite(direct.from) && Number.isFinite(direct.to) && direct.to > direct.from) {
          return direct;
        }
        const rect = el.getBoundingClientRect();
        const paneH = chart.paneSize(0).height || Math.max(100, rect.height - 26);
        const topPrice = candleSeries.coordinateToPrice(0);
        const botPrice = candleSeries.coordinateToPrice(paneH);
        if (topPrice !== null && botPrice !== null && Number.isFinite(Number(topPrice)) && Number.isFinite(Number(botPrice))) {
          const from = Math.min(Number(topPrice), Number(botPrice));
          const to = Math.max(Number(topPrice), Number(botPrice));
          if (to > from) return { from, to };
        }
      } catch {
        // ignore
      }
      return null;
    };

    let touchStartX: number | null = null;
    let touchStartY: number | null = null;
    let touchStartRange: { from: number; to: number } | null = null;
    let priceScaleStartRange: { from: number; to: number } | null = null;
    let touchGestureMode: 'pan' | 'price-scale' | null = null;
    let touchTotalDistance = 0;
    let lastAxisTapTs = 0;
    let isTouchPanning = false;

    const onStartTouch = (e: TouchEvent) => {
      if (chartDisposed || chartApiRef.current !== chart) return;
      isInteractingRef.current = true;
      if (e.touches.length === 1) {
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
        try {
          touchStartRange = chart.timeScale().getVisibleLogicalRange();
        } catch {
          touchStartRange = null;
        }
        isTouchPanning = false;
        touchGestureMode = null;
        touchTotalDistance = 0;
        updateAxisDragFlag(e.touches[0]?.clientX);
        if (isDraggingPriceAxisRef.current) {
          touchGestureMode = 'price-scale';
          priceScaleStartRange = getCurrentPriceVisibleRange();
          try {
            chart.applyOptions({ handleScroll: false });
          } catch {
            // ignore
          }
        }
      }
      scheduleOverlay();
    };

    const onMoveTouch = (e: TouchEvent) => {
      if (chartDisposed || chartApiRef.current !== chart) return;
      if (e.touches.length === 1 && touchStartX !== null && touchStartY !== null) {
        const clientX = e.touches[0].clientX;
        const clientY = e.touches[0].clientY;
        const deltaX = clientX - touchStartX;
        const deltaY = clientY - touchStartY;
        const absX = Math.abs(deltaX);
        const absY = Math.abs(deltaY);
        touchTotalDistance = Math.max(touchTotalDistance, Math.hypot(deltaX, deltaY));

        if (touchGestureMode === 'price-scale') {
          hasUserInteractedRef.current = true;
          if (e.cancelable) {
            e.preventDefault();
          }
          if (priceScaleStartRange) {
            const factor = Math.max(0.15, Math.min(6.0, Math.exp(deltaY * 0.0065)));
            const mid = (priceScaleStartRange.from + priceScaleStartRange.to) / 2;
            const halfSpan = ((priceScaleStartRange.to - priceScaleStartRange.from) / 2) * factor;
            if (Number.isFinite(halfSpan) && halfSpan > 0) {
              manualPriceScaleRef.current = true;
              try {
                chart.priceScale('right').applyOptions({ autoScale: false });
                chart.priceScale('right').setVisibleRange({
                  from: mid - halfSpan,
                  to: mid + halfSpan,
                });
              } catch {
                // ignore
              }
            }
          }
          scheduleOverlay();
          return;
        }

        if (absX >= 6 || absY >= 6) {
          hasUserInteractedRef.current = true;
          isTouchPanning = true;
          touchGestureMode = 'pan';
          if (absY > 28 && absY > absX * 2.0 && !manualPriceScaleRef.current) {
            manualPriceScaleRef.current = true;
            try {
              chart.priceScale('right').applyOptions({ autoScale: false });
            } catch {
              // ignore
            }
          }
        }
      }
      scheduleOverlay();
    };

    const clearAiCrosshair = () => {
      if (chartDisposed || chartApiRef.current !== chart) return;
      try {
        chart.clearCrosshairPosition();
      } catch {
        // ignore
      }
      scheduleOverlay();
    };

    const scheduleClearAiCrosshair = () => {
      if (chartDisposed || chartApiRef.current !== chart) return;
      clearAiCrosshair();
      if (crosshairRafId !== null) window.cancelAnimationFrame(crosshairRafId);
      crosshairRafId = window.requestAnimationFrame(() => {
        crosshairRafId = null;
        clearAiCrosshair();
      });
    };

    const onEndTouch = () => {
      const wasPriceScaleGesture = touchGestureMode === 'price-scale';
      if (!chartDisposed && chartApiRef.current === chart && wasPriceScaleGesture && touchTotalDistance < 8) {
        const now = Date.now();
        if (now - lastAxisTapTs < 340) {
          manualPriceScaleRef.current = false;
          lastAxisTapTs = 0;
          window.requestAnimationFrame(() => {
            if (chartDisposed || chartApiRef.current !== chart) return;
            try {
              chart.priceScale('right').applyOptions({
                autoScale: true,
                scaleMargins: { top: 0.15, bottom: 0.15 },
              });
            } catch {
              // ignore
            }
          });
        } else {
          lastAxisTapTs = now;
        }
      }
      if (wasPriceScaleGesture && !chartDisposed && chartApiRef.current === chart) {
        try {
          chart.applyOptions({
            handleScroll: {
              horzTouchDrag: true,
              vertTouchDrag: true,
              mouseWheel: true,
              pressedMouseMove: true,
            },
          });
        } catch {
          // ignore
        }
      }
      touchStartX = null;
      touchStartY = null;
      touchStartRange = null;
      priceScaleStartRange = null;
      touchGestureMode = null;
      touchTotalDistance = 0;
      isTouchPanning = false;
      isInteractingRef.current = false;
      isDraggingPriceAxisRef.current = false;
      scheduleClearAiCrosshair();
    };

    const onStartPointer = (e: PointerEvent) => {
      if (chartDisposed || chartApiRef.current !== chart) return;
      isInteractingRef.current = true;
      updateAxisDragFlag(e.clientX);
      scheduleOverlay();
    };
    let mouseAxisStartY: number | null = null;
    let mouseAxisStartRange: { from: number; to: number } | null = null;
    const onMouseDown = (e: MouseEvent) => {
      if (chartDisposed || chartApiRef.current !== chart) return;
      if (e.button === 0) {
        isMouseDraggingRef.current = true;
        isInteractingRef.current = true;
        updateAxisDragFlag(e.clientX);
        if (isDraggingPriceAxisRef.current) {
          manualPriceScaleRef.current = true;
          mouseAxisStartY = e.clientY;
          mouseAxisStartRange = getCurrentPriceVisibleRange();
          try {
            chart.applyOptions({ handleScroll: false });
          } catch {
            // ignore
          }
        }
      }
    };
    const onMouseMove = (e: MouseEvent) => {
      if (chartDisposed || chartApiRef.current !== chart) return;
      if (isMouseDraggingRef.current) {
        hasUserInteractedRef.current = true;
      }
      if (isDraggingPriceAxisRef.current && isMouseDraggingRef.current && mouseAxisStartY !== null && mouseAxisStartRange) {
        const deltaY = e.clientY - mouseAxisStartY;
        const factor = Math.max(0.15, Math.min(6.0, Math.exp(deltaY * 0.0065)));
        const mid = (mouseAxisStartRange.from + mouseAxisStartRange.to) / 2;
        const halfSpan = ((mouseAxisStartRange.to - mouseAxisStartRange.from) / 2) * factor;
        if (Number.isFinite(halfSpan) && halfSpan > 0) {
          try {
            chart.priceScale('right').applyOptions({ autoScale: false });
            chart.priceScale('right').setVisibleRange({
              from: mid - halfSpan,
              to: mid + halfSpan,
            });
          } catch {
            // ignore
          }
        }
        scheduleOverlay();
        return;
      }
      if (isMouseDraggingRef.current || e.buttons > 0) {
        scheduleOverlay();
      }
    };
    const onMouseUp = () => {
      const wasAxisDragging = isDraggingPriceAxisRef.current;
      isMouseDraggingRef.current = false;
      isInteractingRef.current = false;
      isDraggingPriceAxisRef.current = false;
      mouseAxisStartY = null;
      mouseAxisStartRange = null;
      if (wasAxisDragging && !chartDisposed && chartApiRef.current === chart) {
        try {
          chart.applyOptions({
            handleScroll: {
              horzTouchDrag: true,
              vertTouchDrag: true,
              mouseWheel: true,
              pressedMouseMove: true,
            },
          });
        } catch {
          // ignore
        }
      }
      scheduleOverlay();
    };
    const onDblClickAxis = (e: MouseEvent) => {
      if (chartDisposed || chartApiRef.current !== chart) return;
      try {
        const rect = el.getBoundingClientRect();
        const paneW = chart.paneSize(0).width || Math.max(120, rect.width - 78);
        if (e.clientX - rect.left >= paneW - 8) {
          manualPriceScaleRef.current = false;
          chart.priceScale('right').applyOptions({
            autoScale: true,
            scaleMargins: { top: 0.15, bottom: 0.15 },
          });
          scheduleOverlay();
        }
      } catch {
        // ignore
      }
    };
    const onEndInteract = (e: PointerEvent) => {
      isInteractingRef.current = false;
      isDraggingPriceAxisRef.current = false;
      if (chartDisposed || chartApiRef.current !== chart) return;
      if (e.pointerType === 'touch') {
        scheduleClearAiCrosshair();
      } else {
        scheduleOverlay();
      }
    };
    const onMouseLeaveChart = () => {
      clearAiCrosshair();
    };
    const onOutsidePointerDown = (e: Event) => {
      if (chartDisposed || chartApiRef.current !== chart) return;
      const target = e.target;
      if (target instanceof Node && !el.contains(target)) {
        clearAiCrosshair();
      }
    };
    const onWheelInteract = () => {
      if (chartDisposed || chartApiRef.current !== chart) return;
      hasUserInteractedRef.current = true;
      isDraggingPriceAxisRef.current = false;
      scheduleOverlay();
    };

    el.addEventListener('touchstart', onStartTouch, { passive: true });
    el.addEventListener('touchmove', onMoveTouch, { passive: false });
    el.addEventListener('touchend', onEndTouch, { passive: true });
    el.addEventListener('touchcancel', onEndTouch, { passive: true });
    el.addEventListener('mousedown', onMouseDown, { passive: true });
    el.addEventListener('dblclick', onDblClickAxis, { passive: true });
    window.addEventListener('mousemove', onMouseMove, { passive: true });
    window.addEventListener('mouseup', onMouseUp, { passive: true });
    el.addEventListener('pointerdown', onStartPointer, { passive: true });
    el.addEventListener('pointerup', onEndInteract, { passive: true });
    el.addEventListener('pointercancel', onEndInteract, { passive: true });
    el.addEventListener('mouseleave', onMouseLeaveChart, { passive: true });
    document.addEventListener('touchstart', onOutsidePointerDown, { passive: true, capture: true });
    document.addEventListener('pointerdown', onOutsidePointerDown, { passive: true, capture: true });
    el.addEventListener('wheel', onWheelInteract, { passive: true });

    chart.timeScale().subscribeVisibleLogicalRangeChange((logicalRange) => {
      if (chartDisposed || chartApiRef.current !== chart) return;
      scheduleOverlay();
      updateVisiblePriceScale();
      const totalBars = candlesRef.current.length;
      if (logicalRange && totalBars > 0 && historicalLoadedRef.current) {
        const canTrackUserScroll = !isProgrammaticRangeRef.current && hasUserInteractedRef.current;
        if (canTrackUserScroll) {
          const scrolledBack = logicalRange.to < totalBars - 2.5;
          isScrolledHistoryRef.current = scrolledBack;
          lockedLogicalRangeRef.current = scrolledBack
            ? { from: logicalRange.from, to: logicalRange.to }
            : null;
          if (shiftOnNewBarRef.current) {
            shiftOnNewBarRef.current = false;
            chart.timeScale().applyOptions({ shiftVisibleRangeOnNewBar: false });
          }
          setIsScrolledHistory((prev) => (prev === scrolledBack ? prev : scrolledBack));
        }
        if (
          !manualPriceScaleRef.current &&
          !isDraggingPriceAxisRef.current &&
          !isInteractingRef.current &&
          !isMouseDraggingRef.current &&
          !chart.priceScale('right').options().autoScale
        ) {
          chart.priceScale('right').applyOptions({
            autoScale: true,
            scaleMargins: { top: 0.15, bottom: 0.15 },
          });
        }
      }
      if (
        logicalRange &&
        logicalRange.from < 80 &&
        historicalLoadedRef.current &&
        hasMoreHistoryRef.current &&
        !isLoadingHistoryRef.current
      ) {
        void loadMoreHistoryRef.current?.();
      }
    });
    chart.subscribeCrosshairMove(() => {
      if (chartDisposed || chartApiRef.current !== chart) return;
      scheduleOverlay();
    });

    let lastW = 0;
    let lastH = 0;
    const lockAiInitialViewport = (w: number) => {
      if (chartDisposed || chartApiRef.current !== chart || !el.isConnected) return;
      const totalBars = candlesRef.current.length;
      if (totalBars <= 0) return;
      const scaleMinW = w < 400 ? 64 : 78;
      const plotWidth = Math.max(120, w - scaleMinW);
      const rightPad = 25;
      const visibleBars = Math.min(totalBars, 40);
      const idealSpacing = Math.max(9, Math.min(14, plotWidth / (visibleBars + 4)));
      const fitCount = Math.max(12, Math.min(totalBars, Math.floor(plotWidth / idealSpacing) - 4));
      chart.timeScale().applyOptions({
        barSpacing: idealSpacing,
        minBarSpacing: 0.5,
        rightOffset: rightPad,
        fixLeftEdge: false,
        fixRightEdge: false,
        shiftVisibleRangeOnNewBar: false,
      });
      if (!manualPriceScaleRef.current) {
        chart.priceScale('right').applyOptions({
          autoScale: true,
          minimumWidth: scaleMinW,
          scaleMargins: { top: 0.20, bottom: 0.20 },
        });
      }
      isProgrammaticRangeRef.current = true;
      try {
        chart.timeScale().setVisibleLogicalRange({
          from: Math.max(0, totalBars - fitCount),
          to: totalBars - 1 + 4,
        });
      } finally {
        isProgrammaticRangeRef.current = false;
      }
      window.requestAnimationFrame(() => {
        chartApiRef.current?.priceScale('right').applyOptions({ autoScale: false });
      });
    };

    const syncChartSize = (refit = false) => {
      if (chartDisposed || chartApiRef.current !== chart || !el.isConnected) return;
      const w = Math.floor(el.clientWidth);
      const h = Math.floor(el.clientHeight);
      if (w > 20 && h > 20) {
        const sizeChanged = Math.abs(w - lastW) > 1 || Math.abs(h - lastH) > 1;
        if (sizeChanged) {
          const firstValid = lastW === 0;
          lastW = w;
          lastH = h;
          try {
            chart.resize(w, h);
            chart.priceScale('right').applyOptions({
              autoScale: false,
              minimumWidth: w < 400 ? 74 : 86,
              scaleMargins: { top: 0.20, bottom: 0.20 },
            });
            if (candlesRef.current.length > 0 && (firstValid || refit || !hasUserInteractedRef.current)) {
              const curRange = lockedLogicalRangeRef.current ?? chart.timeScale().getVisibleLogicalRange();
              const curSpan = curRange ? curRange.to - curRange.from : 0;
              if (!firstValid && hasUserInteractedRef.current && isScrolledHistoryRef.current && curRange && curSpan >= 10) {
                if (shiftOnNewBarRef.current) {
                  shiftOnNewBarRef.current = false;
                  chart.timeScale().applyOptions({ shiftVisibleRangeOnNewBar: false });
                }
                if (!manualPriceScaleRef.current) {
                  chart.priceScale('right').applyOptions({
                    autoScale: false,
                    minimumWidth: w < 400 ? 74 : 86,
                    scaleMargins: { top: 0.20, bottom: 0.20 },
                  });
                }
                isProgrammaticRangeRef.current = true;
                try {
                  chart.timeScale().setVisibleLogicalRange(curRange);
                } finally {
                  isProgrammaticRangeRef.current = false;
                }
              } else if (!hasUserInteractedRef.current) {
                lockAiInitialViewport(w);
              }
            }
          } catch {
            return;
          }
        } else if (refit && candlesRef.current.length > 0 && !hasUserInteractedRef.current) {
          lockAiInitialViewport(w);
        }
        scheduleOverlay();
      }
    };

    const ro = new ResizeObserver((entries) => {
      if (chartDisposed || chartApiRef.current !== chart || !el.isConnected) return;
      const rect = entries[0]?.contentRect;
      const w = Math.min(Math.floor(rect?.width || el.clientWidth), Math.floor(el.clientWidth || rect?.width || 0));
      const h = Math.min(Math.floor(rect?.height || el.clientHeight), Math.floor(el.clientHeight || rect?.height || 0));
      if (w > 20 && h > 20) {
        const firstValid = lastW === 0;
        const majorResize = firstValid || Math.abs(w - lastW) > 12 || Math.abs(h - lastH) > 24;
        if (Math.abs(w - lastW) > 1 || Math.abs(h - lastH) > 1) {
          lastW = w;
          lastH = h;
          try {
            chart.resize(w, h);
            chart.priceScale('right').applyOptions({
              autoScale: false,
              minimumWidth: w < 400 ? 74 : 86,
              scaleMargins: { top: 0.20, bottom: 0.20 },
            });
            if (candlesRef.current.length > 0 && !hasUserInteractedRef.current) {
              lockAiInitialViewport(w);
            } else if (majorResize && candlesRef.current.length > 0) {
              const curRange = lockedLogicalRangeRef.current ?? chart.timeScale().getVisibleLogicalRange();
              const curSpan = curRange ? curRange.to - curRange.from : 0;
              if (!firstValid && isScrolledHistoryRef.current && curRange && curSpan >= 10) {
                if (shiftOnNewBarRef.current) {
                  shiftOnNewBarRef.current = false;
                  chart.timeScale().applyOptions({ shiftVisibleRangeOnNewBar: false });
                }
                if (!manualPriceScaleRef.current) {
                  chart.priceScale('right').applyOptions({
                    autoScale: false,
                    minimumWidth: w < 400 ? 74 : 86,
                    scaleMargins: { top: 0.20, bottom: 0.20 },
                  });
                }
                isProgrammaticRangeRef.current = true;
                try {
                  chart.timeScale().setVisibleLogicalRange(curRange);
                } finally {
                  isProgrammaticRangeRef.current = false;
                }
              }
            }
          } catch {
            return;
          }
        } else if (candlesRef.current.length > 0 && !hasUserInteractedRef.current) {
          lockAiInitialViewport(w);
        }
        scheduleOverlay();
      }
    });
    ro.observe(el);

    const onViewportResize = () => syncChartSize(false);
    window.addEventListener('resize', onViewportResize);
    window.addEventListener('orientationchange', onViewportResize);
    window.visualViewport?.addEventListener('resize', onViewportResize);
    syncChartSize(true);
    const settleRaf = window.requestAnimationFrame(() => syncChartSize(true));
    const settleT1 = window.setTimeout(() => syncChartSize(true), 150);
    const settleT2 = window.setTimeout(() => syncChartSize(true), 320);

    return () => {
      chartDisposed = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (crosshairRafId !== null) window.cancelAnimationFrame(crosshairRafId);
      if (fitRafRef.current !== null) {
        window.cancelAnimationFrame(fitRafRef.current);
        fitRafRef.current = null;
      }
      window.cancelAnimationFrame(settleRaf);
      window.clearTimeout(settleT1);
      window.clearTimeout(settleT2);
      el.removeEventListener('touchstart', onStartTouch);
      el.removeEventListener('touchmove', onMoveTouch);
      el.removeEventListener('touchend', onEndTouch);
      el.removeEventListener('touchcancel', onEndTouch);
      el.removeEventListener('mousedown', onMouseDown);
      el.removeEventListener('dblclick', onDblClickAxis);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      el.removeEventListener('pointerdown', onStartPointer);
      el.removeEventListener('pointerup', onEndInteract);
      el.removeEventListener('pointercancel', onEndInteract);
      el.removeEventListener('mouseleave', onMouseLeaveChart);
      document.removeEventListener('touchstart', onOutsidePointerDown, true);
      document.removeEventListener('pointerdown', onOutsidePointerDown, true);
      el.removeEventListener('wheel', onWheelInteract);
      window.removeEventListener('resize', onViewportResize);
      window.removeEventListener('orientationchange', onViewportResize);
      window.visualViewport?.removeEventListener('resize', onViewportResize);
      ro.disconnect();
      chartApiRef.current = null;
      candleSeriesRef.current = null;
      priceLinesRef.current = [];
      lastPriceLineSigRef.current = '';
      lastAutoscaleBoundsSigRef.current = '';
      lastLoadedKeyRef.current = '';
      try {
        chart.remove();
      } catch {
        // already disposed
      }
    };
  }, []);

  useEffect(() => {
    const cw = Math.floor(chartContainerRef.current?.clientWidth || 360);
    chartApiRef.current?.applyOptions({
      layout: {
        background: { type: ColorType.Solid, color: isDark ? '#060911' : '#FFFFFF' },
        textColor: isDark ? '#FFFFFF' : '#0F172A',
        fontFamily: '"Inter", "Roboto", -apple-system, BlinkMacSystemFont, sans-serif',
      },
      grid: {
        vertLines: { color: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(148, 163, 184, 0.14)' },
        horzLines: { color: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(148, 163, 184, 0.14)' },
      },
      timeScale: {
        borderColor: isDark ? 'rgba(255, 255, 255, 0.25)' : '#E5E7EB',
        fixLeftEdge: false,
        fixRightEdge: false,
      },
      rightPriceScale: {
        borderColor: isDark ? 'rgba(255, 255, 255, 0.25)' : '#E5E7EB',
        autoScale: false,
        minimumWidth: cw < 400 ? 74 : 86,
        scaleMargins: { top: 0.20, bottom: 0.20 },
      },
    });
    overlayRedrawRef.current?.();
  }, [isDark]);

  const fetchSymbolCandles = useCallback(
    async (
      sym: SmcSymbol,
      tf: SmcTimeframe,
      signal?: AbortSignal,
      opts?: { before?: number; limit?: number }
    ): Promise<{ candles: TerminalCandle[]; isLive: boolean; hasMore: boolean; paxgBasis?: number; source?: string }> => {
      const tfSec = TF_SEC[tf] ?? 900;
      const reqLimit = Math.min(5500, Math.max(20, opts?.limit ?? 1000));
      const beforeQs = opts?.before ? `&before=${Math.floor(opts.before)}` : '';
      const limitQs = `&limit=${reqLimit}`;
      let raw: TerminalCandle[] = [];
      let isLive = false;
      let hasMore = false;
      let paxgBasis: number | undefined;
      let source: string | undefined;

      const endpoints = [
        apiUrl(`/api/klines?symbol=${encodeURIComponent(sym)}&interval=${encodeURIComponent(tf)}${beforeQs}${limitQs}`),
        ...(sym === 'XAUUSD'
          ? [apiUrl(`/api/gold?interval=${encodeURIComponent(tf === '1h' ? '60m' : tf)}&range=${tf === '1d' ? 'max' : '1mo'}${beforeQs}${limitQs}`)]
          : []),
      ];

      const canUseDirectBinance =
        sym === 'XAUUSD' || ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT'].includes(sym);

      // Auto-retry endpoints up to 3 times on transient network or 5xx errors
      for (const endpoint of endpoints) {
        if (raw.length > 0 || signal?.aborted) break;
        for (let attempt = 0; attempt < 3; attempt += 1) {
          if (signal?.aborted) break;
          const attemptController = new AbortController();
          const timeoutId = window.setTimeout(() => attemptController.abort(), 8000);
          const onParentAbort = () => attemptController.abort();
          signal?.addEventListener('abort', onParentAbort, { once: true });

          try {
            const res = await fetch(endpoint, {
              signal: attemptController.signal,
              cache: 'no-store',
            });
            if (res.ok) {
              const json = (await res.json()) as {
                source?: string;
                candles?: TerminalCandle[];
                hasMore?: boolean;
                paxgBasis?: number;
              };
              if (canUseDirectBinance && json.source === 'fallback') {
                break;
              }
              if (Array.isArray(json.candles) && (opts?.before || json.candles.length > 0)) {
                raw = opts?.before ? json.candles.filter((c) => c.time < opts.before!) : json.candles;
                isLive = true;
                hasMore = Boolean(json.hasMore);
                if (typeof json.source === 'string') {
                  source = json.source;
                }
                if (typeof json.paxgBasis === 'number' && Number.isFinite(json.paxgBasis)) {
                  paxgBasis = json.paxgBasis;
                }
                break;
              }
            } else if (res.status >= 400 && res.status < 500 && res.status !== 429) {
              break;
            }
          } catch {
            // retry on transient network/timeout error unless parent aborted
          } finally {
            window.clearTimeout(timeoutId);
            signal?.removeEventListener('abort', onParentAbort);
          }

          if (attempt < 2 && !signal?.aborted) {
            try {
              await sleepWithAbort(400 * Math.pow(2, attempt), signal);
            } catch {
              break;
            }
          }
        }
      }

      if (raw.length === 0 && canUseDirectBinance && !signal?.aborted) {
        const binanceTicker = sym === 'XAUUSD' ? 'PAXGUSDT' : sym;
        const endQs = opts?.before ? `&endTime=${(Math.floor(opts.before) - 1) * 1000}` : '';
        const binanceLimit = Math.min(1000, reqLimit);
        const binanceUrls = [
          `https://api.binance.com/api/v3/klines?symbol=${binanceTicker}&interval=${tf}&limit=${binanceLimit}${endQs}`,
          `https://data-api.binance.vision/api/v3/klines?symbol=${binanceTicker}&interval=${tf}&limit=${binanceLimit}${endQs}`,
        ];
        for (const url of binanceUrls) {
          if (signal?.aborted) break;
          try {
            const binRes = await fetch(url, { signal });
            if (binRes.ok) {
              const binJson = (await binRes.json()) as [number, string, string, string, string, string][];
              if (Array.isArray(binJson) && binJson.length > 0) {
                raw = binJson
                  .map((d) => ({
                    time: Math.floor(d[0] / 1000) as UTCTimestamp,
                    open: Number(d[1]),
                    high: Number(d[2]),
                    low: Number(d[3]),
                    close: Number(d[4]),
                    volume: Number(d[5]),
                  }))
                  .filter((c) => !opts?.before || c.time < opts.before);
                isLive = true;
                hasMore = binJson.length >= binanceLimit;
                if (sym === 'XAUUSD') paxgBasis = 0;
                break;
              }
            }
          } catch {
            // try next mirror
          }
        }
      }

      const cleaned = sanitizeCandles(raw, tfSec);

      return {
        candles: cleaned,
        isLive,
        hasMore,
        ...(source ? { source } : {}),
        ...(paxgBasis !== undefined ? { paxgBasis } : {}),
      };
    },
    []
  );

  useEffect(() => {
    let active = true;
    fetch(apiUrl('/api/ai-status'), { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { geminiConfigured?: boolean; groqConfigured?: boolean } | null) => {
        if (!active || !json) return;
        setAiServerStatus({
          geminiConfigured: Boolean(json.geminiConfigured),
          groqConfigured: Boolean(json.groqConfigured),
        });
      })
      .catch(() => {
        if (active) {
          setAiServerStatus({ geminiConfigured: false, groqConfigured: false });
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const updateAiEnginePrefs = useCallback((updater: (prev: AiEnginePrefs) => AiEnginePrefs) => {
    setAiEnginePrefs((prev) => {
      const next = updater(prev);
      saveAiEnginePrefs(next);
      return next;
    });
  }, []);

  const runDeepAiAnalysis = useCallback(
    async (params: {
      sym: SmcSymbol;
      symLabel: string;
      tf: SmcTimeframe;
      precision: number;
      bars: TerminalCandle[];
      struct: ChartStructureOverlayData | null;
      localAi: AiScalpAnalysisState | null;
      mtfBias: HtfTrendSummary | null;
      mtfOverview?: MtfSnapshotEntry[];
      keySupport?: number | null;
      keyResistance?: number | null;
      context?: AiUltraMaxContext | null;
      forceRefresh?: boolean;
    }) => {
      aiAbortRef.current?.abort();
      const controller = new AbortController();
      aiAbortRef.current = controller;

      const reqKey = `${params.sym}:${params.tf}`;
      const latestBar = params.bars[params.bars.length - 1];
      if (!latestBar || !Number.isFinite(latestBar.close) || latestBar.close <= 0) {
        setAiStatus('error');
        setAiError('Market price unavailable for AI Analysis.');
        setIsAnalyzing(false);
        return;
      }

      // Check v3 cache to eliminate redundant API calls unless user explicitly tapped Scan
      const cachedMem = aiResultCacheRef.current.get(reqKey);
      if (!params.forceRefresh) {
        let cachedEntry = cachedMem;
        if (!cachedEntry) {
          try {
            const rawSess = sessionStorage.getItem(`tredaura_ai_cache_v3_${reqKey}`);
            if (rawSess) {
              const parsedSess = JSON.parse(rawSess) as {
                result: DeepAiAnalysisResult;
                candleTime: number;
                cachedAt: number;
              };
              if (parsedSess && parsedSess.result && parsedSess.result.key === reqKey) {
                cachedEntry = parsedSess;
                aiResultCacheRef.current.set(reqKey, parsedSess);
              }
            }
          } catch {
            // ignore session cache read errors
          }
        }
        const isFresh =
          cachedEntry &&
          (cachedEntry.candleTime === Number(latestBar.time) ||
            Date.now() - cachedEntry.cachedAt < 120_000);
        if (isFresh && cachedEntry) {
          lockedSetupRef.current = cachedEntry.result;
          setGeminiAnalysis(cachedEntry.result);
          if (
            typeof cachedEntry.result.keySupport === 'number' &&
            typeof cachedEntry.result.keyResistance === 'number'
          ) {
            setKeySrZones({
              support: cachedEntry.result.keySupport,
              resistance: cachedEntry.result.keyResistance,
            });
          }
          setAiStatus('connected');
          setAiRetryAttempt(0);
          setAiError(null);
          setIsAnalyzing(false);
          setRadarItems((prev) =>
            prev.map((item) =>
              item.symbol === params.sym
                ? {
                    ...item,
                    scoreCount: cachedEntry!.result.confluenceCount,
                    maxCount: 7,
                    direction: cachedEntry!.result.actionable ? cachedEntry!.result.direction : 'WAIT',
                    actionable: cachedEntry!.result.actionable,
                  }
                : item
            )
          );
          if (aiOverlayRafRef.current !== null) window.cancelAnimationFrame(aiOverlayRafRef.current);
          aiOverlayRafRef.current = window.requestAnimationFrame(() => {
            aiOverlayRafRef.current = null;
            if (!controller.signal.aborted && chartApiRef.current) {
              overlayRedrawRef.current?.();
              axisSyncRef.current?.();
            }
          });
          return;
        }
      }

      setAiStatus('analyzing');
      setAiRetryAttempt(0);
      setAiError(null);
      setIsAnalyzing(true);

      try {
        const last50Bars = params.bars.slice(-50);
        const candlePayload = last50Bars.map((b) => ({
          time: Number(b.time),
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
          volume: b.volume ?? 0,
        }));

        // Compute real-time technical & price-action telemetry
        const vwapArr = calcVwapBandsSeries(params.bars.slice(-160));
        const sessionVwap = vwapArr[vwapArr.length - 1]?.vwap ?? latestBar.close;
        const ema20Arr = calcEmaSeries(params.bars.slice(-100), 20);
        const ema50Arr = calcEmaSeries(params.bars.slice(-120), 50);
        const ema20 = ema20Arr[ema20Arr.length - 1]?.value ?? latestBar.close;
        const ema50 = ema50Arr[ema50Arr.length - 1]?.value ?? latestBar.close;
        const vp = computeVisibleVolumeProfile(params.bars.slice(-80), 24);
        const volumeProfilePoc = vp.pocPrice ?? latestBar.close;
        const rsiArr = calcRsiSeries(params.bars.slice(-60), 14);
        const rsi14 = rsiArr[rsiArr.length - 1]?.value ?? 50;
        const cvd = calcCvdFootprintEngine(params.bars.slice(-60));

        const volSample = last50Bars.slice(-21, -1);
        const avgVol =
          volSample.length > 0
            ? volSample.reduce((s, b) => s + Math.max(1, b.volume ?? 0), 0) / volSample.length
            : 1;
        const volumeRatio = avgVol > 0 ? Math.max(0.1, (latestBar.volume ?? avgVol) / avgVol) : 1;

        const mtf1m = params.mtfOverview?.find((m) => m.tf === '1m')?.bias ?? 'NEUTRAL';
        const mtf5m = params.mtfOverview?.find((m) => m.tf === '5m')?.bias ?? 'NEUTRAL';

        const recentBreaks = params.struct?.breaks ?? [];
        const bosText = recentBreaks.length
          ? recentBreaks
              .slice(-2)
              .map((b) => `${b.direction === 'bull' ? 'Bullish' : 'Bearish'} ${b.kind} @ ${b.price.toFixed(params.precision)}`)
              .join(', ')
          : params.struct?.smc?.lastEvent && params.struct.smc.lastEvent !== 'Ranging'
            ? params.struct.smc.lastEvent
            : 'No verified BOS/MSS break yet';

        const sweepFound = params.struct?.liquiditySweeps?.slice(-1)[0];
        const fvgFound = params.struct?.fvgs?.slice(-1)[0];
        const obFound = params.struct?.orderBlocks?.slice(-1)[0];
        const sweepParts: string[] = [];
        if (sweepFound) {
          sweepParts.push(
            `${sweepFound.direction === 'bull' ? 'Bullish' : 'Bearish'} Sweep @ ${sweepFound.sweptLevel.toFixed(params.precision)}`
          );
        }
        if (obFound) sweepParts.push(`${obFound.type} OB`);
        if (fvgFound) sweepParts.push(`${fvgFound.type} FVG`);
        const sweepObFvgSummary = sweepParts.length > 0 ? sweepParts.join(' + ') : 'No verified sweep/OB/FVG tap';

        const res = await fetch(apiUrl('/api/ai-analysis'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            symbol: params.symLabel,
            timeframe: params.tf,
            price: latestBar.close,
            precision: params.precision,
            candles: candlePayload,
            tf1mBias: mtf1m,
            tf5mBias: mtf5m,
            tf15mBias: params.mtfBias?.tf15mBias ?? 'NEUTRAL',
            tf1hBias: params.mtfBias?.tf1hBias ?? 'NEUTRAL',
            tf4hBias: params.mtfBias?.tf4hBias ?? 'NEUTRAL',
            mtfOverview: params.mtfOverview ?? [],
            keySupport: params.keySupport ?? undefined,
            keyResistance: params.keyResistance ?? undefined,
            ema20,
            ema50,
            sessionVwap,
            volumeProfilePoc,
            rsi14,
            cvdDelta: cvd.latestDelta,
            cvdNet: cvd.netCvd,
            cvdStatus: cvd.statusLabel,
            volumeRatio,
            bosMssSummary: bosText,
            sweepObFvgSummary,
            preferredProvider: aiEnginePrefs.preferredProvider,
          }),
        });

        if (controller.signal.aborted) return;

        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as {
            error?: string;
            code?: string;
          };
          const errMsg =
            errData.error || `AI Analysis temporarily unavailable (${res.status}). Tap Scan to retry.`;
          setAiStatus('error');
          setAiError(errMsg);
          setIsAnalyzing(false);

          const lockedChoppy: DeepAiAnalysisResult = {
            key: reqKey,
            actionable: false,
            direction: 'WAIT',
            verdict: 'NO TRADE (0/7) — Wait Key S/R',
            confidencePct: 0,
            confluenceCount: 0,
            keySupport: params.keySupport ?? null,
            keyResistance: params.keyResistance ?? null,
            entry: null,
            sl: null,
            tp1: null,
            tp2: null,
            institutionalThesis: errMsg,
            riskNote: 'Tap Scan to retry live multi-timeframe evaluation.',
            whySignals: [
              { id: 'sr_level', text: 'Key S/R Level', passed: false },
              { id: 'mtf_align', text: 'MTF Alignment (1M-1H)', passed: false },
              { id: 'bos_mss', text: 'BOS / MSS Structure', passed: false },
              { id: 'sweep_ob_fvg', text: 'Sweep / OB / FVG', passed: false },
              { id: 'candle_wick', text: 'Engulfing / Rejection', passed: false },
              { id: 'vwap_ema', text: 'VWAP / EMA Filter', passed: false },
              { id: 'rr_valid', text: 'Risk:Reward >= 1:2', passed: false },
            ],
            model: 'gemini-4-hydrogen',
            thesisSource: 'gemini',
            analyzedAt: new Date().toISOString(),
          };
          lockedSetupRef.current = lockedChoppy;
          setGeminiAnalysis(lockedChoppy);
          return;
        }

        const remote = (await res.json()) as {
          decision?: string;
          verdict?: string;
          actionable?: boolean;
          direction?: string;
          confidencePct?: number;
          confluenceCount?: number;
          keySupport?: number | null;
          keyResistance?: number | null;
          entry?: number | null;
          sl?: number | null;
          tp1?: number | null;
          tp2?: number | null;
          institutionalThesis?: string;
          riskNote?: string;
          whySignals?: Array<{ id: string; text: string; passed: boolean }>;
          model?: string;
          source?: string;
          analyzedAt?: string;
        };

        const isActionable = Boolean(remote.actionable && remote.decision !== 'NO TRADE');
        const resolvedDir: 'BUY' | 'SELL' | 'WAIT' = isActionable
          ? remote.direction === 'SELL'
            ? 'SELL'
            : 'BUY'
          : 'WAIT';

        const resolvedSup =
          typeof remote.keySupport === 'number' && Number.isFinite(remote.keySupport)
            ? remote.keySupport
            : params.keySupport ?? null;
        const resolvedRes =
          typeof remote.keyResistance === 'number' && Number.isFinite(remote.keyResistance)
            ? remote.keyResistance
            : params.keyResistance ?? null;
        if (resolvedSup !== null && resolvedRes !== null) {
          setKeySrZones({ support: resolvedSup, resistance: resolvedRes });
        }

        const gemResult: DeepAiAnalysisResult = {
          key: reqKey,
          actionable: isActionable,
          direction: resolvedDir,
          verdict:
            remote.verdict ||
            (isActionable
              ? `SNIPER ${resolvedDir} (7/7)`
              : 'NO TRADE — Wait Key S/R'),
          confidencePct:
            typeof remote.confidencePct === 'number'
              ? remote.confidencePct
              : isActionable
                ? 88
                : 32,
          confluenceCount:
            typeof remote.confluenceCount === 'number'
              ? remote.confluenceCount
              : isActionable
                ? 7
                : 2,
          keySupport: resolvedSup,
          keyResistance: resolvedRes,
          entry: isActionable && typeof remote.entry === 'number' ? remote.entry : null,
          sl: isActionable && typeof remote.sl === 'number' ? remote.sl : null,
          tp1: isActionable && typeof remote.tp1 === 'number' ? remote.tp1 : null,
          tp2: isActionable && typeof remote.tp2 === 'number' ? remote.tp2 : null,
          institutionalThesis:
            remote.institutionalThesis?.trim() ||
            'Strict multi-timeframe & Support/Resistance price-action scan completed.',
          riskNote:
            remote.riskNote?.trim() ||
            'Preserve capital: enter only when all 7 checks align at Key S/R.',
          whySignals: Array.isArray(remote.whySignals) ? remote.whySignals : [],
          model: remote.model || 'gemini-4-hydrogen',
          thesisSource: remote.source === 'groq' ? 'groq' : 'gemini',
          analyzedAt: remote.analyzedAt || new Date().toISOString(),
        };

        const cacheRecord = {
          result: gemResult,
          candleTime: Number(latestBar.time),
          cachedAt: Date.now(),
        };
        aiResultCacheRef.current.set(reqKey, cacheRecord);
        try {
          sessionStorage.setItem(`tredaura_ai_cache_v3_${reqKey}`, JSON.stringify(cacheRecord));
        } catch {
          // ignore cache write error
        }

        lockedSetupRef.current = gemResult;
        setGeminiAnalysis(gemResult);
        setAiStatus('connected');
        setAiRetryAttempt(0);
        setAiError(null);
        setIsAnalyzing(false);

        setRadarItems((prev) =>
          prev.map((item) =>
            item.symbol === params.sym
              ? {
                  ...item,
                  scoreCount: gemResult.confluenceCount,
                  maxCount: 7,
                  direction: gemResult.actionable ? gemResult.direction : 'WAIT',
                  actionable: gemResult.actionable,
                }
              : item
          )
        );

        if (aiOverlayRafRef.current !== null) window.cancelAnimationFrame(aiOverlayRafRef.current);
        aiOverlayRafRef.current = window.requestAnimationFrame(() => {
          aiOverlayRafRef.current = null;
          if (controller.signal.aborted || !chartApiRef.current) return;
          overlayRedrawRef.current?.();
          axisSyncRef.current?.();
        });
      } catch {
        if (controller.signal.aborted) return;
        setAiStatus('error');
        setAiError('Analysis scan timed out or failed. Please tap Scan again.');
        setIsAnalyzing(false);
      }
    },
    [aiEnginePrefs.preferredProvider]
  );

  // Instant seed + live fetch/analyze + real Gemini AI call with auto-retry
  const loadCandlesAndAnalyze = useCallback(async () => {
    loadAbortRef.current?.abort();
    if (loadFitRafRef.current !== null) {
      window.cancelAnimationFrame(loadFitRafRef.current);
      loadFitRafRef.current = null;
    }
    if (loadFitTimerRef.current !== null) {
      window.clearTimeout(loadFitTimerRef.current);
      loadFitTimerRef.current = null;
    }
    if (loadFitSettleTimerRef.current !== null) {
      window.clearTimeout(loadFitSettleTimerRef.current);
      loadFitSettleTimerRef.current = null;
    }
    if (aiOverlayRafRef.current !== null) {
      window.cancelAnimationFrame(aiOverlayRafRef.current);
      aiOverlayRafRef.current = null;
    }
    const controller = new AbortController();
    loadAbortRef.current = controller;

    const currentSymbol = symbol;
    const currentTimeframe = timeframe;
    const currentPrecision = activeAssetSpec.precision;
    const currentLabel = activeAssetSpec.label;

    const minMove = Number((1 / Math.pow(10, currentPrecision)).toFixed(currentPrecision));
    candleSeriesRef.current?.applyOptions({
      priceFormat: { type: 'price', precision: currentPrecision, minMove },
    });

    const key = `${currentSymbol}:${currentTimeframe}`;
    if (lastLoadedKeyRef.current !== key) {
      lockedSetupRef.current = null;
      executeLockRef.current = false;
      setTradeConfirmBusy(false);
      setTradeToast(null);
      setGeminiAnalysis(null);
      setAiAnalysis(null);
      setLiveGaugePrice(null);
      historicalLoadedRef.current = false;
      hasMoreHistoryRef.current = true;
      apiExhaustedForHistoryRef.current = false;
      isLoadingHistoryRef.current = false;
      historyAbortRef.current?.abort();
      hasUserInteractedRef.current = false;
      isScrolledHistoryRef.current = false;
      lockedLogicalRangeRef.current = null;
      shiftOnNewBarRef.current = true;
      lastAutoscaleBoundsSigRef.current = '';
      setIsScrolledHistory(false);
    }

    const aiSymbolCacheKey = `tredaura_ai_candles_v1_${currentSymbol}_${currentTimeframe}`;
    const offlineCacheKey = `tredaura_offline_xau_candles_v1_${currentTimeframe}`;
    let warmSeeded = false;
    // Immediately render cached candles + instant indicators on frame 1 (zero blocking overlay)
    if (candlesRef.current.length === 0 || lastLoadedKeyRef.current !== key) {
      try {
        const rawWarm =
          localStorage.getItem(aiSymbolCacheKey) ??
          (currentSymbol === 'XAUUSD' ? localStorage.getItem(offlineCacheKey) : null);
        if (rawWarm) {
          const parsedWarm = JSON.parse(rawWarm) as TerminalCandle[];
          if (Array.isArray(parsedWarm) && parsedWarm.length >= 10) {
            warmSeeded = true;
            candlesRef.current = parsedWarm;
            setCandles(parsedWarm);
            const warmTail = parsedWarm.length > 500 ? parsedWarm.slice(-500) : parsedWarm;
            const warmStruct = analyzeChartStructure(warmTail, currentTimeframe);
            const warmSr = computeKeySupportResistanceFromCandles(warmTail, warmTail, currentPrecision);
            if (warmStruct) setStructureOverlay(warmStruct);
            if (warmSr) setKeySrZones(warmSr);
            setAiStatus('connected');
            setIsAnalyzing(false);
            const warmLast = parsedWarm[parsedWarm.length - 1];
            livePriceRef.current = warmLast.close;
            isBullTickRef.current = warmLast.close >= warmLast.open;
            if (candleSeriesRef.current && chartApiRef.current) {
              candleSeriesRef.current.setData(parsedWarm);
              fitRecentCandles(parsedWarm.length);
            }
          }
        }
      } catch {
        // ignore cache warm-read errors
      }
    }

    try {
      const mainLimit = currentTimeframe === '1d' ? 5500 : 1000;
      const smtPeer = getSmtPeerSpec(currentSymbol);
      const [mainRes, r1m, r5m, r15m, r1h, r4h, rSmt] = await Promise.allSettled([
        fetchSymbolCandles(currentSymbol, currentTimeframe, controller.signal, { limit: mainLimit }),
        currentTimeframe === '1m'
          ? Promise.resolve(null)
          : fetchSymbolCandles(currentSymbol, '1m', controller.signal, { limit: 100 }),
        currentTimeframe === '5m'
          ? Promise.resolve(null)
          : fetchSymbolCandles(currentSymbol, '5m', controller.signal, { limit: 100 }),
        currentTimeframe === '15m'
          ? Promise.resolve(null)
          : fetchSymbolCandles(currentSymbol, '15m', controller.signal, { limit: 120 }),
        currentTimeframe === '1h'
          ? Promise.resolve(null)
          : fetchSymbolCandles(currentSymbol, '1h', controller.signal, { limit: 120 }),
        currentTimeframe === '4h'
          ? Promise.resolve(null)
          : fetchSymbolCandles(currentSymbol, '4h', controller.signal, { limit: 120 }),
        fetchSymbolCandles(smtPeer.peerSymbol, currentTimeframe, controller.signal, { limit: 80 }),
      ]);

      if (controller.signal.aborted) return;

      let liveOk = mainRes.status === 'fulfilled' && mainRes.value.isLive;
      let mainValue = mainRes.status === 'fulfilled' ? mainRes.value.candles : [];
      let mainHasMore = mainRes.status === 'fulfilled' ? mainRes.value.hasMore : false;
      const loadedPaxgBasis =
        mainRes.status === 'fulfilled' ? mainRes.value.paxgBasis : undefined;
      if (currentSymbol === 'XAUUSD' && typeof loadedPaxgBasis === 'number' && Number.isFinite(loadedPaxgBasis)) {
        goldPaxgBasisRef.current = { offset: loadedPaxgBasis, calibrated: true };
      } else {
        goldPaxgBasisRef.current = { offset: 0, calibrated: currentSymbol !== 'XAUUSD' };
      }
      if (mainValue.length === 0) {
        try {
          const raw =
            localStorage.getItem(aiSymbolCacheKey) ??
            (currentSymbol === 'XAUUSD' ? localStorage.getItem(offlineCacheKey) : null);
          if (raw) {
            const cached = JSON.parse(raw) as TerminalCandle[];
            if (Array.isArray(cached) && cached.length > 0) {
              mainValue = cached;
              mainHasMore = false;
              liveOk = false;
            }
          }
        } catch {
          // ignore cache read error
        }
      } else if (mainValue.length > 0) {
        try {
          localStorage.setItem(aiSymbolCacheKey, JSON.stringify(mainValue.slice(-220)));
          if (currentSymbol === 'XAUUSD') {
            localStorage.setItem(offlineCacheKey, JSON.stringify(mainValue.slice(-300)));
          }
        } catch {
          // ignore cache write error
        }
      }
      if (mainValue.length === 0) {
        hasMoreHistoryRef.current = false;
        apiExhaustedForHistoryRef.current = true;
        historicalLoadedRef.current = false;
        candlesRef.current = [];
        livePriceRef.current = null;
        setIsLiveFeed(false);
        setCandles([]);
        setAiStatus('error');
        setAiError(`Unable to fetch live ${currentSymbol} market candles right now.`);
        setIsAnalyzing(false);
        return;
      }
      const loadedSource = mainRes.status === 'fulfilled' ? mainRes.value.source : undefined;
      void loadedSource;
      const cleaned = mainValue.map((b) => ({ ...b }));
      const symMarketOpen = isMarketOpenForSymbol(currentSymbol);
      hasMoreHistoryRef.current = mainHasMore;
      apiExhaustedForHistoryRef.current = !mainHasMore;
      historicalLoadedRef.current = true;
      candlesRef.current = cleaned;
      setIsLiveFeed(symMarketOpen && liveOk);
      setCandles(cleaned);

      const c1m =
        currentTimeframe === '1m'
          ? cleaned
          : r1m.status === 'fulfilled' && r1m.value && r1m.value.candles.length > 0
            ? r1m.value.candles
            : cleaned;
      const c5m =
        currentTimeframe === '5m'
          ? cleaned
          : r5m.status === 'fulfilled' && r5m.value && r5m.value.candles.length > 0
            ? r5m.value.candles
            : c1m;
      const c15m =
        currentTimeframe === '15m'
          ? cleaned
          : r15m.status === 'fulfilled' && r15m.value && r15m.value.candles.length > 0
            ? r15m.value.candles
            : cleaned;
      const c1h =
        currentTimeframe === '1h'
          ? cleaned
          : r1h.status === 'fulfilled' && r1h.value && r1h.value.candles.length > 0
            ? r1h.value.candles
            : cleaned;
      const c4h =
        currentTimeframe === '4h'
          ? cleaned
          : r4h.status === 'fulfilled' && r4h.value && r4h.value.candles.length > 0
            ? r4h.value.candles
            : c1h;
      const smtCandles =
        rSmt.status === 'fulfilled' && rSmt.value.candles.length >= 24 ? rSmt.value.candles : null;
      smtCandlesRef.current = smtCandles;
      smtPeerLabelRef.current = smtPeer.peerLabel;

      const mtfBias = computeMultiTimeframeTrend(c15m, c1h, currentTimeframe, c4h);
      setHtfSummary(mtfBias);
      const detectedSr = computeKeySupportResistanceFromCandles(cleaned, c15m, currentPrecision);
      setKeySrZones(detectedSr);
      const mtfOverview: MtfSnapshotEntry[] = [
        summarizeTfMomentumAndVolume('1m', c1m, 'NEUTRAL'),
        summarizeTfMomentumAndVolume('5m', c5m, 'NEUTRAL'),
        summarizeTfMomentumAndVolume('15m', c15m, mtfBias?.tf15mBias ?? 'NEUTRAL'),
        summarizeTfMomentumAndVolume('1h', c1h, mtfBias?.tf1hBias ?? 'NEUTRAL'),
        summarizeTfMomentumAndVolume('4h', c4h, mtfBias?.tf4hBias ?? 'NEUTRAL'),
      ];

      if (cleaned.length > 0) {
        const lastBar = cleaned[cleaned.length - 1];
        const initBull = lastBar.close >= lastBar.open;
        lastPriceLineBullRef.current = initBull;
        livePriceRef.current = lastBar.close;
        isBullTickRef.current = initBull;
        goldAnchorRef.current = lastBar.close;
        if (headerPriceRef.current) {
          headerPriceRef.current.textContent = `$${lastBar.close.toFixed(currentPrecision)}`;
          headerPriceRef.current.style.color = initBull ? '#10B981' : '#F43F5E';
        }
        if (headerRangeRef.current) {
          headerRangeRef.current.textContent = `LIVE RANGE: ${Math.max(0, lastBar.high - lastBar.low).toFixed(currentPrecision)} pts`;
        }
        publishSymbolTickDirect(currentSymbol, lastBar.close, initBull);
        if (candleSeriesRef.current && chartApiRef.current) {
          const chart = chartApiRef.current;
          const keyChanged = lastLoadedKeyRef.current !== key;
          const preservedRange =
            !keyChanged && isScrolledHistoryRef.current
              ? lockedLogicalRangeRef.current ?? chart.timeScale().getVisibleLogicalRange() ?? null
              : null;

          isProgrammaticRangeRef.current = true;
          try {
            candleSeriesRef.current.setData(cleaned);
            candleSeriesRef.current.applyOptions({
              priceLineColor: initBull ? '#10B981' : '#F43F5E',
            });
            const preservedSpan = preservedRange ? preservedRange.to - preservedRange.from : 0;
            if (keyChanged || !preservedRange || preservedSpan < 10) {
              lastLoadedKeyRef.current = key;
              fitRecentCandles(cleaned.length);
            } else if (chartApiRef.current === chart) {
              if (shiftOnNewBarRef.current) {
                shiftOnNewBarRef.current = false;
                chart.timeScale().applyOptions({ shiftVisibleRangeOnNewBar: false });
              }
              chart.timeScale().setVisibleLogicalRange(preservedRange);
            }
          } finally {
            isProgrammaticRangeRef.current = false;
          }
          if (loadFitRafRef.current !== null) window.cancelAnimationFrame(loadFitRafRef.current);
          if (loadFitTimerRef.current !== null) window.clearTimeout(loadFitTimerRef.current);
          if (loadFitSettleTimerRef.current !== null) window.clearTimeout(loadFitSettleTimerRef.current);
          if (!warmSeeded) {
            loadFitRafRef.current = window.requestAnimationFrame(() => {
              loadFitRafRef.current = null;
              if (!controller.signal.aborted && chartApiRef.current && !hasUserInteractedRef.current && candlesRef.current.length > 0) {
                fitRecentCandles(candlesRef.current.length);
              }
              if (!controller.signal.aborted && chartApiRef.current) {
                axisSyncRef.current?.(lastBar.close, initBull);
              }
            });
            loadFitTimerRef.current = window.setTimeout(() => {
              loadFitTimerRef.current = null;
              if (!controller.signal.aborted && chartApiRef.current && !hasUserInteractedRef.current && candlesRef.current.length > 0) {
                fitRecentCandles(candlesRef.current.length);
              }
            }, 150);
          } else {
            axisSyncRef.current?.(lastBar.close, initBull);
          }
        }

        const analysisBars = cleaned.length > 650 ? cleaned.slice(-650) : cleaned;
        const struct = analyzeChartStructure(analysisBars, currentTimeframe);
        setStructureOverlay(struct);
        const goldInstant = computeAndPublishUnifiedSignal({
          symbol: currentSymbol,
          timeframe: currentTimeframe,
          bars: analysisBars,
          precision: currentPrecision,
          struct,
          htfSummary: mtfBias,
          keySr: detectedSr,
          livePriceOverride: livePriceRef.current,
        });
        setAiAnalysis(toUnifiedAiScalpState(goldInstant, currentTimeframe, mtfBias, currentPrecision));
        setRadarItems((prev) =>
          prev.map((item) =>
            item.symbol === currentSymbol
              ? {
                  ...item,
                  scoreCount: goldInstant.dominantCount,
                  maxCount: 8,
                  direction: goldInstant.actionable ? goldInstant.trendSide : 'WAIT',
                  actionable: goldInstant.actionable,
                }
              : item
          )
        );
        setAiStatus('connected');
        setAiError(null);
        setIsAnalyzing(false);
        forceNextScanRef.current = false;

        if (aiOverlayRafRef.current !== null) window.cancelAnimationFrame(aiOverlayRafRef.current);
        aiOverlayRafRef.current = window.requestAnimationFrame(() => {
          aiOverlayRafRef.current = null;
          if (!controller.signal.aborted && chartApiRef.current) {
            overlayRedrawRef.current?.();
            axisSyncRef.current?.();
          }
        });
      }
    } catch {
      if (controller.signal.aborted) return;
      setIsLiveFeed(false);
      setAiStatus('error');
      setAiError(`Unable to fetch live ${currentSymbol} market candles right now.`);
      setIsAnalyzing(false);
    }
  }, [symbol, timeframe, activeAssetSpec.precision, fetchSymbolCandles, fitRecentCandles]);

  useEffect(() => {
    void loadCandlesAndAnalyze();
    return () => {
      loadAbortRef.current?.abort();
      aiAbortRef.current?.abort();
      historyAbortRef.current?.abort();
      if (loadFitRafRef.current !== null) {
        window.cancelAnimationFrame(loadFitRafRef.current);
        loadFitRafRef.current = null;
      }
      if (loadFitTimerRef.current !== null) {
        window.clearTimeout(loadFitTimerRef.current);
        loadFitTimerRef.current = null;
      }
      if (loadFitSettleTimerRef.current !== null) {
        window.clearTimeout(loadFitSettleTimerRef.current);
        loadFitSettleTimerRef.current = null;
      }
      if (aiOverlayRafRef.current !== null) {
        window.cancelAnimationFrame(aiOverlayRafRef.current);
        aiOverlayRafRef.current = null;
      }
      setIsAnalyzing(false);
    };
  }, [loadCandlesAndAnalyze]);

  useEffect(() => {
    let disposed = false;
    let olderChunkTimer: number | null = null;

    const applyOlderChunk = (olderClean: TerminalCandle[]) => {
      if (disposed) return;
      const currentExisting = candlesRef.current;
      const addedCount = olderClean.length;
      if (addedCount === 0 || currentExisting.length === 0) return;

      const stepTfSec = TF_SEC[timeframeRef.current] ?? 900;
      const merged = sanitizeCandles([...olderClean, ...currentExisting], stepTfSec);
      const actualAdded = Math.max(0, merged.length - currentExisting.length);
      candlesRef.current = merged;

      const chart = chartApiRef.current;
      const series = candleSeriesRef.current;
      if (!chart || !series) return;
      const rangeBeforeSetData =
        hasUserInteractedRef.current
          ? lockedLogicalRangeRef.current ?? chart.timeScale().getVisibleLogicalRange() ?? null
          : null;

      isProgrammaticRangeRef.current = true;
      try {
        series.setData(merged);
        const spanBefore = rangeBeforeSetData ? rangeBeforeSetData.to - rangeBeforeSetData.from : 0;
        if (
          chartApiRef.current === chart &&
          hasUserInteractedRef.current &&
          rangeBeforeSetData &&
          actualAdded > 0 &&
          spanBefore >= 20
        ) {
          const shiftedRange = {
            from: rangeBeforeSetData.from + actualAdded,
            to: rangeBeforeSetData.to + actualAdded,
          };
          const scrolledBack = shiftedRange.to < merged.length - 2.5;
          isScrolledHistoryRef.current = scrolledBack;
          lockedLogicalRangeRef.current = scrolledBack ? shiftedRange : null;
          if (shiftOnNewBarRef.current) {
            shiftOnNewBarRef.current = false;
            chart.timeScale().applyOptions({ shiftVisibleRangeOnNewBar: false });
          }
          chart.timeScale().setVisibleLogicalRange(shiftedRange);
        } else if (chartApiRef.current === chart && !hasUserInteractedRef.current) {
          fitRecentCandles(merged.length);
        }
      } finally {
        isProgrammaticRangeRef.current = false;
      }

      hasMoreHistoryRef.current = true;
      if (olderChunkTimer !== null) window.clearTimeout(olderChunkTimer);
      olderChunkTimer = window.setTimeout(() => {
        olderChunkTimer = null;
        if (!disposed && chartApiRef.current) {
          overlayRedrawRef.current?.();
        }
      }, 16);
    };

    loadMoreHistoryRef.current = async () => {
      if (
        disposed ||
        !historicalLoadedRef.current ||
        !hasMoreHistoryRef.current ||
        isLoadingHistoryRef.current
      ) {
        return;
      }
      const existing = candlesRef.current;
      if (existing.length === 0) return;
      const oldestTs = existing[0].time;
      const activeSym = symbolRef.current;
      const activeTf = timeframeRef.current;
      const tfSec = TF_SEC[activeTf] ?? 900;

      isLoadingHistoryRef.current = true;
      historyAbortRef.current?.abort();
      const histController = new AbortController();
      historyAbortRef.current = histController;

      try {
        let olderClean: TerminalCandle[] = [];
        if (!apiExhaustedForHistoryRef.current) {
          const res = await fetchSymbolCandles(activeSym, activeTf, histController.signal, {
            before: oldestTs,
            limit: 1000,
          });
          if (disposed || histController.signal.aborted) return;

          olderClean = sanitizeCandles(
            res.candles.filter((c) => c.time < oldestTs),
            tfSec
          ).filter((c) => c.time < oldestTs);

          if (!res.hasMore || olderClean.length === 0) {
            apiExhaustedForHistoryRef.current = true;
            hasMoreHistoryRef.current = false;
          }
        }

        if (disposed || olderClean.length === 0) {
          hasMoreHistoryRef.current = false;
          return;
        }
        if (activeSym === 'XAUUSD' && existing.length > 0) {
          const boundaryDiff = Number((existing[0].open - olderClean[olderClean.length - 1].close).toFixed(2));
          if (Math.abs(boundaryDiff) > 1.5 && Math.abs(boundaryDiff) < existing[0].open * 0.25) {
            olderClean = olderClean.map((bar) => ({
              ...bar,
              open: Number((bar.open + boundaryDiff).toFixed(2)),
              high: Number((bar.high + boundaryDiff).toFixed(2)),
              low: Number((bar.low + boundaryDiff).toFixed(2)),
              close: Number((bar.close + boundaryDiff).toFixed(2)),
            }));
          }
        }
        applyOlderChunk(olderClean);
      } catch {
        // Transient error: keep existing real candles intact without inventing simulated bars
      } finally {
        if (!disposed) {
          isLoadingHistoryRef.current = false;
        }
      }
    };
    return () => {
      disposed = true;
      if (olderChunkTimer !== null) window.clearTimeout(olderChunkTimer);
      historyAbortRef.current?.abort();
    };
  }, [fetchSymbolCandles]);

  useEffect(() => {
    const onRefresh = () => {
      lastLoadedKeyRef.current = '';
      void loadCandlesAndAnalyze();
    };
    window.addEventListener('tredaura-refresh-charts', onRefresh);
    return () => window.removeEventListener('tredaura-refresh-charts', onRefresh);
  }, [loadCandlesAndAnalyze]);

  // Background Economic Calendar News Guard + Multi-Pair Live Radar (XAU/USD, BTC/USD, ETH/USD, SOL/USD)
  useEffect(() => {
    let disposed = false;
    const syncNewsCalendar = async () => {
      try {
        const res = await fetch(apiUrl('/api/economic-calendar'), { cache: 'no-store' });
        if (!res.ok || disposed) return;
        const json = (await res.json()) as { events?: FallbackCalendarEvent[] };
        if (Array.isArray(json.events) && json.events.length > 0 && !disposed) {
          calendarEventsRef.current = json.events;
        }
      } catch {
        // retain fallback calendar events
      }
    };

    const runMultiPairRadar = async () => {
      const scanController = new AbortController();
      try {
        const tfNow = timeframeRef.current === '1m' || timeframeRef.current === '5m' ? timeframeRef.current : '15m';
        const [rXau, rBtc, rEth, rSol, rXag] = await Promise.allSettled([
          fetchSymbolCandles('XAUUSD', tfNow, scanController.signal, { limit: 120 }),
          fetchSymbolCandles('BTCUSDT', tfNow, scanController.signal, { limit: 120 }),
          fetchSymbolCandles('ETHUSDT', tfNow, scanController.signal, { limit: 120 }),
          fetchSymbolCandles('SOLUSDT', tfNow, scanController.signal, { limit: 120 }),
          fetchSymbolCandles('XAGUSD', tfNow, scanController.signal, { limit: 80 }),
        ]);
        if (disposed) return;

        const mapBySym: Partial<Record<SmcSymbol, TerminalCandle[]>> = {
          XAUUSD: rXau.status === 'fulfilled' ? rXau.value.candles : [],
          BTCUSDT: rBtc.status === 'fulfilled' ? rBtc.value.candles : [],
          ETHUSDT: rEth.status === 'fulfilled' ? rEth.value.candles : [],
          SOLUSDT: rSol.status === 'fulfilled' ? rSol.value.candles : [],
          XAGUSD: rXag.status === 'fulfilled' ? rXag.value.candles : [],
        };

        const nextItems: RadarScanItem[] = RADAR_PAIRS.map((p) => {
          const bars = mapBySym[p.symbol] ?? [];
          if (bars.length < 25) {
            return {
              symbol: p.symbol,
              label: p.label,
              scoreCount: 0,
              maxCount: 8,
              direction: 'WAIT',
              actionable: false,
            };
          }
          const struct = analyzeChartStructure(bars, tfNow);
          const sr = computeKeySupportResistanceFromCandles(bars, bars, p.precision);
          const htf = computeMultiTimeframeTrend(bars, bars, tfNow, bars);
          const res = computeGoldBotSignal({
            bars,
            precision: p.precision,
            struct,
            htfSummary: htf,
            keySr: sr,
          });
          return {
            symbol: p.symbol,
            label: p.label,
            scoreCount: res.dominantCount,
            maxCount: 8,
            direction: res.actionable ? res.trendSide : 'WAIT',
            actionable: res.actionable,
          };
        });
        if (!disposed) {
          setRadarItems(nextItems);
        }
      } catch {
        // ignore transient radar fetch failure
      }
    };

    void syncNewsCalendar();
    void runMultiPairRadar();
    const calTimer = window.setInterval(() => void syncNewsCalendar(), 60_000);
    const radarTimer = window.setInterval(() => void runMultiPairRadar(), 28_000);
    return () => {
      disposed = true;
      window.clearInterval(calTimer);
      window.clearInterval(radarTimer);
    };
  }, [fetchSymbolCandles]);

  // Sync AI Analysis header, candle pips pill, structure & GoldBot Scalping Gauge in 1:1 lockstep with ProSmcTerminal's 60-FPS live tick engine
  const handleTerminalLiveTick = useCallback(
    (tickSymbol: SmcSymbol, price: number, isBullHint?: boolean) => {
      if (tickSymbol !== symbolRef.current || !Number.isFinite(price) || price <= 0) {
        onLivePriceTick?.(tickSymbol, price, isBullHint);
        return;
      }

      const activeTf = timeframeRef.current;
      const tfSec = TF_SEC[activeTf] ?? 900;
      const prec = activeAssetSpec.precision;
      const pipSize = activeAssetSpec.pipSize;
      const nextClose = Number(price.toFixed(prec));
      const prevBars = candlesRef.current;
      let nextIsBull = isBullHint ?? true;
      let curHigh = nextClose;
      let curLow = nextClose;
      let curOpen = nextClose;

      if (prevBars.length > 0) {
        const last = prevBars[prevBars.length - 1];
        const bucket = (Math.floor(Math.floor(Date.now() / 1000) / tfSec) * tfSec) as UTCTimestamp;
        const isNewBar = bucket > last.time;
        const updatedBar: TerminalCandle = isNewBar
          ? {
              time: bucket,
              open: last.close,
              high: Math.max(last.close, nextClose),
              low: Math.min(last.close, nextClose),
              close: nextClose,
              volume: 0,
            }
          : {
              ...last,
              high: Math.max(last.high, last.open, nextClose),
              low: Math.min(last.low, last.open, nextClose),
              close: nextClose,
            };

        if (isNewBar) {
          prevBars.push(updatedBar);
          const snapshot = prevBars.slice(-500);
          setCandles(snapshot);
          const closedStruct = analyzeChartStructure(snapshot, activeTf);
          setStructureOverlay(closedStruct);
        } else {
          prevBars[prevBars.length - 1] = updatedBar;
        }
        curHigh = updatedBar.high;
        curLow = updatedBar.low;
        curOpen = updatedBar.open;
        nextIsBull = updatedBar.close >= updatedBar.open;

        const cs = candleSeriesRef.current;
        if (cs) {
          try {
            cs.update({
              time: updatedBar.time,
              open: updatedBar.open,
              high: Math.max(updatedBar.high, updatedBar.open, updatedBar.close),
              low: Math.min(updatedBar.low, updatedBar.open, updatedBar.close),
              close: updatedBar.close,
            });
            cs.applyOptions({
              priceLineColor: nextIsBull ? '#10B981' : '#F43F5E',
            });
          } catch {
            // ignore transient reset race
          }
        }
      }

      livePriceRef.current = nextClose;
      isBullTickRef.current = nextIsBull;
      overlayRedrawRef.current?.();
      axisSyncRef.current?.(nextClose, nextIsBull);

      if (headerPriceRef.current) {
        const nextPriceStr = `$${nextClose.toFixed(prec)}`;
        const nextClr = nextIsBull ? '#059669' : '#E11D48';
        if (headerPriceRef.current.textContent !== nextPriceStr) headerPriceRef.current.textContent = nextPriceStr;
        if (headerPriceRef.current.style.color !== nextClr) headerPriceRef.current.style.color = nextClr;
      }
      if (headerRangeRef.current) {
        const rangeStr = `Range: ${Math.max(0, curHigh - curLow).toFixed(prec)} pts`;
        if (headerRangeRef.current.textContent !== rangeStr) headerRangeRef.current.textContent = rangeStr;
      }
      if (headerCandlePillRef.current) {
        const diff = nextClose - curOpen;
        const sign = diff >= 0 ? '+' : '';
        const pillStr = `Candle: ${sign}${diff.toFixed(prec)} pts`;
        const pillClr = diff >= 0 ? '#059669' : '#E11D48';
        if (headerCandlePillRef.current.textContent !== pillStr) {
          headerCandlePillRef.current.textContent = pillStr;
        }
        if (headerCandlePillRef.current.style.color !== pillClr) {
          headerCandlePillRef.current.style.color = pillClr;
        }
      }

      const nowMs = Date.now();
      if (nowMs - lastGaugeSyncAtRef.current >= 250) {
        lastGaugeSyncAtRef.current = nowMs;
        setLiveGaugePrice(nextClose);
        setIsLiveFeed(isMarketOpenForSymbol(tickSymbol));
      }

      onLivePriceTick?.(tickSymbol, nextClose, nextIsBull);
    },
    [activeAssetSpec.precision, onLivePriceTick]
  );

  const recentAnalysisCandles = useMemo(
    () => (candles.length > 500 ? candles.slice(-500) : candles),
    [candles]
  );

  const liveStructure = useMemo(
    () =>
      recentAnalysisCandles.length >= 14
        ? analyzeChartStructure(recentAnalysisCandles, timeframe) ?? structureOverlay
        : structureOverlay,
    [recentAnalysisCandles, timeframe, structureOverlay]
  );
  void liveStructure;

  // Instant zero-lag GoldBot Scalping Gauge (0-100) + 12-Indicator Paid Trend Signal (calls a side at 7 of 12)
  const goldBotSignal = useMemo(
    () =>
      computeGoldBotSignal({
        symbol,
        bars: recentAnalysisCandles,
        precision: activeAssetSpec.precision,
        struct: liveStructure,
        htfSummary,
        keySr: keySrZones,
        livePriceOverride: liveGaugePrice,
      }),
    [symbol, recentAnalysisCandles, activeAssetSpec.precision, liveStructure, htfSummary, keySrZones, liveGaugePrice, scanBump]
  );

  // Sync every AI Analysis update to the shared calculation store so Chart tab always agrees
  useEffect(() => {
    publishUnifiedSignal(`${symbol}:${timeframe}`, goldBotSignal);
  }, [symbol, timeframe, goldBotSignal]);

  useEffect(() => {
    setRadarItems((prev) =>
      prev.map((item) =>
        item.symbol === symbol
          ? {
              ...item,
              scoreCount: goldBotSignal.dominantCount,
              maxCount: 12,
              direction: goldBotSignal.actionable ? goldBotSignal.trendSide : 'WAIT',
              actionable: goldBotSignal.actionable,
            }
          : item
      )
    );
  }, [symbol, goldBotSignal.dominantCount, goldBotSignal.actionable, goldBotSignal.trendSide]);

  const vipSignal = useMemo(() => {
    const actionable = goldBotSignal.actionable;
    const direction = goldBotSignal.trendSide;
    const dominantCount = goldBotSignal.dominantCount;
    const winRatePct = goldBotSignal.confidencePct;
    return {
      actionable,
      direction,
      verdictLabel: goldBotSignal.signalBadge,
      isStrong: actionable && dominantCount >= 9,
      confluenceCount: dominantCount,
      confidencePct: goldBotSignal.confidencePct,
      smcTag: goldBotSignal.smcTag,
      entry: goldBotSignal.entry,
      entryZoneLow: goldBotSignal.entryZoneLow,
      entryZoneHigh: goldBotSignal.entryZoneHigh,
      sl: goldBotSignal.sl,
      slPoints: goldBotSignal.slPoints,
      tp1: goldBotSignal.tp1,
      tp2: goldBotSignal.tp2,
      tp3: goldBotSignal.tp3,
      rrText: goldBotSignal.rrText,
      winRatePct,
      reason: actionable
        ? `${dominantCount}/12 paid indicators aligned ${direction} (${goldBotSignal.smcTag}). Conviction ${goldBotSignal.confidencePct}%.`
        : `${goldBotSignal.buyCount}B / ${goldBotSignal.sellCount}S active — scanning ${goldBotSignal.smcTag} for 7/12 lock.`,
      riskNote:
        goldBotSignal.sl !== null
          ? `ATR-calibrated SL at ${goldBotSignal.sl.toFixed(activeAssetSpec.precision)}. TP1 2.5R · TP2 3.5R · TP3 4.5R.`
          : 'Waiting for 7 of 12 paid trend indicators to agree on BUY or SELL.',
      whySignals: goldBotSignal.indicators.map((ind) => ({
        id: ind.id,
        text: ind.label,
        passed: actionable ? ind.vote === direction : ind.vote !== 'NEUTRAL',
      })),
      thesisSource: 'local' as const,
      isGeminiVerified: false,
    };
  }, [goldBotSignal, activeAssetSpec.precision]);

  // Live signal bar countdown timer synced to timeframe
  const signalCountdownText = useMemo(() => {
    const step = TF_SEC[timeframe] ?? 60;
    const rem = Math.max(0, step - (nowSec % step));
    const hrs = Math.floor(rem / 3600);
    const mins = Math.floor((rem % 3600) / 60);
    const secs = rem % 60;
    if (hrs > 0) {
      return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }, [timeframe, nowSec]);

  // Live AI Signal Hit-Rate & Streak Tracker from today's executed AI trades
  const signalStats = useMemo(() => {
    const dayStart = new Date();
    dayStart.setHours(0, 0, 0, 0);
    const dayStartMs = dayStart.getTime();
    const todayClosed = demoHistory.filter((t) => t.closedAt >= dayStartMs);
    const aiClosed = todayClosed.filter((t) => t.note?.includes('TREDAURA'));
    const sourceTrades = aiClosed.length > 0 ? aiClosed : todayClosed;
    let wins = 0;
    let losses = 0;
    for (const tr of sourceTrades) {
      if (tr.pnl > 0.01) wins += 1;
      else if (tr.pnl < -0.01) losses += 1;
    }
    const decided = wins + losses;
    const hitRatePct = decided > 0 ? Math.round((wins / decided) * 100) : 0;

    // Current win/loss streak (sourceTrades is newest-first)
    let streak = 0;
    let streakKind: 'W' | 'L' | 'NONE' = 'NONE';
    for (const tr of sourceTrades) {
      if (Math.abs(tr.pnl) <= 0.01) continue;
      const isWin = tr.pnl > 0;
      if (streakKind === 'NONE') {
        streakKind = isWin ? 'W' : 'L';
        streak = 1;
      } else if ((streakKind === 'W' && isWin) || (streakKind === 'L' && !isWin)) {
        streak += 1;
      } else {
        break;
      }
    }
    const activeAiPositions = demoPositions.filter((p) => p.note?.includes('TREDAURA')).length;
    return {
      wins,
      losses,
      decided,
      hitRatePct,
      streak,
      streakKind,
      activeAiPositions,
    };
  }, [demoHistory, demoPositions]);

  const activeRiskCalc = useMemo(() => {
    const spec = DEMO_SYMBOL_SPECS[symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
    const refPrice =
      vipSignal.entry ??
      candles[candles.length - 1]?.close ??
      spec.defaultPrice;
    const calc = calcRiskBasedLotSize({
      equity: equityForRisk,
      riskPct,
      entryPrice: refPrice,
      slPrice: vipSignal.sl,
      contractSize: spec.contractSize,
      fallbackSlPct: 0.0025,
    });
    const targetRiskUsd = Number((Math.max(0, equityForRisk) * (riskPct / 100)).toFixed(2));
    const freeMargin = Math.max(0, demoMetrics.freeMargin);
    let safeLots = Math.max(0.01, Number(calc.lots.toFixed(2)));
    if (refPrice > 0 && freeMargin > 0) {
      const marginAtLots = calcRequiredMargin(symbol, safeLots, refPrice, LOCKED_DEMO_LEVERAGE);
      if (marginAtLots > freeMargin * 0.92) {
        const maxAffordable =
          (freeMargin * 0.92 * LOCKED_DEMO_LEVERAGE) / Math.max(1e-6, spec.contractSize * refPrice);
        safeLots = Math.max(0.01, Number((Math.floor(maxAffordable * 100) / 100).toFixed(2)));
      }
    }
    return {
      lots: safeLots,
      riskUsd: targetRiskUsd,
      slDistance: calc.slDistance,
    };
  }, [symbol, vipSignal.entry, vipSignal.sl, candles, equityForRisk, riskPct, demoMetrics.freeMargin]);

  const activeLotSize = activeRiskCalc.lots;
  const formattedLotLabel = activeLotSize.toFixed(2);

  const activeSymbolPositions = useMemo(
    () => demoPositions.filter((p) => p.symbol === symbol),
    [demoPositions, symbol]
  );
  const hasActivePosition = activeSymbolPositions.length > 0;
  const primaryActivePosition = activeSymbolPositions[0] ?? null;

  const isSignalLocked = false;
  aiAutoscaleLevelsRef.current = hasActivePosition && primaryActivePosition
    ? {
        actionable: true,
        entry: primaryActivePosition.entryPrice,
        sl: primaryActivePosition.sl ?? null,
        tp1: primaryActivePosition.tp ?? null,
        tp2: primaryActivePosition.tp2 ?? null,
        isLocked: false,
      }
    : {
        actionable: vipSignal.actionable,
        entry: vipSignal.entry,
        sl: vipSignal.sl,
        tp1: vipSignal.tp1,
        tp2: vipSignal.tp2,
        isLocked: isSignalLocked,
      };

  const updateAiPlan = useCallback((updater: (prev: AiPlanStorageState) => AiPlanStorageState) => {
    setAiPlan((prev) => {
      const next = updater(prev);
      saveAiPlanState(next);
      return next;
    });
  }, []);

  // Draw crisp price lines: ONLY active position lines when executed (no stale preview ENTRY line)
  useEffect(() => {
    const chart = chartApiRef.current;
    const series = candleSeriesRef.current;
    if (!chart || !series) return;
    const activeSig = activeSymbolPositions
      .slice(0, 6)
      .map((p) => `${p.id}:${p.side}:${p.entryPrice}:${p.sl ?? 'none'}:${p.tp ?? 'none'}:${p.tp2 ?? 'none'}:${p.tp3 ?? 'none'}`)
      .join('|');
    const sig = `${symbol}:${timeframe}:${hasActivePosition}:${activeSig}:${vipSignal.actionable}:${vipSignal.entry ?? 'wait'}:${vipSignal.sl ?? 'none'}:${vipSignal.tp1 ?? 'none'}:${vipSignal.tp2 ?? 'none'}:${vipSignal.tp3 ?? 'none'}:${isSignalLocked}`;
    if (lastPriceLineSigRef.current === sig) return;
    lastPriceLineSigRef.current = sig;

    let cancelled = false;
    let priceLineRaf: number | null = null;

    for (const line of priceLinesRef.current) {
      try {
        series.removePriceLine(line);
      } catch {
        // ignore
      }
    }
    priceLinesRef.current = [];

    if (hasActivePosition) {
      for (const pos of activeSymbolPositions.slice(0, 6)) {
        const entryClr = pos.side === 'BUY' ? '#10B981' : '#EF4444';
        try {
          priceLinesRef.current.push(
            series.createPriceLine({
              price: pos.entryPrice,
              color: entryClr,
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: false,
              title: `${pos.side} ${pos.lots.toFixed(2)}`,
            })
          );
          if (typeof pos.sl === 'number' && Number.isFinite(pos.sl)) {
            priceLinesRef.current.push(
              series.createPriceLine({
                price: pos.sl,
                color: '#E11D48',
                lineWidth: 1,
                lineStyle: LineStyle.Dashed,
                axisLabelVisible: false,
                title: 'SL',
              })
            );
          }
          if (typeof pos.tp === 'number' && Number.isFinite(pos.tp)) {
            priceLinesRef.current.push(
              series.createPriceLine({
                price: pos.tp,
                color: '#059669',
                lineWidth: 1,
                lineStyle: LineStyle.Dashed,
                axisLabelVisible: false,
                title: 'TP 1',
              })
            );
          }
          if (typeof pos.tp2 === 'number' && Number.isFinite(pos.tp2) && pos.tp2 !== pos.tp) {
            priceLinesRef.current.push(
              series.createPriceLine({
                price: pos.tp2,
                color: '#059669',
                lineWidth: 1,
                lineStyle: LineStyle.Dashed,
                axisLabelVisible: false,
                title: 'TP 2',
              })
            );
          }
          if (typeof pos.tp3 === 'number' && Number.isFinite(pos.tp3) && pos.tp3 !== pos.tp2) {
            priceLinesRef.current.push(
              series.createPriceLine({
                price: pos.tp3,
                color: '#10B981',
                lineWidth: 1,
                lineStyle: LineStyle.Dotted,
                axisLabelVisible: false,
                title: 'TP 3',
              })
            );
          }
        } catch {
          // ignore disposed series
        }
      }
      priceLineRaf = window.requestAnimationFrame(() => {
        priceLineRaf = null;
        if (cancelled || chartApiRef.current !== chart || candleSeriesRef.current !== series) return;
        overlayRedrawRef.current?.();
        axisSyncRef.current?.();
      });
      return () => {
        cancelled = true;
        if (priceLineRaf !== null) window.cancelAnimationFrame(priceLineRaf);
      };
    }

    if (!vipSignal.actionable || vipSignal.entry === null) {
      if (!manualPriceScaleRef.current && chartApiRef.current === chart) {
        try {
          chart.priceScale('right').applyOptions({
            autoScale: true,
            scaleMargins: { top: 0.20, bottom: 0.20 },
          });
        } catch {
          // ignore
        }
      }
      priceLineRaf = window.requestAnimationFrame(() => {
        priceLineRaf = null;
        if (cancelled || chartApiRef.current !== chart || candleSeriesRef.current !== series) return;
        overlayRedrawRef.current?.();
        axisSyncRef.current?.();
      });
      return () => {
        cancelled = true;
        if (priceLineRaf !== null) window.cancelAnimationFrame(priceLineRaf);
      };
    }

    const specs =
      isSignalLocked || vipSignal.sl === null || vipSignal.tp1 === null || vipSignal.tp2 === null
        ? [{ price: vipSignal.entry, color: '#2563EB', style: LineStyle.Solid, title: 'ENTRY' }]
        : [
            { price: vipSignal.entry, color: '#2563EB', style: LineStyle.Solid, title: 'ENTRY' },
            { price: vipSignal.sl, color: '#E11D48', style: LineStyle.Dashed, title: 'SL' },
            { price: vipSignal.tp1, color: '#059669', style: LineStyle.Dashed, title: 'TP 1' },
            { price: vipSignal.tp2, color: '#059669', style: LineStyle.Dashed, title: 'TP 2' },
            ...(vipSignal.tp3 !== null
              ? [{ price: vipSignal.tp3, color: '#10B981', style: LineStyle.Dotted, title: 'TP 3' }]
              : []),
          ];

    for (const sp of specs) {
      try {
        const line = series.createPriceLine({
          price: sp.price,
          color: sp.color,
          lineWidth: 1,
          lineStyle: sp.style,
          axisLabelVisible: false,
          title: sp.title,
        });
        priceLinesRef.current.push(line);
      } catch {
        // ignore disposed series
      }
    }
    if (
      !manualPriceScaleRef.current &&
      !isDraggingPriceAxisRef.current &&
      !isInteractingRef.current &&
      !isMouseDraggingRef.current &&
      chartApiRef.current === chart
    ) {
      const boundsSig = `${symbol}:${timeframe}:${vipSignal.actionable}:${vipSignal.direction}:${vipSignal.sl ?? 'none'}:${vipSignal.tp2 ?? 'none'}:${isSignalLocked}`;
      if (lastAutoscaleBoundsSigRef.current !== boundsSig) {
        lastAutoscaleBoundsSigRef.current = boundsSig;
        try {
          const cw = Math.floor(chartContainerRef.current?.clientWidth || 360);
          chart.priceScale('right').applyOptions({
            autoScale: false,
            minimumWidth: cw < 400 ? 74 : 86,
          });
          updateVisiblePriceScale();
        } catch {
          // ignore
        }
      }
    }
    priceLineRaf = window.requestAnimationFrame(() => {
      priceLineRaf = null;
      if (cancelled || chartApiRef.current !== chart || candleSeriesRef.current !== series) return;
      overlayRedrawRef.current?.();
      axisSyncRef.current?.();
    });
    return () => {
      cancelled = true;
      if (priceLineRaf !== null) window.cancelAnimationFrame(priceLineRaf);
    };
  }, [vipSignal, activeSymbolPositions, hasActivePosition, symbol, timeframe, isSignalLocked]);

  useEffect(() => {
    return () => {
      if (executeCooldownTimerRef.current !== null) window.clearTimeout(executeCooldownTimerRef.current);
      if (tradeToastTimerRef.current !== null) window.clearTimeout(tradeToastTimerRef.current);
    };
  }, []);

  const handleRunAnalysisNow = () => {
    setExecNotice(null);
    setAiError(null);
    setTradeToast(null);
    executeLockRef.current = false;
    setTradeConfirmBusy(false);
    lockedSetupRef.current = null;
    // Instantaneous zero-lag recalculation (<5ms) from live candles without any loading overlay
    const liveBars = candlesRef.current;
    if (liveBars.length >= 10) {
      const tailBars = liveBars.length > 500 ? liveBars.slice(-500) : liveBars;
      const instantStruct = analyzeChartStructure(tailBars, timeframe);
      const instantSr = computeKeySupportResistanceFromCandles(tailBars, tailBars, activeAssetSpec.precision);
      if (instantStruct) setStructureOverlay(instantStruct);
      if (instantSr) setKeySrZones(instantSr);
    }
    if (livePriceRef.current !== null) {
      setLiveGaugePrice(livePriceRef.current);
    }
    setScanBump((prev) => prev + 1);
    setAiStatus('connected');
    setIsAnalyzing(false);
    overlayRedrawRef.current?.();
    axisSyncRef.current?.();
    // Refresh live multi-timeframe candles silently in the background
    void loadCandlesAndAnalyze();
  };

  const handleSelectSymbol = (nextSymbol: SmcSymbol) => {
    setExecNotice(null);
    setAiError(null);
    setTradeToast(null);
    executeLockRef.current = false;
    setTradeConfirmBusy(false);
    lockedSetupRef.current = null;
    setSymbol(nextSymbol);
    const matchedAst = AI_SUITE_ASSETS.find((a) => a.symbol === nextSymbol);
    if (matchedAst) {
      onSelectTvSymbol?.(matchedAst.tvSymbol);
    }
    if (!aiPlan.isPro && aiPlan.scansUsedToday >= FREE_DAILY_AI_SCANS) {
      updateAiPlan((prev) => ({ ...prev, limitLocked: true }));
    }
  };

  const handleSelectTimeframe = (nextTf: SmcTimeframe) => {
    setExecNotice(null);
    setAiError(null);
    setTradeToast(null);
    executeLockRef.current = false;
    setTradeConfirmBusy(false);
    lockedSetupRef.current = null;
    setTimeframe(nextTf);
    if (!aiPlan.isPro && aiPlan.scansUsedToday >= FREE_DAILY_AI_SCANS) {
      updateAiPlan((prev) => ({ ...prev, limitLocked: true }));
    }
  };

  const handleExecuteAiTrade = useCallback(() => {
    if (executeLockRef.current) return;
    if (!marketStatus.isOpen) {
      setExecNotice(marketStatus.reopenMessage);
      return;
    }
    if (isSignalLocked) {
      setPricingModalOpen(true);
      return;
    }
    if (!vipSignal.actionable || vipSignal.direction === 'WAIT' || vipSignal.entry === null) {
      setExecNotice(
        goldBotSignal.lockStatusLabel ?? 'Waiting for 7 of 12 paid trend indicators to agree on BUY or SELL.'
      );
      return;
    }

    executeLockRef.current = true;
    setTradeConfirmBusy(true);
    setExecNotice(null);

    const side: 'BUY' | 'SELL' = vipSignal.direction;
    const latestClosePx = candlesRef.current[candlesRef.current.length - 1]?.close;
    const rawCurrentPrice =
      (typeof livePriceRef.current === 'number' && Number.isFinite(livePriceRef.current) && livePriceRef.current > 0
        ? livePriceRef.current
        : null) ??
      (typeof liveSymbolPrices?.[symbol] === 'number' &&
      Number.isFinite(liveSymbolPrices[symbol]) &&
      liveSymbolPrices[symbol] > 0
        ? liveSymbolPrices[symbol]
        : null) ??
      (typeof latestClosePx === 'number' && Number.isFinite(latestClosePx) && latestClosePx > 0
        ? latestClosePx
        : null) ??
      vipSignal.entry;
    const currentPrice = Number(rawCurrentPrice.toFixed(activeAssetSpec.precision));

    const delta = vipSignal.entry !== null ? currentPrice - vipSignal.entry : 0;
    const shiftSlNeeded =
      vipSignal.sl !== null &&
      (side === 'BUY' ? vipSignal.sl >= currentPrice : vipSignal.sl <= currentPrice);
    const execSl =
      vipSignal.sl !== null
        ? Number((shiftSlNeeded ? vipSignal.sl + delta : vipSignal.sl).toFixed(activeAssetSpec.precision))
        : undefined;
    const shiftTp1Needed =
      vipSignal.tp1 !== null &&
      (side === 'BUY' ? vipSignal.tp1 <= currentPrice : vipSignal.tp1 >= currentPrice);
    const execTp1 =
      vipSignal.tp1 !== null
        ? Number((shiftSlNeeded || shiftTp1Needed ? vipSignal.tp1 + delta : vipSignal.tp1).toFixed(activeAssetSpec.precision))
        : undefined;
    const shiftTp2Needed =
      vipSignal.tp2 !== null &&
      (side === 'BUY' ? vipSignal.tp2 <= currentPrice : vipSignal.tp2 >= currentPrice);
    const execTp2 =
      vipSignal.tp2 !== null
        ? Number((shiftSlNeeded || shiftTp2Needed ? vipSignal.tp2 + delta : vipSignal.tp2).toFixed(activeAssetSpec.precision))
        : undefined;
    const shiftTp3Needed =
      vipSignal.tp3 !== null &&
      (side === 'BUY' ? vipSignal.tp3 <= currentPrice : vipSignal.tp3 >= currentPrice);
    const execTp3 =
      vipSignal.tp3 !== null
        ? Number((shiftSlNeeded || shiftTp3Needed ? vipSignal.tp3 + delta : vipSignal.tp3).toFixed(activeAssetSpec.precision))
        : undefined;

    const err = onExecuteDemoOrder(symbol, side, activeLotSize, {
      executionPrice: currentPrice,
      tp: execTp1,
      tp2: execTp2,
      tp3: execTp3,
      sl: execSl,
      autoBreakeven: true,
      partialAtTp1: true,
      trailingMode: 'atr',
      note: `TREDAURA AI ARENA (${vipSignal.confidencePct}% · ${vipSignal.confluenceCount}/12 · ${riskPct}% Risk)`,
    });
    if (err) {
      executeLockRef.current = false;
      setTradeConfirmBusy(false);
      setExecNotice(err);
      return;
    }

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(35);
      }
    } catch {
      // ignore haptic failure
    }

    const execPx = currentPrice.toFixed(activeAssetSpec.precision);
    setTradeToast(
      `${side} ${formattedLotLabel} Lot ${activeAssetSpec.label.split('·')[0].trim()} @ ${execPx} · SL & TP1-3 Plotted`
    );

    if (executeCooldownTimerRef.current !== null) window.clearTimeout(executeCooldownTimerRef.current);
    executeCooldownTimerRef.current = window.setTimeout(() => {
      executeCooldownTimerRef.current = null;
      executeLockRef.current = false;
      setTradeConfirmBusy(false);
    }, 1500);

    if (tradeToastTimerRef.current !== null) window.clearTimeout(tradeToastTimerRef.current);
    tradeToastTimerRef.current = window.setTimeout(() => {
      tradeToastTimerRef.current = null;
      setTradeToast(null);
    }, 3400);
  }, [
    marketStatus.isOpen,
    marketStatus.reopenMessage,
    isSignalLocked,
    vipSignal,
    symbol,
    liveSymbolPrices,
    activeLotSize,
    formattedLotLabel,
    riskPct,
    onExecuteDemoOrder,
    activeAssetSpec.precision,
    activeAssetSpec.label,
  ]);

  const handleSpeakBriefing = () => {
    const px = (livePriceRef.current ?? candles[candles.length - 1]?.close)?.toFixed(activeAssetSpec.precision) ?? '--';
    const text =
      vipSignal.actionable && vipSignal.direction !== 'WAIT'
        ? `TREDAURA Scalping Signal on ${activeAssetSpec.label} ${timeframe} is ${goldBotSignal.scalpStatus} at ${goldBotSignal.scalpScore}. Trend Signal calls ${vipSignal.direction} with ${vipSignal.confluenceCount} of 12 paid indicators aligned at ${px}.`
        : `TREDAURA Scalping Signal on ${activeAssetSpec.label} ${timeframe} is ${goldBotSignal.scalpStatus} at ${goldBotSignal.scalpScore}. Trend Signal has ${goldBotSignal.buyCount} Buy and ${goldBotSignal.sellCount} Sell, calling a side at 7 of 12.`;
    speakBriefingText(text, 'en');
  };

  const lastCandle = candles[candles.length - 1];
  const latestClose = livePriceRef.current ?? lastCandle?.close ?? null;
  const isBullBar = livePriceRef.current !== null ? isBullTickRef.current : lastCandle ? lastCandle.close >= lastCandle.open : true;
  const spreadPips = (() => {
    const spSpec = DEMO_SYMBOL_SPECS[symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
    return spSpec.spread.toFixed(activeAssetSpec.precision);
  })();
  const anyServerAiReady = Boolean(aiServerStatus?.geminiConfigured || aiServerStatus?.groqConfigured);
  const hindiForecastSpot =
    liveGaugePrice ??
    liveSymbolPrices?.[symbol] ??
    candles[candles.length - 1]?.close ??
    null;

  const hindiIndicatorForecast = useMemo(() => {
    const spotFallback = hindiForecastSpot ?? 0;
    const derivedSide: 'BUY' | 'SELL' =
      goldBotSignal.trendSide === 'SELL' ? 'SELL' : 'BUY';
    const entryVal =
      goldBotSignal.entry !== null && Number.isFinite(goldBotSignal.entry) && goldBotSignal.entry > 0
        ? goldBotSignal.entry
        : spotFallback;
    const atrVal =
      aiAnalysis?.atr14 && aiAnalysis.atr14 > 0
        ? aiAnalysis.atr14
        : Math.max(Math.pow(10, -activeAssetSpec.precision) * 4, spotFallback * 0.0018);
    const slVal =
      goldBotSignal.sl !== null && Number.isFinite(goldBotSignal.sl) && goldBotSignal.sl > 0
        ? goldBotSignal.sl
        : derivedSide === 'BUY'
          ? Math.max(0.0001, entryVal - atrVal * 1.4)
          : entryVal + atrVal * 1.4;
    const tp1Val =
      goldBotSignal.tp1 !== null && Number.isFinite(goldBotSignal.tp1) && goldBotSignal.tp1 > 0
        ? goldBotSignal.tp1
        : derivedSide === 'BUY'
          ? entryVal + atrVal * 2.0
          : Math.max(0.0001, entryVal - atrVal * 2.0);
    const tf1h = htfSummary?.tf1hBias ?? 'NEUTRAL';
    const tf4h = htfSummary?.tf4hBias ?? htfSummary?.tf1hBias ?? 'NEUTRAL';
    const isClosed = !marketStatus.isOpen;

    const xRay = runCandleXrayEngine({
      symbol,
      precision: activeAssetSpec.precision,
      candles15m: candles,
      liveSpot: hindiForecastSpot,
      tradeSide: derivedSide,
      sniperEntry: entryVal,
      sl: slVal,
      tp1: tp1Val,
      atr: atrVal,
      newsAlert: false,
      isChoppy: !goldBotSignal.actionable && goldBotSignal.dominantCount < 5,
      masterCanExecute: goldBotSignal.actionable,
    });

    return buildHindiIndicatorForecast({
      xRay,
      precision: activeAssetSpec.precision,
      liveSpot: hindiForecastSpot,
      tradeSide: derivedSide,
      masterAction: goldBotSignal.actionable ? derivedSide : 'WAIT',
      sniperEntry: entryVal,
      sl: slVal,
      tp1: tp1Val,
      tf1h,
      tf4h,
      support: goldBotSignal.keySupport ?? keySrZones?.support ?? null,
      resistance: goldBotSignal.keyResistance ?? keySrZones?.resistance ?? null,
      isWeekendClosed: isClosed,
    });
  }, [
    symbol,
    activeAssetSpec.precision,
    candles,
    hindiForecastSpot,
    goldBotSignal.trendSide,
    goldBotSignal.entry,
    goldBotSignal.sl,
    goldBotSignal.tp1,
    goldBotSignal.actionable,
    goldBotSignal.dominantCount,
    goldBotSignal.keySupport,
    goldBotSignal.keyResistance,
    aiAnalysis?.atr14,
    htfSummary?.tf1hBias,
    htfSummary?.tf4hBias,
    keySrZones?.support,
    keySrZones?.resistance,
    marketStatus.isOpen,
  ]);

  return (
    <div className="h-full w-full max-w-full flex-1 min-h-0 flex flex-col justify-between gap-0.5 sm:gap-1 bg-[var(--vp-canvas)] text-[var(--vp-text)] overflow-y-auto overflow-x-clip no-scrollbar">
      {/* 1. Compact Responsive Toolbar: Pair + Price + Status + Settings + Voice + Scan */}
      <div className="w-full max-w-full rounded-2xl border border-slate-200 dark:border-[#334155] bg-white dark:bg-[#1E293B] px-2 sm:px-3 py-1 sm:py-1.5 shrink-0 shadow-[var(--vp-card-shadow)] space-y-0.5 sm:space-y-1">
        <div className="flex items-center justify-between gap-1.5 sm:gap-3 min-w-0 w-full">
          <div className="flex items-center gap-1 sm:gap-2.5 min-w-0 overflow-x-auto no-scrollbar pr-0.5">
            <button
              type="button"
              aria-label="AI Analysis trading pair"
              onClick={() => setMarketPickerOpen(true)}
              className="inline-flex items-center gap-1 shrink-0 rounded-xl bg-slate-100 dark:bg-[#0F172A] hover:bg-slate-200/80 dark:hover:bg-slate-800 px-1.5 sm:px-2.5 py-0.5 sm:py-1 text-[11.5px] sm:text-sm font-medium text-slate-900 dark:text-slate-100 cursor-pointer transition-colors whitespace-nowrap"
            >
              <span className={`h-2 w-2 rounded-full shrink-0 ${marketStatus.isOpen ? 'bg-[#059669]' : 'bg-slate-400'}`} />
              <span>{activeAssetSpec.label.split('·')[0].trim()}</span>
              <ChevronDown className="h-3 sm:h-3.5 w-3 sm:w-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
            </button>

            <span
              ref={headerPriceRef}
              className="font-mono-tabular text-[11.5px] sm:text-sm font-medium whitespace-nowrap shrink-0 px-0.5 sm:px-1.5 py-0.5"
              style={{ color: isBullBar ? '#059669' : '#E11D48' }}
            >
              ${latestClose !== null ? latestClose.toFixed(activeAssetSpec.precision) : '--.--'}
            </span>

            {!marketStatus.isOpen && (
              <span
                aria-label="Market status"
                title={marketStatus.badgeTooltip}
                className="inline-flex items-center gap-1 rounded-full px-1.5 sm:px-2.5 py-0.5 text-[9.5px] sm:text-[11px] font-medium whitespace-nowrap shrink-0 bg-slate-100 dark:bg-[#0F172A] text-slate-600 dark:text-slate-300"
              >
                <span className="h-1.5 w-1.5 rounded-full shrink-0 bg-slate-400" />
                <span>{marketStatus.badgeShortText}</span>
              </span>
            )}

            <span
              ref={headerRangeRef}
              className="hidden lg:inline-block px-1 text-[10.5px] font-mono-tabular font-normal text-slate-500 dark:text-slate-400 whitespace-nowrap"
            >
              Range: {lastCandle ? Math.max(0, lastCandle.high - lastCandle.low).toFixed(activeAssetSpec.precision) : '0.00'} pts
            </span>

            <span
              ref={headerCandlePillRef}
              className="hidden sm:inline-flex items-center gap-1 rounded-lg border border-slate-200/80 dark:border-[#334155] bg-slate-100 dark:bg-[#0F172A] px-1.5 py-0.5 font-mono-tabular text-[10px] font-medium whitespace-nowrap shrink-0"
              style={{ color: !lastCandle || lastCandle.close >= lastCandle.open ? '#059669' : '#E11D48' }}
            >
              {(() => {
                if (!lastCandle) return `Candle: +${(0).toFixed(activeAssetSpec.precision)} pts`;
                const d = lastCandle.close - lastCandle.open;
                const s = d >= 0 ? '+' : '';
                return `Candle: ${s}${d.toFixed(activeAssetSpec.precision)} pts`;
              })()}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setEngineSettingsOpen(true)}
              title="AI Engine Settings (Gemini / Groq Desk)"
              aria-label="AI Engine Settings"
              className="relative inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 dark:bg-[#0F172A] hover:bg-slate-200/80 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
            >
              <Settings className="h-3.5 w-3.5 shrink-0" />
              {anyServerAiReady && aiEnginePrefs.liveCommentary && (
                <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-emerald-500" />
              )}
            </button>

            <button
              type="button"
              onClick={handleSpeakBriefing}
              title="Voice AI Signal Briefing"
              aria-label="Voice AI Signal Briefing"
              className="inline-flex h-7 items-center justify-center gap-1 rounded-lg bg-slate-100 dark:bg-[#0F172A] hover:bg-slate-200/80 dark:hover:bg-slate-800 px-1.5 sm:px-2 text-[10.5px] sm:text-[11px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Volume2 className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden min-[430px]:inline">Voice</span>
            </button>

            <button
              type="button"
              onClick={handleRunAnalysisNow}
              className="inline-flex h-7 sm:h-8 items-center justify-center gap-1 rounded-lg bg-[#059669] hover:brightness-105 active:scale-95 px-2 sm:px-3 text-[11px] sm:text-xs font-medium text-white cursor-pointer whitespace-nowrap shrink-0 shadow-sm transition-transform duration-100"
            >
              <Sparkles className="h-3 sm:h-3.5 w-3 sm:w-3.5 text-white shrink-0" />
              <span>Scan</span>
            </button>
          </div>
        </div>

        {/* Compact Multi-Pair Live Radar Strip (1-Tap Switching to 6/7 or 7/7 Setups) */}
        <div
          aria-label="Multi-Pair Live Confluence Radar"
          className="grid grid-cols-4 gap-1"
        >
          {radarItems.map((item) => {
            const isSelected = symbol === item.symbol;
            const isHotBuy = item.actionable && item.direction === 'BUY';
            const isHotSell = item.actionable && item.direction === 'SELL';
            return (
              <button
                key={item.symbol}
                type="button"
                onClick={() => handleSelectSymbol(item.symbol)}
                className={`flex items-center justify-between gap-1 rounded-lg border px-1.5 py-[2px] sm:py-1 text-[10px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                  isHotBuy
                    ? 'border-emerald-500/70 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : isHotSell
                      ? 'border-rose-500/70 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                      : isSelected
                        ? 'border-blue-500/60 bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-[#334155] bg-slate-50 dark:bg-[#0F172A] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span className="truncate">{item.label.replace('/USD', '')}</span>
                <span className="font-mono-tabular font-semibold shrink-0">
                  {item.scoreCount}/{item.maxCount}
                </span>
              </button>
            );
          })}
        </div>

        {/* Full-Width Timeframes Row (1M - 1D) */}
        <div
          role="group"
          aria-label="AI Analysis timeframe selector"
          className="grid grid-cols-6 gap-1 bg-slate-100 dark:bg-[#0F172A] rounded-xl p-0.5 sm:p-1"
        >
          {AI_TIMEFRAMES.map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => handleSelectTimeframe(tf)}
              className={`rounded-lg py-0.5 sm:py-1 text-[10.5px] sm:text-[11px] font-medium cursor-pointer uppercase whitespace-nowrap text-center transition-colors ${
                timeframe === tf
                  ? 'bg-slate-900 dark:bg-[#2563EB] text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tf}
            </button>
          ))}
        </div>
      </div>

      {/* 2. Unified Pro SMC Candlestick Chart Stage */}
      <div className="relative w-full max-w-full flex-1 min-h-[160px] sm:min-h-[240px] rounded-2xl border border-slate-200 dark:border-[#334155] bg-white dark:bg-[#060911] overflow-clip shadow-[var(--vp-card-shadow)]">
        <ProSmcTerminal
          compactMode={true}
          externalSymbol={symbol}
          externalTvSymbol={activeAssetSpec.tvSymbol}
          externalTimeframe={timeframe}
          themeMode={themeMode}
          demoPositions={demoPositions}
          simMode={simMode}
          liveSymbolPrices={liveSymbolPrices}
          onExecuteDemoOrder={onExecuteDemoOrder}
          onPlaceLimitOrder={onPlaceLimitOrder}
          onCloseDemoPosition={onCloseDemoPosition}
          onPartialCloseDemoPosition={onPartialCloseDemoPosition}
          onUpdateDemoPositionTpSl={onUpdateDemoPositionTpSl}
          onChangeDemoDefaultLot={onChangeDemoDefaultLot}
          onLivePriceTick={handleTerminalLiveTick}
        />

        {/* Crisp Green Confirmation Toast when ENTRY or EXECUTE AI TRADE is tapped */}
        {tradeToast && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 z-[35] inline-flex max-w-[92%] items-center gap-1.5 rounded-full border border-emerald-400/60 bg-[#10B981] px-3 py-1.5 text-[10.5px] sm:text-xs font-medium text-white shadow-xl whitespace-nowrap"
          >
            <Check className="h-3.5 w-3.5 shrink-0 text-white" />
            <span className="truncate">{tradeToast}</span>
          </div>
        )}
      </div>

      {/* 3. High-Conviction AI Signal Arena Card (White #FFFFFF Surface) */}
      <section
        aria-label="AI Signal Arena"
        className="shrink-0 rounded-2xl border border-slate-200 bg-white px-2.5 sm:px-3.5 py-2 shadow-[var(--vp-card-shadow)] space-y-2"
      >
        {/* Single Integrated Sniper Card Header (No Separate Floating Strip) */}
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
            <span
              className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10.5px] sm:text-xs font-bold tracking-tight whitespace-nowrap shrink-0 text-white ${
                vipSignal.actionable
                  ? vipSignal.direction === 'BUY'
                    ? 'bg-[#059669]'
                    : 'bg-[#E11D48]'
                  : 'bg-slate-700'
              }`}
            >
              {vipSignal.actionable
                ? vipSignal.direction === 'BUY'
                  ? 'STRONG BUY ▲'
                  : 'STRONG SELL ▼'
                : goldBotSignal.lockStatusLabel ?? 'WAIT · SCANNING'}
            </span>
            <span className="text-[10.5px] font-medium text-slate-600 truncate">
              {vipSignal.smcTag}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="inline-flex items-center gap-1 font-mono-tabular text-[10px] font-semibold text-slate-600 whitespace-nowrap">
              <Clock className="h-3 w-3 text-slate-400 shrink-0" />
              <span>{signalCountdownText}</span>
            </span>
            <span
              className={`inline-flex items-center rounded-md px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold whitespace-nowrap ${
                vipSignal.confidencePct >= 75
                  ? 'bg-emerald-50 text-[#059669]'
                  : vipSignal.confidencePct >= 60
                    ? 'bg-amber-50 text-amber-700'
                    : 'bg-slate-100 text-slate-700'
              }`}
            >
              {vipSignal.confidencePct}%
            </span>
          </div>
        </div>

        <GoldBotSignalPanel
          signal={goldBotSignal}
          precision={activeAssetSpec.precision}
          isDark={false}
        />

        {/* Institutional Execution Levels: Full-Width Entry Zone on Mobile (No Truncation) + SL / TP1 / TP2 / TP3 */}
        <div className="flex flex-col sm:grid sm:grid-cols-5 items-stretch rounded-xl border border-slate-200 bg-slate-50/80 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 font-mono-tabular overflow-hidden">
          <div className="flex flex-row sm:flex-col items-center sm:items-start justify-between gap-2 px-2.5 sm:px-2 py-1.5 sm:py-1">
            <span className="flex items-center gap-1 text-[9px] font-semibold uppercase text-slate-500 whitespace-nowrap shrink-0">
              <span className="h-1.5 w-1.5 rounded-full bg-[#2563EB] shrink-0" />
              Entry Zone
            </span>
            <span className="text-[11px] font-mono leading-tight font-bold text-slate-900 whitespace-nowrap">
              {vipSignal.entryZoneLow !== null && vipSignal.entryZoneHigh !== null
                ? `${vipSignal.entryZoneLow.toFixed(activeAssetSpec.precision)}–${vipSignal.entryZoneHigh.toFixed(activeAssetSpec.precision)}`
                : '--.--'}
            </span>
          </div>

          <div className="relative sm:col-span-4 grid grid-cols-2 sm:grid-cols-4 items-stretch divide-y sm:divide-y-0 divide-x divide-slate-200/80">
            <div className="flex flex-row sm:flex-col items-center sm:items-start justify-between gap-1 px-2.5 sm:px-2 py-1.5 sm:py-1 min-w-0">
              <span className="flex items-center gap-1 text-[8.5px] sm:text-[9px] font-semibold uppercase text-slate-500 whitespace-nowrap">
                <span className="h-1.5 w-1.5 rounded-full bg-[#E11D48] shrink-0" />
                SL {vipSignal.slPoints !== null ? `(-${vipSignal.slPoints})` : ''}
              </span>
              <span
                className={`block text-[11px] font-mono leading-tight font-semibold text-[#E11D48] whitespace-nowrap ${
                  isSignalLocked && vipSignal.actionable ? 'blur-[6px] select-none opacity-45' : ''
                }`}
              >
                {vipSignal.sl !== null
                  ? vipSignal.sl.toFixed(activeAssetSpec.precision)
                  : '--.--'}
              </span>
            </div>

            <div className="flex flex-row sm:flex-col items-center sm:items-start justify-between gap-1 px-2.5 sm:px-2 py-1.5 sm:py-1 min-w-0">
              <span className="flex items-center gap-1 text-[8.5px] sm:text-[9px] font-semibold uppercase text-slate-500 whitespace-nowrap">
                <span className="h-1.5 w-1.5 rounded-full bg-[#059669] shrink-0" />
                TP1 (2.5R)
              </span>
              <span
                className={`block text-[11px] font-mono leading-tight font-semibold text-[#059669] whitespace-nowrap ${
                  isSignalLocked && vipSignal.actionable ? 'blur-[6px] select-none opacity-45' : ''
                }`}
              >
                {vipSignal.tp1 !== null
                  ? vipSignal.tp1.toFixed(activeAssetSpec.precision)
                  : '--.--'}
              </span>
            </div>

            <div className="flex flex-row sm:flex-col items-center sm:items-start justify-between gap-1 px-2.5 sm:px-2 py-1.5 sm:py-1 min-w-0">
              <span className="flex items-center gap-1 text-[8.5px] sm:text-[9px] font-semibold uppercase text-slate-500 whitespace-nowrap">
                <span className="h-1.5 w-1.5 rounded-full bg-[#059669] shrink-0" />
                TP2 (3.5R)
              </span>
              <span
                className={`block text-[11px] font-mono leading-tight font-semibold text-[#059669] whitespace-nowrap ${
                  isSignalLocked && vipSignal.actionable ? 'blur-[6px] select-none opacity-45' : ''
                }`}
              >
                {vipSignal.tp2 !== null
                  ? vipSignal.tp2.toFixed(activeAssetSpec.precision)
                  : '--.--'}
              </span>
            </div>

            <div className="flex flex-row sm:flex-col items-center sm:items-start justify-between gap-1 px-2.5 sm:px-2 py-1.5 sm:py-1 min-w-0">
              <span className="flex items-center gap-1 text-[8.5px] sm:text-[9px] font-semibold uppercase text-slate-500 whitespace-nowrap">
                <span className="h-1.5 w-1.5 rounded-full bg-[#10B981] shrink-0" />
                TP3 (4.5R)
              </span>
              <span
                className={`block text-[11px] font-mono leading-tight font-semibold text-[#059669] whitespace-nowrap ${
                  isSignalLocked && vipSignal.actionable ? 'blur-[6px] select-none opacity-45' : ''
                }`}
              >
                {vipSignal.tp3 !== null
                  ? vipSignal.tp3.toFixed(activeAssetSpec.precision)
                  : '--.--'}
              </span>
            </div>

            {isSignalLocked && vipSignal.actionable && (
              <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/85 backdrop-blur-md px-2">
                <button
                  type="button"
                  onClick={() => setPricingModalOpen(true)}
                  className="inline-flex max-w-full items-center justify-center gap-1 rounded-full bg-slate-900 hover:bg-slate-800 px-3 py-1 text-[10.5px] font-medium text-white shadow-sm cursor-pointer text-center leading-tight"
                >
                  <span>Start 7-Day Free Trial (then ₹149/mo)</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Live AI Hit-Rate & Streak Tracker + Auto-Risk + 1-Tap Instant Execute */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
          <div className="flex items-center justify-between sm:justify-start gap-1.5 flex-wrap">
            <div
              role="group"
              aria-label="Auto-Risk Percentage"
              className="inline-flex shrink-0 items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[9.5px] sm:text-[10px] font-medium"
            >
              <span className="px-1.5 text-slate-500 whitespace-nowrap">Risk</span>
              {([1, 2] as const).map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setRiskPct(pct)}
                  className={`rounded-md px-1.5 py-0.5 font-mono-tabular cursor-pointer transition-colors whitespace-nowrap ${
                    riskPct === pct
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {pct}%
                </button>
              ))}
            </div>

            <span className="font-mono-tabular text-[9.5px] sm:text-[10px] font-semibold text-slate-700 whitespace-nowrap shrink-0">
              {formattedLotLabel} Lot · ${activeRiskCalc.riskUsd.toFixed(2)} Risk
            </span>

            <div
              aria-label="Today AI Signal Hit-Rate & Streak"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono-tabular text-[9.5px] sm:text-[10px] text-slate-700 whitespace-nowrap"
            >
              <Flame
                className={`h-3 w-3 shrink-0 ${
                  signalStats.streakKind === 'W'
                    ? 'text-[#059669]'
                    : signalStats.streakKind === 'L'
                      ? 'text-[#E11D48]'
                      : 'text-slate-400'
                }`}
              />
              <span>
                Today: <strong className="text-[#059669]">{signalStats.wins}W</strong> /{' '}
                <strong className="text-[#E11D48]">{signalStats.losses}L</strong> ·{' '}
                <strong className="text-slate-900">{signalStats.hitRatePct}%</strong>
              </span>
              {signalStats.streak > 0 && (
                <span
                  className={`rounded px-1 font-semibold ${
                    signalStats.streakKind === 'W'
                      ? 'bg-emerald-50 text-[#059669]'
                      : 'bg-rose-50 text-[#E11D48]'
                  }`}
                >
                  {signalStats.streak}
                  {signalStats.streakKind}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:justify-end">
            {(execNotice || aiError) && (
              <p className="text-[10.5px] font-medium text-[#E11D48] truncate min-w-0 flex-1">
                {execNotice ?? aiError}
              </p>
            )}

            <button
              type="button"
              onClick={handleExecuteAiTrade}
              disabled={!marketStatus.isOpen || (!isSignalLocked && !vipSignal.actionable) || tradeConfirmBusy}
              title={!marketStatus.isOpen ? marketStatus.reopenMessage : undefined}
              className="inline-flex w-full sm:w-auto h-8 items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-white cursor-pointer disabled:cursor-not-allowed disabled:opacity-75 whitespace-nowrap shrink-0 transition-all duration-100 hover:brightness-105 active:scale-98 shadow-sm"
              style={{
                backgroundColor: !marketStatus.isOpen
                  ? '#64748B'
                  : isSignalLocked
                    ? '#0F172A'
                    : !vipSignal.actionable
                      ? '#475569'
                      : tradeConfirmBusy
                        ? '#059669'
                        : vipSignal.direction === 'BUY'
                          ? '#059669'
                          : '#E11D48',
              }}
            >
              {!marketStatus.isOpen ? (
                <span className="font-medium">{marketStatus.reopenMessage}</span>
              ) : isSignalLocked ? (
                <>
                  <Lock className="h-3.5 w-3.5 text-white" />
                  <span>Unlock Pro to Execute</span>
                </>
              ) : !vipSignal.actionable ? (
                <>
                  <Lock className="h-3.5 w-3.5 text-white shrink-0" />
                  <span className="font-medium truncate max-w-full">
                    {goldBotSignal.executeButtonLabel ?? `WAIT FOR 7/12 CONFLUENCE (${vipSignal.confluenceCount}/12)`}
                  </span>
                </>
              ) : tradeConfirmBusy ? (
                <>
                  <Check className="h-3.5 w-3.5 text-white" />
                  <span>Executed · SL &amp; TP1–3 Plotted</span>
                </>
              ) : (
                <>
                  <Zap className="h-3.5 w-3.5 text-white" />
                  <span>1-Tap Instant Execute · {vipSignal.direction} ({formattedLotLabel})</span>
                </>
              )}
            </button>
          </div>
        </div>
      </section>

      {/* 4. Complete Indicator Forecast in Everyday Spoken Hindi */}
      <HindiIndicatorForecastPanel
        forecast={hindiIndicatorForecast}
        symbolLabel={activeAssetSpec.label.split('·')[0].trim()}
      />

      {/* AI Engine Settings Modal (Server-Safe Configuration, Light & Dark Mode) */}
      {engineSettingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="AI Engine Settings"
          className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-900/60 backdrop-blur-[2px] p-3.5"
          onClick={() => setEngineSettingsOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-[#334155] bg-white dark:bg-[#1E293B] p-4 sm:p-5 text-slate-900 dark:text-slate-100 shadow-2xl space-y-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-[#334155] bg-slate-100 dark:bg-[#0F172A] px-2.5 py-0.5 text-[10px] font-medium text-slate-700 dark:text-slate-200">
                  <Sparkles className="h-3 w-3 text-[#2563EB] dark:text-blue-400" />
                  <span>AI ENGINE PREFERENCES</span>
                </div>
                <h2 className="mt-1.5 text-base font-medium tracking-tight text-slate-900 dark:text-slate-100">
                  Institutional Desk Settings
                </h2>
                <p className="text-[11px] font-normal text-slate-600 dark:text-slate-400">
                  Customize live commentary routing, thesis focus, and default trade sizing.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEngineSettingsOpen(false)}
                aria-label="Close AI Engine Settings"
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 dark:border-[#334155] bg-slate-50 dark:bg-[#0F172A] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              {/* Live Commentary Toggle */}
              <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-[#334155] bg-slate-50 dark:bg-[#0F172A] px-3 py-2.5">
                <div>
                  <p className="text-xs font-medium text-slate-900 dark:text-slate-100">Live AI Market Commentary</p>
                  <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                    Enrich the 2-line AI Market Thesis using server desk models
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    updateAiEnginePrefs((prev) => ({
                      ...prev,
                      liveCommentary: !prev.liveCommentary,
                    }))
                  }
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                    aiEnginePrefs.liveCommentary
                      ? 'bg-[#059669] text-white'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {aiEnginePrefs.liveCommentary ? 'Enabled' : 'Local Only'}
                </button>
              </div>

              {/* Preferred Server AI Provider */}
              <div className="rounded-xl border border-slate-200 dark:border-[#334155] bg-slate-50 dark:bg-[#0F172A] px-3 py-2.5 space-y-1.5">
                <p className="text-xs font-medium text-slate-900 dark:text-slate-100">Preferred AI Provider</p>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'auto', label: 'Auto' },
                      { id: 'gemini', label: 'Gemini' },
                      { id: 'groq', label: 'Groq' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        updateAiEnginePrefs((prev) => ({
                          ...prev,
                          preferredProvider: opt.id,
                        }))
                      }
                      className={`rounded-lg py-1.5 text-[11px] font-medium cursor-pointer transition-colors ${
                        aiEnginePrefs.preferredProvider === opt.id
                          ? 'bg-slate-900 dark:bg-[#2563EB] text-white'
                          : 'border border-slate-200 dark:border-[#334155] bg-white dark:bg-[#1E293B] text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Commentary Style & Risk */}
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-slate-200 dark:border-[#334155] bg-slate-50 dark:bg-[#0F172A] px-3 py-2 space-y-1.5">
                  <p className="text-[11px] font-medium text-slate-900 dark:text-slate-100">Thesis Focus</p>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        { id: 'balanced', label: 'Balanced' },
                        { id: 'flow', label: 'Order Flow' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          updateAiEnginePrefs((prev) => ({
                            ...prev,
                            focus: opt.id,
                          }))
                        }
                        className={`rounded-md py-1 text-[10px] font-medium cursor-pointer ${
                          aiEnginePrefs.focus === opt.id
                            ? 'bg-slate-900 dark:bg-[#2563EB] text-white'
                            : 'bg-white dark:bg-[#1E293B] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-[#334155] bg-slate-50 dark:bg-[#0F172A] px-3 py-2 space-y-1.5">
                  <p className="text-[11px] font-medium text-slate-900 dark:text-slate-100">Default Risk %</p>
                  <div className="grid grid-cols-2 gap-1">
                    {([1, 2] as const).map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => {
                          setRiskPct(pct);
                          updateAiEnginePrefs((prev) => ({
                            ...prev,
                            defaultRiskPct: pct,
                          }));
                        }}
                        className={`rounded-md py-1 font-mono-tabular text-[10.5px] font-medium cursor-pointer ${
                          riskPct === pct
                            ? 'bg-slate-900 dark:bg-[#2563EB] text-white'
                            : 'bg-white dark:bg-[#1E293B] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Server Secrets Availability (Read-Only) */}
              <div className="rounded-xl border border-slate-200 dark:border-[#334155] bg-slate-50 dark:bg-[#0F172A] px-3 py-2.5 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-slate-800 dark:text-slate-200">Gemini Server Secret</span>
                  <span
                    className={`font-medium ${
                      aiServerStatus?.geminiConfigured
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {aiServerStatus?.geminiConfigured ? 'Connected' : 'Set GEMINI_API_KEY'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-slate-800 dark:text-slate-200">Groq Server Secret</span>
                  <span
                    className={`font-medium ${
                      aiServerStatus?.groqConfigured
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {aiServerStatus?.groqConfigured ? 'Connected' : 'Optional GROQ_API_KEY'}
                  </span>
                </div>
                <p className="text-[10px] leading-snug text-slate-500 dark:text-slate-400">
                  Manage server secrets in AI Studio under <strong className="font-medium">Settings &gt; Secrets</strong>. Local institutional quant analysis always stays active instantaneously.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setEngineSettingsOpen(false);
                handleRunAnalysisNow();
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#2563EB] hover:brightness-105 px-4 py-2 text-xs font-medium text-white cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Apply &amp; Refresh Commentary</span>
            </button>
          </div>
        </div>
      )}

      {/* Light & Dark Mode Free vs Pro Pricing Popup */}
      {pricingModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="TREDAURA Pro AI Plan"
          className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-900/60 backdrop-blur-[2px] p-3.5"
          onClick={() => setPricingModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-[#334155] bg-white dark:bg-[#1E293B] p-4 sm:p-5 text-slate-900 dark:text-slate-100 shadow-2xl space-y-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-[#334155] bg-slate-100 dark:bg-[#0F172A] px-2.5 py-0.5 text-[10px] font-medium text-slate-700 dark:text-slate-200">
                  <Crown className="h-3 w-3 text-[#2563EB] dark:text-blue-400" />
                  <span>TREDAURA PRO AI</span>
                </div>
                <h2 className="mt-1.5 text-base font-medium tracking-tight text-slate-900 dark:text-slate-100">
                  Unlock Unlimited AI Signals
                </h2>
                <p className="text-[11px] font-normal text-slate-600 dark:text-slate-400">
                  Compare Free vs. Pro AI institutional trade levels and risk targets.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPricingModalOpen(false)}
                aria-label="Close pricing popup"
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 dark:border-[#334155] bg-slate-50 dark:bg-[#0F172A] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {/* Free Plan Card */}
              <div className="rounded-xl border border-slate-200 dark:border-[#334155] bg-slate-50 dark:bg-[#0F172A] p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-900 dark:text-slate-100">Free Plan</span>
                  <span className="font-mono-tabular text-xs font-medium text-slate-700 dark:text-slate-300">₹0/mo</span>
                </div>
                <ul className="space-y-1.5 text-[10.5px] font-normal text-slate-700 dark:text-slate-300">
                  <li className="flex items-start gap-1.5">
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <span>3 AI chart scans per day</span>
                  </li>
                  <li className="flex items-start gap-1.5">
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <span>Live price feed &amp; Entry zone</span>
                  </li>
                  <li className="flex items-start gap-1.5 text-slate-500 dark:text-slate-400">
                    <Lock className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
                    <span>SL, TP 1 &amp; TP 2 locked after daily limit</span>
                  </li>
                </ul>
              </div>

              {/* Pro AI Plan Card */}
              <div className="rounded-xl border-2 border-emerald-500 bg-emerald-50/40 dark:bg-emerald-500/10 p-3 space-y-2 relative">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-900 dark:text-slate-100">Pro AI Plan</span>
                  <span className="font-mono-tabular text-xs font-medium text-emerald-700 dark:text-emerald-400">₹149/mo</span>
                </div>
                <ul className="space-y-1.5 text-[10.5px] font-normal text-slate-800 dark:text-slate-200">
                  <li className="flex items-start gap-1.5">
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <span>Unlimited AI Scans</span>
                  </li>
                  <li className="flex items-start gap-1.5">
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <span>All Timeframes (1M-1D)</span>
                  </li>
                  <li className="flex items-start gap-1.5">
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <span>Real-Time Voice/Sound Signal Alerts</span>
                  </li>
                  <li className="flex items-start gap-1.5">
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <span>Ad-Free Experience</span>
                  </li>
                </ul>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              {!aiPlan.isPro ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      updateAiPlan((prev) => ({
                        ...prev,
                        isPro: true,
                        limitLocked: false,
                      }));
                      setPricingModalOpen(false);
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#10B981] hover:brightness-105 px-4 py-2 text-xs font-medium text-white shadow-md cursor-pointer transition-transform duration-100 active:scale-98"
                  >
                    <Crown className="h-4 w-4 shrink-0" />
                    <span>Start 7-Day Free Trial (then ₹149/mo)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      updateAiPlan((prev) => ({
                        ...prev,
                        isPro: false,
                        scansUsedToday: FREE_DAILY_AI_SCANS,
                        limitLocked: true,
                      }));
                      setPricingModalOpen(false);
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-[#334155] bg-slate-100 dark:bg-[#0F172A] hover:bg-slate-200/70 dark:hover:bg-slate-800 px-3 py-2 text-[11px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <Lock className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                    <span>Preview Free Locked View (Blur SL / TP)</span>
                  </button>
                </>
              ) : (
                <>
                  <div className="rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/15 px-3 py-2 text-center text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                    Pro Demo Active — Unlimited AI Signals &amp; Unblurred SL / TP Targets
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        updateAiPlan((prev) => ({
                          ...prev,
                          isPro: false,
                          scansUsedToday: 1,
                          limitLocked: false,
                        }));
                        setPricingModalOpen(false);
                      }}
                      className="rounded-xl border border-slate-200 dark:border-[#334155] bg-slate-100 dark:bg-[#0F172A] hover:bg-slate-200/70 dark:hover:bg-slate-800 px-3 py-2 text-[11px] font-medium text-slate-800 dark:text-slate-200 cursor-pointer"
                    >
                      Test Free (2/3 Scans)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        updateAiPlan((prev) => ({
                          ...prev,
                          isPro: false,
                          scansUsedToday: FREE_DAILY_AI_SCANS,
                          limitLocked: true,
                        }));
                        setPricingModalOpen(false);
                      }}
                      className="rounded-xl border border-slate-200 dark:border-[#334155] bg-slate-100 dark:bg-[#0F172A] hover:bg-slate-200 dark:hover:bg-slate-800 px-3 py-2 text-[11px] font-medium text-slate-800 dark:text-slate-200 cursor-pointer"
                    >
                      Test Free Locked View
                    </button>
                  </div>
                </>
              )}
            </div>

            <p className="text-center text-[9.5px] font-medium text-slate-500 dark:text-slate-400">
              Simulated Demo Environment — Pro Demo switch lets you test Free &amp; Pro states locally.
            </p>
          </div>
        </div>
      )}

      <MarketSelectorModal
        open={marketPickerOpen}
        selectedSymbol={symbol}
        assets={AI_SUITE_ASSETS.map(
          (ast): MarketSelectorAsset => ({
            value: ast.symbol,
            shortLabel: ast.label.split('·')[0].trim(),
            label: ast.label,
            category: ast.category,
          })
        )}
        livePrices={liveSymbolPrices}
        onSelect={(nextSym) => handleSelectSymbol(nextSym)}
        onClose={() => setMarketPickerOpen(false)}
      />
    </div>
  );
};


