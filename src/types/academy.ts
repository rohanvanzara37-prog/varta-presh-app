export interface AcademyCandle {
  timeLabel: string;
  open: number;
  high: number;
  low: number;
  close: number;
}

export type AcademyDifficulty = 'Beginner' | 'Intermediate' | 'Pro / Institutional';
export type AcademyTimeframe = '1m' | '5m' | '15m' | '1H' | '4H';
export type AcademyAction = 'BUY' | 'SELL' | 'WAIT';

export interface AcademyScenario {
  id: string;
  order: number;
  symbol: string;
  tvSymbol: string;
  timeframe: AcademyTimeframe;
  difficulty: AcademyDifficulty;
  conceptTag: string;
  title: string;
  decimals: number;
  candles: AcademyCandle[];
  futureCandles: AcademyCandle[];
  setup: {
    correctAction: AcademyAction;
    entry: number;
    tp: number;
    sl: number;
    hint: string;
    smartMoneyBreakdown: string;
    trappedSide: string;
  };
}
