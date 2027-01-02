/**
 * Finlora's money maths: the only place where a figure is worked out (what may be saved: entries.ts).
 *
 * Pages never compute balances, totals or progress on their own: they call the functions below, so the dashboard, accounts,
 * budgets, savings and debts always agree with each other. A balance is never kept anywhere; it follows from what was written
 * down.
 *
 * What an entry does to an account:
 *   transactions   income +amount | expense -amount | adjustment +amount (signed)
 *   transfers      from_account -amount | to_account +amount
 *   savings        deposit -amount (from the account) | withdraw +amount (back to it)
 *   debts          debt: principal/addition +, payment -
 *                  receivable: principal/addition -, payment +
 * Only what is dated up to asOf (today, unless said otherwise) counts toward a balance.
 *
 * Accounts in another currency (currency.ts): their balance and movements are in their own currency; every total across
 * accounts, and everything about income and spending, is in rupiah.
 */
import { DB_INT_MAX, url } from './ctx.ts';
import { accountCurrencies, accountCurrency, fxRate, toRupiah } from './currency.ts';
import { likeParam, q, row, rows, sqlOrder, type Row } from './db.ts';
import { hyperliquidAtMonthEnd, hyperliquidBalance } from './hyperliquid.ts';
import { dataNamesMatching, monthName, sortByShownName, t } from './i18n.ts';
import { clean, minus, round } from './money.ts';
import { addDays, dayOf, daysIn, daysUntil, monthBounds, nowText, shiftMonth, today, ym, yearMonth } from './time.ts';

export function sum(all: Iterable<number>): number {
    let s = 0, size = 0;
    for (const n of all) { s += n; size = Math.max(size, Math.abs(s), Math.abs(n)); }
    return clean(s, size);
}

// ---------------------------------------------------------------------------
// The ledger
// ---------------------------------------------------------------------------
/** One movement of one account: a row of ledgerSql(). */
export interface Movement {
    src: 'tx' | 'transfer' | 'saving' | 'debt'; ref_id: number; date: string; created_at: string;
    account_id: number; other_account_id: number | null;
    /** In the account's own currency. */
    delta: number;
    kind: string; title: string;
    /** What the person wrote with it, and for the fee of a transfer: that transfer. */
    note: string | null; fee_of: number | null;
    category_id: number | null; category: string | null; color: string | null; icon: string | null; goal_id: number | null; debt_id: number | null;
    /** Only for people with accounts in other currencies: the same in rupiah, as recorded, and what the other account of a transfer got or gave. */
    rp?: number; other_amount?: number | null;
}

/** Every money movement that touches an account, one row for each account it touches (see Movement): [sql, params]. */
export async function ledgerSql(uid: number): Promise<[sql: string, params: number[]]> {
    const foreign = (await accountCurrencies(uid)).size > 0, more = (sql: string): string => foreign ? sql : '';
    const tx = foreign ? 'COALESCE(fa.amount, t.amount)' : 't.amount';
    const out = foreign ? 'COALESCE(fo.amount, tr.amount)' : 'tr.amount', back = foreign ? 'COALESCE(fi.amount, tr.amount)' : 'tr.amount';
    const both = more(`LEFT JOIN foreign_amounts fo ON fo.transfer_id = tr.id AND fo.account_id = tr.from_account_id
                       LEFT JOIN foreign_amounts fi ON fi.transfer_id = tr.id AND fi.account_id = tr.to_account_id`);
    // The first part says which type each column has.
    return [`
        SELECT 'tx' AS src, t.id AS ref_id, t.date, t.created_at, t.account_id, CAST(NULL AS INTEGER) AS other_account_id,
               CASE t.type WHEN 'expense' THEN -${tx} ELSE ${tx} END AS delta,
               t.type AS kind,
               COALESCE(NULLIF(t.description, ''), c.name, CASE t.type WHEN 'adjustment' THEN 'Balance adjustment' ELSE 'Uncategorized' END) AS title,
               t.description AS note, t.transfer_id AS fee_of, t.category_id, c.name AS category, c.color, c.icon, CAST(NULL AS INTEGER) AS goal_id, CAST(NULL AS INTEGER) AS debt_id
               ${more(", CASE t.type WHEN 'expense' THEN -t.amount ELSE t.amount END AS rp, CAST(NULL AS NUMERIC(28, 8)) AS other_amount")}
          FROM transactions t
          LEFT JOIN categories c ON c.id = t.category_id
          ${more('LEFT JOIN foreign_amounts fa ON fa.transaction_id = t.id')}
         WHERE t.user_id = ?
        UNION ALL
        SELECT 'transfer', tr.id, tr.date, tr.created_at, tr.from_account_id, tr.to_account_id,
               -${out}, 'transfer_out', COALESCE(NULLIF(tr.description, ''), 'Transfer'), tr.description, NULL,
               NULL, NULL, NULL, NULL, NULL, NULL ${more(`, -tr.amount, ${back}`)}
          FROM transfers tr ${both} WHERE tr.user_id = ?
        UNION ALL
        SELECT 'transfer', tr.id, tr.date, tr.created_at, tr.to_account_id, tr.from_account_id,
               ${back}, 'transfer_in', COALESCE(NULLIF(tr.description, ''), 'Transfer'), tr.description, NULL,
               NULL, NULL, NULL, NULL, NULL, NULL ${more(`, tr.amount, ${out}`)}
          FROM transfers tr ${both} WHERE tr.user_id = ?
        UNION ALL
        SELECT 'saving', se.id, se.date, se.created_at, se.account_id, NULL,
               CASE se.type WHEN 'deposit' THEN -se.amount ELSE se.amount END,
               'savings_' || se.type, g.name, se.note, NULL,
               NULL, NULL, g.color, g.icon, g.id, NULL ${more(", CASE se.type WHEN 'deposit' THEN -se.amount ELSE se.amount END, NULL")}
          FROM savings_entries se
          JOIN savings_goals g ON g.id = se.goal_id
         WHERE se.user_id = ? AND se.account_id IS NOT NULL
        UNION ALL
        SELECT 'debt', de.id, de.date, de.created_at, de.account_id, NULL,
               CASE WHEN (d.type = 'debt') = (de.kind <> 'payment') THEN de.amount ELSE -de.amount END,
               d.type || '_' || de.kind, d.person_name, de.note, NULL,
               NULL, NULL, NULL, NULL, NULL, d.id ${more(", CASE WHEN (d.type = 'debt') = (de.kind <> 'payment') THEN de.amount ELSE -de.amount END, NULL")}
          FROM debt_entries de
          JOIN debts d ON d.id = de.debt_id
         WHERE de.user_id = ? AND de.account_id IS NOT NULL`, [uid, uid, uid, uid, uid]];
}

/** The place of a movement on the Transactions page, and the way to it: there app.ts opens its details. */
export const entryId = (r: Pick<Movement, 'src' | 'ref_id'>): string => `entry-${r.src}-${r.ref_id}`;
export const entryUrl = (r: Pick<Movement, 'src' | 'ref_id' | 'date'>): string => url('/transactions', { month: r.date.slice(0, 7) }) + '#' + entryId(r);

const KINDS: Record<string, string> = {
    income: 'Income',
    expense: 'Expense',
    adjustment: 'Balance adjustment',
    transfer_out: 'Transfer out',
    transfer_in: 'Transfer in',
    savings_deposit: 'Moved to savings',
    savings_withdraw: 'Taken from savings',
    debt_principal: 'Borrowed',
    debt_addition: 'Borrowed more',
    debt_payment: 'Debt repayment',
    receivable_principal: 'Lent out',
    receivable_addition: 'Lent more',
    receivable_payment: 'Repayment received',
};
/** What people call a kind of movement, in the chosen language. */
export const ledgerKindLabel = (kind: string): string => t(KINDS[kind] ?? kind);

// ---------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------
export const ACCOUNT_TYPES: Record<string, { label: string; icon: string; color: string }> = {
    bank: { label: 'Bank', icon: 'building-bank', color: 'blue' },
    ewallet: { label: 'E-wallet', icon: 'device-mobile', color: 'violet' },
    cash: { label: 'Cash', icon: 'cash', color: 'lime' },
    investment: { label: 'Investment', icon: 'chart-line', color: 'pink' },
    other: { label: 'Other', icon: 'wallet', color: 'amber' },
};

export interface Account {
    id: number; name: string; type: string; type_label: string; type_icon: string; color: string; note: string | null; is_archived: number;
    initial_balance: number; created_at: string;
    /** opening and balance are in this currency; balance_rp is in rupiah, null when no rate is known. */
    currency: string; opening: number; balance: number; balance_rp: number | null;
}

/** The balance of every account of the user (archived ones too), in the account's own currency, by its id. */
export async function accountBalances(uid: number, asOf = today()): Promise<Map<number, number>> {
    const [ledger, params] = await ledgerSql(uid);
    const list = await rows(`SELECT a.id, COALESCE(ac.opening, a.initial_balance) + COALESCE(m.delta, 0) AS balance
              FROM accounts a
              LEFT JOIN account_currency ac ON ac.account_id = a.id
              LEFT JOIN (SELECT account_id, SUM(delta) AS delta FROM (${ledger}) l WHERE l.date <= ? GROUP BY account_id) m ON m.account_id = a.id
             WHERE a.user_id = ?`, [...params, asOf, uid]);
    return new Map(list.map((r) => [r.id, r.balance]));
}

/** The balance of one account. */
export const accountBalance = async (uid: number, accountId: number, asOf = today()): Promise<number> => (await accountBalances(uid, asOf)).get(accountId) ?? 0;

/** The user's accounts with their balances, by name; archived ones, if they are wanted, at the end. */
export async function accountsWithBalance(uid: number, withArchived = false, asOf = today()): Promise<Account[]> {
    const balances = await accountBalances(uid, asOf), foreign = await accountCurrencies(uid), all: Account[] = [];
    for (const a of await rows(`SELECT * FROM accounts WHERE user_id = ? ${withArchived ? '' : 'AND is_archived = 0'} ORDER BY is_archived, name`, [uid])) {
        const { currency, opening } = foreign.get(a.id) ?? { currency: 'IDR', opening: a.initial_balance };
        const balance = balances.get(a.id) ?? opening, type = ACCOUNT_TYPES[a.type] ?? ACCOUNT_TYPES.other;
        all.push({ ...a, currency, opening, balance, balance_rp: await toRupiah(balance, currency, asOf), type_label: t(type.label), type_icon: type.icon } as Account);
    }
    return sortByShownName(all, 'name', ['is_archived']);
}

/**
 * All account balances together, in rupiah (archived accounts too, so nothing disappears). Money in a currency without any known
 * rate is left out: see unvaluedCurrencies().
 */
export async function totalBalance(uid: number, asOf = today()): Promise<number> {
    let total = 0;
    for (const [id, balance] of await accountBalances(uid, asOf)) total += await toRupiah(balance, await accountCurrency(uid, id), asOf) ?? 0;
    return total;
}

/** Currencies the user has money in that have no known rate yet, so no total counts them: ['BTC']. */
export async function unvaluedCurrencies(uid: number): Promise<string[]> {
    const used = new Set([...(await accountCurrencies(uid)).values()].map((a) => a.currency)), unvalued: string[] = [];
    if (await hyperliquidBalance(uid)) used.add('USDC');
    for (const cur of used) if (await fxRate(cur) === null) unvalued.push(cur);
    return unvalued;
}

export interface Place { key: string; label: string; icon: string; color: string; total: number }
/**
 * Where the money is, in rupiah: one row per account type in use, then archived accounts that still hold something, then the
 * owner's Hyperliquid. Accounts and the Dashboard both show these, so they always agree; together they are netWorth().money.
 */
export async function moneyByType(uid: number): Promise<Place[]> {
    const all = await accountsWithBalance(uid, true), inUse = all.filter((a) => !a.is_archived);
    const total = (list: Account[]): number => sum(list.map((a) => a.balance_rp ?? 0));
    const places = Object.entries(ACCOUNT_TYPES).flatMap(([key, type]): Place[] => {
        const list = inUse.filter((a) => a.type === key);
        return list.length ? [{ key, label: t(type.label), icon: type.icon, color: type.color, total: total(list) }] : [];
    });
    const archived = total(all.filter((a) => a.is_archived));
    if (Math.abs(archived) >= 1) places.push({ key: 'archived', label: t('Archived'), icon: 'archive', color: 'slate', total: archived });
    const wallet = await hyperliquidBalance(uid);
    if (wallet) places.push({ key: 'hyperliquid', label: 'Hyperliquid', icon: 'chart-candle', color: 'teal', total: wallet.idr ?? 0 });
    return places;
}

/** What is shown with a movement. scheduled: its day is still to come. */
export interface Shown extends Movement { scheduled: boolean; kind_label: string }
const shown = (r: Row): Shown => ({ ...r as Movement, scheduled: r.date > today(), kind_label: ledgerKindLabel(r.kind) });

/**
 * The history of one account, newest first, with its balance after each movement. What is still to come is in it too, but the
 * balance "today" never counts it.
 */
export async function accountActivity(uid: number, accountId: number, limit = 200): Promise<(Shown & { running: number })[]> {
    const account = await owned('accounts', accountId, uid);
    if (!account) return [];
    const [ledger, params] = await ledgerSql(uid);
    let running: number = (await accountCurrencies(uid)).get(accountId)?.opening ?? account.initial_balance;
    const list = await rows(`SELECT * FROM (${ledger}) l WHERE l.account_id = ? ORDER BY l.date, l.created_at, l.ref_id`, [...params, accountId]);
    return list.map((r) => ({ ...shown(r), running: running += r.delta })).reverse().slice(0, limit);
}

/** An entry with its account; a transfer is there once, as what left the first account. */
export type Entered = Movement & { account_name: string; account_color: string; other_account_name: string | null };
/** The entries of all accounts that a rule about the ledger (l) holds for, newest first. */
export async function entriesWhere(uid: number, rule: string, values: unknown[], limit: number): Promise<Entered[]> {
    const [ledger, params] = await ledgerSql(uid);
    return await rows(`SELECT l.*, a.name AS account_name, a.color AS account_color, oa.name AS other_account_name
              FROM (${ledger}) l
              JOIN accounts a ON a.id = l.account_id
              LEFT JOIN accounts oa ON oa.id = l.other_account_id
             WHERE l.kind <> 'transfer_in' AND ${rule}
             ORDER BY l.date DESC, l.created_at DESC, l.ref_id DESC LIMIT ?`, [...params, ...values, limit]) as Entered[];
}

/** The latest ones, up to today. */
export async function recentActivity(uid: number, limit = 8): Promise<(Shown & Entered & { currency: string })[]> {
    const foreign = await accountCurrencies(uid);
    return (await entriesWhere(uid, 'l.date <= ?', [today()], limit)).map((r) => ({ ...r, ...shown(r), currency: foreign.get(r.account_id)?.currency ?? 'IDR' }));
}

/** What is looked for between two days; what is '', 0 or left out may be anything. type "other": savings, debts and balance adjustments. */
export interface Search { from: string; to: string; type?: string; account?: number; category?: number; text?: string }
export function findEntries(uid: number, { from, to, type, account, category, text }: Search, limit: number): Promise<Entered[]> {
    const rules = ['l.date BETWEEN ? AND ?'], values: unknown[] = [from, to];
    const only = (rule: string, ...its: unknown[]): void => { rules.push(rule); values.push(...its); };
    if (type === 'income' || type === 'expense') only('l.kind = ?', type);
    if (type === 'transfer') only("l.kind = 'transfer_out'");
    if (type === 'other') only("(l.src IN ('saving', 'debt') OR l.kind = 'adjustment')");
    if (account) only('(l.account_id = ? OR l.other_account_id = ?)', account, account);
    if (category) only('l.category_id = ?', category);
    if (text) {
        // Finlora's own names are kept in English: they are also found by the name that is shown ("makan").
        const names = dataNamesMatching(text), like = likeParam(text);
        only("(LOWER(l.title) LIKE ? ESCAPE '!' OR LOWER(l.category) LIKE ? ESCAPE '!' OR l.title = ANY(?) OR l.category = ANY(?))", like, like, names, names);
    }
    return entriesWhere(uid, rules.join(' AND '), values, limit);
}

/** What was paid for each of these transfers, and which account paid it; the amount is in the money of that account. */
export interface TransferFee { amount: number; account_id: number }
export async function transferFees(uid: number, transferIds: number[]): Promise<Map<number, TransferFee>> {
    const list = await rows(`SELECT t.transfer_id, t.account_id, SUM(COALESCE(f.amount, t.amount)) AS amount FROM transactions t LEFT JOIN foreign_amounts f ON f.transaction_id = t.id
             WHERE t.user_id = ? AND t.transfer_id = ANY(?) GROUP BY t.transfer_id, t.account_id`, [uid, transferIds]);
    return new Map(list.map(({ transfer_id, amount, account_id }) => [transfer_id, { amount, account_id }]));
}

/** The balance at the end of each of the last days, by day: from what it is now, and what moved on each day. */
export function daysBack(moved: Map<string, number>, now: number, days: number): Map<string, number> {
    const all = Array.from({ length: days }, (_, i) => addDays(today(), i + 1 - days));
    let run = now - sum(all.map((day) => moved.get(day) ?? 0));
    return new Map(all.map((day) => [day, run += moved.get(day) ?? 0]));
}

/** What happened lately in an account. days: its balance at the end of each of the last days; money_in and money_out: this month. */
export interface Lately { days: Map<string, number>; money_in: number; money_out: number }
/** For all of these accounts, in one query, by their id. */
export async function accountsLately(uid: number, accounts: Account[], days = 30): Promise<Map<number, Lately>> {
    const [from, to] = monthBounds(...yearMonth()), first = addDays(today(), 1 - days);
    const [ledger, params] = await ledgerSql(uid);
    const list = await rows(`SELECT l.account_id, l.date, COALESCE(SUM(CASE WHEN l.delta > 0 THEN l.delta END), 0) AS money_in, COALESCE(SUM(CASE WHEN l.delta < 0 THEN -l.delta END), 0) AS money_out
              FROM (${ledger}) l WHERE l.date BETWEEN ? AND ? GROUP BY l.account_id, l.date`, [...params, from < first ? from : first, to]);
    return new Map(accounts.map((a) => {
        const its = list.filter((r) => r.account_id === a.id), month = its.filter((r) => r.date >= from);
        return [a.id, {
            days: daysBack(new Map(its.map((r) => [r.date, r.money_in - r.money_out])), a.balance, days),
            money_in: sum(month.map((r) => r.money_in)), money_out: sum(month.map((r) => r.money_out)),
        }];
    }));
}

/** The accounts that something belongs to: they can't be deleted, only archived. */
export async function accountsWithHistory(uid: number): Promise<Set<number>> {
    const [ledger, params] = await ledgerSql(uid);
    return new Set((await rows(`SELECT DISTINCT account_id FROM (${ledger}) l`, params)).map((r) => r.account_id));
}

// ---------------------------------------------------------------------------
// Income and expenses (transactions of these two types only)
// ---------------------------------------------------------------------------
/** savings_rate: how much of the income was kept, in percent (null: there was none). */
export interface Totals { income: number; expense: number; net: number; count: number; incomes: number; savings_rate: number | null }

export async function periodTotals(uid: number, from: string, to: string): Promise<Totals> {
    const { income, expense, count, incomes } = await row(`SELECT COALESCE(SUM(CASE WHEN type = 'income' THEN amount END), 0) AS income,
                   COALESCE(SUM(CASE WHEN type = 'expense' THEN amount END), 0) AS expense, COUNT(*) AS count, COUNT(CASE WHEN type = 'income' THEN 1 END) AS incomes
              FROM transactions WHERE user_id = ? AND type IN ('income', 'expense') AND date BETWEEN ? AND ?`, [uid, from, to]) as Row;
    return { income, expense, net: minus(income, expense), count, incomes, savings_rate: income > 0 ? (income - expense) / income * 100 : null };
}
export const monthTotals = (uid: number, year: number, month: number): Promise<Totals> => periodTotals(uid, ...monthBounds(year, month));

export interface MonthOf { ym: string; year: number; month: number; label: string; income: number; expense: number; net: number }
/** The last months up to this one. What is dated later than today counts once its day comes. */
export async function monthlySeries(uid: number, months: number, year: number, month: number): Promise<MonthOf[]> {
    const start = shiftMonth(year, month, 1 - months), end = monthBounds(year, month)[1];
    const found = new Map((await rows(`SELECT TO_CHAR(date, 'YYYY-MM') AS ym, SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END) AS income,
                          SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END) AS expense
                     FROM transactions WHERE user_id = ? AND type IN ('income', 'expense') AND date BETWEEN ? AND ?
                    GROUP BY TO_CHAR(date, 'YYYY-MM')`, [uid, monthBounds(...start)[0], end < today() ? end : today()])).map((r) => [r.ym, r]));
    return Array.from({ length: months }, (_, i) => {
        const [y, m] = shiftMonth(...start, i), { income = 0, expense = 0 } = found.get(ym(y, m)) ?? {};
        return { ym: ym(y, m), year: y, month: m, label: monthLabel(y, m, i === 0), income, expense, net: minus(income, expense) };
    });
}
/** Nov, Dec, Jan 27, Feb: the year only where it begins (and with the first one). */
const monthLabel = (year: number, month: number, first: boolean): string => monthName(month, true) + (month === 1 || first ? ' ' + String(year).slice(2) : '');

export interface Slice { category_id: number | null; name: string; color: string; icon: string; total: number; count: number; share: number }
/** What each category adds up to in a period, the largest first, with its share of everything in percent. */
export async function categoryBreakdown(uid: number, type: 'income' | 'expense', from: string, to: string): Promise<Slice[]> {
    const list = await rows(`SELECT t.category_id, COALESCE(c.name, 'Uncategorized') AS name, COALESCE(c.color, 'slate') AS color, COALESCE(c.icon, 'tag') AS icon,
                   SUM(t.amount) AS total, COUNT(*) AS count
              FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
             WHERE t.user_id = ? AND t.type = ? AND t.date BETWEEN ? AND ?
             GROUP BY t.category_id, c.name, c.color, c.icon ORDER BY total DESC`, [uid, type, from, to]) as Slice[];
    const all = sum(list.map((r) => r.total));
    return list.map((r) => ({ ...r, share: all > 0 ? r.total / all * 100 : 0 }));
}

/** What was spent on each day of a period; days without spending aren't in it. */
export const dailyExpense = async (uid: number, from: string, to: string): Promise<Map<string, number>> =>
    new Map((await rows("SELECT date, SUM(amount) AS total FROM transactions WHERE user_id = ? AND type = 'expense' AND date BETWEEN ? AND ? GROUP BY date", [uid, from, to]))
        .map((r) => [r.date, r.total]));

/** Income and spending of every day of a period, 0 for the days without any. */
export async function dailySums(uid: number, from: string, to: string): Promise<Record<'income' | 'expense', Map<string, number>>> {
    const out = { income: new Map<string, number>(), expense: new Map<string, number>() };
    for (let day = from; day <= to; day = addDays(day, 1)) { out.income.set(day, 0); out.expense.set(day, 0); }
    for (const r of await rows(`SELECT date, type, SUM(amount) AS total FROM transactions
            WHERE user_id = ? AND type IN ('income', 'expense') AND date BETWEEN ? AND ? GROUP BY date, type`, [uid, from, to])) out[r.type as 'income' | 'expense'].set(r.date, r.total);
    return out;
}

// ---------------------------------------------------------------------------
// Budgets
// ---------------------------------------------------------------------------
export interface Budget {
    id: number; category_id: number; name: string; color: string; icon: string;
    amount: number; spent: number; tx_count: number; remaining: number; pct: number;
    /** ok: under 75 %, warning: up to 100 %, over: more. */
    state: 'ok' | 'warning' | 'over';
    /** What can still be spent each day of this month. */
    per_day: number;
}

/** The budgets of a month: first those with something left, then those at their limit, and at the end those over it (each by name). */
export async function budgetStatus(uid: number, year: number, month: number): Promise<Budget[]> {
    const [from, to] = monthBounds(year, month), left = budgetDaysLeft(year, month);
    const list = await rows(`SELECT b.id, b.category_id, b.amount, c.name, c.color, c.icon, COALESCE(s.spent, 0) AS spent, COALESCE(s.count, 0) AS tx_count
              FROM budgets b
              JOIN categories c ON c.id = b.category_id
              LEFT JOIN (SELECT category_id, SUM(amount) AS spent, COUNT(*) AS count FROM transactions
                          WHERE user_id = ? AND type = 'expense' AND date BETWEEN ? AND ? GROUP BY category_id) s ON s.category_id = b.category_id
             WHERE b.user_id = ? AND b.year = ? AND b.month = ?
             ORDER BY c.name`, [uid, from, to, uid, year, month]);
    return sortByShownName(list.map((b): Budget => {
        const remaining = minus(b.amount, b.spent), pct = b.amount > 0 ? b.spent / b.amount * 100 : 0;
        return { ...b as Budget, remaining, pct, state: pct > 100 ? 'over' : pct >= 75 ? 'warning' : 'ok', per_day: left > 0 && remaining > 0 ? Math.floor(remaining / left) : 0 };
    })).sort((a, b) => Math.sign(b.remaining) - Math.sign(a.remaining));
}

/** Days left in a month, today too: 0 for one that is over, all of them for one to come. */
export function budgetDaysLeft(year: number, month: number): number {
    const [from, to] = monthBounds(year, month), now = today();
    return now > to ? 0 : now < from ? daysIn(from) : daysIn(from) - dayOf() + 1;
}

/** All budgets of a month together. */
export function budgetTotals(all: Budget[]): { amount: number; spent: number; remaining: number; pct: number; over: number; warning: number } {
    const amount = sum(all.map((b) => b.amount)), spent = sum(all.map((b) => b.spent));
    return {
        amount, spent, remaining: minus(amount, spent), pct: amount > 0 ? spent / amount * 100 : 0,
        over: all.filter((b) => b.state === 'over').length, warning: all.filter((b) => b.state === 'warning').length,
    };
}

/** What was spent in a month in categories that have no budget, the largest first (category_id null: entries without a category). */
export const withoutBudget = async (uid: number, budgets: Budget[], year: number, month: number): Promise<Slice[]> =>
    (await categoryBreakdown(uid, 'expense', ...monthBounds(year, month))).filter((c) => !budgets.some((b) => b.category_id === c.category_id));

/** How much of a debt is to be paid back in a month. */
export interface DebtBudget {
    id: number; amount: number; paid: number; tx_count: number; pct: number;
    /** Never more than what is left of the debt itself. */
    remaining: number;
    debt: Debt;
}
export async function debtBudgets(uid: number, year: number, month: number): Promise<DebtBudget[]> {
    const [from, to] = monthBounds(year, month), debts = new Map((await debtsWithBalance(uid, { type: 'debt' })).map((d) => [d.id, d]));
    return (await rows(`SELECT b.id, b.debt_id, b.amount, COALESCE(p.paid, 0) AS paid, COALESCE(p.count, 0) AS tx_count
              FROM debt_budgets b
              LEFT JOIN (SELECT debt_id, SUM(amount) AS paid, COUNT(*) AS count FROM debt_entries
                          WHERE user_id = ? AND kind = 'payment' AND COALESCE(for_month, date) BETWEEN ? AND ? GROUP BY debt_id) p ON p.debt_id = b.debt_id
             WHERE b.user_id = ? AND b.year = ? AND b.month = ? ORDER BY b.id`, [uid, from, to, uid, year, month])).map((b): DebtBudget => {
        const debt = debts.get(b.debt_id)!, { id, amount, paid, tx_count } = b;
        return { id, amount, paid, tx_count, debt, pct: Math.min(100, paid / amount * 100), remaining: debt.status === 'active' ? Math.min(debt.remaining, Math.max(0, minus(amount, paid))) : 0 };
    });
}

/** A line of the plan for a month. what: whose name it is. date: the day it is written down for, or due. */
export interface PlanLine { what: 'account' | 'category' | 'debt' | 'entry' | 'month'; name: string; amount: number; date?: string }

/**
 * What is to be paid back until the end of a month: as much as is planned for it, and of a debt without a plan everything when it
 * is due by then. before: what the plans of the months before it take of each debt.
 */
export async function debtsToPay(uid: number, planned: DebtBudget[], until: string, before = new Map<number, number>()): Promise<PlanLine[]> {
    const plan = new Map(planned.map((b) => [b.debt.id, b.remaining]));
    return (await debtsWithBalance(uid, { type: 'debt', status: 'active' })).map((d): PlanLine => {
        const left = minus(d.remaining, before.get(d.id) ?? 0), due = d.due_date && d.due_date <= until ? d.due_date : undefined;
        return { what: 'debt', name: d.person_name, amount: Math.min(left, plan.get(d.id) ?? (due ? left : 0)), date: due };
    }).filter((l) => l.amount > 0);
}

/** What there is to plan a month with, until its last day. All in rupiah. */
export interface MoneyPlan {
    /** The money: the accounts in use (without investments), and what is written down to come in until then. */
    have: PlanLine[]; ready: number;
    /**
     * What it is promised to: what the budgets of the month still need, debts that are planned or due, and what is written down for
     * later. Before a month to come stands what this month and those in between still need.
     */
    pay: PlanLine[]; promised: number;
    /** What is left for anything else. Below zero: more is promised than there is. */
    free: number;
    /** How many days it has to last: from today until that last day. */
    days: number;
}
export async function moneyToPlan(uid: number, year: number, month: number, budgets: Budget[], debts: DebtBudget[]): Promise<MoneyPlan> {
    const until = monthBounds(year, month)[1], [ledger, params] = await ledgerSql(uid);
    const earlier: PlanLine[] = [], taken = new Map<number, number>();
    for (let [y, m] = yearMonth(); ym(y, m) < ym(year, month); [y, m] = shiftMonth(y, m, 1)) {
        const needs = (await budgetStatus(uid, y, m)).map((b) => Math.max(0, b.remaining));
        for (const { debt, remaining } of await debtBudgets(uid, y, m)) {
            const had = taken.get(debt.id) ?? 0, more = Math.min(remaining, minus(debt.remaining, had));
            taken.set(debt.id, sum([had, more]));
            needs.push(more);
        }
        earlier.push({ what: 'month', name: monthName(m), amount: sum(needs) });
    }
    const accounts = (await accountsWithBalance(uid)).filter((a) => a.type !== 'investment');
    // (a transfer between two of these accounts adds up to nothing)
    const later = (await rows(`SELECT l.title, l.date, SUM(${(await accountCurrencies(uid)).size ? 'l.rp' : 'l.delta'}) AS amount FROM (${ledger}) l
              WHERE l.date > ? AND l.date <= ? AND l.account_id = ANY(?) GROUP BY l.src, l.ref_id, l.title, l.date ORDER BY l.date, l.ref_id`, [...params, today(), until, accounts.map((a) => a.id)]))
        .map((r): PlanLine => ({ what: 'entry', name: r.title, date: r.date, amount: r.amount }));
    const have = [...accounts.map((a): PlanLine => ({ what: 'account', name: a.name, amount: a.balance_rp ?? 0 })), ...later.filter((l) => l.amount > 0)];
    const pay = [
        ...earlier,
        ...budgets.map((b): PlanLine => ({ what: 'category', name: b.name, amount: b.remaining })),
        ...await debtsToPay(uid, debts, until, taken),
        ...later.map((l) => ({ ...l, amount: -l.amount })),
    ].filter((l) => l.amount > 0);   // (a budget that is over gives nothing back)
    const ready = sum(have.map((l) => l.amount)), promised = sum(pay.map((l) => l.amount));
    return { have, ready, pay, promised, free: minus(ready, promised), days: daysUntil(until) + 1 };
}

/** What was spent per category in each of the last months up to this one, by category and month ('2026-07'); every month is there. */
export async function categoryMonths(uid: number, months: number, year: number, month: number): Promise<Map<number, Map<string, number>>> {
    const start = shiftMonth(year, month, 1 - months), found = new Map<number, Map<string, number>>();
    for (const r of await rows(`SELECT category_id, TO_CHAR(date, 'YYYY-MM') AS ym, SUM(amount) AS total FROM transactions
              WHERE user_id = ? AND type = 'expense' AND category_id IS NOT NULL AND date BETWEEN ? AND ?
              GROUP BY category_id, TO_CHAR(date, 'YYYY-MM')`, [uid, monthBounds(...start)[0], monthBounds(year, month)[1]])) {
        if (!found.has(r.category_id)) found.set(r.category_id, new Map(Array.from({ length: months }, (_, i) => [ym(...shiftMonth(...start, i)), 0])));
        found.get(r.category_id)!.set(r.ym, r.total);
    }
    return found;
}

/** What was spent in these categories in a month, newest first, by category. */
export async function categoryEntries(uid: number, categoryIds: number[], year: number, month: number): Promise<Map<number, (Movement & { account_name: string })[]>> {
    const found = new Map<number, (Movement & { account_name: string })[]>(categoryIds.map((id) => [id, []]));
    if (!found.size) return found;
    const [ledger, params] = await ledgerSql(uid);
    for (const r of await rows(`SELECT l.*, a.name AS account_name FROM (${ledger}) l JOIN accounts a ON a.id = l.account_id
              WHERE l.src = 'tx' AND l.kind = 'expense' AND l.date BETWEEN ? AND ? AND l.category_id = ANY(?)
              ORDER BY l.date DESC, l.created_at DESC, l.ref_id DESC`, [...params, ...monthBounds(year, month), [...found.keys()]])) {
        found.get(r.category_id)!.push(r as Movement & { account_name: string });
    }
    return found;
}

// ---------------------------------------------------------------------------
// Savings goals
// ---------------------------------------------------------------------------
export interface Goal {
    id: number; name: string; target_amount: number | null; target_date: string | null; kept_in: string | null; icon: string; color: string; note: string | null;
    status: 'active' | 'completed' | 'archived'; completed_at: string | null; created_at: string;
    saved: number; remaining: number | null; pct: number | null; days_left: number | null;
    /** What to put aside each month to have the target in time. */
    months_left: number | null; monthly_needed: number | null; overdue: boolean;
}

/** What each goal holds, by its id. */
export async function goalBalances(uid: number, asOf = today()): Promise<Map<number, number>> {
    const list = await rows(`SELECT goal_id, SUM(CASE type WHEN 'deposit' THEN amount ELSE -amount END) AS saved
              FROM savings_entries WHERE user_id = ? AND date <= ? GROUP BY goal_id`, [uid, asOf]);
    return new Map(list.map((r) => [r.goal_id, r.saved]));
}
export const savingsTotal = async (uid: number): Promise<number> => sum((await goalBalances(uid)).values());

/**
 * The least a goal holds on a day or on any later one, counting its whole history (what is still to come too). A withdrawal on
 * that day, or deleting a deposit made on it, may take at most this much without the goal ever dropping below zero.
 */
export async function goalLowPoint(uid: number, goalId: number, from: string): Promise<number> {
    let balance = 0, low: number | null = null;
    for (const r of await rows(`SELECT date, SUM(CASE type WHEN 'deposit' THEN amount ELSE -amount END) AS delta
              FROM savings_entries WHERE user_id = ? AND goal_id = ? GROUP BY date ORDER BY date`, [uid, goalId])) {
        if (low === null && r.date > from) low = balance;   // what the goal holds on that day itself
        balance += r.delta;
        if (low !== null) low = Math.min(low, balance);
    }
    return round(low ?? balance, 2);
}

export async function goalsWithProgress(uid: number, status?: Goal['status']): Promise<Goal[]> {
    const balances = await goalBalances(uid);
    const list = await rows(`SELECT * FROM savings_goals WHERE user_id = ? ${status ? 'AND status = ?' : ''}
              ORDER BY ${sqlOrder('status', ['active', 'completed', 'archived'])}, (target_date IS NULL), target_date, name`, status ? [uid, status] : [uid]);
    return list.map((g) => goalProgress(g, balances.get(g.id) ?? 0));
}

function goalProgress(g: Row, saved: number): Goal {
    const target: number | null = g.target_amount, remaining = target === null ? null : Math.max(0, minus(target, saved));
    const days = g.target_date ? daysUntil(g.target_date) : null;
    const months = remaining && g.target_date ? monthsBetween(today(), g.target_date) : null;
    return {
        ...g as Goal, saved, remaining, pct: target ? Math.min(100, Math.max(0, saved / target * 100)) : null, days_left: days, months_left: months,
        monthly_needed: remaining && months !== null ? (months > 0 ? Math.ceil(remaining / months) : remaining) : null,
        overdue: days !== null && days < 0 && !!remaining && g.status === 'active',
    };
}

/** Months from one day to a later one; a month that isn't full counts too. */
export function monthsBetween(from: string, to: string): number {
    if (to <= from) return 0;
    const [y1, m1] = yearMonth(from), [y2, m2] = yearMonth(to);
    return (y2 - y1) * 12 + m2 - m1 + (dayOf(to) > dayOf(from) ? 1 : 0);
}

/** A goal that has reached its target is completed (and in use again when it drops below). */
export async function refreshGoalStatus(uid: number, goalId: number): Promise<void> {
    const g = await owned('savings_goals', goalId, uid);
    if (!g || g.status === 'archived' || g.target_amount === null) return;
    const reached = ((await goalBalances(uid)).get(goalId) ?? 0) >= g.target_amount;
    if (reached && g.status !== 'completed') {
        await q("UPDATE savings_goals SET status = 'completed', completed_at = ? WHERE id = ? AND user_id = ?", [nowText(), goalId, uid]);
    } else if (!reached && g.status === 'completed') {
        await q("UPDATE savings_goals SET status = 'active', completed_at = NULL WHERE id = ? AND user_id = ?", [goalId, uid]);
    }
}

// ---------------------------------------------------------------------------
// Debts, both ways: 'debt' is what the user owes, 'receivable' what somebody owes them
// ---------------------------------------------------------------------------
export interface Debt {
    id: number; type: 'debt' | 'receivable'; person_name: string; description: string | null; due_date: string | null;
    status: 'active' | 'settled' | 'cancelled'; settled_at: string | null; created_at: string;
    /** total: what was borrowed, with what was added later. */
    total: number; paid: number; remaining: number; pct_paid: number;
    start_date: string | null; last_payment: string | null; days_to_due: number | null; overdue: boolean;
}

export async function debtsWithBalance(uid: number, only: { type?: string; status?: string; id?: number } = {}): Promise<Debt[]> {
    const { type, status, id } = only;
    const list = await rows(`SELECT d.*, COALESCE(SUM(CASE WHEN e.kind <> 'payment' THEN e.amount END), 0) AS total,
                   COALESCE(SUM(CASE WHEN e.kind = 'payment' THEN e.amount END), 0) AS paid,
                   MAX(CASE WHEN e.kind = 'payment' THEN e.date END) AS last_payment,
                   MIN(CASE WHEN e.kind = 'principal' THEN e.date END) AS start_date
              FROM debts d
              LEFT JOIN debt_entries e ON e.debt_id = d.id AND e.user_id = d.user_id
             WHERE d.user_id = ? ${type ? 'AND d.type = ?' : ''} ${status ? 'AND d.status = ?' : ''} ${id ? 'AND d.id = ?' : ''}
             GROUP BY d.id ORDER BY ${sqlOrder('d.status', ['active', 'settled', 'cancelled'])}, (d.due_date IS NULL), d.due_date, d.created_at DESC`,
    [uid, type, status, id].filter(Boolean));
    return list.map((d) => {
        const days = d.due_date ? daysUntil(d.due_date) : null;
        return {
            ...d as Debt, remaining: Math.max(0, minus(d.total, d.paid)), pct_paid: d.total > 0 ? Math.min(100, d.paid / d.total * 100) : 0,
            days_to_due: days, overdue: d.status === 'active' && days !== null && days < 0,
        };
    });
}
export const debtWithBalance = async (uid: number, id: number): Promise<Debt | null> => id > 0 ? (await debtsWithBalance(uid, { id }))[0] ?? null : null;

/** What is still open, both ways. */
export async function debtTotals(uid: number): Promise<{ debt: number; receivable: number; debt_count: number; receivable_count: number; overdue: number }> {
    const all = await debtsWithBalance(uid, { status: 'active' }), of = (type: string): Debt[] => all.filter((d) => d.type === type);
    return {
        debt: sum(of('debt').map((d) => d.remaining)), receivable: sum(of('receivable').map((d) => d.remaining)),
        debt_count: of('debt').length, receivable_count: of('receivable').length, overdue: all.filter((d) => d.overdue).length,
    };
}

/** What is due until a day, and what already was: debts to pay back, and what others should have paid by then. */
export async function dueUntil(uid: number, until: string): Promise<{ debts: number; owed: number }> {
    const due = (await debtsWithBalance(uid, { status: 'active' })).filter((d) => d.due_date && d.due_date <= until);
    const of = (type: string): number => sum(due.filter((d) => d.type === type).map((d) => d.remaining));
    return { debts: of('debt'), owed: of('receivable') };
}

/** A debt that is paid is settled, and open again when it isn't any more (one that was cancelled stays so). */
export async function refreshDebtStatus(uid: number, debtId: number): Promise<void> {
    const d = await debtWithBalance(uid, debtId);
    if (!d || d.status === 'cancelled') return;
    const paid = d.remaining <= 0 && d.total > 0;
    if (paid && d.status !== 'settled') {
        await q("UPDATE debts SET status = 'settled', settled_at = ? WHERE id = ? AND user_id = ?", [d.last_payment ?? today(), debtId, uid]);
    } else if (!paid && d.status === 'settled') {
        await q("UPDATE debts SET status = 'active', settled_at = NULL WHERE id = ? AND user_id = ?", [debtId, uid]);
    }
}

// ---------------------------------------------------------------------------
// Net worth
// ---------------------------------------------------------------------------
/** accounts: the accounts in Finlora. money: the same and, for the owner, Hyperliquid: the "Total balance". */
export interface NetWorth { accounts: number; money: number; savings: number; receivables: number; debts: number; assets: number; net: number }

/** Accounts + savings + what others owe - what is owed. */
export async function netWorth(uid: number): Promise<NetWorth> {
    const accounts = await totalBalance(uid), money = accounts + ((await hyperliquidBalance(uid))?.idr ?? 0);
    const savings = await savingsTotal(uid), { debt, receivable } = await debtTotals(uid);
    const assets = money + savings + receivable;
    return { accounts, money, savings, receivables: receivable, debts: debt, assets, net: minus(assets, debt) };
}

/**
 * Net worth month by month, for the Dashboard's chart: how it stood at the end of each month, from the first month with anything
 * recorded (at most so many of them), and today as the last point, which is exactly netWorth().net. Opening balances count from
 * the start: that money was there before it was written down. Other currencies have the rate of their time, Hyperliquid its own
 * history.
 */
export async function netWorthSeries(uid: number, months = 12): Promise<{ label: string; date: string; net: number }[]> {
    const now = today(), [ledger, params] = await ledgerSql(uid);
    // What moved in each month, in each account, goal and debt
    const moved: { ym: string; what: 'account' | 'savings' | 'debt' | 'receivable'; id: number; change: number }[] = [
        ...(await rows(`SELECT TO_CHAR(l.date, 'YYYY-MM') AS ym, l.account_id AS id, SUM(l.delta) AS change FROM (${ledger}) l
                  WHERE l.date <= ? GROUP BY l.account_id, TO_CHAR(l.date, 'YYYY-MM')`, [...params, now])).map((r) => ({ ...r, what: 'account' }) as any),
        ...(await rows(`SELECT TO_CHAR(date, 'YYYY-MM') AS ym, SUM(CASE type WHEN 'deposit' THEN amount ELSE -amount END) AS change FROM savings_entries
                  WHERE user_id = ? AND date <= ? GROUP BY TO_CHAR(date, 'YYYY-MM')`, [uid, now])).map((r) => ({ ...r, what: 'savings', id: 0 }) as any),
        ...await rows(`SELECT TO_CHAR(e.date, 'YYYY-MM') AS ym, d.type AS what, d.id, SUM(CASE e.kind WHEN 'payment' THEN -e.amount ELSE e.amount END) AS change
                  FROM debt_entries e JOIN debts d ON d.id = e.debt_id
                 WHERE e.user_id = ? AND d.status <> 'cancelled' AND e.date <= ? GROUP BY d.id, d.type, TO_CHAR(e.date, 'YYYY-MM')`, [uid, now]),
    ];
    if (!moved.length) return [];
    moved.sort((a, b) => a.ym < b.ym ? -1 : a.ym > b.ym ? 1 : 0);

    const accounts = await accountsWithBalance(uid, true), currency = new Map(accounts.map((a) => [a.id, a.currency]));
    const have = { account: new Map(accounts.map((a) => [a.id, a.opening])), savings: new Map<number, number>(), debt: new Map<number, number>(), receivable: new Map<number, number>() };
    const points: { label: string; date: string; net: number }[] = [];
    let next = 0;
    for (let i = months - 1; i >= 1; i--) {
        const [y, m] = shiftMonth(...yearMonth(), -i), month = ym(y, m), end = monthBounds(y, m)[1];
        if (month < moved[0].ym) continue;
        for (; moved[next]?.ym <= month; next++) {
            const { what, id, change } = moved[next];
            have[what].set(id, (have[what].get(id) ?? 0) + change);
        }
        let net = have.savings.get(0) ?? 0;
        const usdc = await hyperliquidAtMonthEnd(uid, month);   // null for everyone but the owner: no rate is asked then
        if (usdc !== null) net += await toRupiah(usdc, 'USDC', end) ?? 0;
        for (const [id, balance] of have.account) net += await toRupiah(balance, currency.get(id) ?? 'IDR', end) ?? 0;
        for (const left of have.receivable.values()) net += Math.max(0, left);
        for (const left of have.debt.values()) net -= Math.max(0, left);
        points.push({ label: monthLabel(y, m, !points.length), date: end, net });
    }
    const [y, m] = yearMonth();
    return [...points, { label: monthLabel(y, m, !points.length), date: now, net: (await netWorth(uid)).net }];
}

// ---------------------------------------------------------------------------
// What is still to come
// ---------------------------------------------------------------------------
export interface Upcoming { kind: string; date: string; title: string; amount: number; meta: string; link: string }

/** What is written down for the days after today, until one day: the total of each kind of movement (minus: money that leaves). Transfers only move it. */
export async function scheduledUntil(uid: number, until: string): Promise<Map<string, number>> {
    const [ledger, params] = await ledgerSql(uid);
    return new Map((await rows(`SELECT l.kind, SUM(${(await accountCurrencies(uid)).size ? 'l.rp' : 'l.delta'}) AS total FROM (${ledger}) l
              WHERE l.date > ? AND l.date <= ? AND l.src <> 'transfer' GROUP BY l.kind`, [...params, today(), until])).map((r) => [r.kind, r.total]));
}

/** Income and expenses dated in the next days, and debts that are due until then (or were already). */
export async function upcomingItems(uid: number, days = 30): Promise<Upcoming[]> {
    const now = today(), until = addDays(now, days);
    const entries = (await rows(`SELECT t.id, t.type, t.amount, t.date, COALESCE(NULLIF(t.description, ''), c.name, 'Uncategorized') AS title, a.name AS account
              FROM transactions t JOIN accounts a ON a.id = t.account_id
              LEFT JOIN categories c ON c.id = t.category_id
             WHERE t.user_id = ? AND t.type IN ('income', 'expense') AND t.date > ? AND t.date <= ?
             ORDER BY t.date`, [uid, now, until])).map((r): Upcoming =>
        ({ kind: 'scheduled_' + r.type, date: r.date, title: r.title, amount: r.amount, meta: r.account, link: entryUrl({ src: 'tx', ref_id: r.id, date: r.date }) }));
    const due = (await debtsWithBalance(uid, { status: 'active' })).filter((d) => d.due_date && d.due_date <= until && d.remaining > 0).map((d): Upcoming =>
        ({ kind: d.type + '_due', date: d.due_date!, title: d.person_name, amount: d.remaining, meta: t(d.overdue ? 'Overdue' : 'Due'), link: url('/debt', { id: d.id }) }));
    return [...entries, ...due].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
}

// ---------------------------------------------------------------------------
// Whose is it?
// ---------------------------------------------------------------------------
type Table = 'accounts' | 'categories' | 'transactions' | 'transfers' | 'budgets' | 'debt_budgets' | 'savings_goals' | 'savings_entries' | 'debts' | 'debt_entries';
/** The row with this id when it belongs to the user, otherwise null. */
export const owned = async (table: Table, id: number, uid: number): Promise<Row | null> =>
    id > 0 && id <= DB_INT_MAX ? row(`SELECT * FROM ${table} WHERE id = ? AND user_id = ?`, [id, uid]) : null;

/** The user's categories by name, those for expenses before those for income. */
export const categoriesFor = async (uid: number, type?: 'income' | 'expense'): Promise<Row[]> =>
    sortByShownName(await rows(`SELECT * FROM categories WHERE user_id = ? ${type ? 'AND type = ?' : ''} ORDER BY type, name`, type ? [uid, type] : [uid]), 'name', ['type']);
