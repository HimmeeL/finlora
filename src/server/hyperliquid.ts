/**
 * The owner's Hyperliquid balance in Finlora, read-only.
 *
 * - One Finlora account has this: the id in config.hyperliquidOwner. Every function here that reads, saves or shows something
 *   asks hyperliquidAllowed() first, so for everybody else it doesn't exist: no page, no button, and a request made by hand does
 *   nothing.
 * - Reading takes nothing but the wallet's public address. Finlora never asks for a private key or a seed phrase, refuses one
 *   that is pasted by mistake, and has no code that signs anything, so it can't trade, transfer or withdraw.
 * - The address is shown shortened, never written to a log and not shared with AI apps (mcp.ts). It goes to one place:
 *   Hyperliquid's public API.
 *
 * Amounts are in USDC, as Hyperliquid counts them; rupiah follows from Finlora's USDC rate. The total is Hyperliquid's own
 * account value (its Portfolio page): perps with their open profit or loss, spot, vaults and staking. Sub-accounts aren't part
 * of that figure, so Finlora adds them.
 */
import { config, testServer } from './config.ts';
import { perRequest } from './ctx.ts';
import { curMoney, toRupiah } from './currency.ts';
import { inTransaction, q, row, transaction, type Row } from './db.ts';
import { sum } from './finance.ts';
import { each, html, type Html } from './html.ts';
import { fromJson, http } from './http.ts';
import { fmtClock, t } from './i18n.ts';
import { money } from './money.ts';
import { monthBounds, nowText, secondsOf, shiftMonth, unixTime, ym, yearMonth } from './time.ts';
import { callout, figureEms } from './ui.ts';

const FRESH = 120;   // seconds a balance is shown before Finlora reads it again
const AGAIN = 60;    // never reads more often than this, also when Hyperliquid doesn't answer
const OLD = 900;     // a balance older than this is marked as old
const SUBS = 10;     // sub-accounts that are added up

/** What the total is made of. 'trading': accounts where Hyperliquid keeps spot and perps in one balance. */
const PARTS: Record<string, string> = {
    trading: 'Spot and perps',
    perps: 'Perps',
    spot: 'Spot and other',
    vaults: 'Vaults',
    staking: 'Staking',
    subs: 'Sub-accounts',
};

/** What Finlora keeps of an answer, in USDC. */
interface Reading {
    total: number;
    /** Together the total; {} when it can't be split. */
    parts: Record<string, number>;
    /** Profit or loss over 24 hours and 30 days. */
    day: number; month: number;
    /** What it was worth at past month ends: { '2026-11': [seconds off, USDC] } */
    history: Record<string, [off: number, value: number]>;
}
/** idr: in rupiah, null while no USDC rate is known. at: when Hyperliquid gave this answer. old: it isn't answering, this is the last known balance. */
export interface Wallet extends Reading { idr: number | null; at: string; old: boolean }

/** Is this the one account that may use it? */
export const hyperliquidAllowed = (uid: number): boolean => config.hyperliquidOwner > 0 && uid === config.hyperliquidOwner;
/** The wallet that is connected. */
export const hyperliquidLink = async (uid: number): Promise<Row | null> => hyperliquidAllowed(uid) ? row('SELECT * FROM hyperliquid_links WHERE user_id = ?', [uid]) : null;

const read = perRequest(() => new Map<number, Promise<Wallet | null>>());
/** The money on Hyperliquid, or null when no wallet is connected (always null for others). Reads it again when the last answer is over two minutes old. */
export function hyperliquidBalance(uid: number): Promise<Wallet | null> {
    if (!read().has(uid)) read().set(uid, balance(uid));
    return read().get(uid)!;
}
async function balance(uid: number): Promise<Wallet | null> {
    const link = await hyperliquidLink(uid);
    if (!link) return null;
    let now: Reading | null = fromJson(link.snapshot), at: string = link.fetched_at;
    const age = (moment: string): number => Math.abs(unixTime() - secondsOf(moment));
    if (age(at) > FRESH && age(link.checked_at) > AGAIN && !inTransaction()
        // two pages opening together read once: whoever moves checked_at goes
        && await q('UPDATE hyperliquid_links SET checked_at = ? WHERE id = ? AND checked_at = ?', [nowText(), link.id, link.checked_at])) {
        const read = await readWallet(link.address, now?.history);
        if (read) {
            [now, at] = [read, nowText()];
            await q('UPDATE hyperliquid_links SET snapshot = ?, fetched_at = ? WHERE id = ? AND address = ?', [JSON.stringify(read), at, link.id, link.address]);
        }
    }
    return now && { ...now, idr: await toRupiah(now.total, 'USDC'), at, old: age(at) > OLD };
}

/** What it was worth in USDC at the end of a past month ('2026-11'), or null when that isn't known. */
export const hyperliquidAtMonthEnd = async (uid: number, month: string): Promise<number | null> => (await hyperliquidBalance(uid))?.history[month]?.[1] ?? null;

/** Connect a wallet, after asking Hyperliquid about it. Returns what is wrong, or null when it is done. */
export async function hyperliquidConnect(uid: number, typed: string): Promise<string | null> {
    if (!hyperliquidAllowed(uid)) throw new Error('Hyperliquid is only for the owner of this Finlora');
    const address = typed.trim().toLowerCase();
    if (/^(0x)?[0-9a-f]{64}$/.test(address) || /^[a-z]+(\s+[a-z]+){11,}$/.test(address)) return textSecret();
    if (!/^0x[0-9a-f]{40}$/.test(address)) return textAddress();
    const role = (await ask({ role: ['userRole', address] })).role?.role;
    if (role === 'missing') return t("Hyperliquid doesn't know this address. Check it for a typing mistake.");
    if (role === 'agent') return t('That is the address of an API wallet, which holds no money. Use the address of your main account.');
    if (role === 'vault') return t('That is the address of a vault. Use the address of your main account: your share in vaults is counted there.');
    const now = role === 'user' || role === 'subAccount' ? await readWallet(address) : null;
    if (!now) return t("Hyperliquid isn't answering right now. Try again in a few minutes.");
    await transaction(async () => {
        await q('DELETE FROM hyperliquid_links WHERE user_id = ?', [uid]);
        await q('INSERT INTO hyperliquid_links (user_id, address, snapshot, fetched_at, checked_at, created_at) VALUES (?, ?, ?, ?, ?, ?)', [uid, address, JSON.stringify(now), nowText(), nowText(), nowText()]);
    });
    return null;
}
export const textSecret = (): string => t("That looks like a private key or seed phrase. Finlora never needs it, and nothing was saved. Don't paste it anywhere: whoever has it can take your money.");
export const textAddress = (): string => t("That isn't a wallet address. It starts with 0x, followed by 40 characters (0-9 and a-f).");

/** Forget the wallet and everything that was read from it. */
export const hyperliquidDisconnect = async (uid: number): Promise<boolean> => hyperliquidAllowed(uid) && await q('DELETE FROM hyperliquid_links WHERE user_id = ?', [uid]) > 0;

/** "0x1a2b…9f0e": enough to recognise it. */
export const shortAddress = (address: string): string => address.slice(0, 6) + '…' + address.slice(-4);

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------
/** null when Hyperliquid doesn't answer or a part of the total is missing. known: month ends read earlier. */
async function readWallet(address: string, known: Reading['history'] = {}): Promise<Reading | null> {
    const a = await ask({
        value: ['portfolio', address], subs: ['subAccounts', address], mode: ['userAbstraction', address],
        perps: ['clearinghouseState', address], vaults: ['userVaultEquities', address], staking: ['delegatorSummary', address],
    });
    const main = portfolio(a.value);
    if (!main || a.subs === undefined) return null;
    const staked = sum(['delegated', 'undelegated', 'totalPendingWithdrawal'].map((k) => number(a.staking?.[k]) ?? 0));
    const others: string[] = (Array.isArray(a.subs) ? a.subs : []).slice(0, SUBS).map((s) => String(s?.subAccountUser ?? '').toLowerCase()).filter((s) => /^0x[0-9a-f]{40}$/.test(s));
    const b = await ask({ ...Object.fromEntries(others.map((other, i) => ['sub' + i, ['portfolio', other]])), ...(staked > 0 && { prices: ['allMids', null] }) });
    const subs = others.map((_, i) => portfolio(b['sub' + i]));
    if (subs.includes(null)) return null;   // a total without this sub-account would be wrong

    const all = [main, ...subs as Portfolio[]], history: Reading['history'] = {};
    for (const month of Object.keys(main.history)) {
        const ends = all.map((one) => one.history[month]);
        history[month] = [Math.max(...ends.map(([off]) => off)), sum(ends.map(([, value]) => value))];
    }
    for (const [month, end] of Object.entries(known)) if (!history[month] || end[0] < history[month][0]) history[month] = end;   // the reading closest to each month end stays
    const parts = split(main.total, a, staked > 0 ? staked * (number(b.prices?.['@107']) ?? NaN) : 0);
    if (Object.keys(parts).length && subs.length) parts.subs = sum(all.slice(1).map((one) => one.total));
    return {
        total: sum(all.map((one) => one.total)), day: sum(all.map((one) => one.day)), month: sum(all.map((one) => one.month)), parts,
        history: Object.fromEntries(Object.entries(history).sort(([x], [y]) => x < y ? 1 : -1).slice(0, 24)),
    };
}

/**
 * Split the account value. Vaults, staking and (when kept apart) perps are counted one by one and the rest is spot, so the parts
 * always add up to the total. {} when an answer is missing or doesn't fit.
 */
function split(total: number, a: Record<string, any>, staking: number): Record<string, number> {
    if (!Array.isArray(a.vaults) || !a.staking || Number.isNaN(staking)) return {};
    const parts: Record<string, number> = { vaults: sum(a.vaults.map((v) => number(v?.equity) ?? 0)), staking };
    const apart = ['default', 'disabled', 'dexAbstraction'].includes(a.mode);   // spot and perps kept apart
    if (apart) {
        const perps = number(a.perps?.marginSummary?.accountValue);
        if (perps === null) return {};
        parts.perps = perps;
    }
    let left = total - sum(Object.values(parts));
    if (left < 0) {   // prices moved between two answers: take it off the biggest part
        if (-left > Math.max(1, total * .03)) return {};
        const biggest = Object.keys(parts).reduce((x, y) => parts[y] > parts[x] ? y : x);
        parts[biggest] += left;
        left = 0;
    }
    return { ...parts, [apart ? 'spot' : 'trading']: left };
}

type Portfolio = Omit<Reading, 'parts'>;
/** A 'portfolio' answer: [['day', { accountValueHistory: [[milliseconds, "12.5"], ...], pnlHistory: [...] }], ['week', ...], ...]. null when it isn't one. */
function portfolio(answer: any): Portfolio | null {
    const periods = new Map<string, any>((Array.isArray(answer) ? answer : []).filter((pair): pair is [string, any] => Array.isArray(pair)));
    const points = (period: string, what: string): [at: number, value: number][] => {
        const list = periods.get(period)?.[what];
        return (Array.isArray(list) ? list : []).flatMap((p): [number, number][] => {
            const at = number(p?.[0]) ?? NaN, value = number(p?.[1]);
            return value === null || Number.isNaN(at) ? [] : [[Math.trunc(at / 1000), value]];
        }).sort((x, y) => x[0] - y[0]);
    };
    const day = points('day', 'accountValueHistory');
    if (!day.length) return null;
    const values = [...day, ...['week', 'month', 'allTime'].flatMap((period) => points(period, 'accountValueHistory'))], first = Math.min(...values.map(([at]) => at));
    const history: Reading['history'] = {};
    for (let i = 1; i <= 12; i++) {
        const [y, m] = shiftMonth(...yearMonth(), -i), end = secondsOf(monthBounds(y, m)[1] + ' 23:59:59');
        let best: [number, number] = [0, 0];   // before the first reading there was nothing
        if (end >= first) best = values.reduce((near, [at, value]) => Math.abs(at - end) < near[0] ? [Math.abs(at - end), value] : near, [Infinity, 0]);
        history[ym(y, m)] = best;
    }
    return { total: day.at(-1)![1], day: points('day', 'pnlHistory').at(-1)?.[1] ?? 0, month: points('month', 'pnlHistory').at(-1)?.[1] ?? 0, history };
}

/** Hyperliquid writes numbers as text: "12.5" is 12.5; anything that isn't a sensible number is null. (A moment in milliseconds is one too.) */
function number(v: unknown): number | null {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
    return Number.isFinite(n) && Math.abs(n) < 1e13 ? n : null;
}

/**
 * Questions to Hyperliquid's info API, all at the same time: name: [type, address or null]. Back come the answers by name; one
 * that failed is left out (null is a real answer: no sub-accounts).
 */
async function ask(questions: Record<string, [type: string, address: string | null]>): Promise<Record<string, any>> {
    const server = testServer('hyperliquid') || 'https://api.hyperliquid.xyz';
    const answers = await Promise.all(Object.entries(questions).map(async ([name, [type, user]]) => {
        const { status, body, data } = await http(server + '/info', { json: { type, ...(user !== null && { user }) }, seconds: 6 });
        if (status === 200 && (data !== null || body.trim() === 'null')) return [[name, data]];
        if (status !== 0) console.error(`Finlora Hyperliquid: ${type} gave HTTP ${status}${status === 200 ? ' without JSON' : ''}`);   // (0: no answer at all, http() has said so)
        return [];
    }));
    return Object.fromEntries(answers.flat());
}

// ---------------------------------------------------------------------------
// Showing it (Accounts and Settings)
// ---------------------------------------------------------------------------
/** The balance, what it is worth in rupiah, what it is made of and how it did. */
export function hyperliquidFigures(w: Wallet): Html {
    const parts = Object.keys(PARTS).filter((k) => Math.abs(w.parts[k] ?? 0) >= .005);
    return html`<div class="acc-card__main">
                <span class="text-xs text-3 fw-600">${t('Balance')}</span>
                <div class="acc-card__balance num${w.total < 0 && ' text-expense'}"${figureEms(curMoney(w.total, 'USDC'))}>${curMoney(w.total, 'USDC')}</div>
                <span class="text-sm text-2 fw-600 num">${w.idr === null ? t('No {currency} rate yet, so it is not in your total.', { currency: 'USDC' }) : '≈ ' + money(w.idr)}</span>
            </div>
            <div class="acc-card__figures">
            ${parts.length > 0 && html`<dl class="figures num">${parts.map((k) => html`<div><dt>${t(PARTS[k])}</dt><dd>${curMoney(w.parts[k], 'USDC')}</dd></div>`)}</dl>`}
            <dl class="figures num">${each({ 'Profit or loss, 24 hours': w.day, 'Profit or loss, 30 days': w.month }, (n, label) =>
        html`<div><dt>${t(label)}</dt><dd class="${n >= .005 ? 'text-income' : n <= -.005 && 'text-expense'}">${curMoney(n, 'USDC', true)}</dd></div>`)}</dl>
            </div>
            ${w.old && callout('warning', 'cloud-off', t("Hyperliquid isn't answering right now. This is the balance from {time}.", { time: fmtClock(w.at) }))}`;
}
