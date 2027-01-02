/** One debt or receivable: what is left of it, and every payment. */
import { requireLogin } from '../auth.ts';
import { input, inputId, isPost, Refused, url } from '../ctx.ts';
import { rupiahAccounts } from '../currency.ts';
import { q, rows, type Row } from '../db.ts';
import { binForm, buttonForm, formDialog, planDialog, planEditButton, type PlanEntry } from '../dialogs.ts';
import { deletePlanEntry } from '../entries.ts';
import { accountsWithBalance, debtWithBalance, refreshDebtStatus, type Debt } from '../finance.ts';
import { flash, handleForm, saveMoney, saveOnce } from '../forms.ts';
import { html, type Html } from '../html.ts';
import { dn, fmtDate, monthName, t, tn } from '../i18n.ts';
import { appPage } from '../layout.ts';
import { money, pct } from '../money.ts';
import { today } from '../time.ts';
import { amountTyped, dayOrNone, dayTyped, noteTyped, rupiahAccountTyped } from '../typed.ts';
import { accountOptions, badge, bigMoney, cardHead, field, figure, heroCard, icon, progressBar } from '../ui.ts';
import { redirect } from '../web.ts';

// ---------------------------------------------------------------------------
// The forms
// ---------------------------------------------------------------------------
/**
 * Writes down a payment, or more that was borrowed or lent. month: the plan it is paid from on Budgets, "2027-01"; it counts for
 * that month, whatever its day.
 */
export async function addEntry(uid: number, d: Debt, kind: 'payment' | 'addition', month = ''): Promise<{ amount: number; debt: Debt }> {
    if (d.status !== 'active') throw new Refused(t('Only an active record can get new entries. Reactivate it first.'));
    const amount = amountTyped(), account = await rupiahAccountTyped(uid), date = dayTyped();
    if (kind === 'payment' && amount > d.remaining) throw new Refused(t('Only {amount} is left. Enter that amount or less.', { amount: money(d.remaining) }));
    await saveMoney(async () => {
        await q('INSERT INTO debt_entries (debt_id, user_id, kind, amount, account_id, note, date, for_month) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [d.id, uid, kind, amount, account?.id ?? null, noteTyped(), date, month && !date.startsWith(month) ? month + '-01' : null]);
        await refreshDebtStatus(uid, d.id);
    });
    return { amount, debt: (await debtWithBalance(uid, d.id))! };
}

async function entry(uid: number, d: Debt): Promise<void> {
    const { amount, debt: { status, remaining } } = await addEntry(uid, d, input('kind') === 'addition' ? 'addition' : 'payment');
    flash('success', status === 'settled' ? t('All settled! 🎉') : t('{amount} recorded. {left} left.', { amount: money(amount), left: money(remaining) }));
}

async function deleteEntry(uid: number): Promise<void> {
    await saveMoney(() => deletePlanEntry(uid, 'debt', inputId('entry_id')), true);
    flash('success', t('Entry deleted.'));
}

async function edit(uid: number, { id }: Debt): Promise<void> {
    const name = input('person_name', 100);
    if (!name) throw new Refused(t('Enter a name.'));
    await saveOnce(() => q('UPDATE debts SET person_name = ?, description = ?, due_date = ? WHERE id = ? AND user_id = ?', [name, noteTyped('description'), dayOrNone('due_date'), id, uid]));
    flash('success', t('Details updated.'));
}

/** The rest is forgiven, or not after all. */
async function cancel(uid: number, { id, status }: Debt): Promise<void> {
    const to = status === 'cancelled' ? 'active' : 'cancelled';
    await saveOnce(async () => {
        await q('UPDATE debts SET status = ? WHERE id = ? AND user_id = ?', [to, id, uid]);
        await refreshDebtStatus(uid, id);
    });
    flash('success', t(to === 'cancelled' ? 'Marked as cancelled (forgiven). It no longer counts as outstanding.' : 'Record is active again.'));
}

async function remove(uid: number, { id, type }: Debt): Promise<string> {
    await saveMoney(() => q('DELETE FROM debts WHERE id = ? AND user_id = ?', [id, uid]), true);
    flash('success', t('Record deleted. Account balances were recalculated.'));
    return url('/debts', { tab: type });
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------
export async function debt(): Promise<Html> {
    const { id: uid } = await requireLogin(), d = await debtWithBalance(uid, inputId('id'));
    if (!d) {
        flash('error', t('That record does not exist.'));
        return redirect('/debts');
    }
    const { id, type, status, person_name: name } = d, owe = type === 'debt';
    if (isPost()) {
        return handleForm({
            entry: () => entry(uid, d), delete_entry: () => deleteEntry(uid), edit: () => edit(uid, d), cancel: () => cancel(uid, d), delete: () => remove(uid, d),
        }, uid, url('/debt', { id }));
    }
    const entries = await rows(`SELECT e.*, a.name AS account_name FROM debt_entries e LEFT JOIN accounts a ON a.id = e.account_id AND a.user_id = e.user_id
              WHERE e.debt_id = ? AND e.user_id = ? ORDER BY e.date DESC, e.id DESC`, [id, uid]);
    const stands = status === 'settled' ? badge(t('Settled'), 'income', 'check') : status === 'cancelled' ? badge(t('Cancelled'))
        : d.overdue ? badge(tn(-d.days_to_due!, '{n} day overdue', '{n} days overdue'), 'expense', 'alarm') : badge(t('Active'), 'primary');

    return appPage({
        title: name, active: 'debts', subtitle: t(owe ? 'Money you owe' : 'Money owed to you'),
        actions: html`<a class="btn btn-secondary" href="${url('/debts', { tab: type })}" data-back>${icon('arrow-left')} ${t('Back')}</a>`,
    }, html`
${heroCard(html`<div class="row wrap">${badge(t(owe ? 'You owe' : 'Owes you'), 'glass', owe ? 'arrow-up-right' : 'arrow-down-left')}${stands}</div>
            ${figure(money(d.remaining), 'stat__value--lg num', 'div')}
            <p class="text-2">${d.description || t('No description')} · ${t('{paid} of {total} paid', { paid: money(d.paid), total: money(d.total) })}</p>
            ${progressBar(d.pct_paid)}`, [
        { name: t('Started'), value: fmtDate(d.start_date) },
        { name: t('Due'), value: d.due_date ? fmtDate(d.due_date) : t('No date') },
        { name: t('Last payment'), value: fmtDate(d.last_payment) },
        { name: t('Paid'), value: pct(d.pct_paid) },
    ])}

<div class="row wrap detail-actions">
    ${status === 'active' && html`<button type="button" class="btn btn-primary" data-open="entry-modal" data-fill="${JSON.stringify({ kind: 'payment' })}">${icon('cash')} ${t(owe ? 'Record a repayment' : 'Record money received')}</button>
    <button type="button" class="btn btn-secondary" data-open="entry-modal" data-fill="${JSON.stringify({ kind: 'addition' })}">${icon('plus')} ${t(owe ? 'Borrowed more' : 'Lent more')}</button>`}
    <button type="button" class="btn btn-ghost" data-open="edit-modal" data-fill="${JSON.stringify({ person_name: name, description: d.description ?? '', due_date: d.due_date ?? '' })}">${icon('pencil')} ${t('Edit details')}</button>
    ${status !== 'settled' && buttonForm({ action: 'cancel' }, html`<button class="btn btn-ghost" type="submit">${icon(status === 'cancelled' ? 'restore' : 'ban')} ${t(status === 'cancelled' ? 'Reactivate' : 'Cancel / forgive')}</button>`,
        { ask: t(status === 'cancelled' ? 'Make this record active again?' : 'Mark as cancelled? Use this when the rest is forgiven.'), yes: t('Confirm'), calm: true, inline: true })}
    ${buttonForm({ action: 'delete' }, html`<button class="btn btn-danger-ghost" type="submit">${icon('trash')} ${t('Delete')}</button>`, { ask: t('Delete this whole record and all its entries?'), inline: true })}
</div>

<div class="card">
    ${cardHead(t('History'), { sign: 'history' })}
    <div class="card__body--flush">
        <div class="table-wrap">
            <table class="table">
                <thead><tr><th class="hide-sm">${t('Date')}</th><th>${t('Entry')}</th><th class="hide-sm">${t('Account')}</th><th class="hide-sm">${t('Note')}</th><th class="num">${t('Amount')}</th><th></th></tr></thead>
                <tbody>${entries.map((e) => entryRow(e, d))}
                </tbody>
            </table>
        </div>
    </div>
</div>

${await entryDialog(uid, d)}
${editDialog()}
${await planDialog(uid)}`);
}

function entryRow(e: Row, d: Debt): Html {
    const paid = e.kind === 'payment', owe = d.type === 'debt';
    const kind = t(paid ? owe ? 'Repaid' : 'Received' : e.kind === 'addition' ? owe ? 'Borrowed more' : 'Lent more' : owe ? 'Borrowed' : 'Lent');
    const plan = e.for_month && html`<div class="text-xs text-3">${t('for {month}', { month: `${monthName(Number(e.for_month.slice(5, 7)))} ${e.for_month.slice(0, 4)}` })}</div>`;
    return html`
                    <tr data-key="e${e.id}">
                        <td class="text-2 hide-sm">${fmtDate(e.date)}${plan}</td>
                        <td>${badge(kind, paid ? 'income' : 'warning')}<div class="text-xs text-3 show-sm">${fmtDate(e.date)}${plan}</div></td>
                        <td class="hide-sm">${e.account_name !== null ? dn(e.account_name) : '-'}</td>
                        <td class="text-2 hide-sm">${e.note}</td>
                        <td class="num fw-700">${paid ? '-' : '+'}${money(e.amount)}</td>
                        <td class="num table__actions">
                            ${planEditButton('debt', e as PlanEntry, `${kind} · ${d.person_name}`)}
                            ${binForm({ action: 'delete_entry', entry_id: e.id }, t('Delete this entry?'))}
                        </td>
                    </tr>`;
}

const entryDialog = async (uid: number, d: Debt): Promise<Html> => formDialog({ id: 'entry-modal', title: t('New entry'), about: html`${t('{amount} left', { amount: money(d.remaining) })}`, does: 'entry', small: true }, html`<div class="seg" role="radiogroup" aria-label="${t('Type')}">
                    <label class="seg--income"><input type="radio" name="kind" value="payment" checked><span>${t(d.type === 'debt' ? 'Repayment' : 'Received')}</span></label>
                    <label class="seg--expense"><input type="radio" name="kind" value="addition"><span>${t(d.type === 'debt' ? 'Borrowed more' : 'Lent more')}</span></label>
                </div>
                ${await entryFields(uid, 'en')}`);

/** What a payment asks for. of: what the ids of its fields begin with. */
export const entryFields = async (uid: number, of: string): Promise<Html> => html`${field(of + '-amount', t('Amount'), bigMoney(of + '-amount'))}
                ${field(of + '-acc', t('Account'), html`<select class="select" id="${of}-acc" name="account_id">${await accountOptions(rupiahAccounts(await accountsWithBalance(uid)), null, null)}<option value="">${t('No account')}</option></select>`)}
                <div class="form-row">
                    ${field(of + '-date', t('Date'), html`<input class="input" type="date" id="${of}-date" name="date" value="${today()}" data-default-today>`)}
                    ${field(of + '-note', t('Note'), html`<input class="input" id="${of}-note" name="note" maxlength="255" placeholder="${t('Optional')}">`)}
                </div>`;

const editDialog = (): Html => formDialog({ id: 'edit-modal', title: t('Edit details'), does: 'edit', small: true }, html`${field('ed-person', t('Person'), html`<input class="input" id="ed-person" name="person_name" maxlength="100" required>`)}
                ${field('ed-desc', t('Description'), html`<input class="input" id="ed-desc" name="description" maxlength="255">`)}
                ${field('ed-due', t('Due date'), html`<input class="input" type="date" id="ed-due" name="due_date">`)}`);
