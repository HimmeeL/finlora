/**
 * Writing money down, changing it and deleting it. Forms and AI apps (mcp.ts) both come through here, so every way in follows
 * the same rules. What may not be is a Refused, with the reason in the person's language.
 */
import { cut, Refused } from './ctx.ts';
import { accountCurrencies, accountCurrency, curMoney, foreignAmountsPut, fxMissingError, fxRate, moneyError } from './currency.ts';
import { insertId, q, row, rows, scalar, transaction } from './db.ts';
import { DEFAULT_CATEGORIES } from './defaults.ts';
import { accountBalance, budgetStatus, debtWithBalance, goalLowPoint, ledgerSql, owned, refreshDebtStatus, refreshGoalStatus } from './finance.ts';
import { dn, fmtDate, t } from './i18n.ts';
import { minus, money, MONEY_MAX, pct, round } from './money.ts';
import { today, validDate, yearMonth } from './time.ts';

// ---------------------------------------------------------------------------
// No account below zero
// ---------------------------------------------------------------------------
/**
 * Does something that writes (inside a transaction) and refuses it when an account is left with less than nothing on any day up
 * to today: then everything is undone. removes: an entry is being deleted.
 * Accounts that began below zero (a credit card, an overdraft) may go there. Days to come only get a warning
 * (scheduledShortage()): what is still to come in may not be written down yet.
 */
export async function withinBalances<T>(uid: number, write: () => Promise<T>, removes = false): Promise<T> {
    await q('SELECT id FROM users WHERE id = ? FOR UPDATE', [uid]);   // two at the same moment can't both use the last rupiah
    const before = await balanceDays(uid);
    const result = await write();
    const short = worstShortage(before, await balanceDays(uid));
    if (!short) return result;

    const account = (await owned('accounts', short.accountId, uid))!;
    const words = { account: dn(account.name), amount: curMoney(short.amount, await accountCurrency(uid, short.accountId)), date: fmtDate(short.day) };
    if (removes) {
        throw new Refused(t(short.day ? 'That money has already been used: without it {account} would be {amount} short on {date}.'
            : 'That money has already been used: without it {account} would be {amount} short.', words));
    }
    if (short.day) throw new Refused(t('Not enough in {account} on {date}: {amount} short.', words) + ' ' + t('Write down the money that came in before that day first.'));
    throw new Refused(t('Not enough in {account}: {amount} short.', words) + ' ' + t('Write down the money that came in first, or correct the balance on the Accounts page.'),
        account.is_archived ? null : { label: t('Adjust balance'), go: '/accounts#adjust-' + account.id });
}

/** The balance of an account at the end of each day something moved, up to today; '' is the one it began with. */
type Days = Map<string, number>;
/** Of every account that didn't begin below zero. */
async function balanceDays(uid: number): Promise<Map<number, Days>> {
    const [ledger, params] = await ledgerSql(uid), foreign = await accountCurrencies(uid), all = new Map<number, Days>(), last = new Map<number, number>();
    for (const a of await rows('SELECT id, initial_balance FROM accounts WHERE user_id = ?', [uid])) {
        const opening: number = foreign.get(a.id)?.opening ?? a.initial_balance;
        if (opening < 0) continue;
        all.set(a.id, new Map([['', opening]]));
        last.set(a.id, opening);
    }
    for (const r of await rows(`SELECT l.account_id, l.date, SUM(l.delta) AS delta FROM (${ledger}) l WHERE l.date <= ?
              GROUP BY l.account_id, l.date ORDER BY l.account_id, l.date`, [...params, today()])) {
        const days = all.get(r.account_id);
        if (!days) continue;
        last.set(r.account_id, round(last.get(r.account_id)! + r.delta, 8));
        days.set(r.date, last.get(r.account_id)!);
    }
    return all;
}

/**
 * The deepest an account is below zero now where it wasn't already as deep before. day: null when it is still so today. null:
 * there is no such account.
 */
function worstShortage(before: Map<number, Days>, after: Map<number, Days>): { accountId: number; day: string | null; amount: number } | null {
    const nothing = 0.000000005;
    let worst: { accountId: number; day: string | null; amount: number } | null = null;
    for (const [accountId, days] of after) {
        const old = before.get(accountId) ?? new Map([['', 0]]);
        let now = 0, was = 0, lowest = 0, day = '';
        for (const each of [...new Set([...days.keys(), ...old.keys()])].sort()) {
            now = days.get(each) ?? now;
            was = old.get(each) ?? was;
            if (now < -nothing && now < was - nothing && now < lowest) [lowest, day] = [now, each];
        }
        if (-lowest > (worst?.amount ?? 0)) worst = { accountId, day: lowest === [...days.values()].at(-1) ? null : day || null, amount: -lowest };
    }
    return worst;
}

/** What an account will be short of on a day to come, with everything that is written down now; 0 when there is enough. */
export async function scheduledShortage(uid: number, accountId: number, day: string): Promise<number> {
    const opening = (await accountCurrencies(uid)).get(accountId)?.opening ?? (await owned('accounts', accountId, uid))?.initial_balance ?? 0;
    return day <= today() || opening < 0 ? 0 : Math.max(0, -await accountBalance(uid, accountId, day));
}

// ---------------------------------------------------------------------------
// Income, expenses and transfers
// ---------------------------------------------------------------------------
/** An amount as it was typed (or sent by an AI app) and what it says; null: that can't be read. */
export interface TypedAmount { typed: string; is: number | null }
/** An entry before it was checked. Amounts are in the money of the account. */
export interface Wish {
    kind: string; amount: TypedAmount; date: string; description: string; account_id: number;
    category_id?: number;                                                      // income and expenses
    to_account_id?: number; received?: TypedAmount;                            // transfers (received: what arrives in an account with other money)
    fee?: TypedAmount; fee_from?: string;                                      // what a transfer costs, and who pays: account_id, or to_account_id out of what arrives
    id?: number; transfer_id?: number;                                         // the income or expense, or the transfer, that is being changed
}
/** Which account pays the fee of a transfer: a bank takes it from the sender, a top-up of an e-wallet out of what arrives. */
export type FeeFrom = 'account_id' | 'to_account_id';
export const feeFrom = (value: unknown): FeeFrom => value === 'to_account_id' ? value : 'account_id';
/** An entry that may be saved. */
export interface Entry {
    kind: 'expense' | 'income' | 'transfer'; amount: number; date: string; description: string; account_id: number; currency: string;
    category_id: number | null; to_account_id: number; received: number; id: number; transfer_id: number;
    fee: number; fee_from: FeeFrom;
    /** What amount and fee are worth in rupiah. */
    rp: number; fee_rp: number;
}

export async function checkMoneyEntry(uid: number, wish: Wish): Promise<Entry> {
    const { kind, date, account_id: accountId, category_id: categoryId = 0, to_account_id: toId = 0, id = 0, transfer_id: transferId = 0 } = wish;
    const cur = await accountCurrency(uid, accountId), toCur = await accountCurrency(uid, toId), amount = wish.amount.is;
    if (kind !== 'expense' && kind !== 'income' && kind !== 'transfer') throw new Refused(t('Choose expense, income or transfer.'));
    if (!amount || amount <= 0) throw new Refused(moneyError(wish.amount.typed, 'an amount', cur));
    if (!validDate(date)) throw new Refused(t('Pick a valid date.'));
    if (!await owned('accounts', accountId, uid)) throw new Refused(t('Choose an account.'));

    let fee = 0;
    const payer = feeFrom(wish.fee_from);
    if (kind === 'transfer') {
        if (wish.fee?.typed && wish.fee.is === null) throw new Refused(moneyError(wish.fee.typed, 'a fee', payer === 'account_id' ? cur : toCur));
        fee = wish.fee?.is ?? 0;
        if (!await owned('accounts', toId, uid)) throw new Refused(t('Choose the account the money goes to.'));
        if (toId === accountId) throw new Refused(t('Pick two different accounts for a transfer.'));
    } else if (categoryId && (await owned('categories', categoryId, uid))?.type !== kind) {
        throw new Refused(t('That category does not match the type.'));
    }
    if (id) {
        const old = await owned('transactions', id, uid);
        if (!old) throw new Refused(t('That entry no longer exists.'));
        if (old.transfer_id || old.type === 'adjustment') throw new Refused(t('That transaction cannot be edited here.'));
    }
    if (transferId && !await owned('transfers', transferId, uid)) throw new Refused(t('That transfer no longer exists.'));

    const entry = {
        kind, amount, date, description: cut(wish.description.trim(), 255), account_id: accountId, currency: cur, fee, fee_from: payer, received: amount, id, transfer_id: transferId,
        category_id: kind === 'transfer' ? null : categoryId || null, to_account_id: kind === 'transfer' ? toId : 0,
    } satisfies Partial<Entry>;
    const across = kind === 'transfer' && cur !== toCur;
    if (across) {
        const { typed, is: received } = wish.received ?? { typed: '', is: null };
        if (typed && received === null) throw new Refused(moneyError(typed, 'an amount', toCur));
        if (!received || received <= 0) throw new Refused(t('This transfer changes currency: also enter how much {currency} arrives.', { currency: toCur }));
        entry.received = received;
    }
    if (fee && fee >= (payer === 'account_id' ? amount : entry.received)) throw new Refused(t('The fee must be smaller than the amount transferred.'));
    return { ...entry, ...await inRupiah(uid, entry, across && toCur === 'IDR') };
}

/**
 * What an entry is worth in rupiah. From a rupiah account: just that. A transfer into a rupiah account is worth what arrived
 * there. Everything else has the rate of the day; an entry that is being changed keeps the rate it was saved with.
 */
async function inRupiah(uid: number, e: Omit<Entry, 'rp' | 'fee_rp'>, intoRupiah: boolean): Promise<{ rp: number; fee_rp: number }> {
    const own = e.currency === 'IDR', rate = own ? 1 : intoRupiah ? e.received / e.amount : await savedRate(uid, e) ?? await fxRate(e.currency, e.date);
    if (rate === null) throw new Refused(fxMissingError(e.currency));
    const rp = own ? e.amount : intoRupiah ? e.received : Math.max(1, round(e.amount * rate));
    if (rp > MONEY_MAX) throw new Refused(t('That number is too large. The most Finlora can store is {max}.', { max: money(MONEY_MAX) }));
    const its = e.fee_from === 'account_id' ? rate : rp / e.received;   // what one unit of the fee is worth
    return { rp, fee_rp: !e.fee || its === 1 ? e.fee : Math.max(1, round(e.fee * its)) };
}

/** The rupiah one unit was worth when an entry was saved, as long as it stays in the same currency; otherwise null. */
async function savedRate(uid: number, e: Pick<Entry, 'id' | 'transfer_id' | 'currency'>): Promise<number | null> {
    const old = e.id ? await row(`SELECT t.amount AS rp, f.amount AS own, f.account_id FROM transactions t
                  JOIN foreign_amounts f ON f.transaction_id = t.id WHERE t.id = ? AND t.user_id = ?`, [e.id, uid])
        : e.transfer_id ? await row(`SELECT tr.amount AS rp, f.amount AS own, f.account_id FROM transfers tr
                  JOIN foreign_amounts f ON f.transfer_id = tr.id AND f.account_id = tr.from_account_id
                 WHERE tr.id = ? AND tr.user_id = ?`, [e.transfer_id, uid]) : null;
    return old && old.own > 0 && await accountCurrency(uid, old.account_id) === e.currency ? old.rp / old.own : null;
}

/** Where an entry was saved: the income or expense, or the transfer. updated: it was there already. */
export interface Saved { id?: number; transfer_id?: number; updated: boolean }

/** Saves an entry from checkMoneyEntry(). To be called inside a transaction (saveMoney()). */
export async function writeMoneyEntry(uid: number, e: Entry): Promise<Saved> {
    const updated = e.id > 0 || e.transfer_id > 0, note = e.description || null;
    if (e.kind === 'transfer') {
        let id = e.transfer_id;
        if (e.id) await q('DELETE FROM transactions WHERE id = ? AND user_id = ?', [e.id, uid]);   // it was an income or an expense
        if (id) {
            await q('UPDATE transfers SET from_account_id = ?, to_account_id = ?, amount = ?, description = ?, date = ? WHERE id = ? AND user_id = ?',
                [e.account_id, e.to_account_id, e.rp, note, e.date, id, uid]);
            await q('DELETE FROM transactions WHERE transfer_id = ? AND user_id = ?', [id, uid]);   // its fee, written again below
        } else {
            id = await insertId('INSERT INTO transfers (user_id, from_account_id, to_account_id, amount, description, date) VALUES (?, ?, ?, ?, ?, ?)',
                [uid, e.account_id, e.to_account_id, e.rp, note, e.date]);
        }
        await foreignAmountsPut(uid, 'transfer_id', id, [[e.account_id, e.amount], [e.to_account_id, e.received]]);
        if (e.fee_rp > 0) {
            const payer = e[e.fee_from], fee = await insertId(`INSERT INTO transactions (user_id, account_id, category_id, transfer_id, type, amount, description, date)
                      VALUES (?, ?, ?, ?, 'expense', ?, 'Transfer fee', ?)`, [uid, payer, await feeCategory(uid), id, e.fee_rp, e.date]);
            await foreignAmountsPut(uid, 'transaction_id', fee, [[payer, e.fee]]);
        }
        return { transfer_id: id, updated };
    }
    let { id } = e;
    if (e.transfer_id) await q('DELETE FROM transfers WHERE id = ? AND user_id = ?', [e.transfer_id, uid]);   // it was a transfer
    if (id) {
        await q('UPDATE transactions SET account_id = ?, category_id = ?, type = ?, amount = ?, description = ?, date = ? WHERE id = ? AND user_id = ?',
            [e.account_id, e.category_id, e.kind, e.rp, note, e.date, id, uid]);
    } else {
        id = await insertId('INSERT INTO transactions (user_id, account_id, category_id, type, amount, description, date) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [uid, e.account_id, e.category_id, e.kind, e.rp, note, e.date]);
    }
    await foreignAmountsPut(uid, 'transaction_id', id, [[e.account_id, e.amount]]);
    return { id, updated };
}

/** The category of transfer fees; it is made again when somebody deleted it. */
const feeCategory = async (uid: number): Promise<number> =>
    await scalar("SELECT id FROM categories WHERE user_id = ? AND type = 'expense' AND name = 'Fees & charges'", [uid])
    ?? await insertId("INSERT INTO categories (user_id, name, type, icon, color, is_system) VALUES (?, 'Fees & charges', 'expense', 'receipt-tax', 'slate', 1)", [uid]);

/**
 * Deletes an income or expense, or a transfer with its fee. Tells what was deleted, or why nothing was: the fee of a transfer
 * belongs to the transfer, and 'missing' isn't there (any more).
 */
export async function deleteMoneyEntry(uid: number, id: number, transferId: number): Promise<'transfer' | 'transaction' | 'fee' | 'missing'> {
    if (transferId && await q('DELETE FROM transfers WHERE id = ? AND user_id = ?', [transferId, uid])) return 'transfer';   // (its fee goes with it: ON DELETE CASCADE)
    const entry = await owned('transactions', id, uid);
    if (!entry) return 'missing';
    if (entry.transfer_id) return 'fee';
    await q('DELETE FROM transactions WHERE id = ? AND user_id = ?', [id, uid]);
    return 'transaction';
}

/** After spending: a warning when the category's budget of that month is nearly used up or over, otherwise null. */
export async function budgetAlert(uid: number, categoryId: number | null, date: string): Promise<string | null> {
    const b = categoryId ? (await budgetStatus(uid, ...yearMonth(date))).find((one) => one.category_id === categoryId) : null;
    if (!b || b.state === 'ok') return null;
    return b.state === 'over' ? t('{category} budget is over by {amount}.', { category: dn(b.name), amount: money(-b.remaining) })
        : t('{category} budget is {pct} used. {amount} left.', { category: dn(b.name), pct: pct(b.pct), amount: money(b.remaining) });
}

// ---------------------------------------------------------------------------
// Deposits and withdrawals of a goal ('saving'), and the entries of a debt ('debt')
// ---------------------------------------------------------------------------
export type Plan = 'saving' | 'debt';
const TABLES = { saving: 'savings_entries', debt: 'debt_entries' } as const;

/** Deletes one, when the rest still adds up without it. To be called in saveMoney(). */
export async function deletePlanEntry(uid: number, plan: Plan, id: number): Promise<void> {
    const entry = await owned(TABLES[plan], id, uid);
    if (!entry) throw new Refused(t('That entry no longer exists.'));
    if (plan === 'saving') {
        // A deposit can only go if the goal never drops below zero without it (on its day or later).
        if (entry.type === 'deposit' && entry.amount > await goalLowPoint(uid, entry.goal_id, entry.date)) {
            throw new Refused(t('Part of this deposit was already withdrawn. Delete the withdrawal first.'));
        }
        await q('DELETE FROM savings_entries WHERE id = ? AND user_id = ?', [id, uid]);
        return refreshGoalStatus(uid, entry.goal_id);
    }
    const debt = (await debtWithBalance(uid, entry.debt_id))!;
    if (entry.kind === 'principal' && await scalar("SELECT COUNT(*) FROM debt_entries WHERE debt_id = ? AND user_id = ? AND kind = 'principal'", [debt.id, uid]) <= 1) {
        throw new Refused(t('The original amount cannot be deleted. Delete the whole record instead.'));
    }
    if (entry.kind !== 'payment' && minus(debt.total, entry.amount) < debt.paid) throw new Refused(t('More than that has already been paid. Delete the payment first.'));
    await q('DELETE FROM debt_entries WHERE id = ? AND user_id = ?', [id, uid]);
    await refreshDebtStatus(uid, debt.id);
}

/** Changes one. To be called in saveMoney(): it writes first and then refuses what doesn't add up, so everything is undone. */
export async function changePlanEntry(uid: number, plan: Plan, id: number, now: { amount: number; accountId: number | null; date: string; note: string | null }): Promise<void> {
    const entry = await owned(TABLES[plan], id, uid);
    if (!entry) throw new Refused(t('That entry no longer exists.'));
    const low = plan === 'saving' ? await goalLowPoint(uid, entry.goal_id, '') : 0;
    await q(`UPDATE ${TABLES[plan]} SET amount = ?, account_id = ?, date = ?, note = ? WHERE id = ? AND user_id = ?`, [now.amount, now.accountId, now.date, now.note, id, uid]);
    if (plan === 'saving') {
        const left = await goalLowPoint(uid, entry.goal_id, '');
        if (left < 0 && left < low) {
            throw new Refused(entry.type === 'deposit' ? t('Part of this deposit was already withdrawn. Change or delete the withdrawal first.')
                : t('This goal can only spare {amount} on that date.', { amount: money(Math.max(0, now.amount + left)) }));
        }
        return refreshGoalStatus(uid, entry.goal_id);
    }
    const { paid, total } = (await debtWithBalance(uid, entry.debt_id))!;
    if (paid > total) {
        throw new Refused(entry.kind === 'payment' ? t('Only {amount} is left. Enter that amount or less.', { amount: money(now.amount - (paid - total)) })
            : t('More than that has already been paid. Change or delete the payment first.'));
    }
    await refreshDebtStatus(uid, entry.debt_id);
}

// ---------------------------------------------------------------------------
// A new account, and an emptied one
// ---------------------------------------------------------------------------
/** New users get the default categories and a Cash account. */
export async function seedUserDefaults(uid: number): Promise<void> {
    await q(`INSERT INTO categories (user_id, name, type, icon, color, is_system) VALUES ${DEFAULT_CATEGORIES.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')} ON CONFLICT DO NOTHING`,
        DEFAULT_CATEGORIES.flatMap(([name, type, icon, color]) => [uid, name, type, icon, color, name === 'Fees & charges' ? 1 : 0]));
    await q("INSERT INTO accounts (user_id, name, type, initial_balance, color) VALUES (?, 'Cash', 'cash', 0, 'green')", [uid]);
}

/**
 * Settings -> Security -> Clear all data: removes everything this user recorded, then gives them the starting categories and an
 * empty Cash account again, like a new account. Their sign-in, profile, Google link, AI apps and preferences stay. Every DELETE
 * names this user only, entries before what they point at, in one transaction: all of it happens, or none of it. (Currencies
 * and amounts in them go with the accounts and entries they belong to: ON DELETE CASCADE.)
 */
export async function clearUserData(uid: number): Promise<void> {
    if (!(uid > 0)) throw new Error('clearUserData() needs a user id');
    await transaction(async () => {
        for (const table of ['savings_entries', 'debt_entries', 'transactions', 'transfers', 'budgets', 'debt_budgets', 'savings_goals', 'debts', 'accounts', 'categories']) {
            await q(`DELETE FROM ${table} WHERE user_id = ?`, [uid]);
        }
        await seedUserDefaults(uid);
    });
}
