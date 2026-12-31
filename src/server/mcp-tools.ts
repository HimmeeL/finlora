/**
 * What an AI app can do with somebody's Finlora (mcp.ts): get_overview, list_transactions, add_transactions, update_transaction and
 * delete_transaction. Saving goes the way of the Transactions page (entries.ts), with the same rules. The answers are in English,
 * for the AI. A mistake in what it sent is a Refused: the message says how to put it right.
 */
import { cut, DB_INT_MAX, Refused } from './ctx.ts';
import { accountCurrencies, accountCurrency, CURRENCIES } from './currency.ts';
import { row, rows, scalar, transaction, type Row } from './db.ts';
import { budgetAlert, checkMoneyEntry, deleteMoneyEntry, feeFrom, withinBalances, writeMoneyEntry, type Entry, type TypedAmount, type Wish } from './entries.ts';
import {
    accountsWithBalance, budgetStatus, categoriesFor, debtBudgets, debtsWithBalance, entriesWhere, findEntries, goalsWithProgress, monthTotals, owned, periodTotals, totalBalance, transferFees,
    type Entered,
} from './finance.ts';
import { markChanged } from './forms.ts';
import { hyperliquidLink } from './hyperliquid.ts';
import { t } from './i18n.ts';
import { MONEY_MAX, round } from './money.ts';
import { monthBounds, today, validDate, ym, yearMonth } from './time.ts';

type Sent = Record<string, unknown>;
export const isObject = (value: unknown): value is Sent => typeof value === 'object' && value !== null && !Array.isArray(value);
const no = (why: string): never => { throw new Refused(why); };

// ---------------------------------------------------------------------------
// The tools, as the AI reads about them
// ---------------------------------------------------------------------------
interface Tool { title: string; description: string; inputSchema: object; annotations: object; run: (uid: number, sent: Sent) => Promise<object> }

const id = (description: string): object => ({ type: 'integer', minimum: 1, description });
const sum = (description: string): object => ({ type: 'number', exclusiveMinimum: 0, maximum: MONEY_MAX, description });
const day = (description: string): object => ({ type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description });
const ENTRY = {
    type: {
        type: 'string', enum: ['expense', 'income', 'transfer'],
        description: 'expense: money leaves account_id. income: money arrives in account_id. transfer: money moves from account_id to to_account_id.',
    },
    amount: sum('Rupiah, e.g. 25000 for 25rb, or 25000.5 with sen. If account_id has a currency: the amount in that currency, e.g. 12.5.'),
    account_id: id('The account the money leaves (expense, transfer) or arrives in (income). IDs come from get_overview.'),
    to_account_id: id('Transfer only: the account the money goes to.'),
    received: sum('Transfer between accounts in different currencies only (then required): what arrives in to_account_id, in its currency.'),
    fee: { type: 'number', minimum: 0, maximum: MONEY_MAX, description: 'Transfer only: what it costs, in the currency of the account that pays it (fee_from); saved as an expense. Optional.' },
    fee_from: {
        type: 'string', enum: ['account_id', 'to_account_id'],
        description: 'Transfer only: which account pays the fee. account_id (default): on top of amount, as banks charge it. to_account_id: out of what arrives, as when an e-wallet is topped up (amount 15000, fee 1000: 14000 is left there).',
    },
    category_id: id('Income or expense: a category of the same type, from get_overview. Optional.'),
    date: day('YYYY-MM-DD. Default: today (Asia/Jakarta). A later date makes the entry scheduled.'),
    description: { type: 'string', maxLength: 255, description: 'A short note, e.g. "Nasi goreng". Optional.' },
};
const REF = { type: 'string', pattern: '^(transaction|transfer):\\d+$', description: "The entry's ref from list_transactions, e.g. transaction:123 or transfer:45." };

/** A tool; one that gets a field it doesn't know refuses it: a typo such as "category" for "category_id" would be lost without a word. */
function tool(title: string, description: string, properties: object, required: string[], annotations: object, run: Tool['run']): Tool {
    return {
        title, description, inputSchema: { type: 'object', properties, ...required.length && { required }, additionalProperties: false },
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false, ...annotations },
        run: (uid, sent) => { onlyKnown(sent, properties); return run(uid, sent); },
    };
}
export const TOOLS: Record<string, Tool> = {
    get_overview: tool('Finlora overview',
        "Today's date; the user's accounts (id, name, type, balance as of today; an account that is not in rupiah also has its currency and balance_idr); income and expense categories (id, name); "
        + "income, expense and net for a month (default: this month); that month's budgets; active savings goals and debts. Call this first: the other tools need its IDs.",
        { month: { type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])$', description: 'YYYY-MM for the totals and budgets. Default: this month.' } }, [], { readOnlyHint: true }, overview),
    list_transactions: tool('List transactions',
        'Entries between two dates (default: this month), newest first: income, expenses and transfers, plus read-only savings, debt and balance-adjustment movements. '
        + 'Each entry has a ref for update_transaction and delete_transaction. Filter by type, account, category or text.',
        {
            from: day('First day, YYYY-MM-DD. Default: the first day of this month.'),
            to: day('Last day, YYYY-MM-DD. Default: the last day of this month (entries after today are scheduled).'),
            type: { type: 'string', enum: ['income', 'expense', 'transfer', 'other'], description: 'Only this kind. other: savings, debts and balance adjustments.' },
            account_id: id('Only entries of this account.'),
            category_id: id('Only entries of this category.'),
            search: { type: 'string', maxLength: 80, description: 'Text in the description or category name.' },
            limit: { type: 'integer', minimum: 1, maximum: 200, description: 'At most this many entries. Default 50.' },
        }, [], { readOnlyHint: true }, list),
    add_transactions: tool('Add transactions',
        'Record incomes, expenses or transfers: 1 to 100 entries in one call. Either all of them are saved or none: when an entry is wrong, nothing is saved and every problem is listed. '
        + 'An account cannot be left below zero.',
        { items: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'object', properties: ENTRY, required: ['type', 'amount', 'account_id'], additionalProperties: false } } },
        ['items'], { idempotentHint: false }, add),
    update_transaction: tool('Change a transaction',
        'Change an income, expense or transfer by its ref. Give only the fields to change. A new type turns it into another kind of entry, and its ref changes.',
        {
            ref: REF, ...ENTRY,
            category_id: { type: ['integer', 'null'], minimum: 1, description: 'New category of the same type, or null for none.' },
            description: { type: 'string', maxLength: 255, description: 'New note; empty text removes it.' },
        }, ['ref'], { destructiveHint: true }, update),
    delete_transaction: tool('Delete a transaction', "Delete an income, expense or transfer by its ref (a transfer's fee goes with it). This cannot be undone.",
        { ref: REF }, ['ref'], { destructiveHint: true }, remove),
};

// ---------------------------------------------------------------------------
// Reading what the AI sent
// ---------------------------------------------------------------------------
function onlyKnown(sent: Sent, fields: object): void {
    const other = Object.keys(sent).filter((name) => !Object.hasOwn(fields, name));
    if (other.length) no(`Unknown field${other.length > 1 ? 's' : ''}: ${other.join(', ')}. Known: ${Object.keys(fields).join(', ')}.`);
}

function wholeOf(value: unknown, field: string, min = 1, max = DB_INT_MAX): number {
    const n = typeof value === 'string' && /^\d{1,10}$/.test(value) ? Number(value) : value;
    return typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max ? n : no(`${field} must be a whole number from ${min} to ${max}.`);
}
const dayOf = (value: unknown, field: string): string => validDate(value) ? value : no(`${field} must be a date written YYYY-MM-DD, e.g. ${today()}.`);
const textOf = (value: unknown, field: string, most: number): string => typeof value === 'string' ? cut(value.replaceAll('\0', '').trim(), most) : no(`${field} must be text.`);

/** An amount in the money of an account, with the decimals that currency has. */
function amountOf(value: unknown, field: string, cur: string, orNothing = false): TypedAmount {
    const rupiah = cur === 'IDR', n = typeof value === 'string' && /^\d{1,12}(\.\d{1,18})?$/.test(value) ? Number(value) : value;
    if (typeof n !== 'number' || !Number.isFinite(n)) {
        return no(`${field} must be a number of ${rupiah ? 'rupiah, e.g. 25000' : `${cur}, e.g. 12.5`} (a point for decimals, no thousands separators or currency sign).`);
    }
    if (rupiah && n < 1000 && !Number.isInteger(n)) {   // "12.500" on a receipt becomes 12.5 when it is read as a number
        return no(`${field} is ${n}. If ${round(n * 1000)} rupiah was meant, send that: 12.500 with a thousands point arrives as 12.5. Below 1000 rupiah only whole amounts are taken here.`);
    }
    const is = round(n, CURRENCIES[cur].input);
    if (is < 0 || is === 0 && !orNothing) return no(`${field} must be ${orNothing ? '0 or more' : 'more than 0'}.`);
    return is > MONEY_MAX ? no(`${field} is too large: the most Finlora can store is ${MONEY_MAX}.`) : { typed: String(is), is };
}

/** An income or expense (id), or a transfer (transfer_id). The AI knows it by its ref: transaction:123, transfer:45. */
interface Which { id?: number; transfer_id?: number }
const refOf = ({ id, transfer_id }: Which): string => transfer_id ? 'transfer:' + transfer_id : 'transaction:' + id;
function whichOf(ref: unknown): Which {
    const [, kind, digits] = /^(transaction|transfer|saving|debt):(\d{1,10})$/.exec(String(ref)) ?? [], n = Number(digits);
    if (!kind || n < 1 || n > DB_INT_MAX) return no('ref must look like transaction:123 or transfer:45 (from list_transactions).');
    if (kind === 'saving' || kind === 'debt') return no('Savings and debt movements can only be changed in Finlora itself.');
    return kind === 'transfer' ? { transfer_id: n } : { id: n };
}

/** What the AI wants an entry to be. now: what it is so far; a field that wasn't sent stays like that. */
async function wishOf(uid: number, sent: Sent, now: Wish): Promise<Wish> {
    const wish = { ...now };
    if ('type' in sent) wish.kind = ENTRY.type.enum.includes(String(sent.type)) ? String(sent.type) : no('type must be expense, income or transfer.');
    for (const field of ['account_id', 'to_account_id'] as const) {   // these first: they decide which money the amounts are in
        if (!(field in sent)) continue;
        const account = field === 'to_account_id' && sent[field] === null ? 0 : wholeOf(sent[field], field);
        if (account && !await owned('accounts', account, uid)) no(`${field} ${account} is not one of the user's accounts. get_overview lists them.`);
        wish[field] = account;
    }
    const cur = await accountCurrency(uid, wish.account_id), moved = cur !== await accountCurrency(uid, now.account_id);
    const toCur = await accountCurrency(uid, wish.to_account_id ?? 0), toMoved = toCur !== await accountCurrency(uid, now.to_account_id ?? 0);
    if ('amount' in sent) wish.amount = amountOf(sent.amount, 'amount', cur);
    else if (moved) no(`The entry moves to an account in ${cur}: give amount again, in ${cur}.`);
    if ('fee_from' in sent) wish.fee_from = sent.fee_from === null || ENTRY.fee_from.enum.includes(String(sent.fee_from)) ? feeFrom(sent.fee_from) : no('fee_from must be account_id or to_account_id.');
    const feeIn = feeFrom(wish.fee_from) === 'account_id' ? cur : toCur;
    if ('fee' in sent) wish.fee = sent.fee === null ? undefined : amountOf(sent.fee, 'fee', feeIn, true);
    else if (wish.fee?.is && feeIn !== await accountCurrency(uid, now[feeFrom(now.fee_from)] ?? 0)) no(`The fee is now paid from an account in ${feeIn}: give fee again, in ${feeIn} (0 for none).`);
    if ('received' in sent) {
        wish.received = sent.received === null ? undefined : amountOf(sent.received, 'received', toCur);
        if (wish.received && wish.kind === 'transfer' && cur === toCur) no('received is only for a transfer between accounts in different currencies.');
    } else if (toMoved || 'amount' in sent) {
        wish.received = undefined;   // it doesn't fit any more: checkMoneyEntry() asks for it
    }
    if ('category_id' in sent) {
        wish.category_id = sent.category_id === null ? 0 : wholeOf(sent.category_id, 'category_id');
        if (wish.category_id && !await owned('categories', wish.category_id, uid)) no(`category_id ${wish.category_id} is not one of the user's categories. get_overview lists them.`);
    }
    if ('date' in sent) wish.date = dayOf(sent.date, 'date');
    if ('description' in sent) wish.description = sent.description === null ? '' : textOf(sent.description, 'description', 255);
    return wish;
}

/** The entry the AI wants, checked like one from the form; some messages get a hint about the field that is meant. */
async function entryOf(uid: number, sent: Sent, now: Wish): Promise<Entry> {
    const wish = await wishOf(uid, sent, now);
    return checkMoneyEntry(uid, wish).catch((e) => {
        if (!(e instanceof Refused)) throw e;
        const hint = e.message === t('That category does not match the type.') ? ` Give a category_id of the type ${wish.kind}, or leave it out.`
            : e.message === t('Choose the account the money goes to.') ? ' A transfer needs to_account_id.' : '';
        return no(e.message + hint);
    });
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------
/** An amount as the AI gets it: a number, with decimals where there are any. */
const plain = (amount: number, cur = 'IDR'): number => round(amount, cur === 'IDR' ? 2 : 8);

async function overview(uid: number, { month }: Sent): Promise<object> {
    if (month != null && !/^(19[7-9]\d|20\d\d|2100)-(0[1-9]|1[0-2])$/.test(String(month))) no(`month must be written YYYY-MM, e.g. ${today().slice(0, 7)}.`);
    const [y, m] = month == null ? yearMonth() : yearMonth(month + '-01'), totals = await monthTotals(uid, y, m), categories = await categoriesFor(uid), plans = await debtBudgets(uid, y, m);
    const accounts = (await accountsWithBalance(uid, true)).map(({ id, name, type, currency, balance, balance_rp, is_archived }) => ({
        id, name, type, balance: plain(balance, currency), ...currency !== 'IDR' && { currency, balance_idr: balance_rp === null ? null : plain(balance_rp) }, ...!!is_archived && { archived: true },
    }));
    const of = (type: string): object[] => categories.filter((c) => c.type === type).map(({ id, name }) => ({ id, name }));
    return {
        today: today(),
        currency: 'IDR, with sen as decimals where there are any' + ((await accountCurrencies(uid)).size ? ' (an account with its own currency: balance and entries are in that currency)' : ''),
        user: String(await scalar('SELECT fullname FROM users WHERE id = ?', [uid])).trim().split(' ')[0],
        accounts,
        total_balance: plain(await totalBalance(uid)),   // in rupiah, other currencies at the newest rate
        ...await hyperliquidLink(uid) && { not_included: 'The Dashboard also counts a Hyperliquid balance. Finlora does not share that with AI apps, so its total is different from this one.' },
        categories: { expense: of('expense'), income: of('income') },
        month: { month: ym(y, m), income: plain(totals.income), expense: plain(totals.expense), net: plain(totals.net), entries: totals.count },
        budgets: (await budgetStatus(uid, y, m)).map((b) => ({
            category_id: b.category_id, category: b.name, budget: plain(b.amount), spent: plain(b.spent), left: plain(b.remaining), state: b.state,
        })),
        savings_goals: (await goalsWithProgress(uid, 'active')).map((g) => ({
            name: g.name, saved: plain(g.saved), ...g.target_amount !== null && { target: plain(g.target_amount) }, ...g.target_date && { target_date: g.target_date },
        })),
        debts: (await debtsWithBalance(uid, { status: 'active' })).map((d) => {
            const plan = plans.find((b) => b.debt.id === d.id);
            return {
                person: d.person_name, direction: d.type === 'debt' ? 'the user owes' : 'owed to the user', left: plain(d.remaining), ...d.due_date && { due_date: d.due_date },
                ...plan && { planned_for_month: plain(plan.amount), paid_in_month: plain(plan.paid) },
            };
        }),
    };
}

async function list(uid: number, sent: Sent): Promise<object> {
    const [first, last] = monthBounds(...yearMonth()), type = sent.type ?? '';
    const from = sent.from == null ? first : dayOf(sent.from, 'from'), to = sent.to == null ? last : dayOf(sent.to, 'to');
    if (from > to) no('from must be on or before to.');
    if (!['', 'income', 'expense', 'transfer', 'other'].includes(type as string)) no('type must be income, expense, transfer or other.');
    const only = {
        type: String(type), account: sent.account_id == null ? 0 : wholeOf(sent.account_id, 'account_id'), category: sent.category_id == null ? 0 : wholeOf(sent.category_id, 'category_id'),
        text: sent.search == null ? '' : textOf(sent.search, 'search', 80),
    };
    const limit = sent.limit == null ? 50 : wholeOf(sent.limit, 'limit', 1, 200), found = await findEntries(uid, { from, to, ...only }, limit + 1);
    const totals = Object.values(only).some(Boolean) ? null : await periodTotals(uid, from, to);
    return {
        from, to, entries: [...(await shown(uid, found.slice(0, limit))).values()], more: found.length > limit,
        ...totals && { totals: { income: plain(totals.income), expense: plain(totals.expense), net: plain(totals.net) } },
    };
}

/** Entries as the AI sees them, by ref. */
async function shown(uid: number, entries: Entered[]): Promise<Map<string, object>> {
    const fees = await transferFees(uid, entries.filter((r) => r.src === 'transfer').map((r) => r.ref_id)), out = new Map<string, object>();
    for (const r of entries) {
        const cur = await accountCurrency(uid, r.account_id), toCur = await accountCurrency(uid, r.other_account_id ?? 0), fee = fees.get(r.ref_id);
        const ref = `${r.src === 'tx' ? 'transaction' : r.src}:${r.ref_id}`, note = r.note && { description: r.note };
        const more = r.src === 'tx' ? {
            ...r.category_id !== null && { category_id: r.category_id, category: r.category }, ...note, ...r.fee_of && { transfer_fee_of: 'transfer:' + r.fee_of },
            ...r.kind === 'adjustment' && { balance_change: plain(r.delta, cur), read_only: true },
        } : r.src === 'transfer' ? {
            to_account_id: r.other_account_id, to_account: r.other_account_name, ...toCur !== cur && { received: plain(r.other_amount!, toCur), received_currency: toCur },
            ...fee && (fee.account_id === r.account_id ? { fee: plain(fee.amount, cur) } : { fee: plain(fee.amount, toCur), fee_from: 'to_account_id' }), ...note,
        } : { [r.src === 'saving' ? 'goal' : 'person']: r.title, read_only: true };
        out.set(ref, {
            ref, date: r.date, kind: r.kind === 'transfer_out' ? 'transfer' : r.kind, amount: Math.abs(plain(r.delta, cur)),
            ...cur !== 'IDR' && { currency: cur, amount_idr: Math.abs(plain(r.rp!)) }, account_id: r.account_id, account: r.account_name, ...more, ...r.date > today() && { scheduled: true },
        });
    }
    return out;
}
/** These entries, in this order. */
async function look(uid: number, which: Which[]): Promise<object[]> {
    const ids = (field: keyof Which): number[] => which.flatMap((one) => one[field] ?? []);
    const found = await shown(uid, await entriesWhere(uid, "(l.src = 'tx' AND l.ref_id = ANY(?) OR l.src = 'transfer' AND l.ref_id = ANY(?))", [ids('id'), ids('transfer_id')], which.length));
    return which.map((one) => found.get(refOf(one)) ?? { ref: refOf(one) });
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------
/** Writes everything together, or nothing at all when an account would be left with less than nothing. */
async function write<T>(uid: number, work: () => Promise<T>, removes = false): Promise<T> {
    const done = await transaction(() => withinBalances(uid, work, removes)).catch((e) => {
        throw e instanceof Refused ? new Refused(`Nothing was saved. ${e.message} Tell the user this and ask what is missing. Do not make up an income to get past it.`) : e;
    });
    await markChanged(uid);   // the pages that are open show it by themselves
    return done;
}

async function add(uid: number, { items }: Sent): Promise<object> {
    if (!Array.isArray(items) || !items.length || items.length > 100) return no('items must be a list of 1 to 100 entries.');
    const entries: Entry[] = [], problems: string[] = [];
    for (const [i, item] of items.entries()) {
        try {
            if (!isObject(item)) return no('Each entry must be an object.');
            const missing = ['type', 'amount', 'account_id'].filter((field) => !(field in item));
            if (missing.length) no(`missing ${missing.join(', ')}.`);
            onlyKnown(item, ENTRY);
            entries.push(await entryOf(uid, item, { kind: '', amount: { typed: '', is: null }, date: today(), description: '', account_id: 0 }));
        } catch (e) {
            if (!(e instanceof Refused)) throw e;
            problems.push(`Entry ${i + 1}: ${e.message}`);
        }
    }
    if (problems.length) return no('Nothing was saved.\n' + problems.join('\n'));

    const saved = await write(uid, async () => {
        const all: Which[] = [];
        for (const entry of entries) all.push(await writeMoneyEntry(uid, entry));
        return all;
    });
    const warnings = new Set<string>();
    for (const { kind, category_id, date } of entries) {
        const warning = kind === 'expense' && await budgetAlert(uid, category_id, date);
        if (warning) warnings.add(warning);
    }
    return { saved: saved.length, entries: await look(uid, saved), ...warnings.size > 0 && { budget_warnings: [...warnings] } };
}

/** An entry as it is now. The AI may change it and delete it, otherwise this says why not. */
async function entryNow(uid: number, which: Which): Promise<Wish> {
    const ref = refOf(which), amount = (is: number): TypedAmount => ({ typed: String(is), is });
    const its = await owned(which.id ? 'transactions' : 'transfers', which.id ?? which.transfer_id!, uid);
    if (!its) return no(`There is no entry ${ref}. List the entries again.`);
    const same = { date: its.date, description: its.description ?? '', ...which };
    if (which.id) {
        if (its.transfer_id) no(`${ref} is the fee of transfer:${its.transfer_id}: change or delete that transfer instead.`);
        if (its.type === 'adjustment') no('Balance adjustments can only be changed in Finlora itself.');
        const own = await row('SELECT amount FROM foreign_amounts WHERE transaction_id = ? AND user_id = ?', [its.id, uid]);
        return { ...same, kind: its.type, amount: amount(own?.amount ?? its.amount), account_id: its.account_id, category_id: its.category_id ?? 0 };
    }
    const own = new Map((await rows('SELECT account_id, amount FROM foreign_amounts WHERE transfer_id = ? AND user_id = ?', [its.id, uid])).map((r: Row) => [r.account_id, r.amount]));
    const { from_account_id: from, to_account_id: to } = its, fee = (await transferFees(uid, [its.id])).get(its.id), across = await accountCurrency(uid, from) !== await accountCurrency(uid, to);
    return {
        ...same, kind: 'transfer', amount: amount(own.get(from) ?? its.amount), account_id: from, to_account_id: to,
        fee: amount(fee?.amount ?? 0), fee_from: fee?.account_id === to ? 'to_account_id' : 'account_id', received: across ? amount(own.get(to) ?? its.amount) : undefined,
    };
}

async function update(uid: number, { ref, ...changes }: Sent): Promise<object> {
    const which = whichOf(ref), now = await entryNow(uid, which);
    if (!Object.keys(changes).length) no('Nothing to change: give at least one field besides ref.');
    const entry = await entryOf(uid, changes, now), saved = await write(uid, () => writeMoneyEntry(uid, entry)), is = refOf(saved);
    return { updated: (await look(uid, [saved]))[0], ...is !== refOf(which) && { note: `Its type changed, so its ref is now ${is}.` } };
}

async function remove(uid: number, { ref }: Sent): Promise<object> {
    const which = whichOf(ref);
    await entryNow(uid, which);
    const [was] = await look(uid, [which]), done = await write(uid, () => deleteMoneyEntry(uid, which.id ?? 0, which.transfer_id ?? 0), true);
    return done === 'transaction' || done === 'transfer' ? { deleted: was } : no(`${refOf(which)} could not be deleted. List the entries again.`);
}
