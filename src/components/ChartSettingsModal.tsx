import React, { useEffect, useState } from 'react';
import { Moon, RotateCcw, Settings, Sun, X } from 'lucide-react';
import type { ThemeMode } from '../types/news';
import {
  DEFAULT_CHART_INDICATOR_SETTINGS,
  type ChartIndicatorSettings,
} from '../utils/institutionalEngine';

export type ChartSettingsTab = 'overlays' | 'inputs' | 'style' | 'visibility';

export interface ChartSettingsOverlays {
  showSupportResistance: boolean;
  onToggleSupportResistance: () => void;
  showPatterns: boolean;
  onTogglePatterns: () => void;
  showSwingLabels: boolean;
  onToggleSwingLabels: () => void;
  showBosChoch: boolean;
  onToggleBosChoch: () => void;
  showEma20: boolean;
  onToggleEma20: () => void;
  showEma50: boolean;
  onToggleEma50: () => void;
  showEma200: boolean;
  onToggleEma200: () => void;
  showBollinger: boolean;
  onToggleBollinger: () => void;
  showRsi: boolean;
  onToggleRsi: () => void;
  showVolumeProfile: boolean;
  onToggleVolumeProfile: () => void;
  showKeyLevels?: boolean;
  onToggleKeyLevels?: () => void;
  showLiquidityPools?: boolean;
  onToggleLiquidityPools?: () => void;
  showFibWaves?: boolean;
  onToggleFibWaves?: () => void;
  showGhostCandles?: boolean;
  onToggleGhostCandles?: () => void;
  showSupertrend?: boolean;
  onToggleSupertrend?: () => void;
  showIchimoku?: boolean;
  onToggleIchimoku?: () => void;
  showVwapBands?: boolean;
  onToggleVwapBands?: () => void;
  showMacdStochRsi?: boolean;
  onToggleMacdStochRsi?: () => void;
  showKillzones?: boolean;
  onToggleKillzones?: () => void;
  showLuxAlgo?: boolean;
  onToggleLuxAlgo?: () => void;
  showMarketCipher?: boolean;
  onToggleMarketCipher?: () => void;
  showCvdFootprint?: boolean;
  onToggleCvdFootprint?: () => void;
  showBiasOverlay?: boolean;
  onToggleBiasOverlay?: () => void;
  showLiquidityMagnet?: boolean;
  onToggleLiquidityMagnet?: () => void;
  showHtfZones?: boolean;
  onToggleHtfZones?: () => void;
  showOrbExhaustion?: boolean;
  onToggleOrbExhaustion?: () => void;
  showGrid?: boolean;
  onToggleGrid?: () => void;
}

interface ChartSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  overlays?: ChartSettingsOverlays;
  indicatorSettings?: ChartIndicatorSettings;
  onChangeIndicatorSettings?: (next: ChartIndicatorSettings) => void;
  initialTab?: ChartSettingsTab;
}

const STYLE_COLOR_SWATCHES = [
  '#D97706',
  '#38BDF8',
  '#C084FC',
  '#60A5FA',
  '#A78BFA',
  '#10B981',
  '#F43F5E',
  '#0F172A',
] as const;

export const ChartSettingsModal: React.FC<ChartSettingsModalProps> = ({
  isOpen,
  onClose,
  themeMode,
  onChangeThemeMode,
  overlays,
  indicatorSettings,
  onChangeIndicatorSettings,
  initialTab = 'overlays',
}) => {
  const [activeTab, setActiveTab] = useState<ChartSettingsTab>(initialTab);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isLight = themeMode === 'light';
  const nextTheme: ThemeMode = isLight ? 'dark' : 'light';
  const cfg = indicatorSettings ?? DEFAULT_CHART_INDICATOR_SETTINGS;
  const updateCfg = (patch: Partial<ChartIndicatorSettings>) => {
    onChangeIndicatorSettings?.({ ...cfg, ...patch });
  };

  const overlayItems = overlays
    ? [
        {
          label: 'Support / Resistance Lines',
          description: 'Includes touch-count strength badges',
          checked: overlays.showSupportResistance,
          onToggle: overlays.onToggleSupportResistance,
        },
        {
          label: 'Auto Chart Patterns & Harmonics',
          checked: overlays.showPatterns,
          onToggle: overlays.onTogglePatterns,
        },
        {
          label: 'Swing Labels (HH/HL/LH/LL)',
          checked: overlays.showSwingLabels,
          onToggle: overlays.onToggleSwingLabels,
        },
        {
          label: 'BOS / CHoCH & OB/FVG Mitigation',
          checked: overlays.showBosChoch,
          onToggle: overlays.onToggleBosChoch,
        },
        ...(overlays.onToggleKeyLevels
          ? [
              {
                label: 'Key Levels (PDH/PDL/Asian/VWAP/ORB)',
                description: 'Previous Day High/Low, Weekly Open, Session VWAP',
                checked: Boolean(overlays.showKeyLevels),
                onToggle: overlays.onToggleKeyLevels,
              },
            ]
          : []),
        ...(overlays.onToggleLiquidityPools
          ? [
              {
                label: 'Liquidity Heatmap & Stop-Hunt Pools',
                description: 'BSL/SSL equal highs/lows & Volume Spikes',
                checked: Boolean(overlays.showLiquidityPools),
                onToggle: overlays.onToggleLiquidityPools,
              },
            ]
          : []),
        ...(overlays.onToggleFibWaves
          ? [
              {
                label: 'Fibonacci 50% EQ, Time Zones & Elliott',
                description: 'Premium/Discount zones, (1)-(5) waves & Wyckoff',
                checked: Boolean(overlays.showFibWaves),
                onToggle: overlays.onToggleFibWaves,
              },
            ]
          : []),
        ...(overlays.onToggleGhostCandles
          ? [
              {
                label: 'AI Ghost Candles (What-If Path)',
                description: 'Projected primary target & invalidation curve',
                checked: Boolean(overlays.showGhostCandles),
                onToggle: overlays.onToggleGhostCandles,
              },
            ]
          : []),
        ...(overlays.onToggleGrid
          ? [
              {
                label: 'Chart Grid Lines',
                checked: overlays.showGrid !== false,
                onToggle: overlays.onToggleGrid,
              },
            ]
          : []),
        {
          label: 'EMA 20',
          checked: overlays.showEma20,
          onToggle: overlays.onToggleEma20,
        },
        {
          label: 'EMA 50',
          checked: overlays.showEma50,
          onToggle: overlays.onToggleEma50,
        },
        {
          label: 'EMA 200',
          checked: overlays.showEma200,
          onToggle: overlays.onToggleEma200,
        },
        {
          label: 'Bollinger Bands (20, 2)',
          checked: overlays.showBollinger,
          onToggle: overlays.onToggleBollinger,
        },
        {
          label: 'RSI (14)',
          checked: overlays.showRsi,
          onToggle: overlays.onToggleRsi,
        },
        {
          label: 'Volume Profile (VPVR + POC)',
          description: 'Side volume profile & POC for active timeframe',
          checked: overlays.showVolumeProfile,
          onToggle: overlays.onToggleVolumeProfile,
        },
        ...(overlays.onToggleSupertrend
          ? [
              {
                label: 'Supertrend (Buy / Sell Signals)',
                checked: Boolean(overlays.showSupertrend),
                onToggle: overlays.onToggleSupertrend,
              },
            ]
          : []),
        ...(overlays.onToggleIchimoku
          ? [
              {
                label: 'Ichimoku Cloud (Kumo)',
                checked: Boolean(overlays.showIchimoku),
                onToggle: overlays.onToggleIchimoku,
              },
            ]
          : []),
        ...(overlays.onToggleVwapBands
          ? [
              {
                label: 'VWAP Bands (SD 1 & 2)',
                checked: Boolean(overlays.showVwapBands),
                onToggle: overlays.onToggleVwapBands,
              },
            ]
          : []),
        ...(overlays.onToggleMacdStochRsi
          ? [
              {
                label: 'MACD + Stochastic RSI Pane',
                checked: Boolean(overlays.showMacdStochRsi),
                onToggle: overlays.onToggleMacdStochRsi,
              },
            ]
          : []),
        ...(overlays.onToggleKillzones
          ? [
              {
                label: 'Session Killzones (Asian / London / NY)',
                checked: Boolean(overlays.showKillzones),
                onToggle: overlays.onToggleKillzones,
              },
            ]
          : []),
        ...(overlays.onToggleLuxAlgo
          ? [
              {
                label: 'LuxAlgo Signals & Dynamic Cloud',
                description: 'EMA+ATR cloud with aligned BUY/SELL & TP/SL',
                checked: Boolean(overlays.showLuxAlgo),
                onToggle: overlays.onToggleLuxAlgo,
              },
            ]
          : []),
        ...(overlays.onToggleMarketCipher
          ? [
              {
                label: 'Market Cipher Money Flow Wave',
                description: 'Sub-pane oscillator with green/red reversal dots',
                checked: Boolean(overlays.showMarketCipher),
                onToggle: overlays.onToggleMarketCipher,
              },
            ]
          : []),
        ...(overlays.onToggleCvdFootprint
          ? [
              {
                label: 'CVD & Footprint Imbalance Meter',
                description: 'Real-time net buy/sell volume delta & candle imbalances',
                checked: Boolean(overlays.showCvdFootprint),
                onToggle: overlays.onToggleCvdFootprint,
              },
            ]
          : []),
        ...(overlays.onToggleBiasOverlay
          ? [
              {
                label: 'Short-Term & Long-Term Bias Overlay',
                description: '5M-15M & 4H-1D directional bias + next liquidity target',
                checked: Boolean(overlays.showBiasOverlay),
                onToggle: overlays.onToggleBiasOverlay,
              },
            ]
          : []),
        ...(overlays.onToggleLiquidityMagnet
          ? [
              {
                label: 'Liquidity Magnet & Stop-Hunt Predictor',
                description: 'Upcoming BSL/SSL pools & probable reversal trap zones',
                checked: Boolean(overlays.showLiquidityMagnet),
                onToggle: overlays.onToggleLiquidityMagnet,
              },
            ]
          : []),
        ...(overlays.onToggleHtfZones
          ? [
              {
                label: 'Multi-Timeframe (HTF 1H/4H) Key Zones',
                description: 'Projects 1H/4H supply, demand & EQ levels on chart',
                checked: Boolean(overlays.showHtfZones),
                onToggle: overlays.onToggleHtfZones,
              },
            ]
          : []),
        ...(overlays.onToggleOrbExhaustion
          ? [
              {
                label: 'Session ORB & Exhaustion Alert',
                description: 'Session Opening Range breakout + reversal exhaustion alert',
                checked: Boolean(overlays.showOrbExhaustion),
                onToggle: overlays.onToggleOrbExhaustion,
              },
            ]
          : []),
      ]
    : [];

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Chart Settings"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        className="vp-glass-card vp-modal-in w-full max-w-md max-h-[90vh] flex flex-col rounded-2xl overflow-hidden z-50"
        style={{
          color: 'var(--vp-text)',
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between gap-3 px-4 py-3 border-b"
          style={{
            backgroundColor: 'var(--vp-header)',
            borderColor: 'var(--vp-border)',
          }}
        >
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4" style={{ color: 'var(--vp-accent-text)' }} />
            <h2 className="text-sm font-bold tracking-tight">Chart &amp; Indicator Settings</h2>
          </div>

          <div className="flex items-center gap-1.5">
            {onChangeIndicatorSettings && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onChangeIndicatorSettings({ ...DEFAULT_CHART_INDICATOR_SETTINGS });
                }}
                title="Reset indicator defaults"
                className="vp-pill-btn inline-flex h-7 items-center gap-1 border px-2 text-[10px] font-bold cursor-pointer"
                style={{
                  backgroundColor: 'var(--vp-elevated)',
                  borderColor: 'var(--vp-border)',
                  color: 'var(--vp-muted)',
                }}
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset</span>
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              aria-label="Close Chart Settings"
              className="vp-pill-btn flex h-7 w-7 items-center justify-center border cursor-pointer"
              style={{
                backgroundColor: 'var(--vp-elevated)',
                borderColor: 'var(--vp-border)',
                color: 'var(--vp-muted)',
              }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        {onChangeIndicatorSettings && (
          <div
            className="grid grid-cols-4 gap-1 px-4 py-2 border-b"
            style={{
              backgroundColor: 'var(--vp-elevated)',
              borderColor: 'var(--vp-border)',
            }}
          >
            {(
              [
                { id: 'overlays', label: 'Overlays' },
                { id: 'inputs', label: 'Inputs' },
                { id: 'style', label: 'Style' },
                { id: 'visibility', label: 'Visibility' },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveTab(tab.id);
                  }}
                  className="rounded-lg py-1.5 text-[11px] font-bold cursor-pointer transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--vp-primary)' : 'transparent',
                    color: active ? 'var(--vp-primary-fg)' : 'var(--vp-muted)',
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Body */}
        <div
          className="p-4 space-y-4 max-h-[65vh] overflow-y-auto z-50 pb-6"
          style={{ touchAction: 'pan-y' }}
        >
          {activeTab === 'overlays' && (
            <>
              {/* Appearance / Theme Section */}
              <div className="space-y-2.5">
                <span
                  className="block text-[11px] font-bold uppercase tracking-wider"
                  style={{ color: 'var(--vp-muted)' }}
                >
                  Appearance
                </span>

                <div
                  className="rounded-xl border p-3.5 space-y-3"
                  style={{
                    backgroundColor: 'var(--vp-elevated)',
                    borderColor: 'var(--vp-border)',
                  }}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-bold">Theme</div>
                      <p className="text-[11px]" style={{ color: 'var(--vp-muted)' }}>
                        {isLight ? 'Light / White Theme active (Default)' : 'Obsidian Dark Theme active'}
                      </p>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={isLight}
                      aria-label="Theme"
                      onClick={(e) => {
                        e.stopPropagation();
                        onChangeThemeMode(nextTheme);
                      }}
                      className="vp-pill-btn inline-flex min-h-[36px] items-center gap-2 border px-3.5 text-xs font-bold cursor-pointer shrink-0 shadow-xs"
                      style={{
                        backgroundColor: 'var(--vp-primary)',
                        borderColor: 'var(--vp-primary)',
                        color: 'var(--vp-primary-fg)',
                      }}
                    >
                      {isLight ? (
                        <>
                          <Sun className="h-3.5 w-3.5" />
                          <span>Light Theme</span>
                        </>
                      ) : (
                        <>
                          <Moon className="h-3.5 w-3.5" />
                          <span>Dark Theme</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onChangeThemeMode('dark');
                      }}
                      aria-pressed={!isLight}
                      className="vp-pill-btn flex items-center gap-2 border px-3 py-2 text-xs font-semibold cursor-pointer"
                      style={{
                        backgroundColor: !isLight ? 'var(--vp-surface)' : 'transparent',
                        borderColor: !isLight ? 'var(--vp-primary)' : 'var(--vp-border)',
                        color: !isLight ? 'var(--vp-accent-text)' : 'var(--vp-muted)',
                      }}
                    >
                      <span
                        aria-hidden="true"
                        className="h-4 w-4 rounded-full border border-[#1E2433] bg-[#0B0E14] shrink-0"
                      />
                      <span>Dark Theme</span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onChangeThemeMode('light');
                      }}
                      aria-pressed={isLight}
                      className="vp-pill-btn flex items-center gap-2 border px-3 py-2 text-xs font-semibold cursor-pointer"
                      style={{
                        backgroundColor: isLight ? 'var(--vp-surface)' : 'transparent',
                        borderColor: isLight ? 'var(--vp-primary)' : 'var(--vp-border)',
                        color: isLight ? 'var(--vp-accent-text)' : 'var(--vp-muted)',
                      }}
                    >
                      <span
                        aria-hidden="true"
                        className="h-4 w-4 rounded-full border border-[#CBD5E1] bg-white shrink-0"
                      />
                      <span>Light / White</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Chart Overlays & Technicals */}
              {overlayItems.length > 0 && (
                <div className="space-y-2">
                  <span
                    className="block text-[11px] font-bold uppercase tracking-wider"
                    style={{ color: 'var(--vp-muted)' }}
                  >
                    Chart Overlays &amp; Indicators
                  </span>

                  <div
                    className="rounded-xl border divide-y"
                    style={{
                      backgroundColor: 'var(--vp-elevated)',
                      borderColor: 'var(--vp-border)',
                    }}
                  >
                    {overlayItems.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        role="switch"
                        aria-checked={item.checked}
                        onClick={(e) => {
                          e.stopPropagation();
                          item.onToggle();
                        }}
                        className="w-full flex items-center justify-between gap-3 px-3 py-2.5 text-xs font-semibold cursor-pointer transition-colors text-left"
                        style={{ borderColor: 'var(--vp-border)' }}
                      >
                        <div className="min-w-0">
                          <span className="block">{item.label}</span>
                          {'description' in item && item.description && (
                            <span className="block text-[10px] font-normal" style={{ color: 'var(--vp-muted)' }}>
                              {item.description}
                            </span>
                          )}
                        </div>
                        <span
                          className="inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors shrink-0"
                          style={{
                            backgroundColor: item.checked ? 'var(--vp-primary)' : 'var(--vp-control)',
                          }}
                        >
                          <span
                            className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${
                              item.checked ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {activeTab === 'inputs' && onChangeIndicatorSettings && (
            <div className="space-y-3">
              <span
                className="block text-[11px] font-bold uppercase tracking-wider"
                style={{ color: 'var(--vp-muted)' }}
              >
                Indicator Calculation Inputs
              </span>
              <div
                className="rounded-xl border p-3.5 space-y-3"
                style={{
                  backgroundColor: 'var(--vp-elevated)',
                  borderColor: 'var(--vp-border)',
                }}
              >
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { key: 'emaFastPeriod', label: 'EMA Fast', min: 2, max: 120, val: cfg.emaFastPeriod },
                      { key: 'emaMidPeriod', label: 'EMA Mid', min: 5, max: 200, val: cfg.emaMidPeriod },
                      { key: 'emaSlowPeriod', label: 'EMA Slow', min: 20, max: 400, val: cfg.emaSlowPeriod },
                    ] as const
                  ).map((fld) => (
                    <label key={fld.key} className="block space-y-1">
                      <span className="block text-[10px] font-bold" style={{ color: 'var(--vp-muted)' }}>
                        {fld.label}
                      </span>
                      <input
                        type="number"
                        min={fld.min}
                        max={fld.max}
                        value={fld.val}
                        onChange={(e) => {
                          const v = Math.max(fld.min, Math.min(fld.max, Math.round(Number(e.target.value) || fld.min)));
                          updateCfg({ [fld.key]: v });
                        }}
                        className="w-full rounded-lg border px-2 py-1.5 font-mono-tabular text-xs font-bold outline-none"
                        style={{
                          backgroundColor: 'var(--vp-surface)',
                          borderColor: 'var(--vp-border)',
                          color: 'var(--vp-text)',
                        }}
                      />
                    </label>
                  ))}
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t" style={{ borderColor: 'var(--vp-border)' }}>
                  <label className="block space-y-1">
                    <span className="block text-[10px] font-bold" style={{ color: 'var(--vp-muted)' }}>
                      BB Length
                    </span>
                    <input
                      type="number"
                      min={5}
                      max={100}
                      value={cfg.bbPeriod}
                      onChange={(e) =>
                        updateCfg({ bbPeriod: Math.max(5, Math.min(100, Math.round(Number(e.target.value) || 20))) })
                      }
                      className="w-full rounded-lg border px-2 py-1.5 font-mono-tabular text-xs font-bold outline-none"
                      style={{
                        backgroundColor: 'var(--vp-surface)',
                        borderColor: 'var(--vp-border)',
                        color: 'var(--vp-text)',
                      }}
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="block text-[10px] font-bold" style={{ color: 'var(--vp-muted)' }}>
                      BB StdDev
                    </span>
                    <input
                      type="number"
                      step={0.1}
                      min={0.5}
                      max={5}
                      value={cfg.bbStdDev}
                      onChange={(e) =>
                        updateCfg({ bbStdDev: Math.max(0.5, Math.min(5, Number(e.target.value) || 2)) })
                      }
                      className="w-full rounded-lg border px-2 py-1.5 font-mono-tabular text-xs font-bold outline-none"
                      style={{
                        backgroundColor: 'var(--vp-surface)',
                        borderColor: 'var(--vp-border)',
                        color: 'var(--vp-text)',
                      }}
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="block text-[10px] font-bold" style={{ color: 'var(--vp-muted)' }}>
                      RSI Length
                    </span>
                    <input
                      type="number"
                      min={2}
                      max={50}
                      value={cfg.rsiPeriod}
                      onChange={(e) =>
                        updateCfg({ rsiPeriod: Math.max(2, Math.min(50, Math.round(Number(e.target.value) || 14))) })
                      }
                      className="w-full rounded-lg border px-2 py-1.5 font-mono-tabular text-xs font-bold outline-none"
                      style={{
                        backgroundColor: 'var(--vp-surface)',
                        borderColor: 'var(--vp-border)',
                        color: 'var(--vp-text)',
                      }}
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t" style={{ borderColor: 'var(--vp-border)' }}>
                  <label className="block space-y-1">
                    <span className="block text-[10px] font-bold" style={{ color: 'var(--vp-muted)' }}>
                      Supertrend ATR Period
                    </span>
                    <input
                      type="number"
                      min={3}
                      max={50}
                      value={cfg.supertrendPeriod}
                      onChange={(e) =>
                        updateCfg({
                          supertrendPeriod: Math.max(3, Math.min(50, Math.round(Number(e.target.value) || 10))),
                        })
                      }
                      className="w-full rounded-lg border px-2 py-1.5 font-mono-tabular text-xs font-bold outline-none"
                      style={{
                        backgroundColor: 'var(--vp-surface)',
                        borderColor: 'var(--vp-border)',
                        color: 'var(--vp-text)',
                      }}
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="block text-[10px] font-bold" style={{ color: 'var(--vp-muted)' }}>
                      Supertrend Multiplier
                    </span>
                    <input
                      type="number"
                      step={0.1}
                      min={1}
                      max={8}
                      value={cfg.supertrendMult}
                      onChange={(e) =>
                        updateCfg({ supertrendMult: Math.max(1, Math.min(8, Number(e.target.value) || 3)) })
                      }
                      className="w-full rounded-lg border px-2 py-1.5 font-mono-tabular text-xs font-bold outline-none"
                      style={{
                        backgroundColor: 'var(--vp-surface)',
                        borderColor: 'var(--vp-border)',
                        color: 'var(--vp-text)',
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'style' && onChangeIndicatorSettings && (
            <div className="space-y-3">
              <span
                className="block text-[11px] font-bold uppercase tracking-wider"
                style={{ color: 'var(--vp-muted)' }}
              >
                Colors, Line Weight &amp; Labels
              </span>
              <div
                className="rounded-xl border p-3.5 space-y-3"
                style={{
                  backgroundColor: 'var(--vp-elevated)',
                  borderColor: 'var(--vp-border)',
                }}
              >
                {(
                  [
                    { key: 'emaFastColor', label: `EMA ${cfg.emaFastPeriod} Color`, val: cfg.emaFastColor },
                    { key: 'emaMidColor', label: `EMA ${cfg.emaMidPeriod} Color`, val: cfg.emaMidColor },
                    { key: 'emaSlowColor', label: `EMA ${cfg.emaSlowPeriod} Color`, val: cfg.emaSlowColor },
                    { key: 'bbColor', label: 'Bollinger Bands Color', val: cfg.bbColor },
                    { key: 'rsiColor', label: `RSI (${cfg.rsiPeriod}) Color`, val: cfg.rsiColor },
                    { key: 'supertrendUpColor', label: 'Supertrend Bullish', val: cfg.supertrendUpColor },
                    { key: 'supertrendDownColor', label: 'Supertrend Bearish', val: cfg.supertrendDownColor },
                  ] as const
                ).map((row) => (
                  <div key={row.key} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <span className="text-xs font-semibold truncate">{row.label}</span>
                    <div className="flex items-center flex-wrap gap-1.5">
                      {STYLE_COLOR_SWATCHES.map((hex) => (
                        <button
                          key={`${row.key}-${hex}`}
                          type="button"
                          aria-label={`${row.label} ${hex}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            updateCfg({ [row.key]: hex });
                          }}
                          className={`h-5 w-5 rounded-full border cursor-pointer transition-transform ${
                            row.val.toLowerCase() === hex.toLowerCase() ? 'scale-110 ring-2 ring-blue-500' : ''
                          }`}
                          style={{
                            backgroundColor: hex,
                            borderColor: isLight ? '#CBD5E1' : '#475569',
                          }}
                        />
                      ))}
                    </div>
                  </div>
                ))}

                <div
                  className="flex items-center justify-between gap-2 pt-2 border-t"
                  style={{ borderColor: 'var(--vp-border)' }}
                >
                  <span className="text-xs font-semibold">Line Width</span>
                  <div className="flex items-center gap-1.5">
                    {([1, 2, 3] as const).map((lw) => (
                      <button
                        key={lw}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          updateCfg({ lineWidth: lw });
                        }}
                        className="rounded-md border px-2.5 py-1 text-[11px] font-bold cursor-pointer"
                        style={{
                          backgroundColor: cfg.lineWidth === lw ? 'var(--vp-primary)' : 'var(--vp-surface)',
                          borderColor: cfg.lineWidth === lw ? 'var(--vp-primary)' : 'var(--vp-border)',
                          color: cfg.lineWidth === lw ? 'var(--vp-primary-fg)' : 'var(--vp-text)',
                        }}
                      >
                        {lw}px
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={cfg.showOverlayLabels}
                  onClick={(e) => {
                    e.stopPropagation();
                    updateCfg({ showOverlayLabels: !cfg.showOverlayLabels });
                  }}
                  className="w-full flex items-center justify-between gap-3 pt-2 border-t text-xs font-semibold cursor-pointer text-left"
                  style={{ borderColor: 'var(--vp-border)' }}
                >
                  <span>Show Indicator Price Labels on Chart</span>
                  <span
                    className="inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors shrink-0"
                    style={{
                      backgroundColor: cfg.showOverlayLabels ? 'var(--vp-primary)' : 'var(--vp-control)',
                    }}
                  >
                    <span
                      className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${
                        cfg.showOverlayLabels ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </span>
                </button>
              </div>
            </div>
          )}

          {activeTab === 'visibility' && onChangeIndicatorSettings && (
            <div className="space-y-3">
              <span
                className="block text-[11px] font-bold uppercase tracking-wider"
                style={{ color: 'var(--vp-muted)' }}
              >
                Timeframe Visibility
              </span>
              <div
                className="rounded-xl border divide-y"
                style={{
                  backgroundColor: 'var(--vp-elevated)',
                  borderColor: 'var(--vp-border)',
                }}
              >
                {(
                  [
                    {
                      key: 'showOnScalpTf',
                      label: 'Scalp Timeframes (1m, 3m, 5m)',
                      desc: 'Render active fx indicators & overlays on lower timeframes',
                      checked: cfg.showOnScalpTf,
                    },
                    {
                      key: 'showOnIntradayTf',
                      label: 'Intraday Timeframes (15m, 1H)',
                      desc: 'Render active fx indicators & overlays on intraday charts',
                      checked: cfg.showOnIntradayTf,
                    },
                    {
                      key: 'showOnSwingTf',
                      label: 'Swing Timeframes (4H, 1D, 1W)',
                      desc: 'Render active fx indicators & overlays on higher timeframes',
                      checked: cfg.showOnSwingTf,
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    role="switch"
                    aria-checked={item.checked}
                    onClick={(e) => {
                      e.stopPropagation();
                      updateCfg({ [item.key]: !item.checked });
                    }}
                    className="w-full flex items-center justify-between gap-3 px-3.5 py-3 text-xs font-semibold cursor-pointer text-left"
                    style={{ borderColor: 'var(--vp-border)' }}
                  >
                    <div className="min-w-0">
                      <span className="block">{item.label}</span>
                      <span className="block text-[10px] font-normal" style={{ color: 'var(--vp-muted)' }}>
                        {item.desc}
                      </span>
                    </div>
                    <span
                      className="inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors shrink-0"
                      style={{
                        backgroundColor: item.checked ? 'var(--vp-primary)' : 'var(--vp-control)',
                      }}
                    >
                      <span
                        className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${
                          item.checked ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
