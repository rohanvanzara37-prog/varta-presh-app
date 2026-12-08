import React, { useMemo, useRef, useState, useEffect } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Flame,
  Lightbulb,
  RotateCcw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { ACADEMY_SCENARIOS } from '../data/academyData';
import type {
  AcademyAction,
  AcademyDifficulty,
  AcademyTimeframe,
} from '../types/academy';
import type { AppTab, ThemeMode } from '../types/news';
import { formatUsd } from '../utils/demoAccount';
import { InteractiveChartStage } from './academy/InteractiveChartStage';

interface AcademyViewProps {
  onNavigateTab?: (tab: AppTab) => void;
  themeMode?: ThemeMode;
  demoFloatingPnl?: number;
  openPositionsCount?: number;
  onOpenDemoDrawer?: () => void;
}

interface AcademyStats {
  wins: number;
  attempts: number;
  streak: number;
}

const STATS_STORAGE_KEY = 'tredaura_academy_stats_v1';
const DIFFICULTIES: AcademyDifficulty[] = ['Beginner', 'Intermediate', 'Pro / Institutional'];
const TIMEFRAMES: AcademyTimeframe[] = ['1m', '5m', '15m', '1H', '4H'];

function loadStats(): AcademyStats {
  try {
    const raw = window.localStorage.getItem(STATS_STORAGE_KEY);
    if (!raw) return { wins: 0, attempts: 0, streak: 0 };
    const parsed = JSON.parse(raw) as Partial<AcademyStats>;
    return {
      wins: typeof parsed.wins === 'number' && parsed.wins >= 0 ? parsed.wins : 0,
      attempts: typeof parsed.attempts === 'number' && parsed.attempts >= 0 ? parsed.attempts : 0,
      streak: typeof parsed.streak === 'number' && parsed.streak >= 0 ? parsed.streak : 0,
    };
  } catch {
    return { wins: 0, attempts: 0, streak: 0 };
  }
}

export const AcademyView: React.FC<AcademyViewProps> = ({
  onNavigateTab,
  themeMode = 'light',
  demoFloatingPnl = 0,
  openPositionsCount = 0,
  onOpenDemoDrawer,
}) => {
  const [difficulty, setDifficulty] = useState<AcademyDifficulty>('Pro / Institutional');
  const [timeframe, setTimeframe] = useState<AcademyTimeframe>('15m');
  const [scenarioIdx, setScenarioIdx] = useState(0);
  const [chosenAction, setChosenAction] = useState<AcademyAction | null>(null);
  const [phase, setPhase] = useState<'predict' | 'replaying' | 'resolved'>('predict');
  const [revealedCount, setRevealedCount] = useState(0);
  const [showHint, setShowHint] = useState(false);
  const [stats, setStats] = useState<AcademyStats>(loadStats);

  const replayTimerRef = useRef<number | null>(null);
  const roundScoredRef = useRef(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(stats));
    } catch {
      // Ignore storage quota errors
    }
  }, [stats]);

  const filteredPool = useMemo(() => {
    const exactMatch = ACADEMY_SCENARIOS.filter(
      (s) => s.difficulty === difficulty && s.timeframe === timeframe,
    );
    if (exactMatch.length > 0) return exactMatch;
    const diffMatch = ACADEMY_SCENARIOS.filter((s) => s.difficulty === difficulty);
    return diffMatch.length > 0 ? diffMatch : ACADEMY_SCENARIOS;
  }, [difficulty, timeframe]);

  const safeIdx = scenarioIdx % filteredPool.length;
  const scenario = filteredPool[safeIdx] ?? ACADEMY_SCENARIOS[0];

  useEffect(() => {
    return () => {
      if (replayTimerRef.current !== null) {
        window.clearInterval(replayTimerRef.current);
      }
    };
  }, []);

  const clearTimer = () => {
    if (replayTimerRef.current !== null) {
      window.clearInterval(replayTimerRef.current);
      replayTimerRef.current = null;
    }
  };

  const visibleCandles = useMemo(() => {
    if (phase === 'predict' || revealedCount <= 0) {
      return scenario.candles;
    }
    return [...scenario.candles, ...scenario.futureCandles.slice(0, revealedCount)];
  }, [scenario.candles, scenario.futureCandles, phase, revealedCount]);

  const isActionCorrect = chosenAction === scenario.setup.correctAction;

  const outcomeStatus: 'idle' | 'replaying' | 'win' | 'loss' | 'wait' = useMemo(() => {
    if (phase === 'predict') return 'idle';
    if (phase === 'replaying') return 'replaying';
    if (scenario.setup.correctAction === 'WAIT' && chosenAction === 'WAIT') return 'wait';
    return isActionCorrect ? 'win' : 'loss';
  }, [phase, scenario.setup.correctAction, chosenAction, isActionCorrect]);

  const winRateLabel = useMemo(() => {
    if (stats.attempts === 0) return '--%';
    return `${Math.round((stats.wins / stats.attempts) * 100)}%`;
  }, [stats.wins, stats.attempts]);

  const handleChooseAction = (action: AcademyAction) => {
    if (phase !== 'predict') return;
    setChosenAction(action);
    clearTimer();
    setPhase('replaying');
    setRevealedCount(1);

    const expectedAction = scenario.setup.correctAction;
    const total = scenario.futureCandles.length;
    let count = 1;

    replayTimerRef.current = window.setInterval(() => {
      count += 1;
      setRevealedCount(count);
      if (count >= total) {
        clearTimer();
        setPhase('resolved');
        if (!roundScoredRef.current) {
          roundScoredRef.current = true;
          const won = action === expectedAction;
          setStats((prev) => ({
            wins: prev.wins + (won ? 1 : 0),
            attempts: prev.attempts + 1,
            streak: won ? prev.streak + 1 : 0,
          }));
        }
      }
    }, 250);
  };

  const handleReset = () => {
    clearTimer();
    setPhase('predict');
    setChosenAction(null);
    setRevealedCount(0);
    setShowHint(false);
  };

  const handleNextSetup = () => {
    clearTimer();
    roundScoredRef.current = false;
    setScenarioIdx((idx) => (idx + 1) % filteredPool.length);
    setPhase('predict');
    setChosenAction(null);
    setRevealedCount(0);
    setShowHint(false);
  };

  const handleSelectDifficulty = (lvl: AcademyDifficulty) => {
    clearTimer();
    roundScoredRef.current = false;
    setDifficulty(lvl);
    setScenarioIdx(0);
    setPhase('predict');
    setChosenAction(null);
    setRevealedCount(0);
    setShowHint(false);
  };

  const handleSelectTimeframe = (tf: AcademyTimeframe) => {
    clearTimer();
    roundScoredRef.current = false;
    setTimeframe(tf);
    setScenarioIdx(0);
    setPhase('predict');
    setChosenAction(null);
    setRevealedCount(0);
    setShowHint(false);
  };

  const correctCallLabel =
    scenario.setup.correctAction === 'BUY'
      ? 'Bullish'
      : scenario.setup.correctAction === 'SELL'
        ? 'Bearish'
        : 'Wait';

  return (
    <div className="flex-1 min-h-0 w-full bg-white text-slate-900 flex flex-col overflow-hidden">
      {/* Top Header with Live Win-Rate & Streak */}
      <header className="shrink-0 h-11 border-b border-slate-200 bg-white px-3 sm:px-6 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('terminal')}
              aria-label="Back to Chart"
              className="inline-flex h-8 w-8 -ml-1.5 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer shrink-0"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <h1 className="text-[13px] sm:text-sm font-medium tracking-tight text-slate-900 truncate">
            Pro &amp; Trap Mastery Lab
          </h1>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div
            className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] tabular-nums text-slate-700"
            title="Lab Win Rate"
          >
            <span className="text-slate-500">Win:</span>
            <span className="font-medium text-emerald-700">{winRateLabel}</span>
          </div>
          <div
            className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] tabular-nums text-slate-700"
            title="Current Win Streak"
          >
            <Flame
              className={`h-3 w-3 ${stats.streak > 0 ? 'text-amber-500' : 'text-slate-400'}`}
            />
            <span className="font-medium text-slate-900">{stats.streak}</span>
          </div>
          {openPositionsCount > 0 && onOpenDemoDrawer && (
            <button
              type="button"
              onClick={onOpenDemoDrawer}
              className="hidden sm:inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] tabular-nums font-normal cursor-pointer"
              style={{ color: demoFloatingPnl >= 0 ? '#059669' : '#E11D48' }}
            >
              <span>{openPositionsCount} Open:</span>
              <span className="font-medium">{formatUsd(demoFloatingPnl, true)}</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Single-Screen Content */}
      <div className="flex-1 min-h-0 w-full overflow-y-auto no-scrollbar bg-white">
        <div className="mx-auto w-full max-w-4xl px-3 sm:px-6 pt-2 pb-3 space-y-1.5 sm:space-y-2">
          {/* Difficulty Tabs: Beginner | Intermediate | Pro / Institutional */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200">
            {DIFFICULTIES.map((lvl) => {
              const active = difficulty === lvl;
              return (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => handleSelectDifficulty(lvl)}
                  className={`rounded-lg py-1 px-1 text-[11px] sm:text-xs font-medium transition-colors cursor-pointer text-center whitespace-nowrap ${
                    active
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {lvl}
                </button>
              );
            })}
          </div>

          {/* Multi-Timeframe Switcher: 1m | 5m | 15m | 1H | 4H */}
          <div className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-white border border-slate-200">
            {TIMEFRAMES.map((tf) => {
              const active = timeframe === tf;
              return (
                <button
                  key={tf}
                  type="button"
                  onClick={() => handleSelectTimeframe(tf)}
                  className={`rounded-lg py-1 text-[11px] sm:text-xs font-medium tabular-nums transition-colors cursor-pointer text-center ${
                    active
                      ? 'bg-blue-50 text-[#2563EB] border border-blue-200'
                      : 'text-slate-500 hover:text-slate-900 border border-transparent'
                  }`}
                >
                  {tf}
                </button>
              );
            })}
          </div>

          {/* Scenario Info & Hint Toggle (No Title Truncation) */}
          <div className="space-y-1 px-0.5 pt-0.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                <span className="rounded-md bg-slate-100 border border-slate-200 px-1.5 py-0.5 text-[10.5px] font-medium text-slate-900 tabular-nums shrink-0">
                  {scenario.symbol} · {scenario.timeframe}
                </span>
                <span className="rounded-md bg-blue-50 border border-blue-200 px-1.5 py-0.5 text-[10.5px] font-medium text-[#2563EB] shrink-0">
                  {scenario.conceptTag}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowHint((prev) => !prev)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-medium cursor-pointer transition-colors ${
                    showHint
                      ? 'border-blue-200 bg-blue-50 text-[#2563EB]'
                      : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {showHint ? (
                    <EyeOff className="h-3 w-3" />
                  ) : (
                    <Eye className="h-3 w-3" />
                  )}
                  <span>{showHint ? 'Hide Hint' : 'Show Hint'}</span>
                </button>
                <span className="text-[11px] font-normal text-slate-500 tabular-nums whitespace-nowrap">
                  {safeIdx + 1}/{filteredPool.length}
                </span>
              </div>
            </div>

            <h2 className="text-[13px] sm:text-sm font-medium text-slate-900 leading-snug break-words">
              {scenario.title}
            </h2>
          </div>

          {/* Clean Candlestick Chart Stage */}
          <InteractiveChartStage
            symbol={scenario.symbol}
            decimals={scenario.decimals}
            initialCount={scenario.candles.length}
            visibleCandles={visibleCandles}
            decisionSubmitted={phase !== 'predict'}
            chosenAction={chosenAction}
            entry={scenario.setup.entry}
            tp={scenario.setup.tp}
            sl={scenario.setup.sl}
            outcomeStatus={outcomeStatus}
            missedSetup={chosenAction === 'WAIT' && !isActionCorrect}
            themeMode={themeMode === 'dark' ? 'light' : themeMode}
            difficulty={difficulty}
          />

          {/* Interactive Decision, Optional Hint & Smart Money Breakdown */}
          <div className="rounded-2xl border border-slate-200 bg-white p-2.5 sm:p-3 space-y-2">
            {showHint && (
              <div className="rounded-xl border border-blue-100 bg-blue-50/70 px-2.5 py-1.5 text-[11.5px] text-slate-800 flex items-start gap-2">
                <Lightbulb className="h-3.5 w-3.5 text-[#2563EB] shrink-0 mt-0.5" />
                <div className="leading-snug">
                  <span className="font-medium text-[#2563EB] mr-1">Price Action Hint:</span>
                  <span className="font-normal text-slate-700">{scenario.setup.hint}</span>
                </div>
              </div>
            )}

            {phase === 'resolved' ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    {isActionCorrect ? (
                      <CheckCircle2 className="h-4 w-4 text-[#059669] shrink-0" />
                    ) : (
                      <XCircle className="h-4 w-4 text-[#E11D48] shrink-0" />
                    )}
                    <span
                      className={`text-[12.5px] sm:text-[13px] font-medium ${
                        isActionCorrect ? 'text-[#059669]' : 'text-[#E11D48]'
                      }`}
                    >
                      {isActionCorrect
                        ? scenario.setup.correctAction === 'WAIT'
                          ? 'Trap Avoided — Capital Protected!'
                          : 'Correct Call — Target Hit!'
                        : chosenAction === 'WAIT'
                          ? 'Missed Move — Institutional Setup Fired'
                          : 'Trapped — Stopped Out by Smart Money'}
                    </span>
                  </div>
                  <span className="rounded-md bg-slate-100 border border-slate-200 px-1.5 py-0.5 text-[10.5px] font-medium text-slate-700">
                    Optimal: {correctCallLabel}
                  </span>
                </div>

                <div className="rounded-xl bg-slate-50 border border-slate-200 px-2.5 py-2 space-y-1">
                  <div className="text-[11px] font-medium text-slate-800">
                    Trapped Liquidity:{' '}
                    <span className="font-normal text-slate-600">{scenario.setup.trappedSide}</span>
                  </div>
                  <p className="text-[11.5px] font-normal text-slate-700 leading-snug">
                    {scenario.setup.smartMoneyBreakdown}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleReset}
                    className="h-9 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-800 inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Try Again</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleNextSetup}
                    className="h-9 rounded-lg bg-[#059669] hover:brightness-105 text-xs font-medium text-white inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all"
                  >
                    <span>Next Chart</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-medium text-slate-700">
                    {phase === 'replaying'
                      ? `Revealing next 5 candles (${revealedCount}/${scenario.futureCandles.length})...`
                      : 'Read raw price action — what happens next?'}
                  </span>
                  {!showHint && phase === 'predict' && (
                    <span className="text-[10.5px] font-normal text-slate-400">
                      Hint locked
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={phase === 'replaying'}
                    onClick={() => handleChooseAction('BUY')}
                    className="h-9 rounded-lg bg-[#059669] hover:brightness-105 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-[0.98]"
                  >
                    <TrendingUp className="h-3.5 w-3.5" />
                    <span>Bullish</span>
                  </button>
                  <button
                    type="button"
                    disabled={phase === 'replaying'}
                    onClick={() => handleChooseAction('SELL')}
                    className="h-9 rounded-lg bg-[#E11D48] hover:brightness-105 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-[0.98]"
                  >
                    <TrendingDown className="h-3.5 w-3.5" />
                    <span>Bearish</span>
                  </button>
                  <button
                    type="button"
                    disabled={phase === 'replaying'}
                    onClick={() => handleChooseAction('WAIT')}
                    className="h-9 rounded-lg bg-slate-50 border border-slate-200 hover:bg-slate-100 disabled:opacity-50 text-slate-800 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-[0.98]"
                  >
                    <ShieldCheck className="h-3.5 w-3.5 text-[#2563EB]" />
                    <span>Wait</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
