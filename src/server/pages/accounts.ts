/** Accounts: where the money is. One account in full: account.ts. */
import { requireLogin } from '../auth.ts';
import { input, inputId, isPost, known, Refused, url } from '../ctx.ts';
import {
    accountCurrency, CURRENCIES, currencyOptions, curMoney, foreignAmountsPut, fxMissingError, fxRateText, moneyError, parseAmount, toRupiah,
} from '../currency.ts';
import { insertId, q, scalar, type Row } from '../db.ts';
import { buttonForm, formDialog } from '../dialogs.ts';
import { ACCOUNT_TYPES, accountBalance, accountsLately, accountsWithBalance, accountsWithHistory, moneyByType, owned, sum, unvaluedCurrencies, type Account, type Lately } from '../finance.ts';
import { flash, handleForm, saveMoney, saveOnce } from '../forms.ts';
import { html, type Html } from '../html.ts';
import { hyperliquidBalance, hyperliquidFigures, type Wallet } from '../hyperliquid.ts';
import { dataNameIn, dn, fmtClock, t, th, tn } from '../i18n.ts';
import { appPage } from '../layout.ts';
import { money, MONEY_MAX, moneyShort, pct, round } from '../money.ts';
import { nowText, today } from '../time.ts';
import { dayTyped, noteTyped } from '../typed.ts';
import {
    badge, bigMoney, callout, colorPicker, emptyState, field, figure, figureEms, heroCard, icon, iconTile, moneyInput, moreMenu, optional, optionLook, options, paletteKey, smallRp,
} from '../ui.ts';
import { sparkLine } from '../visuals.ts';

// ---------------------------------------------------------------------------
// The forms
// ---------------------------------------------------------------------------
/** The account a form is about. */
async function its(uid: number): Promise<Row> {
    const account = await owned('accounts', inputId('id'), uid);
    if (!account) throw new Refused(t('That account no longer exists.'));
    return account;
}

/** A new account, or one that is changed. */
async function save(uid: number): Promise<void> {
    const id = inputId('id'), name = dataNameIn(input('name', 80)), type = known(ACCOUNT_TYPES, input('type')) ? input('type') : 'other';   // ("Tunai" is kept as Cash)
    const color = paletteKey(input('color'), 'green'), note = noteTyped();
    if (id) await its(uid);
    // The currency is chosen once, when the account is made: its history is written in it.
    const cur = id ? await accountCurrency(uid, id) : known(CURRENCIES, input('currency')) ? input('currency') : 'IDR';
    const typed = input('initial_balance'), begins = parseAmount(typed, cur), opening = input('initial_negative') === '1' ? -(begins ?? 0) : begins ?? 0;
    const openingRp = cur === 'IDR' ? opening : round(await toRupiah(opening, cur) ?? 0);
    if (!name) throw new Refused(t('Give the account a name.'));
    if (begins === null && typed) throw new Refused(moneyError(typed, 'an amount', cur));
    if (Math.abs(openingRp) > MONEY_MAX) throw new Refused(t('That number is too large. The most Finlora can store is {max}.', { max: money(MONEY_MAX) }));
    if (await scalar('SELECT COUNT(*) FROM accounts WHERE user_id = ? AND name = ? AND id <> ?', [uid, name, id])) throw new Refused(t('You already have an account called "{name}".', { name: dn(name) }));

    if (id) {
        await saveMoney(async () => {
            await q('UPDATE accounts SET name = ?, type = ?, color = ?, note = ?, initial_balance = ? WHERE id = ? AND user_id = ?', [name, type, color, note, openingRp, id, uid]);
            if (cur !== 'IDR') await q('UPDATE account_currency SET opening = ? WHERE account_id = ? AND user_id = ?', [round(opening, 8), id, uid]);
        });
        return flash('success', t('Account updated.'));
    }
    await saveOnce(async () => {
        const made = await insertId('INSERT INTO accounts (user_id, name, type, initial_balance, color, note) VALUES (?, ?, ?, ?, ?, ?)', [uid, name, type, openingRp, color, note]);
        if (cur !== 'IDR') await q('INSERT INTO account_currency (account_id, user_id, currency, opening, created_at) VALUES (?, ?, ?, ?, ?)', [made, uid, cur, round(opening, 8), nowText()]);
    });
    flash('success', t('{name} added with {amount}.', { name: dn(name), amount: curMoney(opening, cur) }));
}

/** The balance is something else in reality: the difference becomes an entry of its own. */
async function adjust(uid: number): Promise<void> {
    const { id, name } = await its(uid), cur = await accountCurrency(uid, id), typed = input('actual'), actual = parseAmount(typed, cur), date = dayTyped();
    if (actual === null) throw new Refused(typed ? moneyError(typed, 'an amount', cur) : t('Enter the balance you actually have.'));
    const change = round(actual - await accountBalance(uid, id, date), 8), changeRp = await toRupiah(change, cur, date);
    if (changeRp === null) throw new Refused(fxMissingError(cur));
    if (Math.abs(changeRp) > 9_999_999_999_999) throw new Refused(t('That change is too large to record in one adjustment.'));
    if (Math.abs(change) < (cur === 'IDR' ? 0.01 : 0.00000001)) return flash('info', t('The balance already matches. Nothing to change.'));
    await saveMoney(async () => {
        const entry = await insertId("INSERT INTO transactions (user_id, account_id, type, amount, description, date) VALUES (?, ?, 'adjustment', ?, ?, ?)",
            [uid, id, cur === 'IDR' ? change : round(changeRp), noteTyped() ?? 'Balance adjustment', date]);
        await foreignAmountsPut(uid, 'transaction_id', entry, [[id, change]]);
    });
    flash('success', t('{name} set to {amount} ({change}).', { name: dn(name), amount: curMoney(actual, cur), change: curMoney(change, cur, true) }));
}

/** Archives an account, or takes an archived one back. */
async function archive(uid: number): Promise<void> {
    const { id, name, is_archived } = await its(uid), to = is_archived ? 0 : 1;
    await saveOnce(() => q('UPDATE accounts SET is_archived = ? WHERE id = ? AND user_id = ?', [to, id, uid]));
    flash('success', t(to ? '{name} archived. Its history is kept.' : '{name} is active again.', { name: dn(name) }));
}

async function remove(uid: number): Promise<void> {
    const { id, name } = await its(uid);
    if ((await accountsWithHistory(uid)).has(id)) throw new Refused(t('{name} has history, so it can only be archived.', { name: dn(name) }));
    await saveOnce(() => q('DELETE FROM accounts WHERE id = ? AND user_id = ?', [id, uid]));
    flash('success', t('{name} deleted.', { name: dn(name) }));
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------
export async function accounts(): Promise<Html> {
    const { id: uid } = await requireLogin();
    if (isPost()) return handleForm({ save, adjust, archive, delete: remove }, uid, '/accounts');

    const all = await accountsWithBalance(uid, true), active = all.filter((a) => !a.is_archived), archived = all.filter((a) => a.is_archived);
    const places = await moneyByType(uid), total = sum(places.map((p) => p.total));   // in rupiah, whatever currency each account is in
    const wallet = await hyperliquidBalance(uid), lately = await accountsLately(uid, active), used = await accountsWithHistory(uid), noRate = await unvaluedCurrencies(uid);
    const rates: { text: string; from: string }[] = [];
    for (const cur of new Set([...active.map((a) => a.currency), ...wallet ? ['USDC'] : []])) {
        const rate = cur === 'IDR' ? null : await fxRateText(cur);
        if (rate) rates.push(rate);
    }
    const lines = new Map(active.map((a) => [a.id, sparkLine(lately.get(a.id)!.days.values(), '', Math.abs(a.balance) >= 1)])), drawn = [...lines.values()].some((line) => line);
    const share = (rp: number | null | undefined): number => total > 0 ? Math.max(0, rp ?? 0) / total * 100 : 0;
    const add = (text: string): Html => html`<button type="button" class="btn btn-primary" data-open="account-modal" data-title="${t('New account')}" data-fill="${JSON.stringify(NEW)}">${icon('plus')} ${text}</button>`;

    return appPage({ title: t('Accounts'), active: 'accounts', subtitle: t('Where your money lives'), actions: add(t('New account')) }, html`
${heroCard(html`${badge(tn(active.length, 'Across {n} active account', 'Across {n} active accounts'), 'glass', 'wallet')}
            ${figure(money(total), 'stat__value--lg num', 'div')}
            <p class="text-2 hide-sm">${t('Every balance is worked out from its own history, so it always matches your transactions.')}</p>
            ${rates.length > 0 && html`<p class="rates num">${rates.map(({ text, from }) => html`<span data-tip="${from}">${text}</span>`)}</p>`}`,
        places.map((p) => ({ key: p.label, name: html`${icon(p.icon)} ${p.label}`, value: moneyShort(p.total) })))}

${noRate.length > 0 && callout('warning', 'info-circle', t("Finlora can't get the {currency} rate right now, so that money is not in the total yet.", { currency: noRate.join(', ') }))}
${!all.length && html`<div class="card">${emptyState('wallet', t('No accounts yet'), t('Add your bank, e-wallet and cash with their current balance.'), add(t('Add account')))}</div>`}

<div class="cards-box"><div class="cards">
    ${active.map((a) => accountCard(a, lately.get(a.id)!, share(a.balance_rp), used.has(a.id), drawn && lines.get(a.id)!))}
    ${wallet && walletCard(wallet, share(wallet.idr))}
</div></div>

${archived.length > 0 && html`<div class="section-head"><h2>${t('Archived')}</h2><p>${t('Kept for history, hidden from forms.')}</p></div>
<div class="card">
    <div class="list">${archived.map((a) => html`
        <div class="list-row" data-key="a${a.id}">
            ${iconTile(a.type_icon, a.color)}
            <div class="list-row__main">
                <a class="list-row__title" style="color:var(--text)" href="${url('/account', { id: a.id })}">${dn(a.name)}</a>
                <span class="list-row__meta">${a.type_label}</span>
            </div>
            <span class="amount num">${curMoney(a.balance, a.currency)}</span>
            ${buttonForm({ action: 'archive', id: a.id }, html`<button type="submit" class="btn btn-secondary btn-sm">${icon('archive-off')} ${t('Restore')}</button>`)}
        </div>`)}
    </div>
</div>`}

${accountDialog()}
${adjustDialog()}`);
}

/** What the form of a new account starts with. */
const NEW = { color: 'blue', type: 'bank' };

function accountCard(a: Account, { money_in, money_out }: Lately, share: number, used: boolean, line: Html | '' | false): Html {
    const { id, currency: cur } = a, name = dn(a.name), color = paletteKey(a.color), balance = curMoney(a.balance, cur), short = (n: number): string => cur === 'IDR' ? moneyShort(n) : curMoney(n, cur);
    const its = { id, name, type: a.type, currency: cur, color, note: a.note ?? '', initial_balance: Math.abs(a.opening), initial_negative: a.opening < 0 ? '1' : '' };
    return html`<article class="card acc-card acc-card--link c-${color}" data-key="a${id}">
        <div class="row">
            ${iconTile(a.type_icon, a.color, 'lg')}
            <div class="grow">
                <a class="acc-card__open fw-800 text-lg two-lines" href="${url('/account', { id })}">${name}</a>
                <span class="text-xs text-3">${a.type_label}${a.note && ` · ${a.note}`}</span>
            </div>
            ${moreMenu(html`<button type="button" class="dropdown__item" data-open="account-modal" data-title="${t('Edit account')}" data-fill="${JSON.stringify(its)}">${icon('pencil')} ${t('Edit')}</button>
                <button type="button" class="dropdown__item" id="adjust-${id}" data-open="adjust-modal" data-fill="${JSON.stringify({ cur, id, acc_name: name, acc_balance: balance })}">${icon('adjustments')} ${t('Adjust balance')}</button>
                <a class="dropdown__item" href="${url('/account', { id })}">${icon('history')} ${t('History')}</a>
                <div class="dropdown__sep"></div>
                ${buttonForm({ action: 'archive', id }, html`<button type="submit" class="dropdown__item">${icon('archive')} ${t('Archive')}</button>`,
                    { ask: t('Archive {name}? It disappears from forms but its history stays.', { name }), yes: t('Archive'), calm: true })}
                ${!used && buttonForm({ action: 'delete', id }, html`<button type="submit" class="dropdown__item is-danger">${icon('trash')} ${t('Delete')}</button>`, { ask: t('Delete {name} permanently?', { name }) })}`)}
        </div>
        <div class="acc-card__main">
            <div class="row-between text-xs text-3 fw-600"><span>${t('Balance')}</span>${share > 0 && html`<span>${t('{pct} of your money', { pct: pct(share) })}</span>`}</div>
            <div class="acc-card__balance num${a.balance < 0 && ' text-expense'}"${figureEms(balance)}>${smallRp(balance)}</div>
            ${cur !== 'IDR' && html`<span class="text-sm text-2 fw-600 num">${inRupiah(a)}</span>`}
        </div>
        <div class="row-between wrap text-sm">
            <span class="text-income fw-700">${icon('arrow-down-left')} ${short(money_in)}</span>
            <span class="text-expense fw-700">${icon('arrow-up-right')} ${short(money_out)}</span>
            <span class="text-3 text-xs">${t('this month')}</span>
        </div>
        ${line !== false && html`<div class="acc-card__days">${line}</div>`}
    </article>`;
}
/** What an account in another currency is worth. */
export const inRupiah = ({ balance_rp, currency }: Account): string => balance_rp === null ? t('No {currency} rate yet, so it is not in your total.', { currency }) : `≈ ${money(balance_rp)}`;

const walletCard = (w: Wallet, share: number): Html => html`<article class="card acc-card acc-card--wide c-teal" id="hyperliquid">
        <div class="row">
            ${iconTile('chart-candle', 'teal', 'lg')}
            <div class="grow">
                <strong class="fw-800 text-lg truncate" style="display:block">Hyperliquid</strong>
                <span class="text-xs text-3">${t('Read-only · updated {time}', { time: fmtClock(w.at) })}</span>
            </div>
            <a class="btn btn-ghost btn-icon btn-sm" href="/settings?tab=hyperliquid" aria-label="${t('Settings')}">${icon('settings')}</a>
        </div>
        <div class="acc-card__wide">${hyperliquidFigures(w)}</div>
        <div class="progress progress--sm progress--color"><div class="progress__bar" style="width:${round(Math.min(100, share), 1)}%"></div></div>
        <span class="text-xs text-3">${t('{pct} of your money', { pct: pct(share) })}</span>
    </article>`;

const accountDialog = (): Html => formDialog({ id: 'account-modal', title: t('New account'), does: 'save', ids: ['id'] }, html`<div class="form-row">
                    ${field('acc-name', t('Name'), html`<input class="input" id="acc-name" name="name" maxlength="80" placeholder="${t('e.g. BCA, GoPay, Wallet')}" required>`)}
                    ${field('acc-type', t('Type'), html`<select class="select" id="acc-type" name="type">${options(Object.entries(ACCOUNT_TYPES).map(([value, type]) =>
        ({ value, label: t(type.label), look: optionLook(type.icon, type.color) })), 'bank')}</select>`)}
                </div>
                <div class="field">
                    <label class="label" for="acc-currency">${t('Currency')}</label>
                    <select class="select" id="acc-currency" name="currency" data-currency-for="initial_balance" data-pick="code" data-new-only>${currencyOptions()}</select>
                    <span class="hint" data-when-new>${t("Kept in this currency and also counted in rupiah at today's rate. It can't be changed later.")}</span>
                </div>
                <div class="field">
                    <label class="label" for="acc-initial">${t('Starting balance')}</label>
                    ${moneyInput('initial_balance', null, html`id="acc-initial"`)}
                    <label class="checkbox text-sm"><input type="checkbox" name="initial_negative" value="1"> ${t('This balance is below zero (credit card, overdraft)')}</label>
                    <span class="hint">${t('The balance on the day you start using Finlora. Later changes come from transactions.')}</span>
                </div>
                <div class="field"><span class="label">${t('Colour')}</span>${colorPicker('color', 'green')}</div>
                ${field('acc-note', optional(t('Note')), html`<input class="input" id="acc-note" name="note" maxlength="255" placeholder="${t('e.g. Main account for salary')}">`)}`);

const adjustDialog = (): Html => formDialog({
    id: 'adjust-modal', title: t('Adjust balance'), does: 'adjust', ids: ['id'], small: true, save: t('Adjust'),
    about: th('{name} shows {balance} in Finlora.', { name: html`<span data-text="acc_name"></span>`, balance: html`<strong data-text="acc_balance"></strong>` }),
}, html`${field('adj-actual', t('Balance you actually have'), bigMoney('adj-actual', 'actual'), t('The difference is saved as an adjustment. It is not counted as income or spending.'))}
                <div class="form-row">
                    ${field('adj-date', t('Date'), html`<input class="input" type="date" id="adj-date" name="date" value="${today()}" data-default-today>`)}
                    ${field('adj-note', t('Note'), html`<input class="input" id="adj-note" name="note" maxlength="255" placeholder="${t('Optional')}">`)}
                </div>`);
