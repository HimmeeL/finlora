/** Transactions: every entry of a month. What the "Add" button of every page writes down is saved here too. */
import { requireLogin } from '../auth.ts';
import { input, inputId, isPost, Refused, url } from '../ctx.ts';
import { accountCurrency, curMoney, parseAmount } from '../currency.ts';
import { planDialog, planEditButton } from '../dialogs.ts';
import {
    budgetAlert, changePlanEntry, checkMoneyEntry, deleteMoneyEntry, deletePlanEntry, feeFrom, scheduledShortage, writeMoneyEntry, type Plan, type TypedAmount,
} from '../entries.ts';
import {
    accountsWithBalance, categoriesFor, dailySums, entryId, entryUrl, findEntries, ledgerKindLabel, owned, periodTotals, sum, transferFees, type Account, type Entered, type TransferFee,
} from '../finance.ts';
import { csrfField, flash, handleForm, saveMoney } from '../forms.ts';
import { each, eachAsync, html, type Html } from '../html.ts';
import { dn, fmtDate, fmtDay, fmtWeekdayDate, monthName, t, th, tn } from '../i18n.ts';
import { appPage } from '../layout.ts';
import { money, pct, round } from '../money.ts';
import { monthBounds, parseYm, today, validDate, ym } from '../time.ts';
import { amountTyped, noteTyped, rupiahAccountTyped } from '../typed.ts';
import { amount, amountNote, badge, emptyState, figure, icon, iconTile, monthSwitcher, optionLook, options, statCard, statMeta } from '../ui.ts';
import { dayStrip, sparkLine } from '../visuals.ts';
import { cameFrom } from '../web.ts';

// ---------------------------------------------------------------------------
// The forms
// ---------------------------------------------------------------------------
/** An income, an expense or a transfer: the same checks and the same saving as for AI apps (entries.ts). */
async function save(uid: number): Promise<void> {
    const cur = await accountCurrency(uid, inputId('account_id')), toCur = await accountCurrency(uid, inputId('to_account_id'));
    const typed = (name: string, its: string): TypedAmount => ({ typed: input(name), is: parseAmount(input(name), its) });
    const entry = await checkMoneyEntry(uid, {
        kind: input('kind'), amount: typed('amount', cur), date: input('date'), description: input('description'), account_id: inputId('account_id'), category_id: inputId('category_id'),
        to_account_id: inputId('to_account_id'), received: typed('received', toCur), fee: typed('fee', feeFrom(input('fee_from')) === 'account_id' ? cur : toCur), fee_from: input('fee_from'),
        id: inputId('id'), transfer_id: inputId('transfer_id'),
    });
    const { updated } = await saveMoney(() => writeMoneyEntry(uid, entry)), { kind, date } = entry;

    const name = { expense: 'Expense', income: 'Income', transfer: 'Transfer' }[kind];
    flash('success', t(`${name} of {amount} ${updated ? 'updated' : 'saved'}.`, { amount: curMoney(entry.amount, cur) }) + (date > today() ? ' ' + t('It is scheduled for {date}.', { date: fmtDate(date) }) : ''));
    const short = kind === 'income' ? 0 : await scheduledShortage(uid, entry.account_id, date);
    if (short) flash('warning', t('So far {account} is {amount} short for that day.', { account: dn((await owned('accounts', entry.account_id, uid))!.name), amount: curMoney(short, cur) }));
    const alert = kind === 'expense' && await budgetAlert(uid, entry.category_id, date);
    if (alert) flash('warning', alert);
}

/** The deposit, withdrawal or debt entry that a form is about. */
const planTyped = (): [Plan, number] | null => inputId('saving_id') ? ['saving', inputId('saving_id')] : inputId('debt_entry_id') ? ['debt', inputId('debt_entry_id')] : null;

/** One of those, changed (planDialog()). */
async function change(uid: number): Promise<void> {
    const plan = planTyped(), amount = amountTyped(), date = input('date');
    if (!plan) throw new Refused(t('That entry no longer exists.'));
    if (!validDate(date)) throw new Refused(t('Pick a valid date.'));
    const account = await rupiahAccountTyped(uid);
    await saveMoney(() => changePlanEntry(uid, ...plan, { amount, accountId: account?.id ?? null, date, note: noteTyped() }));
    flash('success', t('Entry updated.'));
}

async function remove(uid: number): Promise<void> {
    const plan = planTyped();
    if (plan) {
        await saveMoney(() => deletePlanEntry(uid, ...plan), true);
        return flash('success', t('Entry deleted.'));
    }
    const done = await saveMoney(() => deleteMoneyEntry(uid, inputId('id'), inputId('transfer_id')), true);
    if (done === 'missing') throw new Refused(t('That entry no longer exists.'));
    if (done === 'fee') throw new Refused(t('This is a transfer fee. Edit or delete the transfer instead.'));
    flash('success', t(done === 'transfer' ? 'Transfer deleted.' : 'Transaction deleted.'));
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------
/** What is looked for; '' and 0: everything. */
interface Filter { type: string; account: number; category: number; text: string }

export async function transactions(): Promise<Html> {
    const { id: uid } = await requireLogin();
    if (isPost()) return handleForm({ save, change, delete: remove }, uid, cameFrom());

    const [year, month] = parseYm(input('month')), [from, to] = monthBounds(year, month);
    const filter: Filter = {
        type: ['income', 'expense', 'transfer', 'other'].includes(input('type')) ? input('type') : '',
        account: inputId('account'), category: inputId('category'), text: input('q', 80),
    };
    const list = await findEntries(uid, { from, to, ...filter }, 600), filtered = Object.values(filter).some(Boolean);
    const fees = await transferFees(uid, list.filter((r) => r.src === 'transfer').map((r) => r.ref_id));
    const totals = await periodTotals(uid, from, to), days = await dailySums(uid, from, to);
    let left = 0;   // of the month, day after day until today
    const kept = [0, ...[...days.income].filter(([day]) => day <= today()).map(([day, income]) => left += income - days.expense.get(day)!)];
    const line = sparkLine(kept), rate = totals.savings_rate;
    const add = (text: string): Html => html`<button type="button" class="btn btn-primary" data-open="tx-modal" data-title="${t('New transaction')}">${icon('plus')} ${text}</button>`;

    return appPage({ title: t('Transactions'), active: 'transactions', subtitle: t('Every rupiah in and out'), actions: add(t('New')) }, html`
<div class="row-between wrap">
    ${monthSwitcher(year, month)}
    <span class="text-sm text-3">${tn(list.length, '{n} entry shown', '{n} entries shown')}<span class="hide-sm"> · ${th('press {key} to add', { key: html`<kbd class="badge badge-outline">N</kbd>` })}</span></span>
</div>

<div class="grid grid-4">
    ${statCard('income', 'arrow-down-left', t('Income'), figure(money(totals.income), 'text-income'), dayStrip(days.income, 'income'))}
    ${statCard('expense', 'arrow-up-right', t('Spending'), figure(money(totals.expense), 'text-expense'), dayStrip(days.expense, 'expense'))}
    ${statCard('primary', 'scale', t('Net'), figure(amount(totals.net)), line && html`<span class="day-line">${line}</span>`)}
    ${statCard('warning', 'percentage', t('Kept'), figure(rate === null ? '-' : pct(rate)), statMeta(t('of income this month')),
        rate !== null && html`<span class="ring ring--share c-blue" style="--p:${round(Math.max(0, Math.min(100, rate)), 1)}" aria-hidden="true"></span>`)}
</div>

${filterCard(filter, ym(year, month), await accountsWithBalance(uid, true), await categoriesFor(uid), filtered)}

<div class="card">
    ${!list.length ? emptyState('receipt-off', t(filtered ? 'Nothing matches these filters' : 'No transactions this month'),
        filtered ? t('Try another filter or clear the search.') : t('Add your first expense or income for {month}.', { month: monthName(month) }), add(t('Add transaction')))
        : html`<div class="list tx-list">${await eachAsync(Map.groupBy(list, (r) => r.date), async (its, day) => {
            const net = sum(its.map((r) => r.kind === 'income' || r.kind === 'expense' ? r.rp ?? r.delta : 0));   // in rupiah, whatever the account's currency
            return html`
            <div class="list-group" data-key="${day}" data-date="${fmtWeekdayDate(day)}">
                <div class="list-group__head"><span>${fmtDay(day)}${day > today() && ' · ' + t('scheduled')}</span><span>${net !== 0 && amount(net)}</span></div>
                ${await eachAsync(its, (r) => entryRow(uid, r, fees.get(r.ref_id)))}
            </div>`;
        })}
        </div>`}
</div>

${await planDialog(uid)}
<form method="post" id="entry-delete" hidden>${csrfField()}<input type="hidden" name="action" value="delete"></form>
${DETAILS()}`);
}

function filterCard({ type, account, category, text }: Filter, month: string, accounts: Account[], categories: Awaited<ReturnType<typeof categoriesFor>>, filtered: boolean): Html {
    const chosen = [type, account, category].filter(Boolean).length;
    return html`<div class="card tx-filter">
    <form class="card__body toolbar" method="get" autocomplete="off">
        <input type="hidden" name="month" value="${month}">
        <div class="input-icon">${icon('search')}<input class="input" type="search" name="q" value="${text}" placeholder="${t('Search transactions')}" enterkeyhint="search"></div>
        <button type="button" class="btn btn-secondary toolbar__more${chosen > 0 && ' is-on'}" data-toggle-filters aria-expanded="false">${icon('adjustments-horizontal')} ${t('Filter')}${chosen > 0 && html` <span class="count">${chosen}</span>`}</button>
        <select class="select" name="type" data-autosubmit aria-label="${t('Type')}">${options([
            { value: '', label: t('All types') },
            { value: 'expense', label: t('Expenses'), look: optionLook('arrow-up-right', 'pink') },
            { value: 'income', label: t('Income'), look: optionLook('arrow-down-left', 'green') },
            { value: 'transfer', label: t('Transfers'), look: optionLook('arrows-exchange', 'blue') },
            { value: 'other', label: t('Savings, debts, adjustments'), look: optionLook('pig-money', 'teal') },
        ], type)}</select>
        <select class="select" name="account" data-autosubmit aria-label="${t('Account')}">${options(accounts.map((a) => ({ value: a.id, label: dn(a.name), look: optionLook(a.type_icon, a.color) })), account, t('All accounts'))}</select>
        <select class="select" name="category" data-autosubmit aria-label="${t('Category')}">
            <option value="">${t('All categories')}</option>${each({ expense: t('Expenses'), income: t('Income') }, (group, kind) => html`
            <optgroup label="${group}">${options(categories.filter((c) => c.type === kind).map((c) => ({ value: c.id, label: dn(c.name), look: optionLook(c.icon, c.color) })), category)}</optgroup>`)}
        </select>
        <button class="btn btn-secondary" type="submit">${icon('filter')} ${t('Apply')}</button>
        ${filtered && html`<a class="btn btn-ghost" href="?month=${month}">${t('Clear')}</a>`}
    </form>
</div>`;
}

// ---------------------------------------------------------------------------
// The entries
// ---------------------------------------------------------------------------
/** How an entry looks in the list, and what can be done with it. */
interface Look {
    tile: Html;
    /** The small line under its title. */
    about: Html;
    amount: Html;
    /** What its details say, besides the title and the amount (see DETAILS). */
    facts: Record<string, string>;
    /** What the form starts with when it is changed; a deposit or a debt entry has a pencil of its own instead. */
    fill?: object;
    pencil?: Html;
    /** The name its number is sent under when it is deleted. Without one it can't go on its own. */
    bin?: 'id' | 'transfer_id' | 'saving_id' | 'debt_entry_id';
    /** What it belongs to. */
    link?: [text: string, icon: string, address: string];
}
const tile = (tone: string, sign: string): Html => html`<span class="icon-tile icon-tile--md is-${tone}">${icon(sign)}</span>`;
const line = (...parts: string[]): Html => html`${parts.map((part, i) => html`${i > 0 && html`<span class="sep"></span>`}<span>${part}</span>`)}`;

function transfer(r: Entered, cur: string, fee: Fee | undefined): Look {
    const from = dn(r.account_name), to = dn(r.other_account_name ?? '?');
    return {
        tile: tile('primary', 'arrows-exchange'), about: line(`${from} → ${to}`), amount: amount(-r.delta, 'transfer', cur, false),
        facts: { kind: t('Transfer'), from, to, fee: fee ? `${curMoney(fee.amount, fee.currency)} · ${fee.account_id === r.account_id ? from : to}` : '' },
        // the accounts first: they set the currency of the amounts after them (app.ts)
        fill: {
            transfer_id: r.ref_id, kind: 'transfer', account_id: r.account_id, to_account_id: r.other_account_id, ...fee && { fee_from: fee.account_id === r.account_id ? 'account_id' : 'to_account_id' },
            amount: -r.delta, received: r.other_amount ?? '', fee: fee?.amount ?? '', description: r.note ?? '', date: r.date,
        },
        bin: 'transfer_id',
    };
}

/** An income, an expense or a balance adjustment. */
function transaction(r: Entered, cur: string): Look {
    const adjusted = r.kind === 'adjustment', account = dn(r.account_name), category = r.category !== null ? dn(r.category) : t(adjusted ? 'Adjustment' : 'Uncategorized');
    const look: Look = {
        tile: adjusted ? tile('neutral', 'adjustments') : iconTile(r.icon || 'tag', r.color), about: r.fee_of ? line(category, account, t('transfer fee')) : line(category, account),
        amount: amount(r.delta, adjusted ? 'neutral' : r.kind as 'income' | 'expense', cur), facts: { kind: r.fee_of ? t('Transfer fee') : ledgerKindLabel(r.kind), account, category: adjusted ? '' : category },
    };
    if (adjusted) return { ...look, bin: 'id', link: [t('Open account'), 'wallet', url('/account', { id: r.account_id })] };
    if (r.fee_of) return { ...look, link: [t('Open the transfer'), 'arrows-exchange', entryUrl({ src: 'transfer', ref_id: r.fee_of, date: r.date })] };
    return { ...look, bin: 'id', fill: { id: r.ref_id, kind: r.kind, account_id: r.account_id, amount: Math.abs(r.delta), category_id: r.category_id ?? '', description: r.note ?? '', date: r.date } };
}

/** A deposit or withdrawal of a goal, or an entry of a debt. */
function planned(r: Entered, plan: Plan): Look {
    const goal = plan === 'saving', note = r.note ?? '', sign = goal ? r.icon || 'pig-money' : 'file-invoice', kind = ledgerKindLabel(r.kind), account = dn(r.account_name);
    return {
        tile: goal ? iconTile(sign, r.color || 'teal') : tile('warning', sign), about: line(kind, account), amount: amount(r.delta, 'neutral'), facts: { kind, account, note },
        pencil: planEditButton(plan, { id: r.ref_id, account_id: r.account_id, amount: Math.abs(r.delta), date: r.date, note }, `${kind} · ${r.title}`, html` tabindex="-1"`),
        bin: goal ? 'saving_id' : r.kind.endsWith('_principal') ? undefined : 'debt_entry_id',
        link: goal ? [t('Open goal'), sign, url('/savings', { goal: r.goal_id })] : [t('Open record'), sign, url('/debt', { id: r.debt_id })],
    };
}

/** What a transfer cost, with the currency of the account that paid it. */
interface Fee extends TransferFee { currency: string }
async function entryRow(uid: number, r: Entered, cost: TransferFee | undefined): Promise<Html> {
    const cur = await accountCurrency(uid, r.account_id), later = r.date > today(), moved = r.src === 'transfer';
    const look = r.src === 'transfer' ? transfer(r, cur, cost && { ...cost, currency: await accountCurrency(uid, cost.account_id) }) : r.src === 'tx' ? transaction(r, cur) : planned(r, r.src);
    const facts = Object.fromEntries(Object.entries({ ...look.facts, added: `${fmtDate(r.created_at)}, ${r.created_at.slice(11, 16)}` }).filter(([, text]) => text));
    const { link, fill, bin } = look;
    return html`
                <div class="list-row${later && ' is-scheduled'}" id="${entryId(r)}">
                    <button type="button" class="list-row__open" data-facts="${JSON.stringify(facts)}" aria-label="${t('Details of {what}', { what: dn(r.title) })}"></button>
                    ${look.tile}
                    <div class="list-row__main">
                        <span class="list-row__title">${dn(r.title)}</span>
                        <span class="list-row__meta">${look.about}</span>
                    </div>
                    <div class="list-row__actions">
                        ${link && html`<a href="${link[2]}" hidden>${icon(link[1])} ${link[0]}</a>`}
                        ${fill && html`<button type="button" class="btn btn-ghost btn-icon btn-sm" tabindex="-1" data-open="tx-modal" data-title="${t(moved ? 'Edit transfer' : 'Edit transaction')}" data-fill="${JSON.stringify(fill)}" aria-label="${t('Edit')}">${icon('pencil')}</button>`}${look.pencil}
                        ${bin && html`<button type="submit" class="btn btn-danger-ghost btn-icon btn-sm" tabindex="-1" form="entry-delete" name="${bin}" value="${r.ref_id}" data-confirm="${t(moved ? 'Delete this transfer? Balances will be recalculated.' : fill ? 'Delete this transaction? Balances will be recalculated.' : 'Delete this entry? The account balance will be recalculated.')}" aria-label="${t('Delete')}">${icon('trash')}</button>`}
                    </div>
                    <div class="list-row__end">${look.amount}${await amountNote(uid, r)}${later && badge(t('Scheduled'), 'neutral', 'clock')}</div>
                </div>`;
}

/** One entry in full. app.ts fills it in from the row that was clicked; at the bottom come the row's own buttons. */
const DETAILS = (): Html => html`<div class="modal" id="entry-detail" role="dialog" aria-modal="true" aria-labelledby="entry-title" hidden>
    <div class="modal__dialog modal__dialog--sm detail">
        <button type="button" class="btn btn-ghost btn-icon btn-sm detail__close" data-close aria-label="${t('Close')}">${icon('x')}</button>
        <div class="modal__body">
            <div>
                <span class="detail__tile"></span>
                <h2 class="detail__title" id="entry-title"></h2>
                <span class="stat__value detail__amount"></span>
                <span class="amount-note num"></span>
                <div class="detail__badges"><span class="badge" data-fact="kind"></span><span class="badge badge-neutral" data-when-scheduled>${icon('clock')} ${t('Scheduled')}</span></div>
            </div>
            <dl class="figures">${each({
                category: 'Category', account: 'Account', from: 'From account', to: 'To account', fee: 'Transfer fee', date: 'Date', note: 'Note', added: 'Written down',
            }, (name, fact) => html`
                <div data-fact="${fact}"><dt>${t(name)}</dt><dd></dd></div>`)}
            </dl>
        </div>
        <div class="modal__foot"></div>
    </div>
</div>`;
