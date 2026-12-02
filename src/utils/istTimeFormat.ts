import { TickMarkType, type Time } from 'lightweight-charts';

export const CHART_TIMEZONE_ID = 'Asia/Kolkata';

const istCrosshairFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: CHART_TIMEZONE_ID,
  day: '2-digit',
  month: 'short',
  year: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const istTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: CHART_TIMEZONE_ID,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const istTimeSecondsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: CHART_TIMEZONE_ID,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

const istDayMonthFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: CHART_TIMEZONE_ID,
  day: 'numeric',
  month: 'short',
});

const istMonthYearFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: CHART_TIMEZONE_ID,
  month: 'short',
  year: '2-digit',
});

const istYearFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: CHART_TIMEZONE_ID,
  year: 'numeric',
});

function toDateFromChartTime(time: Time): Date | null {
  if (typeof time === 'number' && Number.isFinite(time)) {
    return new Date(time * 1000);
  }
  if (typeof time === 'string') {
    const parsed = Date.parse(time);
    return Number.isFinite(parsed) ? new Date(parsed) : null;
  }
  if (time && typeof time === 'object' && 'year' in time && 'month' in time && 'day' in time) {
    return new Date(Date.UTC(time.year, time.month - 1, time.day));
  }
  return null;
}

export function formatIstCrosshairTime(time: Time): string {
  const date = toDateFromChartTime(time);
  if (!date) return '';
  return `${istCrosshairFormatter.format(date)} IST`;
}

export function formatIstTickMark(time: Time, tickMarkType: TickMarkType): string | null {
  const date = toDateFromChartTime(time);
  if (!date) return null;

  switch (tickMarkType) {
    case TickMarkType.Year:
      return istYearFormatter.format(date);
    case TickMarkType.Month:
      return istMonthYearFormatter.format(date);
    case TickMarkType.DayOfMonth:
      return istDayMonthFormatter.format(date);
    case TickMarkType.TimeWithSeconds:
      return istTimeSecondsFormatter.format(date);
    case TickMarkType.Time:
    default:
      return istTimeFormatter.format(date);
  }
}
