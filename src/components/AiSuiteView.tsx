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
import { Check, ChevronDown, Crown, Lock, RefreshCw, Settings, Sparkles, Volume2, X, Zap } from 'lucide-react';
import type { AppTab, ThemeMode } from '../types/news';
import type { ExecuteOrderOptions, SmcSymbol, SmcTimeframe } from './ProSmcTerminal';
import {
  DEMO_SYMBOL_SPECS,
  LOCKED_DEMO_LEVERAGE,
  calcRequiredMargin,
  type BrokerSimMode,
  type DemoAccountMetrics,
  type DemoPosition,
} from '../utils/demoAccount';
import {
  analyzeChartStructure,
  calcRiskBasedLotSize,
  computeAiScalpAnalysis,
  computeMultiTimeframeTrend,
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
import { ChartCanvasOverlay } from './ChartCanvasOverlay';
import { ChartCrosshairTooltip } from './ChartCrosshairTooltip';
import { MarketSelectorModal, type MarketSelectorAsset } from './MarketSelectorModal';
import { publishSymbolTickDirect } from '../utils/liveTickBus';
import {
  FRIDAY_REAL_CLOSE_GOLD,
  getMarketStatusInfo,
  isMarketOpenForSymbol,
} from '../utils/marketHours';
import { buildFallbackCalendarEvents, type FallbackCalendarEvent } from '../utils/newsCalendarFallback';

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

function evaluateNewsGuardSafety(
  sym: SmcSymbol,
  events: FallbackCalendarEvent[],
  nowMs = Date.now()
): { newsSafe: boolean; newsReason?: string } {
  const isUsdOrMetalOrCrypto = true;
  if (!isUsdOrMetalOrCrypto || events.length === 0) return { newsSafe: true };
  for (const ev of events) {
    if (ev.impact !== 'High') continue;
    const ccy = (ev.currency || '').toUpperCase();
    const relevant =
      ccy === 'USD' ||
      ccy === 'FOMC' ||
      ccy === 'ALL' ||
      (sym.includes('XAU') && ccy === 'XAU') ||
      (sym.includes('EUR') && ccy === 'EUR') ||
      (sym.includes('GBP') && ccy === 'GBP') ||
      (sym.includes('JPY') && ccy === 'JPY');
    if (!relevant) continue;
    const diffMs = ev.timestampMs - nowMs;
    if (diffMs >= -20 * 60_000 && diffMs <= 30 * 60_000) {
      return {
        newsSafe: false,
        newsReason: `Red News Spike (${ev.title})`,
      };
    }
  }
  return { newsSafe: true };
}

interface AiSuiteViewProps {
  onNavigateTab: (tab: AppTab) => void;
  onSelectSymbolAndJump: (tvSymbol: string) => void;
  themeMode?: ThemeMode;
  demoPositions: DemoPosition[];
  demoMetrics: DemoAccountMetrics;
  demoBalance: number;
  demoDefaultLot?: number;
  simMode?: BrokerSimMode;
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
  onApplyAiSetupToTerminal: (setup: AiScalpAnalysisState, symbol: SmcSymbol) => void;
  liveSymbolPrices?: Partial<Record<SmcSymbol, number>>;
}

type AiAssetCategory = 'Metals & Oil' | 'Forex' | 'Indices' | 'US Stocks' | 'Indian Stocks' | 'Crypto';

const AI_SUITE_ASSETS: Array<{
  symbol: SmcSymbol;
  tvSymbol: string;
  label: string;
  category: AiAssetCategory;
  precision: number;
}> = [
  // Metals & Oil
  { symbol: 'XAUUSD', tvSymbol: 'OANDA:XAUUSD', label: 'XAU/USD · Gold', category: 'Metals & Oil', precision: 2 },
  { symbol: 'XAGUSD', tvSymbol: 'OANDA:XAGUSD', label: 'XAG/USD · Silver', category: 'Metals & Oil', precision: 2 },
  { symbol: 'USOIL', tvSymbol: 'TVC:USOIL', label: 'USOIL · Crude Oil', category: 'Metals & Oil', precision: 2 },
  // Forex
  { symbol: 'EURUSD', tvSymbol: 'FX:EURUSD', label: 'EUR/USD', category: 'Forex', precision: 4 },
  { symbol: 'GBPUSD', tvSymbol: 'FX:GBPUSD', label: 'GBP/USD', category: 'Forex', precision: 4 },
  { symbol: 'USDJPY', tvSymbol: 'FX:USDJPY', label: 'USD/JPY', category: 'Forex', precision: 2 },
  { symbol: 'AUDUSD', tvSymbol: 'FX:AUDUSD', label: 'AUD/USD', category: 'Forex', precision: 4 },
  { symbol: 'USDCAD', tvSymbol: 'FX:USDCAD', label: 'USD/CAD', category: 'Forex', precision: 4 },
  // Indices
  { symbol: 'US500', tvSymbol: 'FOREXCOM:SPXUSD', label: 'US500 · S&P 500', category: 'Indices', precision: 2 },
  { symbol: 'US30', tvSymbol: 'TVC:DJI', label: 'US30 · Dow', category: 'Indices', precision: 2 },
  { symbol: 'NAS100', tvSymbol: 'PEPPERSTONE:NAS100', label: 'NAS100 · Nasdaq', category: 'Indices', precision: 2 },
  { symbol: 'NIFTY50', tvSymbol: 'NSE:NIFTY', label: 'NIFTY 50 · India', category: 'Indices', precision: 2 },
  { symbol: 'BANKNIFTY', tvSymbol: 'NSE:BANKNIFTY', label: 'BANK NIFTY · India', category: 'Indices', precision: 2 },
  // US Stocks
  { symbol: 'AAPL', tvSymbol: 'NASDAQ:AAPL', label: 'AAPL · Apple', category: 'US Stocks', precision: 2 },
  { symbol: 'TSLA', tvSymbol: 'NASDAQ:TSLA', label: 'TSLA · Tesla', category: 'US Stocks', precision: 2 },
  { symbol: 'NVDA', tvSymbol: 'NASDAQ:NVDA', label: 'NVDA · Nvidia', category: 'US Stocks', precision: 2 },
  { symbol: 'MSFT', tvSymbol: 'NASDAQ:MSFT', label: 'MSFT · Microsoft', category: 'US Stocks', precision: 2 },
  { symbol: 'AMZN', tvSymbol: 'NASDAQ:AMZN', label: 'AMZN · Amazon', category: 'US Stocks', precision: 2 },
  { symbol: 'META', tvSymbol: 'NASDAQ:META', label: 'META · Meta', category: 'US Stocks', precision: 2 },
  // Indian Stocks
  { symbol: 'RELIANCE', tvSymbol: 'NSE:RELIANCE', label: 'RELIANCE · NSE', category: 'Indian Stocks', precision: 2 },
  { symbol: 'TCS', tvSymbol: 'NSE:TCS', label: 'TCS · NSE', category: 'Indian Stocks', precision: 2 },
  { symbol: 'HDFCBANK', tvSymbol: 'NSE:HDFCBANK', label: 'HDFCBANK · NSE', category: 'Indian Stocks', precision: 2 },
  { symbol: 'INFY', tvSymbol: 'NSE:INFY', label: 'INFY · NSE', category: 'Indian Stocks', precision: 2 },
  { symbol: 'TATAMOTORS', tvSymbol: 'NSE:TATAMOTORS', label: 'TATAMOTORS · NSE', category: 'Indian Stocks', precision: 2 },
  // Crypto
  { symbol: 'BTCUSDT', tvSymbol: 'BINANCE:BTCUSDT', label: 'BTC/USD · Bitcoin', category: 'Crypto', precision: 2 },
  { symbol: 'ETHUSDT', tvSymbol: 'BINANCE:ETHUSDT', label: 'ETH/USD · Ethereum', category: 'Crypto', precision: 2 },
  { symbol: 'SOLUSDT', tvSymbol: 'BINANCE:SOLUSDT', label: 'SOL/USD · Solana', category: 'Crypto', precision: 2 },
  { symbol: 'BNBUSDT', tvSymbol: 'BINANCE:BNBUSDT', label: 'BNB/USD · BNB', category: 'Crypto', precision: 2 },
  { symbol: 'XRPUSDT', tvSymbol: 'BINANCE:XRPUSDT', label: 'XRP/USD · Ripple', category: 'Crypto', precision: 4 },
];

const AI_ASSET_CATEGORY_ORDER: AiAssetCategory[] = [
  'Metals & Oil',
  'Forex',
  'Indices',
  'US Stocks',
  'Indian Stocks',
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
  const tfSec = TF_SEC[timeframe] ?? 900;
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
    precomputed ?? computeAiScalpAnalysis(candles, struct, timeframe, precision, mtfBias, context);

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

interface DeepAiAnalysisResult {
  key: string;
  actionable: boolean;
  direction: 'BUY' | 'SELL' | 'WAIT';
  verdict: string;
  confidencePct: number;
  confluenceCount: number;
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
  themeMode = 'light',
  demoBalance,
  demoMetrics,
  simMode = 'real',
  onExecuteDemoOrder,
  onApplyAiSetupToTerminal,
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

  const [symbol, setSymbol] = useState<SmcSymbol>('XAUUSD');
  const [timeframe, setTimeframe] = useState<SmcTimeframe>('15m');
  const [candles, setCandles] = useState<TerminalCandle[]>([]);
  const [structureOverlay, setStructureOverlay] = useState<ChartStructureOverlayData | null>(null);
  const [htfSummary, setHtfSummary] = useState<HtfTrendSummary | null>(null);
  const [aiAnalysis, setAiAnalysis] = useState<AiScalpAnalysisState | null>(null);
  const [geminiAnalysis, setGeminiAnalysis] = useState<DeepAiAnalysisResult | null>(null);
  const [aiStatus, setAiStatus] = useState<AiConnectionStatus>('idle');
  const [aiRetryAttempt, setAiRetryAttempt] = useState<number>(0);
  const [aiError, setAiError] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [execNotice, setExecNotice] = useState<string | null>(null);
  const [tradeToast, setTradeToast] = useState<string | null>(null);
  const [tradeConfirmBusy, setTradeConfirmBusy] = useState<boolean>(false);
  const [isLiveFeed, setIsLiveFeed] = useState<boolean>(false);
  const [marketPickerOpen, setMarketPickerOpen] = useState<boolean>(false);
  const [aiPlan, setAiPlan] = useState<AiPlanStorageState>(() => loadAiPlanState());
  const [pricingModalOpen, setPricingModalOpen] = useState<boolean>(false);
  const [isScrolledHistory, setIsScrolledHistory] = useState<boolean>(false);
  const [radarItems, setRadarItems] = useState<RadarScanItem[]>(() =>
    RADAR_PAIRS.map((p) => ({
      symbol: p.symbol,
      label: p.label,
      scoreCount: 0,
      maxCount: 7,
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
  const countdownTextRef = useRef<HTMLSpanElement | null>(null);
  const goldAnchorRef = useRef<number | null>(null);
  const lastRealWsTickAtRef = useRef<number>(0);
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
      shiftOnNewBarRef.current = true;
      manualPriceScaleRef.current = false;
      setIsScrolledHistory(false);

      const scaleMinW = width < 400 ? 64 : 78;
      const plotWidth = Math.max(120, width - scaleMinW);
      const rightPad = 2;
      const visibleBars = Math.min(total, 54);
      const idealSpacing = Math.max(5.5, Math.min(12, plotWidth / (visibleBars + rightPad)));
      const fitCount = Math.max(12, Math.min(total, Math.floor(plotWidth / idealSpacing) - rightPad));

      chart.timeScale().applyOptions({
        barSpacing: idealSpacing,
        rightOffset: rightPad,
        fixLeftEdge: false,
        shiftVisibleRangeOnNewBar: true,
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
          to: total - 1 + rightPad,
        });
      } finally {
        isProgrammaticRangeRef.current = false;
      }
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
        fontSize: 11,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(148, 163, 184, 0.14)' },
        horzLines: { color: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(148, 163, 184, 0.14)' },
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
          price: false,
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
        borderColor: isDark ? 'rgba(255, 255, 255, 0.25)' : '#E2E8F0',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 2,
        barSpacing: 7,
        minBarSpacing: 0.35,
        maxBarSpacing: 36,
        fixLeftEdge: false,
        fixRightEdge: false,
        lockVisibleTimeRangeOnResize: false,
        shiftVisibleRangeOnNewBar: true,
      },
      rightPriceScale: {
        borderColor: isDark ? 'rgba(255, 255, 255, 0.25)' : '#E2E8F0',
        autoScale: true,
        ticksVisible: true,
        entireTextOnly: true,
        alignLabels: true,
        minimumWidth: initW < 400 ? 64 : 78,
        scaleMargins: { top: 0.15, bottom: 0.15 },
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
      autoScale: true,
      scaleMargins: { top: 0.15, bottom: 0.15 },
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
      const totalBars = candlesRef.current.length;
      if (logicalRange && totalBars > 0 && historicalLoadedRef.current) {
        const canTrackUserScroll = !isProgrammaticRangeRef.current && hasUserInteractedRef.current;
        if (canTrackUserScroll) {
          const scrolledBack = logicalRange.to < totalBars - 2.5;
          isScrolledHistoryRef.current = scrolledBack;
          lockedLogicalRangeRef.current = scrolledBack
            ? { from: logicalRange.from, to: logicalRange.to }
            : null;
          const desiredShift = !scrolledBack;
          if (shiftOnNewBarRef.current !== desiredShift) {
            shiftOnNewBarRef.current = desiredShift;
            chart.timeScale().applyOptions({ shiftVisibleRangeOnNewBar: desiredShift });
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
      const rightPad = 2;
      const visibleBars = Math.min(totalBars, 54);
      const idealSpacing = Math.max(5.5, Math.min(12, plotWidth / (visibleBars + rightPad)));
      const fitCount = Math.max(12, Math.min(totalBars, Math.floor(plotWidth / idealSpacing) - rightPad));
      chart.timeScale().applyOptions({
        barSpacing: idealSpacing,
        rightOffset: rightPad,
        fixLeftEdge: false,
        shiftVisibleRangeOnNewBar: true,
      });
      if (!manualPriceScaleRef.current) {
        chart.priceScale('right').applyOptions({
          autoScale: true,
          minimumWidth: scaleMinW,
          scaleMargins: { top: 0.15, bottom: 0.15 },
        });
      }
      isProgrammaticRangeRef.current = true;
      try {
        chart.timeScale().setVisibleLogicalRange({
          from: Math.max(0, totalBars - fitCount),
          to: totalBars - 1 + rightPad,
        });
      } finally {
        isProgrammaticRangeRef.current = false;
      }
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
              ...(manualPriceScaleRef.current || isDraggingPriceAxisRef.current || isInteractingRef.current || isMouseDraggingRef.current
                ? {}
                : { autoScale: true }),
              minimumWidth: w < 400 ? 64 : 78,
              scaleMargins: { top: 0.15, bottom: 0.15 },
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
                    autoScale: true,
                    minimumWidth: w < 400 ? 64 : 78,
                    scaleMargins: { top: 0.15, bottom: 0.15 },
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
              ...(manualPriceScaleRef.current || isDraggingPriceAxisRef.current || isInteractingRef.current || isMouseDraggingRef.current
                ? {}
                : { autoScale: true }),
              minimumWidth: w < 400 ? 64 : 78,
              scaleMargins: { top: 0.15, bottom: 0.15 },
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
                    autoScale: true,
                    minimumWidth: w < 400 ? 64 : 78,
                    scaleMargins: { top: 0.15, bottom: 0.15 },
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
        borderColor: isDark ? 'rgba(255, 255, 255, 0.25)' : '#E2E8F0',
        fixLeftEdge: false,
        fixRightEdge: false,
      },
      rightPriceScale: {
        borderColor: isDark ? 'rgba(255, 255, 255, 0.25)' : '#E2E8F0',
        autoScale: true,
        minimumWidth: cw < 400 ? 64 : 78,
        scaleMargins: { top: 0.15, bottom: 0.15 },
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
    ): Promise<{ candles: TerminalCandle[]; isLive: boolean; hasMore: boolean; paxgBasis?: number }> => {
      const tfSec = TF_SEC[tf] ?? 900;
      const reqLimit = Math.min(5500, Math.max(20, opts?.limit ?? 1000));
      const beforeQs = opts?.before ? `&before=${Math.floor(opts.before)}` : '';
      const limitQs = `&limit=${reqLimit}`;
      let raw: TerminalCandle[] = [];
      let isLive = false;
      let hasMore = false;
      let paxgBasis: number | undefined;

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

      let cleaned = sanitizeCandles(raw, tfSec);
      if (sym === 'XAUUSD' && !opts?.before && !isMarketOpenForSymbol('XAUUSD') && cleaned.length > 0) {
        const lastRawClose = cleaned[cleaned.length - 1].close;
        const shift = Number((FRIDAY_REAL_CLOSE_GOLD - lastRawClose).toFixed(2));
        if (Math.abs(shift) > 0.005 && Math.abs(shift) < FRIDAY_REAL_CLOSE_GOLD * 0.25) {
          cleaned = cleaned.map((bar) => ({
            ...bar,
            open: Number((bar.open + shift).toFixed(2)),
            high: Number((bar.high + shift).toFixed(2)),
            low: Number((bar.low + shift).toFixed(2)),
            close: Number((bar.close + shift).toFixed(2)),
          }));
          paxgBasis = Number(((paxgBasis ?? 0) + shift).toFixed(2));
        }
      }

      return {
        candles: cleaned,
        isLive,
        hasMore,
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
      context?: AiUltraMaxContext | null;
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

      setAiStatus('analyzing');
      setAiRetryAttempt(0);
      setAiError(null);
      setIsAnalyzing(true);

      try {
        const setup = computeSmartAiTradeSetup({
          symbol: params.sym,
          timeframe: params.tf,
          precision: params.precision,
          candles: params.bars,
          struct: params.struct,
          mtfBias: params.mtfBias,
          context: params.context,
          precomputed: params.localAi,
        });

        if (controller.signal.aborted) return;

        const baseResult: DeepAiAnalysisResult = {
          key: reqKey,
          actionable: setup.actionable,
          direction: setup.direction,
          verdict: setup.verdict,
          confidencePct: setup.confidencePct,
          confluenceCount: setup.confluenceCount,
          entry: setup.entry,
          sl: setup.sl,
          tp1: setup.tp1,
          tp2: setup.tp2,
          institutionalThesis: setup.institutionalThesis,
          riskNote: setup.riskNote,
          whySignals: setup.whySignals,
          model: '7-layer-ultramax-confluence',
          thesisSource: 'local',
          analyzedAt: new Date().toISOString(),
        };
        lockedSetupRef.current = baseResult;
        setGeminiAnalysis(baseResult);

        setAiStatus('connected');
        setAiRetryAttempt(0);
        setAiError(null);
        setIsAnalyzing(false);

        if (aiOverlayRafRef.current !== null) window.cancelAnimationFrame(aiOverlayRafRef.current);
        aiOverlayRafRef.current = window.requestAnimationFrame(() => {
          aiOverlayRafRef.current = null;
          if (controller.signal.aborted || !chartApiRef.current) return;
          overlayRedrawRef.current?.();
          axisSyncRef.current?.();
        });

        // Optional live server commentary upgrade via configured Gemini / Groq secret
        if (aiEnginePrefs.liveCommentary) {
          fetch(apiUrl('/api/ai-analysis'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              symbol: params.symLabel,
              timeframe: params.tf,
              price: latestBar.close,
              precision: params.precision,
              direction: setup.actionable ? setup.direction : params.localAi?.direction ?? 'BUY',
              score: setup.confidencePct,
              support: setup.support,
              resistance: setup.resistance,
              rsi14: params.localAi?.rsi14,
              ema20: params.localAi?.ema20,
              ema50: params.localAi?.ema50,
              htfBias: params.mtfBias?.bias ?? params.localAi?.htfBias,
              confluenceCount: setup.confluenceCount,
              whySignals: setup.whySignals,
              focus: aiEnginePrefs.focus,
              preferredProvider: aiEnginePrefs.preferredProvider,
              candles: params.bars.slice(-18),
              lang: 'en',
            }),
          })
            .then((res) => (res.ok ? res.json() : null))
            .then(
              (
                remote: {
                  institutionalThesis?: string;
                  source?: string;
                  model?: string;
                } | null
              ) => {
                if (controller.signal.aborted || !remote?.institutionalThesis) return;
                const cleanThesis = remote.institutionalThesis.trim();
                if (!cleanThesis) return;
                const enriched: DeepAiAnalysisResult = {
                  ...baseResult,
                  institutionalThesis: cleanThesis,
                  thesisSource: remote.source === 'groq' ? 'groq' : 'gemini',
                  model: remote.model || baseResult.model,
                };
                if (lockedSetupRef.current?.key === reqKey) {
                  lockedSetupRef.current = enriched;
                }
                setGeminiAnalysis((prev) => (prev && prev.key === reqKey ? enriched : prev));
              }
            )
            .catch(() => {
              // Keep instant local 2-line institutional thesis silently
            });
        }
      } catch {
        if (controller.signal.aborted) return;
        setAiStatus('error');
        setAiError('Analysis scan interrupted. Please tap Scan again.');
        setIsAnalyzing(false);
      }
    },
    [aiEnginePrefs.liveCommentary, aiEnginePrefs.focus, aiEnginePrefs.preferredProvider]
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
    // Immediately render cached candles on frame 1 so the chart never appears blank while live candles load
    if (candlesRef.current.length === 0 || lastLoadedKeyRef.current !== key) {
      try {
        const rawWarm =
          localStorage.getItem(aiSymbolCacheKey) ??
          (currentSymbol === 'XAUUSD' ? localStorage.getItem(offlineCacheKey) : null);
        if (rawWarm) {
          const parsedWarm = JSON.parse(rawWarm) as TerminalCandle[];
          if (Array.isArray(parsedWarm) && parsedWarm.length >= 10) {
            candlesRef.current = parsedWarm;
            setCandles(parsedWarm);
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
      const [mainRes, r15m, r1h, r4h, rSmt] = await Promise.allSettled([
        fetchSymbolCandles(currentSymbol, currentTimeframe, controller.signal, { limit: mainLimit }),
        fetchSymbolCandles(currentSymbol, '15m', controller.signal, { limit: 120 }),
        fetchSymbolCandles(currentSymbol, '1h', controller.signal, { limit: 120 }),
        fetchSymbolCandles(currentSymbol, '4h', controller.signal, { limit: 120 }),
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
      let cleaned = mainValue.map((b) => ({ ...b }));
      const symMarketOpen = isMarketOpenForSymbol(currentSymbol);
      if (!symMarketOpen && currentSymbol === 'XAUUSD' && cleaned.length > 0) {
        const shift = Number((FRIDAY_REAL_CLOSE_GOLD - cleaned[cleaned.length - 1].close).toFixed(currentPrecision));
        if (Math.abs(shift) > 0.005 && Math.abs(shift) < FRIDAY_REAL_CLOSE_GOLD * 0.25) {
          cleaned = cleaned.map((bar) => ({
            ...bar,
            open: Number((bar.open + shift).toFixed(currentPrecision)),
            high: Number((bar.high + shift).toFixed(currentPrecision)),
            low: Number((bar.low + shift).toFixed(currentPrecision)),
            close: Number((bar.close + shift).toFixed(currentPrecision)),
          }));
        }
      }
      hasMoreHistoryRef.current = mainHasMore;
      apiExhaustedForHistoryRef.current = !mainHasMore;
      historicalLoadedRef.current = true;
      candlesRef.current = cleaned;
      setIsLiveFeed(symMarketOpen && liveOk);
      setCandles(cleaned);

      const c15m =
        r15m.status === 'fulfilled' && r15m.value.candles.length > 0 ? r15m.value.candles : cleaned;
      const c1h =
        r1h.status === 'fulfilled' && r1h.value.candles.length > 0 ? r1h.value.candles : cleaned;
      const c4h =
        r4h.status === 'fulfilled' && r4h.value.candles.length > 0 ? r4h.value.candles : c1h;
      const smtCandles =
        rSmt.status === 'fulfilled' && rSmt.value.candles.length >= 24 ? rSmt.value.candles : null;
      smtCandlesRef.current = smtCandles;
      smtPeerLabelRef.current = smtPeer.peerLabel;

      const mtfBias = computeMultiTimeframeTrend(c15m, c1h, currentTimeframe, c4h);
      setHtfSummary(mtfBias);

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
          loadFitSettleTimerRef.current = window.setTimeout(() => {
            loadFitSettleTimerRef.current = null;
            if (!controller.signal.aborted && chartApiRef.current && !hasUserInteractedRef.current && candlesRef.current.length > 0) {
              fitRecentCandles(candlesRef.current.length);
            }
          }, 320);
        }

        const newsGuard = evaluateNewsGuardSafety(currentSymbol, calendarEventsRef.current);
        const ultraContext: AiUltraMaxContext = {
          symbol: currentSymbol,
          smtCandles,
          smtPeerLabel: smtPeer.peerLabel,
          newsSafe: newsGuard.newsSafe,
          newsReason: newsGuard.newsReason,
        };
        const analysisBars = cleaned.length > 650 ? cleaned.slice(-650) : cleaned;
        const struct = analyzeChartStructure(analysisBars, currentTimeframe);
        setStructureOverlay(struct);
        const localAi = computeAiScalpAnalysis(
          analysisBars,
          struct,
          currentTimeframe,
          currentPrecision,
          mtfBias,
          ultraContext
        );
        setAiAnalysis(localAi);
        if (localAi) {
          setRadarItems((prev) =>
            prev.map((item) =>
              item.symbol === currentSymbol
                ? {
                    ...item,
                    scoreCount: localAi.confluenceCount,
                    maxCount: 7,
                    direction: localAi.actionable ? localAi.direction : 'WAIT',
                    actionable: localAi.actionable,
                  }
                : item
            )
          );
        }
        if (aiOverlayRafRef.current !== null) window.cancelAnimationFrame(aiOverlayRafRef.current);
        aiOverlayRafRef.current = window.requestAnimationFrame(() => {
          aiOverlayRafRef.current = null;
          if (!controller.signal.aborted && chartApiRef.current) {
            overlayRedrawRef.current?.();
          }
        });

        await runDeepAiAnalysis({
          sym: currentSymbol,
          symLabel: currentLabel,
          tf: currentTimeframe,
          precision: currentPrecision,
          bars: analysisBars,
          struct,
          localAi,
          mtfBias,
          context: ultraContext,
        });
      }
    } catch {
      if (controller.signal.aborted) return;
      setIsLiveFeed(false);
      setAiStatus('error');
      setAiError(`Unable to fetch live ${currentSymbol} market candles right now.`);
      setIsAnalyzing(false);
    }
  }, [symbol, timeframe, activeAssetSpec.precision, activeAssetSpec.label, fetchSymbolCandles, fitRecentCandles, runDeepAiAnalysis]);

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
          if (shiftOnNewBarRef.current !== !scrolledBack) {
            shiftOnNewBarRef.current = !scrolledBack;
            chart.timeScale().applyOptions({ shiftVisibleRangeOnNewBar: !scrolledBack });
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
              maxCount: 7,
              direction: 'WAIT',
              actionable: false,
            };
          }
          const struct = analyzeChartStructure(bars, tfNow);
          const peer = getSmtPeerSpec(p.symbol);
          const newsGuard = evaluateNewsGuardSafety(p.symbol, calendarEventsRef.current);
          const res = computeAiScalpAnalysis(bars, struct, tfNow, p.precision, null, {
            symbol: p.symbol,
            smtCandles: mapBySym[peer.peerSymbol] ?? null,
            smtPeerLabel: peer.peerLabel,
            newsSafe: newsGuard.newsSafe,
            newsReason: newsGuard.newsReason,
          });
          return {
            symbol: p.symbol,
            label: p.label,
            scoreCount: res?.confluenceCount ?? 0,
            maxCount: 7,
            direction: res?.actionable ? res.direction : 'WAIT',
            actionable: Boolean(res?.actionable),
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

  // Keep AI Analysis chart ticks live at 0ms arrival ONLY when market is open (24/7 for Crypto, real market hours for Gold/Forex/Stocks)
  useEffect(() => {
    if (!isMarketOpenForSymbol(symbol)) {
      setIsLiveFeed(false);
      return;
    }

    let disposed = false;
    const isCrypto = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT'].includes(symbol);
    let ws: WebSocket | null = null;
    let wsConnected = false;
    let liveFeedMarked = false;
    const tfSec = TF_SEC[timeframe] ?? 900;
    let liveChartRafId: number | null = null;
    let lastRenderedSig = '';
    const offlineXauCacheKey = `tredaura_offline_xau_candles_v1_${timeframe}`;
    let pendingChartBar: TerminalCandle | null = null;
    let pendingIsBull = true;

    const flushLiveFrameRaf = () => {
      liveChartRafId = null;
      if (disposed || !chartApiRef.current) return;
      const bar = pendingChartBar;
      pendingChartBar = null;
      if (bar) {
        const sig = `${bar.time}:${bar.close}:${bar.high}:${bar.low}`;
        if (sig !== lastRenderedSig) {
          lastRenderedSig = sig;
          const chart = chartApiRef.current;
          const shouldPreserve =
            (isScrolledHistoryRef.current || isInteractingRef.current || isMouseDraggingRef.current) &&
            Boolean(chart);
          const savedRange = shouldPreserve
            ? lockedLogicalRangeRef.current ?? chart?.timeScale().getVisibleLogicalRange() ?? null
            : null;
          if (shouldPreserve && chart && shiftOnNewBarRef.current) {
            shiftOnNewBarRef.current = false;
            chart.timeScale().applyOptions({ shiftVisibleRangeOnNewBar: false });
          }

          candleSeriesRef.current?.update({
            time: bar.time,
            open: bar.open,
            high: bar.high,
            low: bar.low,
            close: bar.close,
          });
          if (lastPriceLineBullRef.current !== pendingIsBull) {
            lastPriceLineBullRef.current = pendingIsBull;
            candleSeriesRef.current?.applyOptions({
              priceLineColor: pendingIsBull ? '#10B981' : '#F43F5E',
            });
          }

          if (shouldPreserve && chart && savedRange) {
            const afterRange = chart.timeScale().getVisibleLogicalRange();
            if (
              !afterRange ||
              Math.abs(afterRange.from - savedRange.from) > 0.05 ||
              Math.abs(afterRange.to - savedRange.to) > 0.05
            ) {
              isProgrammaticRangeRef.current = true;
              try {
                chart.timeScale().setVisibleLogicalRange(savedRange);
              } finally {
                isProgrammaticRangeRef.current = false;
              }
            }
          }
        }
      }
      overlayRedrawRef.current?.();
      const lp = livePriceRef.current;
      if (lp !== null) {
        axisSyncRef.current?.(lp, isBullTickRef.current);
      }
    };

    const scheduleLiveFrameRaf = () => {
      if (disposed || liveChartRafId !== null) return;
      liveChartRafId = window.requestAnimationFrame(flushLiveFrameRaf);
    };

    const pushLiveClose = (
      nextCloseRaw: number,
      candleTime?: number,
      incomingHighRaw?: number,
      incomingLowRaw?: number,
      isSyntheticGoldTick = false
    ) => {
      if (disposed || !isMarketOpenForSymbol(symbol) || !Number.isFinite(nextCloseRaw) || nextCloseRaw <= 0) return;
      if (!isSyntheticGoldTick) {
        goldAnchorRef.current = nextCloseRaw;
        lastRealWsTickAtRef.current = Date.now();
      }
      const prec = activeAssetSpec.precision;
      const nextClose = Number(nextCloseRaw.toFixed(prec));
      const validHigh =
        typeof incomingHighRaw === 'number' && Number.isFinite(incomingHighRaw) && incomingHighRaw > 0
          ? Number(incomingHighRaw.toFixed(prec))
          : nextClose;
      const validLow =
        typeof incomingLowRaw === 'number' && Number.isFinite(incomingLowRaw) && incomingLowRaw > 0
          ? Number(incomingLowRaw.toFixed(prec))
          : nextClose;
      const prev = candlesRef.current;
      if (prev.length === 0) return;
      const last = prev[prev.length - 1];
      if (symbol === 'XAUUSD' && last.close > 0 && !isSyntheticGoldTick) {
        if (Math.abs(nextClose - last.close) > Math.max(6.0, last.close * 0.0025)) return;
      }
      const bucket = (
        candleTime
          ? Math.floor(candleTime / tfSec) * tfSec
          : Math.floor(Math.floor(Date.now() / 1000) / tfSec) * tfSec
      ) as UTCTimestamp;
      if (bucket < last.time) return;
      const isNewBar = bucket > last.time;
      const updatedBar: TerminalCandle = isNewBar
        ? {
            time: bucket,
            open: last.close,
            high: Math.max(last.close, nextClose, validHigh),
            low: Math.min(last.close, nextClose, validLow),
            close: nextClose,
            volume: 950,
          }
        : {
            ...last,
            high: Math.max(last.high, nextClose, validHigh),
            low: Math.min(last.low, nextClose, validLow),
            close: nextClose,
          };

      if (isNewBar) {
        prev.push(updatedBar);
        if (symbol === 'XAUUSD') {
          try {
            localStorage.setItem(offlineXauCacheKey, JSON.stringify(prev.slice(-300)));
          } catch {
            // ignore storage errors
          }
        }
      } else {
        prev[prev.length - 1] = updatedBar;
      }

      const nextIsBull = updatedBar.close >= updatedBar.open;
      livePriceRef.current = updatedBar.close;
      isBullTickRef.current = nextIsBull;
      publishSymbolTickDirect(symbol, updatedBar.close, nextIsBull);

      if (headerPriceRef.current) {
        const nextPriceStr = `$${updatedBar.close.toFixed(prec)}`;
        const nextClr = nextIsBull ? '#10B981' : '#F43F5E';
        if (headerPriceRef.current.textContent !== nextPriceStr) headerPriceRef.current.textContent = nextPriceStr;
        if (headerPriceRef.current.style.color !== nextClr) headerPriceRef.current.style.color = nextClr;
      }
      if (headerRangeRef.current) {
        const rangeStr = `LIVE RANGE: ${Math.max(0, updatedBar.high - updatedBar.low).toFixed(prec)} pts`;
        if (headerRangeRef.current.textContent !== rangeStr) headerRangeRef.current.textContent = rangeStr;
      }

      pendingChartBar = updatedBar;
      pendingIsBull = nextIsBull;
      scheduleLiveFrameRaf();

      // Run structure & 7-layer Ultra-Max AI scan ONLY when a candle closes (never on intrabar ticks),
      // and freeze an already-locked actionable ENTRY price until user clicks Scan or switches pair/TF.
      if (isNewBar && !isInteractingRef.current && !isMouseDraggingRef.current) {
        const snapshot = candlesRef.current.slice(-500);
        setCandles(snapshot);
        const closedStruct = analyzeChartStructure(snapshot, timeframe);
        setStructureOverlay(closedStruct);
        const reqKey = `${symbol}:${timeframe}`;
        const existingLocked = lockedSetupRef.current;
        if (!existingLocked || existingLocked.key !== reqKey || !existingLocked.actionable) {
          const newsGuard = evaluateNewsGuardSafety(symbol, calendarEventsRef.current);
          const ultraContext: AiUltraMaxContext = {
            symbol,
            smtCandles: smtCandlesRef.current,
            smtPeerLabel: smtPeerLabelRef.current,
            newsSafe: newsGuard.newsSafe,
            newsReason: newsGuard.newsReason,
          };
          const closedAi = computeAiScalpAnalysis(
            snapshot,
            closedStruct,
            timeframe,
            prec,
            htfSummaryRef.current,
            ultraContext
          );
          setAiAnalysis(closedAi);
          if (closedAi) {
            setRadarItems((prev) =>
              prev.map((item) =>
                item.symbol === symbol
                  ? {
                      ...item,
                      scoreCount: closedAi.confluenceCount,
                      maxCount: 7,
                      direction: closedAi.actionable ? closedAi.direction : 'WAIT',
                      actionable: closedAi.actionable,
                    }
                  : item
              )
            );
          }
          const setup = computeSmartAiTradeSetup({
            symbol,
            timeframe,
            precision: prec,
            candles: snapshot,
            struct: closedStruct,
            mtfBias: htfSummaryRef.current,
            context: ultraContext,
            precomputed: closedAi,
          });
          const closedResult: DeepAiAnalysisResult = {
            key: reqKey,
            actionable: setup.actionable,
            direction: setup.direction,
            verdict: setup.verdict,
            confidencePct: setup.confidencePct,
            confluenceCount: setup.confluenceCount,
            entry: setup.entry,
            sl: setup.sl,
            tp1: setup.tp1,
            tp2: setup.tp2,
            institutionalThesis: setup.institutionalThesis,
            riskNote: setup.riskNote,
            whySignals: setup.whySignals,
            model: '7-layer-ultramax-confluence',
            thesisSource: 'local',
            analyzedAt: new Date().toISOString(),
          };
          lockedSetupRef.current = closedResult;
          setGeminiAnalysis(closedResult);
        }
      }
      if (!liveFeedMarked && !isSyntheticGoldTick) {
        liveFeedMarked = true;
        setIsLiveFeed(true);
      }
    };

    const connectDirectBinanceWs = () => {
      if (!isCrypto) return false;
      const binancePair = symbol.toLowerCase();
      const combinedStreams = `${binancePair}@bookTicker/${binancePair}@aggTrade/${binancePair}@kline_${timeframe}`;

      const calibrateAiGoldBasis = (rawPrice: number) => {
        if (symbol !== 'XAUUSD') return;
        const lastBar = candlesRef.current[candlesRef.current.length - 1];
        if (!lastBar || !Number.isFinite(lastBar.close) || lastBar.close <= 0) return;
        const basisState = goldPaxgBasisRef.current;
        if (!basisState.calibrated) {
          basisState.offset = Number((lastBar.close - rawPrice).toFixed(2));
          basisState.calibrated = true;
        }
      };

      const pushBinancePrice = (
        rawPrice: number,
        eventTimeMs: number,
        rawHigh?: number,
        rawLow?: number
      ) => {
        if (!Number.isFinite(rawPrice) || rawPrice <= 0) return;
        calibrateAiGoldBasis(rawPrice);
        const offset = symbol === 'XAUUSD' ? goldPaxgBasisRef.current.offset : 0;
        wsConnected = true;
        pushLiveClose(
          rawPrice + offset,
          Math.floor(eventTimeMs / 1000),
          typeof rawHigh === 'number' && Number.isFinite(rawHigh) ? rawHigh + offset : undefined,
          typeof rawLow === 'number' && Number.isFinite(rawLow) ? rawLow + offset : undefined
        );
      };

      try {
        const binWs = new WebSocket(`wss://stream.binance.com:9443/stream?streams=${combinedStreams}`);
        ws = binWs;
        binWs.onopen = () => {
          wsConnected = true;
        };
        binWs.onmessage = (ev) => {
          if (disposed) return;
          try {
            const outer = JSON.parse(ev.data as string) as {
              data?: {
                e?: string;
                p?: string;
                b?: string;
                a?: string;
                T?: number;
                k?: { t: number; h?: string; l?: string; c: string };
              };
              e?: string;
              p?: string;
              b?: string;
              a?: string;
              T?: number;
              k?: { t: number; h?: string; l?: string; c: string };
            };
            const payload = outer?.data ?? outer;
            if (payload?.k) {
              const kC = Number.parseFloat(payload.k.c);
              const kH = payload.k.h ? Number.parseFloat(payload.k.h) : undefined;
              const kL = payload.k.l ? Number.parseFloat(payload.k.l) : undefined;
              const validWick =
                symbol !== 'XAUUSD' ||
                (typeof kH === 'number' && typeof kL === 'number' && Math.abs(kH - kL) <= Math.max(12, kC * 0.004));
              pushBinancePrice(kC, payload.k.t, validWick ? kH : undefined, validWick ? kL : undefined);
            } else if (payload?.e === 'aggTrade' && typeof payload.p === 'string') {
              pushBinancePrice(Number.parseFloat(payload.p), payload.T ?? Date.now());
            } else if (typeof payload?.b === 'string' && typeof payload?.a === 'string') {
              const bid = Number.parseFloat(payload.b);
              const ask = Number.parseFloat(payload.a);
              if (
                Number.isFinite(bid) &&
                Number.isFinite(ask) &&
                bid > 0 &&
                ask >= bid &&
                (symbol !== 'XAUUSD' || ask - bid <= 8.0)
              ) {
                pushBinancePrice((bid + ask) * 0.5, Date.now());
              }
            }
          } catch {
            // ignore
          }
        };
        binWs.onerror = () => {
          wsConnected = false;
        };
        binWs.onclose = () => {
          wsConnected = false;
        };
        return true;
      } catch {
        wsConnected = false;
        return false;
      }
    };

    const connectBackendWs = () => {
      if (disposed) return;
      let backendOpened = false;
      try {
        const backendSocket = new WebSocket(
          wsUrl(`/ws/market?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(timeframe)}`)
        );
        ws = backendSocket;
        backendSocket.onopen = () => {
          backendOpened = true;
          wsConnected = true;
        };
        backendSocket.onmessage = (ev) => {
          if (disposed) return;
          backendOpened = true;
          try {
            const parsed = JSON.parse(ev.data as string) as {
              type?: string;
              candle?: { time: number; high?: number; low?: number; close: number };
            };
            if (parsed.type === 'kline' && parsed.candle && Number.isFinite(parsed.candle.close)) {
              wsConnected = true;
              pushLiveClose(
                parsed.candle.close,
                parsed.candle.time,
                parsed.candle.high,
                parsed.candle.low
              );
            }
          } catch {
            // ignore malformed frame
          }
        };
        backendSocket.onerror = () => {
          wsConnected = false;
        };
        backendSocket.onclose = () => {
          wsConnected = false;
          if (!disposed && !backendOpened) {
            connectDirectBinanceWs();
          }
        };
      } catch {
        wsConnected = false;
        connectDirectBinanceWs();
      }
    };

    connectBackendWs();

    const goldSpotFallbackTimer =
      symbol === 'XAUUSD'
        ? window.setInterval(async () => {
            if (disposed || wsConnected || !isMarketOpenForSymbol(symbol)) return;
            try {
              const res = await fetch(apiUrl('/api/gold/spot'), { cache: 'no-store' });
              if (!res.ok || disposed) return;
              const spotJson = (await res.json()) as { bid?: number; ask?: number; mid?: number };
              const mid =
                typeof spotJson.bid === 'number' && typeof spotJson.ask === 'number' && spotJson.ask >= spotJson.bid
                  ? (spotJson.bid + spotJson.ask) * 0.5
                  : typeof spotJson.mid === 'number'
                    ? spotJson.mid
                    : null;
              if (mid !== null && Number.isFinite(mid) && mid > 500) {
                pushLiveClose(mid, Math.floor(Date.now() / 1000));
              }
            } catch {
              // ignore transient spot errors
            }
          }, 500)
        : null;

    const pollTimer = window.setInterval(async () => {
      if (disposed || wsConnected || !isMarketOpenForSymbol(symbol)) return;
      try {
        const res = await fetch(
          apiUrl(`/api/klines?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(timeframe)}&limit=5`),
          { cache: 'no-store' }
        );
        if (!res.ok || disposed) return;
        const json = (await res.json()) as { candles?: TerminalCandle[] };
        const latest = json.candles?.[json.candles.length - 1];
        if (latest && Number.isFinite(latest.close)) {
          pushLiveClose(latest.close, Number(latest.time), latest.high, latest.low);
        }
      } catch {
        // ignore transient network errors
      }
    }, 3500);

    return () => {
      disposed = true;
      if (liveChartRafId !== null) window.cancelAnimationFrame(liveChartRafId);
      if (goldSpotFallbackTimer !== null) window.clearInterval(goldSpotFallbackTimer);
      window.clearInterval(pollTimer);
      ws?.close();
    };
  }, [symbol, timeframe, activeAssetSpec.precision]);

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

  const activeGeminiSignal =
    geminiAnalysis && geminiAnalysis.key === `${symbol}:${timeframe}` ? geminiAnalysis : null;

  // Frozen 5-Layer Multi-Confirmation AI Signal — locked at exact setup ENTRY once generated (zero drift on live ticks)
  const vipSignal = useMemo(() => {
    const prec = activeAssetSpec.precision;

    if (activeGeminiSignal) {
      const hasLevels =
        activeGeminiSignal.actionable &&
        activeGeminiSignal.entry !== null &&
        activeGeminiSignal.sl !== null &&
        activeGeminiSignal.tp1 !== null &&
        activeGeminiSignal.tp2 !== null;
      const slDist =
        hasLevels && activeGeminiSignal.entry !== null && activeGeminiSignal.sl !== null
          ? Math.max(1e-6, Math.abs(activeGeminiSignal.entry - activeGeminiSignal.sl))
          : 1;
      const rrVal =
        hasLevels && activeGeminiSignal.entry !== null && activeGeminiSignal.tp2 !== null
          ? (Math.abs(activeGeminiSignal.tp2 - activeGeminiSignal.entry) / slDist).toFixed(1)
          : '3.0';
      return {
        actionable: hasLevels,
        direction: activeGeminiSignal.direction,
        verdictLabel: activeGeminiSignal.verdict,
        isStrong: hasLevels && activeGeminiSignal.confidencePct >= 80,
        confluenceCount: activeGeminiSignal.confluenceCount,
        entry: activeGeminiSignal.entry,
        sl: activeGeminiSignal.sl,
        tp1: activeGeminiSignal.tp1,
        tp2: activeGeminiSignal.tp2,
        rrText: hasLevels ? `1:${rrVal}` : 'WAIT',
        winRatePct: activeGeminiSignal.confidencePct,
        reason: activeGeminiSignal.institutionalThesis,
        riskNote: activeGeminiSignal.riskNote,
        whySignals: activeGeminiSignal.whySignals,
        thesisSource: activeGeminiSignal.thesisSource ?? 'local',
        isGeminiVerified: true,
      };
    }

    if (aiAnalysis) {
      const hasLevels =
        aiAnalysis.actionable &&
        aiAnalysis.entry !== null &&
        aiAnalysis.sl !== null &&
        aiAnalysis.tp1 !== null &&
        aiAnalysis.tp2 !== null;
      const slDist =
        hasLevels && aiAnalysis.entry !== null && aiAnalysis.sl !== null
          ? Math.max(1e-6, Math.abs(aiAnalysis.entry - aiAnalysis.sl))
          : 1;
      const rrVal =
        hasLevels && aiAnalysis.entry !== null && aiAnalysis.tp2 !== null
          ? (Math.abs(aiAnalysis.tp2 - aiAnalysis.entry) / slDist).toFixed(1)
          : '3.0';

      return {
        actionable: hasLevels,
        direction: aiAnalysis.direction,
        verdictLabel: aiAnalysis.verdictLabel,
        isStrong: aiAnalysis.actionable && aiAnalysis.confluenceCount >= 5,
        confluenceCount: aiAnalysis.confluenceCount,
        entry: aiAnalysis.entry,
        sl: aiAnalysis.sl,
        tp1: aiAnalysis.tp1,
        tp2: aiAnalysis.tp2,
        rrText: hasLevels ? `1:${rrVal}` : 'WAIT',
        winRatePct: aiAnalysis.score,
        reason: aiAnalysis.reason,
        riskNote:
          hasLevels && aiAnalysis.sl !== null
            ? `SL at swing guard (${aiAnalysis.sl.toFixed(prec)}). TP1 50% partial + Break-Even, remaining 50% trails to TP2.`
            : 'Fewer than 4/7 institutional filters aligned — holding execution locked.',
        whySignals: aiAnalysis.whySignals,
        thesisSource: 'local' as const,
        isGeminiVerified: false,
      };
    }

    return {
      actionable: false,
      direction: 'WAIT' as const,
      verdictLabel: 'WAITING FOR 4/7 CONFLUENCE',
      isStrong: false,
      confluenceCount: 0,
      entry: null,
      sl: null,
      tp1: null,
      tp2: null,
      rrText: 'WAIT',
      winRatePct: 0,
      reason: 'Scanning 7 institutional price-action and order-flow layers. Execution unlocks once at least 4/7 filters align in one direction.',
      riskNote: 'Waiting for at least 4/7 checks to align.',
      whySignals: [],
      thesisSource: 'local' as const,
      isGeminiVerified: false,
    };
  }, [activeGeminiSignal, aiAnalysis, activeAssetSpec.precision]);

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
    const freeMargin = Math.max(0, demoMetrics.freeMargin);
    let safeLots = calc.lots;
    if (refPrice > 0 && freeMargin > 0) {
      const marginAtLots = calcRequiredMargin(symbol, safeLots, refPrice, LOCKED_DEMO_LEVERAGE);
      if (marginAtLots > freeMargin * 0.92) {
        const maxAffordable =
          (freeMargin * 0.92 * LOCKED_DEMO_LEVERAGE) / Math.max(1e-6, spec.contractSize * refPrice);
        safeLots = Math.max(0.01, Number((Math.floor(maxAffordable * 100) / 100).toFixed(2)));
      }
    }
    const actualRiskUsd = Number((safeLots * spec.contractSize * calc.slDistance).toFixed(2));
    return {
      lots: safeLots,
      riskUsd: Number.isFinite(actualRiskUsd) && actualRiskUsd > 0 ? actualRiskUsd : calc.riskUsd,
      slDistance: calc.slDistance,
    };
  }, [symbol, vipSignal.entry, vipSignal.sl, candles, equityForRisk, riskPct, demoMetrics.freeMargin]);

  const activeLotSize = activeRiskCalc.lots;
  const formattedLotLabel = activeLotSize.toFixed(2);

  const isSignalLocked = !aiPlan.isPro && aiPlan.limitLocked;
  const remainingFreeScans = Math.max(0, FREE_DAILY_AI_SCANS - aiPlan.scansUsedToday);
  aiAutoscaleLevelsRef.current = {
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

  // Draw crisp 2px AI Trade Lines (#FBBF24 Entry, #FF2A5F Tight SL, #00FFA3 TP1/TP2) only when actionable (>= 3/5)
  useEffect(() => {
    const chart = chartApiRef.current;
    const series = candleSeriesRef.current;
    if (!chart || !series) return;
    const sig = `${symbol}:${timeframe}:${vipSignal.actionable}:${vipSignal.entry ?? 'wait'}:${vipSignal.sl ?? 'none'}:${vipSignal.tp1 ?? 'none'}:${vipSignal.tp2 ?? 'none'}:${isSignalLocked}`;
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

    if (!vipSignal.actionable || vipSignal.entry === null) {
      if (!manualPriceScaleRef.current && chartApiRef.current === chart) {
        try {
          chart.priceScale('right').applyOptions({
            autoScale: true,
            scaleMargins: { top: 0.15, bottom: 0.15 },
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
          chart.priceScale('right').applyOptions({ autoScale: false });
          chart.priceScale('right').applyOptions({
            autoScale: true,
            minimumWidth: cw < 400 ? 64 : 78,
            scaleMargins: { top: 0.15, bottom: 0.15 },
          });
          series.priceScale().applyOptions({
            autoScale: true,
            scaleMargins: { top: 0.15, bottom: 0.15 },
          });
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
  }, [vipSignal, symbol, timeframe, isSignalLocked]);

  useEffect(() => {
    return () => {
      if (executeCooldownTimerRef.current !== null) window.clearTimeout(executeCooldownTimerRef.current);
      if (tradeToastTimerRef.current !== null) window.clearTimeout(tradeToastTimerRef.current);
    };
  }, []);

  const handleRunAnalysisNow = () => {
    setExecNotice(null);
    setTradeToast(null);
    executeLockRef.current = false;
    setTradeConfirmBusy(false);
    lockedSetupRef.current = null;
    if (!aiPlan.isPro) {
      if (aiPlan.scansUsedToday >= FREE_DAILY_AI_SCANS) {
        updateAiPlan((prev) => ({ ...prev, limitLocked: true }));
        setPricingModalOpen(true);
        return;
      }
      updateAiPlan((prev) => ({
        ...prev,
        scansUsedToday: Math.min(FREE_DAILY_AI_SCANS, prev.scansUsedToday + 1),
        limitLocked: false,
      }));
    }
    setIsAnalyzing(true);
    void loadCandlesAndAnalyze();
  };

  const handleSelectSymbol = (nextSymbol: SmcSymbol) => {
    setExecNotice(null);
    setTradeToast(null);
    executeLockRef.current = false;
    setTradeConfirmBusy(false);
    lockedSetupRef.current = null;
    setSymbol(nextSymbol);
    if (!aiPlan.isPro && aiPlan.scansUsedToday >= FREE_DAILY_AI_SCANS) {
      updateAiPlan((prev) => ({ ...prev, limitLocked: true }));
    }
  };

  const handleSelectTimeframe = (nextTf: SmcTimeframe) => {
    setExecNotice(null);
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
      setExecNotice('Entry locked — waiting for at least 4/7 confluence checks.');
      return;
    }

    executeLockRef.current = true;
    setTradeConfirmBusy(true);
    setExecNotice(null);

    const side: 'BUY' | 'SELL' = vipSignal.direction;
    const err = onExecuteDemoOrder(symbol, side, activeLotSize, {
      tp: vipSignal.tp1 ?? undefined,
      tp2: vipSignal.tp2 ?? undefined,
      sl: vipSignal.sl ?? undefined,
      autoBreakeven: true,
      partialAtTp1: true,
      trailingMode: 'atr',
      note: `TREDAURA ULTRA-MAX (${vipSignal.confluenceCount}/7 · ${riskPct}% Risk)`,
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

    const baseSource = aiAnalysis;
    const terminalSetup: AiScalpAnalysisState = baseSource
      ? {
          ...baseSource,
          actionable: true,
          direction: side,
          entry: vipSignal.entry,
          sl: vipSignal.sl,
          tp1: vipSignal.tp1,
          tp2: vipSignal.tp2,
        }
      : {
          timeframe,
          actionable: true,
          direction: side,
          verdictLabel: vipSignal.verdictLabel,
          confluenceCount: vipSignal.confluenceCount,
          maxConfluence: 7,
          atr14: 0,
          swingAnchor: vipSignal.sl,
          score: vipSignal.winRatePct,
          grade: 'A+ High Probability',
          entry: vipSignal.entry,
          sl: vipSignal.sl,
          tp1: vipSignal.tp1,
          tp2: vipSignal.tp2,
          rsi14: 55,
          ema20: vipSignal.entry,
          ema50: vipSignal.entry,
          ema200: vipSignal.entry,
          htfBias: side === 'BUY' ? 'BULLISH' : 'BEARISH',
          htfLabel: htfSummary?.label ?? '15m / 1H / 4H',
          twoStage: {
            stage1Passed: true,
            stage2Passed: true,
            statusLabel: '7-Layer Ultra-Max Confluence Confirmed',
            detail: vipSignal.reason,
          },
          reason: vipSignal.reason,
          whySignals: vipSignal.whySignals,
          rules: [],
        };
    onApplyAiSetupToTerminal(terminalSetup, symbol);

    const execPx = vipSignal.entry.toFixed(activeAssetSpec.precision);
    setTradeToast(
      `${side} ${formattedLotLabel} Lot ${activeAssetSpec.label.split('·')[0].trim()} @ ${execPx} (${riskPct}% Risk)`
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
    activeLotSize,
    formattedLotLabel,
    riskPct,
    onExecuteDemoOrder,
    aiAnalysis,
    timeframe,
    htfSummary,
    onApplyAiSetupToTerminal,
    activeAssetSpec.precision,
    activeAssetSpec.label,
  ]);

  const handleSpeakBriefing = () => {
    const px = (livePriceRef.current ?? candles[candles.length - 1]?.close)?.toFixed(activeAssetSpec.precision) ?? '--';
    const text =
      vipSignal.actionable && vipSignal.direction !== 'WAIT'
        ? `TREDAURA AI Signal on ${activeAssetSpec.label} ${timeframe}. ${vipSignal.direction} at ${px}. ${vipSignal.confluenceCount} out of 7 checks aligned, ${vipSignal.winRatePct} percent confidence, Risk Reward ${vipSignal.rrText}. ${vipSignal.reason}`
        : `TREDAURA Scanner on ${activeAssetSpec.label} ${timeframe} at ${px}. ${vipSignal.confluenceCount} out of 7 institutional checks aligned. Waiting for 4 out of 7 setup.`;
    speakBriefingText(text, 'en');
  };

  const lastCandle = candles[candles.length - 1];
  const latestClose = livePriceRef.current ?? lastCandle?.close ?? null;
  const isBullBar = livePriceRef.current !== null ? isBullTickRef.current : lastCandle ? lastCandle.close >= lastCandle.open : true;
  const spreadPips = (() => {
    const spSpec = DEMO_SYMBOL_SPECS[symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
    return (spSpec.pipSize > 0 ? spSpec.spread / spSpec.pipSize : 0).toFixed(1);
  })();
  const anyServerAiReady = Boolean(aiServerStatus?.geminiConfigured || aiServerStatus?.groqConfigured);

  return (
    <div className="h-full w-full max-w-full flex-1 min-h-0 flex flex-col justify-between gap-1 bg-[var(--vp-canvas)] text-[var(--vp-text)] overflow-y-auto overflow-x-clip md:overflow-clip no-scrollbar">
      {/* 1. Compact Responsive Toolbar: Pair + Price + Status + Scan on Row 1; Scans Left + Settings + Voice + Pro on Row 2 */}
      <div className="w-full max-w-full overflow-hidden rounded-2xl border border-slate-200 dark:border-[#334155] bg-white dark:bg-[#1E293B] px-2 sm:px-3 py-1.5 shrink-0 shadow-[var(--vp-card-shadow)] space-y-1">
        <div className="flex items-center justify-between gap-1.5 min-w-0 w-full">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <button
              type="button"
              aria-label="AI Analysis trading pair"
              onClick={() => setMarketPickerOpen(true)}
              className="inline-flex items-center gap-1 shrink-0 rounded-xl bg-slate-100 dark:bg-[#0F172A] hover:bg-slate-200/80 dark:hover:bg-slate-800 px-2 sm:px-2.5 py-1 text-[13px] sm:text-sm font-medium text-slate-900 dark:text-slate-100 cursor-pointer transition-colors whitespace-nowrap"
            >
              <span className={`h-2 w-2 rounded-full shrink-0 ${marketStatus.isOpen ? 'bg-[#059669]' : 'bg-slate-400'}`} />
              <span>{activeAssetSpec.label.split('·')[0].trim()}</span>
              <ChevronDown className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
            </button>

            <span
              ref={headerPriceRef}
              className="font-mono-tabular text-[13px] sm:text-sm font-medium whitespace-nowrap shrink-0"
              style={{ color: isBullBar ? '#059669' : '#E11D48' }}
            >
              ${latestClose !== null ? latestClose.toFixed(activeAssetSpec.precision) : '--.--'}
            </span>

            <span
              aria-label="Market status and spread"
              title={marketStatus.isOpen ? `${isLiveFeed ? 'Live' : 'Connecting'} • ${spreadPips}p` : marketStatus.badgeTooltip}
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] sm:text-[11px] font-medium whitespace-nowrap shrink-0 ${
                marketStatus.isOpen ? 'bg-emerald-50 dark:bg-emerald-500/15 text-[#059669] dark:text-emerald-400' : 'bg-slate-100 dark:bg-[#0F172A] text-slate-600 dark:text-slate-300'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${marketStatus.isOpen ? 'bg-[#059669]' : 'bg-slate-400'}`} />
              <span>{marketStatus.isOpen ? 'Live' : marketStatus.badgeShortText}</span>
              {marketStatus.isOpen && <span className="hidden sm:inline">· {spreadPips}p</span>}
            </span>

            <span
              ref={headerRangeRef}
              className="hidden lg:inline-block px-1 text-[10.5px] font-mono-tabular font-normal text-slate-500 dark:text-slate-400 whitespace-nowrap"
            >
              Range: {lastCandle ? Math.max(0, lastCandle.high - lastCandle.low).toFixed(activeAssetSpec.precision) : '0.00'} pts
            </span>
          </div>

          <button
            type="button"
            disabled={isAnalyzing}
            onClick={handleRunAnalysisNow}
            className="inline-flex h-8 items-center justify-center gap-1 rounded-lg bg-[#059669] hover:brightness-105 disabled:opacity-75 px-3 text-xs font-medium text-white cursor-pointer whitespace-nowrap shrink-0"
          >
            <Sparkles className={`h-3.5 w-3.5 text-white shrink-0 ${isAnalyzing ? 'animate-spin' : ''}`} />
            <span>Scan</span>
          </button>
        </div>

        {/* Row 2: Free Scans Quota + Voice Control + Pro Plan */}
        <div className="flex items-center justify-between gap-1.5 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            {aiPlan.isPro ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-medium text-[#059669] dark:text-emerald-400 whitespace-nowrap">
                <Crown className="h-3 w-3 text-[#059669] dark:text-emerald-400" />
                <span>PRO AI · Unlimited</span>
              </span>
            ) : (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium whitespace-nowrap ${
                  remainingFreeScans === 0
                    ? 'bg-rose-50 dark:bg-rose-500/15 text-[#E11D48] dark:text-rose-400'
                    : 'bg-slate-100 dark:bg-[#0F172A] text-slate-600 dark:text-slate-300'
                }`}
              >
                <span>Scans Left: {remainingFreeScans}/{FREE_DAILY_AI_SCANS}</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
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
              className="inline-flex h-7 items-center justify-center gap-1 rounded-lg bg-slate-100 dark:bg-[#0F172A] hover:bg-slate-200/80 dark:hover:bg-slate-800 px-2 text-[11px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Volume2 className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden min-[380px]:inline">Voice</span>
            </button>

            <button
              type="button"
              onClick={() => setPricingModalOpen(true)}
              className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[10.5px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                aiPlan.isPro
                  ? 'bg-emerald-50 dark:bg-emerald-500/15 text-[#059669] dark:text-emerald-400 hover:bg-emerald-100'
                  : 'bg-blue-50 dark:bg-blue-500/15 text-[#1D4ED8] dark:text-blue-400 hover:bg-blue-100'
              }`}
            >
              <Crown className="h-3 w-3 shrink-0" />
              <span>{aiPlan.isPro ? 'Pro Plan ✓' : 'Pro Plan'}</span>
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
                className={`flex items-center justify-between gap-1 rounded-lg border px-1.5 py-1 text-[10px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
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
          className="grid grid-cols-6 gap-1 bg-slate-100 dark:bg-[#0F172A] rounded-xl p-1"
        >
          {AI_TIMEFRAMES.map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => handleSelectTimeframe(tf)}
              className={`rounded-lg py-1 text-[11px] font-medium cursor-pointer uppercase whitespace-nowrap text-center transition-colors ${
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

      {/* 2. Compact AI Candlestick Chart Stage */}
      <div
        style={{ touchAction: 'none' }}
        className="relative w-full max-w-full flex-1 min-h-[155px] max-h-[29dvh] md:max-h-[42dvh] rounded-2xl border border-slate-200 dark:border-[#334155] bg-white dark:bg-[#060911] overflow-clip touch-none select-none shadow-[var(--vp-card-shadow)]"
      >
        <div
          ref={chartContainerRef}
          style={{ touchAction: 'none' }}
          onMouseDown={(e) => {
            if (e.button === 0) {
              isMouseDraggingRef.current = true;
              isInteractingRef.current = true;
            }
          }}
          onMouseMove={() => {
            if (isMouseDraggingRef.current) {
              overlayRedrawRef.current?.();
            }
          }}
          onMouseUp={() => {
            isMouseDraggingRef.current = false;
            isInteractingRef.current = false;
            overlayRedrawRef.current?.();
          }}
          className="smc-chart-host touch-none select-none absolute inset-0 w-full h-full overflow-clip"
        />

        <ChartCanvasOverlay
          redrawRef={overlayRedrawRef}
          chart={chartApiRef.current}
          candleSeries={candleSeriesRef.current}
          candles={candles}
          candlesRef={candlesRef}
          onTapAiEntry={handleExecuteAiTrade}
          symbol={symbol}
          timeframe={timeframe}
          structure={null}
          autoDrawings={EMPTY_AUTO_DRAWINGS}
          selectedAutoDrawingId={null}
          bbUpper={EMPTY_NUM_ARRAY}
          bbLower={EMPTY_NUM_ARRAY}
          showBollinger={false}
          showVolumeProfile={false}
          showSupportResistance={false}
          showPatterns={false}
          showSwingLabels={false}
          showBosChoch={false}
          showKeyLevels={false}
          showLiquidityPools={false}
          showLiquidityHeatmap={true}
          showFibWaves={false}
          showGhostCandles={false}
          aiTradeSetup={{
            actionable: vipSignal.actionable,
            direction: vipSignal.direction,
            entry: vipSignal.entry,
            sl: vipSignal.sl,
            tp1: vipSignal.tp1,
            tp2: vipSignal.tp2,
            isLocked: isSignalLocked,
          }}
          precision={activeAssetSpec.precision}
          themeMode={themeMode}
          livePrice={latestClose}
          livePriceRef={livePriceRef}
          isBullTick={isBullBar}
          isBullTickRef={isBullTickRef}
          simMode={simMode}
          hideBidAskLines={true}
        />

        {/* 1.5-Second Intelligent AI Scanning Confirmation Overlay */}
        {isAnalyzing && (
          <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center bg-slate-900/20 backdrop-blur-[1px] animate-fadeIn">
            <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200 dark:border-[#334155] bg-white/95 dark:bg-[#1E293B]/95 px-4 py-2.5 shadow-xl">
              <Sparkles className="h-4 w-4 animate-spin text-[#2563EB] shrink-0" />
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-slate-900 dark:text-slate-100">
                    Analyzing Ultra-Max Confluence...
                  </span>
                  <span className="h-2 w-2 rounded-full bg-[#059669] animate-ping shrink-0" />
                </div>
                <p className="text-[10.5px] font-normal text-slate-500 dark:text-slate-400">
                  HTF 1H/4H, Sweep, MSS, SMT, OTE/FVG, CVD &amp; Killzone
                </p>
              </div>
            </div>
          </div>
        )}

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

        {/* Anti-Overlap Right Y-Axis Price Labels (Live Price vs AI Entry / SL / TP 1 / TP 2) */}
        <AiAxisBadgesOverlay
          syncRef={axisSyncRef}
          chart={chartApiRef.current}
          candleSeries={candleSeriesRef.current}
          symbol={symbol}
          simMode={simMode}
          livePrice={latestClose}
          livePriceRef={livePriceRef}
          isBullBar={isBullBar}
          isBullTickRef={isBullTickRef}
          actionable={vipSignal.actionable}
          entryPrice={vipSignal.entry}
          slPrice={vipSignal.sl}
          tp1Price={vipSignal.tp1}
          tp2Price={vipSignal.tp2}
          isLocked={isSignalLocked}
          precision={activeAssetSpec.precision}
          onTapAiEntry={handleExecuteAiTrade}
        />

        {/* High-Contrast Floating Data Grid Tooltip for Hovered Candle OHLC & Range */}
        <ChartCrosshairTooltip
          chart={chartApiRef.current}
          candleSeries={candleSeriesRef.current}
          candles={candles}
          precision={activeAssetSpec.precision}
          containerRef={chartContainerRef}
        />

        {/* Bottom-Left Candle Close Countdown & Live Snap Pill Positioned Clearly Above Time Axis */}
        <div className="absolute bottom-8 left-2 z-20 flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-[#334155] bg-white/95 dark:bg-[#1E293B]/95 px-2.5 py-1 text-[10.5px] font-mono-tabular font-medium text-slate-700 dark:text-slate-200 shadow-sm">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isMarketOpenForSymbol(symbol) ? 'bg-[#059669] animate-pulse' : 'bg-slate-400'
            }`}
          />
          <span ref={countdownTextRef}>
            {isMarketOpenForSymbol(symbol) ? `Close ${formatMmSs(getCandleRemainingSec(timeframe))}` : 'CLOSED'}
          </span>
          <button
            type="button"
            onClick={() => fitRecentCandles()}
            aria-label="Snap to live candle"
            className="ml-1 rounded-md bg-slate-100 dark:bg-[#0F172A] px-1.5 py-0.5 text-[10px] font-medium text-[#1D4ED8] dark:text-blue-400 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
          >
            Live
          </button>
        </div>

        {/* Floating Bottom-Right 'Reset / Live →' Pill When Scrolled Into History */}
        {isScrolledHistory && (
          <button
            type="button"
            onClick={() => fitRecentCandles()}
            aria-label="Reset zoom and jump to live candle"
            className="vp-pill-btn absolute bottom-8 right-[86px] z-20 inline-flex items-center gap-1 rounded-full border border-slate-200 dark:border-[#334155] bg-white/95 dark:bg-[#1E293B]/95 px-3 py-1 text-[11px] font-medium text-slate-800 dark:text-slate-100 shadow-md backdrop-blur-md hover:bg-slate-900 hover:text-white cursor-pointer whitespace-nowrap"
          >
            <span>Reset / Live →</span>
          </button>
        )}
      </div>

      {/* 3. Clean Compact AI Analysis Signal Card Directly Below Chart */}
      <section
        aria-label="AI Analysis Signal Card"
        className="shrink-0 rounded-2xl border border-slate-200 dark:border-[#334155] bg-white dark:bg-[#1E293B] px-2.5 sm:px-3.5 py-2 shadow-[var(--vp-card-shadow)] space-y-1.5"
      >
        {/* Top Header Row: Signal Direction, AI Confidence Pill & Live Status */}
        <div className="flex items-center justify-between gap-1.5 flex-wrap overflow-visible">
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            <span
              className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] sm:text-xs font-medium text-white whitespace-nowrap shrink-0"
              style={{
                backgroundColor:
                  !vipSignal.actionable || vipSignal.direction === 'WAIT'
                    ? '#475569'
                    : vipSignal.direction === 'BUY'
                      ? '#059669'
                      : '#E11D48',
              }}
            >
              {!vipSignal.actionable || vipSignal.direction === 'WAIT'
                ? vipSignal.verdictLabel || 'WAITING FOR 4/7 CONFLUENCE'
                : vipSignal.verdictLabel}
            </span>
            <span className="rounded-lg bg-slate-100 dark:bg-[#0F172A] px-2 py-0.5 text-[10.5px] font-mono-tabular font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
              {vipSignal.winRatePct}% Conf · {vipSignal.confluenceCount}/7
            </span>
            <span className="rounded-lg bg-slate-50 dark:bg-[#0F172A]/80 px-2 py-0.5 text-[10.5px] font-mono-tabular font-normal text-slate-600 dark:text-slate-300 whitespace-nowrap">
              {vipSignal.actionable ? `${vipSignal.rrText} RR` : '4/7+ Unlock'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {aiStatus === 'retrying' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-[#0F172A] px-2 py-0.5 text-[10.5px] font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap">
                <RefreshCw className="h-3 w-3 animate-spin" />
                <span>Retry {aiRetryAttempt}/3</span>
              </span>
            )}
            {aiStatus === 'analyzing' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 dark:bg-blue-500/15 px-2 py-0.5 text-[10.5px] font-medium text-[#1D4ED8] dark:text-blue-400 whitespace-nowrap">
                <Sparkles className="h-3 w-3 animate-pulse" />
                <span>Scanning...</span>
              </span>
            )}
            {aiStatus === 'connected' && !isSignalLocked && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-medium text-[#059669] dark:text-emerald-400 whitespace-nowrap">
                <span className="h-1.5 w-1.5 rounded-full bg-[#059669]" />
                <span>
                  {vipSignal.thesisSource === 'gemini'
                    ? 'Gemini Live'
                    : vipSignal.thesisSource === 'groq'
                      ? 'Groq Live'
                      : 'AI Ready'}
                </span>
              </span>
            )}
            {aiStatus === 'error' && (
              <button
                type="button"
                onClick={handleRunAnalysisNow}
                className="inline-flex items-center gap-1 rounded-full bg-rose-50 dark:bg-rose-500/15 px-2 py-0.5 text-[10.5px] font-medium text-[#E11D48] dark:text-rose-400 cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Retry</span>
              </button>
            )}
          </div>
        </div>

        {/* Sleek 2-Line Human-Like AI Market Thesis Box */}
        <div
          aria-label="AI Market Thesis"
          className="rounded-xl border border-slate-200/80 dark:border-[#334155] bg-slate-50 dark:bg-[#0F172A] px-2.5 py-1.5"
        >
          <div className="flex items-center justify-between gap-2 mb-0.5">
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-[#2563EB] dark:text-blue-400">
              <Sparkles className="h-2.5 w-2.5 shrink-0" />
              <span>AI Market Thesis</span>
            </span>
            <span className="text-[9.5px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
              {vipSignal.thesisSource === 'gemini'
                ? 'Gemini Desk'
                : vipSignal.thesisSource === 'groq'
                  ? 'Groq Desk'
                  : 'Quant Desk'}
            </span>
          </div>
          <p className="text-[11px] leading-[1.32] font-normal text-slate-700 dark:text-slate-200 line-clamp-2">
            {isSignalLocked
              ? 'Setup levels and institutional trade thesis paused after daily free limit. Unlock Pro AI for unlimited commentary.'
              : vipSignal.reason}
          </p>
        </div>

        {/* Clean Crisp 7-Layer Ultra-Max Sniper Checklist (Zero Truncation) */}
        {vipSignal.whySignals.length > 0 && (
          <div aria-label="Ultra-Max Confluence Checklist" className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-[10.5px]">
              <span className="font-medium text-slate-700 dark:text-slate-200">Confluence Filters</span>
              <span className="font-mono-tabular font-normal text-slate-500 dark:text-slate-400">
                {vipSignal.confluenceCount}/7 aligned (4/7+ unlocks)
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1">
              {vipSignal.whySignals.map((item, idx) => (
                <div
                  key={item.id}
                  className={`flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] sm:text-[10.5px] font-medium leading-tight whitespace-nowrap ${
                    idx === 6 && vipSignal.whySignals.length === 7 ? 'col-span-2 justify-center' : ''
                  } ${
                    item.passed
                      ? 'bg-emerald-50 dark:bg-emerald-500/15 text-[#059669] dark:text-emerald-400'
                      : 'bg-rose-50 dark:bg-rose-500/15 text-[#E11D48] dark:text-rose-400'
                  }`}
                  title={item.text}
                >
                  <span className="shrink-0 font-bold">{item.passed ? '✓' : '✗'}</span>
                  <span>{item.text}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Clean 4-Column Price Row with Hairline Dividers */}
        <div className="grid grid-cols-4 items-stretch rounded-xl border border-slate-200 dark:border-[#334155] bg-slate-50/70 dark:bg-[#0F172A] divide-x divide-slate-200/80 dark:divide-[#334155] font-mono-tabular overflow-hidden">
          <div className="flex flex-col justify-between px-2 py-1 min-w-0">
            <span className="flex items-center gap-1 text-[9.5px] font-medium uppercase text-slate-500 dark:text-slate-400 whitespace-nowrap">
              <span className="h-1.5 w-1.5 rounded-full bg-[#2563EB] shrink-0" />
              ENTRY
            </span>
            <span className="block text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
              {vipSignal.actionable && vipSignal.entry !== null
                ? vipSignal.entry.toFixed(activeAssetSpec.precision)
                : '--.--'}
            </span>
          </div>

          <div className="relative col-span-3 grid grid-cols-3 items-stretch divide-x divide-slate-200/80 dark:divide-[#334155]">
            <div className="flex flex-col justify-between px-2 py-1 min-w-0">
              <span className="flex items-center gap-1 text-[9.5px] font-medium uppercase text-slate-500 dark:text-slate-400 whitespace-nowrap">
                <span className="h-1.5 w-1.5 rounded-full bg-[#E11D48] shrink-0" />
                SL
              </span>
              <span
                className={`block text-xs font-medium text-slate-900 dark:text-slate-100 truncate ${
                  isSignalLocked && vipSignal.actionable ? 'blur-[6px] select-none opacity-45' : ''
                }`}
              >
                {vipSignal.actionable && vipSignal.sl !== null
                  ? vipSignal.sl.toFixed(activeAssetSpec.precision)
                  : '--.--'}
              </span>
            </div>

            <div className="flex flex-col justify-between px-2 py-1 min-w-0">
              <span className="flex items-center gap-1 text-[9.5px] font-medium uppercase text-slate-500 dark:text-slate-400 whitespace-nowrap">
                <span className="h-1.5 w-1.5 rounded-full bg-[#059669] shrink-0" />
                TP 1
              </span>
              <span
                className={`block text-xs font-medium text-slate-900 dark:text-slate-100 truncate ${
                  isSignalLocked && vipSignal.actionable ? 'blur-[6px] select-none opacity-45' : ''
                }`}
              >
                {vipSignal.actionable && vipSignal.tp1 !== null
                  ? vipSignal.tp1.toFixed(activeAssetSpec.precision)
                  : '--.--'}
              </span>
            </div>

            <div className="flex flex-col justify-between px-2 py-1 min-w-0">
              <span className="flex items-center gap-1 text-[9.5px] font-medium uppercase text-slate-500 dark:text-slate-400 whitespace-nowrap">
                <span className="h-1.5 w-1.5 rounded-full bg-[#059669] shrink-0" />
                TP 2
              </span>
              <span
                className={`block text-xs font-medium text-slate-900 dark:text-slate-100 truncate ${
                  isSignalLocked && vipSignal.actionable ? 'blur-[6px] select-none opacity-45' : ''
                }`}
              >
                {vipSignal.actionable && vipSignal.tp2 !== null
                  ? vipSignal.tp2.toFixed(activeAssetSpec.precision)
                  : '--.--'}
              </span>
            </div>

            {isSignalLocked && vipSignal.actionable && (
              <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/85 dark:bg-[#0F172A]/85 backdrop-blur-md px-2">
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

        {/* Compact Auto-Risk (1% / 2%) Lot & BE+Partial Rules + Execute CTA Row */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
          <div className="flex items-center justify-between sm:justify-start gap-2 flex-wrap">
            <div
              role="group"
              aria-label="Auto-Risk Percentage"
              className="inline-flex items-center rounded-lg border border-slate-200 dark:border-[#334155] bg-slate-100 dark:bg-[#0F172A] p-0.5 text-[10px] font-medium"
            >
              <span className="px-1.5 text-slate-500 dark:text-slate-400 whitespace-nowrap">Risk</span>
              {([1, 2] as const).map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setRiskPct(pct)}
                  className={`rounded-md px-1.5 py-0.5 font-mono-tabular cursor-pointer transition-colors whitespace-nowrap ${
                    riskPct === pct
                      ? 'bg-slate-900 dark:bg-[#2563EB] text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {pct}%
                </button>
              ))}
            </div>
            <span className="font-mono-tabular text-[10.5px] font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap">
              {formattedLotLabel} Lot · ${activeRiskCalc.riskUsd.toFixed(0)} Risk
            </span>
            <span className="text-[9.5px] font-normal text-slate-500 dark:text-slate-400 whitespace-nowrap">
              TP1: 50% + BE · Trails TP2
            </span>
          </div>

          <div className="flex items-center gap-2 sm:justify-end">
            {(execNotice || aiError) && (
              <p className="text-[11px] font-medium text-[#E11D48] dark:text-rose-400 truncate min-w-0 flex-1">
                {execNotice ?? aiError}
              </p>
            )}

            <button
              type="button"
              onClick={handleExecuteAiTrade}
              disabled={!marketStatus.isOpen || (!isSignalLocked && !vipSignal.actionable) || tradeConfirmBusy}
              title={!marketStatus.isOpen ? marketStatus.reopenMessage : undefined}
              className="inline-flex w-full sm:w-auto h-8 sm:h-9 items-center justify-center gap-1.5 rounded-lg px-4 text-xs font-medium text-white cursor-pointer disabled:cursor-not-allowed disabled:opacity-65 whitespace-nowrap shrink-0 transition-all duration-100 hover:brightness-105 active:scale-98"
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
                  <span className="font-medium">WAITING FOR 4/7 CONFLUENCE</span>
                </>
              ) : tradeConfirmBusy ? (
                <>
                  <Check className="h-3.5 w-3.5 text-white" />
                  <span>Trade Confirmed ({formattedLotLabel} Lot)</span>
                </>
              ) : (
                <>
                  <Zap className="h-3.5 w-3.5 text-white" />
                  <span>EXECUTE ENTRY · {vipSignal.direction} ({formattedLotLabel} Lot)</span>
                </>
              )}
            </button>
          </div>
        </div>
        <p className="text-[9.5px] font-normal text-slate-400 dark:text-slate-500 text-center sm:text-right leading-none">
          Paper-trading simulator only — AI signals carry no profit guarantee.
        </p>
      </section>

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

interface AiAxisBadgesOverlayProps {
  syncRef: React.MutableRefObject<((overridePrice?: number, overrideBull?: boolean) => void) | null>;
  chart: IChartApi | null;
  candleSeries: ISeriesApi<'Candlestick', Time> | null;
  symbol: SmcSymbol;
  simMode?: BrokerSimMode;
  livePrice: number | null;
  livePriceRef?: React.MutableRefObject<number | null>;
  isBullBar: boolean;
  isBullTickRef?: React.MutableRefObject<boolean>;
  actionable: boolean;
  entryPrice: number | null;
  slPrice: number | null;
  tp1Price: number | null;
  tp2Price: number | null;
  isLocked: boolean;
  precision: number;
  onTapAiEntry?: () => void;
}

const AiAxisBadgesOverlay: React.FC<AiAxisBadgesOverlayProps> = ({
  syncRef,
  chart,
  candleSeries,
  symbol,
  simMode = 'real',
  livePrice,
  livePriceRef,
  isBullBar,
  isBullTickRef,
  actionable,
  entryPrice,
  slPrice,
  tp1Price,
  tp2Price,
  isLocked,
  precision,
  onTapAiEntry,
}) => {
  const liveBadgeRef = useRef<HTMLDivElement | null>(null);
  const [layout, setLayout] = useState<{
    paneWidth: number;
    scaleWidth: number;
    badges: Array<{
      key: string;
      y: number;
      bg: string;
      textColor: string;
      text: string;
      zIndex: number;
    }>;
  }>({ paneWidth: 0, scaleWidth: 74, badges: [] });

  const staticBadgesRef = useRef<
    Array<{
      key: string;
      y: number;
      bg: string;
      textColor: string;
      text: string;
      zIndex: number;
    }>
  >([]);

  const propsRef = useRef({
    chart,
    candleSeries,
    symbol,
    simMode,
    livePrice,
    isBullBar,
    actionable,
    entryPrice,
    slPrice,
    tp1Price,
    tp2Price,
    isLocked,
    precision,
    onTapAiEntry,
  });
  propsRef.current = {
    chart,
    candleSeries,
    symbol,
    simMode,
    livePrice,
    isBullBar,
    actionable,
    entryPrice,
    slPrice,
    tp1Price,
    tp2Price,
    isLocked,
    precision,
    onTapAiEntry,
  };

  const syncLiveBadgeDom = useCallback(
    (
      paneWidth: number,
      paneHeight: number,
      scaleWidth: number,
      overridePrice?: number,
      overrideBull?: boolean
    ) => {
      const el = liveBadgeRef.current;
      if (!el) return;
      const p = propsRef.current;
      const s = p.candleSeries;
      const lp = overridePrice ?? livePriceRef?.current ?? p.livePrice;
      const bull = overrideBull ?? isBullTickRef?.current ?? p.isBullBar;

      const hideAll = () => {
        if (el.style.display !== 'none') el.style.display = 'none';
      };

      if (!s || lp === null || !Number.isFinite(lp) || paneWidth <= 0 || paneHeight <= 0 || scaleWidth < 24) {
        hideAll();
        return;
      }

      const rawY = s.priceToCoordinate(lp);
      if (rawY === null || !Number.isFinite(Number(rawY))) {
        hideAll();
        return;
      }

      const minTop = 10;
      const maxTop = Math.max(24, paneHeight - 10);
      const MIN_GAP = 20;
      let y = Math.max(minTop, Math.min(maxTop, Number(rawY)));
      const occupiedYs: number[] = staticBadgesRef.current.map((b) => b.y);
      const collidesAt = (cand: number, ys: number[], gap = MIN_GAP) =>
        ys.some((used) => Math.abs(used - cand) < gap);

      if (collidesAt(y, occupiedYs)) {
        for (let step = 1; step <= 8; step += 1) {
          const up = y - step * MIN_GAP;
          if (up >= minTop && !collidesAt(up, occupiedYs)) {
            y = up;
            break;
          }
          const down = y + step * MIN_GAP;
          if (down <= maxTop && !collidesAt(down, occupiedYs)) {
            y = down;
            break;
          }
        }
      }

      const left = Math.floor(paneWidth) + 2;
      const badgeW = Math.max(42, Math.min(scaleWidth - 3, scaleWidth - 4));
      const wStr = `${badgeW}px`;
      const nextTransform = `translate3d(${left}px, ${Math.round(y - 8)}px, 0)`;
      const nextBg = bull ? '#10B981' : '#F43F5E';
      const nextTxt = lp.toFixed(p.precision);

      if (el.style.display !== 'flex') el.style.display = 'flex';
      if (el.style.transform !== nextTransform) el.style.transform = nextTransform;
      if (el.style.width !== wStr) el.style.width = wStr;
      if (el.style.backgroundColor !== nextBg) el.style.backgroundColor = nextBg;
      if (el.textContent !== nextTxt) el.textContent = nextTxt;
    },
    [livePriceRef, isBullTickRef]
  );

  const lastLayoutSigRef = useRef<string>('');
  const recompute = useCallback(
    (overridePrice?: number, overrideBull?: boolean) => {
      const p = propsRef.current;
      const c = p.chart;
      const s = p.candleSeries;
      if (!c || !s) return;
      const pane = c.paneSize(0);
      const scaleWidth = c.priceScale('right').width();
      if (!pane || pane.width <= 0 || pane.height <= 0 || scaleWidth < 24) return;

      const minTop = 10;
      const maxTop = Math.max(24, pane.height - 10);
      const MIN_GAP = 20;
      const placed: Array<{
        key: string;
        y: number;
        bg: string;
        textColor: string;
        text: string;
        zIndex: number;
      }> = [];

      const candidates: Array<{
        key: string;
        price: number;
        bg: string;
        textColor: string;
        text: string;
        zIndex: number;
      }> = [];

      if (p.actionable && p.entryPrice !== null) {
        candidates.push({
          key: 'ai-entry',
          price: p.entryPrice,
          bg: '#2563EB',
          textColor: '#FFFFFF',
          text: `${p.entryPrice.toFixed(p.precision)}`,
          zIndex: 27,
        });

        if (!p.isLocked && p.slPrice !== null && p.tp1Price !== null && p.tp2Price !== null) {
          candidates.push(
            {
              key: 'ai-sl',
              price: p.slPrice,
              bg: '#F43F5E',
              textColor: '#FFFFFF',
              text: p.slPrice.toFixed(p.precision),
              zIndex: 26,
            },
            {
              key: 'ai-tp1',
              price: p.tp1Price,
              bg: '#10B981',
              textColor: '#FFFFFF',
              text: p.tp1Price.toFixed(p.precision),
              zIndex: 26,
            },
            {
              key: 'ai-tp2',
              price: p.tp2Price,
              bg: '#047857',
              textColor: '#FFFFFF',
              text: p.tp2Price.toFixed(p.precision),
              zIndex: 26,
            }
          );
        }
      }

      const rawItems = candidates
        .map((item) => {
          if (!Number.isFinite(item.price)) return null;
          const coord = s.priceToCoordinate(item.price);
          if (coord === null || !Number.isFinite(Number(coord))) return null;
          const rawY = Number(coord);
          if (rawY < -14 || rawY > pane.height + 14) return null;
          return {
            ...item,
            y: Math.max(minTop, Math.min(maxTop, rawY)),
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
        .sort((a, b) => a.y - b.y);

      for (let i = 1; i < rawItems.length; i += 1) {
        if (rawItems[i].y - rawItems[i - 1].y < MIN_GAP) {
          rawItems[i].y = rawItems[i - 1].y + MIN_GAP;
        }
      }
      if (rawItems.length > 0 && rawItems[rawItems.length - 1].y > maxTop) {
        rawItems[rawItems.length - 1].y = maxTop;
        for (let i = rawItems.length - 2; i >= 0; i -= 1) {
          if (rawItems[i + 1].y - rawItems[i].y < MIN_GAP) {
            rawItems[i].y = Math.max(minTop, rawItems[i + 1].y - MIN_GAP);
          }
        }
      }

      for (const item of rawItems) {
        placed.push({
          key: item.key,
          y: item.y,
          bg: item.bg,
          textColor: item.textColor,
          text: item.text,
          zIndex: item.zIndex,
        });
      }

      staticBadgesRef.current = placed;
      const pw = Math.floor(pane.width);
      const sw = Math.floor(scaleWidth);
      syncLiveBadgeDom(pw, pane.height, sw, overridePrice, overrideBull);

      const nextSig = `${pw}:${sw}:${placed.map((b) => `${b.key}:${Math.round(b.y)}:${b.bg}:${b.text}`).join('|')}`;
      if (lastLayoutSigRef.current === nextSig) return;
      lastLayoutSigRef.current = nextSig;

      setLayout({
        paneWidth: pw,
        scaleWidth: sw,
        badges: placed,
      });
    },
    [syncLiveBadgeDom]
  );

  useEffect(() => {
    syncRef.current = recompute;
    recompute();
    return () => {
      if (syncRef.current === recompute) syncRef.current = null;
    };
  }, [syncRef, recompute, chart, candleSeries, symbol, simMode, actionable, entryPrice, slPrice, tp1Price, tp2Price, isLocked, precision]);

  const badgeW = Math.max(42, Math.min(layout.scaleWidth - 3, layout.scaleWidth - 4));

  return (
    <div className="pointer-events-none absolute inset-0 z-[28] overflow-hidden">
      {layout.paneWidth > 0 &&
        layout.badges.map((b) =>
          b.key === 'ai-entry' && onTapAiEntry ? (
            <button
              key={b.key}
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onTapAiEntry();
              }}
              aria-label="Execute AI Setup at Locked Entry"
              style={{
                transform: `translate3d(${layout.paneWidth + 2}px, ${Math.round(b.y - 8)}px, 0)`,
                width: `${badgeW}px`,
                backgroundColor: b.bg,
                color: b.textColor,
                zIndex: b.zIndex,
                boxShadow: '0 0 0 1.5px var(--vp-surface)',
              }}
              className="pointer-events-auto cursor-pointer absolute top-0 left-0 flex h-[16px] items-center justify-center rounded-[3px] px-0.5 font-mono-tabular text-[8px] font-medium leading-none whitespace-nowrap hover:brightness-105 active:scale-95"
            >
              {b.text}
            </button>
          ) : (
            <div
              key={b.key}
              style={{
                transform: `translate3d(${layout.paneWidth + 2}px, ${Math.round(b.y - 8)}px, 0)`,
                width: `${badgeW}px`,
                backgroundColor: b.bg,
                color: b.textColor,
                zIndex: b.zIndex,
                boxShadow: '0 0 0 1.5px var(--vp-surface)',
              }}
              className="pointer-events-none absolute top-0 left-0 flex h-[16px] items-center justify-center rounded-[3px] px-0.5 font-mono-tabular text-[8px] font-medium leading-none whitespace-nowrap"
            >
              {b.text}
            </div>
          )
        )}
      <div
        ref={liveBadgeRef}
        style={{
          color: '#FFFFFF',
          zIndex: 28,
          boxShadow: '0 0 0 1.5px var(--vp-surface)',
          display: 'none',
        }}
        className="pointer-events-none absolute top-0 left-0 flex h-[16px] items-center justify-center rounded-[3px] px-0.5 font-mono-tabular text-[8px] font-medium leading-none whitespace-nowrap will-change-transform"
      />
    </div>
  );
};
