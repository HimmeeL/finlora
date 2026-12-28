/** Debts and receivables: what the person owes, and what others owe them. One of them in full: debt.ts. */
import { requireLogin } from '../auth.ts';
import { input, isPost, Refused, url } from '../ctx.ts';
import { rupiahAccounts } from '../currency.ts';
import { insertId, q } from '../db.ts';
import { formDialog } from '../dialogs.ts';
import { accountsWithBalance, debtsWithBalance, debtTotals, type Debt } from '../finance.ts';
import { flash, handleForm, saveMoney } from '../forms.ts';
import { html, type Html } from '../html.ts';
import { t, tn } from '../i18n.ts';
import { appPage } from '../layout.ts';
import { money, moneyShort, pct, round } from '../money.ts';
import { today } from '../time.ts';
import { amountTyped, dayOrNone, dayTyped, noteTyped, rupiahAccountTyped } from '../typed.ts';
import { accountOptions, addCard, amount, emptyState, field, figure, figureEms, icon, initials, moneyInput, optional, smallRp, statCard, statMeta, tabs } from '../ui.ts';
import { dateTile } from '../visuals.ts';

/** A new debt or receivable, with the amount it began with. */
async function save(uid: number): Promise<string> {
    const type = input('type') === 'receivable' ? 'receivable' : 'debt', name = input('person_name', 100);
    if (!name) throw new Refused(t('Who is it with? Enter a name.'));
    const amount = amountTyped(), account = await rupiahAccountTyped(uid);
    const id = await saveMoney(async () => {
        const made = await insertId('INSERT INTO debts (user_id, type, person_name, description, due_date) VALUES (?, ?, ?, ?, ?)', [uid, type, name, noteTyped('description'), dayOrNone('due_date')]);
        await q("INSERT INTO debt_entries (debt_id, user_id, kind, amount, account_id, date) VALUES (?, ?, 'principal', ?, ?, ?)", [made, uid, amount, account?.id ?? null, dayTyped()]);
        return made;
    });
    flash('success', t(type === 'debt' ? 'Saved: you owe {name} {amount}.' : 'Saved: {name} owes you {amount}.', { name, amount: money(amount) }));
    return url('/debt', { id });
}

export async function debts(): Promise<Html> {
    const { id: uid } = await requireLogin();
    if (isPost()) return handleForm({ save }, uid, '/debts');

    const type = input('tab') === 'receivable' ? 'receivable' : 'debt', status = ['settled', 'cancelled'].includes(input('status')) ? input('status') : 'active';
    const list = await debtsWithBalance(uid, { type, status }), all = await debtTotals(uid);
    const add = html`<button type="button" class="btn btn-primary" data-open="debt-modal" data-fill="${JSON.stringify({ type })}">${icon('plus')} ${t('New record')}</button>`;

    return appPage({ title: t('Debts & receivables'), active: 'debts', subtitle: t('What you owe and what others owe you'), actions: add }, html`
<div class="grid grid-3">
    ${statCard('expense', 'arrow-up-right', t('I owe'), figure(money(all.debt), 'text-expense'), statMeta(tn(all.debt_count, '{n} active debt', '{n} active debts')))}
    ${statCard('income', 'arrow-down-left', t('Owed to me'), figure(money(all.receivable), 'text-income'), statMeta(tn(all.receivable_count, '{n} active receivable', '{n} active receivables')))}
    ${statCard(all.overdue ? 'expense' : 'neutral', 'alarm', t('Overdue'), figure(String(all.overdue)), statMeta(html`${t('Net position')} ${amount(all.receivable - all.debt)}`))}
</div>

<div class="row-between wrap">
    ${tabs(t('Type'), [
        { to: '?tab=debt', name: html`${icon('arrow-up-right')} ${t('I owe')}`, active: type === 'debt', count: all.debt_count },
        { to: '?tab=receivable', name: html`${icon('arrow-down-left')} ${t('Owed to me')}`, active: type === 'receivable', count: all.receivable_count },
    ])}
    ${tabs(t('Status'), Object.entries({ active: t('Active'), settled: t('Settled'), cancelled: t('Cancelled') }).map(([key, name]) => ({ to: `?tab=${type}&status=${key}`, name, active: key === status })))}
</div>

${!list.length ? html`<div class="card">${status === 'active'
        ? emptyState(type === 'debt' ? 'mood-smile' : 'users', t(type === 'debt' ? "You don't owe anyone" : 'Nobody owes you money'), t('Record a loan to track partial payments, due dates and what is left.'), add)
        : emptyState(type === 'debt' ? 'mood-smile' : 'users', t('Nothing here'))}</div>` : html`<div class="cards-box"><div class="cards">
    ${list.map(debtCard)}
    ${status === 'active' && addCard(t('New record'), t('Record a loan to track partial payments, due dates and what is left.'), 'debt-modal', { type })}
</div></div>`}

${await debtDialog(uid)}`);
}

function debtCard(d: Debt): Html {
    const { id, status, person_name: name, days_to_due: days } = d, due = status === 'active' && days !== null;
    return html`<article class="card acc-card acc-card--link c-${d.overdue ? 'rose' : d.type === 'debt' ? 'pink' : 'green'}${status === 'cancelled' && ' is-archived'}" data-key="d${id}">
        <div class="row">
            <div class="ring ring--sm" style="--p:${round(d.pct_paid, 1)}" aria-hidden="true"><strong>${initials(name)}</strong></div>
            <div class="grow">
                <a class="acc-card__open fw-800 text-lg two-lines" href="${url('/debt', { id })}">${name}</a>
                <span class="text-xs text-3 two-lines">${d.description || t(d.type === 'debt' ? 'Debt' : 'Receivable')}</span>
            </div>
            ${due && dateTile(d.due_date!, days < 0 ? 'expense' : days <= 7 ? 'warning' : 'income')}
        </div>
        <div class="acc-card__main">
            <div class="acc-card__balance num"${figureEms(money(d.remaining))}>${smallRp(money(d.remaining))}</div>
            <span class="text-sm text-3">${t('{pct} paid of {total}', { pct: pct(d.pct_paid), total: moneyShort(d.total) })}</span>
        </div>
        ${due ? html`<div class="text-sm">${days < 0 ? html`<span class="text-expense fw-700">${tn(-days, '{n} day overdue', '{n} days overdue')}</span>`
            : days === 0 ? html`<span class="text-warning fw-700">${t('Due today')}</span>` : tn(days, 'Due in {n} day', 'Due in {n} days')}</div>`
            : status === 'active' && html`<div class="text-sm text-3">${t('No deadline')}</div>`}
    </article>`;
}

const debtDialog = async (uid: number): Promise<Html> => formDialog({ id: 'debt-modal', title: t('New debt or receivable'), does: 'save' }, html`<div class="seg" role="radiogroup" aria-label="${t('Type')}">
                    <label class="seg--expense"><input type="radio" name="type" value="debt" checked><span>${icon('arrow-up-right')} ${t('I borrowed')}</span></label>
                    <label class="seg--income"><input type="radio" name="type" value="receivable"><span>${icon('arrow-down-left')} ${t('I lent')}</span></label>
                </div>
                <div class="form-row">
                    ${field('d-person', t('Person'), html`<input class="input" id="d-person" name="person_name" maxlength="100" placeholder="${t('e.g. Budi')}" required>`)}
                    ${field('d-amount', t('Amount'), moneyInput('amount', null, html`id="d-amount" required`))}
                </div>
                ${field('d-desc', optional(t('What for')), html`<input class="input" id="d-desc" name="description" maxlength="255" placeholder="${t('e.g. Concert ticket')}">`)}
                <div class="form-row">
                    ${field('d-date', t('Date'), html`<input class="input" type="date" id="d-date" name="date" value="${today()}" data-default-today>`)}
                    ${field('d-due', optional(t('Due date')), html`<input class="input" type="date" id="d-due" name="due_date">`)}
                </div>
                ${field('d-acc', t('Account'), html`<select class="select" id="d-acc" name="account_id">${await accountOptions(rupiahAccounts(await accountsWithBalance(uid)), null, null)}<option value="">${t('No account (not cash, e.g. paid for something)')}</option></select>`,
        t('Borrowed money goes into this account; lent money leaves it. It is never counted as income or spending.'))}`);
