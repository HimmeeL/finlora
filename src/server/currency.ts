/**
 * Money that isn't rupiah: other countries' money and crypto.
 *
 * An account has one currency, chosen when it is made. Rupiah accounts have no row in account_currency. For the others:
 *
 *   - what happened is kept in the account's own currency (foreign_amounts), so 100 USDC stays 100 USDC;
 *   - transactions.amount and transfers.amount hold what that was worth in rupiah on the day it was recorded, so budgets,
 *     reports and insights keep adding up in rupiah;
 *   - balances are worked out in the account's currency and shown in rupiah at the newest rate.
 *
 * Rates come from a public price list (Coinbase, or CoinGecko when that doesn't answer). The request says nothing about the
 * user. One request serves everybody for ten minutes, and one rate per day is kept, so older months are valued with the rate of
 * their time. Without any rate Finlora says so and leaves that money out of the total; it never makes one up.
 */
import { testServer } from './config.ts';
import { known, perRequest } from './ctx.ts';
import { inTransaction, q, rows, type Row } from './db.ts';
import { each, html, type Html } from './html.ts';
import { http } from './http.ts';
import { fmtClock, t } from './i18n.ts';
import { digits, money, MONEY_MAX, moneyAbout, moneyPlain, NBSP, parseWhole, round } from './money.ts';
import { nowText, secondsOf, today, unixTime } from './time.ts';

/**
 * min, max: decimals shown. input: decimals that can be typed and kept. coin: a crypto's name at CoinGecko (the others are
 * countries' money). Adding a currency is one line here, if both price lists know it (see askPrices()), plus its name in
 * id/currency.ts.
 */
interface Currency { label: string; min: number; max: number; input: number; coin?: string }
const country = (label: string, decimals = 2): Currency => ({ label, min: decimals, max: decimals, input: decimals });
const crypto = (label: string, min: number, max: number, coin: string): Currency => ({ label, min, max, input: 8, coin });
export const CURRENCIES: Record<string, Currency> = {
    IDR: { ...country('Rupiah'), min: 0 },
    // Countries, the ones Indonesians meet most first
    USD: country('US dollar'),
    SGD: country('Singapore dollar'),
    MYR: country('Malaysian ringgit'),
    EUR: country('Euro'),
    GBP: country('British pound'),
    JPY: country('Japanese yen', 0),
    CNY: country('Chinese yuan'),
    KRW: country('Korean won', 0),
    TWD: { ...country('Taiwan dollar'), min: 0 },
    HKD: country('Hong Kong dollar'),
    THB: country('Thai baht'),
    PHP: country('Philippine peso'),
    VND: country('Vietnamese dong', 0),
    INR: country('Indian rupee'),
    SAR: country('Saudi riyal'),
    AED: country('UAE dirham'),
    AUD: country('Australian dollar'),
    NZD: country('New Zealand dollar'),
    CAD: country('Canadian dollar'),
    CHF: country('Swiss franc'),
    // Crypto
    USDC: crypto('USD Coin', 2, 2, 'usd-coin'),
    USDT: crypto('Tether', 2, 2, 'tether'),
    BTC: crypto('Bitcoin', 0, 8, 'bitcoin'),
    ETH: crypto('Ether', 0, 6, 'ethereum'),
    HYPE: crypto('HYPE', 0, 4, 'hyperliquid'),
    SOL: crypto('Solana', 0, 4, 'solana'),
    BNB: crypto('BNB', 0, 5, 'binancecoin'),
    XRP: crypto('XRP', 0, 4, 'ripple'),
    DOGE: crypto('Dogecoin', 0, 2, 'dogecoin'),
    ADA: crypto('Cardano', 0, 2, 'cardano'),
    SUI: crypto('Sui', 0, 4, 'sui'),
    TON: crypto('Toncoin', 0, 4, 'the-open-network'),
    LINK: crypto('Chainlink', 0, 4, 'chainlink'),
    AVAX: crypto('Avalanche', 0, 4, 'avalanche-2'),
    LTC: crypto('Litecoin', 0, 5, 'litecoin'),
    DOT: crypto('Polkadot', 0, 4, 'polkadot'),
};

// ---------------------------------------------------------------------------
// Writing and reading amounts
// ---------------------------------------------------------------------------
/** "US$ 1.234,56" / "1.234,56 SGD" / "0,0125 BTC"; rupiah exactly as money(). */
export function curMoney(amount: number, cur = 'IDR', withSign = false): string {
    if (cur === 'IDR' || !known(CURRENCIES, cur)) return money(amount, withSign);
    const { min, max } = CURRENCIES[cur];
    const tiny = amount !== 0 && round(amount, max) === 0;   // a very small amount is not shown as nothing
    const text = decimals(amount, min, tiny ? 8 : max);
    const sign = !/[1-9]/.test(text) ? '' : amount < 0 ? '-' : withSign ? '+' : '';
    return sign + (cur === 'USD' ? 'US$' + NBSP + text : text + NBSP + cur);
}

/** Only the number, for an input field: "1.234,5" with every decimal that is kept. */
export const curPlain = (amount: number, cur = 'IDR'): string =>
    cur === 'IDR' || !known(CURRENCIES, cur) ? moneyPlain(amount) : decimals(amount, 0, CURRENCIES[cur].input);

function decimals(n: number, min: number, max: number): string {
    const whole = digits(Math.abs(n)).replaceAll('.', '').length;
    const [left, right = ''] = digits(Math.abs(n), Math.min(max, Math.max(min, 15 - whole))).split(',');   // a computer's number is only exact to 15 digits
    const rest = right.replace(/0+$/, '').padEnd(min, '0');
    return rest ? `${left},${rest}` : left;
}

/**
 * What somebody typed, as an amount in a currency: a number with at most its decimals, or whole yen (parseWhole). "1.234,56" and
 * "1,234.56" are the same; a single comma or point is the decimal sign ("0,5", "0.5") unless it groups thousands: "1.234", as the
 * form writes them, and in money with two decimals "1,234" too. null: nothing, no number, or more than 12 digits.
 */
export function parseAmount(typed: string, cur = 'IDR'): number | null {
    const kept = known(CURRENCIES, cur) ? CURRENCIES[cur].input : 0;
    if (!kept) return parseWhole(typed);
    const s = typed.replace(/[^\d.,]+/g, '').replace(/[.,]+$/, '');
    if (!/\d/.test(s)) return null;
    const dots = s.split('.').length - 1, commas = s.split(',').length - 1;
    let at = s.length;   // where the decimals begin
    if (dots && commas) {
        at = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));   // the last one is the decimal sign
        if (s.split(s[at]).length > 2) return null;
    } else if (!/^[1-9]\d{0,2}(\.\d{3})+$/.test(s) && !(kept < 3 && /^[1-9]\d{0,2}(,\d{3})+$/.test(s))) {
        if (dots + commas > 1) return null;
        if (dots || commas) at = s.search(/[.,]/);
    }
    const whole = s.slice(0, at).replace(/\D+/g, '').replace(/^0+/, ''), rest = s.slice(at).replace(/\D+/g, '');
    return whole.length > 12 ? null : round(Number(`${whole || 0}.${rest || 0}`), kept);
}

/** Why an amount that was typed can't be used. what: 'an amount', 'a fee', ... */
export function moneyError(typed: string, what = 'an amount', cur = 'IDR'): string {
    const unreadable = /\d/.test(typed) && parseAmount(typed, cur) === null;
    if (!unreadable) return t(`Enter ${what} greater than zero.`);
    const long = cur === 'IDR' && typed.replace(/[.,]\d{0,2}$/, '').replace(/\D+/g, '').length > 12;
    return known(CURRENCIES, cur) && CURRENCIES[cur].input && !long   // with decimals: more ways to write it than whole yen
        ? t("Finlora can't read that amount. Write it like {example}.", { example: curMoney(1234.5, cur) })
        : t('That number is too large. The most Finlora can store is {max}.', { max: money(MONEY_MAX) });
}

// ---------------------------------------------------------------------------
// Which account holds what
// ---------------------------------------------------------------------------
/** The user's accounts that aren't rupiah, by their id. opening: the balance they began with, in their currency. */
export async function accountCurrencies(uid: number): Promise<Map<number, { currency: string; opening: number }>> {
    const list = await rows('SELECT account_id, currency, opening FROM account_currency WHERE user_id = ?', [uid]);
    return new Map(list.filter((r) => known(CURRENCIES, r.currency)).map((r) => [r.account_id, { currency: r.currency, opening: r.opening }]));
}

/** The currency of one of the user's accounts ('IDR' also when the account isn't theirs). */
export const accountCurrency = async (uid: number, accountId: number): Promise<string> => (await accountCurrencies(uid)).get(accountId)?.currency ?? 'IDR';

/** Only the rupiah accounts of a list (savings and debts are in rupiah). */
export const rupiahAccounts = <A extends { currency: string }>(accounts: A[]): A[] => accounts.filter((a) => a.currency === 'IDR');

/** Keeps the amounts of an entry in the accounts' own currencies: [account id, amount]. Rupiah accounts have nothing to keep. */
export async function foreignAmountsPut(uid: number, of: 'transaction_id' | 'transfer_id', entryId: number, amounts: [number, number][]): Promise<void> {
    const foreign = await accountCurrencies(uid);
    if (!foreign.size) return;
    await q(`DELETE FROM foreign_amounts WHERE ${of} = ? AND user_id = ?`, [entryId, uid]);
    for (const [accountId, amount] of amounts) {
        if (foreign.has(accountId)) await q(`INSERT INTO foreign_amounts (user_id, account_id, ${of}, amount) VALUES (?, ?, ?, ?)`, [uid, accountId, entryId, round(amount, 8)]);
    }
}

// ---------------------------------------------------------------------------
// Rates
// ---------------------------------------------------------------------------
interface Rate { idr: number; at: string; source: string }
type Rates = Map<string, Rate>;

const FRESH = 600;      // seconds a rate is used before Finlora asks for a new one
const AGAIN = 120;      // never asks more often than this, also when the price list is down
const PATIENCE = 2500;  // milliseconds a page waits for new rates when there are older ones

// (Rates are the same for everybody, so unlike anything about a person they may stay in the server's memory.)
let newest: Rates = new Map();
let asked = 0;                            // when the price list was asked last
let asking: Promise<void> | null = null;  // while it is

const fresh = (rates: Rates): boolean => unixTime() - secondsOf(rates.get('USD')?.at) < FRESH;
const fromDatabase = async (): Promise<Rates> => new Map((await rows(`SELECT DISTINCT ON (currency) currency, idr, source, fetched_at FROM exchange_rates
        WHERE currency <> '*' ORDER BY currency, day DESC`)).map((r: Row) => [r.currency, { idr: r.idr, at: r.fetched_at, source: r.source }]));

/** The newest rate of every currency. Asks the price list first when the last answer is over ten minutes old. */
export const fxRates = perRequest(async (): Promise<Rates> => {
    if (fresh(newest)) return newest;
    newest = await fromDatabase();
    if (fresh(newest) || inTransaction() || (!asking && unixTime() - asked < AGAIN)) return newest;
    asking ??= renew().catch((e) => console.error('Finlora rates: ' + e.message)).finally(() => { asking = null; });
    await (newest.size ? Promise.race([asking, new Promise((done) => setTimeout(done, PATIENCE))]) : asking);
    return newest;
});

async function renew(): Promise<void> {
    asked = unixTime();
    const found = await askPrices(), at = nowText();
    if (!found.size) return;
    // Today's row of each currency is written over until the day ends: one rate per day stays.
    await q(`INSERT INTO exchange_rates (currency, day, idr, source, fetched_at) VALUES ${[...found].map(() => '(?, ?, ?, ?, ?)').join(', ')}
             ON CONFLICT (currency, day) DO UPDATE SET idr = EXCLUDED.idr, source = EXCLUDED.source, fetched_at = EXCLUDED.fetched_at`,
        [...found].flatMap(([cur, [idr, source]]) => [cur, today(), round(idr, 8), source, at]));
    newest = new Map([...newest, ...[...found].map(([cur, [idr, source]]): [string, Rate] => [cur, { idr: round(idr, 8), at, source }])]);
}

/** Asks the price lists what one of each is worth in rupiah: [18387.33, 'Coinbase']. Empty when nobody answers. */
async function askPrices(): Promise<Map<string, [number, string]>> {
    const wanted = Object.keys(CURRENCIES).filter((cur) => cur !== 'IDR'), test = testServer('rates');
    const found = new Map<string, [number, string]>();
    const put = (cur: string, idr: number, source: string): void => { if (plausible(cur, idr)) found.set(cur, [idr, source]); };

    // Coinbase: how much of everything one US dollar buys
    const dollar = (await http((test || 'https://api.coinbase.com') + '/v2/exchange-rates?currency=USD')).data?.data?.rates ?? {};
    for (const cur of wanted) put(cur, Number(dollar.IDR) / (cur === 'USD' ? 1 : Number(dollar[cur])), 'Coinbase');
    const missing = wanted.filter((cur) => !found.has(cur));
    if (!missing.length) return found;

    // CoinGecko, for what is missing: the price of each coin in rupiah. For countries' money the price of one bitcoin in rupiah
    // and in that money: the rate follows from the two.
    const coins = [...new Set(['bitcoin', ...missing.flatMap((cur) => CURRENCIES[cur].coin ?? [])])];
    const moneys = ['idr', ...missing.filter((cur) => !CURRENCIES[cur].coin).map((cur) => cur.toLowerCase())];
    const price = (await http(`${test || 'https://api.coingecko.com'}/api/v3/simple/price?ids=${coins}&vs_currencies=${moneys}`)).data ?? {};
    for (const cur of missing) {
        const { coin } = CURRENCIES[cur];
        put(cur, coin ? Number(price[coin]?.idr) : Number(price.bitcoin?.idr) / Number(price.bitcoin?.[cur.toLowerCase()]), 'CoinGecko');
    }
    return found;
}

/** A broken answer must not turn someone's total into nonsense: a dollar is worth thousands of rupiah. */
function plausible(cur: string, idr: number): boolean {
    const [least, most] = cur === 'USD' ? [5000, 100_000] : CURRENCIES[cur].coin ? [0.01, 1e13] : [0.05, 500_000];
    return idr > least && idr < most;
}

/** The rates of a currency day by day, oldest first. */
const histories = perRequest(() => new Map<string, Promise<Row[]>>());

/** Rupiah for one unit: the newest rate, or for an earlier day the one kept for it (else the nearest known). null: none is known. */
export async function fxRate(cur: string, day?: string): Promise<number | null> {
    if (cur === 'IDR') return 1;
    const now = (await fxRates()).get(cur)?.idr ?? null;
    if (now === null || !day || day >= today()) return now;
    const all = histories();
    if (!all.has(cur)) all.set(cur, rows('SELECT day, idr FROM exchange_rates WHERE currency = ? ORDER BY day', [cur]));
    const history = await all.get(cur)!;
    return (history.findLast((r) => r.day <= day) ?? history[0])?.idr ?? now;
}

/** What an amount is worth in rupiah (on that day; otherwise now), whole when it was converted, or null when no rate is known. */
export async function toRupiah(amount: number, cur: string, day?: string): Promise<number | null> {
    if (cur === 'IDR') return amount;
    const rate = await fxRate(cur, day);
    return rate === null ? null : round(amount * rate);
}

/** "1 USDC = Rp 18.387" (small ones with decimals: "1 JPY = Rp 113,88"), and where and when it is from: "Coinbase, 07:10". */
export async function fxRateText(cur: string): Promise<{ text: string; from: string } | null> {
    const rate = (await fxRates()).get(cur);
    if (!rate) return null;
    const { idr, source, at } = rate;
    return { text: `1 ${cur} = ${idr >= 1000 ? moneyAbout(idr) : 'Rp' + NBSP + digits(idr, idr >= 1 ? 2 : 4)}`, from: `${source}, ${fmtClock(at)}` };
}

/** When an amount can't be valued because no rate was ever received. */
export const fxMissingError = (cur: string): string =>
    t("Finlora can't get the {currency} rate right now, so it can't tell what this is worth in rupiah. Try again in a few minutes.", { currency: cur });

/** The list for choosing a currency: rupiah, then countries' money, then crypto ("SGD · Singapore dollar", "XRP"). */
export function currencyOptions(selected = 'IDR'): Html {
    const option = ([code, c]: [string, Currency]) => html`<option value="${code}"${code === selected && html` selected`}>${c.label === code ? code : `${code} · ${t(c.label)}`}</option>`;
    const all = Object.entries(CURRENCIES);
    return html`${option(['IDR', CURRENCIES.IDR])}
        <optgroup label="${t('Other countries')}">${each(all.filter(([code, c]) => code !== 'IDR' && !c.coin), option)}</optgroup>
        <optgroup label="${t('Crypto')}">${each(all.filter(([, c]) => c.coin), option)}</optgroup>`;
}
