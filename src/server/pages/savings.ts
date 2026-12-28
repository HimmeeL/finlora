/** Savings goals: money put aside, what it is for, and how far it has come. */
import { requireLogin } from '../auth.ts';
import { input, inputId, isPost, Refused, url } from '../ctx.ts';
import { moneyError, rupiahAccounts } from '../currency.ts';
import { q, rows, type Row } from '../db.ts';
import { binForm, buttonForm, formDialog, planDialog, planEditButton, type PlanEntry } from '../dialogs.ts';
import { deletePlanEntry } from '../entries.ts';
import { accountBalance, accountsWithBalance, goalBalances, goalLowPoint, goalsWithProgress, owned, refreshGoalStatus, savingsTotal, sum, type Goal } from '../finance.ts';
import { flash, handleForm, saveMoney, saveOnce } from '../forms.ts';
import { html, type Html } from '../html.ts';
import { dn, fmtDate, t, th, tn } from '../i18n.ts';
import { appPage } from '../layout.ts';
import { money, parseMoney, round } from '../money.ts';
import { today } from '../time.ts';
import { amountTyped, dayOrNone, dayTyped, noteTyped, rupiahAccountTyped } from '../typed.ts';
import {
    accountOptions, addCard, amount, badge, bigMoney, callout, colorPicker, emptyState, field, figure, figureEms, GOAL_ICONS, icon, iconPicker, iconTile, moneyInput, moreMenu, optional,
    paletteKey, progressBar, smallRp, statCard, statMeta, tabs,
} from '../ui.ts';

// ---------------------------------------------------------------------------
// The forms
// ---------------------------------------------------------------------------
/** The goal a form is about. */
async function its(uid: number): Promise<Row> {
    const goal = await owned('savings_goals', inputId('id'), uid);
    if (!goal) throw new Refused(t('That goal no longer exists.'));
    return goal;
}

/** A new goal, or one that is changed. */
async function save(uid: number): Promise<void> {
    const id = inputId('id'), name = input('name', 80), typed = input('target_amount'), target = parseMoney(typed);
    if (!name) throw new Refused(t('Give the goal a name.'));
    if (target === null && typed) throw new Refused(moneyError(typed, 'a target'));
    const fields = [name, target || null, dayOrNone('target_date'), noteTyped('kept_in', 80), GOAL_ICONS.includes(input('icon')) ? input('icon') : 'pig-money', paletteKey(input('color'), 'teal'), noteTyped()];
    if (id) {
        await its(uid);
        await saveOnce(async () => {
            await q('UPDATE savings_goals SET name = ?, target_amount = ?, target_date = ?, kept_in = ?, icon = ?, color = ?, note = ? WHERE id = ? AND user_id = ?', [...fields, id, uid]);
            await refreshGoalStatus(uid, id);
        });
        return flash('success', t('Goal updated.'));
    }
    await saveOnce(() => q('INSERT INTO savings_goals (name, target_amount, target_date, kept_in, icon, color, note, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [...fields, uid]));
    flash('success', t('Goal "{name}" created. Time to make the first deposit!', { name }));
}

/** A deposit or a withdrawal. */
async function entry(uid: number): Promise<string> {
    const goal = await its(uid), deposit = input('type') !== 'withdraw', amount = amountTyped(), date = dayTyped(), account = await rupiahAccountTyped(uid);
    // What may leave the goal on that day without it dropping below zero then or later (withdrawals that are still to come count too)
    const spare = deposit ? Infinity : Math.max(0, await goalLowPoint(uid, goal.id, date));
    if (amount > spare) throw new Refused(t('This goal can only spare {amount} on that date.', { amount: money(spare) }));
    const has = deposit && account && date > today() ? await accountBalance(uid, account.id, date) : Infinity;   // (until today: saveMoney())
    if (amount > has) throw new Refused(t('{account} only has {amount} on that date.', { account: dn(account!.name), amount: money(has) }));
    await saveMoney(async () => {
        await q('INSERT INTO savings_entries (goal_id, user_id, account_id, type, amount, note, date) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [goal.id, uid, account?.id ?? null, deposit ? 'deposit' : 'withdraw', amount, noteTyped(), date]);
        await refreshGoalStatus(uid, goal.id);
    });
    flash('success', deposit && (await its(uid)).status === 'completed' ? t('🎉 Goal reached! "{name}" is fully funded.', { name: goal.name })
        : t(deposit ? '{amount} added to {goal}.' : '{amount} taken from {goal}.', { amount: money(amount), goal: goal.name }));
    return url('/savings', { goal: goal.id });
}

async function deleteEntry(uid: number): Promise<string> {
    const id = inputId('entry_id'), goal = (await owned('savings_entries', id, uid))?.goal_id;
    await saveMoney(() => deletePlanEntry(uid, 'saving', id), true);
    flash('success', t('Entry deleted.'));
    return url('/savings', { goal });
}

/** Archives a goal, or takes an archived one back. */
async function archive(uid: number): Promise<void> {
    const { id, status } = await its(uid), to = status === 'archived' ? 'active' : 'archived';
    await saveOnce(async () => {
        await q('UPDATE savings_goals SET status = ? WHERE id = ? AND user_id = ?', [to, id, uid]);
        await refreshGoalStatus(uid, id);
    });
    flash('success', t(to === 'archived' ? 'Goal archived.' : 'Goal restored.'));
}

async function remove(uid: number): Promise<void> {
    const { id } = await its(uid), saved = (await goalBalances(uid)).get(id) ?? 0;
    if (saved > 0) throw new Refused(t('Withdraw the {amount} in this goal before deleting it, or archive it instead.', { amount: money(saved) }));
    await saveMoney(() => q('DELETE FROM savings_goals WHERE id = ? AND user_id = ?', [id, uid]), true);
    flash('success', t('Goal deleted.'));
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------
export async function savings(): Promise<Html> {
    const { id: uid } = await requireLogin();
    if (isPost()) return handleForm({ save, entry, delete_entry: deleteEntry, archive, delete: remove }, uid, '/savings');

    const goals = await goalsWithProgress(uid), of = (status: string): Goal[] => goals.filter((g) => g.status === status), active = of('active');
    const tab = ['active', 'completed', 'archived'].includes(input('tab')) ? input('tab') : 'active', shown = of(tab);
    const open = goals.find((g) => g.id === inputId('goal'));
    const add = html`<button type="button" class="btn btn-primary" data-open="goal-modal" data-title="${t('New goal')}" data-fill="${JSON.stringify({ icon: 'pig-money', color: 'teal' })}">${icon('plus')} ${t('New goal')}</button>`;

    return appPage({ title: t('Savings goals'), active: 'savings', subtitle: t('Money put aside for the things that matter'), actions: add }, html`
<div class="grid grid-3">
    <div class="card card-hero stat">
        <span class="stat__label">${icon('pig-money')} ${t('Total saved')}</span>
        ${figure(money(await savingsTotal(uid)), 'stat__value--lg')}
        ${statMeta(tn(goals.length, 'across {n} goal', 'across {n} goals'))}
    </div>
    ${statCard('primary', 'target', t('Active targets'), figure(money(sum(active.map((g) => g.target_amount ?? 0)))), statMeta(tn(active.length, '{n} active goal', '{n} active goals')))}
    ${statCard('warning', 'calendar-repeat', t('Needed each month'), figure(money(sum(active.map((g) => g.monthly_needed ?? 0)))), statMeta(t('to hit every dated goal on time')))}
</div>

${open && await history(uid, open)}

<div class="row-between wrap">
    ${tabs(t('Goal status'), Object.entries({ active: t('Active'), completed: t('Reached'), archived: t('Archived') }).map(([key, name]) => ({ to: '?tab=' + key, name, active: key === tab, count: of(key).length })))}
</div>

${!shown.length && html`<div class="card">${tab === 'active' ? emptyState('target', t('No active goals'), t('What are you saving for? A laptop, a trip, an emergency fund?'), add)
        : emptyState(tab === 'completed' ? 'trophy' : 'target', t(tab === 'completed' ? 'No goals reached yet' : 'Nothing archived'))}</div>`}

<div class="cards-box"><div class="cards">
    ${shown.map(goalCard)}
    ${shown.length > 0 && tab === 'active' && addCard(t('New goal'), t('What will you save for next?'), 'goal-modal')}
</div></div>

${goalDialog()}
${await entryDialog(uid)}`);
}

/** The buttons that put money into a goal or take some out. */
const moveButtons = (g: Goal, look = ''): Html => html`<button type="button" class="btn btn-income btn-sm${look}" data-open="entry-modal" data-fill="${JSON.stringify({ id: g.id, type: 'deposit', goal_name: g.name })}">${icon('plus')} ${t('Deposit')}</button>
                <button type="button" class="btn btn-secondary btn-sm${look}" data-open="entry-modal" data-fill="${JSON.stringify({ id: g.id, type: 'withdraw', goal_name: g.name })}">${icon('minus')} ${t('Withdraw')}</button>`;

function goalCard(g: Goal): Html {
    const { id, name } = g, color = paletteKey(g.color), archived = g.status === 'archived';
    const fill = { id, name, target_amount: g.target_amount ?? '', target_date: g.target_date ?? '', kept_in: g.kept_in ?? '', icon: g.icon, color, note: g.note ?? '' };
    return html`<article class="card acc-card acc-card--link c-${color}" data-key="g${id}">
        <div class="row">
            ${g.pct !== null ? html`<div class="ring ring--sm" style="--p:${round(g.pct, 1)}"><div><strong>${round(g.pct)}%</strong></div></div>` : iconTile(g.icon, g.color, 'lg')}
            <div class="grow">
                <a class="acc-card__open fw-800 text-lg two-lines" href="?goal=${id}">${icon(g.icon)} ${name}</a>
                <span class="text-xs text-3">${g.target_date ? t('Target {date}', { date: fmtDate(g.target_date) }) : t('No deadline')}${g.kept_in && ` · ${g.kept_in}`}</span>
            </div>
            ${moreMenu(html`<a class="dropdown__item" href="?goal=${id}">${icon('history')} ${t('History')}</a>
                <button type="button" class="dropdown__item" data-open="goal-modal" data-title="${t('Edit goal')}" data-fill="${JSON.stringify(fill)}">${icon('pencil')} ${t('Edit')}</button>
                ${buttonForm({ action: 'archive', id }, html`<button type="submit" class="dropdown__item">${icon(archived ? 'archive-off' : 'archive')} ${t(archived ? 'Restore' : 'Archive')}</button>`)}
                ${buttonForm({ action: 'delete', id }, html`<button type="submit" class="dropdown__item is-danger">${icon('trash')} ${t('Delete')}</button>`, { ask: t('Delete the goal {name}?', { name }) })}`)}
        </div>
        <div>
            <div class="acc-card__balance num"${figureEms(money(g.saved))}>${smallRp(money(g.saved))}</div>
            <span class="text-sm text-3">${g.target_amount ? t('of {target} · {remaining} to go', { target: money(g.target_amount), remaining: money(g.remaining!) }) : t('Open-ended savings')}</span>
        </div>
        ${g.pct !== null && progressBar(g.pct, g.status === 'completed' ? 'done' : 'color')}
        ${g.status === 'completed' ? callout('income', 'trophy', g.completed_at ? t('Goal reached on {date}. Well done!', { date: fmtDate(g.completed_at) }) : t('Goal reached. Well done!'))
            : g.overdue ? callout('expense', 'alert-circle', t('The target date has passed. Extend it or add a final deposit.'))
                : !!g.monthly_needed && callout('', 'calendar-repeat', th('Put aside {amount} a month for {months}.', { amount: html`<strong>${money(g.monthly_needed)}</strong>`, months: tn(g.months_left!, '{n} month', '{n} months') }))}
        ${!archived && html`<div class="row">${moveButtons(g, ' grow')}</div>`}
    </article>`;
}

/** One goal with everything that went into it and out of it. */
async function history(uid: number, g: Goal): Promise<Html> {
    const entries = await rows(`SELECT e.*, a.name AS account_name FROM savings_entries e LEFT JOIN accounts a ON a.id = e.account_id
              WHERE e.goal_id = ? AND e.user_id = ? ORDER BY e.date DESC, e.id DESC`, [g.id, uid]);
    return html`<div class="card c-${paletteKey(g.color)}" data-in-view>
    <div class="card__head">
        <div class="row">
            ${iconTile(g.icon, g.color, 'lg')}
            <div>
                <h2 class="card__title" style="font-size:1.125rem">${g.name}</h2>
                <p class="card__sub">${g.target_amount ? t('{saved} of {target}', { saved: money(g.saved), target: money(g.target_amount) }) : money(g.saved)}${g.kept_in && ' · ' + t('kept in {place}', { place: g.kept_in })}</p>
            </div>
        </div>
        <div class="row wrap goal-focus__actions">
            ${moveButtons(g)}
            <a class="btn btn-ghost btn-sm" href="/savings">${icon('x')} ${t('Close')}</a>
        </div>
    </div>
    <div class="card__body--flush">${!entries.length ? emptyState('coins', t('No deposits yet'), t('Add the first amount to this goal.')) : html`
        <div class="table-wrap">
            <table class="table">
                <thead><tr><th class="hide-sm">${t('Date')}</th><th>${t('Type')}</th><th class="hide-sm">${t('Account')}</th><th class="hide-sm">${t('Note')}</th><th class="num">${t('Amount')}</th><th></th></tr></thead>
                <tbody>${entries.map((e) => {
        const deposit = e.type === 'deposit', name = t(deposit ? 'Deposit' : 'Withdraw');
        return html`
                    <tr data-key="e${e.id}">
                        <td class="text-2 hide-sm">${fmtDate(e.date)}</td>
                        <td>${badge(name, deposit ? 'income' : 'expense', deposit ? 'arrow-down-left' : 'arrow-up-right')}<div class="text-xs text-3 show-sm">${fmtDate(e.date)}</div></td>
                        <td class="hide-sm">${e.account_name !== null ? dn(e.account_name) : t('Outside Finlora')}</td>
                        <td class="text-2 hide-sm">${e.note}</td>
                        <td class="num">${amount(deposit ? e.amount : -e.amount)}</td>
                        <td class="num table__actions">
                            ${planEditButton('saving', e as PlanEntry, `${name} · ${g.name}`)}
                            ${binForm({ action: 'delete_entry', entry_id: e.id }, t('Delete this entry? The account balance will be recalculated.'))}
                        </td>
                    </tr>`;
    })}
                </tbody>
            </table>
        </div>`}
    </div>
</div>
${entries.length > 0 && await planDialog(uid)}`;
}

const goalDialog = (): Html => formDialog({ id: 'goal-modal', title: t('New goal'), does: 'save', ids: ['id'] }, html`${field('g-name', t('Name'), html`<input class="input" id="g-name" name="name" maxlength="80" placeholder="${t('e.g. New laptop')}" required>`)}
                <div class="form-row">
                    ${field('g-target', optional(t('Target')), moneyInput('target_amount', null, html`id="g-target"`))}
                    ${field('g-date', optional(t('Target date')), html`<input class="input" type="date" id="g-date" name="target_date" min="${today()}">`)}
                </div>
                ${field('g-kept', optional(t('Kept in')), html`<input class="input" id="g-kept" name="kept_in" maxlength="80" placeholder="${t('e.g. Deposito, Reksa dana, piggy bank')}">`)}
                <div class="field"><span class="label">${t('Icon')}</span>${iconPicker('icon', GOAL_ICONS, 'pig-money')}</div>
                <div class="field"><span class="label">${t('Colour')}</span>${colorPicker('color', 'teal')}</div>
                ${field('g-note', optional(t('Note')), html`<input class="input" id="g-note" name="note" maxlength="255">`)}`);

const entryDialog = async (uid: number): Promise<Html> => formDialog({ id: 'entry-modal', title: t('Move money'), about: html`<span data-text="goal_name"></span>`, does: 'entry', ids: ['id'], small: true }, html`<div class="seg" role="radiogroup" aria-label="${t('Direction')}">
                    <label class="seg--income"><input type="radio" name="type" value="deposit" checked><span>${icon('arrow-down-left')} ${t('Deposit')}</span></label>
                    <label class="seg--expense"><input type="radio" name="type" value="withdraw"><span>${icon('arrow-up-right')} ${t('Withdraw')}</span></label>
                </div>
                ${field('e-amount', t('Amount'), bigMoney('e-amount'))}
                ${field('e-acc', t('Account'), html`<select class="select" id="e-acc" name="account_id">${await accountOptions(rupiahAccounts(await accountsWithBalance(uid)), null, null)}<option value="">${t('Outside Finlora (cash already set aside)')}</option></select>`,
        t('Deposits leave this account; withdrawals go back into it. Not counted as spending.'))}
                <div class="form-row">
                    ${field('e-date', t('Date'), html`<input class="input" type="date" id="e-date" name="date" value="${today()}" data-default-today>`)}
                    ${field('e-note', t('Note'), html`<input class="input" id="e-note" name="note" maxlength="255" placeholder="${t('Optional')}">`)}
                </div>`);
