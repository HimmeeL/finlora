/**
 * Days and moments. Finlora's day is the day in Jakarta (WIB, seven hours ahead of UTC all year round), wherever the server
 * stands. A day is text, 2026-12-28, and so is a moment, 2026-12-28 09:41:07: they are kept like that in the database, sort by
 * themselves, and no time zone can shift them. What people see of them (28 Dec 2026, Yesterday) is made in i18n.ts.
 */
const WIB = 7 * 3600;
const DAY = 86400;

/** Seconds since 1970, now. */
export const unixTime = (): number => Math.floor(Date.now() / 1000);
/** The moment of a Unix time, as text. */
export const textOf = (seconds: number): string => new Date((seconds + WIB) * 1000).toISOString().slice(0, 19).replace('T', ' ');
/** Now, or that many seconds from now, as text. */
export const nowText = (later = 0): string => textOf(unixTime() + later);
/** The Unix time of a day (its beginning) or a moment. NaN when it isn't one. */
export const secondsOf = (text: string | null | undefined): number => {
    const m = /^(\d{4}-\d\d-\d\d)(?:[ T](\d\d:\d\d:\d\d))?/.exec(text ?? '');
    return m ? Date.parse(`${m[1]}T${m[2] ?? '00:00:00'}Z`) / 1000 - WIB : NaN;
};

export const today = (): string => nowText().slice(0, 10);

/** That many days after (or before) a day. */
export const addDays = (day: string, days: number): string => textOf(secondsOf(day) + days * DAY).slice(0, 10);
/** Whole days from one day to another (negative: the other one is earlier). */
export const daysBetween = (from: string, to: string): number => Math.round((secondsOf(to.slice(0, 10)) - secondsOf(from.slice(0, 10))) / DAY);
/** Whole days from today until a day (negative: it is over). */
export const daysUntil = (day: string): number => daysBetween(today(), day);

/** [year, month] of a day: today, unless another one is given. */
export const yearMonth = (day = today()): [number, number] => [Number(day.slice(0, 4)), Number(day.slice(5, 7))];
/** The day of the month, 1 to 31. */
export const dayOf = (day = today()): number => Number(day.slice(8, 10));
/** How many days the month of a day has. */
export const daysIn = (day = today()): number => dayOf(monthBounds(...yearMonth(day))[1]);
/** 0 for Sunday to 6 for Saturday. */
export const weekday = (day = today()): number => new Date(day.slice(0, 10) + 'T00:00:00Z').getUTCDay();
/** The day of the year, 0 for January 1. */
export const dayOfYear = (day = today()): number => daysBetween(day.slice(0, 4) + '-01-01', day);
/** The hour, 0 to 23. */
export const hourNow = (): number => Number(nowText().slice(11, 13));

/** 2026-12 */
export const ym = (year: number, month: number): string => `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
/** [first day, last day] of a month. */
export function monthBounds(year: number, month: number): [string, string] {
    return [ym(year, month) + '-01', new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)];
}
/** The month that many months later (or earlier): [year, month]. */
export function shiftMonth(year: number, month: number, months: number): [number, number] {
    const n = year * 12 + month - 1 + months;
    return [Math.floor(n / 12), ((n % 12) + 12) % 12 + 1];
}
/** The same day of the month that many months later; a day that month doesn't have becomes its last one. */
export function addMonths(day: string, months: number): string {
    const [year, month] = shiftMonth(...yearMonth(day), months);
    const last = monthBounds(year, month)[1];
    return `${last.slice(0, 8)}${String(Math.min(dayOf(day), dayOf(last))).padStart(2, '0')}`;
}

/** ?month=2026-12, or this month: [year, month]. */
export function parseYm(text: unknown): [number, number] {
    const m = /^(\d{4})-(\d{2})$/.exec(typeof text === 'string' ? text : '');
    const [year, month] = m ? [Number(m[1]), Number(m[2])] : [0, 0];
    return year >= 1970 && year <= 2100 && month >= 1 && month <= 12 ? [year, month] : yearMonth();
}

/** Is this a day that exists, written 2026-12-28, between 1970 and 2100? */
export function validDate(text: unknown): text is string {
    if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
    const [year, month, day] = text.split('-').map(Number);
    return year >= 1970 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= dayOf(monthBounds(year, month)[1]);
}
