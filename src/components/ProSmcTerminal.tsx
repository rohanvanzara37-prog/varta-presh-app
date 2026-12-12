import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BaselineSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  TrackingModeExitMode,
  createChart,
  createSeriesMarkers,
  type AutoscaleInfo,
  type CandlestickData,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  ChevronDown,
  Columns2,
  Copy,
  Crosshair,
  Eye,
  EyeOff,
  Layers,
  Maximize2,
  Minimize2,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Ruler,
  Settings,
  Share2,
  SkipForward,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type { MarketAsset, ThemeMode } from '../types/news';
import {
  DEMO_SYMBOL_SPECS,
  calcLotsForDollarRisk,
  calcPositionPnl,
  formatUsd,
  getBidAskPrices,
  triggerHaptic,
  type BrokerSimMode,
  type DemoAccountMetrics,
  type DemoClosedTrade,
  type DemoLimitOrder,
  type DemoPosition,
  type TrailingMode,
} from '../utils/demoAccount';
import {
  analyzeChartStructure,
  calcBollingerSeries,
  calcCvdFootprintEngine,
  calcEmaSeries,
  calcMacdSeries,
  calcMarketCipherEngine,
  calcOrbAndExhaustion,
  calcPredictiveBiasSummary,
  calcRsiSeries,
  calcStochRsiSeries,
  computeMultiTimeframeTrend,
  computeOmyeSnapshot,
  sanitizeCandles,
  type AiScalpAnalysisState,
  type ChartStructureOverlayData,
  type CvdFootprintSummary,
  type HtfTrendSummary,
  type LiveTickDeltaEntry,
  type OmyeEngineState,
  type OrbExhaustionOutput,
  type PredictiveBiasSummary,
  type SmcAnalysisState,
  type TerminalCandle,
} from '../utils/chartAnalysis';
import { LotSizePopup } from './LotSizePopup';
import { MarketSelectorModal } from './MarketSelectorModal';
import {
  buildGhostCandles,
  computeElliottWyckoff,
  computeFibConfluence,
  computeKeyLevels,
  computeMtfMatrix,
  computeOrderFlowMetrics,
  computeZoneMitigations,
  detectLiquidityPools,
  detectSpikeCatalysts,
  evaluateBreakoutVsFakeout,
  toHeikinAshi,
  type ChartDrawingItem,
  type ChartVisualMode,
  type DrawingToolType,
} from '../utils/institutionalEngine';
import {
  loadCachedCalendarEvents,
  saveCachedCalendarEvents,
  type FallbackCalendarEvent,
} from '../utils/newsCalendarFallback';
import { apiUrl, wsUrl } from '../utils/apiConfig';
import { AUTO_DRAW_CATEGORIES_META, type AutoDrawingItem } from '../utils/autoDrawingsEngine';
import {
  computeAndPublishUnifiedSignal,
  computeSwingSupportResistance,
  getUnifiedSignal,
  subscribeUnifiedSignal,
  toUnifiedAiScalpState,
  type GoldBotSignalOutput,
} from '../utils/goldBotEngine';
import { useAutoChartDrawingEditor } from '../hooks/useAutoChartDrawingEditor';
import { AutoDrawingEditBar } from './AutoDrawingEditBar';
import { ChartCanvasOverlay } from './ChartCanvasOverlay';
import { ChartSettingsModal } from './ChartSettingsModal';
import {
  getLatestBusPrices,
  publishSymbolTickDirect,
} from '../utils/liveTickBus';
import {
  FRIDAY_REAL_CLOSE_GOLD,
  getMarketStatusInfo,
  isMarketOpenForSymbol,
} from '../utils/marketHours';

const EMPTY_CHART_AUTO_DRAWINGS: AutoDrawingItem[] = [];

export type { OmyeEngineState, SmcAnalysisState, ZoneRange } from '../utils/chartAnalysis';

export type SmcSymbol =
  | 'XAUUSD'
  | 'EURUSD'
  | 'GBPUSD'
  | 'USDJPY'
  | 'AUDUSD'
  | 'USDCAD'
  | 'XAGUSD'
  | 'USOIL'
  | 'US500'
  | 'US30'
  | 'NAS100'
  | 'NIFTY50'
  | 'BANKNIFTY'
  | 'AAPL'
  | 'TSLA'
  | 'NVDA'
  | 'MSFT'
  | 'AMZN'
  | 'META'
  | 'RELIANCE'
  | 'TCS'
  | 'HDFCBANK'
  | 'INFY'
  | 'TATAMOTORS'
  | 'BTCUSDT'
  | 'ETHUSDT'
  | 'SOLUSDT'
  | 'BNBUSDT'
  | 'XRPUSDT';

export type SmcTimeframe = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1d' | '1w';

export interface ExecuteOrderOptions {
  executionPrice?: number;
  tp?: number;
  tp2?: number;
  sl?: number;
  trailingMode?: TrailingMode;
  autoBreakeven?: boolean;
  partialAtTp1?: boolean;
  note?: string;
}

export interface SmcTelemetrySnapshot {
  symbol: SmcSymbol;
  timeframe: SmcTimeframe;
  price: number | null;
  latestBarTime?: number;
  countdown?: string;
  smc: SmcAnalysisState | null;
  omye: OmyeEngineState | null;
}

interface ProSmcTerminalProps {
  externalTvSymbol?: string;
  onSelectTvSymbol?: (tvSymbol: string) => void;
  onTelemetryChange?: (snapshot: SmcTelemetrySnapshot) => void;
  themeMode?: ThemeMode;
  onChangeThemeMode?: (mode: ThemeMode) => void;
  demoPositions?: DemoPosition[];
  demoPendingOrders?: DemoLimitOrder[];
  demoHistory?: DemoClosedTrade[];
  demoMetrics?: DemoAccountMetrics;
  demoDefaultLot?: number;
  simMode?: BrokerSimMode;
  marginCallActive?: boolean;
  onExecuteDemoOrder?: (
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
  onCancelLimitOrder?: (orderId: string) => void;
  onCloseDemoPosition?: (positionId: string) => void;
  onPartialCloseDemoPosition?: (positionId: string, pct: 0.25 | 0.5) => void;
  onReverseDemoPosition?: (positionId: string) => void;
  onHedgeDemoPosition?: (positionId: string) => void;
  onCloseProfitablePositions?: () => void;
  onCloseLosingPositions?: () => void;
  onCloseAllPositions?: () => void;
  onUpdateDemoPositionTpSl?: (positionId: string, tp: number | undefined, sl: number | undefined) => void;
  onToggleDemoTrailingStop?: (positionId: string, mode?: TrailingMode) => void;
  onChangeDemoDefaultLot?: (lots: number) => void;
  onResetDemoAccount?: () => void;
  onOpenDemoDrawer?: () => void;
  onLivePriceTick?: (symbol: SmcSymbol, price: number, isBullHint?: boolean) => void;
  marketAssets?: MarketAsset[];
  liveSymbolPrices?: Partial<Record<SmcSymbol, number>>;
  compactMode?: boolean;
  externalSymbol?: SmcSymbol;
  externalTimeframe?: SmcTimeframe;
  initialShowAiSignals?: boolean;
}

function getMarketSessionBadge(nowMs = Date.now()): {
  label: 'Asian' | 'London' | 'NY Open';
  dotColor: string;
  bgColor: string;
  textColor: string;
} {
  const utcHour = new Date(nowMs).getUTCHours();
  if (utcHour >= 13 && utcHour < 22) {
    return { label: 'NY Open', dotColor: '#059669', bgColor: '#ECFDF5', textColor: '#059669' };
  }
  if (utcHour >= 8 && utcHour < 13) {
    return { label: 'London', dotColor: '#2563EB', bgColor: '#EFF6FF', textColor: '#1D4ED8' };
  }
  return { label: 'Asian', dotColor: '#64748B', bgColor: '#F1F5F9', textColor: '#475569' };
}

function getChartThemeOptions(themeMode: ThemeMode, showGrid = true, crosshairActive = false) {
  const isDark = themeMode === 'dark';
  const gridCol = showGrid
    ? isDark
      ? '#1E293B'
      : '#E2E8F0'
    : 'rgba(0, 0, 0, 0)';
  return {
    layout: {
      background: { type: ColorType.Solid, color: isDark ? '#060911' : '#FFFFFF' },
      textColor: isDark ? '#FFFFFF' : '#0F172A',
      fontFamily: '"Inter", "Roboto", -apple-system, BlinkMacSystemFont, sans-serif',
      fontSize: 11,
    },
    grid: {
      vertLines: {
        color: gridCol,
        style: LineStyle.Solid,
      },
      horzLines: {
        color: gridCol,
        style: LineStyle.Solid,
      },
    },
    crosshair: {
      mode: crosshairActive ? CrosshairMode.Normal : CrosshairMode.Hidden,
      vertLine: {
        visible: crosshairActive,
        labelVisible: crosshairActive,
        color: isDark ? 'rgba(96, 165, 250, 0.55)' : 'rgba(15, 23, 42, 0.42)',
        labelBackgroundColor: isDark ? '#0F1626' : '#0F172A',
      },
      horzLine: {
        visible: crosshairActive,
        labelVisible: crosshairActive,
        color: isDark ? 'rgba(96, 165, 250, 0.55)' : 'rgba(15, 23, 42, 0.42)',
        labelBackgroundColor: isDark ? '#0F1626' : '#0F172A',
      },
    },
    timeScale: {
      borderColor: isDark ? 'rgba(255, 255, 255, 0.2)' : '#E2E8F0',
      fixLeftEdge: false,
      fixRightEdge: false,
    },
    rightPriceScale: {
      borderColor: isDark ? 'rgba(255, 255, 255, 0.2)' : '#E2E8F0',
      autoScale: true,
      minimumWidth: 68,
      scaleMargins: { top: 0.08, bottom: 0.08 },
    },
  };
}

function getCandleStyleOptions(_themeMode: ThemeMode) {
  return {
    upColor: '#10B981',
    downColor: '#F43F5E',
    borderUpColor: '#059669',
    borderDownColor: '#E11D48',
    wickUpColor: '#059669',
    wickDownColor: '#E11D48',
    borderVisible: true,
    wickVisible: true,
  };
}

interface SymbolMeta {
  value: SmcSymbol;
  shortLabel: string;
  label: string;
  category: 'Metals & Oil' | 'Forex' | 'Indices' | 'US Stocks' | 'Indian Stocks' | 'Crypto';
  isCrypto: boolean;
  precision: number;
  minMove: number;
}

const SYMBOL_OPTIONS: Array<SymbolMeta & { tvSymbol: string }> = [
  // Metals & Oil
  { value: 'XAUUSD', tvSymbol: 'OANDA:XAUUSD', shortLabel: 'XAU/USD', label: 'XAU/USD · Gold', category: 'Metals & Oil', isCrypto: false, precision: 2, minMove: 0.01 },
  { value: 'XAGUSD', tvSymbol: 'OANDA:XAGUSD', shortLabel: 'XAG/USD', label: 'XAG/USD · Silver', category: 'Metals & Oil', isCrypto: false, precision: 2, minMove: 0.01 },
  { value: 'USOIL', tvSymbol: 'TVC:USOIL', shortLabel: 'USOIL', label: 'USOIL · WTI Crude', category: 'Metals & Oil', isCrypto: false, precision: 2, minMove: 0.01 },
  // Forex
  { value: 'EURUSD', tvSymbol: 'FX:EURUSD', shortLabel: 'EUR/USD', label: 'EUR/USD · Euro', category: 'Forex', isCrypto: false, precision: 4, minMove: 0.0001 },
  { value: 'GBPUSD', tvSymbol: 'FX:GBPUSD', shortLabel: 'GBP/USD', label: 'GBP/USD · Pound', category: 'Forex', isCrypto: false, precision: 4, minMove: 0.0001 },
  { value: 'USDJPY', tvSymbol: 'FX:USDJPY', shortLabel: 'USD/JPY', label: 'USD/JPY · Yen', category: 'Forex', isCrypto: false, precision: 2, minMove: 0.01 },
  { value: 'AUDUSD', tvSymbol: 'FX:AUDUSD', shortLabel: 'AUD/USD', label: 'AUD/USD · Aussie', category: 'Forex', isCrypto: false, precision: 4, minMove: 0.0001 },
  { value: 'USDCAD', tvSymbol: 'FX:USDCAD', shortLabel: 'USD/CAD', label: 'USD/CAD · Loonie', category: 'Forex', isCrypto: false, precision: 4, minMove: 0.0001 },
  // Indices
  { value: 'US500', tvSymbol: 'FOREXCOM:SPXUSD', shortLabel: 'US500', label: 'US500 · S&P 500', category: 'Indices', isCrypto: false, precision: 2, minMove: 0.01 },
  { value: 'US30', tvSymbol: 'TVC:DJI', shortLabel: 'US30', label: 'US30 · Dow Jones', category: 'Indices', isCrypto: false, precision: 2, minMove: 0.1 },
  { value: 'NAS100', tvSymbol: 'PEPPERSTONE:NAS100', shortLabel: 'NAS100', label: 'NAS100 · Nasdaq 100', category: 'Indices', isCrypto: false, precision: 2, minMove: 0.1 },
  { value: 'NIFTY50', tvSymbol: 'NSE:NIFTY', shortLabel: 'NIFTY 50', label: 'NIFTY 50 · India', category: 'Indices', isCrypto: false, precision: 2, minMove: 0.05 },
  { value: 'BANKNIFTY', tvSymbol: 'NSE:BANKNIFTY', shortLabel: 'BANKNIFTY', label: 'BANK NIFTY · India', category: 'Indices', isCrypto: false, precision: 2, minMove: 0.05 },
  // US Stocks
  { value: 'AAPL', tvSymbol: 'NASDAQ:AAPL', shortLabel: 'AAPL', label: 'AAPL · Apple Inc', category: 'US Stocks', isCrypto: false, precision: 2, minMove: 0.01 },
  { value: 'TSLA', tvSymbol: 'NASDAQ:TSLA', shortLabel: 'TSLA', label: 'TSLA · Tesla Inc', category: 'US Stocks', isCrypto: false, precision: 2, minMove: 0.01 },
  { value: 'NVDA', tvSymbol: 'NASDAQ:NVDA', shortLabel: 'NVDA', label: 'NVDA · Nvidia Corp', category: 'US Stocks', isCrypto: false, precision: 2, minMove: 0.01 },
  { value: 'MSFT', tvSymbol: 'NASDAQ:MSFT', shortLabel: 'MSFT', label: 'MSFT · Microsoft', category: 'US Stocks', isCrypto: false, precision: 2, minMove: 0.01 },
  { value: 'AMZN', tvSymbol: 'NASDAQ:AMZN', shortLabel: 'AMZN', label: 'AMZN · Amazon', category: 'US Stocks', isCrypto: false, precision: 2, minMove: 0.01 },
  { value: 'META', tvSymbol: 'NASDAQ:META', shortLabel: 'META', label: 'META · Meta Platforms', category: 'US Stocks', isCrypto: false, precision: 2, minMove: 0.01 },
  // Indian Stocks (NSE)
  { value: 'RELIANCE', tvSymbol: 'NSE:RELIANCE', shortLabel: 'RELIANCE', label: 'RELIANCE · NSE', category: 'Indian Stocks', isCrypto: false, precision: 2, minMove: 0.05 },
  { value: 'TCS', tvSymbol: 'NSE:TCS', shortLabel: 'TCS', label: 'TCS · NSE', category: 'Indian Stocks', isCrypto: false, precision: 2, minMove: 0.05 },
  { value: 'HDFCBANK', tvSymbol: 'NSE:HDFCBANK', shortLabel: 'HDFCBANK', label: 'HDFCBANK · NSE', category: 'Indian Stocks', isCrypto: false, precision: 2, minMove: 0.05 },
  { value: 'INFY', tvSymbol: 'NSE:INFY', shortLabel: 'INFY', label: 'INFY · NSE', category: 'Indian Stocks', isCrypto: false, precision: 2, minMove: 0.05 },
  { value: 'TATAMOTORS', tvSymbol: 'NSE:TATAMOTORS', shortLabel: 'TATAMOTORS', label: 'TATAMOTORS · NSE', category: 'Indian Stocks', isCrypto: false, precision: 2, minMove: 0.05 },
  // Crypto
  { value: 'BTCUSDT', tvSymbol: 'BINANCE:BTCUSDT', shortLabel: 'BTC/USD', label: 'BTC/USD · Bitcoin', category: 'Crypto', isCrypto: true, precision: 2, minMove: 0.01 },
  { value: 'ETHUSDT', tvSymbol: 'BINANCE:ETHUSDT', shortLabel: 'ETH/USD', label: 'ETH/USD · Ethereum', category: 'Crypto', isCrypto: true, precision: 2, minMove: 0.01 },
  { value: 'SOLUSDT', tvSymbol: 'BINANCE:SOLUSDT', shortLabel: 'SOL/USD', label: 'SOL/USD · Solana', category: 'Crypto', isCrypto: true, precision: 2, minMove: 0.01 },
  { value: 'BNBUSDT', tvSymbol: 'BINANCE:BNBUSDT', shortLabel: 'BNB/USD', label: 'BNB/USD · BNB', category: 'Crypto', isCrypto: true, precision: 2, minMove: 0.01 },
  { value: 'XRPUSDT', tvSymbol: 'BINANCE:XRPUSDT', shortLabel: 'XRP/USD', label: 'XRP/USD · Ripple', category: 'Crypto', isCrypto: true, precision: 4, minMove: 0.0001 },
];

const SYMBOL_CATEGORY_ORDER: SymbolMeta['category'][] = [
  'Metals & Oil',
  'Forex',
  'Indices',
  'US Stocks',
  'Indian Stocks',
  'Crypto',
];

const TIMEFRAME_OPTIONS: { value: SmcTimeframe; label: string }[] = [
  { value: '1m', label: '1m' },
  { value: '5m', label: '5m' },
  { value: '15m', label: '15m' },
  { value: '30m', label: '30m' },
  { value: '1h', label: '1H' },
  { value: '4h', label: '4H' },
  { value: '1d', label: '1D' },
  { value: '1w', label: '1W' },
];

const COMPACT_TIMEFRAMES: { value: SmcTimeframe; label: string }[] = [
  { value: '1m', label: '1m' },
  { value: '5m', label: '5m' },
  { value: '15m', label: '15m' },
  { value: '30m', label: '30m' },
  { value: '1h', label: '1H' },
  { value: '4h', label: '4H' },
  { value: '1d', label: '1D' },
];

function mapTvSymbolToSmc(tvSymbol?: string): SmcSymbol | null {
  if (!tvSymbol) return null;
  if (tvSymbol.includes('XAU')) return 'XAUUSD';
  if (tvSymbol.includes('GBPUSD')) return 'GBPUSD';
  if (tvSymbol.includes('USDJPY')) return 'USDJPY';
  if (tvSymbol.includes('AUDUSD')) return 'AUDUSD';
  if (tvSymbol.includes('USDCAD')) return 'USDCAD';
  if (tvSymbol.includes('EUR')) return 'EURUSD';
  if (tvSymbol.includes('XAG')) return 'XAGUSD';
  if (tvSymbol.includes('BANKNIFTY')) return 'BANKNIFTY';
  if (tvSymbol.includes('NIFTY')) return 'NIFTY50';
  if (tvSymbol.includes('NAS100') || tvSymbol.includes('NDX')) return 'NAS100';
  if (tvSymbol.includes('SPX') || tvSymbol.includes('US500')) return 'US500';
  if (tvSymbol.includes('DJI') || tvSymbol.includes('US30')) return 'US30';
  if (tvSymbol.includes('AAPL')) return 'AAPL';
  if (tvSymbol.includes('TSLA')) return 'TSLA';
  if (tvSymbol.includes('NVDA')) return 'NVDA';
  if (tvSymbol.includes('MSFT')) return 'MSFT';
  if (tvSymbol.includes('AMZN')) return 'AMZN';
  if (tvSymbol.includes('META')) return 'META';
  if (tvSymbol.includes('RELIANCE')) return 'RELIANCE';
  if (tvSymbol.includes('TCS')) return 'TCS';
  if (tvSymbol.includes('HDFCBANK')) return 'HDFCBANK';
  if (tvSymbol.includes('INFY')) return 'INFY';
  if (tvSymbol.includes('TATAMOTORS')) return 'TATAMOTORS';
  if (tvSymbol.includes('USOIL')) return 'USOIL';
  if (tvSymbol.includes('BTC')) return 'BTCUSDT';
  if (tvSymbol.includes('ETH')) return 'ETHUSDT';
  if (tvSymbol.includes('SOL')) return 'SOLUSDT';
  if (tvSymbol.includes('BNB')) return 'BNBUSDT';
  if (tvSymbol.includes('XRP')) return 'XRPUSDT';
  return null;
}

function toPureCandle(c: TerminalCandle): CandlestickData<UTCTimestamp> {
  return { time: c.time, open: c.open, high: c.high, low: c.low, close: c.close };
}

const TIMEFRAME_SECONDS: Record<SmcTimeframe, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
  '1w': 604800,
};

export function formatCandleCountdown(
  timeframe: SmcTimeframe,
  latestBarTime?: number,
  nowMs = Date.now(),
  symbol?: SmcSymbol
): string {
  if (symbol && !isMarketOpenForSymbol(symbol, nowMs)) {
    return 'CLOSED';
  }
  const tfSec = TIMEFRAME_SECONDS[timeframe] ?? 900;
  const nowSec = Math.floor(nowMs / 1000);

  let nextCloseSec: number;
  if (timeframe === '1w') {
    const mondayEpochOffset = 345600; // 1970-01-05T00:00:00Z
    const weekStart = Math.floor((nowSec - mondayEpochOffset) / tfSec) * tfSec + mondayEpochOffset;
    nextCloseSec =
      latestBarTime && latestBarTime + tfSec > nowSec && latestBarTime >= weekStart - tfSec
        ? latestBarTime + tfSec
        : weekStart + tfSec;
  } else {
    const bucketStart = Math.floor(nowSec / tfSec) * tfSec;
    nextCloseSec =
      latestBarTime && latestBarTime + tfSec > nowSec && latestBarTime >= bucketStart - tfSec
        ? latestBarTime + tfSec
        : bucketStart + tfSec;
  }

  let remaining = nextCloseSec - nowSec;
  if (remaining <= 0 || remaining > tfSec) {
    remaining = tfSec - (nowSec % tfSec);
    if (remaining <= 0) remaining = tfSec;
  }

  if (remaining >= 86400) {
    const days = Math.floor(remaining / 86400);
    const rem = remaining % 86400;
    const hh = String(Math.floor(rem / 3600)).padStart(2, '0');
    const mm = String(Math.floor((rem % 3600) / 60)).padStart(2, '0');
    const ss = String(rem % 60).padStart(2, '0');
    return `${days}d ${hh}:${mm}:${ss}`;
  }

  if (tfSec >= 3600 || remaining >= 3600) {
    const hh = String(Math.floor(remaining / 3600)).padStart(2, '0');
    const mm = String(Math.floor((remaining % 3600) / 60)).padStart(2, '0');
    const ss = String(remaining % 60).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }

  const mm = String(Math.floor(remaining / 60)).padStart(2, '0');
  const ss = String(remaining % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function alignXauCandlesSmoothly(
  candles: TerminalCandle[],
  targetClose = FRIDAY_REAL_CLOSE_GOLD,
  precision = 2
): { candles: TerminalCandle[]; shift: number } {
  if (candles.length === 0 || !Number.isFinite(targetClose) || targetClose <= 0) {
    return { candles, shift: 0 };
  }
  const latest = candles[candles.length - 1];
  const shift = Number((targetClose - latest.close).toFixed(precision));
  if (Math.abs(shift) <= 0.005 || Math.abs(shift) >= targetClose * 0.25) {
    return { candles, shift: 0 };
  }
  const aligned = candles.map((bar) => ({
    ...bar,
    open: Number((bar.open + shift).toFixed(precision)),
    high: Number((bar.high + shift).toFixed(precision)),
    low: Number((bar.low + shift).toFixed(precision)),
    close: Number((bar.close + shift).toFixed(precision)),
  }));
  return { candles: aligned, shift };
}

const TERMINAL_CANDLES_CACHE_PREFIX = 'tredaura_terminal_candles_v1_';
const terminalCandlesMemoryCache = new Map<string, FetchCandlesResult>();

function resampleCandlesToTf(bars: TerminalCandle[], tfSec: number): TerminalCandle[] {
  if (bars.length === 0 || !Number.isFinite(tfSec) || tfSec <= 0) return [];
  const out: TerminalCandle[] = [];
  for (const bar of bars) {
    const bucket = (Math.floor(Number(bar.time) / tfSec) * tfSec) as UTCTimestamp;
    const prev = out[out.length - 1];
    if (!prev || bucket > prev.time) {
      out.push({
        time: bucket,
        open: prev ? prev.close : bar.open,
        high: Math.max(prev ? prev.close : bar.open, bar.high, bar.close),
        low: Math.min(prev ? prev.close : bar.open, bar.low, bar.close),
        close: bar.close,
        volume: bar.volume ?? 0,
      });
    } else if (bucket === prev.time) {
      prev.high = Math.max(prev.high, bar.high, bar.close);
      prev.low = Math.min(prev.low, bar.low, bar.close);
      prev.close = bar.close;
      if (typeof bar.volume === 'number' && Number.isFinite(bar.volume)) {
        prev.volume = (prev.volume ?? 0) + bar.volume;
      }
    }
  }
  return out;
}

function loadWarmTerminalCandles(
  symbol: SmcSymbol,
  tf: SmcTimeframe,
  tfSec: number,
  prevSymbol: SmcSymbol | null,
  prevCandles: TerminalCandle[]
): FetchCandlesResult | null {
  const key = `${symbol}_${tf}`;
  const mem = terminalCandlesMemoryCache.get(key);
  if (mem && mem.candles.length >= 2) {
    return mem;
  }
  try {
    const raw =
      localStorage.getItem(`${TERMINAL_CANDLES_CACHE_PREFIX}${key}`) ??
      (symbol === 'XAUUSD' ? localStorage.getItem(`tredaura_offline_xau_candles_v1_${tf}`) : null);
    if (raw) {
      const parsed = JSON.parse(raw) as TerminalCandle[];
      if (Array.isArray(parsed) && parsed.length >= 2) {
        return { candles: parsed, hasMore: true };
      }
    }
  } catch {
    // ignore storage read error
  }
  if (prevSymbol === symbol && prevCandles.length >= 2) {
    const resampled = resampleCandlesToTf(prevCandles, tfSec);
    if (resampled.length >= 2) {
      return { candles: resampled, hasMore: true };
    }
  }
  return null;
}

function saveWarmTerminalCandles(symbol: SmcSymbol, tf: SmcTimeframe, result: FetchCandlesResult): void {
  if (result.candles.length === 0) return;
  const key = `${symbol}_${tf}`;
  terminalCandlesMemoryCache.set(key, {
    ...result,
    candles: result.candles.slice(-1200),
  });
  try {
    localStorage.setItem(
      `${TERMINAL_CANDLES_CACHE_PREFIX}${key}`,
      JSON.stringify(result.candles.slice(-260))
    );
  } catch {
    // ignore storage quota error
  }
}

const GOLD_CFD_PARAMS: Record<SmcTimeframe, { interval: string; range: string }> = {
  '1m': { interval: '1m', range: '5d' },
  '5m': { interval: '5m', range: '5d' },
  '15m': { interval: '15m', range: '1mo' },
  '30m': { interval: '30m', range: '1mo' },
  '1h': { interval: '60m', range: '3mo' },
  '4h': { interval: '4h', range: '6mo' },
  '1d': { interval: '1d', range: 'max' },
  '1w': { interval: '1w', range: 'max' },
};

interface FetchCandlesResult {
  candles: TerminalCandle[];
  hasMore: boolean;
  inceptionDate?: string;
  paxgBasis?: number;
  source?: string;
}

async function fetchCandles(
  symbol: SmcSymbol,
  tf: SmcTimeframe,
  signal: AbortSignal,
  opts?: { before?: number; limit?: number }
): Promise<FetchCandlesResult> {
  const goldSpec = GOLD_CFD_PARAMS[tf];
  const reqLimit = Math.min(5500, Math.max(20, opts?.limit ?? 1000));
  const beforeQs = opts?.before ? `&before=${Math.floor(opts.before)}` : '';
  const limitQs = `&limit=${reqLimit}`;

  const endpointsToTry = [
    apiUrl(`/api/klines?symbol=${symbol}&interval=${tf}${beforeQs}${limitQs}`),
    ...(symbol === 'XAUUSD'
      ? [apiUrl(`/api/gold?interval=${goldSpec.interval}&range=${goldSpec.range}${beforeQs}${limitQs}`)]
      : []),
  ];

  const tfSec = TIMEFRAME_SECONDS[tf] ?? 900;

  const meta = SYMBOL_OPTIONS.find((s) => s.value === symbol);
  const canUseDirectBinance = Boolean(meta?.isCrypto);

  for (const endpoint of endpointsToTry) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      try {
        const res = await fetch(endpoint, { signal, cache: 'no-store' });
        if (res.ok) {
          const json = (await res.json()) as {
            source?: string;
            candles?: Array<{
              time: number;
              open: number;
              high: number;
              low: number;
              close: number;
              volume?: number;
            }>;
            hasMore?: boolean;
            inceptionDate?: string;
            paxgBasis?: number;
          };
          if (canUseDirectBinance && json.source === 'fallback') {
            break;
          }
          if (Array.isArray(json.candles)) {
            const cleaned = sanitizeCandles(
              json.candles
                .filter((c) => !opts?.before || c.time < opts.before)
                .map((c) => ({
                  time: c.time as UTCTimestamp,
                  open: c.open,
                  high: c.high,
                  low: c.low,
                  close: c.close,
                  volume: c.volume,
                })),
              tfSec
            );
            if (opts?.before || cleaned.length >= 10) {
              return {
                candles: cleaned,
                hasMore: Boolean(json.hasMore),
                inceptionDate: json.inceptionDate,
                ...(typeof json.source === 'string' ? { source: json.source } : {}),
                ...(typeof json.paxgBasis === 'number' && Number.isFinite(json.paxgBasis)
                  ? { paxgBasis: json.paxgBasis }
                  : {}),
              };
            }
          }
          break;
        }
        if (res.status >= 400 && res.status < 500 && res.status !== 429) {
          break;
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') throw err;
      }
      if (attempt < 2) {
        await new Promise<void>((resolve) => {
          const id = window.setTimeout(resolve, 350 * Math.pow(2, attempt));
          signal.addEventListener(
            'abort',
            () => {
              window.clearTimeout(id);
              resolve();
            },
            { once: true }
          );
        });
      }
    }
  }

  if (!canUseDirectBinance) return { candles: [], hasMore: false };

  const fetchDirectCryptoCandles = async (endTimeMs?: number) => {
    const endQs = endTimeMs !== undefined ? `&endTime=${endTimeMs}` : '';
    const binanceLimit = Math.min(1000, reqLimit);
    const binanceEndpoints = [
      `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${tf}&limit=${binanceLimit}${endQs}`,
      `https://data-api.binance.vision/api/v3/klines?symbol=${symbol}&interval=${tf}&limit=${binanceLimit}${endQs}`,
    ];
    for (const url of binanceEndpoints) {
      try {
        const res = await fetch(url, { signal });
        if (!res.ok) continue;
        const raw = (await res.json()) as [number, string, string, string, string, string][];
        if (!Array.isArray(raw) || raw.length === 0) continue;
        return sanitizeCandles(
          raw.map((d) => ({
            time: Math.floor(d[0] / 1000) as UTCTimestamp,
            open: Number(d[1]),
            high: Number(d[2]),
            low: Number(d[3]),
            close: Number(d[4]),
            volume: Number(d[5]),
          })),
          tfSec
        );
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') throw err;
      }
    }

    const bybitIvMap: Record<string, string> = {
      '1m': '1',
      '3m': '3',
      '5m': '5',
      '15m': '15',
      '30m': '30',
      '1h': '60',
      '4h': '240',
      '1d': 'D',
      '1w': 'W',
    };
    const bybitIv = bybitIvMap[tf] ?? '1';
    const bybitEndQs = endTimeMs !== undefined ? `&end=${endTimeMs}` : '';
    const bybitUrl = `https://api.bybit.com/v5/market/kline?category=spot&symbol=${symbol}&interval=${bybitIv}&limit=${binanceLimit}${bybitEndQs}`;
    try {
      const res = await fetch(bybitUrl, { signal });
      if (res.ok) {
        const json = (await res.json()) as {
          retCode?: number;
          result?: { list?: string[][] };
        };
        const rows = json?.result?.list;
        if (Array.isArray(rows) && rows.length > 0) {
          return sanitizeCandles(
            rows
              .slice()
              .reverse()
              .map((d) => ({
                time: Math.floor(Number(d[0]) / 1000) as UTCTimestamp,
                open: Number(d[1]),
                high: Number(d[2]),
                low: Number(d[3]),
                close: Number(d[4]),
                volume: Number(d[5]),
              })),
            tfSec
          );
        }
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err;
    }

    return null;
  };

  const endMs = opts?.before ? (opts.before - 1) * 1000 : undefined;
  const batch = await fetchDirectCryptoCandles(endMs);
  if (!batch) return { candles: [], hasMore: false };
  const filtered = opts?.before ? batch.filter((c) => c.time < opts.before!) : batch;
  const cleanedDirect = sanitizeCandles(filtered, tfSec);
  return {
    candles: cleanedDirect,
    hasMore: batch.length >= Math.min(1000, reqLimit),
  };
}

function formatTerminalPrice(val: number | null, precision = 2): string {
  if (val === null || !Number.isFinite(val)) return '--.--';
  return val.toFixed(precision);
}

const DRAWINGS_STORAGE_KEY = 'tredaura_drawings_v1';
const TERMINAL_TF_STORAGE_KEY = 'tredaura_terminal_tf_v2';

function loadSavedTimeframe(): SmcTimeframe {
  try {
    const raw = localStorage.getItem(TERMINAL_TF_STORAGE_KEY);
    if (raw && raw in TIMEFRAME_SECONDS) return raw as SmcTimeframe;
  } catch {
    // ignore storage errors
  }
  return '1m';
}

function loadSavedDrawings(): ChartDrawingItem[] {
  try {
    const raw = localStorage.getItem(DRAWINGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 80) : [];
  } catch {
    return [];
  }
}

const ProSmcTerminalInner: React.FC<ProSmcTerminalProps> = ({
  externalTvSymbol,
  onSelectTvSymbol,
  onTelemetryChange,
  themeMode = 'light',
  onChangeThemeMode,
  demoPositions = [],
  demoPendingOrders = [],
  demoHistory = [],
  demoMetrics,
  demoDefaultLot = 0.1,
  simMode = 'real',
  marginCallActive = false,
  onExecuteDemoOrder,
  onPlaceLimitOrder: _onPlaceLimitOrder,
  onCancelLimitOrder,
  onCloseDemoPosition,
  onPartialCloseDemoPosition,
  onReverseDemoPosition,
  onHedgeDemoPosition,
  onCloseProfitablePositions,
  onCloseLosingPositions,
  onCloseAllPositions,
  onUpdateDemoPositionTpSl,
  onToggleDemoTrailingStop,
  onChangeDemoDefaultLot,
  onResetDemoAccount,
  onOpenDemoDrawer,
  onLivePriceTick,
  marketAssets,
  liveSymbolPrices,
  compactMode = false,
  externalSymbol,
  externalTimeframe,
  initialShowAiSignals: _initialShowAiSignals = false,
}) => {
  const [symbol, setSymbol] = useState<SmcSymbol>(() => externalSymbol ?? mapTvSymbolToSmc(externalTvSymbol) ?? 'XAUUSD');
  const [timeframe, setTimeframe] = useState<SmcTimeframe>(() => externalTimeframe ?? loadSavedTimeframe());

  useEffect(() => {
    if (externalSymbol && externalSymbol !== symbol) {
      setSymbol(externalSymbol);
    }
  }, [externalSymbol]);

  useEffect(() => {
    if (externalTimeframe && externalTimeframe !== timeframe) {
      setTimeframe(externalTimeframe);
    }
  }, [externalTimeframe]);
  const [chartVisualMode] = useState<ChartVisualMode>('candles');
  const [focusMode, setFocusMode] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [splitScreen, setSplitScreen] = useState(false);
  const [splitTf, setSplitTf] = useState<SmcTimeframe>('1h');
  const [showMtfMatrix, setShowMtfMatrix] = useState(false);

  const [showSwingLabels, setShowSwingLabels] = useState(false);
  const [showKeyLevels, setShowKeyLevels] = useState(false);
  const [showGhostCandles, setShowGhostCandles] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // On-Chart Technical Indicators & Expanded Drawing Suite
  const [showEma20, setShowEma20] = useState(false);
  const [showEma50, setShowEma50] = useState(false);
  const [showEma200, setShowEma200] = useState(false);
  const [showBollinger, setShowBollinger] = useState(false);
  const [showRsi, setShowRsi] = useState(false);
  const [showVolumeProfile, setShowVolumeProfile] = useState(false);
  const [showSupertrend, setShowSupertrend] = useState(false);
  const [showIchimoku, setShowIchimoku] = useState(false);
  const [showVwapBands, setShowVwapBands] = useState(false);
  const [showMacdStochRsi, setShowMacdStochRsi] = useState(false);
  const [showKillzones, setShowKillzones] = useState(false);
  const [showLuxAlgo, setShowLuxAlgo] = useState(false);
  const [showMarketCipher, setShowMarketCipher] = useState(false);
  const [showCvdFootprint, setShowCvdFootprint] = useState(false);
  const [showBiasOverlay, setShowBiasOverlay] = useState(false);
  const [showLiquidityMagnet, setShowLiquidityMagnet] = useState(false);
  const [showHtfZones, setShowHtfZones] = useState(false);
  const [showOrbExhaustion, setShowOrbExhaustion] = useState(false);
  const [showSmcLite, setShowSmcLite] = useState(false);
  const [showRsiDivergence, setShowRsiDivergence] = useState(false);
  const [fxMenuOpen, setFxMenuOpen] = useState(false);
  const [liveDeltaVersion, setLiveDeltaVersion] = useState(0);
  const [cvdSummary, setCvdSummary] = useState<CvdFootprintSummary | null>(null);
  const [cipherSnapshot, setCipherSnapshot] = useState<{ wt1: number; wt2: number; mf: number } | null>(null);
  const [activeDrawTool, setActiveDrawTool] = useState<DrawingToolType>('none');
  const [userDrawings, setUserDrawings] = useState<ChartDrawingItem[]>(() => loadSavedDrawings());
  const [pendingTrendPoint, setPendingTrendPoint] = useState<{ t1: UTCTimestamp; p1: number } | null>(null);
  const [tradesStripTab, setTradesStripTab] = useState<'open' | 'limits' | 'history' | null>(null);
  const [liveRsi, setLiveRsi] = useState<number | null>(null);
  const [quickOrderNote, setQuickOrderNote] = useState<string | null>(null);
  useEffect(() => {
    if (!quickOrderNote) return;
    const t = window.setTimeout(() => setQuickOrderNote(null), 2600);
    return () => window.clearTimeout(t);
  }, [quickOrderNote]);
  const [customLotInput, setCustomLotInput] = useState<string>(() => demoDefaultLot.toFixed(2));
  const [sessionBadge, setSessionBadge] = useState(() => getMarketSessionBadge());

  // MT5-Style Strictly Toggle-Controlled Crosshair (Default OFF so panning never triggers crosshair)
  const [crosshairEnabled, setCrosshairEnabled] = useState<boolean>(false);
  const crosshairEnabledRef = useRef<boolean>(false);
  crosshairEnabledRef.current = crosshairEnabled;
  const crosshairYRef = useRef<number | null>(null);
  const crosshairPriceRef = useRef<number | null>(null);
  const crosshairLockedRef = useRef<{ time: UTCTimestamp; price: number } | null>(null);
  const isApplyingLockedCrosshairRef = useRef<boolean>(false);
  const activeDrawToolRef = useRef(activeDrawTool);
  activeDrawToolRef.current = activeDrawTool;

  const syncTopCandlePillDom = useCallback((bar: TerminalCandle | undefined) => {
    const el = chartTopCandlePillRef.current;
    if (!el || !bar) return;
    const prec = precisionRef.current;
    const diff = bar.close - bar.open;
    const sign = diff >= 0 ? '+' : '';
    const txt = `${sign}${diff.toFixed(prec)} pts`;
    const clr = diff >= 0 ? '#059669' : '#E11D48';
    if (el.textContent !== txt) el.textContent = txt;
    if (el.style.color !== clr) el.style.color = clr;
  }, []);

  const clearCrosshair = useCallback(() => {
    crosshairLockedRef.current = null;
    try {
      chartApiRef.current?.clearCrosshairPosition();
    } catch {
      // ignore
    }
    crosshairYRef.current = null;
    crosshairPriceRef.current = null;
    const liveBar = latestBarRef.current ?? latestCandlesRef.current[latestCandlesRef.current.length - 1];
    syncTopCandlePillDom(liveBar);
    scheduleOverlayRafRef.current?.();
  }, [syncTopCandlePillDom]);

  const toggleCrosshairMode = useCallback(() => {
    const chart = chartApiRef.current;
    const next = !crosshairEnabledRef.current;
    crosshairEnabledRef.current = next;
    setCrosshairEnabled(next);

    if (!chart) return;
    const themeOpts = getChartThemeOptions(themeMode, showGrid, next);
    try {
      chart.applyOptions({
        crosshair: themeOpts.crosshair,
      });
    } catch {
      // ignore
    }

    if (!next) {
      clearCrosshair();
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
      return;
    }

    // Place crosshair immediately near the center of visible chart just like MT5
    const bars = latestCandlesRef.current;
    const activeSeries =
      chartVisualModeRef.current === 'line' ? lineModeSeriesRef.current : candleSeriesRef.current;
    if (bars.length === 0 || !activeSeries) return;

    let targetIdx = Math.max(0, bars.length - 12);
    const visRange = chart.timeScale().getVisibleLogicalRange();
    if (visRange && Number.isFinite(visRange.from) && Number.isFinite(visRange.to)) {
      const midLogical = Math.round((visRange.from + visRange.to) / 2);
      targetIdx = Math.max(0, Math.min(bars.length - 1, midLogical));
    }
    const midBar = bars[targetIdx] ?? bars[bars.length - 1];
    let targetPrice = midBar.close;
    const paneH = chart.paneSize(0).height || 0;
    if (paneH > 40) {
      const midCoordP = activeSeries.coordinateToPrice(paneH * 0.5);
      if (midCoordP !== null && Number.isFinite(Number(midCoordP))) {
        targetPrice = Number(Number(midCoordP).toFixed(precisionRef.current));
      }
    }

    crosshairLockedRef.current = { time: midBar.time, price: targetPrice };
    isApplyingLockedCrosshairRef.current = true;
    try {
      chart.setCrosshairPosition(targetPrice, midBar.time, activeSeries);
    } catch {
      // ignore
    } finally {
      isApplyingLockedCrosshairRef.current = false;
    }
    const snapYRaw = activeSeries.priceToCoordinate(targetPrice);
    if (snapYRaw !== null && Number.isFinite(Number(snapYRaw))) {
      crosshairYRef.current = Number(snapYRaw);
    }
    crosshairPriceRef.current = targetPrice;
    syncTopCandlePillDom(midBar);
    scheduleOverlayRafRef.current?.();
  }, [clearCrosshair, showGrid, syncTopCandlePillDom, themeMode]);

  // Bar Replay & Full-Screen
  const [replayActive, setReplayActive] = useState(false);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replayIndex, setReplayIndex] = useState(0);
  const [replayTotal, setReplayTotal] = useState(0);
  const [replaySpeed, setReplaySpeed] = useState<1 | 2 | 4>(1);
  const [isFullScreen, setIsFullScreen] = useState(false);

  const [liveQuote, setLiveQuote] = useState<{ symbol: SmcSymbol; price: number } | null>(null);
  const livePrice =
    liveQuote && liveQuote.symbol === symbol && Number.isFinite(liveQuote.price) && liveQuote.price > 0
      ? liveQuote.price
      : null;
  const [isBullTick, setIsBullTick] = useState<boolean>(true);
  const [latestBarSnapshot, setLatestBarSnapshot] = useState<TerminalCandle | null>(null);
  const livePriceRef = useRef<number | null>(null);
  const isBullTickRef = useRef<boolean>(true);
  const latestBarRef = useRef<TerminalCandle | null>(null);
  const onLivePriceTickRef = useRef(onLivePriceTick);
  onLivePriceTickRef.current = onLivePriceTick;
  const demoPositionsRef = useRef(demoPositions);
  demoPositionsRef.current = demoPositions;
  const demoPendingOrdersRef = useRef(demoPendingOrders);
  demoPendingOrdersRef.current = demoPendingOrders;
  const demoMetricsRef = useRef(demoMetrics);
  demoMetricsRef.current = demoMetrics;
  const simModeRef = useRef<BrokerSimMode>(simMode);
  simModeRef.current = simMode;
  const isDepletedRef = useRef<boolean>(false);
  const hdrPriceRef = useRef<HTMLSpanElement | null>(null);
  const fsHdrPriceRef = useRef<HTMLSpanElement | null>(null);
  const sellBtnRef = useRef<HTMLButtonElement | null>(null);
  const sellPriceSpanRef = useRef<HTMLSpanElement | null>(null);
  const buyBtnRef = useRef<HTMLButtonElement | null>(null);
  const buyPriceSpanRef = useRef<HTMLSpanElement | null>(null);
  const fsSellBtnRef = useRef<HTMLButtonElement | null>(null);
  const fsSellPriceSpanRef = useRef<HTMLSpanElement | null>(null);
  const fsBuyBtnRef = useRef<HTMLButtonElement | null>(null);
  const fsBuyPriceSpanRef = useRef<HTMLSpanElement | null>(null);
  const tradesPnlSpanRef = useRef<HTMLSpanElement | null>(null);
  const openPosPnlRefs = useRef<Map<string, HTMLSpanElement>>(new Map());
  const toolbarCandlePillRef = useRef<HTMLSpanElement | null>(null);
  const chartTopCandlePillRef = useRef<HTMLSpanElement | null>(null);
  const headerCountdownSyncRef = useRef<(() => void) | null>(null);
  const tradePnlSyncRef = useRef<(() => void) | null>(null);
  const domSyncRef = useRef<(() => void) | null>(null);

  const [streamStatus, setStreamStatus] = useState<'CONNECTING' | 'LIVE WS' | 'RECONNECTING' | 'CLOSED'>('CONNECTING');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [smc, setSmc] = useState<SmcAnalysisState | null>(null);
  const [structureOverlay, setStructureOverlay] = useState<ChartStructureOverlayData | null>(null);
  const [aiAnalysis, setAiAnalysis] = useState<AiScalpAnalysisState | null>(null);
  const [chartKeySrZones, setChartKeySrZones] = useState<{ support: number; resistance: number } | null>(null);
  const [showAiSignals, setShowAiSignals] = useState<boolean>(false);
  const [layersOpen, setLayersOpen] = useState<boolean>(false);
  const [marketPickerOpen, setMarketPickerOpen] = useState<boolean>(false);
  const [lotPopupOpen, setLotPopupOpen] = useState<boolean>(false);
  const [shareModalOpen, setShareModalOpen] = useState<boolean>(false);
  const [shareCopied, setShareCopied] = useState<boolean>(false);
  const [calendarEvents, setCalendarEvents] = useState<FallbackCalendarEvent[]>(() =>
    loadCachedCalendarEvents()
  );
  const [nowShieldMs, setNowShieldMs] = useState<number>(() => Date.now());
  const [omye, setOmye] = useState<OmyeEngineState | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [dragPreview, setDragPreview] = useState<{ positionId: string; kind: 'tp' | 'sl'; price: number } | null>(null);
  const dragPreviewRef = useRef(dragPreview);
  dragPreviewRef.current = dragPreview;
  const axisBadgeYsRef = useRef<number[]>([]);
  const lastFormattedAxisLiveYRef = useRef<number | null>(null);
  const lastFormattedAxisSpanRef = useRef<number | null>(null);
  const lastAxisFormatRefreshMsRef = useRef<number>(0);
  const splitChartWrapRef = useRef<HTMLDivElement | null>(null);
  const splitChartApiRef = useRef<IChartApi | null>(null);
  const splitSeriesRef = useRef<ISeriesApi<'Candlestick', Time> | null>(null);
  const lineModeSeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const chartVisualModeRef = useRef<ChartVisualMode>(chartVisualMode);
  chartVisualModeRef.current = chartVisualMode;

  const terminalSectionRef = useRef<HTMLElement | null>(null);
  const layersBtnRef = useRef<HTMLButtonElement | null>(null);
  const layersMenuRef = useRef<HTMLDivElement | null>(null);
  const fxBtnRef = useRef<HTMLButtonElement | null>(null);
  const fxMenuRef = useRef<HTMLDivElement | null>(null);
  const htfTrendRef = useRef<HtfTrendSummary | null>(null);
  const savedScrollYRef = useRef<number>(0);
  const lastPriceLineBullRef = useRef<boolean | null>(null);
  const primaryPositionLinesRef = useRef<Array<ReturnType<ISeriesApi<'Candlestick', Time>['createPriceLine']>>>([]);
  const aiSetupLinesRef = useRef<Array<ReturnType<ISeriesApi<'Candlestick', Time>['createPriceLine']>>>([]);
  const chartWrapRef = useRef<HTMLDivElement | null>(null);
  const chartApiRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick', Time> | null>(null);
  const lastCandleSeriesTimeRef = useRef<number | null>(null);
  const lastLineSeriesTimeRef = useRef<number | null>(null);
  const ema20SeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const ema50SeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const ema200SeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const bbUpperSeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const bbBasisSeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const bbLowerSeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const mcPaneIdxRef = useRef<number | null>(null);
  const mcFlowSeriesRef = useRef<ISeriesApi<'Baseline', Time> | null>(null);
  const mcWt1SeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const mcWt2SeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const mcMarkersPluginRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const rsiPaneIdxRef = useRef<number | null>(null);
  const rsiSeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const macdPaneIdxRef = useRef<number | null>(null);
  const macdHistSeriesRef = useRef<ISeriesApi<'Histogram', Time> | null>(null);
  const macdLineSeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const macdSignalSeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const stochKSeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const stochDSeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const liveDeltaMapRef = useRef<Map<number, LiveTickDeltaEntry>>(new Map());
  const lastDeltaVersionBumpMsRef = useRef<number>(0);
  const showCvdFootprintRef = useRef<boolean>(showCvdFootprint);
  showCvdFootprintRef.current = showCvdFootprint;

  const bbUpperPointsRef = useRef<Array<{ time: UTCTimestamp; value: number }>>([]);
  const bbLowerPointsRef = useRef<Array<{ time: UTCTimestamp; value: number }>>([]);
  const fullCandlesRef = useRef<TerminalCandle[]>([]);
  const latestCandlesRef = useRef<TerminalCandle[]>([]);
  const historicalLoadedRef = useRef<boolean>(false);
  const hasMoreHistoryRef = useRef<boolean>(true);
  const apiExhaustedForHistoryRef = useRef<boolean>(false);
  const isLoadingHistoryRef = useRef<boolean>(false);
  const loadMoreHistoryRef = useRef<(() => void) | null>(null);
  const omyeCandlesRef = useRef<TerminalCandle[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const omyeWsRef = useRef<WebSocket | null>(null);
  const replayActiveRef = useRef<boolean>(replayActive);
  const scheduleOverlayRafRef = useRef<(() => void) | null>(null);
  const overlayRedrawRef = useRef<(() => void) | null>(null);
  const countdownSyncRef = useRef<(() => void) | null>(null);
  const tradeOverlaySyncRef = useRef<(() => void) | null>(null);
  const isTouchPanningRef = useRef<boolean>(false);
  const isMouseDraggingRef = useRef<boolean>(false);
  const isDraggingPriceAxisRef = useRef<boolean>(false);
  const manualPriceScaleRef = useRef<boolean>(false);
  const touchPanCooldownUntilRef = useRef<number>(0);
  const isScrolledHistoryRef = useRef<boolean>(false);
  const hasUserInteractedRef = useRef<boolean>(false);
  const shiftOnNewBarRef = useRef<boolean>(true);
  const lockedLogicalRangeRef = useRef<{ from: number; to: number } | null>(null);
  const isProgrammaticRangeRef = useRef<boolean>(false);
  const lastPositionLinesSigRef = useRef<string>('');
  const prevLoadedSymbolRef = useRef<SmcSymbol | null>(null);

  const safeUpdateMainSeriesBar = useCallback((bar: TerminalCandle): boolean => {
    const barTime = Number(bar.time);
    if (!Number.isFinite(barTime) || barTime <= 0) return false;
    const normalizedTime = barTime as UTCTimestamp;

    if (chartVisualModeRef.current === 'line') {
      const ls = lineModeSeriesRef.current;
      if (!ls) return false;
      if (lastLineSeriesTimeRef.current !== null && barTime < lastLineSeriesTimeRef.current) {
        return false;
      }
      try {
        ls.update({ time: normalizedTime, value: bar.close });
        lastLineSeriesTimeRef.current = barTime;
        return true;
      } catch {
        try {
          const data = ls.data();
          const lastItem = data.length > 0 ? data[data.length - 1] : null;
          lastLineSeriesTimeRef.current =
            lastItem && typeof lastItem.time === 'number' ? Number(lastItem.time) : null;
        } catch {
          // ignore
        }
        return false;
      }
    }

    const cs = candleSeriesRef.current;
    if (!cs) return false;
    if (lastCandleSeriesTimeRef.current !== null && barTime < lastCandleSeriesTimeRef.current) {
      return false;
    }
    const safeHigh = Math.max(bar.high, bar.open, bar.close);
    const safeLow = Math.min(bar.low, bar.open, bar.close);
    try {
      cs.update({
        time: normalizedTime,
        open: bar.open,
        high: safeHigh,
        low: safeLow,
        close: bar.close,
      });
      lastCandleSeriesTimeRef.current = barTime;
      return true;
    } catch {
      try {
        const data = cs.data();
        const lastItem = data.length > 0 ? data[data.length - 1] : null;
        lastCandleSeriesTimeRef.current =
          lastItem && typeof lastItem.time === 'number' ? Number(lastItem.time) : null;
      } catch {
        // ignore
      }
      return false;
    }
  }, []);
  const spikeCatalystsMapRef = useRef<Map<number, string>>(new Map());
  const aiAutoscaleLevelsRef = useRef<{
    active: boolean;
    entry: number | null;
    sl: number | null;
    tp1: number | null;
    tp2: number | null;
  }>({
    active: false,
    entry: null,
    sl: null,
    tp1: null,
    tp2: null,
  });

  const hasActiveSymbolPos = demoPositions.some((p) => p.symbol === symbol);
  aiAutoscaleLevelsRef.current = {
    active: Boolean(showAiSignals && !hasActiveSymbolPos && aiAnalysis?.actionable && aiAnalysis.entry !== null),
    entry: aiAnalysis?.entry ?? null,
    sl: aiAnalysis?.sl ?? null,
    tp1: aiAnalysis?.tp1 ?? null,
    tp2: aiAnalysis?.tp2 ?? null,
  };

  const symbolMeta = SYMBOL_OPTIONS.find((s) => s.value === symbol) ?? SYMBOL_OPTIONS[0];
  const marketStatus = useMemo(() => getMarketStatusInfo(symbol), [symbol]);
  const latestBarTime = latestBarSnapshot?.time;
  const precisionRef = useRef<number>(symbolMeta.precision);
  precisionRef.current = symbolMeta.precision;
  const minMoveRef = useRef<number>(symbolMeta.minMove);
  minMoveRef.current = symbolMeta.minMove;
  const timeframeRef = useRef<SmcTimeframe>(timeframe);
  timeframeRef.current = timeframe;
  const symbolRef = useRef<SmcSymbol>(symbol);
  symbolRef.current = symbol;

  useEffect(() => {
    try {
      localStorage.setItem(TERMINAL_TF_STORAGE_KEY, timeframe);
    } catch {
      // ignore storage errors
    }
  }, [timeframe]);

  useEffect(() => {
    const handleRefreshCharts = () => {
      setReloadNonce((n) => n + 1);
    };
    window.addEventListener('tredaura-refresh-charts', handleRefreshCharts);
    return () => window.removeEventListener('tredaura-refresh-charts', handleRefreshCharts);
  }, []);

  useEffect(() => {
    setCustomLotInput(demoDefaultLot.toFixed(2));
  }, [demoDefaultLot]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setSessionBadge(getMarketSessionBadge());
      setNowShieldMs(Date.now());
    }, 15_000);
    return () => window.clearInterval(id);
  }, []);

  // Poll Economic Calendar for High-Impact USD/Gold Volatility Shield
  useEffect(() => {
    let disposed = false;
    const syncCalendar = async () => {
      try {
        const res = await fetch(apiUrl('/api/economic-calendar'), { cache: 'no-store' });
        if (!res.ok || disposed) return;
        const json = (await res.json()) as { events?: FallbackCalendarEvent[]; error?: string };
        if (!json.error && Array.isArray(json.events) && json.events.length > 0 && !disposed) {
          setCalendarEvents(json.events);
          saveCachedCalendarEvents(json.events);
        }
      } catch {
        // retain cached/fallback calendar events
      }
    };
    void syncCalendar();
    const timer = window.setInterval(() => void syncCalendar(), 60_000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, []);

  // Close Layers popover on outside click or Escape
  useEffect(() => {
    if (!layersOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !layersMenuRef.current?.contains(target) &&
        !layersBtnRef.current?.contains(target)
      ) {
        setLayersOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLayersOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [layersOpen]);

  // Close fx Indicators popover on outside click or Escape
  useEffect(() => {
    if (!fxMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !fxMenuRef.current?.contains(target) &&
        !fxBtnRef.current?.contains(target)
      ) {
        setFxMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFxMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [fxMenuOpen]);

  const syncUnifiedFromBars = useCallback(
    (
      bars: TerminalCandle[],
      struct: ChartStructureOverlayData | null,
      htfSummary: HtfTrendSummary | null,
      targetSym: SmcSymbol,
      tf: SmcTimeframe,
      prec: number
    ) => {
      const sr = computeSwingSupportResistance(bars, null, prec);
      setChartKeySrZones(sr);
      const unified = computeAndPublishUnifiedSignal({
        symbol: targetSym,
        timeframe: tf,
        bars,
        precision: prec,
        struct,
        htfSummary,
        keySr: sr,
        livePriceOverride: livePriceRef.current,
      });
      setAiAnalysis(toUnifiedAiScalpState(unified, tf, htfSummary, prec));
      setOmye((prev) => {
        if (!prev) return prev;
        const mappedSig: OmyeEngineState['signal'] =
          unified.trendSide === 'BUY' ? 'STRONG BUY' : unified.trendSide === 'SELL' ? 'STRONG SELL' : 'NEUTRAL';
        return prev.signal === mappedSig ? prev : { ...prev, signal: mappedSig };
      });
      return unified;
    },
    []
  );

  // Keep Chart tab synced 1:1 with the shared GoldBot signal store across tabs
  useEffect(() => {
    const activeKey = `${symbol}:${timeframe}`;
    const applyStoreSignal = (sig: GoldBotSignalOutput) => {
      if (sig.keySupport !== null && sig.keyResistance !== null) {
        setChartKeySrZones({ support: sig.keySupport, resistance: sig.keyResistance });
      }
      setAiAnalysis(toUnifiedAiScalpState(sig, timeframe, htfTrendRef.current, symbolMeta.precision));
      setOmye((prev) => {
        if (!prev) return prev;
        const mappedSig: OmyeEngineState['signal'] =
          sig.trendSide === 'BUY' ? 'STRONG BUY' : sig.trendSide === 'SELL' ? 'STRONG SELL' : 'NEUTRAL';
        return prev.signal === mappedSig ? prev : { ...prev, signal: mappedSig };
      });
    };
    const existing = getUnifiedSignal(activeKey);
    if (existing) applyStoreSignal(existing);
    return subscribeUnifiedSignal((key, sig) => {
      if (key === activeKey) applyStoreSignal(sig);
    });
  }, [symbol, timeframe, symbolMeta.precision]);

  // Multi-Timeframe (15m & 1H) Higher Timeframe Trend Filter for Unified Signal Engine
  useEffect(() => {
    const controller = new AbortController();
    let disposed = false;

    const loadHtf = async () => {
      try {
        const [r15m, r1h] = await Promise.allSettled([
          fetchCandles(symbol, '15m', controller.signal, { limit: 160 }),
          fetchCandles(symbol, '1h', controller.signal, { limit: 160 }),
        ]);
        if (disposed) return;
        const c15m = r15m.status === 'fulfilled' ? r15m.value.candles : [];
        const c1h = r1h.status === 'fulfilled' ? r1h.value.candles : [];
        const nextHtf = computeMultiTimeframeTrend(c15m, c1h, timeframe);
        htfTrendRef.current = nextHtf;
        if (latestCandlesRef.current.length >= 25) {
          const struct = analyzeChartStructure(latestCandlesRef.current, timeframe);
          syncUnifiedFromBars(
            latestCandlesRef.current,
            struct,
            nextHtf,
            symbol,
            timeframe,
            symbolMeta.precision
          );
        }
      } catch {
        // ignore abort/transient errors
      }
    };

    void loadHtf();
    const timer = window.setInterval(() => void loadHtf(), 45_000);
    return () => {
      disposed = true;
      controller.abort();
      window.clearInterval(timer);
    };
  }, [symbol, timeframe, symbolMeta.precision, reloadNonce, syncUnifiedFromBars]);

  useEffect(() => {
    replayActiveRef.current = replayActive;
  }, [replayActive]);

  useEffect(() => {
    onTelemetryChange?.({
      symbol,
      timeframe,
      price: livePriceRef.current ?? livePrice,
      latestBarTime,
      smc,
      omye,
    });
  }, [symbol, timeframe, livePrice, latestBarTime, smc, omye, onTelemetryChange]);

  useEffect(() => {
    const mapped = mapTvSymbolToSmc(externalTvSymbol);
    if (mapped && mapped !== symbol) {
      setSymbol(mapped);
    }
  }, [externalTvSymbol]);

  useEffect(() => {
    const el = chartWrapRef.current;
    if (!el) return;

    const initialChartTheme = getChartThemeOptions(themeMode, showGrid, crosshairEnabledRef.current);
    const initW = Math.max(260, Math.floor(el.clientWidth || window.innerWidth - 16));
    const initH = Math.max(220, Math.floor(el.clientHeight || 300));

    const chart = createChart(el, {
      width: initW,
      height: initH,
      autoSize: false,
      layout: {
        ...initialChartTheme.layout,
        fontSize: 10,
        attributionLogo: false,
      },
      grid: initialChartTheme.grid,
      crosshair: initialChartTheme.crosshair,
      trackingMode: {
        exitMode: TrackingModeExitMode.OnNextTap,
      },
      handleScroll: {
        horzTouchDrag: true,
        vertTouchDrag: true,
        mouseWheel: true,
        pressedMouseMove: true,
      },
      handleScale: {
        mouseWheel: true,
        pinch: false,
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
        ...initialChartTheme.timeScale,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 2,
        barSpacing: 11,
        minBarSpacing: 1.15,
        maxBarSpacing: 24,
        fixLeftEdge: false,
        fixRightEdge: false,
        lockVisibleTimeRangeOnResize: false,
        shiftVisibleRangeOnNewBar: true,
      },
      rightPriceScale: {
        ...initialChartTheme.rightPriceScale,
        visible: true,
        autoScale: true,
        ticksVisible: true,
        entireTextOnly: true,
        alignLabels: true,
        minimumWidth: initW < 400 ? 64 : 74,
        scaleMargins: { top: 0.08, bottom: 0.08 },
      },
    });

    el.style.touchAction = 'none';
    el.style.overscrollBehavior = 'contain';
    el.querySelectorAll<HTMLElement>('.tv-lightweight-charts, table, td, canvas').forEach((node) => {
      node.style.touchAction = 'none';
      node.style.overscrollBehavior = 'contain';
    });

    // Native TradingView-synchronized candlesticks + crisp borders/wicks & real-time priceLine
    // Note: lastValueVisible is false because PriceAxisCountdownTag renders the unified solid Live Price + Timer pill synchronously without Y-axis text collision
    const candleSeries = chart.addSeries(CandlestickSeries, {
      ...getCandleStyleOptions(themeMode),
      wickVisible: true,
      priceLineVisible: true,
      priceLineWidth: 1,
      priceLineStyle: LineStyle.Dashed,
      priceLineColor: '#10B981',
      lastValueVisible: false,
      autoscaleInfoProvider: (original: () => AutoscaleInfo | null) => {
        const candles = latestCandlesRef.current;
        if (!candles || candles.length === 0) return original();
        const range = chartApiRef.current?.timeScale().getVisibleLogicalRange();
        let startIdx = Math.max(0, candles.length - 30);
        let endIdx = candles.length - 1;
        if (range && Number.isFinite(range.from) && Number.isFinite(range.to)) {
          const rawStart = Math.max(0, Math.floor(range.from));
          const rawEnd = Math.min(candles.length - 1, Math.ceil(range.to));
          if (rawEnd >= rawStart) {
            startIdx = rawStart;
            endIdx = rawEnd;
          }
        }
        let minLow = Infinity;
        let maxHigh = -Infinity;
        for (let i = startIdx; i <= endIdx; i += 1) {
          const bar = candles[i];
          if (!bar) continue;
          if (Number.isFinite(bar.low) && bar.low < minLow) minLow = bar.low;
          if (Number.isFinite(bar.high) && bar.high > maxHigh) maxHigh = bar.high;
        }
        if (endIdx === candles.length - 1) {
          const lp = livePriceRef.current;
          if (lp !== null && Number.isFinite(lp) && lp > 0) {
            if (lp < minLow) minLow = lp;
            if (lp > maxHigh) maxHigh = lp;
          }
        }
        if (!Number.isFinite(minLow) || !Number.isFinite(maxHigh) || maxHigh <= 0) {
          return original();
        }
        if (maxHigh <= minLow) {
          const pad = Math.max(minMoveRef.current * 10, minLow * 0.0005);
          minLow -= pad;
          maxHigh += pad;
        }
        return {
          priceRange: {
            minValue: minLow,
            maxValue: maxHigh,
          },
        };
      },
    });
    candleSeries.priceScale().applyOptions({
      autoScale: true,
      scaleMargins: { top: 0.08, bottom: 0.08 },
    });

    const lineModeSeries = chart.addSeries(LineSeries, {
      color: '#10B981',
      lineWidth: 2,
      priceLineVisible: true,
      priceLineWidth: 1,
      priceLineStyle: LineStyle.Dashed,
      priceLineColor: '#10B981',
      lastValueVisible: false,
      visible: false,
    });

    const ema20Series = chart.addSeries(LineSeries, {
      color: '#D97706',
      lineWidth: 1,
      title: '',
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      autoscaleInfoProvider: () => null,
      visible: false,
    });
    const ema50Series = chart.addSeries(LineSeries, {
      color: '#38BDF8',
      lineWidth: 1,
      title: '',
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      autoscaleInfoProvider: () => null,
      visible: false,
    });
    const ema200Series = chart.addSeries(LineSeries, {
      color: '#C084FC',
      lineWidth: 2,
      title: '',
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      autoscaleInfoProvider: () => null,
      visible: false,
    });
    const bbUpperSeries = chart.addSeries(LineSeries, {
      color: 'rgba(96, 165, 250, 0.85)',
      lineWidth: 1,
      title: '',
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      autoscaleInfoProvider: () => null,
      visible: false,
    });
    const bbBasisSeries = chart.addSeries(LineSeries, {
      color: 'rgba(96, 165, 250, 0.5)',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      title: '',
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      autoscaleInfoProvider: () => null,
      visible: false,
    });
    const bbLowerSeries = chart.addSeries(LineSeries, {
      color: 'rgba(96, 165, 250, 0.85)',
      lineWidth: 1,
      title: '',
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      autoscaleInfoProvider: () => null,
      visible: false,
    });

    chartApiRef.current = chart;
    candleSeriesRef.current = candleSeries;
    lineModeSeriesRef.current = lineModeSeries;
    ema20SeriesRef.current = ema20Series;
    ema50SeriesRef.current = ema50Series;
    ema200SeriesRef.current = ema200Series;
    bbUpperSeriesRef.current = bbUpperSeries;
    bbBasisSeriesRef.current = bbBasisSeries;
    bbLowerSeriesRef.current = bbLowerSeries;

    let chartDisposed = false;
    let rafId: number | null = null;
    let crosshairRafId: number | null = null;
    const scheduleOverlayTick = () => {
      if (chartDisposed || chartApiRef.current !== chart) return;
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (chartDisposed || chartApiRef.current !== chart) return;
        overlayRedrawRef.current?.();
        countdownSyncRef.current?.();
        tradeOverlaySyncRef.current?.();
        domSyncRef.current?.();
      });
    };
    scheduleOverlayRafRef.current = scheduleOverlayTick;

    const updateAxisDragFlag = (clientX: number | undefined) => {
      if (chartDisposed || chartApiRef.current !== chart) return;
      if (typeof clientX !== 'number') {
        isDraggingPriceAxisRef.current = false;
        return;
      }
      const rect = el.getBoundingClientRect();
      const paneW = chart.paneSize(0).width || Math.max(120, rect.width - 74);
      isDraggingPriceAxisRef.current = clientX - rect.left >= paneW - 8;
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

    let touchGestureMode: 'pan' | 'price-scale' | 'pinch' | null = null;
    let touchTotalDistance = 0;

    let crosshairGlideRafId: number | null = null;
    let crosshairDragRafId: number | null = null;
    let pendingDragClientX = 0;
    let pendingDragClientY = 0;

    const cancelCrosshairAnimations = () => {
      if (crosshairGlideRafId !== null) {
        window.cancelAnimationFrame(crosshairGlideRafId);
        crosshairGlideRafId = null;
      }
      if (crosshairDragRafId !== null) {
        window.cancelAnimationFrame(crosshairDragRafId);
        crosshairDragRafId = null;
      }
    };

    const restoreChartScroll = () => {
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
    };

    const clearNativeCrosshair = () => {
      if (chartDisposed || chartApiRef.current !== chart) return;
      cancelCrosshairAnimations();
      crosshairLockedRef.current = null;
      try {
        chart.clearCrosshairPosition();
      } catch {
        // ignore
      }
      crosshairYRef.current = null;
      crosshairPriceRef.current = null;
      const liveBar = latestBarRef.current ?? latestCandlesRef.current[latestCandlesRef.current.length - 1];
      syncTopCandlePillDom(liveBar);
      scheduleOverlayTick();
    };

    const resolveChartPoint = (clientX: number, clientY: number) => {
      if (chartDisposed || chartApiRef.current !== chart) return null;
      const rect = el.getBoundingClientRect();
      const localX = clientX - rect.left;
      const localY = clientY - rect.top;
      const paneW = chart.paneSize(0).width || Math.max(120, rect.width - 74);
      if (localX < 0 || localX >= paneW - 4 || localY < 0 || localY > rect.height) return null;

      const bars = latestCandlesRef.current;
      if (bars.length === 0) return null;

      const activeSeries =
        chartVisualModeRef.current === 'line' ? lineModeSeriesRef.current : candleSeriesRef.current;
      if (!activeSeries) return null;

      const timeRaw = chart.timeScale().coordinateToTime(localX);
      const logicalRaw = chart.timeScale().coordinateToLogical(localX);
      let barIdx = -1;
      if (timeRaw !== null) {
        barIdx = bars.findIndex((c) => c.time === timeRaw);
      }
      if (barIdx < 0 && logicalRaw !== null && Number.isFinite(Number(logicalRaw))) {
        barIdx = Math.max(0, Math.min(bars.length - 1, Math.round(Number(logicalRaw))));
      }
      if (barIdx < 0) barIdx = bars.length - 1;
      const bar = bars[barIdx];

      const coordPrice = activeSeries.coordinateToPrice(localY);
      const prec = precisionRef.current;
      const price =
        coordPrice !== null && Number.isFinite(Number(coordPrice))
          ? Number(Number(coordPrice).toFixed(prec))
          : bar.close;

      let isOnCandle = false;
      if (timeRaw !== null) {
        const highYRaw = activeSeries.priceToCoordinate(bar.high);
        const lowYRaw = activeSeries.priceToCoordinate(bar.low);
        if (
          highYRaw !== null &&
          lowYRaw !== null &&
          Number.isFinite(Number(highYRaw)) &&
          Number.isFinite(Number(lowYRaw))
        ) {
          const minY = Math.min(Number(highYRaw), Number(lowYRaw)) - 14;
          const maxY = Math.max(Number(highYRaw), Number(lowYRaw)) + 14;
          isOnCandle = localY >= minY && localY <= maxY;
        }
      }

      return { localX, localY, bar, barIdx, price, isOnCandle, activeSeries };
    };

    const applyCrosshairDirect = (
      bar: TerminalCandle,
      price: number,
      activeSeries: ISeriesApi<'Candlestick', Time> | ISeriesApi<'Line', Time>
    ) => {
      if (chartDisposed || chartApiRef.current !== chart) return;
      crosshairLockedRef.current = { time: bar.time, price };
      isApplyingLockedCrosshairRef.current = true;
      try {
        chart.setCrosshairPosition(price, bar.time, activeSeries);
      } catch {
        // ignore
      } finally {
        isApplyingLockedCrosshairRef.current = false;
      }
      const snapYRaw = activeSeries.priceToCoordinate(price);
      if (snapYRaw !== null && Number.isFinite(Number(snapYRaw))) {
        crosshairYRef.current = Number(snapYRaw);
      }
      crosshairPriceRef.current = price;
      syncTopCandlePillDom(bar);
    };

    const glideCrosshairTo = (
      targetBar: TerminalCandle,
      targetIdx: number,
      targetPrice: number,
      activeSeries: ISeriesApi<'Candlestick', Time> | ISeriesApi<'Line', Time>
    ) => {
      cancelCrosshairAnimations();
      const prev = crosshairLockedRef.current;
      const bars = latestCandlesRef.current;
      if (!prev || bars.length === 0) {
        applyCrosshairDirect(targetBar, targetPrice, activeSeries);
        return;
      }
      const fromIdx = bars.findIndex((c) => c.time === prev.time);
      if (fromIdx < 0 || (fromIdx === targetIdx && Math.abs(prev.price - targetPrice) < 1e-9)) {
        applyCrosshairDirect(targetBar, targetPrice, activeSeries);
        return;
      }
      const fromPrice = prev.price;
      const startTs = performance.now();
      const durationMs = 155;
      const prec = precisionRef.current;

      const step = (now: number) => {
        if (chartDisposed || chartApiRef.current !== chart || crosshairLockedRef.current === null) {
          crosshairGlideRafId = null;
          return;
        }
        const t = Math.min(1, (now - startTs) / durationMs);
        const eased = 1 - Math.pow(1 - t, 3);
        const curIdx = Math.max(0, Math.min(bars.length - 1, Math.round(fromIdx + (targetIdx - fromIdx) * eased)));
        const curBar = bars[curIdx] ?? targetBar;
        const curPrice = Number((fromPrice + (targetPrice - fromPrice) * eased).toFixed(prec));
        applyCrosshairDirect(curBar, curPrice, activeSeries);
        if (t < 1) {
          crosshairGlideRafId = window.requestAnimationFrame(step);
        } else {
          crosshairGlideRafId = null;
          applyCrosshairDirect(targetBar, targetPrice, activeSeries);
        }
      };

      crosshairGlideRafId = window.requestAnimationFrame(step);
    };

    const scheduleDragScrub = (clientX: number, clientY: number) => {
      pendingDragClientX = clientX;
      pendingDragClientY = clientY;
      if (crosshairDragRafId !== null) return;
      crosshairDragRafId = window.requestAnimationFrame(() => {
        crosshairDragRafId = null;
        if (chartDisposed || chartApiRef.current !== chart) return;
        const pt = resolveChartPoint(pendingDragClientX, pendingDragClientY);
        if (pt) {
          applyCrosshairDirect(pt.bar, pt.price, pt.activeSeries);
        }
      });
    };

    const handleTapCrosshairAtClientPoint = (clientX: number, clientY: number) => {
      if (chartDisposed || chartApiRef.current !== chart) return;
      if (!crosshairEnabledRef.current || activeDrawToolRef.current !== 'none') return;
      const pt = resolveChartPoint(clientX, clientY);
      if (!pt) return;

      const prev = crosshairLockedRef.current;
      if (prev === null) {
        applyCrosshairDirect(pt.bar, pt.price, pt.activeSeries);
        return;
      }

      glideCrosshairTo(pt.bar, pt.barIdx, pt.price, pt.activeSeries);
    };

    let touchStartX: number | null = null;
    let touchStartY: number | null = null;
    let priceScaleStartRange: { from: number; to: number } | null = null;
    let lastAxisTapTs = 0;
    let lastTouchTapHandledAt = 0;
    let wasLockedAtTouchStart = false;
    let isScrubbingLockedTouch = false;
    let pinchStartDist = 0;
    let pinchStartSpacing = 11;
    let pinchAnchorLogical: number | null = null;

    const getPinchMetrics = (t0: Touch, t1: Touch, rect: DOMRect) => {
      const dist = Math.max(12, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
      const midX = (t0.clientX + t1.clientX) * 0.5 - rect.left;
      return { dist, midX };
    };

    const initPinchGesture = (t0: Touch, t1: Touch) => {
      const rect = el.getBoundingClientRect();
      const paneW = chart.paneSize(0).width || Math.max(120, rect.width - 70);
      const { dist, midX } = getPinchMetrics(t0, t1, rect);
      const ts = chart.timeScale();
      const range = ts.getVisibleLogicalRange();
      const curSpan = range ? Math.max(1, range.to - range.from) : 30;
      const minSpacing = Math.min(2, Math.max(1.15, paneW / 250));
      pinchStartDist = dist;
      pinchStartSpacing = Math.max(minSpacing, Math.min(24, Number(ts.options().barSpacing) || paneW / curSpan));
      const clampedMidX = Math.max(0, Math.min(paneW, midX));
      const logicalAtMid = ts.coordinateToLogical(clampedMidX);
      if (logicalAtMid !== null && Number.isFinite(Number(logicalAtMid))) {
        pinchAnchorLogical = Number(logicalAtMid);
      } else if (range) {
        pinchAnchorLogical = range.from + (clampedMidX / paneW) * (range.to - range.from);
      } else {
        pinchAnchorLogical = Math.max(0, latestCandlesRef.current.length - 15);
      }
      touchGestureMode = 'pinch';
      hasUserInteractedRef.current = true;
      isTouchPanningRef.current = true;
      isDraggingPriceAxisRef.current = false;
      manualPriceScaleRef.current = false;
      touchStartX = null;
      touchStartY = null;
      try {
        chart.applyOptions({ handleScroll: false });
        chart.priceScale('right').applyOptions({
          autoScale: true,
          scaleMargins: { top: 0.08, bottom: 0.08 },
        });
        candleSeriesRef.current?.priceScale().applyOptions({
          autoScale: true,
          scaleMargins: { top: 0.08, bottom: 0.08 },
        });
      } catch {
        // ignore
      }
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length >= 2) {
        if (e.cancelable) {
          e.preventDefault();
        }
        e.stopPropagation();
        initPinchGesture(e.touches[0], e.touches[1]);
        scheduleOverlayTick();
        return;
      }
      if (e.touches.length === 1) {
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
        isTouchPanningRef.current = false;
        touchGestureMode = null;
        touchTotalDistance = 0;
        isScrubbingLockedTouch = false;
        pinchStartDist = 0;
        pinchAnchorLogical = null;
        wasLockedAtTouchStart = crosshairEnabledRef.current && crosshairLockedRef.current !== null;
        updateAxisDragFlag(e.touches[0]?.clientX);
        if (isDraggingPriceAxisRef.current) {
          touchGestureMode = 'price-scale';
          priceScaleStartRange = getCurrentPriceVisibleRange();
          try {
            chart.applyOptions({ handleScroll: false });
          } catch {
            // ignore
          }
        } else if (wasLockedAtTouchStart) {
          try {
            chart.applyOptions({ handleScroll: false });
          } catch {
            // ignore
          }
        }
      }
      scheduleOverlayTick();
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length >= 2) {
        if (e.cancelable) {
          e.preventDefault();
        }
        e.stopPropagation();
        if (touchGestureMode !== 'pinch' || pinchStartDist <= 0 || pinchAnchorLogical === null) {
          initPinchGesture(e.touches[0], e.touches[1]);
        }
        const rect = el.getBoundingClientRect();
        const paneW = chart.paneSize(0).width || Math.max(120, rect.width - 70);
        const { dist, midX } = getPinchMetrics(e.touches[0], e.touches[1], rect);
        const scale = dist / Math.max(12, pinchStartDist);
        const minSpacing = Math.min(2, Math.max(1.15, paneW / 250));
        const nextSpacing = Math.max(minSpacing, Math.min(24, pinchStartSpacing * scale));
        const totalBars = latestCandlesRef.current.length;
        const clampedMidX = Math.max(0, Math.min(paneW, midX));
        const visibleBarsCount = Math.max(4, Math.min(250, paneW / nextSpacing));
        const barsLeft = (clampedMidX / paneW) * visibleBarsCount;
        const barsRight = visibleBarsCount - barsLeft;
        const anchor = pinchAnchorLogical ?? Math.max(0, totalBars - 15);
        let newFrom = anchor - barsLeft;
        let newTo = anchor + barsRight;
        const maxTo = Math.max(10, totalBars - 1 + 2);
        if (newTo > maxTo) {
          const shift = newTo - maxTo;
          newTo = maxTo;
          newFrom -= shift;
        }
        if (newFrom < -2 && totalBars > visibleBarsCount) {
          newFrom = -2;
          newTo = Math.min(maxTo, newFrom + visibleBarsCount);
        }
        const scrolledBack = totalBars > 0 && newTo < totalBars - 2.5;
        isScrolledHistoryRef.current = scrolledBack;
        lockedLogicalRangeRef.current = scrolledBack ? { from: newFrom, to: newTo } : null;
        shiftOnNewBarRef.current = !scrolledBack;
        manualPriceScaleRef.current = false;

        try {
          const ts = chart.timeScale();
          ts.applyOptions({
            barSpacing: nextSpacing,
            minBarSpacing: minSpacing,
            maxBarSpacing: 24,
            rightOffset: 2,
            fixLeftEdge: false,
            shiftVisibleRangeOnNewBar: !scrolledBack,
          });
          chart.priceScale('right').applyOptions({
            autoScale: true,
            scaleMargins: { top: 0.08, bottom: 0.08 },
          });
          candleSeriesRef.current?.priceScale().applyOptions({
            autoScale: true,
            scaleMargins: { top: 0.08, bottom: 0.08 },
          });
          isProgrammaticRangeRef.current = true;
          try {
            ts.setVisibleLogicalRange({ from: newFrom, to: newTo });
          } finally {
            isProgrammaticRangeRef.current = false;
          }
        } catch {
          // ignore
        }
        scheduleOverlayTick();
        return;
      }

      if (touchGestureMode === 'pinch') {
        return;
      }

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
          scheduleOverlayTick();
          return;
        }

        if (wasLockedAtTouchStart && activeDrawToolRef.current === 'none' && touchTotalDistance >= 4) {
          isScrubbingLockedTouch = true;
          e.stopPropagation();
          if (e.cancelable) {
            e.preventDefault();
          }
          cancelCrosshairAnimations();
          scheduleDragScrub(clientX, clientY);
          return;
        }

        if (absX >= 5 || absY >= 5) {
          hasUserInteractedRef.current = true;
          isTouchPanningRef.current = true;
          touchGestureMode = 'pan';
          if (e.cancelable) {
            e.preventDefault();
          }
        }
      }
      scheduleOverlayTick();
    };

    const flushLatestQuoteOnRelease = () => {
      const latest = latestCandlesRef.current[latestCandlesRef.current.length - 1];
      if (latest && Number.isFinite(latest.close) && latest.close > 0) {
        safeUpdateMainSeriesBar(latest);
        setLiveQuote({ symbol: symbolRef.current, price: latest.close });
        setIsBullTick(latest.close >= latest.open);
        setLatestBarSnapshot({ ...latest });
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (touchGestureMode === 'pinch') {
        if (e.touches.length >= 2) {
          initPinchGesture(e.touches[0], e.touches[1]);
          return;
        }
        if (e.touches.length === 1) {
          touchStartX = e.touches[0].clientX;
          touchStartY = e.touches[0].clientY;
          touchTotalDistance = 12;
          pinchStartDist = 0;
          pinchAnchorLogical = null;
          touchGestureMode = 'pan';
          restoreChartScroll();
          scheduleOverlayTick();
          return;
        }
        pinchStartDist = 0;
        pinchAnchorLogical = null;
        touchStartX = null;
        touchStartY = null;
        touchGestureMode = null;
        touchTotalDistance = 0;
        isTouchPanningRef.current = false;
        touchPanCooldownUntilRef.current = performance.now() + 90;
        restoreChartScroll();
        flushLatestQuoteOnRelease();
        scheduleOverlayTick();
        return;
      }

      const wasPriceScaleGesture = touchGestureMode === 'price-scale';
      const tapClientX = touchStartX;
      const tapClientY = touchStartY;
      const wasSingleTap = touchStartX !== null && touchStartY !== null && touchTotalDistance < 8;
      const didScrubTouch = isScrubbingLockedTouch;
      const hadLockedTouch = wasLockedAtTouchStart;
      if (wasSingleTap) {
        if (wasPriceScaleGesture) {
          const now = Date.now();
          if (now - lastAxisTapTs < 340) {
            manualPriceScaleRef.current = false;
            lastAxisTapTs = 0;
            window.requestAnimationFrame(() => {
              if (chartDisposed || chartApiRef.current !== chart) return;
              try {
                chart.priceScale('right').applyOptions({
                  autoScale: true,
                  scaleMargins: { top: 0.08, bottom: 0.08 },
                });
              } catch {
                // ignore
              }
            });
          } else {
            lastAxisTapTs = now;
          }
        }
      }
      if (wasPriceScaleGesture || hadLockedTouch) {
        restoreChartScroll();
      }
      if (didScrubTouch) {
        const pt = resolveChartPoint(pendingDragClientX, pendingDragClientY);
        if (pt) applyCrosshairDirect(pt.bar, pt.price, pt.activeSeries);
      }
      touchStartX = null;
      touchStartY = null;
      priceScaleStartRange = null;
      touchGestureMode = null;
      touchTotalDistance = 0;
      wasLockedAtTouchStart = false;
      isScrubbingLockedTouch = false;
      isTouchPanningRef.current = false;
      isDraggingPriceAxisRef.current = false;
      touchPanCooldownUntilRef.current = performance.now() + 90;
      if (wasSingleTap && !wasPriceScaleGesture && tapClientX !== null && tapClientY !== null) {
        lastTouchTapHandledAt = performance.now();
        handleTapCrosshairAtClientPoint(tapClientX, tapClientY);
      }
      flushLatestQuoteOnRelease();
    };
    let mouseAxisStartY: number | null = null;
    let mouseAxisStartRange: { from: number; to: number } | null = null;
    let mouseDownX: number | null = null;
    let mouseDownY: number | null = null;
    let mouseMaxDrag = 0;
    let mouseStartedLocked = false;
    let isScrubbingLockedMouse = false;

    const handleMouseDown = (e: MouseEvent) => {
      if (e.button === 0) {
        isMouseDraggingRef.current = true;
        mouseDownX = e.clientX;
        mouseDownY = e.clientY;
        mouseMaxDrag = 0;
        isScrubbingLockedMouse = false;
        mouseStartedLocked =
          crosshairEnabledRef.current &&
          crosshairLockedRef.current !== null &&
          activeDrawToolRef.current === 'none';
        updateAxisDragFlag(e.clientX);
        if (isDraggingPriceAxisRef.current) {
          manualPriceScaleRef.current = true;
          mouseAxisStartY = e.clientY;
          mouseAxisStartRange = getCurrentPriceVisibleRange();
          mouseStartedLocked = false;
          try {
            chart.applyOptions({ handleScroll: false });
          } catch {
            // ignore
          }
        } else if (mouseStartedLocked) {
          try {
            chart.applyOptions({ handleScroll: false });
          } catch {
            // ignore
          }
        }
      }
    };
    const handleMouseMove = (e: MouseEvent) => {
      if (isMouseDraggingRef.current) {
        if (mouseDownX !== null && mouseDownY !== null) {
          mouseMaxDrag = Math.max(mouseMaxDrag, Math.hypot(e.clientX - mouseDownX, e.clientY - mouseDownY));
        }
        if (!mouseStartedLocked) {
          hasUserInteractedRef.current = true;
        }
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
        scheduleOverlayTick();
        return;
      }
      if (isMouseDraggingRef.current && mouseStartedLocked && mouseMaxDrag >= 4) {
        isScrubbingLockedMouse = true;
        e.stopPropagation();
        cancelCrosshairAnimations();
        scheduleDragScrub(e.clientX, e.clientY);
        return;
      }
      if (isMouseDraggingRef.current || e.buttons > 0) {
        scheduleOverlayTick();
      }
    };
    const handleMouseUp = (e: MouseEvent) => {
      const wasDragging = isMouseDraggingRef.current;
      const wasAxisDragging = isDraggingPriceAxisRef.current;
      const hadLockedMouse = mouseStartedLocked;
      const didScrubMouse = isScrubbingLockedMouse;
      const wasClick =
        wasDragging &&
        !wasAxisDragging &&
        mouseMaxDrag < 6 &&
        performance.now() - lastTouchTapHandledAt > 450 &&
        e.target instanceof Node &&
        el.contains(e.target);
      isMouseDraggingRef.current = false;
      isDraggingPriceAxisRef.current = false;
      mouseAxisStartY = null;
      mouseAxisStartRange = null;
      mouseDownX = null;
      mouseDownY = null;
      mouseMaxDrag = 0;
      mouseStartedLocked = false;
      isScrubbingLockedMouse = false;
      if (wasAxisDragging || hadLockedMouse) {
        restoreChartScroll();
      }
      if (didScrubMouse) {
        const pt = resolveChartPoint(pendingDragClientX, pendingDragClientY);
        if (pt) applyCrosshairDirect(pt.bar, pt.price, pt.activeSeries);
      }
      if (wasClick) {
        handleTapCrosshairAtClientPoint(e.clientX, e.clientY);
      }
      if (wasDragging) {
        flushLatestQuoteOnRelease();
      }
      scheduleOverlayTick();
    };
    const handlePointerMove = () => {
      scheduleOverlayTick();
    };
    const handlePointerEnd = () => {
      // Single-tap crosshair lock persists until tapped on empty chart space or outside chart
    };
    const handleMouseLeave = () => {
      if (!crosshairEnabledRef.current || crosshairLockedRef.current === null) {
        clearNativeCrosshair();
      }
    };
    const handleOutsidePointerDown = () => {
      // Crosshair stays strictly toggle-controlled by the dedicated (+) Crosshair button
    };
    const handleDblClick = (e: MouseEvent) => {
      const rect = el.getBoundingClientRect();
      const paneW = chart.paneSize(0).width || Math.max(120, rect.width - 74);
      if (e.clientX - rect.left >= paneW - 8) {
        manualPriceScaleRef.current = false;
        chart.priceScale('right').applyOptions({
          autoScale: true,
          scaleMargins: { top: 0.08, bottom: 0.08 },
        });
        scheduleOverlayTick();
      }
    };
    const handleWheel = () => {
      hasUserInteractedRef.current = true;
      isDraggingPriceAxisRef.current = false;
      scheduleOverlayTick();
    };

    const handlePointerDownCapture = (e: PointerEvent) => {
      if (crosshairEnabledRef.current && crosshairLockedRef.current !== null && activeDrawToolRef.current === 'none') {
        const rect = el.getBoundingClientRect();
        const paneW = chart.paneSize(0).width || Math.max(120, rect.width - 74);
        if (e.clientX - rect.left < paneW - 4) {
          try {
            chart.applyOptions({ handleScroll: false });
          } catch {
            // ignore
          }
        }
      }
    };
    const handlePointerMoveCapture = (e: PointerEvent) => {
      if (isScrubbingLockedTouch || isScrubbingLockedMouse) {
        e.stopPropagation();
      }
    };

    el.addEventListener('pointerdown', handlePointerDownCapture, { capture: true, passive: true });
    el.addEventListener('pointermove', handlePointerMoveCapture, { capture: true, passive: true });
    el.addEventListener('touchstart', handleTouchStart, { capture: true, passive: false });
    el.addEventListener('touchmove', handleTouchMove, { capture: true, passive: false });
    el.addEventListener('touchend', handleTouchEnd, { capture: true, passive: true });
    el.addEventListener('touchcancel', handleTouchEnd, { capture: true, passive: true });
    el.addEventListener('mousedown', handleMouseDown, { capture: true, passive: true });
    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('mouseup', handleMouseUp, { passive: true });
    el.addEventListener('pointermove', handlePointerMove, { passive: true });
    el.addEventListener('pointerup', handlePointerEnd, { passive: true });
    el.addEventListener('pointercancel', handlePointerEnd, { passive: true });
    el.addEventListener('mouseleave', handleMouseLeave, { passive: true });
    document.addEventListener('touchstart', handleOutsidePointerDown, { passive: true, capture: true });
    document.addEventListener('pointerdown', handleOutsidePointerDown, { passive: true, capture: true });
    el.addEventListener('dblclick', handleDblClick, { passive: true });
    el.addEventListener('wheel', handleWheel, { passive: true });

    chart.timeScale().subscribeVisibleLogicalRangeChange((logicalRange) => {
      if (chartDisposed || chartApiRef.current !== chart) return;
      scheduleOverlayTick();
      const totalBars = latestCandlesRef.current.length;
      if (logicalRange && totalBars > 0 && historicalLoadedRef.current) {
        const canTrackUserScroll = !isProgrammaticRangeRef.current;
        if (canTrackUserScroll) {
          const scrolledBack = logicalRange.to < totalBars - 1.5;
          if (scrolledBack) {
            hasUserInteractedRef.current = true;
            isScrolledHistoryRef.current = true;
            lockedLogicalRangeRef.current = { from: logicalRange.from, to: logicalRange.to };
          } else {
            isScrolledHistoryRef.current = false;
            lockedLogicalRangeRef.current = null;
          }
          const desiredShift = !scrolledBack;
          if (shiftOnNewBarRef.current !== desiredShift) {
            shiftOnNewBarRef.current = desiredShift;
            chart.timeScale().applyOptions({ shiftVisibleRangeOnNewBar: desiredShift });
          }
        }
        if (
          !manualPriceScaleRef.current &&
          !isDraggingPriceAxisRef.current &&
          !isTouchPanningRef.current &&
          !isMouseDraggingRef.current &&
          !chart.priceScale('right').options().autoScale
        ) {
          chart.priceScale('right').applyOptions({
            autoScale: true,
            scaleMargins: { top: 0.08, bottom: 0.08 },
          });
        }
      }
      if (
        logicalRange &&
        logicalRange.from < 80 &&
        historicalLoadedRef.current &&
        hasMoreHistoryRef.current &&
        !isLoadingHistoryRef.current &&
        !replayActiveRef.current
      ) {
        loadMoreHistoryRef.current?.();
      }
    });

    chart.subscribeCrosshairMove((param) => {
      if (chartDisposed || chartApiRef.current !== chart) return;
      if (!crosshairEnabledRef.current) {
        if (crosshairLockedRef.current !== null || crosshairPriceRef.current !== null) {
          crosshairLockedRef.current = null;
          crosshairYRef.current = null;
          crosshairPriceRef.current = null;
          const liveBar = latestBarRef.current ?? latestCandlesRef.current[latestCandlesRef.current.length - 1];
          syncTopCandlePillDom(liveBar);
        }
        return;
      }
      if (isApplyingLockedCrosshairRef.current) return;
      const locked = crosshairLockedRef.current;
      if (locked !== null) {
        const activeSeries =
          chartVisualModeRef.current === 'line' ? lineModeSeriesRef.current : candleSeriesRef.current;
        const expectedYRaw = activeSeries ? activeSeries.priceToCoordinate(locked.price) : null;
        const expectedY =
          expectedYRaw !== null && Number.isFinite(Number(expectedYRaw)) ? Number(expectedYRaw) : null;
        const yDrifted =
          expectedY !== null && param?.point ? Math.abs(param.point.y - expectedY) > 1.5 : false;
        if (!param || !param.point || param.time !== locked.time || yDrifted) {
          if (activeSeries) {
            isApplyingLockedCrosshairRef.current = true;
            try {
              chart.setCrosshairPosition(locked.price, locked.time, activeSeries);
            } catch {
              // ignore
            } finally {
              isApplyingLockedCrosshairRef.current = false;
            }
          }
        }
        return;
      }
      scheduleOverlayTick();
      if (!param || !param.point || !param.time) {
        crosshairYRef.current = null;
        crosshairPriceRef.current = null;
        const liveBar = latestBarRef.current ?? latestCandlesRef.current[latestCandlesRef.current.length - 1];
        syncTopCandlePillDom(liveBar);
        return;
      }
      crosshairYRef.current = param.point.y;
      const rawPrice = candleSeries.coordinateToPrice(param.point.y);
      if (rawPrice !== null && Number.isFinite(rawPrice)) {
        crosshairPriceRef.current = Number(Number(rawPrice).toFixed(precisionRef.current));
      }
      const rawBar = latestCandlesRef.current.find((c) => c.time === param.time);
      const rawData = param.seriesData.get(candleSeries) as
        | { open?: number; high?: number; low?: number; close?: number }
        | undefined;
      const hoveredBar =
        rawBar ??
        (rawData &&
        typeof rawData.open === 'number' &&
        typeof rawData.high === 'number' &&
        typeof rawData.low === 'number' &&
        typeof rawData.close === 'number'
          ? ({ ...rawData, time: param.time as UTCTimestamp } as TerminalCandle)
          : undefined);
      syncTopCandlePillDom(hoveredBar);
    });

    let lastSyncedW = 0;
    let lastSyncedH = 0;
    const lockChartInitialViewport = (w: number) => {
      if (chartDisposed || chartApiRef.current !== chart) return;
      const candles = latestCandlesRef.current;
      if (candles.length === 0) return;
      if (!shiftOnNewBarRef.current) {
        shiftOnNewBarRef.current = true;
      }
      const scaleMinW = w < 400 ? 64 : 74;
      const plotW = Math.max(120, w - scaleMinW);
      const rightPad = 2;
      const visibleBars = Math.min(candles.length, 30);
      const idealSpacing = Math.max(10, Math.min(20, plotW / (visibleBars + rightPad)));
      const fitCount = Math.max(12, Math.min(candles.length, Math.floor(plotW / idealSpacing) - rightPad));
      chart.timeScale().applyOptions({
        barSpacing: idealSpacing,
        rightOffset: rightPad,
        fixLeftEdge: candles.length >= fitCount,
        shiftVisibleRangeOnNewBar: true,
      });
      if (!manualPriceScaleRef.current) {
        chart.priceScale('right').applyOptions({
          autoScale: true,
          minimumWidth: scaleMinW,
          scaleMargins: { top: 0.08, bottom: 0.08 },
        });
      }
      isProgrammaticRangeRef.current = true;
      try {
        chart.timeScale().setVisibleLogicalRange({
          from: Math.max(0, candles.length - fitCount),
          to: candles.length - 1 + rightPad,
        });
      } finally {
        isProgrammaticRangeRef.current = false;
      }
    };

    const applySizedViewport = (rawW: number, rawH: number) => {
      if (chartDisposed || chartApiRef.current !== chart) return;
      const w = Math.min(rawW, Math.floor(el.clientWidth || rawW));
      const h = Math.min(rawH, Math.floor(el.clientHeight || rawH));
      if (w <= 20 || h <= 20) return;
      const prevW = lastSyncedW;
      const prevH = lastSyncedH;
      const prevZero = lastSyncedW === 0 || lastSyncedH === 0;
      const changed = Math.abs(w - lastSyncedW) > 1 || Math.abs(h - lastSyncedH) > 1;
      if (changed) {
        lastSyncedW = w;
        lastSyncedH = h;
        chart.resize(w, h);
        chart.priceScale('right').applyOptions({
          ...(manualPriceScaleRef.current || isDraggingPriceAxisRef.current || isTouchPanningRef.current || isMouseDraggingRef.current
            ? {}
            : { autoScale: true }),
          minimumWidth: w < 400 ? 64 : 74,
          scaleMargins: { top: 0.08, bottom: 0.08 },
        });
        const majorResize = prevZero || Math.abs(w - prevW) > 12 || Math.abs(h - prevH) > 24;
        if (latestCandlesRef.current.length > 0) {
          if (!hasUserInteractedRef.current && !isScrolledHistoryRef.current) {
            lockChartInitialViewport(w);
          } else if (majorResize) {
            const curRange = lockedLogicalRangeRef.current ?? chart.timeScale().getVisibleLogicalRange();
            const curSpan = curRange ? curRange.to - curRange.from : 0;
            if (!prevZero && (isScrolledHistoryRef.current || isTouchPanningRef.current || isMouseDraggingRef.current) && curRange && curSpan > 0.5) {
              if (shiftOnNewBarRef.current) {
                shiftOnNewBarRef.current = false;
                chart.timeScale().applyOptions({ shiftVisibleRangeOnNewBar: false });
              }
              isProgrammaticRangeRef.current = true;
              try {
                chart.timeScale().setVisibleLogicalRange(curRange);
              } finally {
                isProgrammaticRangeRef.current = false;
              }
            }
          }
        }
      }
      scheduleOverlayTick();
    };

    const syncRetinaSize = () => {
      if (chartDisposed || chartApiRef.current !== chart) return;
      const w = Math.floor(el.clientWidth);
      const h = Math.floor(el.clientHeight);
      applySizedViewport(w, h);
      if (!hasUserInteractedRef.current && !isScrolledHistoryRef.current && latestCandlesRef.current.length > 0 && w > 20) {
        lockChartInitialViewport(w);
      }
    };

    const ro = new ResizeObserver((entries) => {
      if (chartDisposed || chartApiRef.current !== chart) return;
      const rect = entries[0]?.contentRect;
      const w = Math.floor(rect?.width || el.clientWidth);
      const h = Math.floor(rect?.height || el.clientHeight);
      applySizedViewport(w, h);
      if (!hasUserInteractedRef.current && !isScrolledHistoryRef.current && latestCandlesRef.current.length > 0 && w > 20) {
        lockChartInitialViewport(w);
      }
    });
    ro.observe(el);
    window.addEventListener('resize', syncRetinaSize);
    window.addEventListener('orientationchange', syncRetinaSize);
    window.visualViewport?.addEventListener('resize', syncRetinaSize);
    syncRetinaSize();
    const settleRaf = window.requestAnimationFrame(syncRetinaSize);
    const settleT1 = window.setTimeout(syncRetinaSize, 150);
    const settleT2 = window.setTimeout(syncRetinaSize, 320);
    let disposedFonts = false;
    document.fonts?.ready?.then(() => {
      if (chartDisposed || disposedFonts || chartApiRef.current !== chart) return;
      const cw = Math.floor(el.clientWidth || 360);
      chart.applyOptions({
        rightPriceScale: {
          ...(manualPriceScaleRef.current || isDraggingPriceAxisRef.current || isTouchPanningRef.current || isMouseDraggingRef.current
            ? {}
            : { autoScale: true }),
          minimumWidth: cw < 400 ? 64 : 74,
          scaleMargins: { top: 0.08, bottom: 0.08 },
        },
      });
      syncRetinaSize();
    }).catch(() => {
      // ignore font ready errors
    });

    return () => {
      chartDisposed = true;
      disposedFonts = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (crosshairRafId !== null) window.cancelAnimationFrame(crosshairRafId);
      cancelCrosshairAnimations();
      window.cancelAnimationFrame(settleRaf);
      window.clearTimeout(settleT1);
      window.clearTimeout(settleT2);
      scheduleOverlayRafRef.current = null;
      el.removeEventListener('pointerdown', handlePointerDownCapture, true);
      el.removeEventListener('pointermove', handlePointerMoveCapture, true);
      el.removeEventListener('touchstart', handleTouchStart, true);
      el.removeEventListener('touchmove', handleTouchMove, true);
      el.removeEventListener('touchend', handleTouchEnd, true);
      el.removeEventListener('touchcancel', handleTouchEnd, true);
      el.removeEventListener('mousedown', handleMouseDown, true);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      el.removeEventListener('pointermove', handlePointerMove);
      el.removeEventListener('pointerup', handlePointerEnd);
      el.removeEventListener('pointercancel', handlePointerEnd);
      el.removeEventListener('mouseleave', handleMouseLeave);
      document.removeEventListener('touchstart', handleOutsidePointerDown, true);
      document.removeEventListener('pointerdown', handleOutsidePointerDown, true);
      el.removeEventListener('dblclick', handleDblClick);
      el.removeEventListener('wheel', handleWheel);
      window.removeEventListener('resize', syncRetinaSize);
      window.removeEventListener('orientationchange', syncRetinaSize);
      window.visualViewport?.removeEventListener('resize', syncRetinaSize);
      ro.disconnect();
      try {
        mcMarkersPluginRef.current?.detach();
      } catch {
        // ignore
      }
      mcMarkersPluginRef.current = null;
      chartApiRef.current = null;
      candleSeriesRef.current = null;
      lineModeSeriesRef.current = null;
      lastCandleSeriesTimeRef.current = null;
      lastLineSeriesTimeRef.current = null;
      ema20SeriesRef.current = null;
      ema50SeriesRef.current = null;
      ema200SeriesRef.current = null;
      bbUpperSeriesRef.current = null;
      bbBasisSeriesRef.current = null;
      bbLowerSeriesRef.current = null;
      mcPaneIdxRef.current = null;
      mcFlowSeriesRef.current = null;
      mcWt1SeriesRef.current = null;
      mcWt2SeriesRef.current = null;
      rsiPaneIdxRef.current = null;
      rsiSeriesRef.current = null;
      macdPaneIdxRef.current = null;
      macdHistSeriesRef.current = null;
      macdLineSeriesRef.current = null;
      macdSignalSeriesRef.current = null;
      stochKSeriesRef.current = null;
      stochDSeriesRef.current = null;
      try {
        chart.remove();
      } catch {
        // ignore already disposed chart
      }
    };
  }, []);

  useEffect(() => {
    const themeOpts = getChartThemeOptions(themeMode, showGrid, crosshairEnabled);
    chartApiRef.current?.applyOptions({
      ...themeOpts,
      rightPriceScale: {
        ...themeOpts.rightPriceScale,
        ...(manualPriceScaleRef.current || isDraggingPriceAxisRef.current || isTouchPanningRef.current || isMouseDraggingRef.current
          ? { autoScale: false }
          : {}),
      },
    });
    candleSeriesRef.current?.applyOptions(getCandleStyleOptions(themeMode));
    scheduleOverlayRafRef.current?.();
  }, [themeMode, showGrid, crosshairEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem(DRAWINGS_STORAGE_KEY, JSON.stringify(userDrawings));
    } catch {
      // ignore storage quota errors
    }
  }, [userDrawings]);

  useEffect(() => {
    const candles = latestCandlesRef.current;
    const cs = candleSeriesRef.current;
    const ls = lineModeSeriesRef.current;
    if (!cs || !ls) return;
    const lastBarTime = candles.length > 0 ? Number(candles[candles.length - 1].time) : null;
    if (chartVisualMode === 'line') {
      cs.applyOptions({ visible: false });
      ls.applyOptions({ visible: true });
      ls.setData(candles.map((c) => ({ time: c.time, value: c.close })));
      lastLineSeriesTimeRef.current = Number.isFinite(lastBarTime) ? lastBarTime : null;
    } else if (chartVisualMode === 'heikin') {
      ls.applyOptions({ visible: false });
      cs.applyOptions({ visible: true });
      cs.setData(toHeikinAshi(candles).map(toPureCandle));
      lastCandleSeriesTimeRef.current = Number.isFinite(lastBarTime) ? lastBarTime : null;
    } else {
      ls.applyOptions({ visible: false });
      cs.applyOptions({ visible: true });
      cs.setData(candles.map(toPureCandle));
      lastCandleSeriesTimeRef.current = Number.isFinite(lastBarTime) ? lastBarTime : null;
    }
    scheduleOverlayRafRef.current?.();
  }, [chartVisualMode]);

  useEffect(() => {
    if (!splitScreen) {
      if (splitChartApiRef.current) {
        splitChartApiRef.current.remove();
        splitChartApiRef.current = null;
        splitSeriesRef.current = null;
      }
      return;
    }
    const el = splitChartWrapRef.current;
    if (!el) return;
    const themeOpts = getChartThemeOptions(themeMode, showGrid, crosshairEnabledRef.current);
    const sc = createChart(el, {
      width: Math.max(240, Math.floor(el.clientWidth || window.innerWidth - 16)),
      height: Math.max(140, Math.floor(el.clientHeight || 160)),
      autoSize: false,
      layout: { ...themeOpts.layout, fontSize: 9.5, attributionLogo: false },
      grid: themeOpts.grid,
      crosshair: themeOpts.crosshair,
      trackingMode: {
        exitMode: TrackingModeExitMode.OnNextTap,
      },
      handleScroll: {
        horzTouchDrag: true,
        vertTouchDrag: false,
        mouseWheel: true,
        pressedMouseMove: true,
      },
      handleScale: {
        mouseWheel: true,
        pinch: true,
        axisPressedMouseMove: { time: true, price: false },
        axisDoubleClickReset: { time: true, price: true },
      },
      kineticScroll: { touch: true, mouse: true },
      timeScale: {
        ...themeOpts.timeScale,
        timeVisible: true,
        rightOffset: 2,
        barSpacing: 8,
        minBarSpacing: 2.5,
        fixLeftEdge: false,
        fixRightEdge: false,
      },
      rightPriceScale: {
        ...themeOpts.rightPriceScale,
        autoScale: true,
        scaleMargins: { top: 0.18, bottom: 0.18 },
        minimumWidth: 68,
      },
    });
    el.querySelectorAll('canvas').forEach((canvasEl) => {
      canvasEl.style.touchAction = 'pan-y';
    });
    const sSeries = sc.addSeries(CandlestickSeries, {
      ...getCandleStyleOptions(themeMode),
      wickVisible: true,
      priceLineVisible: true,
      lastValueVisible: true,
    });
    splitChartApiRef.current = sc;
    splitSeriesRef.current = sSeries;

    let splitDisposed = false;
    const clearSplitCrosshair = () => {
      if (splitDisposed || splitChartApiRef.current !== sc) return;
      try {
        sc.clearCrosshairPosition();
      } catch {
        // ignore
      }
    };
    const clearSplitOutside = (e: Event) => {
      const target = e.target;
      if (target instanceof Node && !el.contains(target)) {
        clearSplitCrosshair();
      }
    };
    el.addEventListener('touchend', clearSplitCrosshair, { passive: true });
    el.addEventListener('touchcancel', clearSplitCrosshair, { passive: true });
    el.addEventListener('mouseleave', clearSplitCrosshair, { passive: true });
    document.addEventListener('touchstart', clearSplitOutside, { passive: true, capture: true });
    document.addEventListener('pointerdown', clearSplitOutside, { passive: true, capture: true });

    const splitRo = new ResizeObserver((entries) => {
      if (splitDisposed || splitChartApiRef.current !== sc) return;
      const rect = entries[0]?.contentRect;
      const w = Math.floor(rect?.width || el.clientWidth);
      const h = Math.floor(rect?.height || el.clientHeight);
      if (w > 20 && h > 20) sc.resize(w, h);
    });
    splitRo.observe(el);

    const controller = new AbortController();
    const syncSplit = async () => {
      try {
        const res = await fetchCandles(symbol, splitTf, controller.signal, { limit: 120 });
        if (!splitDisposed && splitChartApiRef.current === sc && res.candles.length > 0 && splitSeriesRef.current) {
          splitSeriesRef.current.setData(res.candles.map(toPureCandle));
          const sw = Math.max(180, el.clientWidth - 68);
          const sVisible = Math.min(res.candles.length, 48);
          const sSpacing = Math.max(5.5, Math.min(12, sw / (sVisible + 2)));
          const sFit = Math.max(14, Math.min(res.candles.length, Math.floor(sw / sSpacing) - 2));
          sc.timeScale().applyOptions({ barSpacing: sSpacing, rightOffset: 2, fixLeftEdge: res.candles.length >= sFit });
          sc.timeScale().setVisibleLogicalRange({
            from: Math.max(0, res.candles.length - sFit),
            to: res.candles.length - 1 + 2,
          });
        }
      } catch {
        // ignore abort
      }
    };
    void syncSplit();
    const timer = window.setInterval(() => void syncSplit(), 10_000);
    return () => {
      splitDisposed = true;
      controller.abort();
      window.clearInterval(timer);
      el.removeEventListener('touchend', clearSplitCrosshair);
      el.removeEventListener('touchcancel', clearSplitCrosshair);
      el.removeEventListener('mouseleave', clearSplitCrosshair);
      document.removeEventListener('touchstart', clearSplitOutside, true);
      document.removeEventListener('pointerdown', clearSplitOutside, true);
      splitRo.disconnect();
      splitChartApiRef.current = null;
      splitSeriesRef.current = null;
      try {
        sc.remove();
      } catch {
        // ignore
      }
    };
  }, [splitScreen, symbol, splitTf, themeMode, showGrid]);

  const refreshCollisionPriceFormatRef = useRef<(() => void) | null>(null);

  const applyCollisionPriceFormat = useCallback(() => {
    candleSeriesRef.current?.applyOptions({
      priceFormat: {
        type: 'custom',
        minMove: symbolMeta.minMove,
        formatter: (price: number) => {
          const series = candleSeriesRef.current;
          const chart = chartApiRef.current;
          const lp = livePriceRef.current;
          const curSym = symbolRef.current;
          const preview = dragPreviewRef.current;

          if (series && chart) {
            const pane = chart.paneSize(0);
            const paneH = pane?.height ?? 0;
            const rawTickY = series.priceToCoordinate(price);
            if (rawTickY !== null && Number.isFinite(Number(rawTickY)) && paneH > 0) {
              const ty = Number(rawTickY);

              // Live price + timer pill is 30px tall, clamped within [2, paneH - 32]
              if (lp !== null && Number.isFinite(lp)) {
                const rawLiveY = series.priceToCoordinate(lp);
                if (rawLiveY !== null && Number.isFinite(Number(rawLiveY))) {
                  const badgeH = 30;
                  let top = Number(rawLiveY) - badgeH / 2;
                  if (top + badgeH > paneH - 2) top = paneH - badgeH - 2;
                  else if (top < 2) top = 2;
                  const liveCenterY = top + badgeH / 2;
                  if (Math.abs(ty - liveCenterY) <= 28) {
                    return '';
                  }
                }
              }

              // Resolved right-axis Entry / TP / SL badge Y coordinates
              for (const badgeY of axisBadgeYsRef.current) {
                if (Math.abs(ty - badgeY) <= 19) {
                  return '';
                }
              }

              // Raw Entry / TP / SL / Limit / DragPreview coordinates for active symbol
              for (const p of demoPositionsRef.current) {
                if (p.symbol !== curSym) continue;
                const activeTp =
                  preview && preview.positionId === p.id && preview.kind === 'tp' ? preview.price : p.tp;
                const activeSl =
                  preview && preview.positionId === p.id && preview.kind === 'sl' ? preview.price : p.sl;
                const levels = [p.entryPrice, activeTp, activeSl];
                for (const lvl of levels) {
                  if (lvl !== undefined && Number.isFinite(lvl)) {
                    const ly = series.priceToCoordinate(lvl);
                    if (ly !== null && Number.isFinite(Number(ly)) && Math.abs(ty - Number(ly)) <= 19) {
                      return '';
                    }
                  }
                }
              }

              for (const ord of demoPendingOrdersRef.current) {
                if (ord.symbol !== curSym) continue;
                const ly = series.priceToCoordinate(ord.limitPrice);
                if (ly !== null && Number.isFinite(Number(ly)) && Math.abs(ty - Number(ly)) <= 19) {
                  return '';
                }
              }

              return price.toFixed(symbolMeta.precision);
            }
          }

          // Fallback before chart coordinates resolve
          const activeLevels: number[] = [];
          if (lp !== null && Number.isFinite(lp)) activeLevels.push(lp);
          for (const p of demoPositionsRef.current) {
            if (p.symbol !== curSym) continue;
            if (Number.isFinite(p.entryPrice)) activeLevels.push(p.entryPrice);
            if (p.tp !== undefined && Number.isFinite(p.tp)) activeLevels.push(p.tp);
            if (p.sl !== undefined && Number.isFinite(p.sl)) activeLevels.push(p.sl);
          }
          const threshold = (symbolMeta.minMove || 0.01) * 20;
          for (const lvl of activeLevels) {
            if (Math.abs(price - lvl) < threshold) {
              return '';
            }
          }
          return price.toFixed(symbolMeta.precision);
        },
      },
    });
  }, [symbolMeta.precision, symbolMeta.minMove]);

  refreshCollisionPriceFormatRef.current = applyCollisionPriceFormat;

  useEffect(() => {
    applyCollisionPriceFormat();
  }, [applyCollisionPriceFormat, demoPositions, demoPendingOrders, dragPreview, symbol]);

  const fitCandlesToViewport = useCallback((preserveHistoryIfScrolled = false) => {
    const chart = chartApiRef.current;
    const candles = latestCandlesRef.current;
    if (!chart || candles.length === 0) return;

    const containerW = chartWrapRef.current?.clientWidth || chart.paneSize(0).width || 360;

    if (!preserveHistoryIfScrolled) {
      manualPriceScaleRef.current = false;
      hasUserInteractedRef.current = false;
    }
    if (!manualPriceScaleRef.current) {
      const scaleOpts = {
        autoScale: true,
        minimumWidth: containerW < 400 ? 64 : 74,
        scaleMargins: { top: 0.08, bottom: 0.08 },
      };
      chart.priceScale('right').applyOptions(scaleOpts);
      candleSeriesRef.current?.priceScale().applyOptions({
        autoScale: true,
        scaleMargins: { top: 0.08, bottom: 0.08 },
      });
    }

    if (preserveHistoryIfScrolled && isScrolledHistoryRef.current && hasUserInteractedRef.current) {
      const currentRange = lockedLogicalRangeRef.current ?? chart.timeScale().getVisibleLogicalRange();
      if (currentRange && currentRange.to < candles.length - 1.5 && currentRange.to - currentRange.from > 0.5) {
        if (shiftOnNewBarRef.current) {
          shiftOnNewBarRef.current = false;
          chart.timeScale().applyOptions({ shiftVisibleRangeOnNewBar: false });
        }
        isProgrammaticRangeRef.current = true;
        try {
          chart.timeScale().setVisibleLogicalRange(currentRange);
        } finally {
          isProgrammaticRangeRef.current = false;
        }
        scheduleOverlayRafRef.current?.();
        return;
      }
    }

    const scaleMinW = containerW < 400 ? 64 : 74;
    const plotW = Math.max(120, containerW - scaleMinW);
    const rightPad = 2;
    const visibleBars = Math.min(candles.length, 30);
    const idealSpacing = Math.max(10, Math.min(20, plotW / (visibleBars + rightPad)));
    const fitCount = Math.max(12, Math.min(candles.length, Math.floor(plotW / idealSpacing) - rightPad));

    isScrolledHistoryRef.current = false;
    lockedLogicalRangeRef.current = null;
    shiftOnNewBarRef.current = true;
    chart.timeScale().applyOptions({
      barSpacing: idealSpacing,
      minBarSpacing: Math.min(2, Math.max(1.15, plotW / 250)),
      maxBarSpacing: 24,
      rightOffset: rightPad,
      fixLeftEdge: candles.length >= fitCount,
      shiftVisibleRangeOnNewBar: true,
    });

    isProgrammaticRangeRef.current = true;
    try {
      chart.timeScale().setVisibleLogicalRange({
        from: Math.max(0, candles.length - fitCount),
        to: candles.length - 1 + rightPad,
      });
    } finally {
      isProgrammaticRangeRef.current = false;
    }
    scheduleOverlayRafRef.current?.();
    overlayRedrawRef.current?.();
    tradeOverlaySyncRef.current?.();
    countdownSyncRef.current?.();
    window.requestAnimationFrame(() => {
      refreshCollisionPriceFormatRef.current?.();
    });
  }, []);

  const handleZoomIn = useCallback(() => {
    const chart = chartApiRef.current;
    if (!chart) return;
    hasUserInteractedRef.current = true;
    manualPriceScaleRef.current = false;
    const candles = latestCandlesRef.current;
    const ts = chart.timeScale();
    const range = ts.getVisibleLogicalRange();
    if (!range) return;
    const containerW = chartWrapRef.current?.clientWidth || chart.paneSize(0).width || 360;
    const plotW = Math.max(120, containerW - (containerW < 400 ? 64 : 74));
    const minSpacing = Math.min(2, Math.max(1.15, plotW / 250));
    const curSpacing = Number(ts.options().barSpacing) || Math.max(minSpacing, plotW / Math.max(10, range.to - range.from));
    const nextSpacing = Math.min(24, curSpacing * 1.35);
    const nextSpan = Math.max(6, Math.min(250, plotW / nextSpacing));
    const nearLive = !isScrolledHistoryRef.current && candles.length > 0 && range.to >= candles.length - 1.5;
    const nextRightOffset = 2;
    const nextTo = nearLive ? candles.length - 1 + nextRightOffset : range.to;
    const nextRange = { from: Math.max(-2, nextTo - nextSpan), to: nextTo };
    shiftOnNewBarRef.current = nearLive;
    if (!nearLive) lockedLogicalRangeRef.current = nextRange;
    ts.applyOptions({
      barSpacing: nextSpacing,
      minBarSpacing: minSpacing,
      maxBarSpacing: 24,
      rightOffset: nextRightOffset,
      fixLeftEdge: false,
      shiftVisibleRangeOnNewBar: nearLive,
    });
    chart.priceScale('right').applyOptions({
      autoScale: true,
      scaleMargins: { top: 0.08, bottom: 0.08 },
    });
    candleSeriesRef.current?.priceScale().applyOptions({
      autoScale: true,
      scaleMargins: { top: 0.08, bottom: 0.08 },
    });
    isProgrammaticRangeRef.current = true;
    try {
      ts.setVisibleLogicalRange(nextRange);
    } finally {
      isProgrammaticRangeRef.current = false;
    }
    scheduleOverlayRafRef.current?.();
    tradeOverlaySyncRef.current?.();
    window.requestAnimationFrame(() => {
      refreshCollisionPriceFormatRef.current?.();
    });
  }, []);

  const handleZoomOut = useCallback(() => {
    const chart = chartApiRef.current;
    if (!chart) return;
    hasUserInteractedRef.current = true;
    manualPriceScaleRef.current = false;
    const ts = chart.timeScale();
    const range = ts.getVisibleLogicalRange();
    if (!range) return;
    const candles = latestCandlesRef.current;
    const containerW = chartWrapRef.current?.clientWidth || chart.paneSize(0).width || 360;
    const plotW = Math.max(120, containerW - (containerW < 400 ? 64 : 74));
    const minSpacing = Math.min(2, Math.max(1.15, plotW / 250));
    const curSpacing = Number(ts.options().barSpacing) || Math.max(minSpacing, plotW / Math.max(10, range.to - range.from));
    const nextSpacing = Math.max(minSpacing, curSpacing * 0.72);
    const maxSpan = Math.min(250, Math.max(candles.length + 4, 80));
    const nextSpan = Math.min(maxSpan, Math.max(12, plotW / nextSpacing));
    const nearLive = !isScrolledHistoryRef.current && candles.length > 0 && range.to >= candles.length - 1.5;
    const nextRightOffset = 2;
    const nextTo = nearLive ? candles.length - 1 + nextRightOffset : range.to;
    const nextRange = { from: Math.max(-2, nextTo - nextSpan), to: nextTo };
    shiftOnNewBarRef.current = nearLive;
    if (!nearLive) lockedLogicalRangeRef.current = nextRange;
    ts.applyOptions({
      barSpacing: nextSpacing,
      minBarSpacing: minSpacing,
      maxBarSpacing: 24,
      rightOffset: nextRightOffset,
      fixLeftEdge: false,
      shiftVisibleRangeOnNewBar: nearLive,
    });
    chart.priceScale('right').applyOptions({
      autoScale: true,
      scaleMargins: { top: 0.08, bottom: 0.08 },
    });
    candleSeriesRef.current?.priceScale().applyOptions({
      autoScale: true,
      scaleMargins: { top: 0.08, bottom: 0.08 },
    });
    isProgrammaticRangeRef.current = true;
    try {
      ts.setVisibleLogicalRange(nextRange);
    } finally {
      isProgrammaticRangeRef.current = false;
    }
    scheduleOverlayRafRef.current?.();
    tradeOverlaySyncRef.current?.();
    window.requestAnimationFrame(() => {
      refreshCollisionPriceFormatRef.current?.();
    });
  }, []);

  const handleZoomReset = useCallback(() => {
    manualPriceScaleRef.current = false;
    hasUserInteractedRef.current = false;
    fitCandlesToViewport(false);
  }, [fitCandlesToViewport]);

  const handleJumpLive = useCallback(() => {
    manualPriceScaleRef.current = false;
    hasUserInteractedRef.current = false;
    fitCandlesToViewport(false);
  }, [fitCandlesToViewport]);

  const toggleFullScreen = useCallback(() => {
    setIsFullScreen((prev) => {
      const next = !prev;
      if (next) {
        savedScrollYRef.current = window.scrollY || window.pageYOffset || 0;
      }
      return next;
    });
  }, []);

  const prevFullScreenRef = useRef<boolean>(isFullScreen);
  useEffect(() => {
    if (isFullScreen) {
      document.body.classList.add('chart-fullscreen-active');
    } else {
      document.body.classList.remove('chart-fullscreen-active');
    }

    let fullScreenDisposed = false;
    let raf1: number | null = null;
    let raf2: number | null = null;
    const timers: number[] = [];

    const syncChartAfterViewportChange = (refitCandles: boolean) => {
      if (fullScreenDisposed) return;
      const el = chartWrapRef.current;
      const chart = chartApiRef.current;
      const series = candleSeriesRef.current;
      if (!chart) return;

      const themeOpts = getChartThemeOptions(themeMode, showGrid, crosshairEnabledRef.current);
      const keepManualScale =
        manualPriceScaleRef.current || isDraggingPriceAxisRef.current || isTouchPanningRef.current || isMouseDraggingRef.current;
      chart.applyOptions({
        ...themeOpts,
        rightPriceScale: {
          ...themeOpts.rightPriceScale,
          ...(keepManualScale ? { autoScale: false } : {}),
        },
        layout: {
          ...themeOpts.layout,
          attributionLogo: false,
        },
      });
      series?.applyOptions(getCandleStyleOptions(themeMode));

      const vpW = Math.floor(window.visualViewport?.width || window.innerWidth);
      const vpH = Math.floor(window.visualViewport?.height || window.innerHeight);
      const measuredW = Math.floor(el?.clientWidth || 0);
      const measuredH = Math.floor(el?.clientHeight || 0);
      const targetW = measuredW > 20 ? measuredW : Math.max(240, vpW);
      const targetH = measuredH > 20 ? measuredH : isFullScreen ? Math.max(240, vpH - 80) : Math.max(340, measuredH);

      if (targetW > 20 && targetH > 20) {
        chart.resize(targetW, targetH);
        chart.priceScale('right').applyOptions({
          ...(keepManualScale ? {} : { autoScale: true }),
          scaleMargins: { top: 0.08, bottom: 0.08 },
        });
        if (refitCandles) {
          fitCandlesToViewport(true);
        }
        scheduleOverlayRafRef.current?.();
      }
    };

    if (prevFullScreenRef.current !== isFullScreen) {
      const exitedFullScreen = prevFullScreenRef.current && !isFullScreen;
      prevFullScreenRef.current = isFullScreen;

      if (exitedFullScreen) {
        const restoreY = savedScrollYRef.current;
        if (restoreY > 0) {
          window.requestAnimationFrame(() => window.scrollTo(0, restoreY));
        }
      }

      syncChartAfterViewportChange(true);
      raf1 = window.requestAnimationFrame(() => {
        syncChartAfterViewportChange(true);
        raf2 = window.requestAnimationFrame(() => syncChartAfterViewportChange(true));
      });
      timers.push(window.setTimeout(() => syncChartAfterViewportChange(true), 60));
      timers.push(window.setTimeout(() => syncChartAfterViewportChange(true), 180));
      timers.push(window.setTimeout(() => syncChartAfterViewportChange(true), 340));
    }

    if (!isFullScreen) {
      return () => {
        fullScreenDisposed = true;
        if (raf1 !== null) window.cancelAnimationFrame(raf1);
        if (raf2 !== null) window.cancelAnimationFrame(raf2);
        timers.forEach((id) => window.clearTimeout(id));
        document.body.classList.remove('chart-fullscreen-active');
      };
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullScreen(false);
      }
    };

    const handleViewportChange = () => {
      timers.push(window.setTimeout(() => syncChartAfterViewportChange(false), 50));
      timers.push(window.setTimeout(() => syncChartAfterViewportChange(false), 200));
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('orientationchange', handleViewportChange);
    window.visualViewport?.addEventListener('resize', handleViewportChange);
    return () => {
      fullScreenDisposed = true;
      if (raf1 !== null) window.cancelAnimationFrame(raf1);
      if (raf2 !== null) window.cancelAnimationFrame(raf2);
      timers.forEach((id) => window.clearTimeout(id));
      document.body.classList.remove('chart-fullscreen-active');
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('orientationchange', handleViewportChange);
      window.visualViewport?.removeEventListener('resize', handleViewportChange);
    };
  }, [isFullScreen, fitCandlesToViewport, themeMode, showGrid]);

  const syncTechnicalIndicators = useCallback(
    (candles: TerminalCandle[], incrementalTickOnly = false) => {
      const chart = chartApiRef.current;
      if (!chart || candles.length === 0) return;

      // Fast O(1) incremental tick update for EMA, BB, RSI & MACD/StochRSI when only latest candle close moved
      if (incrementalTickOnly && candles.length >= 200) {
        const tail = candles.slice(-220);
        if (showEma20 && ema20SeriesRef.current) {
          const pts = calcEmaSeries(tail, 20);
          const pt = pts[pts.length - 1];
          if (pt) ema20SeriesRef.current.update(pt);
        }
        if (showEma50 && ema50SeriesRef.current) {
          const pts = calcEmaSeries(tail, 50);
          const pt = pts[pts.length - 1];
          if (pt) ema50SeriesRef.current.update(pt);
        }
        if (showBollinger && bbUpperSeriesRef.current && bbBasisSeriesRef.current && bbLowerSeriesRef.current) {
          const bb = calcBollingerSeries(tail, 20, 2);
          const u = bb.upper[bb.upper.length - 1];
          const b = bb.basis[bb.basis.length - 1];
          const l = bb.lower[bb.lower.length - 1];
          if (u && b && l) {
            bbUpperSeriesRef.current.update(u);
            bbBasisSeriesRef.current.update(b);
            bbLowerSeriesRef.current.update(l);
            if (bbUpperPointsRef.current.length > 0 && bbUpperPointsRef.current[bbUpperPointsRef.current.length - 1].time === u.time) {
              bbUpperPointsRef.current[bbUpperPointsRef.current.length - 1] = u;
              bbLowerPointsRef.current[bbLowerPointsRef.current.length - 1] = l;
            }
          }
        }
        if (showMarketCipher && mcFlowSeriesRef.current && mcWt1SeriesRef.current && mcWt2SeriesRef.current) {
          const mcTail = calcMarketCipherEngine(tail);
          const lastMc = mcTail.points[mcTail.points.length - 1];
          if (lastMc) {
            mcFlowSeriesRef.current.update({ time: lastMc.time, value: lastMc.moneyFlow });
            mcWt1SeriesRef.current.update({ time: lastMc.time, value: lastMc.wt1 });
            mcWt2SeriesRef.current.update({ time: lastMc.time, value: lastMc.wt2 });
            setCipherSnapshot({ wt1: lastMc.wt1, wt2: lastMc.wt2, mf: lastMc.moneyFlow });
          }
        }
        if (showRsi && rsiSeriesRef.current) {
          const rsiSlice = calcRsiSeries(candles.slice(-120), 14);
          const lastRsi = rsiSlice[rsiSlice.length - 1];
          if (lastRsi) {
            rsiSeriesRef.current.update(lastRsi);
            setLiveRsi(lastRsi.value);
          }
        }
        if (
          showMacdStochRsi &&
          macdHistSeriesRef.current &&
          macdLineSeriesRef.current &&
          macdSignalSeriesRef.current &&
          stochKSeriesRef.current &&
          stochDSeriesRef.current
        ) {
          const macdTail = calcMacdSeries(tail);
          const lastMacd = macdTail[macdTail.length - 1];
          if (lastMacd) {
            macdHistSeriesRef.current.update({
              time: lastMacd.time,
              value: lastMacd.histogram,
              color: lastMacd.histogram >= 0 ? 'rgba(16, 185, 129, 0.55)' : 'rgba(244, 63, 94, 0.55)',
            });
            macdLineSeriesRef.current.update({ time: lastMacd.time, value: lastMacd.macd });
            macdSignalSeriesRef.current.update({ time: lastMacd.time, value: lastMacd.signal });
          }
          const stochTail = calcStochRsiSeries(candles.slice(-140));
          const lastStoch = stochTail[stochTail.length - 1];
          if (lastStoch) {
            stochKSeriesRef.current.update({ time: lastStoch.time, value: lastStoch.k });
            stochDSeriesRef.current.update({ time: lastStoch.time, value: lastStoch.d });
          }
        }
        scheduleOverlayRafRef.current?.();
        return;
      }

      if (ema20SeriesRef.current) {
        ema20SeriesRef.current.applyOptions({ visible: showEma20 });
        ema20SeriesRef.current.setData(showEma20 ? calcEmaSeries(candles, 20) : []);
      }
      if (ema50SeriesRef.current) {
        ema50SeriesRef.current.applyOptions({ visible: showEma50 });
        ema50SeriesRef.current.setData(showEma50 ? calcEmaSeries(candles, 50) : []);
      }
      if (ema200SeriesRef.current) {
        ema200SeriesRef.current.applyOptions({ visible: showEma200 });
        ema200SeriesRef.current.setData(showEma200 ? calcEmaSeries(candles, 200) : []);
      }

      if (bbUpperSeriesRef.current && bbBasisSeriesRef.current && bbLowerSeriesRef.current) {
        bbUpperSeriesRef.current.applyOptions({ visible: showBollinger });
        bbBasisSeriesRef.current.applyOptions({ visible: showBollinger });
        bbLowerSeriesRef.current.applyOptions({ visible: showBollinger });
        if (showBollinger) {
          const bb = calcBollingerSeries(candles, 20, 2);
          bbUpperSeriesRef.current.setData(bb.upper);
          bbBasisSeriesRef.current.setData(bb.basis);
          bbLowerSeriesRef.current.setData(bb.lower);
          bbUpperPointsRef.current = bb.upper;
          bbLowerPointsRef.current = bb.lower;
        } else {
          bbUpperSeriesRef.current.setData([]);
          bbBasisSeriesRef.current.setData([]);
          bbLowerSeriesRef.current.setData([]);
          bbUpperPointsRef.current = [];
          bbLowerPointsRef.current = [];
        }
      }

      // Deterministic sequential sub-pane allocation directly beneath Pane 0:
      // 1st priority: Market Cipher Wave, 2nd: RSI(14), 3rd: MACD + StochRSI
      let nextPaneIdx = 1;
      const targetMcPane = showMarketCipher ? nextPaneIdx++ : null;
      const targetRsiPane = showRsi ? nextPaneIdx++ : null;
      const targetMacdPane = showMacdStochRsi ? nextPaneIdx++ : null;

      const removeMarketCipherSeries = () => {
        mcMarkersPluginRef.current?.detach();
        mcMarkersPluginRef.current = null;
        for (const r of [mcFlowSeriesRef, mcWt1SeriesRef, mcWt2SeriesRef] as const) {
          if (r.current) {
            try {
              chart.removeSeries(r.current);
            } catch {
              // already removed
            }
            r.current = null;
          }
        }
        mcPaneIdxRef.current = null;
      };

      const removeRsiPaneSeries = () => {
        if (rsiSeriesRef.current) {
          try {
            chart.removeSeries(rsiSeriesRef.current);
          } catch {
            // already removed
          }
          rsiSeriesRef.current = null;
        }
        rsiPaneIdxRef.current = null;
      };

      const removeMacdPaneSeries = () => {
        const refs = [
          macdHistSeriesRef,
          macdLineSeriesRef,
          macdSignalSeriesRef,
          stochKSeriesRef,
          stochDSeriesRef,
        ] as const;
        for (const r of refs) {
          if (r.current) {
            try {
              chart.removeSeries(r.current);
            } catch {
              // already removed
            }
            r.current = null;
          }
        }
        macdPaneIdxRef.current = null;
      };

      // Remove any stale or shifted sub-panes BEFORE recreating on new target indices
      if (!showMarketCipher || (mcPaneIdxRef.current !== null && mcPaneIdxRef.current !== targetMcPane)) {
        removeMarketCipherSeries();
      }
      if (!showRsi || (rsiPaneIdxRef.current !== null && rsiPaneIdxRef.current !== targetRsiPane)) {
        removeRsiPaneSeries();
      }
      if (!showMacdStochRsi || (macdPaneIdxRef.current !== null && macdPaneIdxRef.current !== targetMacdPane)) {
        removeMacdPaneSeries();
      }

      if (showMarketCipher && targetMcPane !== null) {
        if (!mcFlowSeriesRef.current || !mcWt1SeriesRef.current || !mcWt2SeriesRef.current) {
          const flowSeries = chart.addSeries(
            BaselineSeries,
            {
              baseValue: { type: 'price', price: 0 },
              topFillColor1: 'rgba(16, 185, 129, 0.38)',
              topFillColor2: 'rgba(16, 185, 129, 0.06)',
              topLineColor: '#10B981',
              bottomFillColor1: 'rgba(244, 63, 94, 0.06)',
              bottomFillColor2: 'rgba(244, 63, 94, 0.38)',
              bottomLineColor: '#F43F5E',
              lineWidth: 1,
              priceFormat: { type: 'price', precision: 1, minMove: 0.1 },
              priceLineVisible: false,
              lastValueVisible: false,
              crosshairMarkerVisible: false,
            },
            targetMcPane
          );
          const wt1Series = chart.addSeries(
            LineSeries,
            {
              color: '#0284C7',
              lineWidth: 2,
              title: 'WT1',
              priceFormat: { type: 'price', precision: 1, minMove: 0.1 },
              lastValueVisible: true,
              priceLineVisible: false,
            },
            targetMcPane
          );
          const wt2Series = chart.addSeries(
            LineSeries,
            {
              color: '#6366F1',
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              title: 'WT2',
              priceFormat: { type: 'price', precision: 1, minMove: 0.1 },
              lastValueVisible: false,
              priceLineVisible: false,
              crosshairMarkerVisible: false,
            },
            targetMcPane
          );
          wt1Series.createPriceLine({
            price: 60,
            color: 'rgba(244, 63, 94, 0.55)',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: '+60',
          });
          wt1Series.createPriceLine({
            price: 0,
            color: 'rgba(148, 163, 184, 0.45)',
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: false,
          });
          wt1Series.createPriceLine({
            price: -60,
            color: 'rgba(16, 185, 129, 0.55)',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: '-60',
          });
          mcMarkersPluginRef.current = createSeriesMarkers(wt1Series, []);
          mcFlowSeriesRef.current = flowSeries;
          mcWt1SeriesRef.current = wt1Series;
          mcWt2SeriesRef.current = wt2Series;
          mcPaneIdxRef.current = targetMcPane;
          chart.panes()[targetMcPane]?.setHeight(96);
        }

        const cipherOut = calcMarketCipherEngine(candles);
        mcFlowSeriesRef.current.setData(cipherOut.points.map((p) => ({ time: p.time, value: p.moneyFlow })));
        mcWt1SeriesRef.current.setData(cipherOut.points.map((p) => ({ time: p.time, value: p.wt1 })));
        mcWt2SeriesRef.current.setData(cipherOut.points.map((p) => ({ time: p.time, value: p.wt2 })));
        const dots: SeriesMarker<Time>[] = cipherOut.points
          .filter((p) => p.dot !== null)
          .map((p) => ({
            time: p.time,
            position: 'inBar' as const,
            color: p.dot === 'GREEN' ? '#10B981' : '#F43F5E',
            shape: 'circle' as const,
            size: 1.4,
          }));
        mcMarkersPluginRef.current?.setMarkers(dots);
        setCipherSnapshot({
          wt1: cipherOut.latestWt1,
          wt2: cipherOut.latestWt2,
          mf: cipherOut.latestMoneyFlow,
        });
      } else {
        setCipherSnapshot(null);
      }

      if (showRsi && targetRsiPane !== null) {
        if (!rsiSeriesRef.current) {
          const rsiSeries = chart.addSeries(
            LineSeries,
            {
              color: '#A78BFA',
              lineWidth: 2,
              title: 'RSI(14)',
              priceFormat: { type: 'price', precision: 1, minMove: 0.1 },
              lastValueVisible: true,
              priceLineVisible: false,
            },
            targetRsiPane
          );
          rsiSeries.createPriceLine({
            price: 70,
            color: 'rgba(242, 54, 69, 0.7)',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: '70',
          });
          rsiSeries.createPriceLine({
            price: 50,
            color: 'rgba(139, 149, 165, 0.35)',
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: false,
          });
          rsiSeries.createPriceLine({
            price: 30,
            color: 'rgba(8, 153, 129, 0.7)',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: '30',
          });
          rsiSeriesRef.current = rsiSeries;
          rsiPaneIdxRef.current = targetRsiPane;
          chart.panes()[targetRsiPane]?.setHeight(90);
        }
        const rsiData = calcRsiSeries(candles, 14);
        rsiSeriesRef.current.setData(rsiData);
        setLiveRsi(rsiData.length > 0 ? rsiData[rsiData.length - 1].value : null);
      } else {
        setLiveRsi(null);
      }

      if (showMacdStochRsi && targetMacdPane !== null) {
        if (!macdHistSeriesRef.current) {
          const hist = chart.addSeries(
            HistogramSeries,
            {
              priceScaleId: 'right',
              priceLineVisible: false,
              lastValueVisible: false,
              base: 0,
            },
            targetMacdPane
          );
          const macdL = chart.addSeries(
            LineSeries,
            {
              priceScaleId: 'right',
              color: '#0284C7',
              lineWidth: 1,
              title: 'MACD',
              priceLineVisible: false,
              lastValueVisible: false,
              crosshairMarkerVisible: false,
            },
            targetMacdPane
          );
          const sigL = chart.addSeries(
            LineSeries,
            {
              priceScaleId: 'right',
              color: '#D97706',
              lineWidth: 1,
              title: 'Sig',
              priceLineVisible: false,
              lastValueVisible: false,
              crosshairMarkerVisible: false,
            },
            targetMacdPane
          );
          const stochK = chart.addSeries(
            LineSeries,
            {
              priceScaleId: 'left',
              color: '#10B981',
              lineWidth: 1,
              title: '%K',
              priceFormat: { type: 'price', precision: 0, minMove: 1 },
              priceLineVisible: false,
              lastValueVisible: true,
              crosshairMarkerVisible: false,
            },
            targetMacdPane
          );
          const stochD = chart.addSeries(
            LineSeries,
            {
              priceScaleId: 'left',
              color: '#F43F5E',
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              title: '%D',
              priceFormat: { type: 'price', precision: 0, minMove: 1 },
              priceLineVisible: false,
              lastValueVisible: false,
              crosshairMarkerVisible: false,
            },
            targetMacdPane
          );
          macdHistSeriesRef.current = hist;
          macdLineSeriesRef.current = macdL;
          macdSignalSeriesRef.current = sigL;
          stochKSeriesRef.current = stochK;
          stochDSeriesRef.current = stochD;
          macdPaneIdxRef.current = targetMacdPane;
          chart.panes()[targetMacdPane]?.setHeight(96);
        }

        const macdData = calcMacdSeries(candles);
        const stochData = calcStochRsiSeries(candles);
        macdHistSeriesRef.current?.setData(
          macdData.map((d) => ({
            time: d.time,
            value: d.histogram,
            color: d.histogram >= 0 ? 'rgba(16, 185, 129, 0.55)' : 'rgba(244, 63, 94, 0.55)',
          }))
        );
        macdLineSeriesRef.current?.setData(macdData.map((d) => ({ time: d.time, value: d.macd })));
        macdSignalSeriesRef.current?.setData(macdData.map((d) => ({ time: d.time, value: d.signal })));
        stochKSeriesRef.current?.setData(stochData.map((d) => ({ time: d.time, value: d.k })));
        stochDSeriesRef.current?.setData(stochData.map((d) => ({ time: d.time, value: d.d })));
      }

      if (!hasUserInteractedRef.current && !isScrolledHistoryRef.current && candles.length > 0 && chartApiRef.current === chart) {
        const w = chartWrapRef.current?.clientWidth || chart.paneSize(0).width || 360;
        const plotW = Math.max(120, w - (w < 400 ? 64 : 74));
        const rightPad = 2;
        const visibleBars = Math.min(candles.length, 30);
        const idealSpacing = Math.max(10, Math.min(20, plotW / (visibleBars + rightPad)));
        const fitCount = Math.max(12, Math.min(candles.length, Math.floor(plotW / idealSpacing) - rightPad));
        chart.timeScale().applyOptions({
          barSpacing: idealSpacing,
          rightOffset: rightPad,
          fixLeftEdge: candles.length >= fitCount,
          shiftVisibleRangeOnNewBar: true,
        });
        isProgrammaticRangeRef.current = true;
        try {
          chart.timeScale().setVisibleLogicalRange({
            from: Math.max(0, candles.length - fitCount),
            to: candles.length - 1 + rightPad,
          });
        } finally {
          isProgrammaticRangeRef.current = false;
        }
      }

      scheduleOverlayRafRef.current?.();
    },
    [showEma20, showEma50, showEma200, showBollinger, showMarketCipher, showRsi, showMacdStochRsi]
  );

  useEffect(() => {
    if (latestCandlesRef.current.length > 0) {
      syncTechnicalIndicators(latestCandlesRef.current, false);
    }
  }, [syncTechnicalIndicators]);

  useEffect(() => {
    if (!showCvdFootprint) {
      setCvdSummary(null);
      return;
    }
    const candles = latestCandlesRef.current;
    if (candles.length === 0) {
      setCvdSummary(null);
      return;
    }
    setCvdSummary(calcCvdFootprintEngine(candles, liveDeltaMapRef.current));
  }, [showCvdFootprint, liveDeltaVersion, symbol, timeframe, latestBarSnapshot]);

  const runSmcAnalysis = useCallback(
    (candles: TerminalCandle[], targetSym?: SmcSymbol, syncQuoteState = true) => {
      if (candles.length < 14) {
        setStructureOverlay(null);
        setAiAnalysis(null);
        setChartKeySrZones(null);
        if (syncQuoteState && candles.length > 0) {
          const latest = candles[candles.length - 1];
          if (Number.isFinite(latest.close) && latest.close > 0) {
            setLiveQuote({ symbol: targetSym ?? symbolRef.current, price: latest.close });
          }
          setIsBullTick(latest.close >= latest.open);
          setLatestBarSnapshot(latest);
        }
        return;
      }
      const analysisCandles = candles.length > 650 ? candles.slice(-650) : candles;
      const result = analyzeChartStructure(analysisCandles, timeframeRef.current);
      if (!result) return;
      setStructureOverlay(result);
      setSmc(result.smc);
      syncUnifiedFromBars(
        analysisCandles,
        result,
        htfTrendRef.current,
        targetSym ?? symbolRef.current,
        timeframeRef.current,
        precisionRef.current
      );
      if (syncQuoteState) {
        const latest = candles[candles.length - 1];
        if (Number.isFinite(latest.close) && latest.close > 0) {
          setLiveQuote({ symbol: targetSym ?? symbolRef.current, price: latest.close });
        }
        setIsBullTick(latest.close >= latest.open);
        setLatestBarSnapshot(latest);
      }
      scheduleOverlayRafRef.current?.();
    },
    [syncUnifiedFromBars]
  );

  const syncTechnicalIndicatorsRef = useRef(syncTechnicalIndicators);
  const runSmcAnalysisRef = useRef(runSmcAnalysis);

  useEffect(() => {
    syncTechnicalIndicatorsRef.current = syncTechnicalIndicators;
  }, [syncTechnicalIndicators]);

  useEffect(() => {
    runSmcAnalysisRef.current = runSmcAnalysis;
  }, [runSmcAnalysis]);

  const syncMainVisualSeries = useCallback((candles: TerminalCandle[]) => {
    const cs = candleSeriesRef.current;
    const ls = lineModeSeriesRef.current;
    if (!cs) return;
    const lastBarTime = candles.length > 0 ? Number(candles[candles.length - 1].time) : null;
    const nextLast = Number.isFinite(lastBarTime) ? lastBarTime : null;
    if (chartVisualModeRef.current === 'line') {
      cs.applyOptions({ visible: false });
      ls?.applyOptions({ visible: true });
      ls?.setData(candles.map((c) => ({ time: c.time, value: c.close })));
      lastLineSeriesTimeRef.current = nextLast;
    } else if (chartVisualModeRef.current === 'heikin') {
      ls?.applyOptions({ visible: false });
      cs.applyOptions({ visible: true });
      cs.setData(toHeikinAshi(candles).map(toPureCandle));
      lastCandleSeriesTimeRef.current = nextLast;
    } else {
      ls?.applyOptions({ visible: false });
      cs.applyOptions({ visible: true });
      cs.setData(candles.map(toPureCandle));
      lastCandleSeriesTimeRef.current = nextLast;
    }
  }, []);

  // Replay Mode helpers & timer
  const applyReplaySlice = useCallback(
    (nextIdx: number) => {
      const full = fullCandlesRef.current;
      if (full.length === 0 || !candleSeriesRef.current) return;
      const clamped = Math.max(20, Math.min(full.length, nextIdx));
      const sliced = full.slice(0, clamped);
      latestCandlesRef.current = sliced;
      syncMainVisualSeries(sliced);
      const last = sliced[sliced.length - 1];
      candleSeriesRef.current.applyOptions({
        priceLineColor: last.close >= last.open ? '#10B981' : '#F43F5E',
      });
      syncTechnicalIndicators(sliced, false);
      runSmcAnalysis(sliced);
      setReplayIndex(clamped);
    },
    [runSmcAnalysis, syncTechnicalIndicators, syncMainVisualSeries]
  );

  const toggleReplayMode = useCallback(() => {
    if (replayActive) {
      setReplayPlaying(false);
      setReplayActive(false);
      const full = fullCandlesRef.current;
      if (full.length > 0 && candleSeriesRef.current) {
        latestCandlesRef.current = full;
        syncMainVisualSeries(full);
        const last = full[full.length - 1];
        candleSeriesRef.current.applyOptions({
          priceLineColor: last.close >= last.open ? '#10B981' : '#F43F5E',
        });
        syncTechnicalIndicators(full, false);
        runSmcAnalysis(full);
      }
      return;
    }

    const full = fullCandlesRef.current;
    if (full.length < 25) return;
    setReplayTotal(full.length);
    setReplayActive(true);
    setReplayPlaying(false);
    const startIdx = Math.max(24, Math.floor(full.length * 0.55));
    applyReplaySlice(startIdx);
  }, [replayActive, applyReplaySlice, runSmcAnalysis, syncTechnicalIndicators, syncMainVisualSeries]);

  useEffect(() => {
    if (!replayActive || !replayPlaying) return;
    const ms = replaySpeed === 1 ? 700 : replaySpeed === 2 ? 350 : 160;
    const timer = window.setInterval(() => {
      const fullLen = fullCandlesRef.current.length;
      setReplayIndex((curr) => {
        if (curr >= fullLen) {
          setReplayPlaying(false);
          return curr;
        }
        const next = curr + 1;
        const sliced = fullCandlesRef.current.slice(0, next);
        latestCandlesRef.current = sliced;
        syncMainVisualSeries(sliced);
        const last = sliced[sliced.length - 1];
        candleSeriesRef.current?.applyOptions({
          priceLineColor: last.close >= last.open ? '#10B981' : '#F43F5E',
        });
        syncTechnicalIndicators(sliced, false);
        runSmcAnalysis(sliced);
        if (next >= fullLen) setReplayPlaying(false);
        return next;
      });
    }, ms);
    return () => window.clearInterval(timer);
  }, [replayActive, replayPlaying, replaySpeed, runSmcAnalysis, syncTechnicalIndicators, syncMainVisualSeries]);

  // Real-Time WebSocket Engine + Backward Infinite Scroll + Gap Sync on Wake
  useEffect(() => {
    const activeSym = symbol;
    const controller = new AbortController();
    let reconnectTimer: number | null = null;
    let watchdogTimer: number | null = null;
    let initFitRaf: number | null = null;
    let initFitTimer: number | null = null;
    let prependSyncTimer: number | null = null;
    let tickDrawCount = 0;
    let reconnectAttempt = 0;
    let lastMessageAt = Date.now();
    let disposed = false;

    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }

    setLoadError(null);
    setStreamStatus(isMarketOpenForSymbol(symbol) ? 'CONNECTING' : 'CLOSED');
    setReplayActive(false);
    setReplayPlaying(false);

    const tfSecInit = TIMEFRAME_SECONDS[timeframe] ?? 900;
    const prevSymbol = prevLoadedSymbolRef.current;
    const prevCandles = fullCandlesRef.current;
    prevLoadedSymbolRef.current = symbol;
    const warmStart = loadWarmTerminalCandles(symbol, timeframe, tfSecInit, prevSymbol, prevCandles);
    let warmSeeded = false;

    historicalLoadedRef.current = false;
    hasMoreHistoryRef.current = true;
    apiExhaustedForHistoryRef.current = false;
    isLoadingHistoryRef.current = false;
    isScrolledHistoryRef.current = false;
    hasUserInteractedRef.current = false;
    lockedLogicalRangeRef.current = null;
    shiftOnNewBarRef.current = true;
    setStructureOverlay(null);
    liveDeltaMapRef.current.clear();
    setLiveDeltaVersion(0);

    if (warmStart && warmStart.candles.length >= 2) {
      const warmCandles = sanitizeCandles(warmStart.candles, tfSecInit);
      if (warmCandles.length >= 2) {
        warmSeeded = true;
        fullCandlesRef.current = [...warmCandles];
        latestCandlesRef.current = [...warmCandles];
        isProgrammaticRangeRef.current = true;
        try {
          const wLastTime = Number(warmCandles[warmCandles.length - 1].time);
          const safeWarmLastTime = Number.isFinite(wLastTime) ? wLastTime : null;
          if (chartVisualModeRef.current === 'heikin') {
            candleSeriesRef.current?.setData(toHeikinAshi(warmCandles).map(toPureCandle));
          } else {
            candleSeriesRef.current?.setData(warmCandles.map(toPureCandle));
          }
          lastCandleSeriesTimeRef.current = safeWarmLastTime;
          lineModeSeriesRef.current?.setData(warmCandles.map((c) => ({ time: c.time, value: c.close })));
          lastLineSeriesTimeRef.current = safeWarmLastTime;
        } finally {
          isProgrammaticRangeRef.current = false;
        }
        const warmLast = warmCandles[warmCandles.length - 1];
        const warmBull = warmLast.close >= warmLast.open;
        lastPriceLineBullRef.current = warmBull;
        candleSeriesRef.current?.applyOptions({
          priceLineColor: warmBull ? '#10B981' : '#F43F5E',
        });
        lineModeSeriesRef.current?.applyOptions({
          priceLineColor: warmBull ? '#10B981' : '#F43F5E',
        });
        fitCandlesToViewport(false);
        syncTechnicalIndicatorsRef.current(warmCandles, false);
      }
    }

    if (!warmSeeded && prevSymbol !== symbol) {
      chartApiRef.current?.timeScale().applyOptions({
        barSpacing: 11,
        rightOffset: 2,
        fixLeftEdge: false,
        shiftVisibleRangeOnNewBar: true,
      });
      fullCandlesRef.current = [];
      latestCandlesRef.current = [];
      candleSeriesRef.current?.setData([]);
      lineModeSeriesRef.current?.setData([]);
      lastCandleSeriesTimeRef.current = null;
      lastLineSeriesTimeRef.current = null;
      ema20SeriesRef.current?.setData([]);
      ema50SeriesRef.current?.setData([]);
      ema200SeriesRef.current?.setData([]);
      bbUpperSeriesRef.current?.setData([]);
      bbBasisSeriesRef.current?.setData([]);
      bbLowerSeriesRef.current?.setData([]);
      mcFlowSeriesRef.current?.setData([]);
      mcWt1SeriesRef.current?.setData([]);
      mcWt2SeriesRef.current?.setData([]);
      mcMarkersPluginRef.current?.setMarkers([]);
      rsiSeriesRef.current?.setData([]);
      bbUpperPointsRef.current = [];
      bbLowerPointsRef.current = [];
    }

    let liveSeriesRafId: number | null = null;
    let pendingSeriesBar: TerminalCandle | null = null;
    let pendingCommitSnapshot = false;
    let glideRafId: number | null = null;
    let glideFromPrice: number | null = null;
    let glideTargetPrice: number | null = null;
    let glideStartMs = 0;
    const GLIDE_DURATION_MS = 250;
    let lastGlideReactCommitMs = 0;

    const cancelPriceGlide = () => {
      if (glideRafId !== null) {
        window.cancelAnimationFrame(glideRafId);
        glideRafId = null;
      }
      glideFromPrice = null;
      glideTargetPrice = null;
    };

    const clearPendingSeriesRaf = () => {
      pendingSeriesBar = null;
      pendingCommitSnapshot = false;
      if (liveSeriesRafId !== null) {
        window.cancelAnimationFrame(liveSeriesRafId);
        liveSeriesRafId = null;
      }
      cancelPriceGlide();
    };

    const prependChunkToChart = (olderClean: TerminalCandle[]) => {
      const chart = chartApiRef.current;
      const currentExisting = fullCandlesRef.current;
      const addedCount = olderClean.length;
      if (addedCount === 0 || currentExisting.length === 0) return;

      const stepTfSec = TIMEFRAME_SECONDS[timeframe] ?? 900;
      const merged = sanitizeCandles([...olderClean, ...currentExisting], stepTfSec);
      const rangeBeforeSetData =
        lockedLogicalRangeRef.current ?? chart?.timeScale().getVisibleLogicalRange() ?? null;

      clearPendingSeriesRaf();
      fullCandlesRef.current = merged;
      latestCandlesRef.current = merged;
      setReplayTotal(merged.length);
      isProgrammaticRangeRef.current = true;
      try {
        syncMainVisualSeries(merged);
        const spanBefore = rangeBeforeSetData ? rangeBeforeSetData.to - rangeBeforeSetData.from : 0;
        if (chart && rangeBeforeSetData && addedCount > 0 && spanBefore > 0.5) {
          const shiftedRange = {
            from: rangeBeforeSetData.from + addedCount,
            to: rangeBeforeSetData.to + addedCount,
          };
          const scrolledBack = shiftedRange.to < merged.length - 1.5;
          isScrolledHistoryRef.current = scrolledBack;
          lockedLogicalRangeRef.current = scrolledBack ? shiftedRange : null;
          if (shiftOnNewBarRef.current !== !scrolledBack) {
            shiftOnNewBarRef.current = !scrolledBack;
            chart.timeScale().applyOptions({ shiftVisibleRangeOnNewBar: !scrolledBack });
          }
          chart.timeScale().setVisibleLogicalRange(shiftedRange);
        } else if (chart) {
          fitCandlesToViewport(false);
        }
      } finally {
        isProgrammaticRangeRef.current = false;
      }

      hasMoreHistoryRef.current = true;
      if (prependSyncTimer !== null) window.clearTimeout(prependSyncTimer);
      prependSyncTimer = window.setTimeout(() => {
        prependSyncTimer = null;
        if (!disposed && chartApiRef.current) {
          syncTechnicalIndicatorsRef.current(fullCandlesRef.current, false);
        }
      }, 16);
    };

    const loadOlderHistoryChunk = async () => {
      if (
        disposed ||
        !historicalLoadedRef.current ||
        !hasMoreHistoryRef.current ||
        isLoadingHistoryRef.current ||
        replayActiveRef.current
      ) {
        return;
      }
      const existing = fullCandlesRef.current;
      if (existing.length === 0) return;
      const oldestTs = existing[0].time;
      const stepTfSec = TIMEFRAME_SECONDS[timeframe] ?? 900;

      isLoadingHistoryRef.current = true;

      try {
        let olderClean: TerminalCandle[] = [];
        if (!apiExhaustedForHistoryRef.current) {
          const res = await fetchCandles(symbol, timeframe, controller.signal, {
            before: oldestTs,
            limit: 1000,
          });
          if (disposed) return;

          const olderRaw = res.candles.filter((c) => c.time < oldestTs);
          olderClean = sanitizeCandles(olderRaw, stepTfSec).filter((c) => c.time < oldestTs);
          if (!res.hasMore || olderClean.length === 0) {
            apiExhaustedForHistoryRef.current = true;
            hasMoreHistoryRef.current = false;
          }
        }

        if (disposed || olderClean.length === 0) {
          hasMoreHistoryRef.current = false;
          return;
        }
        if (symbol === 'XAUUSD' && existing.length > 0) {
          const boundaryDiff = Number((existing[0].open - olderClean[olderClean.length - 1].close).toFixed(2));
          if (Math.abs(boundaryDiff) > 1.5 && Math.abs(boundaryDiff) < existing[0].open * 0.25) {
            olderClean = alignXauCandlesSmoothly(olderClean, existing[0].open, 2).candles;
          }
        }
        prependChunkToChart(olderClean);
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError' && !disposed) {
          // Transient error: allow future retry without injecting simulated candles
        }
      } finally {
        if (!disposed) {
          isLoadingHistoryRef.current = false;
        }
      }
    };

    loadMoreHistoryRef.current = () => {
      void loadOlderHistoryChunk();
    };

    const tfSec = TIMEFRAME_SECONDS[timeframe] ?? 900;
    let lastRealClosePrice: number | null =
      warmSeeded && fullCandlesRef.current.length > 0
        ? fullCandlesRef.current[fullCandlesRef.current.length - 1].close
        : null;
    let lerpTargetPrice: number | null = lastRealClosePrice;
    let paxgBasisOffset = 0;
    let paxgBasisCalibrated = symbol !== 'XAUUSD';
    let lastRenderedAnimKey = '';
    let lastTradeSyncY: number | null = null;
    let countdownTimerId: number | null = null;
    let heartbeatTickTimerId: number | null = null;
    let spotWatchPollTimerId: number | null = null;
    let spotWatchInFlight = false;
    const offlineXauCacheKey = `tredaura_offline_xau_candles_v1_${timeframe}`;

    const saveOfflineXauCache = (bars: TerminalCandle[]) => {
      if (activeSym !== 'XAUUSD' || bars.length === 0) return;
      try {
        localStorage.setItem(offlineXauCacheKey, JSON.stringify(bars.slice(-300)));
      } catch {
        // ignore storage quota errors
      }
    };

    const preserveScrolledRangeAroundChartUpdate = (mutateSeries: () => void) => {
      const chart = chartApiRef.current;
      if (isTouchPanningRef.current || isMouseDraggingRef.current) {
        mutateSeries();
        return;
      }
      const shouldPreserve = isScrolledHistoryRef.current && Boolean(chart);
      const savedRange = shouldPreserve
        ? lockedLogicalRangeRef.current ?? chart?.timeScale().getVisibleLogicalRange() ?? null
        : null;
      if (shouldPreserve && chart && shiftOnNewBarRef.current) {
        shiftOnNewBarRef.current = false;
        chart.timeScale().applyOptions({ shiftVisibleRangeOnNewBar: false });
      }
      mutateSeries();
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
    };

    const syncQuoteDirect = (candle: TerminalCandle, commitReactSnapshot: boolean, smoothLiveCoord?: number) => {
      const rawPrice =
        typeof smoothLiveCoord === 'number' && Number.isFinite(smoothLiveCoord) && smoothLiveCoord > 0
          ? smoothLiveCoord
          : candle.close;
      if (Number.isFinite(rawPrice) && rawPrice > 0) {
        const roundedPrice = Number(rawPrice.toFixed(symbolMeta.precision));
        const isBull = rawPrice >= candle.open;
        livePriceRef.current = rawPrice;
        isBullTickRef.current = isBull;
        latestBarRef.current = candle;
        publishSymbolTickDirect(activeSym, roundedPrice, isBull);
        onLivePriceTickRef.current?.(activeSym, roundedPrice, isBull);
        if (commitReactSnapshot) {
          setLiveQuote({ symbol: activeSym, price: roundedPrice });
          setIsBullTick(isBull);
          setLatestBarSnapshot({ ...candle, close: roundedPrice });
        }
      }
    };

    const pushSmoothBarFrame = (
      bar: TerminalCandle,
      commitIndicatorSync: boolean,
      smoothLiveCoord?: number
    ) => {
      if (disposed || !candleSeriesRef.current) return;
      const barTime = Number(bar.time);
      const activeLastTime =
        chartVisualModeRef.current === 'line'
          ? lastLineSeriesTimeRef.current
          : lastCandleSeriesTimeRef.current;
      if (activeLastTime !== null && Number.isFinite(barTime) && barTime < activeLastTime) {
        return;
      }
      if (pendingSeriesBar && Number(pendingSeriesBar.time) <= barTime) {
        pendingSeriesBar = null;
      }
      const animKey = `${bar.time}:${bar.open}:${bar.close}:${bar.high}:${bar.low}`;
      if (animKey === lastRenderedAnimKey && !commitIndicatorSync) return;
      lastRenderedAnimKey = animKey;
      const bull = bar.close >= bar.open;
      const updateSeriesAndLine = () => {
        safeUpdateMainSeriesBar(bar);
        if (lastPriceLineBullRef.current !== bull) {
          lastPriceLineBullRef.current = bull;
          candleSeriesRef.current?.applyOptions({
            priceLineColor: bull ? '#10B981' : '#F43F5E',
          });
          lineModeSeriesRef.current?.applyOptions({
            priceLineColor: bull ? '#10B981' : '#F43F5E',
          });
        }
      };
      if (isTouchPanningRef.current || isMouseDraggingRef.current || isDraggingPriceAxisRef.current) {
        updateSeriesAndLine();
      } else {
        preserveScrolledRangeAroundChartUpdate(updateSeriesAndLine);
      }
      syncQuoteDirect(bar, commitIndicatorSync, smoothLiveCoord ?? bar.close);
      overlayRedrawRef.current?.();
      countdownSyncRef.current?.();
      domSyncRef.current?.();
      const series = candleSeriesRef.current;
      if (series) {
        const lyRaw = series.priceToCoordinate(smoothLiveCoord ?? bar.close);
        if (lyRaw !== null && Number.isFinite(Number(lyRaw))) {
          const ly = Number(lyRaw);
          if (commitIndicatorSync || lastTradeSyncY === null || Math.abs(ly - lastTradeSyncY) >= 0.5) {
            lastTradeSyncY = ly;
            tradeOverlaySyncRef.current?.();
          }
        }
      }
      tickDrawCount += 1;
      scheduleOverlayRafRef.current?.();
    };

    const stepPriceGlide = (now: number) => {
      glideRafId = null;
      if (disposed || !historicalLoadedRef.current || replayActiveRef.current || !candleSeriesRef.current) {
        return;
      }
      const fullArr = fullCandlesRef.current;
      const arr = latestCandlesRef.current;
      if (fullArr.length === 0 || glideFromPrice === null || glideTargetPrice === null) {
        return;
      }
      const lastFull = fullArr[fullArr.length - 1];
      const rawT = Math.min(1, Math.max(0, (now - glideStartMs) / GLIDE_DURATION_MS));
      const eased = 1 - Math.pow(1 - rawT, 3);
      const rawClose =
        rawT >= 1
          ? glideTargetPrice
          : glideFromPrice + (glideTargetPrice - glideFromPrice) * eased;
      const roundedClose = Number(rawClose.toFixed(symbolMeta.precision));
      const storedBar: TerminalCandle = {
        ...lastFull,
        open: lastFull.open,
        high: Number(Math.max(lastFull.open, lastFull.high, roundedClose).toFixed(symbolMeta.precision)),
        low: Number(Math.min(lastFull.open, lastFull.low, roundedClose).toFixed(symbolMeta.precision)),
        close: roundedClose,
      };
      fullArr[fullArr.length - 1] = storedBar;
      if (arr.length > 0 && arr[arr.length - 1].time === storedBar.time) {
        arr[arr.length - 1] = storedBar;
      }
      lastRealClosePrice = storedBar.close;

      const visualBar: TerminalCandle =
        rawT >= 1
          ? storedBar
          : {
              ...storedBar,
              high: Math.max(storedBar.high, rawClose),
              low: Math.min(storedBar.low, rawClose),
              close: rawClose,
            };

      const shouldCommitSnapshot = rawT >= 1 || now - lastGlideReactCommitMs >= 160;
      if (shouldCommitSnapshot) {
        lastGlideReactCommitMs = now;
      }
      pushSmoothBarFrame(visualBar, shouldCommitSnapshot, rawClose);

      if (rawT < 1) {
        glideRafId = window.requestAnimationFrame(stepPriceGlide);
      } else {
        glideFromPrice = null;
      }
    };

    const triggerPriceGlide = (targetPrice: number, startFromOverride?: number) => {
      if (disposed || !historicalLoadedRef.current || replayActiveRef.current) return;
      const currentDisplayed =
        startFromOverride ??
        livePriceRef.current ??
        fullCandlesRef.current[fullCandlesRef.current.length - 1]?.close ??
        targetPrice;
      glideFromPrice = currentDisplayed;
      glideTargetPrice = targetPrice;
      glideStartMs = performance.now();
      if (Math.abs(targetPrice - currentDisplayed) < 1e-7) {
        const lastFull = fullCandlesRef.current[fullCandlesRef.current.length - 1];
        if (lastFull) {
          pushSmoothBarFrame(lastFull, true, targetPrice);
        }
        return;
      }
      if (glideRafId === null) {
        glideRafId = window.requestAnimationFrame(stepPriceGlide);
      }
    };

    const ensureCountdownSyncTimer = () => {
      if (disposed || countdownTimerId !== null || !isMarketOpenForSymbol(activeSym)) return;
      countdownTimerId = window.setInterval(() => {
        if (disposed || !historicalLoadedRef.current || replayActiveRef.current) return;
        countdownSyncRef.current?.();
        headerCountdownSyncRef.current?.();
      }, 250);
    };

    // Independent 500ms Live Tick Heartbeat + Rollover Guard (Zero Freeze)
    const ensureLiveHeartbeatLoop = () => {
      if (disposed || heartbeatTickTimerId !== null || !isMarketOpenForSymbol(activeSym)) return;
      heartbeatTickTimerId = window.setInterval(() => {
        if (disposed || !historicalLoadedRef.current || replayActiveRef.current || !candleSeriesRef.current) return;
        if (!isMarketOpenForSymbol(activeSym)) return;
        const fullArr = fullCandlesRef.current;
        const arr = latestCandlesRef.current;
        if (fullArr.length === 0) return;

        const lastFull = fullArr[fullArr.length - 1];
        const nowBucket = (Math.floor(Math.floor(Date.now() / 1000) / tfSec) * tfSec) as UTCTimestamp;
        const target = lerpTargetPrice ?? lastFull.close;
        let rolledOver = false;

        if (nowBucket > lastFull.time) {
          rolledOver = true;
          const nextOpen = lastFull.close;
          const activeBar: TerminalCandle = {
            time: nowBucket,
            open: nextOpen,
            high: nextOpen,
            low: nextOpen,
            close: nextOpen,
            volume: 0,
          };
          fullArr.push(activeBar);
          if (arr.length === 0 || activeBar.time > arr[arr.length - 1].time) {
            arr.push(activeBar);
          } else {
            arr[arr.length - 1] = activeBar;
          }
          pushSmoothBarFrame(activeBar, true, nextOpen);
          if (Math.abs(target - nextOpen) >= 1e-6) {
            triggerPriceGlide(target, nextOpen);
          }
        } else if (glideRafId === null && Math.abs(target - lastFull.close) >= 1e-6) {
          triggerPriceGlide(target);
        } else {
          countdownSyncRef.current?.();
          domSyncRef.current?.();
        }

        if (rolledOver && !isTouchPanningRef.current && !isMouseDraggingRef.current) {
          preserveScrolledRangeAroundChartUpdate(() => {
            syncTechnicalIndicatorsRef.current(arr, false);
          });
          runSmcAnalysisRef.current(arr, activeSym, false);
        }
      }, 500);
    };

    // Independent fast Spot REST backup whenever WS pauses >1s (keeps target price fresh when Finnhub/WS stalls)
    const ensureSpotWatchBackup = () => {
      if (disposed || spotWatchPollTimerId !== null || !isMarketOpenForSymbol(activeSym)) return;
      spotWatchPollTimerId = window.setInterval(() => {
        if (disposed || !historicalLoadedRef.current || replayActiveRef.current || !isMarketOpenForSymbol(activeSym)) return;
        if (spotWatchInFlight) return;
        if (Date.now() - lastMessageAt < 1000) return;

        spotWatchInFlight = true;
        if (activeSym === 'XAUUSD') {
          fetch(apiUrl('/api/gold/spot'), { signal: controller.signal, cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .then((spotJson: { bid?: number; ask?: number; mid?: number } | null) => {
              if (disposed || !spotJson) return;
              const spotMid =
                typeof spotJson.bid === 'number' && typeof spotJson.ask === 'number' && spotJson.ask >= spotJson.bid
                  ? Number(((spotJson.bid + spotJson.ask) * 0.5).toFixed(symbolMeta.precision))
                  : typeof spotJson.mid === 'number'
                    ? Number(spotJson.mid.toFixed(symbolMeta.precision))
                    : null;
              if (spotMid === null || !Number.isFinite(spotMid) || spotMid <= 500) return;
              const lastFull = fullCandlesRef.current[fullCandlesRef.current.length - 1];
              if (lastFull && Math.abs(spotMid - lastFull.close) > Math.max(8.0, lastFull.close * 0.004)) return;
              lastMessageAt = Date.now();
              setStreamStatus('LIVE WS');
              const alignedBucket = (Math.floor(Math.floor(Date.now() / 1000) / tfSec) * tfSec) as UTCTimestamp;
              const lockedOpen = lastFull && lastFull.time === alignedBucket ? lastFull.open : lastFull ? lastFull.close : spotMid;
              applyIncomingCandle(
                {
                  time: alignedBucket,
                  open: lockedOpen,
                  high: Math.max(lockedOpen, spotMid),
                  low: Math.min(lockedOpen, spotMid),
                  close: spotMid,
                },
                false
              );
            })
            .catch(() => {
              // ignore transient poll error
            })
            .finally(() => {
              spotWatchInFlight = false;
            });
        } else {
          fetchCandles(activeSym, timeframe, controller.signal, { limit: 15 })
            .then((fresh) => {
              if (disposed || fresh.candles.length === 0) return;
              lastMessageAt = Date.now();
              setStreamStatus('LIVE WS');
              const latest = fresh.candles[fresh.candles.length - 1];
              applyIncomingCandle(latest, false);
            })
            .catch(() => {
              // ignore transient poll error
            })
            .finally(() => {
              spotWatchInFlight = false;
            });
        }
      }, 850);
    };

    const flushSeriesFrameRaf = () => {
      liveSeriesRafId = null;
      if (disposed || !candleSeriesRef.current) return;
      const pending = pendingSeriesBar;
      const shouldCommitSnapshot = pendingCommitSnapshot;
      pendingSeriesBar = null;
      pendingCommitSnapshot = false;
      if (!pending) return;
      const arrTail = latestCandlesRef.current[latestCandlesRef.current.length - 1];
      const targetBar =
        arrTail && Number(arrTail.time) >= Number(pending.time) ? arrTail : pending;
      pushSmoothBarFrame(targetBar, shouldCommitSnapshot);
    };

    const applyIncomingCandle = (
      incomingRaw: TerminalCandle,
      isClosed: boolean
    ) => {
      if (disposed || !candleSeriesRef.current || !historicalLoadedRef.current) return;
      if (!isMarketOpenForSymbol(activeSym)) return;
      if (
        !Number.isFinite(incomingRaw.time) ||
        !Number.isFinite(incomingRaw.open) ||
        !Number.isFinite(incomingRaw.high) ||
        !Number.isFinite(incomingRaw.low) ||
        !Number.isFinite(incomingRaw.close) ||
        incomingRaw.close <= 0
      ) {
        return;
      }

      // Strictly align bar timestamp to exact timeframe bucket (60s for 1m, 300s for 5m, etc.)
      const alignedTime = (Math.floor(Number(incomingRaw.time) / tfSec) * tfSec) as UTCTimestamp;
      const fullArr = fullCandlesRef.current;
      const realTickPrice = Number(incomingRaw.close.toFixed(symbolMeta.precision));
      const rawTickHigh = Number(Math.max(incomingRaw.high, realTickPrice).toFixed(symbolMeta.precision));
      const rawTickLow = Number(Math.min(incomingRaw.low, realTickPrice).toFixed(symbolMeta.precision));

      lerpTargetPrice = realTickPrice;
      const prevVisualClose =
        livePriceRef.current ??
        (fullArr.length > 0 ? fullArr[fullArr.length - 1].close : realTickPrice);

      const arr = latestCandlesRef.current;
      let isNewBar = false;

      let liveCandle: TerminalCandle = {
        ...incomingRaw,
        time: alignedTime,
        high: Number(Math.max(incomingRaw.open, rawTickHigh, realTickPrice).toFixed(symbolMeta.precision)),
        low: Number(Math.min(incomingRaw.open, rawTickLow, realTickPrice).toFixed(symbolMeta.precision)),
        close: realTickPrice,
      };

      if (fullArr.length > 0) {
        const lastFull = fullArr[fullArr.length - 1];
        if (alignedTime < lastFull.time) {
          return;
        }
        if (lastFull.time === alignedTime) {
          const lockedOpen = lastFull.open;
          const keepClose = isClosed ? realTickPrice : lastFull.close;
          // Expand High/Low cleanly from real ticks & locked open BEFORE easing close at 60 FPS
          const nextHigh = Number(Math.max(lockedOpen, lastFull.high, rawTickHigh, keepClose).toFixed(symbolMeta.precision));
          const nextLow = Number(Math.min(lockedOpen, lastFull.low, rawTickLow, keepClose).toFixed(symbolMeta.precision));
          liveCandle = {
            ...liveCandle,
            open: lockedOpen,
            high: nextHigh,
            low: nextLow,
            close: keepClose,
            volume: liveCandle.volume ?? lastFull.volume,
          };
          fullArr[fullArr.length - 1] = liveCandle;
        } else {
          // Every new candle opens cleanly at the previous candle's close while retaining real intrabar high/low wicks
          const connectedOpen = lastFull.close;
          const initClose = isClosed ? realTickPrice : connectedOpen;
          const nextHigh = Number(Math.max(connectedOpen, rawTickHigh, initClose).toFixed(symbolMeta.precision));
          const nextLow = Number(Math.min(connectedOpen, rawTickLow, initClose).toFixed(symbolMeta.precision));
          isNewBar = true;
          liveCandle = {
            ...liveCandle,
            open: connectedOpen,
            high: nextHigh,
            low: nextLow,
            close: initClose,
          };
          fullArr.push(liveCandle);
        }
      } else {
        fullArr.push(liveCandle);
      }

      lastRealClosePrice = liveCandle.close;

      if (replayActiveRef.current) {
        setReplayTotal(fullArr.length);
        return;
      }

      if (arr.length > 0) {
        const last = arr[arr.length - 1];
        if (last.time === liveCandle.time) {
          arr[arr.length - 1] = liveCandle;
        } else if (liveCandle.time > last.time) {
          arr.push(liveCandle);
          isNewBar = true;
        }
      } else {
        arr.push(liveCandle);
      }

      ensureCountdownSyncTimer();
      ensureLiveHeartbeatLoop();
      ensureSpotWatchBackup();

      if (isClosed) {
        cancelPriceGlide();
        pendingSeriesBar = liveCandle;
        pendingCommitSnapshot = true;
        if (liveSeriesRafId === null) {
          liveSeriesRafId = window.requestAnimationFrame(flushSeriesFrameRaf);
        }
      } else {
        triggerPriceGlide(realTickPrice, isNewBar ? liveCandle.open : prevVisualClose);
      }

      if (isTouchPanningRef.current || isMouseDraggingRef.current) return;

      if (isClosed || isNewBar) {
        if (activeSym === 'XAUUSD') {
          saveOfflineXauCache(arr);
        }
        preserveScrolledRangeAroundChartUpdate(() => {
          syncTechnicalIndicatorsRef.current(arr, false);
        });
        runSmcAnalysisRef.current(arr, activeSym, false);
        if (timeframe === '1m') {
          const snap = computeOmyeSnapshot(arr, 'LIVE 1m WS');
          if (snap) {
            const curU = getUnifiedSignal(`${activeSym}:${timeframeRef.current}`);
            const lockedSig: OmyeEngineState['signal'] | null = curU
              ? curU.trendSide === 'BUY'
                ? 'STRONG BUY'
                : curU.trendSide === 'SELL'
                  ? 'STRONG SELL'
                  : 'NEUTRAL'
              : null;
            setOmye(lockedSig ? { ...snap, signal: lockedSig } : snap);
          }
        }
      }
    };

    const syncMissedBarsAfterWake = async () => {
      if (disposed || !historicalLoadedRef.current || replayActiveRef.current || !isMarketOpenForSymbol(symbol)) return;
      try {
        const fresh = await fetchCandles(symbol, timeframe, controller.signal, { limit: 250 });
        if (disposed || fresh.candles.length === 0) return;
        const chart = chartApiRef.current;
        const prevLen = fullCandlesRef.current.length;
        const merged = sanitizeCandles([...fullCandlesRef.current, ...fresh.candles], tfSec);
        if (merged.length >= prevLen) {
          const prevRange =
            lockedLogicalRangeRef.current ?? chart?.timeScale().getVisibleLogicalRange() ?? null;
          clearPendingSeriesRaf();
          fullCandlesRef.current = merged;
          latestCandlesRef.current = merged;
          lastRealClosePrice = merged[merged.length - 1].close;
          setReplayTotal(merged.length);
          isProgrammaticRangeRef.current = true;
          try {
            syncMainVisualSeries(merged);
            const prevSpan = prevRange ? prevRange.to - prevRange.from : 0;
            if (chart && isScrolledHistoryRef.current && prevRange && prevSpan > 0.5) {
              if (shiftOnNewBarRef.current) {
                shiftOnNewBarRef.current = false;
                chart.timeScale().applyOptions({ shiftVisibleRangeOnNewBar: false });
              }
              chart.timeScale().setVisibleLogicalRange(prevRange);
            } else if (chart && !prevRange && !hasUserInteractedRef.current) {
              fitCandlesToViewport(false);
            }
          } finally {
            isProgrammaticRangeRef.current = false;
          }
          syncTechnicalIndicatorsRef.current(merged, false);
          runSmcAnalysisRef.current(merged, activeSym, false);
        }
      } catch {
        // ignore transient wake-sync failure
      }
    };

    let goldPollTimer: number | null = null;
    const startGoldFallbackPoll = () => {
      if (goldPollTimer !== null || disposed || !isMarketOpenForSymbol(symbol)) return;
      goldPollTimer = window.setInterval(() => {
        if (disposed || !isMarketOpenForSymbol(symbol)) return;
        fetchCandles(symbol, timeframe, controller.signal, { limit: 50 })
          .then((fresh) => {
            if (disposed || fresh.candles.length === 0) return;
            lastMessageAt = Date.now();
            setStreamStatus('LIVE WS');
            const fullArr = fullCandlesRef.current;
            const lastKnownTime = fullArr.length > 0 ? Number(fullArr[fullArr.length - 1].time) : 0;
            const tailBars = fresh.candles.filter((c) => Number(c.time) >= lastKnownTime);
            if (tailBars.length > 0) {
              tailBars.forEach((bar, idx) => {
                applyIncomingCandle(bar, idx < tailBars.length - 1);
              });
            } else {
              const latest = fresh.candles[fresh.candles.length - 1];
              applyIncomingCandle(latest, false);
            }
          })
          .catch(() => {
            // ignore poll errors
          });
      }, 2500);
    };

    const scheduleReconnect = (connectFn: () => void) => {
      if (disposed) return;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      const delay = Math.min(5000, 800 * Math.pow(1.6, reconnectAttempt));
      reconnectAttempt += 1;
      reconnectTimer = window.setTimeout(connectFn, delay);
    };

    const recordTickDelta = (bucketSec: number, buyVol: number, sellVol: number, trades: number) => {
      if (!Number.isFinite(bucketSec) || bucketSec <= 0) return;
      if (buyVol <= 0 && sellVol <= 0 && trades <= 0) return;
      const map = liveDeltaMapRef.current;
      const existing = map.get(bucketSec);
      if (existing) {
        existing.buyVol += buyVol;
        existing.sellVol += sellVol;
        existing.trades += trades;
      } else {
        map.set(bucketSec, { buyVol, sellVol, trades });
        if (map.size > 260) {
          const oldestKey = map.keys().next().value;
          if (typeof oldestKey === 'number') map.delete(oldestKey);
        }
      }
      if (showCvdFootprintRef.current) {
        const nowMs = performance.now();
        if (nowMs - lastDeltaVersionBumpMsRef.current >= 220) {
          lastDeltaVersionBumpMsRef.current = nowMs;
          setLiveDeltaVersion((v) => v + 1);
        }
      }
    };

    const connectBackendMarketWs = () => {
      if (disposed) return;
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) return;
      const url = wsUrl(
        `/ws/market?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(timeframe)}`
      );
      let backendOpened = false;

      try {
        const ws = new WebSocket(url);
        wsRef.current = ws;

        ws.onopen = () => {
          if (disposed) return;
          backendOpened = true;
          reconnectAttempt = 0;
          lastMessageAt = Date.now();
          setStreamStatus('LIVE WS');
          if (goldPollTimer !== null) {
            window.clearInterval(goldPollTimer);
            goldPollTimer = null;
          }
        };

        ws.onmessage = (event) => {
          if (disposed) return;
          backendOpened = true;
          try {
            const parsed = JSON.parse(event.data as string) as {
              type?: string;
              candle?: {
                time: number;
                open: number;
                high: number;
                low: number;
                close: number;
                volume?: number;
              };
              isClosed?: boolean;
              tickDelta?: {
                time: number;
                buyVol: number;
                sellVol: number;
                trades: number;
              };
            };
            if (parsed.type === 'heartbeat') {
              setStreamStatus('LIVE WS');
              return;
            }
            lastMessageAt = Date.now();
            if (parsed.tickDelta && Number.isFinite(parsed.tickDelta.time)) {
              recordTickDelta(
                parsed.tickDelta.time,
                parsed.tickDelta.buyVol,
                parsed.tickDelta.sellVol,
                parsed.tickDelta.trades
              );
            }
            if (parsed.type === 'kline' && parsed.candle) {
              setStreamStatus('LIVE WS');
              applyIncomingCandle(
                {
                  time: parsed.candle.time as UTCTimestamp,
                  open: parsed.candle.open,
                  high: parsed.candle.high,
                  low: parsed.candle.low,
                  close: parsed.candle.close,
                  volume: parsed.candle.volume,
                },
                Boolean(parsed.isClosed)
              );
            }
          } catch {
            // ignore malformed frame
          }
        };

        ws.onclose = () => {
          if (disposed) return;
          if (!historicalLoadedRef.current) setStreamStatus('CONNECTING');
          if (!backendOpened && symbolMeta.isCrypto) {
            if (connectDirectBinanceWs() || connectDirectBybitWs()) return;
          }
          startGoldFallbackPoll();
          scheduleReconnect(connectWebSocket);
        };

        ws.onerror = () => {
          ws.close();
        };
      } catch {
        if (symbolMeta.isCrypto && (connectDirectBinanceWs() || connectDirectBybitWs())) return;
        startGoldFallbackPoll();
        scheduleReconnect(connectBackendMarketWs);
      }
    };

    let bybitPingTimer: number | null = null;
    let directFirstFrameTimer: number | null = null;
    const clearDirectWsTimers = () => {
      if (bybitPingTimer !== null) {
        window.clearInterval(bybitPingTimer);
        bybitPingTimer = null;
      }
      if (directFirstFrameTimer !== null) {
        window.clearTimeout(directFirstFrameTimer);
        directFirstFrameTimer = null;
      }
    };

    const applyRawTickPrice = (rawPrice: number, eventTimeMs: number) => {
      if (!Number.isFinite(rawPrice) || rawPrice <= 0) return;
      const adjPrice = Number(rawPrice.toFixed(symbolMeta.precision));
      const fullArr = fullCandlesRef.current;
      const lastFull = fullArr.length > 0 ? fullArr[fullArr.length - 1] : null;
      const tradeSec = Math.floor(eventTimeMs / 1000);
      const alignedBucket = (Math.floor(tradeSec / tfSec) * tfSec) as UTCTimestamp;
      const openPrice =
        lastFull && lastFull.time === alignedBucket
          ? lastFull.open
          : lastFull
            ? lastFull.close
            : adjPrice;
      const highPrice =
        lastFull && lastFull.time === alignedBucket
          ? Math.max(lastFull.high, openPrice, adjPrice)
          : Math.max(openPrice, adjPrice);
      const lowPrice =
        lastFull && lastFull.time === alignedBucket
          ? Math.min(lastFull.low, openPrice, adjPrice)
          : Math.min(openPrice, adjPrice);

      applyIncomingCandle(
        {
          time: alignedBucket,
          open: openPrice,
          high: highPrice,
          low: lowPrice,
          close: adjPrice,
        },
        false
      );
    };

    const connectDirectBybitWs = (): boolean => {
      if (!symbolMeta.isCrypto || disposed) return false;
      clearDirectWsTimers();
      const bybitIvMap: Record<string, string> = {
        '1m': '1',
        '3m': '3',
        '5m': '5',
        '15m': '15',
        '30m': '30',
        '1h': '60',
        '4h': '240',
        '1d': 'D',
        '1w': 'W',
      };
      const bybitIv = bybitIvMap[timeframe] ?? '1';
      let gotFirstFrame = false;

      try {
        const ws = new WebSocket('wss://stream.bybit.com/v5/public/spot');
        wsRef.current = ws;

        directFirstFrameTimer = window.setTimeout(() => {
          directFirstFrameTimer = null;
          if (!disposed && !gotFirstFrame && wsRef.current === ws) {
            try {
              ws.close();
            } catch {
              // ignore
            }
          }
        }, 4000);

        ws.onopen = () => {
          if (disposed || wsRef.current !== ws) {
            ws.close();
            return;
          }
          reconnectAttempt = 0;
          lastMessageAt = Date.now();
          setStreamStatus('LIVE WS');
          if (goldPollTimer !== null) {
            window.clearInterval(goldPollTimer);
            goldPollTimer = null;
          }
          try {
            ws.send(
              JSON.stringify({
                op: 'subscribe',
                args: [`tickers.${symbol}`, `kline.${bybitIv}.${symbol}`],
              })
            );
          } catch {
            // ignore
          }
          bybitPingTimer = window.setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              try {
                ws.send(JSON.stringify({ op: 'ping' }));
              } catch {
                // ignore
              }
            }
          }, 18000);
        };

        ws.onmessage = (event) => {
          if (disposed) return;
          try {
            const msg = JSON.parse(event.data as string) as {
              op?: string;
              topic?: string;
              ts?: number;
              data?:
                | {
                    lastPrice?: string;
                    bid1Price?: string;
                    ask1Price?: string;
                  }
                | Array<{
                    start?: number;
                    open?: string;
                    high?: string;
                    low?: string;
                    close?: string;
                    volume?: string;
                    confirm?: boolean;
                  }>;
            };
            if (msg.op === 'pong' || msg.op === 'subscribe') return;

            if (msg.topic?.startsWith('kline.') && Array.isArray(msg.data) && msg.data.length > 0) {
              gotFirstFrame = true;
              if (directFirstFrameTimer !== null) {
                window.clearTimeout(directFirstFrameTimer);
                directFirstFrameTimer = null;
              }
              lastMessageAt = Date.now();
              setStreamStatus('LIVE WS');
              for (const k of msg.data) {
                const rawO = parseFloat(String(k.open ?? ''));
                const rawH = parseFloat(String(k.high ?? ''));
                const rawL = parseFloat(String(k.low ?? ''));
                const rawC = parseFloat(String(k.close ?? ''));
                const startMs = Number(k.start);
                if (![rawO, rawH, rawL, rawC, startMs].every(Number.isFinite)) continue;
                applyIncomingCandle(
                  {
                    time: Math.floor(startMs / 1000) as UTCTimestamp,
                    open: Number(rawO.toFixed(symbolMeta.precision)),
                    high: Number(rawH.toFixed(symbolMeta.precision)),
                    low: Number(rawL.toFixed(symbolMeta.precision)),
                    close: Number(rawC.toFixed(symbolMeta.precision)),
                    volume: k.volume ? parseFloat(k.volume) : undefined,
                  },
                  Boolean(k.confirm)
                );
              }
            } else if (msg.topic?.startsWith('tickers.') && msg.data && !Array.isArray(msg.data)) {
              const bid = parseFloat(String(msg.data.bid1Price ?? ''));
              const ask = parseFloat(String(msg.data.ask1Price ?? ''));
              const last = parseFloat(String(msg.data.lastPrice ?? ''));
              const tick =
                Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask >= bid
                  ? (bid + ask) * 0.5
                  : last;
              if (Number.isFinite(tick) && tick > 0) {
                gotFirstFrame = true;
                if (directFirstFrameTimer !== null) {
                  window.clearTimeout(directFirstFrameTimer);
                  directFirstFrameTimer = null;
                }
                lastMessageAt = Date.now();
                setStreamStatus('LIVE WS');
                applyRawTickPrice(tick, typeof msg.ts === 'number' ? msg.ts : Date.now());
              }
            }
          } catch {
            // ignore malformed frame
          }
        };

        ws.onerror = () => {
          try {
            ws.close();
          } catch {
            // ignore
          }
        };

        ws.onclose = () => {
          if (wsRef.current === ws) {
            clearDirectWsTimers();
            wsRef.current = null;
          }
          if (!disposed) {
            connectBackendMarketWs();
          }
        };
        return true;
      } catch {
        clearDirectWsTimers();
        return false;
      }
    };

    const connectDirectBinanceWs = (): boolean => {
      if (!symbolMeta.isCrypto || disposed) return false;
      clearDirectWsTimers();
      const binancePair = symbol.toLowerCase();
      const combinedStreams = `${binancePair}@bookTicker/${binancePair}@aggTrade/${binancePair}@kline_${timeframe}`;
      let gotFirstFrame = false;

      try {
        const ws = new WebSocket(`wss://stream.binance.com:9443/stream?streams=${combinedStreams}`);
        wsRef.current = ws;

        directFirstFrameTimer = window.setTimeout(() => {
          directFirstFrameTimer = null;
          if (!disposed && !gotFirstFrame && wsRef.current === ws) {
            try {
              ws.close();
            } catch {
              // ignore
            }
          }
        }, 3500);

        ws.onopen = () => {
          if (disposed || wsRef.current !== ws) {
            ws.close();
            return;
          }
          reconnectAttempt = 0;
          lastMessageAt = Date.now();
          setStreamStatus('LIVE WS');
          if (goldPollTimer !== null) {
            window.clearInterval(goldPollTimer);
            goldPollTimer = null;
          }
        };

        ws.onmessage = (event) => {
          if (disposed) return;
          gotFirstFrame = true;
          if (directFirstFrameTimer !== null) {
            window.clearTimeout(directFirstFrameTimer);
            directFirstFrameTimer = null;
          }
          lastMessageAt = Date.now();
          setStreamStatus('LIVE WS');
          try {
            const outer = JSON.parse(event.data as string) as {
              stream?: string;
              data?: {
                e?: string;
                p?: string;
                q?: string;
                m?: boolean;
                b?: string;
                a?: string;
                T?: number;
                k?: { t: number; o: string; h: string; l: string; c: string; v?: string; x?: boolean };
              };
              e?: string;
              p?: string;
              q?: string;
              m?: boolean;
              b?: string;
              a?: string;
              T?: number;
              k?: { t: number; o: string; h: string; l: string; c: string; v?: string; x?: boolean };
            };
            const payload = outer?.data ?? outer;

            if (payload?.k) {
              const k = payload.k;
              const rawO = parseFloat(k.o);
              const rawH = parseFloat(k.h);
              const rawL = parseFloat(k.l);
              const rawC = parseFloat(k.c);
              if (![rawO, rawH, rawL, rawC].every(Number.isFinite)) return;
              applyIncomingCandle(
                {
                  time: Math.floor(k.t / 1000) as UTCTimestamp,
                  open: Number(rawO.toFixed(symbolMeta.precision)),
                  high: Number(rawH.toFixed(symbolMeta.precision)),
                  low: Number(rawL.toFixed(symbolMeta.precision)),
                  close: Number(rawC.toFixed(symbolMeta.precision)),
                  volume: k.v ? parseFloat(k.v) : undefined,
                },
                Boolean(k.x)
              );
            } else if (payload?.e === 'aggTrade' && typeof payload.p === 'string') {
              const eventMs = payload.T ?? Date.now();
              const qty = typeof payload.q === 'string' ? parseFloat(payload.q) : 0;
              if (Number.isFinite(qty) && qty > 0) {
                const bucketSec = Math.floor(Math.floor(eventMs / 1000) / tfSec) * tfSec;
                if (payload.m === true) {
                  recordTickDelta(bucketSec, 0, qty, 1);
                } else {
                  recordTickDelta(bucketSec, qty, 0, 1);
                }
              }
              applyRawTickPrice(parseFloat(payload.p), eventMs);
            } else if (typeof payload?.b === 'string' && typeof payload?.a === 'string') {
              const bid = parseFloat(payload.b);
              const ask = parseFloat(payload.a);
              if (Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask >= bid) {
                applyRawTickPrice((bid + ask) * 0.5, Date.now());
              }
            }
          } catch {
            // ignore malformed stream frame
          }
        };

        ws.onerror = () => {
          try {
            ws.close();
          } catch {
            // ignore
          }
        };

        ws.onclose = () => {
          if (wsRef.current === ws) {
            clearDirectWsTimers();
            wsRef.current = null;
          }
          if (!disposed) {
            if (!connectDirectBybitWs()) {
              connectBackendMarketWs();
            }
          }
        };
        return true;
      } catch {
        clearDirectWsTimers();
        return false;
      }
    };

    const connectWebSocket = () => {
      if (disposed || !isMarketOpenForSymbol(symbol)) return;
      if (symbolMeta.isCrypto) {
        if (connectDirectBinanceWs()) return;
        if (connectDirectBybitWs()) return;
      }
      connectBackendMarketWs();
    };

    // Silent background watchdog: recovers stalled sockets seamlessly without showing 'RECONNECTING' freeze
    watchdogTimer = window.setInterval(() => {
      if (disposed || !historicalLoadedRef.current || !isMarketOpenForSymbol(symbol)) return;
      if (Date.now() - lastMessageAt > 11000) {
        clearDirectWsTimers();
        if (wsRef.current) {
          try {
            wsRef.current.close();
          } catch {
            // ignore
          }
          wsRef.current = null;
        }
        startGoldFallbackPoll();
        connectWebSocket();
      }
    }, 5000);

    const handleVisibilityOrOnline = () => {
      if (disposed || !isMarketOpenForSymbol(symbol)) return;
      if (document.visibilityState === 'visible' && navigator.onLine !== false) {
        void syncMissedBarsAfterWake();
        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
          connectWebSocket();
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityOrOnline);
    window.addEventListener('online', handleVisibilityOrOnline);

    const applyInitialLoadedCandles = (
      rawCandles: TerminalCandle[],
      apiHasMore: boolean,
      initialPaxgBasis?: number,
      apiSource?: string
    ) => {
      if (disposed || rawCandles.length === 0) return;
      if (symbol === 'XAUUSD' && typeof initialPaxgBasis === 'number' && Number.isFinite(initialPaxgBasis)) {
        paxgBasisOffset = initialPaxgBasis;
        paxgBasisCalibrated = true;
      } else {
        paxgBasisOffset = 0;
        paxgBasisCalibrated = symbol !== 'XAUUSD';
      }
      const tfSec = TIMEFRAME_SECONDS[timeframe] ?? 900;
      let candles = sanitizeCandles(rawCandles, tfSec);
      if (candles.length === 0) return;

      const isSymOpen = isMarketOpenForSymbol(symbol);
      const isRealSpotSource =
        typeof apiSource === 'string' && /(oanda|twelvedata|finnhub|swissquote)/i.test(apiSource);
      if (!isSymOpen && symbol === 'XAUUSD' && candles.length > 0 && !isRealSpotSource) {
        const aligned = alignXauCandlesSmoothly(candles, FRIDAY_REAL_CLOSE_GOLD, symbolMeta.precision);
        candles = aligned.candles;
        if (aligned.shift !== 0) {
          paxgBasisOffset = Number((paxgBasisOffset + aligned.shift).toFixed(2));
        }
      }

      const prevCandleCount = fullCandlesRef.current.length;
      const preserveScrolledHistory =
        warmSeeded && (isScrolledHistoryRef.current || hasUserInteractedRef.current);
      const savedScrollRange = preserveScrolledHistory
        ? lockedLogicalRangeRef.current ?? chartApiRef.current?.timeScale().getVisibleLogicalRange() ?? null
        : null;

      clearPendingSeriesRaf();
      fullCandlesRef.current = [...candles];
      latestCandlesRef.current = [...candles];
      crosshairLockedRef.current = null;
      crosshairYRef.current = null;
      crosshairPriceRef.current = null;
      setReplayTotal(candles.length);
      if (!preserveScrolledHistory) {
        hasUserInteractedRef.current = false;
        isScrolledHistoryRef.current = false;
        lockedLogicalRangeRef.current = null;
        shiftOnNewBarRef.current = true;
      }

      isProgrammaticRangeRef.current = true;
      try {
        const initLastTime = Number(candles[candles.length - 1].time);
        const safeLastTime = Number.isFinite(initLastTime) ? initLastTime : null;
        if (chartVisualModeRef.current === 'heikin') {
          candleSeriesRef.current?.setData(toHeikinAshi(candles).map(toPureCandle));
        } else {
          candleSeriesRef.current?.setData(candles.map(toPureCandle));
        }
        lastCandleSeriesTimeRef.current = safeLastTime;
        lineModeSeriesRef.current?.setData(candles.map((c) => ({ time: c.time, value: c.close })));
        lastLineSeriesTimeRef.current = safeLastTime;
        if (preserveScrolledHistory && savedScrollRange && chartApiRef.current) {
          const delta = Math.max(0, candles.length - prevCandleCount);
          const restoredRange = {
            from: savedScrollRange.from + delta,
            to: savedScrollRange.to + delta,
          };
          lockedLogicalRangeRef.current = isScrolledHistoryRef.current ? restoredRange : null;
          shiftOnNewBarRef.current = !isScrolledHistoryRef.current;
          chartApiRef.current.timeScale().applyOptions({
            shiftVisibleRangeOnNewBar: !isScrolledHistoryRef.current,
          });
          chartApiRef.current.timeScale().setVisibleLogicalRange(restoredRange);
        }
      } finally {
        isProgrammaticRangeRef.current = false;
      }
      const latest = candles[candles.length - 1];
      lastRealClosePrice = latest.close;
      lerpTargetPrice = latest.close;
      lastRenderedAnimKey = `${latest.time}:${latest.open}:${latest.close}:${latest.high}:${latest.low}`;
      const initBull = latest.close >= latest.open;
      lastPriceLineBullRef.current = initBull;
      candleSeriesRef.current?.applyOptions({
        priceLineColor: initBull ? '#10B981' : '#F43F5E',
      });
      lineModeSeriesRef.current?.applyOptions({
        priceLineColor: initBull ? '#10B981' : '#F43F5E',
      });
      syncQuoteDirect(latest, true);
      saveWarmTerminalCandles(activeSym, timeframe, {
        candles,
        hasMore: apiHasMore,
        paxgBasis: initialPaxgBasis,
        source: apiSource,
      });
      if (activeSym === 'XAUUSD') {
        saveOfflineXauCache(candles);
      }

      historicalLoadedRef.current = true;
      setStreamStatus(isSymOpen ? 'LIVE WS' : 'CLOSED');
      hasMoreHistoryRef.current = apiHasMore;
      apiExhaustedForHistoryRef.current = !apiHasMore;

      const applyInitialRange = () => {
        if (disposed || !chartApiRef.current || hasUserInteractedRef.current || isScrolledHistoryRef.current) return;
        manualPriceScaleRef.current = false;
        chartApiRef.current.priceScale('right').applyOptions({
          autoScale: true,
          scaleMargins: { top: 0.08, bottom: 0.08 },
        });
        candleSeriesRef.current?.priceScale().applyOptions({
          autoScale: true,
          scaleMargins: { top: 0.08, bottom: 0.08 },
        });
        fitCandlesToViewport(false);
      };

      if (!preserveScrolledHistory && (!warmSeeded || !hasUserInteractedRef.current)) {
        applyInitialRange();
      }
      syncTechnicalIndicatorsRef.current(candles, false);
      if (!warmSeeded) {
        if (initFitRaf !== null) window.cancelAnimationFrame(initFitRaf);
        if (initFitTimer !== null) window.clearTimeout(initFitTimer);
        initFitRaf = window.requestAnimationFrame(() => {
          initFitRaf = null;
          applyInitialRange();
        });
        initFitTimer = window.setTimeout(() => {
          initFitTimer = null;
          applyInitialRange();
        }, 150);
      }
      runSmcAnalysisRef.current(candles, activeSym, false);
      if (isSymOpen) {
        ensureCountdownSyncTimer();
        ensureLiveHeartbeatLoop();
        ensureSpotWatchBackup();
        connectWebSocket();
      }

      // Silently prefill real historical candles from API pagination when available
      if (apiHasMore) {
        const prefillRealHistory = async () => {
          for (let pass = 0; pass < 4; pass += 1) {
            if (
              disposed ||
              apiExhaustedForHistoryRef.current ||
              !hasMoreHistoryRef.current ||
              fullCandlesRef.current.length >= 4500
            ) {
              break;
            }
            await loadOlderHistoryChunk();
            await new Promise<void>((resolve) => {
              const tid = window.setTimeout(resolve, 25);
              controller.signal.addEventListener(
                'abort',
                () => {
                  window.clearTimeout(tid);
                  resolve();
                },
                { once: true }
              );
            });
          }
        };
        void prefillRealHistory();
      }
    };

    const initialLimit = timeframe === '1d' || timeframe === '1w' ? 5500 : 1000;

    fetchCandles(symbol, timeframe, controller.signal, { limit: initialLimit })
      .then((res) => {
        if (disposed) return;
        if (res.candles.length === 0) {
          if (activeSym === 'XAUUSD') {
            try {
              const raw = localStorage.getItem(offlineXauCacheKey);
              if (raw) {
                const cached = JSON.parse(raw) as TerminalCandle[];
                if (Array.isArray(cached) && cached.length > 0) {
                  applyInitialLoadedCandles(cached, false);
                  return;
                }
              }
            } catch {
              // ignore cache read error
            }
          }
          setLoadError(`Unable to load live ${symbol} candlesticks.`);
          return;
        }
        applyInitialLoadedCandles(res.candles, res.hasMore, res.paxgBasis, res.source);
      })
      .catch((err) => {
        if (disposed || (err as Error)?.name === 'AbortError') return;
        if (activeSym === 'XAUUSD') {
          try {
            const raw = localStorage.getItem(offlineXauCacheKey);
            if (raw) {
              const cached = JSON.parse(raw) as TerminalCandle[];
              if (Array.isArray(cached) && cached.length > 0) {
                applyInitialLoadedCandles(cached, false);
                return;
              }
            }
          } catch {
            // ignore
          }
        }
        setLoadError(`Failed to load live ${symbol} chart data.`);
      });

    return () => {
      disposed = true;
      loadMoreHistoryRef.current = null;
      controller.abort();
      clearDirectWsTimers();
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      window.removeEventListener('online', handleVisibilityOrOnline);
      if (countdownTimerId !== null) window.clearInterval(countdownTimerId);
      if (heartbeatTickTimerId !== null) window.clearInterval(heartbeatTickTimerId);
      if (spotWatchPollTimerId !== null) window.clearInterval(spotWatchPollTimerId);
      if (liveSeriesRafId !== null) window.cancelAnimationFrame(liveSeriesRafId);
      cancelPriceGlide();
      if (initFitRaf !== null) window.cancelAnimationFrame(initFitRaf);
      if (initFitTimer !== null) window.clearTimeout(initFitTimer);
      if (prependSyncTimer !== null) window.clearTimeout(prependSyncTimer);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (watchdogTimer !== null) window.clearInterval(watchdogTimer);
      if (goldPollTimer !== null) window.clearInterval(goldPollTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [symbol, timeframe, symbolMeta.isCrypto, symbolMeta.precision, symbolMeta.minMove, reloadNonce]);

  // Dedicated Live OMYE (One-Minute Market Engine) WebSocket feed when main chart is > 1m
  useEffect(() => {
    if (timeframe === '1m') {
      if (omyeWsRef.current) {
        omyeWsRef.current.close();
        omyeWsRef.current = null;
      }
      if (latestCandlesRef.current.length >= 16) {
        const snap = computeOmyeSnapshot(latestCandlesRef.current, 'LIVE 1m WS');
        if (snap) {
          const curU = getUnifiedSignal(`${symbol}:${timeframe}`);
          const lockedSig: OmyeEngineState['signal'] | null = curU
            ? curU.trendSide === 'BUY'
              ? 'STRONG BUY'
              : curU.trendSide === 'SELL'
                ? 'STRONG SELL'
                : 'NEUTRAL'
            : null;
          setOmye(lockedSig ? { ...snap, signal: lockedSig } : snap);
        }
      }
      return;
    }

    const controller = new AbortController();
    let reconnectTimer: number | null = null;
    let disposed = false;

    const apply1mCandle = (bar: TerminalCandle) => {
      if (disposed) return;
      const arr = omyeCandlesRef.current;
      if (arr.length > 0) {
        const last = arr[arr.length - 1];
        if (last.time === bar.time) {
          arr[arr.length - 1] = bar;
        } else if (bar.time > last.time) {
          arr.push(bar);
          if (arr.length > 90) arr.shift();
        }
      } else {
        arr.push(bar);
      }
      const snap = computeOmyeSnapshot(arr, 'LIVE 1m WS');
      if (snap) {
        const curU = getUnifiedSignal(`${symbol}:${timeframe}`);
        const lockedSig: OmyeEngineState['signal'] | null = curU
          ? curU.trendSide === 'BUY'
            ? 'STRONG BUY'
            : curU.trendSide === 'SELL'
              ? 'STRONG SELL'
              : 'NEUTRAL'
          : null;
        setOmye(lockedSig ? { ...snap, signal: lockedSig } : snap);
      }
    };

    const connectBackend1mWs = () => {
      if (disposed) return;
      const url = wsUrl(`/ws/market?symbol=${encodeURIComponent(symbol)}&interval=1m`);
      try {
        const ws = new WebSocket(url);
        omyeWsRef.current = ws;
        ws.onmessage = (ev) => {
          if (disposed) return;
          try {
            const parsed = JSON.parse(ev.data as string) as {
              type?: string;
              candle?: { time: number; open: number; high: number; low: number; close: number };
            };
            if (parsed.type === 'kline' && parsed.candle) {
              apply1mCandle({
                time: parsed.candle.time as UTCTimestamp,
                open: parsed.candle.open,
                high: parsed.candle.high,
                low: parsed.candle.low,
                close: parsed.candle.close,
              });
            }
          } catch {
            // ignore
          }
        };
        ws.onclose = () => {
          if (!disposed) reconnectTimer = window.setTimeout(connectBackend1mWs, 2500);
        };
        ws.onerror = () => ws.close();
      } catch {
        // ignore
      }
    };

    let omyePaxgBasis = 0;
    let omyePaxgCalibrated = symbol !== 'XAUUSD';

    const connect1mStream = () => {
      if (disposed) return;
      if (symbolMeta.isCrypto) {
        const pair = symbol.toLowerCase();
        try {
          const ws = new WebSocket(`wss://stream.binance.com:9443/ws/${pair}@kline_1m`);
          omyeWsRef.current = ws;
          ws.onmessage = (ev) => {
            if (disposed) return;
            try {
              const k = (JSON.parse(ev.data as string) as {
                k?: { t: number; o: string; h: string; l: string; c: string };
              })?.k;
              if (!k) return;
              const rawC = parseFloat(k.c);
              if (symbol === 'XAUUSD' && !omyePaxgCalibrated) {
                const lastBar = omyeCandlesRef.current[omyeCandlesRef.current.length - 1];
                if (lastBar && Number.isFinite(rawC)) {
                  omyePaxgBasis = Number((lastBar.close - rawC).toFixed(2));
                }
                omyePaxgCalibrated = true;
              }
              const offset = symbol === 'XAUUSD' ? omyePaxgBasis : 0;
              apply1mCandle({
                time: Math.floor(k.t / 1000) as UTCTimestamp,
                open: parseFloat(k.o) + offset,
                high: parseFloat(k.h) + offset,
                low: parseFloat(k.l) + offset,
                close: rawC + offset,
              });
            } catch {
              // ignore
            }
          };
          ws.onclose = () => {
            if (!disposed) connectBackend1mWs();
          };
          ws.onerror = () => ws.close();
          return;
        } catch {
          // fallback
        }
      }
      connectBackend1mWs();
    };

    fetchCandles(symbol, '1m', controller.signal)
      .then((res) => {
        if (disposed) return;
        if (symbol === 'XAUUSD' && typeof res.paxgBasis === 'number' && Number.isFinite(res.paxgBasis)) {
          omyePaxgBasis = res.paxgBasis;
          omyePaxgCalibrated = true;
        }
        const bars = res.candles;
        if (bars.length > 0) {
          omyeCandlesRef.current = bars.slice(-90);
          const snap = computeOmyeSnapshot(omyeCandlesRef.current, 'SYNCING');
          if (snap) {
            const curU = getUnifiedSignal(`${symbol}:${timeframe}`);
            const lockedSig: OmyeEngineState['signal'] | null = curU
              ? curU.trendSide === 'BUY'
                ? 'STRONG BUY'
                : curU.trendSide === 'SELL'
                  ? 'STRONG SELL'
                  : 'NEUTRAL'
              : null;
            setOmye(lockedSig ? { ...snap, signal: lockedSig } : snap);
          }
        }
        if (isMarketOpenForSymbol(symbol)) {
          connect1mStream();
        }
      })
      .catch(() => {
        if (!disposed && isMarketOpenForSymbol(symbol)) connect1mStream();
      });

    return () => {
      disposed = true;
      controller.abort();
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (omyeWsRef.current) {
        omyeWsRef.current.close();
        omyeWsRef.current = null;
      }
    };
  }, [symbol, timeframe, symbolMeta.isCrypto, reloadNonce]);

  const currentTfLabel = TIMEFRAME_OPTIONS.find((t) => t.value === timeframe)?.label ?? timeframe;

  // Live Demo Position Entry, TP, and SL Price Lines synced directly onto Primary Chart
  useEffect(() => {
    const series = candleSeriesRef.current;
    if (!series) return;

    const matching = demoPositions.filter((p) => p.symbol === symbol).slice(0, 6);
    const matchingLimits = demoPendingOrders.filter((o) => o.symbol === symbol).slice(0, 6);

    const nextSig = [
      symbol,
      simMode,
      dragPreview ? `${dragPreview.positionId}:${dragPreview.kind}:${dragPreview.price}` : 'none',
      ...matching.map((pos) => {
        const activeTp =
          dragPreview && dragPreview.positionId === pos.id && dragPreview.kind === 'tp'
            ? dragPreview.price
            : pos.tp;
        const activeSl =
          dragPreview && dragPreview.positionId === pos.id && dragPreview.kind === 'sl'
            ? dragPreview.price
            : pos.sl;
        return `${pos.id}:${pos.entryPrice}:${activeTp ?? ''}:${activeSl ?? ''}`;
      }),
      ...matchingLimits.map((ord) => `${ord.id}:${ord.limitPrice}:${ord.side}:${ord.lots}`),
    ].join('|');

    if (lastPositionLinesSigRef.current === nextSig) {
      tradeOverlaySyncRef.current?.();
      return;
    }
    lastPositionLinesSigRef.current = nextSig;

    for (const line of primaryPositionLinesRef.current) {
      try {
        series.removePriceLine(line);
      } catch {
        // ignore stale price line
      }
    }
    primaryPositionLinesRef.current = [];

    // Entry, TP, and SL horizontal 1.5px dashed lines are rendered cleanly in TradeLinesOverlay SVG

    for (const ord of matchingLimits) {
      try {
        const limitLine = series.createPriceLine({
          price: ord.limitPrice,
          color: ord.side === 'BUY' ? '#089981' : '#F23645',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: `${ord.side} LMT ${ord.lots.toFixed(2)}`,
        });
        primaryPositionLinesRef.current.push(limitLine);
      } catch {
        // ignore if series disposed
      }
    }
    tradeOverlaySyncRef.current?.();
  }, [demoPositions, demoPendingOrders, symbol, dragPreview, simMode]);

  const activePositions = useMemo(
    () => demoPositions.filter((p) => p.symbol === symbol),
    [demoPositions, symbol]
  );

  // Render bright 2px AI Trade Lines (AI Entry #FBBF24, Tight SL #FF2A5F, TP1 & TP2 #00FFA3) when AI Signals active
  useEffect(() => {
    const series = candleSeriesRef.current;
    if (!series) return;

    for (const line of aiSetupLinesRef.current) {
      try {
        series.removePriceLine(line);
      } catch {
        // ignore stale price line
      }
    }
    aiSetupLinesRef.current = [];

    if (!showAiSignals || activePositions.length > 0 || !aiAnalysis?.actionable || aiAnalysis.entry === null) return;

    const specs = [
      { price: aiAnalysis.entry, color: '#2563EB', style: LineStyle.Solid, title: 'ENTRY' },
      ...(aiAnalysis.sl !== null
        ? [{ price: aiAnalysis.sl, color: '#E11D48', style: LineStyle.Dashed, title: 'SL' }]
        : []),
      ...(aiAnalysis.tp1 !== null
        ? [{ price: aiAnalysis.tp1, color: '#059669', style: LineStyle.Dashed, title: 'TP 1' }]
        : []),
      ...(aiAnalysis.tp2 !== null
        ? [{ price: aiAnalysis.tp2, color: '#059669', style: LineStyle.Dashed, title: 'TP 2' }]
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
        aiSetupLinesRef.current.push(line);
      } catch {
        // ignore disposed series
      }
    }
    if (
      !manualPriceScaleRef.current &&
      !isDraggingPriceAxisRef.current &&
      !isTouchPanningRef.current &&
      !isMouseDraggingRef.current &&
      chartApiRef.current
    ) {
      try {
        if (specs.length > 0) {
          chartApiRef.current.priceScale('right').applyOptions({ autoScale: false });
        }
        chartApiRef.current.priceScale('right').applyOptions({
          autoScale: true,
          scaleMargins: { top: 0.08, bottom: 0.08 },
        });
        series.priceScale().applyOptions({
          autoScale: true,
          scaleMargins: { top: 0.08, bottom: 0.08 },
        });
      } catch {
        // ignore disposed chart
      }
    }
  }, [showAiSignals, activePositions.length, aiAnalysis, symbol, timeframe]);

  const activeSpec = DEMO_SYMBOL_SPECS[symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
  const bidAsk = getBidAskPrices(symbol, livePrice ?? activeSpec.defaultPrice, { simMode });
  const activeFloatingPnl = useMemo(() => {
    return activePositions.reduce((sum, p) => sum + calcPositionPnl(p, livePrice ?? p.entryPrice, simMode), 0);
  }, [activePositions, livePrice, simMode]);

  const totalFloatingPnl = demoMetrics?.floatingPnl ?? 0;
  const displayEquity = demoMetrics?.equity ?? 1000;
  const displayBalance = demoMetrics?.balance ?? 1000;

  // Institutional Overlays + Order Flow + Key Levels + Fib/Elliott/Wyckoff + Ghost Path
  const institutional = useMemo(() => {
    const bars = latestCandlesRef.current;
    const pools = detectLiquidityPools(bars, symbolMeta.precision, timeframe);
    const orderFlow = computeOrderFlowMetrics(bars);
    const keyLevels = computeKeyLevels(bars, symbolMeta.precision);
    const fibData = computeFibConfluence(bars, symbolMeta.precision, timeframe);
    const elliottWyckoff = computeElliottWyckoff(bars, structureOverlay);
    const zoneMitigations = computeZoneMitigations(bars, structureOverlay);
    const ghostPath = buildGhostCandles(bars, aiAnalysis, symbolMeta.precision);
    const spikeMarkers = detectSpikeCatalysts(bars);
    const nextSpikeMap = new Map<number, string>();
    for (const spk of spikeMarkers) {
      nextSpikeMap.set(Number(spk.time), spk.catalyst);
    }
    spikeCatalystsMapRef.current = nextSpikeMap;
    const breakoutFilter = evaluateBreakoutVsFakeout(bars, pools);
    const mtfMatrix = computeMtfMatrix(bars);
    return {
      pools,
      orderFlow,
      keyLevels,
      fibData,
      elliottWyckoff,
      zoneMitigations,
      ghostPath,
      spikeMarkers,
      breakoutFilter,
      mtfMatrix,
    };
  }, [symbol, timeframe, latestBarSnapshot, structureOverlay, aiAnalysis, symbolMeta.precision]);

  const predictiveBias: PredictiveBiasSummary | null = useMemo(() => {
    if (!showBiasOverlay) return null;
    return calcPredictiveBiasSummary(
      latestCandlesRef.current,
      htfTrendRef.current,
      symbolMeta.precision
    );
  }, [showBiasOverlay, symbol, timeframe, latestBarSnapshot, symbolMeta.precision]);

  const orbExhaustionStatus: OrbExhaustionOutput | null = useMemo(() => {
    if (!showOrbExhaustion) return null;
    return calcOrbAndExhaustion(latestCandlesRef.current);
  }, [showOrbExhaustion, symbol, timeframe, latestBarSnapshot]);

  const {
    autoDrawConfig,
    autoDrawings,
    selectedAutoDrawingId,
    selectedDrawing: selectedAutoDrawing,
    setSelectedAutoDrawingId,
    enabledCategoryCount,
    editedCountInScope,
    toggleMaster: toggleAutoDrawMaster,
    toggleCategory: toggleAutoDrawCategory,
    toggleCategories: toggleAutoDrawCategories,
    updateItemOverride: updateAutoDrawOverride,
    resetItemOverride: resetAutoDrawOverride,
    resetAllScopeOverrides: resetAllAutoDrawOverrides,
  } = useAutoChartDrawingEditor({
    symbol,
    timeframe,
    tfSeconds: TIMEFRAME_SECONDS[timeframe] ?? 900,
    precision: symbolMeta.precision,
    candles: latestCandlesRef.current,
    structure: structureOverlay,
    fibData: institutional.fibData,
    liquidityPools: institutional.pools,
    zoneMitigations: institutional.zoneMitigations,
    chartApiRef,
    candleSeriesRef,
    containerRef: chartWrapRef,
    candlesRef: latestCandlesRef,
    disabled: focusMode || activeDrawTool !== 'none',
    onRedrawOverlay: () => scheduleOverlayRafRef.current?.(),
  });

  useEffect(() => {
    scheduleOverlayRafRef.current?.();
  }, [
    autoDrawConfig,
    autoDrawings,
    selectedAutoDrawingId,
    showBollinger,
    showEma20,
    showEma50,
    showEma200,
    showRsi,
    showMacdStochRsi,
    showMarketCipher,
    showAiSignals,
    showGrid,
    showVolumeProfile,
    showSwingLabels,
    showKeyLevels,
    showGhostCandles,
    showSupertrend,
    showIchimoku,
    showVwapBands,
    showKillzones,
    showLuxAlgo,
    showCvdFootprint,
    showBiasOverlay,
    showLiquidityMagnet,
    showHtfZones,
    showOrbExhaustion,
    showSmcLite,
    showRsiDivergence,
    liveDeltaVersion,
    focusMode,
    userDrawings,
    pendingTrendPoint,
    chartVisualMode,
    timeframe,
    symbol,
  ]);

  const handleChartDrawingTap = useCallback(
    (clientX: number, clientY: number) => {
      if (activeDrawTool === 'none') return;
      const chart = chartApiRef.current;
      const series = candleSeriesRef.current;
      const wrap = chartWrapRef.current;
      if (!chart || !series || !wrap) return;

      const rect = wrap.getBoundingClientRect();
      const localX = clientX - rect.left;
      const localY = clientY - rect.top;
      const price = series.coordinateToPrice(localY);
      const timeRaw = chart.timeScale().coordinateToTime(localX);
      if (price === null || !Number.isFinite(Number(price)) || timeRaw === null) return;

      const cleanTime = Number(timeRaw) as UTCTimestamp;
      const cleanPrice = Number(Number(price).toFixed(symbolMeta.precision));

      if (activeDrawTool === 'hline' || activeDrawTool === 'anchored_vwap') {
        setUserDrawings((prev) => [
          ...prev,
          {
            id: `dr_${Date.now()}_${crypto.randomUUID?.().slice(0, 6) ?? String(performance.now()).replace('.', '').slice(-6)}`,
            symbol,
            type: activeDrawTool,
            t1: cleanTime,
            p1: cleanPrice,
            color: activeDrawTool === 'hline' ? '#38BDF8' : '#06B6D4',
          },
        ]);
        setActiveDrawTool('none');
        return;
      }

      if (!pendingTrendPoint) {
        setPendingTrendPoint({ t1: cleanTime, p1: cleanPrice });
      } else {
        const isLongRr = activeDrawTool === 'long_rr';
        const isShortRr = activeDrawTool === 'short_rr';
        const p3 = isLongRr
          ? Number((pendingTrendPoint.p1 + Math.abs(pendingTrendPoint.p1 - cleanPrice) * 2).toFixed(symbolMeta.precision))
          : isShortRr
            ? Number(Math.max(symbolMeta.minMove, pendingTrendPoint.p1 - Math.abs(cleanPrice - pendingTrendPoint.p1) * 2).toFixed(symbolMeta.precision))
            : undefined;
        setUserDrawings((prev) => [
          ...prev,
          {
            id: `dr_${Date.now()}_${crypto.randomUUID?.().slice(0, 6) ?? String(performance.now()).replace('.', '').slice(-6)}`,
            symbol,
            type: activeDrawTool,
            t1: pendingTrendPoint.t1,
            p1: pendingTrendPoint.p1,
            t2: cleanTime,
            p2: cleanPrice,
            p3,
            color: activeDrawTool === 'ruler' ? '#0284C7' : '#2563EB',
          },
        ]);
        setPendingTrendPoint(null);
        setActiveDrawTool('none');
      }
    },
    [activeDrawTool, pendingTrendPoint, symbol, symbolMeta.precision, symbolMeta.minMove]
  );

  const handleSetRiskLot = useCallback(
    (riskDollars: 10 | 25) => {
      const entry = livePriceRef.current ?? livePrice ?? activeSpec.defaultPrice;
      const slEst = smc?.sl ?? Number((entry * 0.996).toFixed(activeSpec.precision));
      const nextLot = calcLotsForDollarRisk(symbol, entry, slEst, riskDollars);
      onChangeDemoDefaultLot?.(nextLot);
      setCustomLotInput(nextLot.toFixed(2));
      setQuickOrderNote(`Risk $${riskDollars} -> ${nextLot.toFixed(2)}`);
    },
    [livePrice, activeSpec.defaultPrice, activeSpec.precision, smc?.sl, symbol, onChangeDemoDefaultLot]
  );

  const handleStepCornerLot = useCallback(
    (delta: number) => {
      const next = Math.max(0.01, Number((demoDefaultLot + delta).toFixed(2)));
      onChangeDemoDefaultLot?.(next);
      setCustomLotInput(next.toFixed(2));
    },
    [demoDefaultLot, onChangeDemoDefaultLot]
  );

  const handleQuickDemoOrder = (side: 'BUY' | 'SELL') => {
    if (!onExecuteDemoOrder) return;
    if (!marketStatus.isOpen) {
      triggerHaptic([35, 30, 35], true);
      setQuickOrderNote(marketStatus.reopenMessage);
      return;
    }
    triggerHaptic(22, true);
    if (marginCallActive || displayBalance <= 0 || displayEquity <= 0) {
      triggerHaptic([35, 30, 35], true);
      setQuickOrderNote('Margin Call: Balance Depleted');
      return;
    }
    const parsedLot = Number.parseFloat(customLotInput);
    const chosenLot = Number.isFinite(parsedLot) && parsedLot >= 0.01 ? Number(parsedLot.toFixed(2)) : Number(demoDefaultLot.toFixed(2));
    onChangeDemoDefaultLot?.(chosenLot);
    const err = onExecuteDemoOrder(symbol, side, chosenLot);
    if (err) {
      setQuickOrderNote(err);
    } else {
      setQuickOrderNote(null);
    }
  };

  const isDepleted = marginCallActive || displayBalance <= 0 || displayEquity <= 0;
  isDepletedRef.current = isDepleted;

  const syncLiveDomRefs = useCallback(() => {
    const lp = livePriceRef.current ?? livePrice;
    const bull = isBullTickRef.current;
    const prec = symbolMeta.precision;
    const priceStr = formatTerminalPrice(lp, prec);
    const headerText = `$${priceStr}`;
    const tickColor = bull ? '#10B981' : '#F43F5E';
    const depleted = isDepletedRef.current;
    const sm = simModeRef.current;

    if (hdrPriceRef.current) {
      if (hdrPriceRef.current.textContent !== headerText) hdrPriceRef.current.textContent = headerText;
      if (hdrPriceRef.current.style.color !== tickColor) hdrPriceRef.current.style.color = tickColor;
    }
    if (fsHdrPriceRef.current) {
      if (fsHdrPriceRef.current.textContent !== headerText) fsHdrPriceRef.current.textContent = headerText;
      if (fsHdrPriceRef.current.style.color !== tickColor) fsHdrPriceRef.current.style.color = tickColor;
    }

    const orderDisabled = lp === null || depleted;
    const sellTitle = `Sell @ $${priceStr}`;
    const buyTitle = `Buy @ $${priceStr}`;
    if (sellBtnRef.current) {
      sellBtnRef.current.disabled = orderDisabled;
      if (sellBtnRef.current.title !== sellTitle) sellBtnRef.current.title = sellTitle;
    }
    if (buyBtnRef.current) {
      buyBtnRef.current.disabled = orderDisabled;
      if (buyBtnRef.current.title !== buyTitle) buyBtnRef.current.title = buyTitle;
    }
    if (fsSellBtnRef.current) {
      fsSellBtnRef.current.disabled = lp === null;
      if (fsSellBtnRef.current.title !== sellTitle) fsSellBtnRef.current.title = sellTitle;
    }
    if (fsBuyBtnRef.current) {
      fsBuyBtnRef.current.disabled = lp === null;
      if (fsBuyBtnRef.current.title !== buyTitle) fsBuyBtnRef.current.title = buyTitle;
    }
    if (sellPriceSpanRef.current && sellPriceSpanRef.current.textContent !== priceStr) {
      sellPriceSpanRef.current.textContent = priceStr;
    }
    if (buyPriceSpanRef.current && buyPriceSpanRef.current.textContent !== priceStr) {
      buyPriceSpanRef.current.textContent = priceStr;
    }
    if (fsSellPriceSpanRef.current && fsSellPriceSpanRef.current.textContent !== priceStr) {
      fsSellPriceSpanRef.current.textContent = priceStr;
    }
    if (fsBuyPriceSpanRef.current && fsBuyPriceSpanRef.current.textContent !== priceStr) {
      fsBuyPriceSpanRef.current.textContent = priceStr;
    }

    const busPrices = getLatestBusPrices();
    const posList = demoPositionsRef.current;
    let activeCount = 0;
    let activeSymPnl = 0;
    let allPnl = 0;
    for (const pos of posList) {
      const mark =
        pos.symbol === symbol && lp !== null
          ? lp
          : (busPrices[pos.symbol] ?? pos.entryPrice);
      const pnl = calcPositionPnl(pos, mark, sm);
      allPnl += pnl;
      if (pos.symbol === symbol) {
        activeCount += 1;
        activeSymPnl += pnl;
      }
      const rowSpan = openPosPnlRefs.current.get(pos.id);
      if (rowSpan) {
        const nextTxt = formatUsd(pnl, true);
        const nextClr = pnl >= 0 ? '#089981' : '#F23645';
        if (rowSpan.textContent !== nextTxt) rowSpan.textContent = nextTxt;
        if (rowSpan.style.color !== nextClr) rowSpan.style.color = nextClr;
      }
    }

    const shownPnl = activeCount > 0 ? activeSymPnl : allPnl;
    if (tradesPnlSpanRef.current) {
      const pnlTxt = `PnL ${formatUsd(shownPnl, true)}`;
      const pnlClr = shownPnl > 0.005 ? '#10B981' : shownPnl < -0.005 ? '#F43F5E' : 'var(--vp-text)';
      if (tradesPnlSpanRef.current.textContent !== pnlTxt) tradesPnlSpanRef.current.textContent = pnlTxt;
      if (tradesPnlSpanRef.current.style.color !== pnlClr) tradesPnlSpanRef.current.style.color = pnlClr;
    }

    headerCountdownSyncRef.current?.();
    tradePnlSyncRef.current?.();

    const activeBar = latestBarRef.current ?? latestCandlesRef.current[latestCandlesRef.current.length - 1];
    if (activeBar) {
      const diff = activeBar.close - activeBar.open;
      const sign = diff >= 0 ? '+' : '';
      const diffStr = `${sign}${diff.toFixed(prec)} pts`;
      const pillClr = diff >= 0 ? '#059669' : '#E11D48';
      if (toolbarCandlePillRef.current) {
        const nextTxt = `Candle: ${diffStr}`;
        if (toolbarCandlePillRef.current.textContent !== nextTxt) {
          toolbarCandlePillRef.current.textContent = nextTxt;
        }
        if (toolbarCandlePillRef.current.style.color !== pillClr) {
          toolbarCandlePillRef.current.style.color = pillClr;
        }
      }
      if (chartTopCandlePillRef.current && crosshairLockedRef.current === null && crosshairPriceRef.current === null) {
        if (chartTopCandlePillRef.current.textContent !== diffStr) {
          chartTopCandlePillRef.current.textContent = diffStr;
        }
        if (chartTopCandlePillRef.current.style.color !== pillClr) {
          chartTopCandlePillRef.current.style.color = pillClr;
        }
      }
    }

    const activeSeries = candleSeriesRef.current;
    const activeChart = chartApiRef.current;
    if (activeSeries && activeChart && lp !== null && Number.isFinite(lp)) {
      const lyRaw = activeSeries.priceToCoordinate(lp);
      if (lyRaw !== null && Number.isFinite(Number(lyRaw))) {
        const ly = Number(lyRaw);
        const paneH = activeChart.paneSize(0)?.height ?? 0;
        let currentSpan: number | null = null;
        if (paneH > 20) {
          const pTop = activeSeries.coordinateToPrice(0);
          const pBot = activeSeries.coordinateToPrice(paneH);
          if (pTop !== null && pBot !== null && Number.isFinite(Number(pTop)) && Number.isFinite(Number(pBot))) {
            currentSpan = Math.abs(Number(pTop) - Number(pBot));
          }
        }
        const now = performance.now();
        const yChanged =
          lastFormattedAxisLiveYRef.current === null ||
          Math.abs(ly - lastFormattedAxisLiveYRef.current) >= 1.5;
        const spanChanged =
          currentSpan !== null &&
          (lastFormattedAxisSpanRef.current === null ||
            Math.abs(currentSpan - lastFormattedAxisSpanRef.current) /
              Math.max(1e-9, lastFormattedAxisSpanRef.current) >
              0.008);
        if ((yChanged || spanChanged) && now - lastAxisFormatRefreshMsRef.current > 80) {
          lastFormattedAxisLiveYRef.current = ly;
          if (currentSpan !== null) lastFormattedAxisSpanRef.current = currentSpan;
          lastAxisFormatRefreshMsRef.current = now;
          refreshCollisionPriceFormatRef.current?.();
        }
      }
    }
  }, [livePrice, symbol, symbolMeta.precision]);

  domSyncRef.current = syncLiveDomRefs;

  useEffect(() => {
    syncLiveDomRefs();
  }, [syncLiveDomRefs, demoPositions, demoMetrics, simMode, symbol, isDepleted, tradesStripTab, livePrice]);

  // High-Impact News Shield: alert when any High-Impact USD/Gold event is within 15 minutes
  const newsShieldAlert = useMemo(() => {
    const windowEnd = nowShieldMs + 15 * 60_000;
    const windowStart = nowShieldMs - 2 * 60_000;
    const matched = calendarEvents.find((ev) => {
      if (ev.impact !== 'High') return false;
      const cur = ev.currency.toUpperCase();
      if (cur !== 'USD' && cur !== 'XAU') return false;
      return ev.timestampMs >= windowStart && ev.timestampMs <= windowEnd;
    });
    if (!matched) return null;
    const minsLeft = Math.max(0, Math.min(15, Math.ceil((matched.timestampMs - nowShieldMs) / 60_000)));
    return {
      event: matched,
      minsLabel: minsLeft > 0 ? `${minsLeft}m` : 'NOW',
      bannerText: `⚠ High-Impact News in ${minsLeft > 0 ? `${minsLeft}m` : '15m'} — High Slippage Risk`,
    };
  }, [calendarEvents, nowShieldMs]);

  const lastAlertHapticKeyRef = useRef<string>('');
  useEffect(() => {
    const key = [
      newsShieldAlert ? `news:${newsShieldAlert.event.id}` : '',
      showOrbExhaustion && orbExhaustionStatus?.exhaustion?.active
        ? `exh:${orbExhaustionStatus.exhaustion.kind}:${orbExhaustionStatus.exhaustion.candleTime ?? ''}`
        : '',
    ]
      .filter(Boolean)
      .join('|');
    if (key && key !== lastAlertHapticKeyRef.current) {
      lastAlertHapticKeyRef.current = key;
      triggerHaptic([20, 35, 20], true);
    }
  }, [newsShieldAlert, showOrbExhaustion, orbExhaustionStatus]);

  const shareSignalText = useMemo(() => {
    const prec = symbolMeta.precision;
    const appUrl = typeof window !== 'undefined' ? window.location.origin : 'https://tredaura.app';
    if (aiAnalysis?.actionable && aiAnalysis.entry !== null) {
      return [
        `TREDAURA AI Signal | ${symbolMeta.shortLabel} (${currentTfLabel})`,
        `Setup: ${aiAnalysis.direction} · ${aiAnalysis.score}% (${aiAnalysis.grade})`,
        `Entry: ${formatTerminalPrice(aiAnalysis.entry, prec)}`,
        `SL: ${formatTerminalPrice(aiAnalysis.sl, prec)}`,
        `TP1: ${formatTerminalPrice(aiAnalysis.tp1, prec)}`,
        `TP2: ${formatTerminalPrice(aiAnalysis.tp2, prec)}`,
        `Note: ${aiAnalysis.reason}`,
        `Trade on TREDAURA: ${appUrl}`,
      ].join('\n');
    }
    const entryPx = smc?.entry ?? livePrice;
    const tp1Px = smc?.tp ?? null;
    const tp2Px =
      entryPx !== null && smc?.sl != null && tp1Px !== null
        ? Number((entryPx + (tp1Px - entryPx) * 1.35).toFixed(prec))
        : null;
    return [
      `TREDAURA AI Signal | ${symbolMeta.shortLabel} (${currentTfLabel})`,
      `Bias: ${smc?.trend === -1 ? 'BEARISH' : 'BULLISH'} (${smc?.lastEvent ?? 'Live Structure'})`,
      `Entry: ${formatTerminalPrice(entryPx, prec)}`,
      `SL: ${formatTerminalPrice(smc?.sl ?? null, prec)}`,
      `TP1: ${formatTerminalPrice(tp1Px, prec)}`,
      `TP2: ${formatTerminalPrice(tp2Px, prec)}`,
      `Trade on TREDAURA: ${appUrl}`,
    ].join('\n');
  }, [aiAnalysis, symbolMeta.shortLabel, symbolMeta.precision, currentTfLabel, smc, livePrice]);

  const activeFxCount =
    (showLuxAlgo ? 1 : 0) +
    (showMarketCipher ? 1 : 0) +
    (showCvdFootprint ? 1 : 0) +
    (showVolumeProfile ? 1 : 0) +
    (showSmcLite ? 1 : 0) +
    (showSupertrend ? 1 : 0) +
    (showKillzones ? 1 : 0) +
    (showRsiDivergence ? 1 : 0) +
    (showBiasOverlay ? 1 : 0) +
    (showLiquidityMagnet ? 1 : 0) +
    (showHtfZones ? 1 : 0) +
    (showOrbExhaustion ? 1 : 0);

  const activeLayerCount =
    enabledCategoryCount +
    (showAiSignals ? 1 : 0) +
    (showGhostCandles ? 1 : 0) +
    (showSupertrend ? 1 : 0) +
    (showIchimoku ? 1 : 0) +
    (showBollinger ? 1 : 0) +
    (showVwapBands ? 1 : 0) +
    (showMacdStochRsi ? 1 : 0) +
    (showEma20 || showEma50 ? 1 : 0) +
    (showEma200 ? 1 : 0) +
    (showRsi ? 1 : 0) +
    (showKillzones ? 1 : 0) +
    (showVolumeProfile ? 1 : 0) +
    (showSmcLite ? 1 : 0) +
    (showRsiDivergence ? 1 : 0) +
    (showKeyLevels ? 1 : 0) +
    (showSwingLabels ? 1 : 0) +
    (showLuxAlgo ? 1 : 0) +
    (showMarketCipher ? 1 : 0) +
    (showCvdFootprint ? 1 : 0) +
    (showBiasOverlay ? 1 : 0) +
    (showLiquidityMagnet ? 1 : 0) +
    (showHtfZones ? 1 : 0) +
    (showOrbExhaustion ? 1 : 0);

  const handleClearFxIndicators = useCallback(() => {
    setShowLuxAlgo(false);
    setShowMarketCipher(false);
    setShowVolumeProfile(false);
    setShowSmcLite(false);
    setShowSupertrend(false);
    setShowKillzones(false);
    setShowRsiDivergence(false);
    setShowCvdFootprint(false);
    setShowBiasOverlay(false);
    setShowLiquidityMagnet(false);
    setShowHtfZones(false);
    setShowOrbExhaustion(false);
    scheduleOverlayRafRef.current?.();
  }, []);

  const handleClearAllTools = useCallback(() => {
    toggleAutoDrawMaster(false);
    setSelectedAutoDrawingId(null);
    setShowSwingLabels(false);
    setShowAiSignals(false);
    setShowKeyLevels(false);
    setShowGhostCandles(false);
    setShowEma20(false);
    setShowEma50(false);
    setShowEma200(false);
    setShowBollinger(false);
    setShowRsi(false);
    setShowVolumeProfile(false);
    setShowSmcLite(false);
    setShowSupertrend(false);
    setShowIchimoku(false);
    setShowVwapBands(false);
    setShowMacdStochRsi(false);
    setShowKillzones(false);
    setShowRsiDivergence(false);
    setShowLuxAlgo(false);
    setShowMarketCipher(false);
    setShowCvdFootprint(false);
    setShowBiasOverlay(false);
    setShowLiquidityMagnet(false);
    setShowHtfZones(false);
    setShowOrbExhaustion(false);
    setActiveDrawTool('none');
    setPendingTrendPoint(null);
    scheduleOverlayRafRef.current?.();
  }, [toggleAutoDrawMaster, setSelectedAutoDrawingId]);

  const mergedMarketLivePrices = useMemo(() => {
    const out: Partial<Record<SmcSymbol, number>> = {
      ...getLatestBusPrices(),
      ...(liveSymbolPrices ?? {}),
    };
    const lp = livePriceRef.current ?? livePrice;
    if (lp !== null && Number.isFinite(lp) && lp > 0) {
      out[symbol] = lp;
    }
    return out;
  }, [liveSymbolPrices, livePrice, symbol]);

  const handleCopyShareSetup = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(shareSignalText);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  }, [shareSignalText]);

  const handleNativeShareSetup = useCallback(async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `TREDAURA AI Signal | ${symbolMeta.shortLabel}`,
          text: shareSignalText,
        });
      } catch {
        // user dismissed share sheet
      }
    }
  }, [symbolMeta.shortLabel, shareSignalText]);

  return (
    <section
      ref={terminalSectionRef}
      aria-label="TREDAURA Trading Terminal"
      style={
        isFullScreen
          ? {
              position: 'fixed',
              inset: 0,
              width: '100vw',
              height: 'var(--app-height, 100vh)',
              zIndex: 9999,
              backgroundColor: 'var(--vp-canvas)',
            }
          : { backgroundColor: 'var(--vp-canvas)' }
      }
      className={
        isFullScreen
          ? 'vp-fullscreen-root flex flex-col bg-[var(--vp-canvas)] text-[var(--vp-text)] overflow-clip'
          : compactMode
            ? 'h-full min-h-0 flex-1 flex flex-col bg-[var(--vp-canvas)] text-[var(--vp-text)] w-full max-w-full overflow-clip'
            : 'h-full min-h-0 flex-1 flex flex-col gap-0.5 bg-[var(--vp-canvas)] text-[var(--vp-text)] w-full max-w-full overflow-clip'
      }
    >
      {/* Initial Single-Screen Workspace (Expanded Chart + Single-Row SELL/Lot/BUY + Trades Bar + Disclaimer) */}
      <div
        className={
          isFullScreen
            ? 'flex-1 min-h-0 flex flex-col w-full h-full bg-[var(--vp-canvas)]'
            : compactMode
              ? 'flex-1 min-h-0 flex flex-col w-full max-w-full h-full overflow-hidden'
              : 'flex-1 min-h-0 flex flex-col justify-between gap-0.5 w-full max-w-full h-full overflow-y-auto overflow-x-clip md:overflow-clip no-scrollbar'
        }
      >
      {/* 1. Primary Chart Area (fills remaining viewport cleanly on mobile & desktop) */}
      <div
        className={
          isFullScreen
            ? 'flex-1 min-h-0 flex flex-col w-full h-full bg-[var(--vp-canvas)]'
            : compactMode
              ? 'flex-1 min-h-0 flex flex-col w-full max-w-full h-full overflow-clip'
              : 'flex-1 min-h-[340px] flex flex-col w-full max-w-full overflow-clip'
        }
      >
        <div
          className={
            isFullScreen
              ? 'relative flex-1 flex flex-col min-w-0 min-h-0 h-full w-full overflow-clip bg-[var(--vp-canvas)]'
              : compactMode
                ? 'relative flex-1 min-h-0 h-full flex flex-col bg-[var(--vp-canvas)] overflow-clip w-full max-w-full min-w-0'
                : 'flex-1 min-h-0 flex flex-col rounded-xl border border-[var(--vp-border)] bg-[var(--vp-canvas)] shadow-[var(--vp-card-shadow)] overflow-clip w-full max-w-full min-w-0'
          }
        >
          {/* Dedicated Responsive Full-Screen Header Bar */}
          {isFullScreen && (
            <div className="shrink-0 w-full max-w-full border-b border-[var(--vp-border)] bg-[var(--vp-surface)] px-1.5 sm:px-2.5 py-1.5 space-y-1.5">
              <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-x-1.5 gap-y-1.5 min-w-0 w-full">
                {/* Row 1 Left: Market + Live Price + Candle Countdown */}
                <div className="order-1 flex flex-nowrap items-center gap-1 sm:gap-2 min-w-0 shrink-0">
                  <button
                    type="button"
                    onClick={() => setMarketPickerOpen(true)}
                    aria-label="Select trading market"
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--vp-border)] bg-[var(--vp-elevated)] hover:border-[#10B981] px-1.5 sm:px-2 font-medium text-[11px] sm:text-xs text-[var(--vp-text)] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                  >
                    <span className={`h-2 w-2 rounded-full shrink-0 ${marketStatus.isOpen ? 'bg-[#059669]' : 'bg-slate-400'}`} />
                    <span className="font-medium">{symbolMeta.shortLabel}</span>
                    <ChevronDown className="h-3.5 w-3.5 text-[var(--vp-muted)] shrink-0" />
                  </button>
                  <span
                    ref={fsHdrPriceRef}
                    className="font-mono-tabular text-[11.5px] sm:text-sm font-medium whitespace-nowrap shrink-0 px-0.5 sm:px-1.5 py-0.5"
                    style={{ color: isBullTick ? '#059669' : '#E11D48' }}
                  >
                    ${formatTerminalPrice(livePrice, symbolMeta.precision)}
                  </span>
                  <HeaderCountdownChip
                    syncRef={headerCountdownSyncRef}
                    symbol={symbol}
                    timeframe={timeframe}
                    latestBarTime={latestBarTime}
                    latestBarRef={latestBarRef}
                    currentTfLabel={currentTfLabel}
                    isBullTick={isBullTick}
                    isBullTickRef={isBullTickRef}
                  />
                </div>

                {/* Wide Desktop inline timeframes (moved to third row below 1280px so mobile/landscape never clip) */}
                <div
                  role="group"
                  aria-label="Full screen timeframe selector"
                  className="hidden xl:inline-flex xl:order-2 items-center gap-1 shrink-0"
                >
                  {COMPACT_TIMEFRAMES.map((tf) => {
                    const active = timeframe === tf.value;
                    return (
                      <button
                        key={`in-chart-fs-xl-${tf.value}`}
                        type="button"
                        onClick={() => setTimeframe(tf.value)}
                        aria-pressed={active}
                        className={`rounded-lg px-2.5 py-1 min-h-[30px] text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                          active
                            ? 'bg-slate-900 dark:bg-blue-600 text-white'
                            : 'bg-slate-100 dark:bg-[#1E293B] border border-transparent dark:border-[#334155] text-slate-700 dark:text-[#CBD5E1] hover:bg-slate-200 dark:hover:bg-[#334155] dark:hover:text-white'
                        }`}
                      >
                        {tf.label}
                      </button>
                    );
                  })}
                </div>

                {/* Row 1 Right (next to 00:45 countdown on mobile/tablet, far right on xl): Settings + Exit Fullscreen */}
                <div className="order-2 xl:order-4 flex items-center gap-1 sm:gap-1.5 shrink-0 ml-auto xl:ml-0">
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setLayersOpen(false);
                      setFxMenuOpen(false);
                      setSettingsOpen(true);
                    }}
                    aria-label="Chart Settings"
                    title="Chart Settings"
                    className="inline-flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-lg sm:rounded-xl border border-slate-200 dark:border-[#334155] bg-slate-50 dark:bg-[#1E293B] text-slate-700 dark:text-white hover:bg-slate-100 dark:hover:bg-[#334155] cursor-pointer shrink-0"
                  >
                    <Settings className="h-3.5 sm:h-4 w-3.5 sm:w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={toggleFullScreen}
                    aria-label="Exit Fullscreen"
                    title="Exit Fullscreen"
                    className="inline-flex h-7 w-7 sm:h-8 sm:w-auto sm:px-2.5 items-center justify-center gap-1 rounded-lg sm:rounded-xl border border-slate-200 dark:border-[#334155] bg-slate-50 dark:bg-[#1E293B] text-[11px] sm:text-xs font-medium text-slate-700 dark:text-white cursor-pointer shrink-0 whitespace-nowrap hover:bg-slate-100 dark:hover:bg-[#334155]"
                  >
                    <Minimize2 className="h-3.5 w-3.5 text-slate-700 dark:text-white shrink-0" />
                    <span className="hidden sm:inline">Exit</span>
                  </button>
                </div>

                {/* Row 2 on Mobile/Tablet (full width), inline on xl: Lot, SELL, BUY, fx, Tools, + */}
                <div className="order-3 xl:order-3 w-full basis-full xl:w-auto xl:basis-auto flex items-center justify-between xl:justify-end gap-[3px] min-[380px]:gap-1 sm:gap-1.5 min-w-0">
                  {!isDepleted && (
                    <div className="flex items-center gap-[3px] min-[380px]:gap-1 sm:gap-1.5 min-w-0 shrink">
                      <div className="inline-flex h-7 items-center rounded-lg border border-slate-200 dark:border-[#334155] bg-slate-50 dark:bg-[#1E293B] shrink-0 overflow-hidden">
                        <button
                          type="button"
                          aria-label="Decrease lot size"
                          onClick={() => handleStepCornerLot(-0.01)}
                          className="h-7 w-4 min-[380px]:w-5 sm:w-6 flex items-center justify-center text-[11px] sm:text-xs font-medium text-slate-700 dark:text-white hover:bg-slate-200/70 dark:hover:bg-[#334155] cursor-pointer shrink-0"
                        >
                          −
                        </button>
                        <button
                          type="button"
                          aria-label="Select Lot Size"
                          onClick={() => setLotPopupOpen(true)}
                          className="inline-flex h-7 min-w-0 sm:min-w-[64px] items-center justify-center gap-0.5 sm:gap-1 bg-white dark:bg-[#1E293B] px-1 min-[380px]:px-1.5 sm:px-2 text-[10px] sm:text-[11px] font-mono-tabular font-medium text-slate-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                        >
                          <span className="hidden md:inline text-[10px] font-normal text-slate-500 dark:text-slate-300">Lot</span>
                          <span>
                            {demoDefaultLot >= 1000
                              ? demoDefaultLot.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                              : demoDefaultLot.toFixed(2)}
                          </span>
                          <ChevronDown className="h-2.5 w-2.5 sm:h-3 sm:w-3 text-slate-400 dark:text-slate-300 shrink-0" />
                        </button>
                        <button
                          type="button"
                          aria-label="Increase lot size"
                          onClick={() => handleStepCornerLot(0.01)}
                          className="h-7 w-4 min-[380px]:w-5 sm:w-6 flex items-center justify-center text-[11px] sm:text-xs font-medium text-slate-700 dark:text-white hover:bg-slate-200/70 dark:hover:bg-[#334155] cursor-pointer shrink-0"
                        >
                          +
                        </button>
                      </div>

                      <div className="inline-flex items-center gap-[3px] min-[380px]:gap-1 shrink-0">
                        <button
                          ref={fsSellBtnRef}
                          type="button"
                          disabled={!marketStatus.isOpen || livePrice === null}
                          onClick={() => handleQuickDemoOrder('SELL')}
                          title={!marketStatus.isOpen ? marketStatus.reopenMessage : `Sell @ $${formatTerminalPrice(livePrice, symbolMeta.precision)}`}
                          className="h-7 px-1 min-[380px]:px-1.5 sm:px-3 py-1 rounded-lg bg-[#E11D48] hover:brightness-105 disabled:opacity-45 text-white cursor-pointer disabled:cursor-not-allowed flex items-center gap-0.5 sm:gap-1 text-[9.5px] min-[380px]:text-[10.5px] sm:text-xs font-medium leading-none whitespace-nowrap shrink-0"
                        >
                          <span>SELL</span>
                          <span
                            ref={fsSellPriceSpanRef}
                            className="font-mono-tabular text-[9px] min-[380px]:text-[10px] sm:text-[11px] font-normal tracking-tight sm:tracking-normal opacity-95"
                          >
                            {formatTerminalPrice(livePrice, symbolMeta.precision)}
                          </span>
                        </button>
                        <button
                          ref={fsBuyBtnRef}
                          type="button"
                          disabled={!marketStatus.isOpen || livePrice === null}
                          onClick={() => handleQuickDemoOrder('BUY')}
                          title={!marketStatus.isOpen ? marketStatus.reopenMessage : `Buy @ $${formatTerminalPrice(livePrice, symbolMeta.precision)}`}
                          className="h-7 px-1 min-[380px]:px-1.5 sm:px-3 py-1 rounded-lg bg-[#059669] hover:brightness-105 disabled:opacity-45 text-white cursor-pointer disabled:cursor-not-allowed flex items-center gap-0.5 sm:gap-1 text-[9.5px] min-[380px]:text-[10.5px] sm:text-xs font-medium leading-none whitespace-nowrap shrink-0"
                        >
                          <span>BUY</span>
                          <span
                            ref={fsBuyPriceSpanRef}
                            className="font-mono-tabular text-[9px] min-[380px]:text-[10px] sm:text-[11px] font-normal tracking-tight sm:tracking-normal opacity-95"
                          >
                            {formatTerminalPrice(livePrice, symbolMeta.precision)}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-[3px] min-[380px]:gap-1 sm:gap-1.5 shrink-0 ml-auto xl:ml-0">
                    <button
                      ref={isFullScreen ? fxBtnRef : undefined}
                      type="button"
                      aria-expanded={fxMenuOpen}
                      aria-label="fx Indicators"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setLayersOpen(false);
                        setFxMenuOpen((o) => !o);
                      }}
                      className={`inline-flex h-7 sm:h-8 items-center gap-0.5 sm:gap-1 rounded-lg sm:rounded-xl border px-1 min-[380px]:px-1.5 sm:px-2.5 text-[10px] min-[380px]:text-[10.5px] sm:text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        fxMenuOpen || activeFxCount > 0
                          ? 'border-emerald-200 dark:border-emerald-500/40 bg-emerald-50 dark:bg-[#1E293B] text-[#059669] dark:text-emerald-400'
                          : 'border-slate-200 dark:border-[#334155] bg-slate-50 dark:bg-[#1E293B] text-slate-700 dark:text-white hover:bg-slate-100 dark:hover:bg-[#334155]'
                      }`}
                    >
                      <span className="font-serif italic font-semibold text-[11px] sm:text-xs leading-none">fx</span>
                      <span className="hidden 2xl:inline">Indicators</span>
                      {activeFxCount > 0 && (
                        <span className="rounded-full bg-[#059669] px-1 sm:px-1.5 py-0.2 font-mono-tabular text-[9px] sm:text-[10px] font-medium text-white leading-none">
                          {activeFxCount}
                        </span>
                      )}
                      <ChevronDown className="h-2.5 w-2.5 sm:h-3.5 sm:w-3.5 shrink-0" />
                    </button>
                    <button
                      ref={isFullScreen ? layersBtnRef : undefined}
                      type="button"
                      aria-expanded={layersOpen}
                      aria-label="Chart Tools & Layers"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setFxMenuOpen(false);
                        setLayersOpen((o) => !o);
                      }}
                      className={`inline-flex h-7 sm:h-8 items-center gap-0.5 sm:gap-1 rounded-lg sm:rounded-xl border px-1 min-[380px]:px-1.5 sm:px-2.5 text-[10px] min-[380px]:text-[10.5px] sm:text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        layersOpen || activeDrawTool !== 'none'
                          ? 'border-slate-900 dark:border-blue-500 bg-slate-900 dark:bg-blue-600 text-white'
                          : 'border-slate-200 dark:border-[#334155] bg-slate-50 dark:bg-[#1E293B] text-slate-700 dark:text-white hover:bg-slate-100 dark:hover:bg-[#334155]'
                      }`}
                    >
                      <Layers className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
                      <span>Tools</span>
                      <ChevronDown className="h-2.5 w-2.5 sm:h-3.5 sm:w-3.5 shrink-0" />
                    </button>
                    <button
                      type="button"
                      aria-pressed={crosshairEnabled}
                      aria-label="Toggle Crosshair"
                      title="Crosshair (MT5)"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleCrosshairMode();
                      }}
                      className={`inline-flex h-7 w-[26px] min-[380px]:w-7 sm:h-8 sm:w-8 items-center justify-center rounded-lg sm:rounded-xl border shrink-0 cursor-pointer transition-colors ${
                        crosshairEnabled
                          ? 'border-[#0F172A] bg-[#0F172A] text-white dark:border-slate-300 dark:bg-[#0F172A] dark:text-white'
                          : 'border-slate-200 dark:border-[#334155] bg-slate-50 dark:bg-[#1E293B] text-slate-700 dark:text-white hover:bg-slate-100 dark:hover:bg-[#334155]'
                      }`}
                    >
                      <Plus className="h-3.5 sm:h-4 w-3.5 sm:w-4 stroke-[2.25]" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Mobile / Tablet / Landscape Compact Timeframe Selector Bar */}
              <div
                role="group"
                aria-label="Landscape full screen timeframe selector"
                className="flex xl:hidden items-center gap-1 overflow-x-auto no-scrollbar min-w-0"
              >
                {COMPACT_TIMEFRAMES.map((tf) => {
                  const active = timeframe === tf.value;
                  return (
                    <button
                      key={`in-chart-fs-sm-${tf.value}`}
                      type="button"
                      onClick={() => setTimeframe(tf.value)}
                      aria-pressed={active}
                      className={`rounded-lg px-2.5 py-1 min-h-[28px] text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        active
                          ? 'bg-slate-900 dark:bg-blue-600 text-white'
                          : 'bg-slate-100 dark:bg-[#1E293B] border border-transparent dark:border-[#334155] text-slate-700 dark:text-[#CBD5E1] hover:bg-slate-200 dark:hover:bg-[#334155] dark:hover:text-white'
                      }`}
                    >
                      {tf.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Clean Everyday App Top Header: Market + Live Price + Actions + Timeframes Row */}
          {!isFullScreen && !compactMode && (
            <div className="shrink-0 w-full max-w-full border-b border-[var(--vp-border)] bg-[var(--vp-surface)] px-1.5 sm:px-3 py-1 space-y-1">
              <div className="flex items-center justify-between gap-1.5 sm:gap-3 w-full min-w-0 overflow-x-auto no-scrollbar">
                <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
                  <button
                    type="button"
                    aria-label="Market selector"
                    onClick={() => setMarketPickerOpen(true)}
                    className="inline-flex items-center gap-1 shrink-0 rounded-xl border border-slate-200/80 dark:border-[#334155] bg-slate-100 dark:bg-[#1E293B] hover:bg-slate-200/80 dark:hover:bg-[#334155] text-slate-900 dark:text-white px-1.5 sm:px-2.5 py-1 text-[12px] sm:text-sm font-medium cursor-pointer transition-colors whitespace-nowrap"
                  >
                    <span className={`h-2 w-2 rounded-full shrink-0 ${marketStatus.isOpen ? 'bg-[#059669] dark:bg-[#10B981]' : 'bg-slate-400'}`} />
                    <span>{symbolMeta.shortLabel}</span>
                    <ChevronDown className="h-3.5 w-3.5 text-slate-500 dark:text-white shrink-0" />
                  </button>

                  <span
                    aria-label="Market status and feed"
                    title={marketStatus.isOpen ? `Live feed (${streamStatus}) • Spread ${bidAsk.spread.toFixed(symbolMeta.precision)} pts` : marketStatus.badgeTooltip}
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] sm:text-[11px] font-medium whitespace-nowrap shrink-0 ${
                      marketStatus.isOpen
                        ? 'border-emerald-200/70 dark:border-[#334155] bg-emerald-50 dark:bg-[#1E293B] text-[#059669] dark:text-white'
                        : 'border-slate-200/80 dark:border-[#334155] bg-slate-100 dark:bg-[#1E293B] text-slate-600 dark:text-[#CBD5E1]'
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${marketStatus.isOpen ? 'bg-[#059669] dark:bg-[#10B981]' : 'bg-slate-400'}`} />
                    <span>
                      {marketStatus.isOpen ? (
                        <>
                          Live
                          <span className="hidden sm:inline">
                            {' '}· {bidAsk.spread.toFixed(symbolMeta.precision)} pts
                          </span>
                        </>
                      ) : (
                        marketStatus.badgeShortText
                      )}
                    </span>
                  </span>

                  <span
                    aria-label="Active trading session"
                    className="hidden md:inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium whitespace-nowrap shrink-0"
                    style={{ backgroundColor: sessionBadge.bgColor, color: sessionBadge.textColor }}
                  >
                    <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ backgroundColor: sessionBadge.dotColor }} />
                    {sessionBadge.label}
                  </span>
                </div>

                <div className="flex items-center gap-1 sm:gap-2 shrink-0 pl-1">
                  <span
                    ref={hdrPriceRef}
                    className="font-mono-tabular text-[12px] sm:text-sm font-medium whitespace-nowrap shrink-0 px-1 py-0.5"
                    style={{ color: isBullTick ? '#059669' : '#E11D48' }}
                  >
                    ${formatTerminalPrice(livePrice, symbolMeta.precision)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShareModalOpen(true)}
                    aria-label="Share Setup"
                    title="Share Trade Setup"
                    className="inline-flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 dark:border-[#334155] bg-slate-100 dark:bg-[#1E293B] hover:bg-slate-200/80 dark:hover:bg-[#334155] text-slate-700 dark:text-white cursor-pointer active:scale-95 transition-all duration-100"
                  >
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={toggleFullScreen}
                    aria-label="Enter Full Screen"
                    title="Full Screen"
                    className="inline-flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 dark:border-[#334155] bg-slate-100 dark:bg-[#1E293B] hover:bg-slate-200/80 dark:hover:bg-[#334155] text-slate-700 dark:text-white cursor-pointer active:scale-95 transition-all duration-100"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setLayersOpen(false);
                      setFxMenuOpen(false);
                      setSettingsOpen(true);
                    }}
                    aria-label="Chart Settings"
                    title="Chart Settings"
                    className="inline-flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 dark:border-[#334155] bg-slate-100 dark:bg-[#1E293B] hover:bg-slate-200/80 dark:hover:bg-[#334155] text-slate-700 dark:text-white cursor-pointer active:scale-95 transition-all duration-100"
                  >
                    <Settings className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Clean Single Toolbar Row: Timeframes + Countdown + Indicators & Tools */}
              <div className="flex items-center justify-between gap-1.5 min-w-0">
                <div
                  role="group"
                  aria-label="Chart timeframe selector"
                  className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0 flex-1"
                >
                  {COMPACT_TIMEFRAMES.map((tf) => {
                    const active = timeframe === tf.value;
                    return (
                      <button
                        key={`c1-tf-${tf.value}`}
                        type="button"
                        onClick={() => setTimeframe(tf.value)}
                        aria-pressed={active}
                        className={`rounded-lg px-2 py-1 min-h-[26px] text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                          active
                            ? 'bg-slate-900 dark:bg-blue-600 border border-transparent text-white'
                            : 'bg-slate-100 dark:bg-[#1E293B] border border-transparent dark:border-[#334155] text-slate-600 dark:text-[#CBD5E1] hover:bg-slate-200/80 dark:hover:bg-[#334155] hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {tf.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <span
                    ref={toolbarCandlePillRef}
                    className="hidden sm:inline-flex items-center gap-1 rounded-lg border border-slate-200/80 dark:border-[#334155] bg-slate-100 dark:bg-[#1E293B] px-1.5 py-0.5 min-h-[26px] font-mono-tabular text-[10px] font-medium whitespace-nowrap shrink-0"
                    style={{
                      color: (() => {
                        const b = latestCandlesRef.current[latestCandlesRef.current.length - 1];
                        return !b || b.close >= b.open ? '#059669' : '#E11D48';
                      })(),
                    }}
                  >
                    {(() => {
                      const b = latestCandlesRef.current[latestCandlesRef.current.length - 1];
                      if (!b) return `Candle: +${(0).toFixed(symbolMeta.precision)} pts`;
                      const d = b.close - b.open;
                      const s = d >= 0 ? '+' : '';
                      return `Candle: ${s}${d.toFixed(symbolMeta.precision)} pts`;
                    })()}
                  </span>
                  <button
                    ref={!isFullScreen ? fxBtnRef : undefined}
                    type="button"
                    aria-expanded={fxMenuOpen}
                    aria-label="Toggle fx Paid Indicators"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setLayersOpen(false);
                      setFxMenuOpen((o) => !o);
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 min-h-[26px] text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      fxMenuOpen || activeFxCount > 0
                        ? 'border-emerald-200/80 dark:border-emerald-500/40 bg-emerald-50 dark:bg-[#1E293B] text-[#059669] dark:text-emerald-400'
                        : 'border-slate-200/80 dark:border-[#334155] bg-slate-100 dark:bg-[#1E293B] text-slate-700 dark:text-white hover:bg-slate-200/80 dark:hover:bg-[#334155]'
                    }`}
                  >
                    <span className="font-serif italic font-semibold text-[11px] leading-none">fx</span>
                    <span className="hidden md:inline">Indicators</span>
                    {activeFxCount > 0 && (
                      <span className="rounded-full bg-[#059669] px-1.5 py-0.2 font-mono-tabular text-[9px] font-medium text-white leading-none">
                        {activeFxCount}
                      </span>
                    )}
                    <ChevronDown className="h-3 w-3" />
                  </button>

                  <button
                    type="button"
                    aria-pressed={crosshairEnabled}
                    aria-label="Toggle Crosshair"
                    title="Crosshair (MT5)"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleCrosshairMode();
                    }}
                    className={`inline-flex h-[26px] w-[26px] items-center justify-center rounded-lg border shrink-0 cursor-pointer transition-colors ${
                      crosshairEnabled
                        ? 'border-[#0F172A] bg-[#0F172A] text-white dark:border-slate-300 dark:bg-[#0F172A] dark:text-white'
                        : 'border-slate-200/80 dark:border-[#334155] bg-slate-100 dark:bg-[#1E293B] text-slate-700 dark:text-white hover:bg-slate-200/80 dark:hover:bg-[#334155]'
                    }`}
                  >
                    <Plus className="h-3.5 w-3.5 stroke-[2.25]" />
                  </button>

                  <button
                    ref={!isFullScreen ? layersBtnRef : undefined}
                    type="button"
                    aria-expanded={layersOpen}
                    aria-label="Toggle Tools, Indicators and Layers"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setFxMenuOpen(false);
                      setLayersOpen((o) => !o);
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 min-h-[26px] text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      layersOpen || activeDrawTool !== 'none'
                        ? 'border-slate-900 dark:border-blue-500 bg-slate-900 dark:bg-blue-600 text-white'
                        : 'border-slate-200/80 dark:border-[#334155] bg-slate-100 dark:bg-[#1E293B] text-slate-700 dark:text-white hover:bg-slate-200/80 dark:hover:bg-[#334155]'
                    }`}
                  >
                    <Layers className="h-3 w-3" />
                    <span>Tools</span>
                    <ChevronDown className="h-3 w-3" />
                  </button>
                </div>
              </div>

              {/* High-Impact News Shield Warning Strip */}
              {newsShieldAlert && (
                <div
                  role="status"
                  title={newsShieldAlert.event.title}
                  className="flex items-center justify-between gap-2 rounded-xl border border-transparent dark:border-[#334155] bg-slate-100 dark:bg-[#1E293B] px-2.5 py-1 text-[11px] font-medium text-slate-800 dark:text-slate-100"
                >
                  <span className="truncate">{newsShieldAlert.bannerText}</span>
                  <span className="font-mono-tabular text-[10px] font-normal text-slate-600 dark:text-slate-300 shrink-0">
                    {newsShieldAlert.event.currency} · {newsShieldAlert.event.title}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Primary + Optional Split Chart Canvas Container (~55% viewport on mobile) */}
          <div
            className={`relative flex-1 min-w-0 min-h-0 flex ${
              splitScreen && !isFullScreen ? 'flex-col md:flex-row' : 'flex-col'
            }`}
          >
          <div
            style={{ backgroundColor: 'var(--vp-canvas)', touchAction: 'none', overscrollBehavior: 'contain' }}
            className={
              isFullScreen
                ? 'relative flex-1 min-w-0 w-full max-w-full min-h-[340px] overflow-clip touch-none overscroll-contain select-none bg-[var(--vp-canvas)]'
                : compactMode
                  ? 'relative flex-1 min-h-0 h-full w-full max-w-full min-w-0 overflow-clip touch-none overscroll-contain select-none bg-[var(--vp-canvas)]'
                  : 'relative flex-1 min-h-[340px] w-full max-w-full min-w-0 overflow-clip touch-none overscroll-contain select-none bg-[var(--vp-canvas)]'
            }
          >
            <div
              ref={chartWrapRef}
              style={{ touchAction: 'none', overscrollBehavior: 'contain' }}
              onMouseDown={(e) => {
                if (e.button === 0) {
                  isMouseDraggingRef.current = true;
                }
              }}
              onMouseMove={() => {
                if (isMouseDraggingRef.current) {
                  scheduleOverlayRafRef.current?.();
                }
              }}
              onMouseUp={() => {
                isMouseDraggingRef.current = false;
                scheduleOverlayRafRef.current?.();
              }}
              className="smc-chart-host touch-none overscroll-contain select-none absolute inset-0 w-full h-full z-[1] bg-[var(--vp-canvas)] overflow-clip"
            />

            {/* Crisp Top-Left Chart Live Candle Pip/Point Pill */}
            <div className="pointer-events-none absolute top-2 left-2.5 z-[32] inline-flex items-center rounded-md bg-white/90 dark:bg-[#060911]/90 border border-slate-200/80 dark:border-slate-700/80 px-2 py-0.5 text-[11px] font-bold tracking-wide text-[#334155] dark:text-slate-200 shadow-2xs">
              <span
                ref={chartTopCandlePillRef}
                className="font-mono-tabular text-[10px] font-semibold"
                style={{
                  color: (() => {
                    const last = latestCandlesRef.current[latestCandlesRef.current.length - 1];
                    return !last || last.close >= last.open ? '#059669' : '#E11D48';
                  })(),
                }}
              >
                {(() => {
                  const last = latestCandlesRef.current[latestCandlesRef.current.length - 1];
                  if (!last) return `+${(0).toFixed(symbolMeta.precision)} pts`;
                  const diff = last.close - last.open;
                  const sign = diff >= 0 ? '+' : '';
                  return `${sign}${diff.toFixed(symbolMeta.precision)} pts`;
                })()}
              </span>
            </div>

            {/* Interactive Drawing Suite Tap Layer */}
            {activeDrawTool !== 'none' && (
              <div
                role="button"
                data-no-scale="true"
                aria-label="Tap chart to place drawing point"
                onClick={(e) => {
                  e.stopPropagation();
                  handleChartDrawingTap(e.clientX, e.clientY);
                }}
                className="absolute inset-0 z-[23] cursor-crosshair"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute top-10 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 rounded-full border border-blue-500/40 bg-white/95 dark:bg-[#0F172A]/95 px-3 py-1 text-xs font-bold text-[#1D4ED8] dark:text-blue-300 shadow-md whitespace-nowrap"
                >
                  <span>
                    {activeDrawTool === 'hline' || activeDrawTool === 'anchored_vwap'
                      ? `Tap Chart to Anchor ${activeDrawTool.toUpperCase()}`
                      : pendingTrendPoint
                        ? 'Tap End Point on Chart'
                        : 'Tap Start Point on Chart'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveDrawTool('none');
                      setPendingTrendPoint(null);
                    }}
                    className="rounded-full bg-slate-900 dark:bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-slate-800 dark:hover:bg-blue-500 cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}

            {quickOrderNote && (
              <div className="pointer-events-none absolute top-10 right-2 z-[29] rounded border border-[var(--vp-border)] bg-[var(--vp-surface)]/95 px-2 py-0.5 text-[9px] font-mono-tabular font-bold text-[var(--vp-text)] shadow-sm">
                {quickOrderNote}
              </div>
            )}

            {/* TradingView-style Floating Edit Toolbar when an AI Auto-Drawing is Selected */}
            {selectedAutoDrawing && !focusMode && activeDrawTool === 'none' && (
              <AutoDrawingEditBar
                drawing={selectedAutoDrawing}
                onUpdate={updateAutoDrawOverride}
                onReset={resetAutoDrawOverride}
                onDone={() => setSelectedAutoDrawingId(null)}
                className="top-10 left-1/2 -translate-x-1/2"
              />
            )}

            {/* Unified Tools, Indicators, Drawing Tools & Institutional Suite Popover */}
            {layersOpen && (
              <div
                ref={layersMenuRef}
                role="menu"
                aria-label="Chart Tools, Indicators and Layers"
                style={{ touchAction: 'pan-y' }}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                className="absolute top-1.5 right-2 z-[45] w-[286px] max-w-[calc(100vw-1rem)] max-h-[74vh] overflow-y-auto no-scrollbar rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#FFFFFF] dark:bg-[#0F172A] p-2.5 shadow-2xl space-y-2.5 text-[#0F172A] dark:text-slate-100"
              >
                {/* Popover Header + Clear All */}
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#E2E8F0] dark:border-[#334155]">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[11px] font-extrabold text-[#0F172A] dark:text-white truncate">
                      Tools &amp; Auto-Draw
                    </span>
                    {activeLayerCount > 0 && (
                      <span className="rounded-md bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/35 px-1.5 py-0.2 font-mono-tabular text-[9px] font-bold text-[#059669] dark:text-emerald-300">
                        {activeLayerCount}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleClearAllTools();
                      }}
                      className="rounded-md border border-rose-200 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 px-2 py-0.5 text-[9.5px] font-bold text-[#E11D48] dark:text-rose-400 cursor-pointer transition-colors"
                    >
                      Clear All
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setLayersOpen(false);
                      }}
                      aria-label="Close Tools"
                      className="inline-flex h-5 w-5 items-center justify-center rounded-md border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-xs font-bold text-[#475569] dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                </div>

                {/* 1. SMC / ICT Institutional Suite */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[9.5px] font-extrabold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                      SMC / ICT Suite
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleAutoDrawMaster();
                      }}
                      className={`rounded-md border px-1.5 py-0.5 text-[8.5px] font-extrabold cursor-pointer ${
                        autoDrawConfig.enabled
                          ? 'border-emerald-300 dark:border-emerald-500/40 bg-[#10B981] text-white'
                          : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#64748B] dark:text-slate-300'
                      }`}
                    >
                      {autoDrawConfig.enabled ? `AUTO ON (${enabledCategoryCount})` : 'AUTO OFF'}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        { id: 'order_blocks', label: 'Order Blocks' },
                        { id: 'fvg', label: 'Fair Value Gaps' },
                        { id: 'structure', label: 'BOS & CHoCH' },
                        { id: 'liquidity', label: 'Liquidity Sweeps' },
                      ] as const
                    ).map((item) => {
                      const active = autoDrawConfig.enabled && autoDrawConfig.categories[item.id];
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="menuitemcheckbox"
                          aria-checked={active}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleAutoDrawCategory(item.id);
                          }}
                          className={`flex items-center justify-between gap-1 rounded-lg border px-2 py-1.5 text-[10px] font-bold cursor-pointer transition-colors ${
                            active
                              ? 'border-[#10B981] bg-emerald-50 dark:bg-emerald-500/15 text-[#047857] dark:text-emerald-300'
                              : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200 hover:border-[#CBD5E1] dark:hover:border-slate-500'
                          }`}
                        >
                          <span className="truncate">{item.label}</span>
                          <span
                            className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                              active ? 'bg-[#10B981]' : 'bg-[#CBD5E1] dark:bg-slate-600'
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Pro Trend & Momentum */}
                <div className="space-y-1.5 pt-1 border-t border-[#E2E8F0] dark:border-[#334155]">
                  <span className="block text-[9.5px] font-extrabold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                    Pro Trend &amp; Momentum
                  </span>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      aria-pressed={showSupertrend}
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowSupertrend((v) => !v);
                      }}
                      className={`flex items-center justify-between gap-1 rounded-lg border px-2 py-1.5 text-[10px] font-bold cursor-pointer transition-colors ${
                        showSupertrend
                          ? 'border-[#10B981] bg-emerald-50 dark:bg-emerald-500/15 text-[#047857] dark:text-emerald-300'
                          : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200 hover:border-[#CBD5E1] dark:hover:border-slate-500'
                      }`}
                    >
                      <span className="truncate">Supertrend B/S</span>
                      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${showSupertrend ? 'bg-[#10B981]' : 'bg-[#CBD5E1] dark:bg-slate-600'}`} />
                    </button>
                    <button
                      type="button"
                      aria-pressed={showIchimoku}
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowIchimoku((v) => !v);
                      }}
                      className={`flex items-center justify-between gap-1 rounded-lg border px-2 py-1.5 text-[10px] font-bold cursor-pointer transition-colors ${
                        showIchimoku
                          ? 'border-[#0284C7] bg-sky-50 dark:bg-sky-500/15 text-[#0369A1] dark:text-sky-300'
                          : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200 hover:border-[#CBD5E1] dark:hover:border-slate-500'
                      }`}
                    >
                      <span className="truncate">Ichimoku Cloud</span>
                      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${showIchimoku ? 'bg-[#0284C7]' : 'bg-[#CBD5E1] dark:bg-slate-600'}`} />
                    </button>
                    <button
                      type="button"
                      aria-pressed={showBollinger}
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowBollinger((v) => !v);
                      }}
                      className={`flex items-center justify-between gap-1 rounded-lg border px-2 py-1.5 text-[10px] font-bold cursor-pointer transition-colors ${
                        showBollinger
                          ? 'border-[#0284C7] bg-sky-50 dark:bg-sky-500/15 text-[#0369A1] dark:text-sky-300'
                          : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200 hover:border-[#CBD5E1] dark:hover:border-slate-500'
                      }`}
                    >
                      <span className="truncate">Bollinger + Sqz</span>
                      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${showBollinger ? 'bg-[#0284C7]' : 'bg-[#CBD5E1] dark:bg-slate-600'}`} />
                    </button>
                    <button
                      type="button"
                      aria-pressed={showVwapBands}
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowVwapBands((v) => !v);
                      }}
                      className={`flex items-center justify-between gap-1 rounded-lg border px-2 py-1.5 text-[10px] font-bold cursor-pointer transition-colors ${
                        showVwapBands
                          ? 'border-[#7C3AED] bg-violet-50 dark:bg-violet-500/15 text-[#6D28D9] dark:text-violet-300'
                          : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200 hover:border-[#CBD5E1] dark:hover:border-slate-500'
                      }`}
                    >
                      <span className="truncate">VWAP SD 1 &amp; 2</span>
                      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${showVwapBands ? 'bg-[#7C3AED]' : 'bg-[#CBD5E1] dark:bg-slate-600'}`} />
                    </button>
                    <button
                      type="button"
                      aria-pressed={showMacdStochRsi}
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowMacdStochRsi((v) => !v);
                      }}
                      className={`col-span-2 flex items-center justify-between gap-1 rounded-lg border px-2 py-1.5 text-[10px] font-bold cursor-pointer transition-colors ${
                        showMacdStochRsi
                          ? 'border-[#10B981] bg-emerald-50 dark:bg-emerald-500/15 text-[#047857] dark:text-emerald-300'
                          : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200 hover:border-[#CBD5E1] dark:hover:border-slate-500'
                      }`}
                    >
                      <span className="truncate">MACD + Stochastic RSI Pane</span>
                      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${showMacdStochRsi ? 'bg-[#10B981]' : 'bg-[#CBD5E1] dark:bg-slate-600'}`} />
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-1">
                    <button
                      type="button"
                      aria-pressed={showEma20 || showEma50}
                      onClick={(e) => {
                        e.stopPropagation();
                        const next = !(showEma20 || showEma50);
                        setShowEma20(next);
                        setShowEma50(next);
                      }}
                      className={`rounded-md border px-1.5 py-1 text-[9.5px] font-bold cursor-pointer ${
                        showEma20 || showEma50
                          ? 'border-[#2563EB] bg-blue-50 dark:bg-blue-500/15 text-[#1D4ED8] dark:text-blue-300'
                          : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200'
                      }`}
                    >
                      EMA 20/50
                    </button>
                    <button
                      type="button"
                      aria-pressed={showEma200}
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowEma200((v) => !v);
                      }}
                      className={`rounded-md border px-1.5 py-1 text-[9.5px] font-bold cursor-pointer ${
                        showEma200
                          ? 'border-[#7C3AED] bg-violet-50 dark:bg-violet-500/15 text-[#6D28D9] dark:text-violet-300'
                          : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200'
                      }`}
                    >
                      EMA 200
                    </button>
                    <button
                      type="button"
                      aria-pressed={showRsi}
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowRsi((v) => !v);
                      }}
                      className={`rounded-md border px-1.5 py-1 text-[9.5px] font-bold cursor-pointer ${
                        showRsi
                          ? 'border-[#7C3AED] bg-violet-50 dark:bg-violet-500/15 text-[#6D28D9] dark:text-violet-300'
                          : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200'
                      }`}
                    >
                      RSI{liveRsi !== null ? ` ${liveRsi.toFixed(0)}` : ' 14'}
                    </button>
                  </div>
                </div>

                {/* 2B. Predictive Edge (Short & Long-Term) */}
                <div className="space-y-1.5 pt-1 border-t border-[#E2E8F0] dark:border-[#334155]">
                  <span className="block text-[9.5px] font-extrabold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                    Predictive Edge
                  </span>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={showBiasOverlay}
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowBiasOverlay((v) => !v);
                      }}
                      className={`rounded-md border px-1.5 py-1 text-[9.5px] font-bold cursor-pointer truncate ${
                        showBiasOverlay
                          ? 'border-[#10B981] bg-emerald-50 dark:bg-emerald-500/15 text-[#047857] dark:text-emerald-300'
                          : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200'
                      }`}
                    >
                      Bias ST / LT
                    </button>
                    <button
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={showLiquidityMagnet}
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowLiquidityMagnet((v) => !v);
                      }}
                      className={`rounded-md border px-1.5 py-1 text-[9.5px] font-bold cursor-pointer truncate ${
                        showLiquidityMagnet
                          ? 'border-[#2563EB] bg-blue-50 dark:bg-blue-500/15 text-[#1D4ED8] dark:text-blue-300'
                          : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200'
                      }`}
                    >
                      Liq Magnet
                    </button>
                    <button
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={showHtfZones}
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowHtfZones((v) => !v);
                      }}
                      className={`rounded-md border px-1.5 py-1 text-[9.5px] font-bold cursor-pointer truncate ${
                        showHtfZones
                          ? 'border-[#0284C7] bg-sky-50 dark:bg-sky-500/15 text-[#0369A1] dark:text-sky-300'
                          : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200'
                      }`}
                    >
                      HTF 1H / 4H
                    </button>
                    <button
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={showOrbExhaustion}
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowOrbExhaustion((v) => !v);
                      }}
                      className={`rounded-md border px-1.5 py-1 text-[9.5px] font-bold cursor-pointer truncate ${
                        showOrbExhaustion
                          ? 'border-[#7C3AED] bg-violet-50 dark:bg-violet-500/15 text-[#6D28D9] dark:text-violet-300'
                          : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200'
                      }`}
                    >
                      ORB &amp; Exhaust
                    </button>
                  </div>
                </div>

                {/* 3. Sessions & Volume */}
                <div className="space-y-1.5 pt-1 border-t border-[#E2E8F0] dark:border-[#334155]">
                  <span className="block text-[9.5px] font-extrabold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                    Sessions &amp; Volume
                  </span>
                  <div className="space-y-1">
                    <button
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={showKillzones}
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowKillzones((v) => !v);
                      }}
                      className={`w-full flex items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-left cursor-pointer transition-colors ${
                        showKillzones
                          ? 'border-[#0284C7] bg-sky-50 dark:bg-sky-500/15 text-[#0369A1] dark:text-sky-300'
                          : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200 hover:border-[#CBD5E1] dark:hover:border-slate-500'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="block text-[10px] font-bold leading-tight">Killzones (Sessions)</span>
                        <span className="block text-[8.5px] text-[#64748B] dark:text-slate-400 truncate">Asian, London &amp; New York boxes</span>
                      </div>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[8.5px] font-mono-tabular font-bold shrink-0 ${
                          showKillzones ? 'bg-[#0284C7] text-white' : 'bg-[#E2E8F0] dark:bg-[#334155] text-[#475569] dark:text-slate-300'
                        }`}
                      >
                        {showKillzones ? 'ON' : 'OFF'}
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={showVolumeProfile}
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowVolumeProfile((v) => !v);
                      }}
                      className={`w-full flex items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-left cursor-pointer transition-colors ${
                        showVolumeProfile
                          ? 'border-[#2563EB] bg-blue-50 dark:bg-blue-500/15 text-[#1D4ED8] dark:text-blue-300'
                          : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200 hover:border-[#CBD5E1] dark:hover:border-slate-500'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="block text-[10px] font-bold leading-tight">Visible Volume Profile</span>
                        <span className="block text-[8.5px] text-[#64748B] dark:text-slate-400 truncate">Histogram + Point of Control (POC)</span>
                      </div>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[8.5px] font-mono-tabular font-bold shrink-0 ${
                          showVolumeProfile ? 'bg-[#2563EB] text-white' : 'bg-[#E2E8F0] dark:bg-[#334155] text-[#475569] dark:text-slate-300'
                        }`}
                      >
                        {showVolumeProfile ? 'ON' : 'OFF'}
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={showKeyLevels}
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowKeyLevels((v) => !v);
                      }}
                      className={`w-full flex items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-left cursor-pointer transition-colors ${
                        showKeyLevels
                          ? 'border-[#10B981] bg-emerald-50 dark:bg-emerald-500/15 text-[#047857] dark:text-emerald-300'
                          : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200 hover:border-[#CBD5E1] dark:hover:border-slate-500'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="block text-[10px] font-bold leading-tight">PDH / PDL / Weekly Open</span>
                        <span className="block text-[8.5px] text-[#64748B] dark:text-slate-400 truncate">Institutional daily &amp; weekly levels</span>
                      </div>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[8.5px] font-mono-tabular font-bold shrink-0 ${
                          showKeyLevels ? 'bg-[#10B981] text-white' : 'bg-[#E2E8F0] dark:bg-[#334155] text-[#475569] dark:text-slate-300'
                        }`}
                      >
                        {showKeyLevels ? 'ON' : 'OFF'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* 4. Auto-Draw Geometry & AI Signals */}
                <div className="space-y-1.5 pt-1 border-t border-[#E2E8F0] dark:border-[#334155]">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[9.5px] font-extrabold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                      Auto-Draw &amp; AI Projections
                    </span>
                    {editedCountInScope > 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          resetAllAutoDrawOverrides();
                        }}
                        className="rounded border border-[#0284C7]/40 bg-sky-50 dark:bg-sky-500/15 px-1.5 py-0.5 text-[8.5px] font-bold text-[#0284C7] dark:text-sky-300 cursor-pointer"
                      >
                        Reset ({editedCountInScope})
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {AUTO_DRAW_CATEGORIES_META.filter(
                      (cat) =>
                        cat.id === 'patterns' ||
                        cat.id === 'trendlines' ||
                        cat.id === 'channels' ||
                        cat.id === 'sr' ||
                        cat.id === 'fib'
                    ).map((cat) => {
                      const active = autoDrawConfig.enabled && autoDrawConfig.categories[cat.id];
                      const shortName =
                        cat.id === 'patterns'
                          ? 'Patterns'
                          : cat.id === 'trendlines'
                            ? 'Trendlines'
                            : cat.id === 'channels'
                              ? 'Channels'
                              : cat.id === 'sr'
                                ? 'S&R'
                                : 'Fib Auto';
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          role="menuitemcheckbox"
                          aria-checked={active}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleAutoDrawCategory(cat.id);
                          }}
                          className={`rounded-md border px-1.5 py-1 text-[9.5px] font-bold cursor-pointer truncate ${
                            active
                              ? 'border-[#10B981] bg-emerald-50 dark:bg-emerald-500/15 text-[#047857] dark:text-emerald-300'
                              : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200'
                          }`}
                        >
                          {shortName}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      aria-pressed={showSwingLabels}
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowSwingLabels((v) => !v);
                      }}
                      className={`rounded-md border px-1.5 py-1 text-[9.5px] font-bold cursor-pointer truncate ${
                        showSwingLabels
                          ? 'border-[#10B981] bg-emerald-50 dark:bg-emerald-500/15 text-[#047857] dark:text-emerald-300'
                          : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200'
                      }`}
                    >
                      Swing HH/HL
                    </button>
                    <button
                      type="button"
                      aria-pressed={showGhostCandles}
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowGhostCandles((v) => !v);
                      }}
                      className={`rounded-md border px-1.5 py-1 text-[9.5px] font-bold cursor-pointer truncate ${
                        showGhostCandles
                          ? 'border-[#0284C7] bg-sky-50 dark:bg-sky-500/15 text-[#0369A1] dark:text-sky-300'
                          : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200'
                      }`}
                    >
                      Ghost Path
                    </button>
                    <button
                      type="button"
                      aria-pressed={showAiSignals}
                      onClick={(e) => {
                        e.stopPropagation();
                        const next = !showAiSignals;
                        setShowAiSignals(next);
                        setShowGhostCandles(next);
                      }}
                      className={`rounded-md border px-1.5 py-1 text-[9.5px] font-bold cursor-pointer truncate ${
                        showAiSignals
                          ? 'border-[#10B981] bg-emerald-50 dark:bg-emerald-500/15 text-[#047857] dark:text-emerald-300'
                          : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200'
                      }`}
                    >
                      AI Levels
                    </button>
                  </div>
                </div>

                {/* 5. Manual Drawing Tools */}
                <div className="space-y-1.5 pt-1 border-t border-[#E2E8F0] dark:border-[#334155]">
                  <div className="flex items-center justify-between">
                    <span className="text-[9.5px] font-extrabold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                      Manual Drawing Tools
                    </span>
                    {userDrawings.some((d) => d.symbol === symbol) && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setUserDrawings((prev) => {
                              const lastIdx = [...prev].reverse().findIndex((d) => d.symbol === symbol);
                              if (lastIdx === -1) return prev;
                              const removeIdx = prev.length - 1 - lastIdx;
                              return prev.filter((_, idx) => idx !== removeIdx);
                            });
                          }}
                          className="rounded border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] px-1.5 py-0.5 text-[9px] font-bold text-[#334155] dark:text-slate-200 cursor-pointer"
                        >
                          Undo
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setUserDrawings((prev) => prev.filter((d) => d.symbol !== symbol));
                            setPendingTrendPoint(null);
                          }}
                          className="rounded border border-rose-200 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-bold text-[#E11D48] dark:text-rose-400 cursor-pointer"
                        >
                          Clear
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'trendline', label: 'Trendline', icon: Pencil },
                        { id: 'hline', label: 'H-Level', icon: Crosshair },
                        { id: 'ruler', label: 'Ruler', icon: Ruler },
                        { id: 'long_rr', label: 'Long R:R', icon: ArrowUpRight },
                        { id: 'short_rr', label: 'Short R:R', icon: Zap },
                      ] as const
                    ).map((tool) => {
                      const ToolIcon = tool.icon;
                      const active = activeDrawTool === tool.id;
                      return (
                        <button
                          key={tool.id}
                          type="button"
                          aria-pressed={active}
                          onClick={(e) => {
                            e.stopPropagation();
                            setPendingTrendPoint(null);
                            setActiveDrawTool((curr) => (curr === tool.id ? 'none' : tool.id));
                            setLayersOpen(false);
                          }}
                          className={`inline-flex items-center justify-center gap-1 rounded-md border px-1.5 py-1 text-[9.5px] font-bold cursor-pointer ${
                            active
                              ? 'border-[#10B981] bg-[#10B981] text-white'
                              : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200 hover:border-[#10B981]'
                          }`}
                        >
                          <ToolIcon className="h-3 w-3 shrink-0" />
                          <span>{tool.label}</span>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      aria-pressed={activeDrawTool === 'anchored_vwap'}
                      onClick={(e) => {
                        e.stopPropagation();
                        setPendingTrendPoint(null);
                        setActiveDrawTool((curr) => (curr === 'anchored_vwap' ? 'none' : 'anchored_vwap'));
                        setLayersOpen(false);
                      }}
                      className={`rounded-md border px-1.5 py-1 text-[9.5px] font-bold cursor-pointer ${
                        activeDrawTool === 'anchored_vwap'
                          ? 'border-[#10B981] bg-[#10B981] text-white'
                          : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200 hover:border-[#10B981]'
                      }`}
                    >
                      AVWAP
                    </button>
                  </div>

                  {!isFullScreen && (
                    <div className="grid grid-cols-3 gap-1 pt-0.5">
                      <button
                        type="button"
                        aria-pressed={focusMode}
                        onClick={(e) => {
                          e.stopPropagation();
                          setFocusMode((v) => !v);
                        }}
                        className={`inline-flex items-center justify-center gap-1 rounded-md border px-1.5 py-1 text-[9.5px] font-bold cursor-pointer ${
                          focusMode
                            ? 'border-[#2563EB] bg-blue-50 dark:bg-blue-500/15 text-[#1D4ED8] dark:text-blue-300'
                            : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200'
                        }`}
                      >
                        {focusMode ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                        <span>Focus</span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={splitScreen}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSplitScreen((v) => !v);
                        }}
                        className={`inline-flex items-center justify-center gap-1 rounded-md border px-1.5 py-1 text-[9.5px] font-bold cursor-pointer ${
                          splitScreen
                            ? 'border-[#10B981] bg-emerald-50 dark:bg-emerald-500/15 text-[#047857] dark:text-emerald-300'
                            : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200'
                        }`}
                      >
                        <Columns2 className="h-3 w-3" />
                        <span>Split</span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={showMtfMatrix}
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowMtfMatrix((v) => !v);
                        }}
                        className={`rounded-md border px-1.5 py-1 text-[9.5px] font-bold cursor-pointer ${
                          showMtfMatrix
                            ? 'border-[#2563EB] bg-blue-50 dark:bg-blue-500/15 text-[#1D4ED8] dark:text-blue-300'
                            : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#334155] dark:text-slate-200'
                        }`}
                      >
                        MTF
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Sleek Clean fx Indicators Dropdown (1-Tap Toggle Menu) */}
            {fxMenuOpen && (
              <div
                ref={fxMenuRef}
                role="menu"
                aria-label="Quant fx Indicators"
                style={{ touchAction: 'pan-y' }}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                className="absolute top-1.5 right-2 z-[46] w-[294px] max-w-[calc(100vw-1rem)] max-h-[74vh] overflow-y-auto no-scrollbar rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#FFFFFF] dark:bg-[#0F172A] p-2.5 shadow-2xl space-y-2 text-[#0F172A] dark:text-slate-100"
              >
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#E2E8F0] dark:border-[#334155]">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="inline-flex h-5 items-center justify-center rounded border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] px-1.5 font-serif italic font-black text-[11px] text-[#0F172A] dark:text-white">
                      fx
                    </span>
                    <span className="text-[11px] font-extrabold text-[#0F172A] dark:text-white truncate">
                      Quant Indicators
                    </span>
                    {activeFxCount > 0 && (
                      <span className="rounded-md bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/35 px-1.5 py-0.2 font-mono-tabular text-[9px] font-bold text-[#059669] dark:text-emerald-300">
                        {activeFxCount}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {activeFxCount > 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleClearFxIndicators();
                        }}
                        className="rounded-md border border-rose-200 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 px-2 py-0.5 text-[9.5px] font-bold text-[#E11D48] dark:text-rose-400 cursor-pointer transition-colors"
                      >
                        Clear fx
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setFxMenuOpen(false);
                      }}
                      aria-label="Close fx Indicators"
                      className="inline-flex h-5 w-5 items-center justify-center rounded-md border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-xs font-bold text-[#475569] dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  {(
                    [
                      {
                        id: 'luxalgo',
                        label: 'LuxAlgo Signals',
                        desc: 'Dynamic EMA+ATR cloud, filtered BUY/SELL & TP/SL',
                        active: showLuxAlgo,
                        onToggle: () => setShowLuxAlgo((v) => !v),
                      },
                      {
                        id: 'cipher',
                        label: 'Market Cipher Wave',
                        desc: 'Money Flow Wave + WaveTrend green/red reversal dots',
                        active: showMarketCipher,
                        onToggle: () => setShowMarketCipher((v) => !v),
                      },
                      {
                        id: 'cvd',
                        label: 'CVD Order-Flow',
                        desc: 'Live aggTrade delta & institutional imbalance meter',
                        active: showCvdFootprint,
                        onToggle: () => setShowCvdFootprint((v) => !v),
                      },
                    ] as const
                  ).map((fxItem) => (
                    <button
                      key={fxItem.id}
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={fxItem.active}
                      onClick={(e) => {
                        e.stopPropagation();
                        fxItem.onToggle();
                      }}
                      className={`w-full flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left cursor-pointer transition-colors ${
                        fxItem.active
                          ? 'border-[#10B981] bg-emerald-50/75 dark:bg-emerald-500/15 text-[#047857] dark:text-emerald-300'
                          : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#0F172A] dark:text-white hover:border-[#CBD5E1] dark:hover:border-slate-500'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="block text-[10.5px] font-extrabold leading-tight">
                          {fxItem.label}
                        </span>
                        <span className="block text-[8.5px] text-[#64748B] dark:text-slate-400 truncate mt-0.5">
                          {fxItem.desc}
                        </span>
                      </div>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[8.5px] font-mono-tabular font-bold shrink-0 ${
                          fxItem.active ? 'bg-[#10B981] text-white' : 'bg-[#E2E8F0] dark:bg-[#334155] text-[#475569] dark:text-slate-300'
                        }`}
                      >
                        {fxItem.active ? 'ON' : 'OFF'}
                      </span>
                    </button>
                  ))}
                </div>

                {/* Pro Indicators (Free) */}
                <div className="pt-1.5 border-t border-[#E2E8F0] dark:border-[#334155] space-y-1.5">
                  <div className="flex items-center justify-between gap-1 px-0.5">
                    <span className="text-[9.5px] font-extrabold uppercase tracking-wider text-[#0F172A] dark:text-slate-200">
                      Pro Indicators (Free)
                    </span>
                    <span className="rounded bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/35 px-1.5 py-0.2 text-[8px] font-bold text-[#059669] dark:text-emerald-300">
                      FREE
                    </span>
                  </div>
                  {(
                    [
                      {
                        id: 'vpvr-pro',
                        label: 'Volume Profile (VPVR)',
                        desc: '24-bucket blue/yellow volume bars, red POC & VAH/VAL',
                        active: showVolumeProfile,
                        onToggle: () => setShowVolumeProfile((v) => !v),
                      },
                      {
                        id: 'smc-lite',
                        label: 'Smart Money Concepts (SMC) Lite',
                        desc: 'Clean Order Blocks (OB), FVGs & BOS / CHoCH labels',
                        active: showSmcLite,
                        onToggle: () => setShowSmcLite((v) => !v),
                      },
                      {
                        id: 'supertrend-pro',
                        label: 'Supertrend (ATR 10, 3.0)',
                        desc: 'Crisp green/red trailing trend line with BUY/SELL flips',
                        active: showSupertrend,
                        onToggle: () => setShowSupertrend((v) => !v),
                      },
                      {
                        id: 'killzones-pro',
                        label: 'ICT Killzones & Session High/Low',
                        desc: 'Asia, London & NY UTC boxes + previous session H/L',
                        active: showKillzones,
                        onToggle: () => setShowKillzones((v) => !v),
                      },
                      {
                        id: 'rsi-div-pro',
                        label: 'Auto RSI Divergence',
                        desc: 'Trendlines linking swing price & RSI reversal peaks',
                        active: showRsiDivergence,
                        onToggle: () => setShowRsiDivergence((v) => !v),
                      },
                    ] as const
                  ).map((proItem) => (
                    <button
                      key={proItem.id}
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={proItem.active}
                      onClick={(e) => {
                        e.stopPropagation();
                        proItem.onToggle();
                      }}
                      className={`w-full flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left cursor-pointer transition-colors ${
                        proItem.active
                          ? 'border-[#10B981] bg-emerald-50/75 dark:bg-emerald-500/15 text-[#047857] dark:text-emerald-300'
                          : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#0F172A] dark:text-white hover:border-[#CBD5E1] dark:hover:border-slate-500'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="block text-[10.5px] font-extrabold leading-tight">
                          {proItem.label}
                        </span>
                        <span className="block text-[8.5px] text-[#64748B] dark:text-slate-400 truncate mt-0.5">
                          {proItem.desc}
                        </span>
                      </div>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[8.5px] font-mono-tabular font-bold shrink-0 ${
                          proItem.active ? 'bg-[#10B981] text-white' : 'bg-[#E2E8F0] dark:bg-[#334155] text-[#475569] dark:text-slate-300'
                        }`}
                      >
                        {proItem.active ? 'ON' : 'OFF'}
                      </span>
                    </button>
                  ))}
                </div>

                {/* Predictive Edge · Short & Long-Term */}
                <div className="pt-1.5 border-t border-[#E2E8F0] dark:border-[#334155] space-y-1.5">
                  <div className="flex items-center justify-between gap-1 px-0.5">
                    <span className="text-[9.5px] font-extrabold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                      Predictive Edge · Short &amp; Long-Term
                    </span>
                    <span className="rounded bg-sky-50 dark:bg-sky-500/15 border border-sky-200 dark:border-sky-500/35 px-1.5 py-0.2 text-[8px] font-bold text-[#0284C7] dark:text-sky-300">
                      PRO
                    </span>
                  </div>
                  {(
                    [
                      {
                        id: 'bias',
                        label: 'Bias (ST & LT + Target)',
                        desc: '5M-15M & 4H-1D directional bias + next liquidity target',
                        active: showBiasOverlay,
                        onToggle: () => setShowBiasOverlay((v) => !v),
                      },
                      {
                        id: 'magnet',
                        label: 'Liquidity Magnet & Trap',
                        desc: 'Upcoming BSL/SSL pools & stop-hunt reversal zones',
                        active: showLiquidityMagnet,
                        onToggle: () => setShowLiquidityMagnet((v) => !v),
                      },
                      {
                        id: 'htf',
                        label: 'HTF (1H / 4H) Key Zones',
                        desc: 'Projects 1H/4H supply, demand & EQ levels on chart',
                        active: showHtfZones,
                        onToggle: () => setShowHtfZones((v) => !v),
                      },
                      {
                        id: 'orb',
                        label: 'Session ORB & Exhaustion',
                        desc: 'Opening range breakout & momentum exhaustion alert',
                        active: showOrbExhaustion,
                        onToggle: () => setShowOrbExhaustion((v) => !v),
                      },
                    ] as const
                  ).map((predItem) => (
                    <button
                      key={predItem.id}
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={predItem.active}
                      onClick={(e) => {
                        e.stopPropagation();
                        predItem.onToggle();
                      }}
                      className={`w-full flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left cursor-pointer transition-colors ${
                        predItem.active
                          ? 'border-[#10B981] bg-emerald-50/75 dark:bg-emerald-500/15 text-[#047857] dark:text-emerald-300'
                          : 'border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#0F172A] dark:text-white hover:border-[#CBD5E1] dark:hover:border-slate-500'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="block text-[10.5px] font-extrabold leading-tight">
                          {predItem.label}
                        </span>
                        <span className="block text-[8.5px] text-[#64748B] dark:text-slate-400 truncate mt-0.5">
                          {predItem.desc}
                        </span>
                      </div>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[8.5px] font-mono-tabular font-bold shrink-0 ${
                          predItem.active ? 'bg-[#10B981] text-white' : 'bg-[#E2E8F0] dark:bg-[#334155] text-[#475569] dark:text-slate-300'
                        }`}
                      >
                        {predItem.active ? 'ON' : 'OFF'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Non-Overlapping Top-Left Floating HUD Stack (AI Signal + Predictive Bias + ORB/Exhaustion + CVD + Cipher) */}
            {!focusMode && activeDrawTool === 'none' && (
              (showAiSignals && aiAnalysis) ||
              (showBiasOverlay && predictiveBias) ||
              (showOrbExhaustion && orbExhaustionStatus) ||
              (showCvdFootprint && cvdSummary) ||
              (showMarketCipher && cipherSnapshot)
            ) && (
              <div className="pointer-events-none absolute top-10 left-1.5 z-[26] flex flex-col items-start gap-1 max-w-[calc(100%-96px)]">
                {showAiSignals && aiAnalysis && (
                  <div
                    className="inline-flex items-center gap-1 rounded border border-[var(--vp-border)] bg-[var(--vp-surface)]/92 px-1.5 py-0.5 font-mono-tabular text-[9px] font-bold shadow-sm"
                    style={{
                      borderColor: !aiAnalysis.actionable
                        ? 'rgba(100,116,139,0.5)'
                        : aiAnalysis.direction === 'BUY'
                          ? 'rgba(8,153,129,0.5)'
                          : 'rgba(242,54,69,0.5)',
                      color: !aiAnalysis.actionable
                        ? '#475569'
                        : aiAnalysis.direction === 'BUY'
                          ? '#089981'
                          : '#F23645',
                    }}
                  >
                    <span>
                      {aiAnalysis.verdictLabel}
                    </span>
                    <span className="text-[var(--vp-muted)]">·</span>
                    <span className="text-[var(--vp-text)]">
                      {aiAnalysis.score} ({aiAnalysis.confluenceCount}/{aiAnalysis.maxConfluence})
                    </span>
                  </div>
                )}

                {showBiasOverlay && predictiveBias && (
                  <div
                    aria-label="Short-Term and Long-Term Directional Bias"
                    className="rounded-lg border border-[#E2E8F0] dark:border-[#334155] bg-[#FFFFFF]/95 dark:bg-[#0F172A]/95 px-2 py-1 shadow-sm text-[9px] font-mono-tabular text-[#0F172A] dark:text-slate-100"
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="inline-flex items-center gap-1">
                        <span className="font-bold text-[#64748B] dark:text-slate-400">Short-Term (5M-15M):</span>
                        <span
                          className="font-extrabold"
                          style={{
                            color:
                              predictiveBias.shortTermBias === 'BULLISH'
                                ? '#059669'
                                : predictiveBias.shortTermBias === 'BEARISH'
                                  ? '#E11D48'
                                  : '#64748B',
                          }}
                        >
                          {predictiveBias.shortTermBias}
                        </span>
                      </span>
                      <span className="text-[#CBD5E1] dark:text-slate-600">|</span>
                      <span className="inline-flex items-center gap-1">
                        <span className="font-bold text-[#64748B] dark:text-slate-400">Long-Term (4H-1D):</span>
                        <span
                          className="font-extrabold"
                          style={{
                            color:
                              predictiveBias.longTermBias === 'BULLISH'
                                ? '#059669'
                                : predictiveBias.longTermBias === 'BEARISH'
                                  ? '#E11D48'
                                  : '#64748B',
                          }}
                        >
                          {predictiveBias.longTermBias}
                        </span>
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2 text-[8.5px]">
                      <span className="text-[#475569] dark:text-slate-300 font-semibold">
                        Next Target ({predictiveBias.nextLiquiditySide}):{' '}
                        <span className="font-extrabold text-[#0F172A] dark:text-white">
                          {predictiveBias.nextLiquidityPrice !== null
                            ? formatTerminalPrice(predictiveBias.nextLiquidityPrice, symbolMeta.precision)
                            : 'Scanning'}
                        </span>
                      </span>
                      <span className="rounded bg-[#F1F5F9] dark:bg-[#1E293B] px-1 py-0.2 text-[8px] font-extrabold text-[#334155] dark:text-slate-200">
                        {predictiveBias.confluenceTag}
                      </span>
                    </div>
                  </div>
                )}

                {showOrbExhaustion && orbExhaustionStatus && (
                  <div
                    aria-label="Session Opening Range Breakout and Exhaustion Status"
                    className="inline-flex flex-wrap items-center gap-1.5 rounded-md border bg-[#FFFFFF]/95 dark:bg-[#0F172A]/95 px-2 py-0.5 font-mono-tabular text-[8.5px] font-bold shadow-sm"
                    style={{
                      borderColor: orbExhaustionStatus.exhaustion.active
                        ? orbExhaustionStatus.exhaustion.kind === 'BULLISH EXHAUSTION'
                          ? 'rgba(225,29,72,0.55)'
                          : 'rgba(5,150,105,0.55)'
                        : 'var(--vp-border)',
                    }}
                  >
                    <span className="text-[#475569] dark:text-slate-300">
                      {orbExhaustionStatus.sessionName} ORB:
                    </span>
                    <span
                      className="font-extrabold"
                      style={{
                        color:
                          orbExhaustionStatus.breakoutState === 'BREAKOUT UP'
                            ? '#059669'
                            : orbExhaustionStatus.breakoutState === 'BREAKOUT DOWN'
                              ? '#E11D48'
                              : '#0284C7',
                      }}
                    >
                      {orbExhaustionStatus.breakoutState}
                    </span>
                    {orbExhaustionStatus.exhaustion.active && (
                      <>
                        <span className="text-[#CBD5E1] dark:text-slate-600">|</span>
                        <span
                          className="rounded px-1 py-0.2 font-extrabold"
                          style={{
                            backgroundColor:
                              orbExhaustionStatus.exhaustion.kind === 'BULLISH EXHAUSTION'
                                ? 'rgba(225,29,72,0.12)'
                                : 'rgba(5,150,105,0.12)',
                            color:
                              orbExhaustionStatus.exhaustion.kind === 'BULLISH EXHAUSTION'
                                ? '#E11D48'
                                : '#059669',
                          }}
                        >
                          {orbExhaustionStatus.exhaustion.label}
                        </span>
                      </>
                    )}
                  </div>
                )}

                {showCvdFootprint && cvdSummary && (
                  <div
                    aria-label="CVD and Footprint Imbalance Meter"
                    className="rounded-lg border border-[#E2E8F0] dark:border-[#334155] bg-[#FFFFFF]/94 dark:bg-[#0F172A]/94 px-2 py-1 shadow-sm text-[9px] font-mono-tabular text-[#0F172A] dark:text-slate-100 min-w-[168px] sm:min-w-[192px]"
                  >
                    <div className="flex items-center justify-between gap-2 leading-none">
                      <span className="font-extrabold text-[#334155] dark:text-slate-200">CVD Δ</span>
                      <span
                        className="font-extrabold"
                        style={{ color: cvdSummary.netCvd >= 0 ? '#10B981' : '#F43F5E' }}
                      >
                        {cvdSummary.netCvd >= 0 ? '+' : ''}
                        {Math.abs(cvdSummary.netCvd) >= 1000
                          ? `${(cvdSummary.netCvd / 1000).toFixed(1)}K`
                          : cvdSummary.netCvd.toFixed(1)}
                      </span>
                      <span
                        className="rounded px-1 py-0.2 text-[8px] font-extrabold"
                        style={{
                          backgroundColor:
                            cvdSummary.buyPressurePct >= 54
                              ? 'rgba(16,185,129,0.14)'
                              : cvdSummary.sellPressurePct >= 54
                                ? 'rgba(244,63,94,0.14)'
                                : 'rgba(100,116,139,0.16)',
                          color:
                            cvdSummary.buyPressurePct >= 54
                              ? '#10B981'
                              : cvdSummary.sellPressurePct >= 54
                                ? '#F43F5E'
                                : 'var(--vp-muted)',
                        }}
                      >
                        {cvdSummary.statusLabel}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5">
                      <span className="font-bold text-[#059669] dark:text-emerald-400">{cvdSummary.buyPressurePct}%</span>
                      <div className="h-1.5 flex-1 rounded-full bg-[#F43F5E]/80 overflow-hidden">
                        <div
                          className="h-full bg-[#10B981] transition-all duration-200"
                          style={{ width: `${cvdSummary.buyPressurePct}%` }}
                        />
                      </div>
                      <span className="font-bold text-[#E11D48] dark:text-rose-400">{cvdSummary.sellPressurePct}%</span>
                    </div>
                  </div>
                )}

                {showMarketCipher && cipherSnapshot && (
                  <div className="inline-flex items-center gap-1.5 rounded-md border border-[#E2E8F0] dark:border-[#334155] bg-[#FFFFFF]/92 dark:bg-[#0F172A]/92 px-1.5 py-0.5 font-mono-tabular text-[8.5px] font-bold text-[#0F172A] dark:text-slate-100 shadow-sm">
                    <span className="text-[#475569] dark:text-slate-400">Cipher</span>
                    <span style={{ color: cipherSnapshot.mf >= 0 ? '#10B981' : '#F43F5E' }}>
                      MF {cipherSnapshot.mf >= 0 ? '+' : ''}
                      {cipherSnapshot.mf.toFixed(1)}
                    </span>
                    <span className="text-[#CBD5E1] dark:text-slate-600">|</span>
                    <span style={{ color: cipherSnapshot.wt1 >= cipherSnapshot.wt2 ? '#38BDF8' : '#F43F5E' }}>
                      WT {cipherSnapshot.wt1.toFixed(1)}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* High-DPI Canvas SMC + Institutional + Drawing Suite Overlay */}
            <ChartCanvasOverlay
              redrawRef={overlayRedrawRef}
              chart={chartApiRef.current}
              candleSeries={candleSeriesRef.current}
              candles={latestCandlesRef.current}
              symbol={symbol}
              timeframe={timeframe}
              structure={autoDrawConfig.enabled || showSmcLite ? structureOverlay : null}
              autoDrawings={autoDrawConfig.enabled ? autoDrawings : EMPTY_CHART_AUTO_DRAWINGS}
              selectedAutoDrawingId={selectedAutoDrawingId}
              bbUpper={bbUpperPointsRef.current}
              bbLower={bbLowerPointsRef.current}
              showBollinger={showBollinger}
              showVolumeProfile={showVolumeProfile}
              showSupportResistance={autoDrawConfig.enabled && autoDrawConfig.categories.sr}
              showPatterns={autoDrawConfig.enabled && autoDrawConfig.categories.patterns}
              showSwingLabels={showSwingLabels}
              showBosChoch={autoDrawConfig.enabled && autoDrawConfig.categories.structure}
              showKeyLevels={showKeyLevels}
              showLiquidityPools={autoDrawConfig.enabled && autoDrawConfig.categories.liquidity}
              showFibWaves={autoDrawConfig.enabled && autoDrawConfig.categories.fib}
              showGhostCandles={showGhostCandles}
              showSupertrend={showSupertrend}
              showIchimoku={showIchimoku}
              showVwapBands={showVwapBands}
              showKillzones={showKillzones}
              showLuxAlgo={showLuxAlgo}
              showCvdFootprint={showCvdFootprint}
              showLiquidityMagnet={showLiquidityMagnet}
              showHtfZones={showHtfZones}
              showOrbExhaustion={showOrbExhaustion}
              showSmcLite={showSmcLite}
              showRsiDivergence={showRsiDivergence}
              liveDeltaMap={liveDeltaMapRef.current}
              liveDeltaVersion={liveDeltaVersion}
              focusMode={focusMode}
              keyLevels={institutional.keyLevels}
              liquidityPools={institutional.pools}
              orderFlow={institutional.orderFlow}
              fibData={institutional.fibData}
              elliottWyckoff={institutional.elliottWyckoff}
              zoneMitigations={institutional.zoneMitigations}
              ghostPath={institutional.ghostPath}
              aiTradeSetup={
                showAiSignals && activePositions.length === 0 && aiAnalysis?.actionable
                  ? {
                      actionable: aiAnalysis.actionable,
                      direction: aiAnalysis.direction,
                      entry: aiAnalysis.entry,
                      sl: aiAnalysis.sl,
                      tp1: aiAnalysis.tp1,
                      tp2: aiAnalysis.tp2,
                    }
                  : null
              }
              spikeMarkers={institutional.spikeMarkers}
              userDrawings={userDrawings}
              pendingTrendPoint={pendingTrendPoint}
              pipSize={activeSpec.pipSize}
              contractSize={activeSpec.contractSize}
              defaultLot={demoDefaultLot}
              precision={symbolMeta.precision}
              themeMode={themeMode}
              livePrice={livePrice}
              livePriceRef={livePriceRef}
              isBullTick={isBullTick}
              isBullTickRef={isBullTickRef}
              simMode={simMode}
              hideWatermark={true}
              keySupportResistance={autoDrawConfig.enabled && autoDrawConfig.categories.sr ? chartKeySrZones : null}
            />

            {/* Unified Solid Right-Axis Live Price + Candle Countdown Badge */}
            <PriceAxisCountdownTag
              syncRef={countdownSyncRef}
              chart={chartApiRef.current}
              candleSeries={candleSeriesRef.current}
              symbol={symbol}
              simMode={simMode}
              livePrice={livePrice}
              livePriceRef={livePriceRef}
              precision={symbolMeta.precision}
              isBullTick={isBullTick}
              isBullTickRef={isBullTickRef}
              timeframe={timeframe}
              latestBarTime={latestBarTime}
            />

            {/* Far-Right Edge Mini Entry Badges & Directly Draggable + Manually Editable TP/SL */}
            <TradeLinesOverlay
              syncRef={tradeOverlaySyncRef}
              pnlSyncRef={tradePnlSyncRef}
              chart={chartApiRef.current}
              candleSeries={candleSeriesRef.current}
              positions={activePositions}
              livePrice={livePrice}
              livePriceRef={livePriceRef}
              simMode={simMode}
              precision={symbolMeta.precision}
              minMove={symbolMeta.minMove}
              dragPreview={dragPreview}
              axisBadgeYsRef={axisBadgeYsRef}
              onAxisLayoutSync={() => refreshCollisionPriceFormatRef.current?.()}
              onDragPreviewChange={setDragPreview}
              onUpdateTpSl={onUpdateDemoPositionTpSl}
              onClosePosition={onCloseDemoPosition}
            />

            {/* Replay Controls when active */}
            {!isFullScreen && replayActive && (
              <div className="absolute top-2 left-1/2 -translate-x-1/2 z-30 flex flex-wrap items-center gap-1.5 rounded-full border border-slate-200 dark:border-[#334155] bg-white/95 dark:bg-[#0F172A]/95 px-3 py-1 shadow-md">
                <button
                  type="button"
                  onClick={() => setReplayPlaying((p) => !p)}
                  className="vp-pill-btn inline-flex h-6 items-center gap-1 bg-slate-900 dark:bg-blue-600 px-2.5 text-[10.5px] font-medium text-white cursor-pointer"
                >
                  {replayPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                  {replayPlaying ? 'Pause' : 'Play'}
                </button>
                <button
                  type="button"
                  onClick={() => applyReplaySlice(replayIndex + 1)}
                  disabled={replayIndex >= replayTotal}
                  className="vp-pill-btn inline-flex h-6 items-center gap-0.5 bg-[var(--vp-elevated)] px-2 text-[10px] font-medium text-[var(--vp-text)] cursor-pointer"
                >
                  <SkipForward className="h-3 w-3" />
                  +1
                </button>
                <button
                  type="button"
                  onClick={() => setReplaySpeed((s) => (s === 1 ? 2 : s === 2 ? 4 : 1))}
                  className="vp-pill-btn h-6 bg-[var(--vp-elevated)] px-2 text-[10px] font-mono-tabular font-medium text-[#0284C7] cursor-pointer"
                >
                  {replaySpeed}x
                </button>
                <button
                  type="button"
                  onClick={() => applyReplaySlice(Math.max(24, Math.floor(replayTotal * 0.55)))}
                  title="Restart Replay"
                  className="vp-pill-btn flex h-6 w-6 items-center justify-center bg-[var(--vp-elevated)] text-[var(--vp-text)] cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={toggleReplayMode}
                  title="Exit Replay"
                  className="vp-pill-btn flex h-6 w-6 items-center justify-center bg-[#F23645]/15 text-[#F23645] cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}

            {/* Compact Bottom-Left Zoom & Auto-Fit Controls (Normal + Fullscreen) */}
            <div
              role="group"
              aria-label="Chart zoom controls"
              onTouchStart={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute bottom-7 left-2 z-[25] flex items-center gap-1 rounded-lg border border-[var(--vp-border)] bg-[var(--vp-surface)]/95 p-0.5 shadow-sm backdrop-blur-xs"
            >
              <button
                type="button"
                onClick={handleZoomIn}
                aria-label="Zoom In"
                className="flex h-5 w-5 items-center justify-center rounded bg-[var(--vp-elevated)] text-[11px] font-medium text-[var(--vp-text)] hover:opacity-85 cursor-pointer"
              >
                +
              </button>
              <button
                type="button"
                onClick={handleZoomOut}
                aria-label="Zoom Out"
                className="flex h-5 w-5 items-center justify-center rounded bg-[var(--vp-elevated)] text-[11px] font-medium text-[var(--vp-text)] hover:opacity-85 cursor-pointer"
              >
                -
              </button>
              <button
                type="button"
                onClick={handleZoomReset}
                aria-label="Auto Fit Chart"
                className="flex h-5 items-center justify-center rounded bg-[var(--vp-elevated)] px-1.5 text-[9.5px] font-medium text-[var(--vp-accent-text)] hover:opacity-85 cursor-pointer"
              >
                Fit
              </button>
              <button
                type="button"
                onClick={handleJumpLive}
                aria-label="Snap Live"
                className="flex h-5 items-center justify-center rounded bg-[var(--vp-elevated)] px-1.5 text-[9.5px] font-medium text-[var(--vp-text)] hover:opacity-85 cursor-pointer"
              >
                Live
              </button>
            </div>

            {loadError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[var(--vp-canvas)]/95 p-4 text-center text-xs text-[var(--vp-muted)] z-30">
                <span>{loadError}</span>
                <button
                  type="button"
                  onClick={() => setReloadNonce((n) => n + 1)}
                  className="vp-pill-btn bg-slate-900 dark:bg-blue-600 px-4 py-2 font-medium text-white cursor-pointer"
                >
                  Retry Chart
                </button>
              </div>
            )}
            {showMtfMatrix && !isFullScreen && (
              <div className="pointer-events-auto absolute bottom-8 left-2 right-2 z-[28] rounded-lg border border-[var(--vp-border)] bg-[var(--vp-surface)]/95 p-1.5 shadow-lg backdrop-blur-md">
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-1 text-[9px] font-mono-tabular">
                  {institutional.mtfMatrix.rows.map((r) => (
                    <div
                      key={r.tf}
                      className="rounded border border-[var(--vp-border)] bg-[var(--vp-elevated)] px-1.5 py-1 text-center"
                    >
                      <div className="font-medium text-[var(--vp-text)]">{r.tf.toUpperCase()}</div>
                      <div style={{ color: r.trend === 'UP' ? '#089981' : r.trend === 'DOWN' ? '#F23645' : 'var(--vp-muted)' }}>
                        {r.trend} · {r.macdBias}
                      </div>
                      <div className="text-[var(--vp-muted)]">
                        R{r.rsi} · K{r.stochK}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Secondary Multi-Chart Split Screen Pane */}
          {splitScreen && !isFullScreen && (
            <div className="relative h-40 md:h-auto md:w-[38%] shrink-0 border-t md:border-t-0 md:border-l border-[var(--vp-border)] bg-[var(--vp-canvas)] flex flex-col min-h-0">
              <div className="h-6 shrink-0 border-b border-[var(--vp-border)] bg-[var(--vp-surface)] px-2 flex items-center justify-between text-[9.5px] font-mono-tabular">
                <span className="font-medium text-[var(--vp-text)]">
                  {symbolMeta.shortLabel} · {splitTf.toUpperCase()} HTF
                </span>
                <div className="flex items-center gap-1">
                  {(['1h', '4h'] as SmcTimeframe[]).map((tfOption) => (
                    <button
                      key={tfOption}
                      type="button"
                      onClick={() => setSplitTf(tfOption)}
                      className={`rounded px-1.5 py-0.2 font-medium cursor-pointer ${
                        splitTf === tfOption
                          ? 'bg-[var(--vp-primary)] text-[var(--vp-primary-fg)]'
                          : 'text-[var(--vp-muted)]'
                      }`}
                    >
                      {tfOption.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
              <div
                ref={splitChartWrapRef}
                style={{ touchAction: 'pan-y' }}
                onTouchStart={(e) => e.stopPropagation()}
                onTouchMove={(e) => e.stopPropagation()}
                className="smc-chart-host touch-pan-y relative flex-1 min-h-0 bg-[var(--vp-canvas)]"
              />
            </div>
          )}
          </div>
        </div>
      </div>

      {/* Clean Single-Row [SELL | Lot 0.10 | BUY] Execution Bar + Trades Bar + Disclaimer */}
      {!isFullScreen && !compactMode && (
        <div className="shrink-0 w-full max-w-full overflow-hidden space-y-0.5">
          {isDepleted && (
            <div
              role="alert"
              className="w-full rounded-xl border border-[#F23645]/45 bg-[#F23645]/10 px-2.5 py-1.5 flex items-center justify-between gap-2 shadow-sm"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <AlertTriangle className="h-3.5 w-3.5 text-[#F23645] shrink-0" />
                <span className="text-[10.5px] sm:text-xs font-medium text-[#F23645] truncate">
                  Margin Call / Account Liquidated — Click Reset to $1,000
                </span>
              </div>
              {onResetDemoAccount && (
                <button
                  type="button"
                  onClick={onResetDemoAccount}
                  className="shrink-0 rounded-lg bg-[#089981] hover:brightness-110 px-2.5 py-1 text-[10.5px] font-medium text-[#FFFFFF] cursor-pointer whitespace-nowrap active:scale-95 transition-transform"
                >
                  Reset to $1,000
                </button>
              )}
            </div>
          )}

          {!compactMode && (() => {
            const syncedPriceStr = formatTerminalPrice(livePriceRef.current ?? livePrice, symbolMeta.precision);
            return (
              <div
                role="group"
                aria-label="Quick market order execution"
                className="w-full max-w-full box-border overflow-hidden rounded-xl border border-slate-200 dark:border-[#334155] bg-white dark:bg-[#0B1120] px-1 sm:px-1.5 py-1 shadow-[var(--vp-card-shadow)] flex items-center justify-center gap-1 sm:gap-2"
              >
                <button
                  ref={sellBtnRef}
                  type="button"
                  disabled={!marketStatus.isOpen || (livePriceRef.current ?? livePrice) === null || isDepleted}
                  onClick={() => handleQuickDemoOrder('SELL')}
                  title={!marketStatus.isOpen ? marketStatus.reopenMessage : `Sell @ $${syncedPriceStr}`}
                  className="min-w-0 flex-1 sm:flex-initial sm:max-w-[172px] rounded-lg bg-[#E11D48] hover:brightness-105 disabled:opacity-45 text-white cursor-pointer disabled:cursor-not-allowed active:scale-98 transition-all duration-100 flex items-center justify-center gap-0.5 sm:gap-1 py-1.5 px-1 sm:px-3 text-[10.5px] sm:text-xs font-medium leading-none overflow-hidden"
                >
                  <span className="shrink-0">SELL</span>
                  <span ref={sellPriceSpanRef} className="font-mono-tabular text-[10px] sm:text-[11px] tracking-tight sm:tracking-normal font-normal opacity-95 whitespace-nowrap shrink-0">
                    {syncedPriceStr}
                  </span>
                </button>

                <div className="flex items-center rounded-lg border border-slate-200 dark:border-[#334155] bg-slate-50 dark:bg-[#1E293B] overflow-hidden shrink-0">
                  <button
                    type="button"
                    aria-label="Decrease lot size"
                    onClick={() => handleStepCornerLot(-0.01)}
                    className="h-7 w-5 sm:w-6 flex items-center justify-center text-xs font-medium text-slate-700 dark:text-white hover:bg-slate-200/70 dark:hover:bg-[#334155] cursor-pointer"
                  >
                    −
                  </button>
                  <button
                    type="button"
                    aria-label="Lot Size"
                    onClick={() => setLotPopupOpen(true)}
                    className="flex items-center justify-center gap-0.5 sm:gap-1 px-1 sm:px-1.5 bg-white dark:bg-[#1E293B] h-7 cursor-pointer transition-colors min-w-[42px] sm:min-w-[58px] max-w-[120px]"
                  >
                    <span className="hidden min-[400px]:inline text-[10px] font-normal text-slate-500 dark:text-slate-300">Lot</span>
                    <span className="font-mono-tabular text-[10.5px] sm:text-[11px] font-medium text-slate-900 dark:text-white truncate">
                      {demoDefaultLot >= 1000
                        ? demoDefaultLot.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                        : demoDefaultLot.toFixed(2)}
                    </span>
                    <ChevronDown className="h-3 w-3 text-slate-400 dark:text-slate-300 shrink-0" />
                  </button>
                  <button
                    type="button"
                    aria-label="Increase lot size"
                    onClick={() => handleStepCornerLot(0.01)}
                    className="h-7 w-5 sm:w-6 flex items-center justify-center text-xs font-medium text-slate-700 dark:text-white hover:bg-slate-200/70 dark:hover:bg-[#334155] cursor-pointer"
                  >
                    +
                  </button>
                </div>

                <button
                  ref={buyBtnRef}
                  type="button"
                  disabled={!marketStatus.isOpen || (livePriceRef.current ?? livePrice) === null || isDepleted}
                  onClick={() => handleQuickDemoOrder('BUY')}
                  title={!marketStatus.isOpen ? marketStatus.reopenMessage : `Buy @ $${syncedPriceStr}`}
                  className="min-w-0 flex-1 sm:flex-initial sm:max-w-[172px] rounded-lg bg-[#059669] hover:brightness-105 disabled:opacity-45 text-white cursor-pointer disabled:cursor-not-allowed active:scale-98 transition-all duration-100 flex items-center justify-center gap-0.5 sm:gap-1 py-1.5 px-1 sm:px-3 text-[10.5px] sm:text-xs font-medium leading-none overflow-hidden"
                >
                  <span className="shrink-0">BUY</span>
                  <span ref={buyPriceSpanRef} className="font-mono-tabular text-[10px] sm:text-[11px] tracking-tight sm:tracking-normal font-normal opacity-95 whitespace-nowrap shrink-0">
                    {syncedPriceStr}
                  </span>
                </button>
              </div>
            );
          })()}

          {!marketStatus.isOpen && (
            <div className="w-full rounded-xl border border-transparent dark:border-[#334155] bg-slate-100 dark:bg-[#1E293B] px-3 py-1.5 text-center text-[11px] font-medium text-slate-600 dark:text-slate-300">
              {marketStatus.reopenMessage}
            </div>
          )}

        <div className="w-full max-w-full rounded-xl border border-slate-200 dark:border-[#334155] bg-white dark:bg-[#0F172A] shadow-[var(--vp-card-shadow)] overflow-hidden">
          <div className="flex flex-nowrap items-center justify-between gap-1 px-1.5 sm:px-2.5 py-1 min-w-0 overflow-x-auto no-scrollbar">
            <div className="flex flex-nowrap items-center gap-1 min-w-0 shrink-0">
              <button
                type="button"
                onClick={() => setTradesStripTab((prev) => (prev === 'open' ? null : 'open'))}
                className={`rounded-md border px-1.5 sm:px-2 py-0.5 text-[10px] sm:text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  tradesStripTab === 'open'
                    ? 'border-transparent bg-slate-900 dark:bg-blue-600 text-white'
                    : 'border-transparent dark:border-[#334155] bg-slate-100 dark:bg-[#1E293B] text-slate-700 dark:text-[#CBD5E1] hover:bg-slate-200/80 dark:hover:bg-[#334155] dark:hover:text-white'
                }`}
              >
                Open ({demoPositions.length})
              </button>
              <button
                type="button"
                onClick={() => setTradesStripTab((prev) => (prev === 'limits' ? null : 'limits'))}
                className={`rounded-md border px-1.5 sm:px-2 py-0.5 text-[10px] sm:text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  tradesStripTab === 'limits'
                    ? 'border-transparent bg-slate-900 dark:bg-blue-600 text-white'
                    : 'border-transparent dark:border-[#334155] bg-slate-100 dark:bg-[#1E293B] text-slate-700 dark:text-[#CBD5E1] hover:bg-slate-200/80 dark:hover:bg-[#334155] dark:hover:text-white'
                }`}
              >
                Limits ({demoPendingOrders.length})
              </button>
              <button
                type="button"
                onClick={() => setTradesStripTab((prev) => (prev === 'history' ? null : 'history'))}
                className={`rounded-md border px-1.5 sm:px-2 py-0.5 text-[10px] sm:text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  tradesStripTab === 'history'
                    ? 'border-transparent bg-slate-900 dark:bg-blue-600 text-white'
                    : 'border-transparent dark:border-[#334155] bg-slate-100 dark:bg-[#1E293B] text-slate-700 dark:text-[#CBD5E1] hover:bg-slate-200/80 dark:hover:bg-[#334155] dark:hover:text-white'
                }`}
              >
                <span className="sm:hidden">Hist</span>
                <span className="hidden sm:inline">History</span> ({demoHistory.length})
              </button>
            </div>

            <div className="flex flex-nowrap items-center gap-1 text-[10px] sm:text-[11px] shrink-0 ml-auto">
              <span
                ref={tradesPnlSpanRef}
                className="font-mono-tabular font-medium whitespace-nowrap rounded-md border border-transparent dark:border-[#334155] bg-slate-50 dark:bg-[#1E293B] px-1.5 py-0.5 shrink-0"
                style={{
                  color:
                    (activePositions.length > 0 ? activeFloatingPnl : totalFloatingPnl) > 0.005
                      ? '#059669'
                      : (activePositions.length > 0 ? activeFloatingPnl : totalFloatingPnl) < -0.005
                        ? '#E11D48'
                        : 'var(--vp-text)',
                }}
              >
                <span className="font-normal text-slate-500 dark:text-slate-300">PnL </span>
                {formatUsd(activePositions.length > 0 ? activeFloatingPnl : totalFloatingPnl, true)}
              </span>
              {onOpenDemoDrawer && (
                <button
                  type="button"
                  onClick={onOpenDemoDrawer}
                  className="rounded-md border border-transparent dark:border-[#334155] bg-slate-100 dark:bg-[#1E293B] hover:bg-slate-200/80 dark:hover:bg-[#334155] px-1.5 sm:px-2 py-0.5 text-[10px] sm:text-[11px] font-medium text-slate-700 dark:text-[#CBD5E1] dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Account
                </button>
              )}
            </div>
          </div>

          {tradesStripTab === 'open' && (
            <div className="max-h-36 overflow-y-auto no-scrollbar border-t border-slate-100 dark:border-[#334155] px-3 py-1.5 divide-y divide-slate-100 dark:divide-[#334155]">
              {demoPositions.length > 0 && (
                <div className="flex items-center justify-end gap-1.5 pb-1.5">
                  <button
                    type="button"
                    onClick={onCloseProfitablePositions}
                    className="rounded-md bg-emerald-50 dark:bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-[#059669] dark:text-emerald-400 cursor-pointer"
                  >
                    Close +
                  </button>
                  <button
                    type="button"
                    onClick={onCloseLosingPositions}
                    className="rounded-md bg-rose-50 dark:bg-rose-500/15 px-2 py-0.5 text-[10px] font-medium text-[#E11D48] dark:text-rose-400 cursor-pointer"
                  >
                    Close -
                  </button>
                  <button
                    type="button"
                    onClick={onCloseAllPositions}
                    className="rounded-md bg-slate-100 dark:bg-[#1E293B] px-2 py-0.5 text-[10px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Close All
                  </button>
                </div>
              )}

              {demoPositions.length === 0 ? (
                <p className="text-xs font-normal text-slate-500 dark:text-slate-400 text-center py-2">
                  No open positions. Tap BUY / SELL or double-tap the chart to place a Limit Order.
                </p>
              ) : (
                demoPositions.map((pos) => {
                  const posSpec = DEMO_SYMBOL_SPECS[pos.symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
                  const mark = pos.symbol === symbol && livePrice ? livePrice : pos.entryPrice;
                  const pnl = calcPositionPnl(pos, mark, simMode);
                  return (
                    <div
                      key={pos.id}
                      className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-mono-tabular py-1.5"
                    >
                      <div className="flex items-center gap-1.5 min-w-0 truncate">
                        <span
                          className="font-medium"
                          style={{ color: pos.side === 'BUY' ? '#059669' : '#E11D48' }}
                        >
                          {pos.side}
                        </span>
                        <span className="font-medium text-slate-900 dark:text-white">{posSpec.shortLabel}</span>
                        <span className="font-normal text-slate-500 dark:text-slate-400">{pos.lots.toFixed(2)}</span>
                        <span className="font-normal text-slate-500 dark:text-slate-400 hidden sm:inline">
                          @{pos.entryPrice.toFixed(posSpec.precision)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0 flex-wrap">
                        <span
                          ref={(el) => {
                            if (el) {
                              openPosPnlRefs.current.set(pos.id, el);
                            } else {
                              openPosPnlRefs.current.delete(pos.id);
                            }
                          }}
                          className="font-medium mr-1"
                          style={{ color: pnl >= 0 ? '#059669' : '#E11D48' }}
                        >
                          {formatUsd(pnl, true)}
                        </span>
                        {pos.lots >= 0.02 && (
                          <>
                            <button
                              type="button"
                              onClick={() => onPartialCloseDemoPosition?.(pos.id, 0.25)}
                              className="rounded-md bg-slate-100 dark:bg-[#1E293B] px-1.5 py-0.5 text-[9.5px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                              25%
                            </button>
                            <button
                              type="button"
                              onClick={() => onPartialCloseDemoPosition?.(pos.id, 0.5)}
                              className="rounded-md bg-slate-100 dark:bg-[#1E293B] px-1.5 py-0.5 text-[9.5px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                              50%
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => onUpdateDemoPositionTpSl?.(pos.id, pos.tp, pos.entryPrice)}
                          title="Move SL to Breakeven"
                          className="rounded-md bg-emerald-50 dark:bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] font-medium text-[#059669] dark:text-emerald-400 cursor-pointer"
                        >
                          BE
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleDemoTrailingStop?.(pos.id)}
                          className={`rounded-md px-1.5 py-0.5 text-[9.5px] font-medium cursor-pointer ${
                            pos.trailingDistance
                              ? 'bg-[#2563EB] text-white'
                              : 'bg-slate-100 dark:bg-[#1E293B] text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          TS
                        </button>
                        <button
                          type="button"
                          onClick={() => onReverseDemoPosition?.(pos.id)}
                          title="Reverse Position"
                          className="rounded-md bg-slate-100 dark:bg-[#1E293B] px-1.5 py-0.5 text-[9.5px] font-medium text-[#2563EB] dark:text-blue-400 cursor-pointer"
                        >
                          Rev
                        </button>
                        <button
                          type="button"
                          onClick={() => onHedgeDemoPosition?.(pos.id)}
                          title="Hedge / Lock Position"
                          className="rounded-md bg-slate-100 dark:bg-[#1E293B] px-1.5 py-0.5 text-[9.5px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                        >
                          Hedge
                        </button>
                        <button
                          type="button"
                          onClick={() => onCloseDemoPosition?.(pos.id)}
                          className="rounded-md bg-rose-50 dark:bg-rose-500/15 px-2 py-0.5 text-[9.5px] font-medium text-[#E11D48] dark:text-rose-400 cursor-pointer"
                        >
                          Close
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {tradesStripTab === 'limits' && (
            <div className="max-h-32 overflow-y-auto no-scrollbar border-t border-[var(--vp-border)] px-2 py-1.5 space-y-1">
              {demoPendingOrders.length === 0 ? (
                <p className="text-[10.5px] font-normal text-[var(--vp-muted)] text-center py-1">
                  No pending limit orders. Double-tap chart or place from AI Analysis.
                </p>
              ) : (
                demoPendingOrders.map((ord) => {
                  const ordSpec = DEMO_SYMBOL_SPECS[ord.symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
                  return (
                    <div
                      key={ord.id}
                      className="flex items-center justify-between gap-2 text-[10px] font-mono-tabular rounded-lg bg-[var(--vp-elevated)] px-2 py-1"
                    >
                      <div className="flex items-center gap-1.5 truncate">
                        <span style={{ color: ord.side === 'BUY' ? '#089981' : '#F23645' }} className="font-medium">
                          {ord.side} LIMIT
                        </span>
                        <span className="font-medium text-[var(--vp-text)]">{ordSpec.shortLabel}</span>
                        <span className="font-normal text-[var(--vp-muted)]">
                          {ord.lots.toFixed(2)} @ {ord.limitPrice.toFixed(ordSpec.precision)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onCancelLimitOrder?.(ord.id)}
                        className="rounded border border-[var(--vp-border)] bg-[var(--vp-surface)] px-1.5 py-0.5 text-[9px] font-medium text-[#F23645] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {tradesStripTab === 'history' && (
            <div className="max-h-32 overflow-y-auto no-scrollbar border-t border-[var(--vp-border)] px-2 py-1.5 space-y-1">
              {demoHistory.length === 0 ? (
                <p className="text-[10.5px] font-normal text-[var(--vp-muted)] text-center py-1">
                  No closed trades yet. Past PnL and AI reviews appear here.
                </p>
              ) : (
                demoHistory.slice(0, 20).map((tr) => {
                  const trSpec = DEMO_SYMBOL_SPECS[tr.symbol] ?? DEMO_SYMBOL_SPECS.XAUUSD;
                  return (
                    <div
                      key={tr.id}
                      title={tr.aiReview}
                      className="flex items-center justify-between gap-2 text-[10px] font-mono-tabular rounded-lg bg-[var(--vp-elevated)] px-2 py-1"
                    >
                      <div className="flex items-center gap-1.5 min-w-0 truncate">
                        <span
                          className="font-medium"
                          style={{ color: tr.side === 'BUY' ? '#089981' : '#F23645' }}
                        >
                          {tr.side}
                        </span>
                        <span className="font-medium text-[var(--vp-text)]">{trSpec.shortLabel}</span>
                        <span className="font-normal text-[var(--vp-muted)]">{tr.lots.toFixed(2)}</span>
                        <span className="font-normal text-[var(--vp-muted)] truncate">
                          {tr.entryPrice.toFixed(trSpec.precision)}→{tr.closePrice.toFixed(trSpec.precision)}
                        </span>
                        {tr.emotionTag && (
                          <span className="rounded bg-[var(--vp-surface)] px-1 py-0.2 text-[8.5px] font-normal text-[var(--vp-muted)]">
                            {tr.emotionTag}
                          </span>
                        )}
                      </div>
                      <span
                        className="font-medium shrink-0"
                        style={{ color: tr.pnl >= 0 ? '#089981' : '#F23645' }}
                      >
                        {formatUsd(tr.pnl, true)}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 text-center text-[9px] min-[400px]:text-[9.5px] font-normal leading-none text-[var(--vp-muted)] px-1">
          <span>Simulated Demo Only — Educational Purpose, Not Financial Advice.</span>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('tredaura-open-privacy'))}
            className="font-medium text-[#0284C7] hover:underline cursor-pointer"
          >
            Privacy Policy
          </button>
          <span className="text-[var(--vp-border)]">•</span>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('tredaura-open-terms'))}
            className="font-medium text-[#0284C7] hover:underline cursor-pointer"
          >
            Terms &amp; Conditions
          </button>
        </div>
        </div>
      )}
      </div>

      {/* 1-Tap Share Setup Viral Modal (WhatsApp / Telegram / Copy) */}
      {shareModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Share TREDAURA Trade Setup"
          className="fixed inset-0 z-[140] flex items-center justify-center bg-black/45 backdrop-blur-[1px] p-4"
          onClick={() => setShareModalOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-[var(--vp-border)] bg-[var(--vp-surface)] p-4 shadow-2xl space-y-3 text-[var(--vp-text)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Share2 className="h-4 w-4 text-[#089981]" />
                <h3 className="text-sm font-medium">Share AI Trade Setup</h3>
              </div>
              <button
                type="button"
                onClick={() => setShareModalOpen(false)}
                aria-label="Close share dialog"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--vp-border)] bg-[var(--vp-elevated)] hover:opacity-85 text-[var(--vp-muted)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <pre className="whitespace-pre-wrap rounded-xl border border-[var(--vp-border)] bg-[var(--vp-elevated)] p-3 font-mono-tabular text-[11px] leading-relaxed text-[var(--vp-text)] select-all">
              {shareSignalText}
            </pre>

            <div className="grid grid-cols-2 gap-2">
              <a
                href={`https://wa.me/?text=${encodeURIComponent(shareSignalText)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#089981] hover:brightness-110 px-3 py-1.5 text-xs font-medium text-[#FFFFFF] no-underline transition-all"
              >
                <ArrowUpRight className="h-3.5 w-3.5" />
                <span>WhatsApp</span>
              </a>
              <a
                href={`https://t.me/share/url?url=${encodeURIComponent(
                  typeof window !== 'undefined' ? window.location.origin : 'https://tredaura.app'
                )}&text=${encodeURIComponent(shareSignalText)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0284C7] hover:brightness-110 px-3 py-1.5 text-xs font-medium text-[#FFFFFF] no-underline transition-all"
              >
                <ArrowUpRight className="h-3.5 w-3.5" />
                <span>Telegram</span>
              </a>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyShareSetup}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--vp-border)] bg-[var(--vp-elevated)] hover:opacity-90 px-3 py-1.5 text-xs font-medium text-[var(--vp-text)] cursor-pointer"
              >
                {shareCopied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#089981]" />
                    <span className="text-[#089981]">Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-[var(--vp-muted)]" />
                    <span>Copy Setup</span>
                  </>
                )}
              </button>
              {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                <button
                  type="button"
                  onClick={handleNativeShareSetup}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--vp-primary)] hover:brightness-110 px-3 py-1.5 text-xs font-medium text-[var(--vp-primary-fg)] cursor-pointer"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>More</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <MarketSelectorModal
        open={marketPickerOpen}
        selectedSymbol={symbol}
        assets={SYMBOL_OPTIONS}
        livePrices={mergedMarketLivePrices}
        marketAssets={marketAssets}
        onSelect={(nextSym) => {
          setSymbol(nextSym);
          const found = SYMBOL_OPTIONS.find((opt) => opt.value === nextSym);
          if (found) onSelectTvSymbol?.(found.tvSymbol);
        }}
        onClose={() => setMarketPickerOpen(false)}
      />

      <LotSizePopup
        open={lotPopupOpen}
        value={demoDefaultLot}
        onSelectLot={(nextLot) => {
          onChangeDemoDefaultLot?.(nextLot);
          setCustomLotInput(nextLot.toFixed(2));
        }}
        onClose={() => setLotPopupOpen(false)}
      />

      <ChartSettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        themeMode={themeMode}
        onChangeThemeMode={(mode) => onChangeThemeMode?.(mode)}
        overlays={{
          showSupportResistance: autoDrawConfig.enabled && autoDrawConfig.categories.sr,
          onToggleSupportResistance: () => toggleAutoDrawCategory('sr'),
          showPatterns: autoDrawConfig.enabled && autoDrawConfig.categories.patterns,
          onTogglePatterns: () => toggleAutoDrawCategory('patterns'),
          showSwingLabels,
          onToggleSwingLabels: () => setShowSwingLabels((v) => !v),
          showBosChoch:
            autoDrawConfig.enabled &&
            (autoDrawConfig.categories.structure ||
              autoDrawConfig.categories.order_blocks ||
              autoDrawConfig.categories.fvg),
          onToggleBosChoch: () => {
            const next = !(
              autoDrawConfig.enabled &&
              (autoDrawConfig.categories.structure ||
                autoDrawConfig.categories.order_blocks ||
                autoDrawConfig.categories.fvg)
            );
            toggleAutoDrawCategories(['structure', 'order_blocks', 'fvg'], next);
          },
          showEma20,
          onToggleEma20: () => setShowEma20((v) => !v),
          showEma50,
          onToggleEma50: () => setShowEma50((v) => !v),
          showEma200,
          onToggleEma200: () => setShowEma200((v) => !v),
          showBollinger,
          onToggleBollinger: () => setShowBollinger((v) => !v),
          showRsi,
          onToggleRsi: () => setShowRsi((v) => !v),
          showVolumeProfile,
          onToggleVolumeProfile: () => setShowVolumeProfile((v) => !v),
          showKeyLevels,
          onToggleKeyLevels: () => setShowKeyLevels((v) => !v),
          showLiquidityPools: autoDrawConfig.enabled && autoDrawConfig.categories.liquidity,
          onToggleLiquidityPools: () => toggleAutoDrawCategory('liquidity'),
          showFibWaves: autoDrawConfig.enabled && autoDrawConfig.categories.fib,
          onToggleFibWaves: () => toggleAutoDrawCategory('fib'),
          showGhostCandles,
          onToggleGhostCandles: () => setShowGhostCandles((v) => !v),
          showSupertrend,
          onToggleSupertrend: () => setShowSupertrend((v) => !v),
          showIchimoku,
          onToggleIchimoku: () => setShowIchimoku((v) => !v),
          showVwapBands,
          onToggleVwapBands: () => setShowVwapBands((v) => !v),
          showMacdStochRsi,
          onToggleMacdStochRsi: () => setShowMacdStochRsi((v) => !v),
          showKillzones,
          onToggleKillzones: () => setShowKillzones((v) => !v),
          showLuxAlgo,
          onToggleLuxAlgo: () => setShowLuxAlgo((v) => !v),
          showMarketCipher,
          onToggleMarketCipher: () => setShowMarketCipher((v) => !v),
          showCvdFootprint,
          onToggleCvdFootprint: () => setShowCvdFootprint((v) => !v),
          showBiasOverlay,
          onToggleBiasOverlay: () => setShowBiasOverlay((v) => !v),
          showLiquidityMagnet,
          onToggleLiquidityMagnet: () => setShowLiquidityMagnet((v) => !v),
          showHtfZones,
          onToggleHtfZones: () => setShowHtfZones((v) => !v),
          showOrbExhaustion,
          onToggleOrbExhaustion: () => setShowOrbExhaustion((v) => !v),
          showGrid,
          onToggleGrid: () => setShowGrid((v) => !v),
        }}
      />
    </section>
  );
};

export const ProSmcTerminal = memo(ProSmcTerminalInner);

interface HeaderCountdownChipProps {
  syncRef?: React.MutableRefObject<(() => void) | null>;
  symbol: SmcSymbol;
  timeframe: SmcTimeframe;
  latestBarTime?: number;
  latestBarRef?: React.MutableRefObject<TerminalCandle | null>;
  currentTfLabel: string;
  isBullTick: boolean;
  isBullTickRef?: React.MutableRefObject<boolean>;
}

const HeaderCountdownChip: React.FC<HeaderCountdownChipProps> = memo(
  ({ syncRef, symbol, timeframe, latestBarTime, latestBarRef, currentTfLabel, isBullTick, isBullTickRef }) => {
    const chipRef = useRef<HTMLSpanElement | null>(null);
    const textSpanRef = useRef<HTMLSpanElement | null>(null);
    const propsRef = useRef({ symbol, timeframe, latestBarTime, isBullTick });
    propsRef.current = { symbol, timeframe, latestBarTime, isBullTick };

    const syncDom = useCallback(() => {
      const chip = chipRef.current;
      const textEl = textSpanRef.current;
      if (!chip || !textEl) return;
      const sym = propsRef.current.symbol;
      const lbt = latestBarRef?.current?.time ?? propsRef.current.latestBarTime;
      const bull = isBullTickRef?.current ?? propsRef.current.isBullTick;
      const isOpen = isMarketOpenForSymbol(sym);
      const next = formatCandleCountdown(propsRef.current.timeframe, lbt, Date.now(), sym);
      if (textEl.textContent !== next) textEl.textContent = next;
      const borderClr = !isOpen
        ? 'var(--vp-border)'
        : bull
          ? 'rgba(8, 153, 129, 0.35)'
          : 'rgba(242, 54, 69, 0.35)';
      const bgClr = !isOpen
        ? 'var(--vp-elevated)'
        : bull
          ? 'rgba(8, 153, 129, 0.10)'
          : 'rgba(242, 54, 69, 0.10)';
      const fgClr = !isOpen ? 'var(--vp-muted)' : bull ? 'var(--vp-bull)' : 'var(--vp-bear)';
      if (chip.style.borderColor !== borderClr) chip.style.borderColor = borderClr;
      if (chip.style.backgroundColor !== bgClr) chip.style.backgroundColor = bgClr;
      if (chip.style.color !== fgClr) chip.style.color = fgClr;
    }, [latestBarRef, isBullTickRef]);

    useEffect(() => {
      if (syncRef) {
        syncRef.current = syncDom;
      }
      syncDom();
      const timer = window.setInterval(syncDom, 1000);
      return () => {
        window.clearInterval(timer);
        if (syncRef && syncRef.current === syncDom) {
          syncRef.current = null;
        }
      };
    }, [syncRef, syncDom, symbol, timeframe, latestBarTime]);

    const initialOpen = isMarketOpenForSymbol(symbol);
    return (
      <span
        ref={chipRef}
        aria-label="Candle closing countdown"
        title={initialOpen ? `Time remaining until current ${currentTfLabel} candle closes` : 'Market Closed — Countdown frozen'}
        className="inline-flex items-center gap-1 rounded-lg border px-1.5 py-0.5 min-h-[26px] font-mono-tabular text-[10.5px] font-medium tracking-tight whitespace-nowrap shrink-0"
        style={{
          borderColor: !initialOpen
            ? 'var(--vp-border)'
            : isBullTick
              ? 'rgba(8, 153, 129, 0.35)'
              : 'rgba(242, 54, 69, 0.35)',
          backgroundColor: !initialOpen
            ? 'var(--vp-elevated)'
            : isBullTick
              ? 'rgba(8, 153, 129, 0.10)'
              : 'rgba(242, 54, 69, 0.10)',
          color: !initialOpen ? 'var(--vp-muted)' : isBullTick ? 'var(--vp-bull)' : 'var(--vp-bear)',
        }}
      >
        <span ref={textSpanRef}>{formatCandleCountdown(timeframe, latestBarTime, Date.now(), symbol)}</span>
      </span>
    );
  }
);

interface PriceAxisCountdownTagProps {
  syncRef?: React.MutableRefObject<(() => void) | null>;
  chart: IChartApi | null;
  candleSeries: ISeriesApi<'Candlestick', Time> | null;
  symbol: SmcSymbol;
  simMode?: BrokerSimMode;
  livePrice: number | null;
  livePriceRef?: React.MutableRefObject<number | null>;
  precision: number;
  isBullTick: boolean;
  isBullTickRef?: React.MutableRefObject<boolean>;
  timeframe: SmcTimeframe;
  latestBarTime?: number;
}

const PriceAxisCountdownTag: React.FC<PriceAxisCountdownTagProps> = memo(
  ({
    syncRef,
    chart,
    candleSeries,
    symbol,
    simMode = 'real',
    livePrice,
    livePriceRef,
    precision,
    isBullTick,
    isBullTickRef,
    timeframe,
    latestBarTime,
  }) => {
    const elRef = useRef<HTMLDivElement | null>(null);
    const priceSpanRef = useRef<HTMLSpanElement | null>(null);
    const timerSpanRef = useRef<HTMLSpanElement | null>(null);
    const propsRef = useRef({
      chart,
      candleSeries,
      symbol,
      simMode,
      livePrice,
      precision,
      isBullTick,
      timeframe,
      latestBarTime,
    });
    propsRef.current = {
      chart,
      candleSeries,
      symbol,
      simMode,
      livePrice,
      precision,
      isBullTick,
      timeframe,
      latestBarTime,
    };

    const syncDom = useCallback(() => {
      const el = elRef.current;
      const priceEl = priceSpanRef.current;
      const timerEl = timerSpanRef.current;
      if (!el || !priceEl || !timerEl) return;
      const {
        chart: c,
        candleSeries: s,
        precision: prec,
        timeframe: tf,
        latestBarTime: lbt,
      } = propsRef.current;
      const lp = livePriceRef?.current ?? propsRef.current.livePrice;
      const bull = isBullTickRef?.current ?? propsRef.current.isBullTick;

      const hideAll = () => {
        if (el.style.display !== 'none') el.style.display = 'none';
      };

      if (!c || !s || lp === null || !Number.isFinite(lp)) {
        hideAll();
        return;
      }

      const pane = c.paneSize(0);
      if (!pane || pane.width <= 0 || pane.height <= 0) {
        hideAll();
        return;
      }

      const scaleWidth = c.priceScale('right').width();
      if (!scaleWidth || scaleWidth < 24) {
        hideAll();
        return;
      }

      const rawY = s.priceToCoordinate(lp);
      if (rawY === null || !Number.isFinite(Number(rawY))) {
        hideAll();
        return;
      }

      const liveY = Number(rawY);
      const badgeH = 30;
      let top = liveY - badgeH / 2;
      if (top + badgeH > pane.height - 2) {
        top = pane.height - badgeH - 2;
      } else if (top < 2) {
        top = 2;
      }

      const left = Math.floor(pane.width) + 2;
      const maxAxisBadgeW = Math.max(40, Math.floor(scaleWidth) - 3);
      const width = Math.min(maxAxisBadgeW, Math.max(46, Math.floor(scaleWidth) - 4));
      const nextTransform = `translate3d(${left}px, ${top.toFixed(2)}px, 0)`;
      const nextPriceText = lp.toFixed(prec);
      const nextTimerText = formatCandleCountdown(tf, lbt, Date.now(), propsRef.current.symbol);

      if (el.style.display !== 'flex') el.style.display = 'flex';
      if (el.style.transform !== nextTransform) el.style.transform = nextTransform;
      const wStr = `${width}px`;
      if (el.style.width !== wStr) el.style.width = wStr;
      if (priceEl.textContent !== nextPriceText) priceEl.textContent = nextPriceText;
      if (timerEl.textContent !== nextTimerText) timerEl.textContent = nextTimerText;
    }, [livePriceRef, isBullTickRef]);

    useEffect(() => {
      if (syncRef) {
        syncRef.current = syncDom;
      }
      syncDom();
      const timer = window.setInterval(() => {
        const timerEl = timerSpanRef.current;
        if (!timerEl) return;
        const next = formatCandleCountdown(
          propsRef.current.timeframe,
          propsRef.current.latestBarTime,
          Date.now(),
          propsRef.current.symbol
        );
        if (timerEl.textContent !== next) timerEl.textContent = next;
      }, 1000);

      return () => {
        window.clearInterval(timer);
        if (syncRef && syncRef.current === syncDom) {
          syncRef.current = null;
        }
      };
    }, [syncRef, syncDom, chart, candleSeries, symbol, simMode, precision, timeframe, latestBarTime]);

    return (
      <>
        <div
          ref={elRef}
          aria-label="Live price and candle closing countdown"
          style={{ boxShadow: '0 0 0 2px var(--vp-canvas), 0 2px 6px rgba(0,0,0,0.22)' }}
          className="pointer-events-none absolute top-0 left-0 z-[30] hidden h-[30px] flex-col items-center justify-center rounded-[4px] border border-white/25 bg-[#0F172A] px-1 py-0.5 font-mono-tabular leading-none text-[#FFFFFF] dark:border-slate-300 dark:bg-[#FFFFFF] dark:text-[#0F172A] will-change-transform"
        >
          <span ref={priceSpanRef} className="text-[10px] font-medium tracking-tight leading-none" />
          <span ref={timerSpanRef} className="mt-[2px] text-[8.5px] font-medium opacity-95 leading-none" />
        </div>
      </>
    );
  }
);

interface TradeLinesOverlayProps {
  syncRef: React.MutableRefObject<(() => void) | null>;
  pnlSyncRef?: React.MutableRefObject<(() => void) | null>;
  chart: IChartApi | null;
  candleSeries: ISeriesApi<'Candlestick', Time> | null;
  positions: DemoPosition[];
  livePrice: number | null;
  livePriceRef?: React.MutableRefObject<number | null>;
  simMode?: BrokerSimMode;
  precision: number;
  minMove: number;
  dragPreview: { positionId: string; kind: 'tp' | 'sl'; price: number } | null;
  axisBadgeYsRef?: React.MutableRefObject<number[]>;
  onAxisLayoutSync?: () => void;
  onDragPreviewChange: (val: { positionId: string; kind: 'tp' | 'sl'; price: number } | null) => void;
  onUpdateTpSl?: (positionId: string, tp: number | undefined, sl: number | undefined) => void;
  onClosePosition?: (positionId: string) => void;
}

interface AxisPriceBadgeItem {
  key: string;
  positionId: string;
  kind: 'entry' | 'tp' | 'sl';
  price: number;
  rawY: number;
  y: number;
  bg: string;
  label: string;
}

interface PlotHandleItem {
  key: string;
  positionId: string;
  kind: 'entry' | 'tp' | 'sl';
  rawY: number;
  y: number;
  lineY: number;
  offsetX: number;
  price: number;
  pnl: number;
  side: 'BUY' | 'SELL';
  lots: number;
}

const TradeLinesOverlay: React.FC<TradeLinesOverlayProps> = memo(
  ({
    syncRef,
    pnlSyncRef,
    chart,
    candleSeries,
    positions,
    livePrice,
    livePriceRef,
    simMode = 'real',
    precision,
    minMove,
    dragPreview,
    axisBadgeYsRef,
    onAxisLayoutSync,
    onDragPreviewChange,
    onUpdateTpSl,
    onClosePosition,
  }) => {
    const rootRef = useRef<HTMLDivElement | null>(null);
    const entryAxisBadgeRefs = useRef<Map<string, HTMLDivElement>>(new Map());
    const entryPillBoxRefs = useRef<Map<string, HTMLDivElement>>(new Map());
    const entryPillPnlRefs = useRef<Map<string, HTMLSpanElement>>(new Map());
    const [layoutState, setLayoutState] = useState<{
      paneWidth: number;
      paneHeight: number;
      scaleWidth: number;
      axisBadges: AxisPriceBadgeItem[];
      plotHandles: PlotHandleItem[];
    }>({
      paneWidth: 0,
      paneHeight: 0,
      scaleWidth: 64,
      axisBadges: [],
      plotHandles: [],
    });

    const propsRef = useRef({
      chart,
      candleSeries,
      positions,
      livePrice,
      simMode,
      precision,
      dragPreview,
      onAxisLayoutSync,
    });
    propsRef.current = {
      chart,
      candleSeries,
      positions,
      livePrice,
      simMode,
      precision,
      dragPreview,
      onAxisLayoutSync,
    };

    const syncPnlDomOnly = useCallback(() => {
      const { positions: posList, simMode: sm, livePrice: propLp } = propsRef.current;
      const lp = livePriceRef?.current ?? propLp;
      if (lp === null || !Number.isFinite(lp) || posList.length === 0) return;
      for (const pos of posList.slice(0, 6)) {
        const pnl = calcPositionPnl(pos, lp, sm);
        const axisEl = entryAxisBadgeRefs.current.get(pos.id);
        if (axisEl) {
          const axisBg = pos.side === 'BUY' ? '#10B981' : '#EF4444';
          if (axisEl.style.backgroundColor !== axisBg) axisEl.style.backgroundColor = axisBg;
        }
        const sideClr = pos.side === 'BUY' ? '#10B981' : '#EF4444';
        const pnlClr = pnl >= 0 ? '#10B981' : '#EF4444';
        const boxEl = entryPillBoxRefs.current.get(pos.id);
        if (boxEl && boxEl.style.borderColor !== sideClr) {
          boxEl.style.borderColor = sideClr;
        }
        const pnlEl = entryPillPnlRefs.current.get(pos.id);
        if (pnlEl) {
          const pnlTxt = formatUsd(pnl, true);
          if (pnlEl.textContent !== pnlTxt) pnlEl.textContent = pnlTxt;
          if (pnlEl.style.color !== pnlClr) pnlEl.style.color = pnlClr;
        }
      }
    }, [livePriceRef]);

    const recomputeLayout = useCallback(() => {
      const {
        chart: c,
        candleSeries: s,
        positions: posList,
        livePrice: propLp,
        simMode: sm,
        precision: prec,
        dragPreview: preview,
        onAxisLayoutSync: syncAxisLayout,
      } = propsRef.current;
      const lp = livePriceRef?.current ?? propLp;

      if (!c || !s || posList.length === 0) {
        if (axisBadgeYsRef && axisBadgeYsRef.current.length > 0) {
          axisBadgeYsRef.current = [];
          syncAxisLayout?.();
        }
        setLayoutState((prev) =>
          prev.axisBadges.length === 0 && prev.plotHandles.length === 0
            ? prev
            : { paneWidth: 0, paneHeight: 0, scaleWidth: 64, axisBadges: [], plotHandles: [] }
        );
        return;
      }

      const pane = c.paneSize(0);
      const scaleWidth = c.priceScale('right').width();
      if (!pane || pane.width <= 0 || pane.height <= 0 || scaleWidth < 20) return;

      const rawAxisBadges: AxisPriceBadgeItem[] = [];
      const entryPlotHandles: PlotHandleItem[] = [];
      const targetPlotHandles: PlotHandleItem[] = [];
      const mark = lp ?? posList[0].entryPrice;

      for (const pos of posList.slice(0, 6)) {
        const entryYRaw = s.priceToCoordinate(pos.entryPrice);
        const pnl = calcPositionPnl(pos, mark, sm);
        if (entryYRaw !== null && Number.isFinite(Number(entryYRaw))) {
          const rawY = Number(entryYRaw);
          if (rawY >= -16 && rawY <= pane.height + 16) {
            rawAxisBadges.push({
              key: `entry-${pos.id}`,
              positionId: pos.id,
              kind: 'entry',
              price: pos.entryPrice,
              rawY,
              y: rawY,
              bg: pos.side === 'BUY' ? '#10B981' : '#EF4444',
              label: pos.entryPrice.toFixed(prec),
            });
            const clampedEntryY = Math.max(8, Math.min(pane.height - 9, rawY));
            entryPlotHandles.push({
              key: `pill-entry-${pos.id}`,
              positionId: pos.id,
              kind: 'entry',
              rawY: clampedEntryY,
              y: clampedEntryY,
              lineY: rawY,
              offsetX: 4,
              price: pos.entryPrice,
              pnl,
              side: pos.side,
              lots: pos.lots,
            });
          }
        }

        const activeTp =
          preview && preview.positionId === pos.id && preview.kind === 'tp' ? preview.price : pos.tp;
        if (activeTp !== undefined && Number.isFinite(activeTp)) {
          const tpYRaw = s.priceToCoordinate(activeTp);
          if (tpYRaw !== null && Number.isFinite(Number(tpYRaw))) {
            const rawY = Number(tpYRaw);
            const clampedY = Math.max(8, Math.min(pane.height - 9, rawY));
            if (rawY >= -16 && rawY <= pane.height + 16) {
              rawAxisBadges.push({
                key: `tp-${pos.id}`,
                positionId: pos.id,
                kind: 'tp',
                price: activeTp,
                rawY,
                y: clampedY,
                bg: '#10B981',
                label: activeTp.toFixed(prec),
              });
              targetPlotHandles.push({
                key: `pill-tp-${pos.id}`,
                positionId: pos.id,
                kind: 'tp',
                rawY: clampedY,
                y: clampedY,
                lineY: rawY,
                offsetX: 0,
                price: activeTp,
                pnl: calcPositionPnl(pos, activeTp, sm),
                side: pos.side,
                lots: pos.lots,
              });
            }
          }
        }

        const activeSl =
          preview && preview.positionId === pos.id && preview.kind === 'sl' ? preview.price : pos.sl;
        if (activeSl !== undefined && Number.isFinite(activeSl)) {
          const slYRaw = s.priceToCoordinate(activeSl);
          if (slYRaw !== null && Number.isFinite(Number(slYRaw))) {
            const rawY = Number(slYRaw);
            const clampedY = Math.max(8, Math.min(pane.height - 9, rawY));
            if (rawY >= -16 && rawY <= pane.height + 16) {
              rawAxisBadges.push({
                key: `sl-${pos.id}`,
                positionId: pos.id,
                kind: 'sl',
                price: activeSl,
                rawY,
                y: clampedY,
                bg: '#EF4444',
                label: activeSl.toFixed(prec),
              });
              targetPlotHandles.push({
                key: `pill-sl-${pos.id}`,
                positionId: pos.id,
                kind: 'sl',
                rawY: clampedY,
                y: clampedY,
                lineY: rawY,
                offsetX: 0,
                price: activeSl,
                pnl: calcPositionPnl(pos, activeSl, sm),
                side: pos.side,
                lots: pos.lots,
              });
            }
          }
        }
      }

      // 2D collision-free offset for multiple open order badges (horizontal first, then clean vertical step)
      entryPlotHandles.sort((a, b) => a.rawY - b.rawY);
      const placedEntryTags: Array<{ y: number; left: number; right: number }> = [];
      const minPillY = 10;
      const maxPillY = Math.max(minPillY, pane.height - 10);
      const verticalOffsets = [0, -19, 19, -38, 38, -57, 57, -76, 76, -95, 95];

      for (const h of entryPlotHandles) {
        const pnlTextLen = formatUsd(h.pnl, true).length;
        const lotTextLen = h.lots.toFixed(2).length;
        const estWidth = Math.max(96, 32 + (h.side.length + lotTextLen + pnlTextLen) * 5.4);
        const maxRight = Math.max(estWidth + 8, pane.width - 12);
        let placedY = Math.max(minPillY, Math.min(maxPillY, h.rawY));
        let placedLeft = 4;
        let foundSlot = false;

        for (const dy of verticalOffsets) {
          const candY = Math.max(minPillY, Math.min(maxPillY, h.rawY + dy));
          let candLeft = 4;
          let guard = 0;
          while (guard < 16) {
            guard += 1;
            const conflict = placedEntryTags.find(
              (p) => Math.abs(p.y - candY) < 18 && candLeft < p.right + 6 && candLeft + estWidth > p.left - 6
            );
            if (!conflict) {
              placedY = candY;
              placedLeft = candLeft;
              foundSlot = true;
              break;
            }
            const nextLeft = conflict.right + 6;
            if (nextLeft + estWidth <= maxRight) {
              candLeft = nextLeft;
            } else {
              break;
            }
          }
          if (foundSlot) break;
        }

        if (!foundSlot) {
          placedY = Math.max(minPillY, Math.min(maxPillY, h.rawY + placedEntryTags.length * 18));
          placedLeft = 4;
        }
        h.y = placedY;
        h.offsetX = placedLeft;
        placedEntryTags.push({ y: placedY, left: placedLeft, right: placedLeft + estWidth });
      }

      // 2D collision-free offset for right-edge TP/SL tags so labels never stack
      targetPlotHandles.sort((a, b) => a.rawY - b.rawY);
      const placedTargetTags: Array<{ y: number; rightOffset: number; width: number }> = [];
      for (const h of targetPlotHandles) {
        const pnlTextLen = formatUsd(h.pnl, true).length;
        const estWidth = Math.max(70, 30 + (2 + pnlTextLen) * 5.4);
        const maxRightOffset = Math.max(0, pane.width - estWidth - 20);
        let placedY = Math.max(minPillY, Math.min(maxPillY, h.rawY));
        let placedRightOffset = 0;
        let foundSlot = false;

        for (const dy of verticalOffsets) {
          const candY = Math.max(minPillY, Math.min(maxPillY, h.rawY + dy));
          let candRightOffset = 0;
          let guard = 0;
          while (guard < 14) {
            guard += 1;
            const targetConflict = placedTargetTags.find(
              (p) =>
                Math.abs(p.y - candY) < 18 &&
                candRightOffset < p.rightOffset + p.width + 6 &&
                candRightOffset + estWidth > p.rightOffset - 6
            );
            const candLeftAbs = pane.width - candRightOffset - estWidth;
            const entryConflict = placedEntryTags.find(
              (p) =>
                Math.abs(p.y - candY) < 18 &&
                candLeftAbs < p.right + 6 &&
                candLeftAbs + estWidth > p.left - 6
            );
            if (!targetConflict && !entryConflict) {
              placedY = candY;
              placedRightOffset = candRightOffset;
              foundSlot = true;
              break;
            }
            const nextRightOffset = targetConflict
              ? targetConflict.rightOffset + targetConflict.width + 6
              : entryConflict
                ? Math.max(candRightOffset + 24, pane.width - entryConflict.left + 6)
                : candRightOffset + 24;
            if (nextRightOffset <= maxRightOffset) {
              candRightOffset = nextRightOffset;
            } else {
              break;
            }
          }
          if (foundSlot) break;
        }

        h.y = placedY;
        h.offsetX = placedRightOffset;
        placedTargetTags.push({ y: placedY, rightOffset: placedRightOffset, width: estWidth });
      }

      // Deduplicate/prevent overlap on right price axis (keeping only 1 live price badge + clean trade badges)
      const MIN_GAP = 22;
      const minTop = 10;
      const maxTop = Math.max(minTop + MIN_GAP, pane.height - 12);

      let reservedMin = -9999;
      let reservedMax = -9999;
      if (lp !== null && Number.isFinite(lp)) {
        const liveYRaw = s.priceToCoordinate(lp);
        if (liveYRaw !== null && Number.isFinite(Number(liveYRaw))) {
          const ly = Number(liveYRaw);
          reservedMin = ly - 22;
          reservedMax = ly + 22;
        }
      }

      rawAxisBadges.sort((a, b) => a.rawY - b.rawY);
      const filteredAxisBadges: AxisPriceBadgeItem[] = [];
      for (const b of rawAxisBadges) {
        const duplicateSamePrice = filteredAxisBadges.some(
          (prev) => prev.kind === b.kind && Math.abs(prev.rawY - b.rawY) < 4
        );
        if (!duplicateSamePrice) filteredAxisBadges.push(b);
      }

      const placedYs: number[] = [];
      for (let i = 0; i < filteredAxisBadges.length; i++) {
        let y = Math.max(minTop, Math.min(maxTop, filteredAxisBadges[i].rawY));
        if (i > 0) {
          y = Math.max(y, placedYs[i - 1] + MIN_GAP);
        }
        if (y > reservedMin && y < reservedMax) {
          const above = reservedMin - 2;
          const below = reservedMax + 2;
          const canGoAbove =
            above >= minTop && (i === 0 || above >= placedYs[i - 1] + MIN_GAP);
          y = canGoAbove ? above : below;
        }
        placedYs.push(y);
      }

      if (placedYs.length > 0 && placedYs[placedYs.length - 1] > maxTop) {
        placedYs[placedYs.length - 1] = maxTop;
        for (let i = placedYs.length - 2; i >= 0; i--) {
          let candidate = Math.min(placedYs[i], placedYs[i + 1] - MIN_GAP);
          if (candidate > reservedMin && candidate < reservedMax) {
            const above = reservedMin - 2;
            if (above >= minTop) {
              candidate = above;
            }
          }
          placedYs[i] = candidate;
        }
      }

      const resolvedAxisBadges = filteredAxisBadges.map((b, idx) => ({
        ...b,
        y: Math.max(minTop, Math.min(maxTop, placedYs[idx] ?? b.y)),
      }));

      if (axisBadgeYsRef) {
        const nextBadgeYs = resolvedAxisBadges.map((b) => b.y);
        const prevYs = axisBadgeYsRef.current;
        const changed =
          prevYs.length !== nextBadgeYs.length ||
          nextBadgeYs.some((y, idx) => Math.abs(y - (prevYs[idx] ?? -9999)) >= 2);
        axisBadgeYsRef.current = nextBadgeYs;
        if (changed) {
          syncAxisLayout?.();
        }
      }

      setLayoutState({
        paneWidth: Math.floor(pane.width),
        paneHeight: Math.floor(pane.height),
        scaleWidth: Math.floor(scaleWidth),
        axisBadges: resolvedAxisBadges,
        plotHandles: [...entryPlotHandles, ...targetPlotHandles],
      });
    }, [livePriceRef, axisBadgeYsRef]);

    useEffect(() => {
      syncRef.current = recomputeLayout;
      recomputeLayout();
      return () => {
        if (syncRef.current === recomputeLayout) {
          syncRef.current = null;
        }
      };
    }, [syncRef, recomputeLayout, chart, candleSeries, positions, simMode, precision, dragPreview]);

    useEffect(() => {
      if (pnlSyncRef) {
        pnlSyncRef.current = syncPnlDomOnly;
      }
      syncPnlDomOnly();
      return () => {
        if (pnlSyncRef && pnlSyncRef.current === syncPnlDomOnly) {
          pnlSyncRef.current = null;
        }
      };
    }, [pnlSyncRef, syncPnlDomOnly, positions, simMode]);

    const getDefaultLevelPrice = useCallback(
      (pos: DemoPosition, kind: 'tp' | 'sl'): number => {
        const step = Math.max(minMove * 25, pos.entryPrice * 0.0022);
        if (kind === 'tp') {
          return pos.side === 'BUY'
            ? Number((pos.entryPrice + step * 1.5).toFixed(precision))
            : Number(Math.max(minMove, pos.entryPrice - step * 1.5).toFixed(precision));
        }
        return pos.side === 'BUY'
          ? Number(Math.max(minMove, pos.entryPrice - step).toFixed(precision))
          : Number((pos.entryPrice + step).toFixed(precision));
      },
      [minMove, precision]
    );

    const isDraggingRef = useRef(false);
    const [editingLevel, setEditingLevel] = useState<{
      positionId: string;
      kind: 'tp' | 'sl';
      value: string;
    } | null>(null);

    const beginDragTpSl = useCallback(
      (
        startClientY: number,
        pos: DemoPosition,
        kind: 'tp' | 'sl',
        pointerId?: number,
        targetEl?: HTMLElement,
        openManualOnTap = false
      ) => {
        if (isDraggingRef.current) return;
        const series = propsRef.current.candleSeries;
        const wrap = rootRef.current;
        if (!series || !wrap) return;
        isDraggingRef.current = true;

        if (pointerId !== undefined && targetEl) {
          try {
            targetEl.setPointerCapture(pointerId);
          } catch {
            // ignore
          }
        }

        const calcPriceFromClientY = (clientY: number): number | null => {
          const rect = wrap.getBoundingClientRect();
          const localY = Math.max(6, Math.min(rect.height - 6, clientY - rect.top));
          const p = series.coordinateToPrice(localY);
          if (p === null || !Number.isFinite(Number(p)) || Number(p) <= 0) return null;
          return Number(Number(p).toFixed(precision));
        };

        let movedPx = 0;
        let latestPrice: number | null =
          (kind === 'tp' ? pos.tp : pos.sl) ?? calcPriceFromClientY(startClientY);

        if (latestPrice !== null) {
          onDragPreviewChange({ positionId: pos.id, kind, price: latestPrice });
        }

        const onPointerMove = (mv: PointerEvent) => {
          mv.stopPropagation();
          movedPx = Math.max(movedPx, Math.abs(mv.clientY - startClientY));
          if (movedPx >= 3) {
            const p = calcPriceFromClientY(mv.clientY);
            if (p !== null) {
              latestPrice = p;
              onDragPreviewChange({ positionId: pos.id, kind, price: p });
            }
          }
        };

        const onTouchMoveWin = (tv: TouchEvent) => {
          if (tv.touches.length === 0) return;
          tv.stopPropagation();
          if (tv.cancelable) tv.preventDefault();
          const cy = tv.touches[0].clientY;
          movedPx = Math.max(movedPx, Math.abs(cy - startClientY));
          if (movedPx >= 3) {
            const p = calcPriceFromClientY(cy);
            if (p !== null) {
              latestPrice = p;
              onDragPreviewChange({ positionId: pos.id, kind, price: p });
            }
          }
        };

        const finish = () => {
          isDraggingRef.current = false;
          window.removeEventListener('pointermove', onPointerMove);
          window.removeEventListener('pointerup', onPointerUp);
          window.removeEventListener('pointercancel', onPointerUp);
          window.removeEventListener('touchmove', onTouchMoveWin);
          window.removeEventListener('touchend', onTouchEndWin);
          window.removeEventListener('touchcancel', onTouchEndWin);
          onDragPreviewChange(null);

          if (!onUpdateTpSl) return;

          const existing = kind === 'tp' ? pos.tp : pos.sl;
          if (movedPx < 4 && openManualOnTap && existing !== undefined) {
            setEditingLevel({
              positionId: pos.id,
              kind,
              value: existing.toFixed(precision),
            });
            return;
          }

          let finalPrice = latestPrice;
          if (movedPx < 4 && existing === undefined) {
            finalPrice = getDefaultLevelPrice(pos, kind);
          }

          if (finalPrice !== null && Number.isFinite(finalPrice)) {
            if (kind === 'tp') {
              onUpdateTpSl(pos.id, finalPrice, pos.sl);
            } else {
              onUpdateTpSl(pos.id, pos.tp, finalPrice);
            }
          }
        };

        const onPointerUp = (up: PointerEvent) => {
          up.stopPropagation();
          finish();
        };

        const onTouchEndWin = (te: TouchEvent) => {
          te.stopPropagation();
          finish();
        };

        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('pointercancel', onPointerUp);
        window.addEventListener('touchmove', onTouchMoveWin, { passive: false });
        window.addEventListener('touchend', onTouchEndWin);
        window.addEventListener('touchcancel', onTouchEndWin);
      },
      [precision, getDefaultLevelPrice, onDragPreviewChange, onUpdateTpSl]
    );

    const handleWheelNudgeTpSl = useCallback(
      (e: React.WheelEvent, pos: DemoPosition, kind: 'tp' | 'sl') => {
        e.stopPropagation();
        if (!onUpdateTpSl) return;
        const base =
          (kind === 'tp' ? pos.tp : pos.sl) ?? getDefaultLevelPrice(pos, kind);
        const step = Math.max(minMove * 5, base * 0.00035);
        const dir = e.deltaY < 0 ? 1 : -1;
        const nextPrice = Number(Math.max(minMove, base + dir * step).toFixed(precision));
        if (kind === 'tp') {
          onUpdateTpSl(pos.id, nextPrice, pos.sl);
        } else {
          onUpdateTpSl(pos.id, pos.tp, nextPrice);
        }
      },
      [minMove, precision, getDefaultLevelPrice, onUpdateTpSl]
    );

    if (positions.length === 0) return null;

    const { paneWidth, paneHeight, scaleWidth, axisBadges, plotHandles } = layoutState;
    const badgeWidth = Math.max(40, Math.min(scaleWidth - 3, scaleWidth - 4));

    return (
      <div
        ref={rootRef}
        className="pointer-events-none absolute inset-0 z-[29] overflow-hidden"
      >
        {/* High-Visibility 1.5px Horizontal Dashed Entry, TP & SL Lines */}
        {paneWidth > 0 && paneHeight > 0 && (
          <svg
            aria-hidden="true"
            width={paneWidth}
            height={paneHeight}
            className="pointer-events-none absolute top-0 left-0 overflow-hidden"
          >
            {plotHandles
              .filter((h) => h.lineY >= -2 && h.lineY <= paneHeight + 2)
              .map((h) => {
                const yPos = Math.round(h.lineY) + 0.5;
                const lineColor =
                  h.kind === 'tp'
                    ? '#10B981'
                    : h.kind === 'sl'
                      ? '#EF4444'
                      : h.side === 'BUY'
                        ? '#10B981'
                        : '#EF4444';
                const hasVerticalOffset = Math.abs(h.y - h.lineY) > 2;
                const stemX =
                  h.kind === 'entry'
                    ? Math.round(h.offsetX + 12) + 0.5
                    : Math.round(Math.max(4, paneWidth - h.offsetX - 24)) + 0.5;
                return (
                  <g key={`trade-line-${h.key}`}>
                    <line
                      x1={0}
                      y1={yPos}
                      x2={paneWidth}
                      y2={yPos}
                      stroke={lineColor}
                      strokeWidth={1.5}
                      strokeDasharray="6 4"
                      strokeOpacity={0.95}
                    />
                    {hasVerticalOffset && (
                      <line
                        x1={stemX}
                        y1={yPos}
                        x2={stemX}
                        y2={Math.round(h.y) + 0.5}
                        stroke={lineColor}
                        strokeWidth={1}
                        strokeOpacity={0.7}
                      />
                    )}
                  </g>
                );
              })}
          </svg>
        )}

        {/* Ultra-Slim Right-Edge Price Axis Badges */}
        {paneWidth > 0 &&
          axisBadges.map((b) => (
            <div
              key={b.key}
              ref={(el) => {
                if (b.kind === 'entry') {
                  if (el) {
                    entryAxisBadgeRefs.current.set(b.positionId, el);
                  } else {
                    entryAxisBadgeRefs.current.delete(b.positionId);
                  }
                }
              }}
              style={{
                transform: `translate3d(${paneWidth + 2}px, ${Math.round(b.y - 7)}px, 0)`,
                width: `${badgeWidth}px`,
                backgroundColor: b.bg,
                boxShadow: '0 0 0 1.5px var(--vp-canvas)',
              }}
              className="pointer-events-none absolute top-0 left-0 flex h-[14px] items-center justify-center rounded-[3px] px-0.5 font-mono-tabular text-[8px] font-bold leading-none text-[#FFFFFF] shadow-xs truncate"
            >
              {b.label}
            </div>
          ))}

        {/* Compact Inline Tags Anchored Directly on Entry, TP & SL Lines */}
        {paneWidth > 0 &&
          plotHandles.map((h) => {
            const pos = positions.find((p) => p.id === h.positionId);
            if (!pos) return null;

            if (h.kind === 'entry') {
              const sideColor = h.side === 'BUY' ? '#10B981' : '#EF4444';
              const pnlColor = h.pnl >= 0 ? '#10B981' : '#EF4444';

              return (
                <div
                  key={h.key}
                  style={{
                    transform: `translate3d(${h.offsetX}px, ${Math.round(h.y - 7.5)}px, 0)`,
                    left: 0,
                  }}
                  className="pointer-events-auto absolute top-0 flex items-center select-none"
                >
                  <div
                    ref={(el) => {
                      if (el) {
                        entryPillBoxRefs.current.set(pos.id, el);
                      } else {
                        entryPillBoxRefs.current.delete(pos.id);
                      }
                    }}
                    style={{ borderColor: sideColor }}
                    className="inline-flex h-[15px] items-center rounded-[3px] border bg-[var(--vp-surface)]/95 shadow-xs overflow-hidden font-mono-tabular text-[8px] font-bold leading-none"
                  >
                    <span
                      className="pl-1.5 pr-1 leading-none font-extrabold"
                      style={{ color: sideColor }}
                    >
                      {h.side}
                    </span>
                    <span className="pr-1 text-[var(--vp-text)] leading-none">
                      {h.lots.toFixed(2)}
                    </span>
                    <span
                      ref={(el) => {
                        if (el) {
                          entryPillPnlRefs.current.set(pos.id, el);
                        } else {
                          entryPillPnlRefs.current.delete(pos.id);
                        }
                      }}
                      className="pr-1 leading-none"
                      style={{ color: pnlColor }}
                    >
                      {formatUsd(h.pnl, true)}
                    </span>
                    <button
                      type="button"
                      aria-label="Close trade"
                      title="Close trade"
                      onPointerDown={(e) => e.stopPropagation()}
                      onTouchStart={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onClosePosition?.(pos.id);
                      }}
                      className="h-full px-1 flex items-center justify-center border-l border-[var(--vp-border)] text-[var(--vp-muted)] hover:text-[#EF4444] cursor-pointer leading-none text-[9px]"
                    >
                      ×
                    </button>
                  </div>
                </div>
              );
            }

            const isTp = h.kind === 'tp';
            const levelKind = h.kind as 'tp' | 'sl';
            const isDraggingThis =
              dragPreview?.positionId === pos.id && dragPreview.kind === levelKind;
            const isEditingThis =
              editingLevel?.positionId === pos.id && editingLevel.kind === levelKind;

            return (
              <div
                key={h.key}
                style={{
                  transform: `translate3d(0, ${Math.round(h.y - 7.5)}px, 0)`,
                  right: `${scaleWidth + 4 + h.offsetX}px`,
                }}
                className="pointer-events-none absolute top-0 flex items-center select-none"
              >
                {isEditingThis ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const val = Number.parseFloat(editingLevel.value);
                      if (Number.isFinite(val) && val > 0 && onUpdateTpSl) {
                        if (isTp) {
                          onUpdateTpSl(pos.id, val, pos.sl);
                        } else {
                          onUpdateTpSl(pos.id, pos.tp, val);
                        }
                      }
                      setEditingLevel(null);
                    }}
                    onClick={(e) => e.stopPropagation()}
                    className="pointer-events-auto inline-flex h-[18px] items-center rounded-[3px] border border-[var(--vp-border)] bg-[var(--vp-surface)] px-1 gap-1 shadow-md"
                  >
                    <span
                      className="font-mono-tabular text-[8px] font-bold"
                      style={{ color: isTp ? '#10B981' : '#EF4444' }}
                    >
                      {isTp ? 'TP' : 'SL'}
                    </span>
                    <input
                      type="number"
                      step="any"
                      autoFocus
                      aria-label={`Edit ${isTp ? 'TP' : 'SL'} price`}
                      value={editingLevel.value}
                      onChange={(e) =>
                        setEditingLevel((prev) =>
                          prev ? { ...prev, value: e.target.value } : null
                        )
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setEditingLevel(null);
                      }}
                      className="w-16 bg-transparent font-mono-tabular text-[9px] font-bold text-[var(--vp-text)] outline-none"
                    />
                    <button
                      type="submit"
                      className="rounded bg-[#10B981] px-1 text-[8px] font-bold text-white cursor-pointer"
                    >
                      ✓
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingLevel(null)}
                      className="text-[9px] font-bold text-[var(--vp-muted)] cursor-pointer"
                    >
                      ×
                    </button>
                  </form>
                ) : (
                  <div
                    style={{
                      backgroundColor: isTp ? '#10B981' : '#EF4444',
                    }}
                    className={`pointer-events-auto inline-flex h-[15px] items-center rounded-[3px] font-mono-tabular text-[8px] font-bold text-[#FFFFFF] shadow-xs overflow-hidden select-none ${
                      isDraggingThis ? 'ring-2 ring-white/50' : ''
                    }`}
                  >
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        beginDragTpSl(e.clientY, pos, levelKind, e.pointerId, e.currentTarget, true);
                      }}
                      onTouchStart={(e) => {
                        e.stopPropagation();
                        if (e.touches.length > 0) {
                          beginDragTpSl(e.touches[0].clientY, pos, levelKind, undefined, undefined, true);
                        }
                      }}
                      onWheel={(e) => handleWheelNudgeTpSl(e, pos, levelKind)}
                      title={`Drag vertically to move ${isTp ? 'TP' : 'SL'}, or tap to type exact price`}
                      className="h-full px-1.5 flex items-center gap-1 cursor-ns-resize touch-none leading-none"
                    >
                      <span>{isTp ? 'TP' : 'SL'}</span>
                      <span>{formatUsd(h.pnl, true)}</span>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${isTp ? 'TP' : 'SL'}`}
                      title={`Remove ${isTp ? 'TP' : 'SL'}`}
                      onPointerDown={(e) => e.stopPropagation()}
                      onTouchStart={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isTp) {
                          onUpdateTpSl?.(pos.id, undefined, pos.sl);
                        } else {
                          onUpdateTpSl?.(pos.id, pos.tp, undefined);
                        }
                      }}
                      className="h-full px-1 flex items-center justify-center border-l border-[#FFFFFF]/25 hover:bg-black/15 cursor-pointer text-[9px] leading-none"
                    >
                      ×
                    </button>
                  </div>
                )}
              </div>
            );
          })}
      </div>
    );
  }
);
