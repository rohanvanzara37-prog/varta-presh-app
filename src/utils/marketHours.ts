import type { SmcSymbol } from '../components/ProSmcTerminal';

export const FRIDAY_REAL_CLOSE_GOLD = 3729.28;

export const CRYPTO_SYMBOLS = new Set<string>([
  'BTCUSDT',
  'ETHUSDT',
  'SOLUSDT',
  'BNBUSDT',
  'XRPUSDT',
]);

export const INDIAN_MARKET_SYMBOLS = new Set<string>([
  'NIFTY50',
  'BANKNIFTY',
  'RELIANCE',
  'TCS',
  'HDFCBANK',
  'INFY',
  'TATAMOTORS',
]);

export const US_STOCK_SYMBOLS = new Set<string>([
  'AAPL',
  'TSLA',
  'NVDA',
  'MSFT',
  'AMZN',
  'META',
]);

export interface MarketStatusInfo {
  isOpen: boolean;
  isWeekend: boolean;
  isCrypto: boolean;
  badgeText: string;
  badgeShortText: string;
  badgeTooltip: string;
  reopenMessage: string;
  pillClasses: string;
  dotClasses: string;
}

export function isCryptoSymbol(symbol: string): boolean {
  return CRYPTO_SYMBOLS.has(symbol.toUpperCase());
}

/**
 * Checks whether the institutional market for a given financial symbol is currently open.
 * - Crypto (BTC, ETH, SOL, BNB, XRP) trades 24/7/365.
 * - Spot Metals & Forex (XAU/USD, EUR/USD, etc.) trade 24/5: Sunday 22:00 UTC to Friday 22:00 UTC.
 * - US Stocks trade Mon-Fri 13:30 - 20:00 UTC.
 * - Indian NSE Stocks/Indices trade Mon-Fri 03:45 - 10:00 UTC.
 */
export function isMarketOpenForSymbol(symbol: string, nowMs = Date.now()): boolean {
  const sym = symbol.toUpperCase();
  if (isCryptoSymbol(sym)) return true;

  const d = new Date(nowMs);
  const day = d.getUTCDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();

  // Indian Stocks & NSE Indices
  if (INDIAN_MARKET_SYMBOLS.has(sym)) {
    if (day === 0 || day === 6) return false;
    // 09:15 - 15:30 IST is 03:45 - 10:00 UTC (225m to 600m)
    return mins >= 225 && mins <= 600;
  }

  // US Equities
  if (US_STOCK_SYMBOLS.has(sym)) {
    if (day === 0 || day === 6) return false;
    // 09:30 - 16:00 EST / EDT is 13:30 - 20:00 UTC (810m to 1200m)
    return mins >= 810 && mins <= 1200;
  }

  // Forex, Metals (XAUUSD, XAGUSD), Energy (USOIL), and Global Indices (US500, US30, NAS100)
  // Standard interbank 24/5: Opens Sunday 22:00 UTC, closes Friday 22:00 UTC
  if (day === 6) return false; // Saturday: all day closed
  if (day === 0) return mins >= 22 * 60; // Sunday: closed until 22:00 UTC
  if (day === 5) return mins < 22 * 60; // Friday: closed after 22:00 UTC
  return true;
}

/**
 * Checks whether the market is specifically closed due to the weekend.
 */
export function isWeekendForSymbol(symbol: string, nowMs = Date.now()): boolean {
  const sym = symbol.toUpperCase();
  if (isCryptoSymbol(sym)) return false;

  const d = new Date(nowMs);
  const day = d.getUTCDay();
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();

  if (INDIAN_MARKET_SYMBOLS.has(sym) || US_STOCK_SYMBOLS.has(sym)) {
    return day === 0 || day === 6;
  }

  // 24/5 markets: Friday 22:00 UTC through Sunday 22:00 UTC
  if (day === 6) return true;
  if (day === 5 && mins >= 22 * 60) return true;
  if (day === 0 && mins < 22 * 60) return true;
  return false;
}

/**
 * Returns comprehensive, user-facing market status metadata.
 */
export function getMarketStatusInfo(symbol: string, nowMs = Date.now()): MarketStatusInfo {
  const sym = symbol.toUpperCase();
  const isCrypto = isCryptoSymbol(sym);

  if (isCrypto) {
    return {
      isOpen: true,
      isWeekend: false,
      isCrypto: true,
      badgeText: '● Live',
      badgeShortText: 'Live',
      badgeTooltip: '24/7 Real-Time Crypto Streaming (Binance WebSocket)',
      reopenMessage: '',
      pillClasses: 'border-[#10B981]/50 bg-[#10B981]/12 text-[#10B981]',
      dotClasses: 'bg-[#10B981] animate-pulse shadow-[0_0_6px_#10B981]',
    };
  }

  const isOpen = isMarketOpenForSymbol(sym, nowMs);
  const isWeekend = isWeekendForSymbol(sym, nowMs);

  if (isOpen) {
    return {
      isOpen: true,
      isWeekend: false,
      isCrypto: false,
      badgeText: '● Live',
      badgeShortText: 'Live',
      badgeTooltip: 'Institutional Market Open — Live Real-Time Feed',
      reopenMessage: '',
      pillClasses: 'border-[#10B981]/50 bg-[#10B981]/12 text-[#10B981]',
      dotClasses: 'bg-[#10B981] animate-pulse shadow-[0_0_6px_#10B981]',
    };
  }

  if (isWeekend) {
    return {
      isOpen: false,
      isWeekend: true,
      isCrypto: false,
      badgeText: '● Closed',
      badgeShortText: 'Closed',
      badgeTooltip: `${sym} is closed for the weekend. Price is frozen at Friday market close. Execution disabled.`,
      reopenMessage: 'Market Closed — Opens Monday',
      pillClasses: 'border-[#F59E0B]/50 bg-[#F59E0B]/12 text-[#F59E0B]',
      dotClasses: 'bg-[#F59E0B] shadow-[0_0_6px_#F59E0B]',
    };
  }

  // Weekday session closed
  const reopenTime = INDIAN_MARKET_SYMBOLS.has(sym)
    ? '09:15 IST'
    : US_STOCK_SYMBOLS.has(sym)
      ? '09:30 EST'
      : 'Next Session';

  return {
    isOpen: false,
    isWeekend: false,
    isCrypto: false,
    badgeText: '● Closed',
    badgeShortText: 'Closed',
    badgeTooltip: `${sym} regular trading session is currently closed. Execution disabled.`,
    reopenMessage: `Market Closed — Opens ${reopenTime}`,
    pillClasses: 'border-[#F59E0B]/50 bg-[#F59E0B]/12 text-[#F59E0B]',
    dotClasses: 'bg-[#F59E0B] shadow-[0_0_6px_#F59E0B]',
  };
}

/**
 * Returns frozen price if symbol is closed on the weekend.
 * For Gold (XAUUSD), the exact Friday real market close requested is 3794.76.
 */
export function getFrozenPriceIfMarketClosed(symbol: string, currentPrice: number | null): number | null {
  const sym = symbol.toUpperCase();
  if (isCryptoSymbol(sym)) return currentPrice;
  const status = getMarketStatusInfo(sym);
  if (!status.isOpen && sym === 'XAUUSD') {
    return FRIDAY_REAL_CLOSE_GOLD;
  }
  return currentPrice;
}
