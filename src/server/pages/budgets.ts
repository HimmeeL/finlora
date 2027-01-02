/** Budgets: a limit for each category of spending, every month anew. */
import { requireLogin } from '../auth.ts';
import { input, inputId, isPost, Refused, url } from '../ctx.ts';
import { accountCurrency } from '../currency.ts';
import { q, scalar, type Row } from '../db.ts';
import { buttonForm, formDialog } from '../dialogs.ts';
import {
    budgetDaysLeft, budgetStatus, budgetTotals, categoriesFor, categoryEntries, categoryMonths, debtBudgets, debtsWithBalance, debtWithBalance, entryUrl, moneyToPlan, owned, sum, withoutBudget,
    type Budget, type DebtBudget, type MoneyPlan, type Movement, type PlanLine, type Slice,
} from '../finance.ts';
import { csrfField, flash, handleForm, saveOnce } from '../forms.ts';
import { each, eachAsync, html, type Html, type Put } from '../html.ts';
import { dn, fmtDayMonth, monthName, t, tn } from '../i18n.ts';
import { appPage } from '../layout.ts';
import { addEntry, entryFields } from './debt.ts';
import { colors, letters } from './debts.ts';
import { money, moneyShort, NBSP, pct, round } from '../money.ts';
import { dayOf, daysIn, parseYm, shiftMonth, today, ym, yearMonth } from '../time.ts';
import { amountTyped } from '../typed.ts';
import {
    amount, amountNote, badge, bigMoney, cardHead, emptyState, field, figure, heroCard, icon, iconTile, monthSwitcher, optionLook, options, paletteKey, progressBar, type Choice,
} from '../ui.ts';

// ---------------------------------------------------------------------------
// The forms. The month goes along in their address.
// ---------------------------------------------------------------------------
async function save(uid: number): Promise<void> {
    if (input('category_id').startsWith('d')) return planDebt(uid, planId('category_id'));
    const id = inputId('id'), category = await owned('categories', inputId('category_id'), uid);
    if (category?.type !== 'expense') throw new Refused(t('Choose a spending category.'));
    const amount = amountTyped('amount', 'a budget amount'), old = await owned('budgets', id, uid), name = dn(category.name);
    if (id && !old) throw new Refused(t('That budget no longer exists.'));
    const [year, month] = old ? [old.year, old.month] : parseYm(input('month'));
    const same = await scalar('SELECT id FROM budgets WHERE user_id = ? AND category_id = ? AND year = ? AND month = ?', [uid, category.id, year, month]);
    if (old && same && same !== id) throw new Refused(t('{category} already has a budget this month.', { category: name }));
    await saveOnce(async () => {
        if (input('id').startsWith('d')) await q('DELETE FROM debt_budgets WHERE id = ? AND user_id = ?', [planId(), uid]);   // it was for a debt
        await (old || same ? q('UPDATE budgets SET category_id = ?, amount = ? WHERE id = ? AND user_id = ?', [category.id, amount, old?.id ?? same, uid])
            : q('INSERT INTO budgets (user_id, category_id, amount, year, month) VALUES (?, ?, ?, ?, ?)', [uid, category.id, amount, year, month]));
    });
    flash('success', t('{category} budget set to {amount}.', { category: name, amount: money(amount) }));
}

/** In the form of the budgets, a debt and what is planned for it have a "d" before their number. */
const planId = (name = 'id'): number => /^d\d{1,9}$/.test(input(name)) ? Number(input(name).slice(1)) : 0;

/** What is to be paid back of a debt this month. */
async function planDebt(uid: number, debtId: number): Promise<void> {
    const debt = await debtWithBalance(uid, debtId), amount = amountTyped('amount', 'a budget amount'), [year, month] = parseYm(input('month'));
    if (debt?.type !== 'debt' || debt.status !== 'active') throw new Refused(t('That debt is paid, or not there any more.'));
    const same = (await debtBudgets(uid, year, month)).find((b) => b.debt.id === debtId), most = sum([debt.remaining, same?.paid ?? 0]);
    if (input('id') && same && same.id !== planId()) throw new Refused(t('{category} already has a budget this month.', { category: debt.person_name }));
    if (amount > most) throw new Refused(t('Only {amount} is left. Enter that amount or less.', { amount: money(most) }));
    await saveOnce(async () => {
        await q('DELETE FROM debt_budgets WHERE id = ? AND user_id = ? AND debt_id <> ?', [planId(), uid, debtId]);   // it was for another debt
        await q('DELETE FROM budgets WHERE id = ? AND user_id = ?', [inputId('id'), uid]);   // or for a category
        await q(`INSERT INTO debt_budgets (user_id, debt_id, amount, year, month) VALUES (?, ?, ?, ?, ?)
              ON CONFLICT (user_id, debt_id, year, month) DO UPDATE SET amount = EXCLUDED.amount`, [uid, debtId, amount, year, month]);
    });
    flash('success', t('Plan for {name} set to {amount}.', { name: debt.person_name, amount: money(amount) }));
}

/** A payment of a debt, from its card: it counts for the month of that card. */
async function pay(uid: number): Promise<void> {
    const [year, month] = parseYm(input('month')), plan = (await debtBudgets(uid, year, month)).find((b) => b.id === planId());
    if (!plan) throw new Refused(t('That budget no longer exists.'));
    const { amount, debt: { status, person_name: name } } = await addEntry(uid, plan.debt, 'payment', ym(year, month));
    flash('success', status === 'settled' ? t('All settled! 🎉') : t('{amount} paid to {name}.', { amount: money(amount), name }));
}

async function remove(uid: number): Promise<void> {
    if (input('id').startsWith('d')) {
        const id = planId();
        if (!await owned('debt_budgets', id, uid)) throw new Refused(t('That budget no longer exists.'));
        await saveOnce(() => q('DELETE FROM debt_budgets WHERE id = ? AND user_id = ?', [id, uid]));
        flash('success', t('Plan removed. The debt itself stays.'));
        return;
    }
    if (!await owned('budgets', inputId('id'), uid)) throw new Refused(t('That budget no longer exists.'));
    await saveOnce(() => q('DELETE FROM budgets WHERE id = ? AND user_id = ?', [inputId('id'), uid]));
    flash('success', t('Budget removed.'));
}

/** The budgets of the month before, for the categories that have none yet, and the debts that were planned then and are still open. */
async function copy(uid: number): Promise<void> {
    const [year, month] = parseYm(input('month')), before = shiftMonth(year, month, -1), name = monthName(before[1]);
    const debts = (await debtBudgets(uid, ...before)).filter(({ debt }) => debt.status === 'active' && debt.remaining > 0);
    const copied = await saveOnce(async () => {
        let n = await q(`INSERT INTO budgets (user_id, category_id, amount, year, month)
              SELECT user_id, category_id, amount, CAST(? AS INTEGER), CAST(? AS INTEGER) FROM budgets WHERE user_id = ? AND year = ? AND month = ? ON CONFLICT DO NOTHING`, [year, month, uid, ...before]);
        for (const { debt, amount } of debts) {
            n += await q('INSERT INTO debt_budgets (user_id, debt_id, amount, year, month) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING', [uid, debt.id, Math.min(amount, debt.remaining), year, month]);
        }
        return n;
    });
    if (copied) flash('success', tn(copied, 'Copied {n} budget from {month}.', 'Copied {n} budgets from {month}.', { month: name }));
    else flash('info', t('Nothing new to copy from {month}.', { month: name }));
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------
/** The month that is shown. */
interface Shown {
    year: number; month: number;
    /** "December 2026" */
    name: string;
    /** It is this month. */
    now: boolean;
    daysLeft: number;
    /** How much of it is over, in percent: the thin line in the bars. null: not this month. */
    over: number | null;
    /** Where its forms are sent. */
    to: string;
}

export async function budgets(): Promise<Html> {
    const { id: uid } = await requireLogin(), [year, month] = parseYm(input('month')), to = url('/budgets', { month: ym(year, month) });
    if (isPost()) return handleForm({ save, copy, pay, delete: remove }, uid, to);

    const all = await budgetStatus(uid, year, month), its = budgetTotals(all), debts = await debtBudgets(uid, year, month), bare = await withoutBudget(uid, all, year, month), now = ym(year, month) === ym(...yearMonth());
    const shown: Shown = { year, month, name: `${monthName(month)} ${year}`, now, daysLeft: budgetDaysLeft(year, month), over: now ? dayOf() / daysIn() * 100 : null, to };
    const ahead = year * 12 + month - yearMonth()[0] * 12 - yearMonth()[1];   // (a month that is over isn't planned any more, and one in years not yet)
    const plan = ahead < 0 || ahead > 12 ? null : await moneyToPlan(uid, year, month, all, debts);
    // Six months of spending per category: the three before this one say what is usual, and rounded up that is a suggestion.
    const spending = await categoryMonths(uid, 6, year, month), usual = new Map([...spending].map(([id, months]) => [id, sum([...months.values()].slice(2, 5)) / 3]));
    const about = (id: number): number => Math.ceil((usual.get(id) ?? 0) / 10_000) * 10_000;
    const categories = await categoriesFor(uid, 'expense'), ideas = categories.filter((c) => about(c.id) > 0 && ![...all, ...bare].some((b) => b.category_id === c.id)).slice(0, 6);
    const records = await debtsWithBalance(uid), color = colors(records), open = records.filter((d) => d.type === 'debt' && d.status === 'active' && d.remaining > 0);
    const entries = await categoryEntries(uid, all.map((b) => b.category_id), year, month);
    const add = html`<button type="button" class="btn btn-primary" data-open="budget-modal" data-title="${t('New budget')}">${icon('plus')} ${t('New budget')}</button>`;

    return appPage({
        title: t('Budgets'), active: 'budgets', subtitle: t('Spending limits per category, every month'),
        actions: html`${buttonForm({ action: 'copy' }, html`<button class="btn btn-secondary" type="submit">${icon('copy')} ${t('Copy last month')}</button>`, { inline: true, to })}${add}`,
    }, html`
<div class="row-between wrap">${monthSwitcher(year, month)}</div>

${plan && plan.ready > 0 ? monthPlan(plan, shown, its, bare) : all.length > 0 && heroCard(html`${badge(shown.name, 'glass', 'chart-donut')}
            ${figure(money(Math.max(0, its.remaining)), 'stat__value--lg num', 'div')}
            <p class="text-2">${its.remaining >= 0 ? t('left to spend') : t('over budget by {amount}', { amount: money(-its.remaining) })} · ${t('{spent} of {total} used', { spent: money(its.spent), total: money(its.amount) })}</p>
            ${progressBar(its.pct, 'primary', '', shown.over)}
            ${now && html`<p class="text-xs text-2">${t('The thin line is today. Past it, you spend faster than the month goes by.')}</p>`}`, [
        { name: t('Per day left'), value: now && shown.daysLeft > 0 ? moneyShort(Math.max(0, its.remaining) / shown.daysLeft) : '-' },
        { name: t('Days left'), value: shown.daysLeft },
        { name: t('Near the limit'), value: its.warning },
        { name: t('Over the limit'), value: its.over },
    ])}

${!all.length && !debts.length && !bare.length && html`<div class="card">${emptyState('chart-donut', t('No budgets for {month}', { month: monthName(month) }), t('Pick a category and a monthly limit. Finlora tracks the rest as you spend.'), add)}</div>`}

${part('left', '', [...all.filter((b) => b.remaining > 0).map((b) => budgetCard(b, shown)), ...debts.filter((b) => b.remaining > 0).map((b) => debtCard(b, color(b.debt), shown))])}
${part('bare', t('No budget yet'), bare.map((c) => bareCard(c, shown)))}
${part('limit', t('Limit'), [...all.filter((b) => !b.remaining).map((b) => budgetCard(b, shown)), ...debts.filter((b) => !b.remaining).map((b) => debtCard(b, color(b.debt), shown))])}
${part('over', t('Over'), all.filter((b) => b.remaining < 0).map((b) => budgetCard(b, shown)))}

${ideas.length > 0 && html`<div class="card card--warm">
    ${cardHead(t('Suggested budgets'), { sign: 'sparkles', about: t('Based on your average spending over the previous 3 months') })}
    <div class="card__body">
        <div class="grid grid-auto" style="gap:.625rem">${ideas.map((c) => html`
            <div class="row card card__body suggest" data-key="c${c.id}">
                ${iconTile(c.icon, c.color, 'sm')}
                <div class="grow"><strong class="two-lines">${dn(c.name)}</strong><span class="text-xs text-3">${t('avg {amount}/month', { amount: money(about(c.id)) })}</span></div>
                <button type="button" class="btn btn-soft btn-sm" data-open="budget-modal" data-title="${t('New budget')}" data-fill="${JSON.stringify({ category_id: c.id, amount: about(c.id) })}">${icon('plus')} ${t('Use')}</button>
            </div>`)}
        </div>
    </div>
</div>`}

<form method="post" id="budget-delete" action="${to}" hidden>${csrfField()}<input type="hidden" name="action" value="delete"></form>
${await eachAsync(all, (b) => details(uid, b, shown, spending.get(b.category_id), usual.get(b.category_id) ?? 0, entries.get(b.category_id)!))}
${budgetDialog(shown, categories, about, open.map((d) => ({ value: 'd' + d.id, label: `${d.person_name}${d.description ? ', ' + d.description : ''} · ${money(d.remaining)}`, look: optionLook('file-invoice', color(d)) })), plan && plan.ready > 0 ? plan.free : null)}
${open.length > 0 && formDialog({ id: 'pay-modal', title: t('Pay'), about: html`<span data-text="pay_left"></span>`, does: 'pay', ids: ['id'], small: true, to }, await entryFields(uid, 'pay'))}`);
}

/**
 * The month as people work it out on paper: the money there is, less what is still to pay, and what is left over is for food and
 * whatever else has no budget.
 */
function monthPlan({ have, ready, pay, promised, free, days }: MoneyPlan, { name, now, over }: Shown, its: { amount: number; spent: number; pct: number }, bare: Slice[]): Html {
    const line = (l: PlanLine): Html => html`<div><dt>${l.what === 'debt' ? l.name : dn(l.name)}${l.date && html`<small>${fmtDayMonth(l.date)}</small>`}</dt><dd>${money(l.amount)}</dd></div>`;
    /** The first ones, and the others together: the box stays as large as a card. */
    const lines = (all: PlanLine[], most = 7): Put => all.length <= most ? all.map(line)
        : [...all.slice(0, most - 1).map(line), html`<div class="text-3"><dt>${tn(all.length - most + 1, '{n} more', '{n} more')}</dt><dd>${money(sum(all.slice(most - 1).map((l) => l.amount)))}</dd></div>`];
    const often = bare.filter((c) => c.category_id && c.count > 1 && c.name !== 'Other expense').sort((a, b) => b.count - a.count)[0];   // what money goes to every few days, such as food
    return html`<div class="plan-box"><section class="plan num" aria-label="${t('Plan for {month}', { month: name })}">
    <div class="card plan__box">
        <span class="stat__label">${icon('wallet')} ${t('Your money')}</span>
        ${figure(money(ready))}
        <dl>${lines(have.filter((l) => l.amount || have.length === 1))}</dl>
    </div>
    <div class="card plan__box">
        <span class="stat__label">${icon('receipt')} ${t('Still to pay')}</span>
        ${figure(money(promised))}
        ${pay.length > 0 ? html`<dl>${lines(pay)}</dl>` : html`<p class="text-sm text-3">${t('Nothing yet. Budgets and debts you plan are taken off here.')}</p>`}
        ${its.amount > 0 && html`<div class="plan__used"${now && html` data-tip="${t('The thin line is today. Past it, you spend faster than the month goes by.')}"`}>${progressBar(its.pct, 'primary', t('Budgets'), over)}<span>${t('Budgets: {spent} of {total} used', { spent: money(its.spent), total: money(its.amount) })}</span></div>`}
    </div>
    <div class="card card-hero plan__box">
        <span class="stat__label">${icon('coin')} ${t(free < 0 ? 'Short by' : 'Left over')}</span>
        ${figure(money(Math.abs(free)), 'stat__value--lg')}
        ${free > 0 && html`<strong class="plan__day">≈ ${t('{amount}/day', { amount: moneyShort(free / days) })} <small>${tn(days, '{n} day left', '{n} days left')}</small></strong>`}
        <p class="text-2">${free < 0 ? t('You still have to pay more than you have.') : often ? t('For {category} and everything else without a budget.', { category: dn(often.name) }) : t('For everything that has no budget.')}</p>
    </div>
</section></div>`;
}

/** The budgets stand in parts, one below the other: those with something left, spending that has none, those at their limit, and those over it. */
const part = (key: string, name: string, cards: Html[]): Html | '' => cards.length ? html`<section class="budget-part" data-key="part-${key}">
    ${name && html`<h2 class="budget-part__name">${name}</h2>`}
    <div class="cards-box"><div class="cards">
        ${cards}
    </div></div>
</section>` : '';

/** A category that money was spent in, but that has no budget. */
const bareCard = (c: Slice, { year, month }: Shown): Html => html`<article class="card card__body stack budget-card budget-card--bare acc-card--link c-${paletteKey(c.color)}" data-key="u${c.category_id ?? 0}">
        <div class="row">
            ${iconTile(c.icon, c.color)}
            <div class="grow">
                <a class="acc-card__open fw-800" href="${url('/transactions', { month: ym(year, month), category: c.category_id })}"><span class="two-lines">${dn(c.name)}</span></a>
                <span class="text-xs text-3">${tn(c.count, '{n} transaction', '{n} transactions')}</span>
            </div>
        </div>
        <div class="row-between"><span class="fw-800 num">${money(c.total)}</span><span class="text-sm text-3">${t('used')}</span></div>
        ${c.category_id && html`<button type="button" class="btn btn-soft btn-sm" data-open="budget-modal" data-title="${t('New budget')}" data-fill="${JSON.stringify({ category_id: c.category_id })}">${icon('plus')} ${t('Set a budget')}</button>`}
    </article>`;

/** A debt with what is planned for it this month. */
const debtCard = ({ id, amount, paid, pct: done, remaining, debt }: DebtBudget, color: string, { name }: Shown): Html => html`<article class="card card__body stack budget-card acc-card--link c-${color}" data-key="d${id}">
        <div class="row">
            <span class="debt__who" aria-hidden="true">${letters(debt.person_name)}</span>
            <div class="grow">
                <a class="acc-card__open fw-800" href="${url('/debt', { id: debt.id })}"><span class="two-lines">${debt.person_name}</span></a>
                ${debt.description && html`<span class="text-xs text-3 two-lines">${debt.description}</span>`}
            </div>
            ${remaining ? badge(t('Debt'), 'primary', 'file-invoice') : badge(t('Paid'), 'income', 'check')}
        </div>
        <div>
            <div class="row-between"><span class="fw-800 num">${money(paid)}</span><span class="text-sm text-3">${t('of {amount}', { amount: money(amount) })}</span></div>
            ${progressBar(done, 'ok', debt.person_name)}
        </div>
        <div class="row-between text-sm"><span class="text-2">${t('{amount} left', { amount: money(remaining) })}</span>${debt.remaining > remaining && html`<span class="text-3">${t('Whole debt {amount}', { amount: money(debt.remaining) })}</span>`}</div>
        <div class="row" style="justify-content:flex-end;gap:.25rem">
            ${remaining > 0 && html`<button type="button" class="btn btn-ghost btn-sm" data-open="pay-modal" data-title="${t('Pay {name}', { name: debt.person_name })}" data-fill="${JSON.stringify({ id: 'd' + id, pay_left: `${t('{amount} left', { amount: money(remaining) })} · ${name}` })}">${icon('cash')} ${t('Pay')}</button>`}
            <button type="button" class="btn btn-ghost btn-sm" data-open="budget-modal" data-title="${t('Edit budget')}" data-fill="${JSON.stringify({ id: 'd' + id, category_id: 'd' + debt.id, amount })}">${icon('pencil')} ${t('Edit')}</button>
            <button type="submit" class="btn btn-danger-ghost btn-icon btn-sm" form="budget-delete" name="id" value="d${id}" data-confirm="${t('Remove the plan for {name}? The debt itself stays.', { name: debt.person_name })}" aria-label="${t('Remove')}">${icon('trash')}</button>
        </div>
    </article>`;

/** The buttons of a budget, on its card and in its details: change it, remove it. */
const editButton = (b: Budget, look: string): Html => html`<button type="button" class="btn ${look}" data-open="budget-modal" data-title="${t('Edit budget')}" data-fill="${JSON.stringify({ id: b.id, category_id: b.category_id, amount: b.amount })}">${icon('pencil')} ${t('Edit')}</button>`;
const removeButton = (b: Budget, look = '', text = ''): Html => html`<button type="submit" class="btn btn-danger-ghost${look}" form="budget-delete" name="id" value="${b.id}" data-confirm="${t('Remove the {name} budget? Your transactions stay.', { name: dn(b.name) })}"${!text && html` aria-label="${t('Remove')}"`}>${icon('trash')}${text && ` ${text}`}</button>`;
const stateBadge = ({ state, remaining }: Budget): Html => state === 'over' ? badge(t('Over'), 'expense', 'alert-circle')
    : state === 'warning' ? badge(t(remaining ? 'Careful' : 'Limit reached'), 'warning', 'alert-triangle') : badge(t('On track'), 'income', 'check');

const budgetCard = (b: Budget, { now, over }: Shown): Html => html`<article class="card card__body stack budget-card acc-card--link c-${paletteKey(b.color)}" data-key="b${b.id}">
        <div class="row">
            ${iconTile(b.icon, b.color)}
            <div class="grow">
                <button type="button" class="acc-card__open fw-800" data-open="budget-${b.id}"><span class="two-lines">${dn(b.name)}</span></button>
                <span class="text-xs text-3">${tn(b.tx_count, '{n} transaction', '{n} transactions')}</span>
            </div>
            ${stateBadge(b)}
        </div>
        <div>
            <div class="row-between"><span class="fw-800 num">${money(b.spent)}</span><span class="text-sm text-3">${t('of {amount}', { amount: money(b.amount) })}</span></div>
            ${progressBar(b.pct, b.state, dn(b.name), over)}
        </div>
        <div class="row-between text-sm">
            <span class="${b.remaining < 0 ? 'text-expense fw-700' : 'text-2'}">${t(b.remaining < 0 ? '{amount} over' : '{amount} left', { amount: money(Math.abs(b.remaining)) })}</span>
            <span class="text-3">${b.per_day > 0 && now ? '≈ ' + t('{amount}/day', { amount: moneyShort(b.per_day) }) : pct(b.pct)}</span>
        </div>
        <div class="row" style="justify-content:flex-end;gap:.25rem">
            <button type="button" class="btn btn-ghost btn-sm" data-open="budget-${b.id}">${icon('list')} ${t('Details')}</button>
            ${editButton(b, 'btn-ghost btn-sm')}
            ${removeButton(b, ' btn-icon btn-sm')}
        </div>
    </article>`;

/** One budget in full: a click on its card, or on its line on the Dashboard (#budget-12, app.ts). */
async function details(uid: number, b: Budget, { year, month, name, now, daysLeft, over }: Shown, months: Map<string, number> | undefined, usual: number, entries: (Movement & { account_name: string })[]): Promise<Html> {
    const { id } = b, above = b.remaining < 0;
    const facts: [string, string][] = [
        [t('Monthly limit'), money(b.amount)],
        [t('Spent'), money(b.spent)],
        [t('Per day left'), now && b.per_day > 0 ? `${money(b.per_day)} · ${tn(daysLeft, '{n} day left', '{n} days left')}` : ''],
        [t('Usually, per month'), usual > 0 ? money(round(usual)) : ''],
    ];
    return html`
<div class="modal" id="budget-${id}" role="dialog" aria-modal="true" aria-labelledby="budget-${id}-title" hidden>
    <div class="modal__dialog modal__dialog--sm detail detail--budget${months && ' detail--two'} c-${paletteKey(b.color)}">
        <button type="button" class="btn btn-ghost btn-icon btn-sm detail__close" data-close aria-label="${t('Close')}">${icon('x')}</button>
        <div class="modal__body">
            <div>
                ${iconTile(b.icon, b.color)}
                <h2 class="detail__title" id="budget-${id}-title">${dn(b.name)}</h2>
                ${figure(money(Math.abs(b.remaining)), 'detail__amount' + (above ? ' amount--expense' : ''))}
                <span class="amount-note">${t(above ? 'over budget' : 'left to spend')} · ${name}</span>
                <div class="detail__badges">${stateBadge(b)}</div>
            </div>
            <div class="detail__bar">
                ${progressBar(b.pct, b.state, dn(b.name), over)}
                <p>${t('{pct} used', { pct: pct(b.pct) })}${over !== null && ' · ' + t('{pct} of the month is over', { pct: pct(over) })}</p>
            </div>
            <dl class="figures">${facts.filter(([, value]) => value).map(([label, value]) => html`<div><dt>${label}</dt><dd class="num">${value}</dd></div>`)}</dl>
            <div class="detail__more">
                ${months && monthBars(months, b, ym(year, month))}
                <h3 class="detail__sub">${t(entries.length ? 'What it went to' : 'Nothing spent here this month')}</h3>
                ${entries.length > 0 && html`<div class="detail__list">${await eachAsync(entries.slice(0, 5), async (r) => html`
                    <a href="${entryUrl(r)}">
                        <span><strong>${dn(r.title)}</strong><small>${fmtDayMonth(r.date)} · ${dn(r.account_name)}${r.date > today() && ' · ' + t('scheduled')}</small></span>
                        <span>${amount(r.delta, 'expense', await accountCurrency(uid, r.account_id))}${await amountNote(uid, r)}</span>
                    </a>`)}
                </div>`}
            </div>
        </div>
        <div class="modal__foot">
            ${entries.length > 0 && html`<a class="btn btn-secondary" href="${url('/transactions', { month: ym(year, month), category: b.category_id })}">${icon('list')} ${entries.length > 5 ? t('See all {n} transactions', { n: entries.length }) : t('Open in Transactions')}</a>`}
            ${editButton(b, 'btn-primary')}
            ${removeButton(b, '', t('Remove'))}
        </div>
    </div>
</div>`;
}

/** What was spent in the last months, as bars beside the limit. */
function monthBars(months: Map<string, number>, b: Budget, now: string): Html {
    const top = Math.max(b.amount, ...months.values()), share = (n: number): number => round(n / top * 100, 2);   // of the highest bar
    return html`<h3 class="detail__sub">${t('Spending per month')}<small>${t('Monthly limit')}</small></h3>
                <div class="month-bars">
                    <div class="month-bars__plot" style="--limit:${share(b.amount)}%" aria-hidden="true">${each(months, (spent, its) => html`<i${its === now && html` class="is-now${b.remaining < 0 && ' is-over'}"`} style="height:${share(spent)}%"></i>`)}</div>
                    <div class="month-bars__text">${each(months, (spent, its) => html`<span><small>${monthName(Number(its.slice(5)), true)}</small> <strong class="num">${moneyShort(spent < 1e6 ? round(spent, -3) : spent).replace('Rp' + NBSP, '')}</strong></span>`)}</div>
                </div>`;
}

const spending = (categories: Row[], about: (id: number) => number): Html => options(categories.map((c) => ({
    value: c.id, label: dn(c.name) + (about(c.id) > 0 ? ' · ' + t('avg {amount}', { amount: moneyShort(about(c.id)) }) : ''), look: optionLook(c.icon, c.color),
})));

/** debts: those that are open, to plan what is paid back this month. free: the money that no plan needs yet. */
const budgetDialog = ({ name, to }: Shown, categories: Row[], about: (id: number) => number, debts: Choice[], free: number | null): Html => formDialog({
    id: 'budget-modal', title: t('New budget'), about: html`${t('For {month}', { month: name })}`, does: 'save', ids: ['id'], small: true, to,
}, html`${field('b-cat', t(debts.length ? 'Category or debt' : 'Category'), html`<select class="select" id="b-cat" name="category_id" required><option value="">${t(debts.length ? 'Choose a category or a debt' : 'Choose a category')}</option>${debts.length > 0 ? html`<optgroup label="${t('Spending')}">${spending(categories, about)}</optgroup><optgroup label="${t('Pay a debt')}">${options(debts)}</optgroup>` : spending(categories, about)}</select>`)}
                ${field('b-amount', t('Amount for this month'), bigMoney('b-amount'), free !== null && t(free < 0 ? 'Your plans already need {amount} more than you have.' : '{amount} of your money is not planned yet.', { amount: money(Math.abs(free)) }))}`);
