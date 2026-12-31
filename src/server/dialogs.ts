/**
 * The forms that open over a page, and the small ones that are only a button. app.ts opens them (data-open) and fills them in
 * (data-fill); forms.ts sends them.
 */
import { rupiahAccounts } from './currency.ts';
import { accountsWithBalance, categoriesFor } from './finance.ts';
import { csrfField } from './forms.ts';
import { each, html, type Html, type Put } from './html.ts';
import { dn, t, th } from './i18n.ts';
import { moneyShort, NBSP } from './money.ts';
import { today } from './time.ts';
import { accountOptions, bigMoney, callout, field, icon, moneyInput, optional, optionLook } from './ui.ts';

export interface FormDialog {
    /** goal-modal: this is what the data-open of a button names. */
    id: string;
    title: string;
    /** A line about it under the title. */
    about?: Html;
    /** What the form does, its "action". */
    does?: string;
    /** Hidden fields that the button fills in, such as the id of what is being changed. */
    ids?: string[];
    small?: boolean;
    /** The page it is sent to, when that is another one. */
    to?: string;
    /** What stands on the button that sends it. */
    save?: Put;
    /** One more button. */
    more?: Put;
    /** Other attributes of the form. */
    form?: Html;
}

export function formDialog({ id, title, about, does, ids = [], small = false, to, save, more, form }: FormDialog, fields: Put): Html {
    const titleId = id.replace('-modal', '-title');
    return html`<div class="modal" id="${id}" role="dialog" aria-modal="true" aria-labelledby="${titleId}" hidden>
    <div class="modal__dialog${small && ' modal__dialog--sm'}">
        <form method="post"${to && html` action="${to}"`} class="form" autocomplete="off"${form}>
            ${csrfField()}${does && html`
            <input type="hidden" name="action" value="${does}">`}${ids.map((name) => html`
            <input type="hidden" name="${name}" value="" data-clear>`)}
            <div class="modal__head">
                <div><h2 class="modal__title" id="${titleId}" data-modal-title>${title}</h2>${about && html`<p class="modal__sub">${about}</p>`}</div>
                <button type="button" class="btn btn-ghost btn-icon btn-sm" data-close aria-label="${t('Close')}">${icon('x')}</button>
            </div>
            <div class="modal__body form">
                ${fields}
            </div>
            <div class="modal__foot">
                <button type="button" class="btn btn-secondary" data-close>${t('Cancel')}</button>
                <button type="submit" class="btn btn-primary">${save ?? html`${icon('check')} ${t('Save')}`}</button>${more}
            </div>
        </form>
    </div>
</div>`;
}

/**
 * A form that is only a button. sends: what it does and to what, for example { action: 'archive', id: 12 }. ask: the question
 * before it is sent, with the word on its button; calm: it isn't about losing something.
 */
export const buttonForm = (sends: Record<string, string | number>, button: Html, { ask, yes, calm = false, inline = false, to }: { ask?: string; yes?: string; calm?: boolean; inline?: boolean; to?: string } = {}): Html =>
    html`<form method="post"${to && html` action="${to}"`}${inline && html` class="inline-form"`}${ask && html` data-confirm="${ask}"`}${yes && html` data-confirm-label="${yes}"`}${calm && html` data-confirm-tone="primary"`}>${csrfField()}${each(sends, (value, name) =>
        html`<input type="hidden" name="${name}" value="${value}">`)}${button}</form>`;

/** The bin at the end of a row. */
export const binForm = (sends: Record<string, string | number>, ask: string): Html =>
    buttonForm(sends, html`<button class="btn btn-danger-ghost btn-icon btn-sm" type="submit" aria-label="${t('Delete')}">${icon('trash')}</button>`, { ask, inline: true });

// ---------------------------------------------------------------------------
// An expense, an income or a transfer
// ---------------------------------------------------------------------------
/**
 * The one form for all three: the "Add" button of every page opens it, and on the Transactions page the edit buttons too
 * (changes). It is sent to /transactions.
 */
export async function entryDialog(uid: number, changes: boolean): Promise<Html> {
    const accounts = await accountsWithBalance(uid, changes), inUse = accounts.filter((a) => !a.is_archived);
    const only = inUse.length === 1 ? inUse[0].id : null;
    // With accounts in other currencies the account comes first: it decides what the amount is in.
    const foreign = rupiahAccounts(accounts).length < accounts.length;

    const amount = html`<div class="field">
                    <label class="label" for="tx-amount">${t('Amount')}</label>
                    <div class="input-money input-money--lg"><span>Rp</span><input class="input" id="tx-amount" type="text" inputmode="decimal" autocomplete="off" name="amount" placeholder="0" data-money required></div>
                    <div class="chips chips--amounts">${[10_000, 25_000, 50_000, 100_000, 500_000].map((n) =>
        html`<button type="button" class="chip" data-quick-amount="${n}">+${moneyShort(n).replace('Rp' + NBSP, '')}</button>`)}</div>
                    ${foreign && html`<span class="hint num" data-rp-hint hidden></span>`}
                </div>`;
    const where = html`<div class="form-row">
                    <div class="field">
                        <label class="label" for="tx-account" data-account-label>${t('Account')}</label>
                        <select class="select" id="tx-account" name="account_id" required>${await accountOptions(accounts, only)}</select>
                    </div>
                    <div class="field" data-show-for="expense income">
                        <label class="label" for="tx-category">${t('Category')}</label>
                        <select class="select" id="tx-category" name="category_id">
                            <option value="">${t('Uncategorized')}</option>${each(await categoriesFor(uid), (c) => html`
                            <option value="${c.id}" data-type="${c.type}"${optionLook(c.icon, c.color)}>${dn(c.name)}</option>`)}
                        </select>
                    </div>
                    <div class="field" data-show-for="transfer" hidden>
                        <label class="label" for="tx-to">${t('To account')}</label>
                        <select class="select" id="tx-to" name="to_account_id">${await accountOptions(accounts)}</select>
                    </div>
                </div>`;

    return formDialog({
        id: 'tx-modal', title: t('New transaction'), about: html`${t("Write it down now so you don't forget.")}`, does: 'save', ids: ['id', 'transfer_id'], to: '/transactions', form: html` data-tx-form`,
        // after Save (Enter presses a form's first button); CSS puts it on the left
        more: html`<button type="submit" class="btn btn-danger-ghost modal__delete" name="action" value="delete" formnovalidate data-when-edit hidden data-confirm="${t('Delete this entry? The account balance will be recalculated.')}" aria-label="${t('Delete')}">${icon('trash')} <span>${t('Delete')}</span></button>`,
    }, html`${!accounts.length && callout('warning', 'alert-triangle', th('Add an account first on the {link} page.', { link: html`<a href="/accounts">${t('Accounts')}</a>` }))}
                <div class="seg" role="radiogroup" aria-label="${t('Type')}" data-kind-seg>
                    <label class="seg--expense"><input type="radio" name="kind" value="expense" checked><span>${icon('arrow-up-right')} ${t('Expense')}</span></label>
                    <label class="seg--income"><input type="radio" name="kind" value="income"><span>${icon('arrow-down-left')} ${t('Income')}</span></label>
                    <label class="seg--transfer"><input type="radio" name="kind" value="transfer"><span>${icon('arrows-exchange')} ${t('Transfer')}</span></label>
                </div>
                ${foreign ? html`${where}${amount}
                <div class="field" data-received hidden>
                    <label class="label" for="tx-received">${t('Amount that arrives')}</label>
                    ${moneyInput('received', null, html`id="tx-received" disabled`)}
                    <div class="chips"><button type="button" class="chip num" data-use-rate hidden></button></div>
                </div>` : html`${amount}${where}`}
                <div class="field" data-show-for="transfer" hidden>
                    <label class="label" for="tx-fee">${t('Transfer fee')} <small>${t('(optional, counted as an expense)')}</small></label>
                    ${moneyInput('fee', null, html`id="tx-fee"`)}
                    <div class="fee" data-fee hidden>
                        <span class="hint" id="tx-fee-from">${t('The fee is taken from')}</span>
                        <div class="seg" role="radiogroup" aria-labelledby="tx-fee-from">
                            <label><input type="radio" name="fee_from" value="account_id" checked><span></span></label>
                            <label><input type="radio" name="fee_from" value="to_account_id"><span></span></label>
                        </div>
                        <p class="fee__sum num" data-fee-sum></p>
                    </div>
                </div>
                <div class="form-row">
                    ${field('tx-date', t('Date'), html`<input class="input" type="date" id="tx-date" name="date" value="${today()}" data-default-today required>`)}
                    ${field('tx-desc', optional(t('Note')), html`<input class="input" id="tx-desc" name="description" maxlength="255" placeholder="${t('e.g. Lunch with friends')}">`)}
                </div>`);
}

// ---------------------------------------------------------------------------
// Deposits and withdrawals of a goal, and the entries of a debt
// ---------------------------------------------------------------------------
/**
 * The form that changes one of them (Transactions, Savings goals, a debt's page). It is sent to /transactions; planEditButton()
 * opens it and fills it in.
 */
export const planDialog = async (uid: number): Promise<Html> => formDialog({
    id: 'plan-modal', title: t('Edit entry'), about: html`<span data-text="plan_what"></span>`, does: 'change', ids: ['saving_id', 'debt_entry_id'], small: true, to: '/transactions',
}, html`${field('plan-amount', t('Amount'), bigMoney('plan-amount'))}
                ${field('plan-acc', t('Account'), html`<select class="select" id="plan-acc" name="account_id">${await accountOptions(rupiahAccounts(await accountsWithBalance(uid, true)), null, null)}<option value="">${t('Outside Finlora')}</option></select>`)}
                <div class="form-row">
                    ${field('plan-date', t('Date'), html`<input class="input" type="date" id="plan-date" name="date" required>`)}
                    ${field('plan-note', t('Note'), html`<input class="input" id="plan-note" name="note" maxlength="255" placeholder="${t('Optional')}">`)}
                </div>`);

/** An entry with everything the form asks for. */
export interface PlanEntry { id: number; account_id: number | null; amount: number; date: string; note: string | null }
/** what: "Deposit · Laptop". more: other attributes. */
export const planEditButton = (plan: 'saving' | 'debt', { id, account_id, amount, date, note }: PlanEntry, what: string, more?: Html): Html =>
    html`<button type="button" class="btn btn-ghost btn-icon btn-sm"${more} data-open="plan-modal" data-fill="${JSON.stringify({
        [plan === 'saving' ? 'saving_id' : 'debt_entry_id']: id, account_id: account_id ?? '', amount, date, note: note ?? '', plan_what: what,
    })}" aria-label="${t('Edit')}">${icon('pencil')}</button>`;
