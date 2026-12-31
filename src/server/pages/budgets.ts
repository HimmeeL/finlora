/** Budgets: a limit for each category of spending, every month anew. */
import { requireLogin } from '../auth.ts';
import { input, inputId, isPost, Refused, url } from '../ctx.ts';
import { accountCurrency } from '../currency.ts';
import { q, scalar, type Row } from '../db.ts';
import { buttonForm, formDialog } from '../dialogs.ts';
import {
    budgetDaysLeft, budgetStatus, budgetTotals, categoriesFor, categoryEntries, categoryMonths, entryUrl, moneyToPlan, monthTotals, owned, sum, type Budget, type MoneyPlan, type Movement,
} from '../finance.ts';
import { csrfField, flash, handleForm, saveOnce } from '../forms.ts';
import { each, eachAsync, html, type Html } from '../html.ts';
import { dn, fmtDayMonth, monthName, t, tn } from '../i18n.ts';
import { appPage } from '../layout.ts';
import { money, moneyShort, NBSP, pct, round } from '../money.ts';
import { dayOf, daysIn, monthBounds, parseYm, shiftMonth, today, ym, yearMonth } from '../time.ts';
import { amountTyped } from '../typed.ts';
import {
    amount, amountNote, badge, bigMoney, callout, cardHead, emptyState, field, figure, heroCard, icon, iconTile, monthSwitcher, optionLook, options, paletteKey, progressBar,
} from '../ui.ts';

// ---------------------------------------------------------------------------
// The forms. The month goes along in their address.
// ---------------------------------------------------------------------------
async function save(uid: number): Promise<void> {
    const id = inputId('id'), category = await owned('categories', inputId('category_id'), uid);
    if (category?.type !== 'expense') throw new Refused(t('Choose a spending category.'));
    const amount = amountTyped('amount', 'a budget amount'), old = await owned('budgets', id, uid), name = dn(category.name);
    if (id && !old) throw new Refused(t('That budget no longer exists.'));
    const [year, month] = old ? [old.year, old.month] : parseYm(input('month'));
    const same = await scalar('SELECT id FROM budgets WHERE user_id = ? AND category_id = ? AND year = ? AND month = ?', [uid, category.id, year, month]);
    if (old && same && same !== id) throw new Refused(t('{category} already has a budget this month.', { category: name }));
    await saveOnce(() => old || same ? q('UPDATE budgets SET category_id = ?, amount = ? WHERE id = ? AND user_id = ?', [category.id, amount, old?.id ?? same, uid])
        : q('INSERT INTO budgets (user_id, category_id, amount, year, month) VALUES (?, ?, ?, ?, ?)', [uid, category.id, amount, year, month]));
    flash('success', t('{category} budget set to {amount}.', { category: name, amount: money(amount) }));
}

async function remove(uid: number): Promise<void> {
    if (!await owned('budgets', inputId('id'), uid)) throw new Refused(t('That budget no longer exists.'));
    await saveOnce(() => q('DELETE FROM budgets WHERE id = ? AND user_id = ?', [inputId('id'), uid]));
    flash('success', t('Budget removed.'));
}

/** The budgets of the month before, for the categories that have none yet. */
async function copy(uid: number): Promise<void> {
    const [year, month] = parseYm(input('month')), before = shiftMonth(year, month, -1), name = monthName(before[1]);
    const copied = await saveOnce(() => q(`INSERT INTO budgets (user_id, category_id, amount, year, month)
              SELECT user_id, category_id, amount, CAST(? AS INTEGER), CAST(? AS INTEGER) FROM budgets WHERE user_id = ? AND year = ? AND month = ? ON CONFLICT DO NOTHING`, [year, month, uid, ...before]));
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
    if (isPost()) return handleForm({ save, copy, delete: remove }, uid, to);

    const all = await budgetStatus(uid, year, month), its = budgetTotals(all), now = ym(year, month) === ym(...yearMonth());
    const shown: Shown = { year, month, name: `${monthName(month)} ${year}`, now, daysLeft: budgetDaysLeft(year, month), over: now ? dayOf() / daysIn() * 100 : null, to };
    const without = (await monthTotals(uid, year, month)).expense - its.spent;
    const plan = ym(year, month) < ym(...yearMonth()) ? null : await moneyToPlan(uid, all, monthBounds(year, month)[1]);   // (a month that is over isn't planned any more)
    // Six months of spending per category: the three before this one say what is usual, and rounded up that is a suggestion.
    const spending = await categoryMonths(uid, 6, year, month), usual = new Map([...spending].map(([id, months]) => [id, sum([...months.values()].slice(2, 5)) / 3]));
    const about = (id: number): number => Math.ceil((usual.get(id) ?? 0) / 10_000) * 10_000;
    const categories = await categoriesFor(uid, 'expense'), ideas = categories.filter((c) => about(c.id) > 0 && !all.some((b) => b.category_id === c.id)).slice(0, 6);
    const entries = await categoryEntries(uid, all.map((b) => b.category_id), year, month);
    const add = html`<button type="button" class="btn btn-primary" data-open="budget-modal" data-title="${t('New budget')}">${icon('plus')} ${t('New budget')}</button>`;

    return appPage({
        title: t('Budgets'), active: 'budgets', subtitle: t('Spending limits per category, every month'),
        actions: html`${buttonForm({ action: 'copy' }, html`<button class="btn btn-secondary" type="submit">${icon('copy')} ${t('Copy last month')}</button>`, { inline: true, to })}${add}`,
    }, html`
<div class="row-between wrap">${monthSwitcher(year, month)}${plan && plan.ready > 0 && toPlan(plan)}</div>

${all.length > 0 && heroCard(html`${badge(shown.name, 'glass', 'chart-donut')}
            ${figure(money(Math.max(0, its.remaining)), 'stat__value--lg num', 'div')}
            <p class="text-2">${its.remaining >= 0 ? t('left to spend') : t('over budget by {amount}', { amount: money(-its.remaining) })} · ${t('{spent} of {total} used', { spent: money(its.spent), total: money(its.amount) })}</p>
            ${progressBar(its.pct, 'primary', '', shown.over)}
            ${now && html`<p class="text-xs text-2">${t('The thin line is today. Past it, you spend faster than the month goes by.')}</p>`}`, [
        { name: t('Per day left'), value: now && shown.daysLeft > 0 ? moneyShort(Math.max(0, its.remaining) / shown.daysLeft) : '-' },
        { name: t('Days left'), value: shown.daysLeft },
        { name: t('Near the limit'), value: its.warning },
        { name: t('Over the limit'), value: its.over },
    ])}

${without > 0 && all.length > 0 && callout('warning', 'info-circle', t("{amount} of this month's spending is in categories without a budget.", { amount: money(without) }))}
${!all.length && html`<div class="card">${emptyState('chart-donut', t('No budgets for {month}', { month: monthName(month) }), t('Pick a category and a monthly limit. Finlora tracks the rest as you spend.'), add)}</div>`}

<div class="cards-box"><div class="cards">
    ${all.map((b) => budgetCard(b, shown))}
</div></div>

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
${budgetDialog(shown, categories, about, plan && plan.ready > 0 ? plan.free : null)}`);
}

/** The money that is there, less what is promised already: the rest is what the next budget can come from. */
function toPlan({ ready, budgeted, scheduled, due, free }: MoneyPlan): Html {
    const promised = ([[t('Still budgeted'), budgeted], [t('Scheduled'), scheduled], [t('Debts due'), due]] as [string, number][]).filter(([, n]) => n > 0);
    return html`<dl class="to-plan num">
    <div data-tip="${t('Bank, e-wallet and cash. Investments are not counted.')}"><dt>${t('Your money now')}</dt><dd>${money(ready)}</dd></div>${promised.map(([name, n]) => html`
    <div><dt>${name}</dt><dd>${money(-n)}</dd></div>`)}${promised.length > 0 && html`
    <div class="${free < 0 ? 'is-short' : 'is-free'}"><dt>${t(free < 0 ? 'Short by' : 'Not planned yet')}</dt><dd>${money(Math.abs(free))}</dd></div>`}
</dl>`;
}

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
    return html`<h3 class="detail__sub">${t('Spending per month')}<small>${t('Limit')}</small></h3>
                <div class="month-bars">
                    <div class="month-bars__plot" style="--limit:${share(b.amount)}%" aria-hidden="true">${each(months, (spent, its) => html`<i${its === now && html` class="is-now${b.remaining < 0 && ' is-over'}"`} style="height:${share(spent)}%"></i>`)}</div>
                    <div class="month-bars__text">${each(months, (spent, its) => html`<span><small>${monthName(Number(its.slice(5)), true)}</small> <strong class="num">${moneyShort(spent < 1e6 ? round(spent, -3) : spent).replace('Rp' + NBSP, '')}</strong></span>`)}</div>
                </div>`;
}

/** free: the money that no plan needs yet. */
const budgetDialog = ({ name, to }: Shown, categories: Row[], about: (id: number) => number, free: number | null): Html => formDialog({
    id: 'budget-modal', title: t('New budget'), about: html`${t('For {month}', { month: name })}`, does: 'save', ids: ['id'], small: true, to,
}, html`${field('b-cat', t('Category'), html`<select class="select" id="b-cat" name="category_id" required>${options(categories.map((c) => ({
    value: c.id, label: dn(c.name) + (about(c.id) > 0 ? ' · ' + t('avg {amount}', { amount: moneyShort(about(c.id)) }) : ''), look: optionLook(c.icon, c.color),
})), '', t('Choose a category'))}</select>`)}
                ${field('b-amount', t('Monthly limit'), bigMoney('b-amount'), free !== null && t(free < 0 ? 'Your plans already need {amount} more than you have.' : '{amount} of your money is not planned yet.', { amount: money(Math.abs(free)) }))}`);
