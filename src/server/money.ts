/**
 * Amounts as text, the way Indonesia writes them: "Rp 1.234.567", with a comma before decimals. Other money: currency.ts.
 */

export const NBSP = '\u00A0';   // a space that never breaks: "Rp" stays with its number at the end of a line

/** Rounds the way people do, half away from zero. 1.005 is 1.01 too, although a computer keeps a little less than that. */
export function round(n: number, decimals = 0): number {
    if (!Number.isFinite(n)) return n;
    const move = (x: number, by: number): number => {
        const [digits, power = '0'] = String(x).split('e');
        return Number(`${digits}e${Number(power) + by}`);
    };
    const r = move(Math.round(move(Number(Math.abs(n).toPrecision(15)), decimals)), -decimals);
    return n < 0 && r ? -r : r;
}

/** 1234.5 with two decimals: "1.234,50" */
export function digits(n: number, decimals = 0): string {
    const r = round(n, decimals);
    const [whole, rest] = Math.abs(r).toFixed(decimals).split('.');
    return (r < 0 ? '-' : '') + whole.replace(/\B(?=(\d{3})+$)/g, '.') + (rest ? ',' + rest : '');
}

/**
 * What came out of adding and subtracting, without the trace that a computer leaves there: 0.3 - 0.1 = 0.19999999999999998. Now
 * it can be compared with 0.2. size: the largest amount that took part (beside a large one there is room for fewer decimals).
 */
export const clean = (n: number, size = n): number => round(n, Math.min(8, 15 - String(Math.trunc(Math.abs(size))).length));
export const minus = (a: number, b: number): number => clean(a - b, Math.max(Math.abs(a), Math.abs(b)));

/** Rupiah has its two decimals (sen) only where there are any: "1.250.000", "1.250,50". */
const rupiah = (n: number): string => digits(n, Number.isInteger(round(n, 2)) ? 0 : 2);

/** "Rp 1.234.567", "Rp 1.234,50"  /  money(-5000): "-Rp 5.000"  /  money(5000, true): "+Rp 5.000" */
export function money(amount: number, withSign = false): string {
    const n = round(amount, 2);
    return (n < 0 ? '-' : withSign && n > 0 ? '+' : '') + 'Rp' + NBSP + rupiah(Math.abs(n));
}

/** An amount that was worked out, such as an average: in whole rupiah. */
export const moneyAbout = (amount: number): string => money(round(amount));

/** For charts and small tiles: Rp 1,5 jt / Rp 250 rb / Rp 2,1 M */
export function moneyShort(amount: number): string {
    const a = Math.abs(amount);
    const [size, word] = a >= 1e12 ? [1e12, 'T'] : a >= 1e9 ? [1e9, 'M'] : a >= 1e6 ? [1e6, 'jt'] : a >= 1e3 ? [1e3, 'rb'] : [1, ''];
    return (amount < 0 ? '-' : '') + 'Rp' + NBSP + (word ? digits(a / size, 1).replace(/,0$/, '') + NBSP + word : digits(a));
}

/** Only the number, for an input field: "1.250.000" */
export const moneyPlain = (amount: number): string => rupiah(Math.abs(amount));

/** The most that is kept of anything: Rp 999.999.999.999 */
export const MONEY_MAX = 999_999_999_999;

/** What somebody typed in money without decimals, like yen ("1.250", "1250"). null: nothing, no number, or more than MONEY_MAX. */
export function parseWhole(typed: string): number | null {
    const all = typed.replace(/\D+/g, ''), number = all.replace(/^0+/, '');
    return all === '' || number.length > 12 ? null : Number(number);
}

/** "12,5%" / "100%" */
export const pct = (value: number, decimals = 0): string => digits(value, decimals) + '%';
