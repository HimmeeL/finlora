/** One account: its balance, how it went, and everything that moved in it. */
import { requireLogin } from '../auth.ts';
import { inputId } from '../ctx.ts';
import { curMoney, fxRateText } from '../currency.ts';
import { accountActivity, accountsLately, accountsWithBalance, entryUrl } from '../finance.ts';
import { flash } from '../forms.ts';
import { eachAsync, html, type Html } from '../html.ts';
import { dn, fmtDate, fmtDayMonth, t } from '../i18n.ts';
import { appPage } from '../layout.ts';
import { round } from '../money.ts';
import { amount, amountNote, badge, cardHead, emptyState, figure, icon, statCard, statMeta } from '../ui.ts';
import { chart } from '../visuals.ts';
import { redirect } from '../web.ts';
import { inRupiah } from './accounts.ts';

export async function account(): Promise<Html> {
    const { id: uid } = await requireLogin(), id = inputId('id'), a = (await accountsWithBalance(uid, true)).find((one) => one.id === id);
    if (!a) {
        flash('error', t('That account does not exist.'));
        return redirect('/accounts');
    }
    const { currency: cur } = a, rate = cur === 'IDR' ? null : await fxRateText(cur);
    const { days, money_in, money_out } = (await accountsLately(uid, [a], 90)).get(id)!, activity = await accountActivity(uid, id, 300);

    return appPage({
        title: dn(a.name), active: 'accounts', subtitle: t('{type} account', { type: a.type_label }) + (a.is_archived ? ' · ' + t('archived') : ''), charts: true,
        actions: html`<a class="btn btn-secondary" href="/accounts">${icon('arrow-left')} ${t('Accounts')}</a>`,
    }, html`
<div class="grid grid-3">
    <div class="card card-hero stat">
        <span class="stat__label">${icon(a.type_icon)} ${t('Current balance')}</span>
        ${figure(curMoney(a.balance, cur), 'stat__value--lg')}
        ${cur !== 'IDR' && statMeta(html`<strong>${inRupiah(a)}</strong>${rate && html`<span>${rate.text} (${rate.from})</span>`}`, 'num')}
        ${statMeta(t('Started with {amount}', { amount: curMoney(a.opening, cur) }))}
    </div>
    ${statCard('income', 'arrow-down-left', t('Money in this month'), figure(curMoney(money_in, cur), 'text-income'), statMeta(t('Income, transfers in and other moves')))}
    ${statCard('expense', 'arrow-up-right', t('Money out this month'), figure(curMoney(money_out, cur), 'text-expense'), statMeta(t('Spending, transfers out and other moves')))}
</div>

<div class="card">
    ${cardHead(t('Balance, last 90 days'), { sign: 'chart-line' })}
    <div class="card__body"><div class="chart-box chart-box--sm">${chart('chart-balance', t('Balance over the last 90 days'), {
        type: 'line', cur, labels: [...days.keys()].map(fmtDayMonth),
        datasets: [{ label: t('Balance'), data: [...days.values()].map((n) => round(n, cur === 'IDR' ? 0 : 8)), color: 'balance', fill: true }],
    })}</div></div>
</div>

<div class="card">
    ${cardHead(t('History'), { sign: 'history', right: html`<span class="text-xs text-3">${t('Running balance after each entry')}</span>` })}
    <div class="card__body--flush">${!activity.length ? emptyState('receipt', t('No history yet'), t('Transactions on this account appear here.')) : html`
        <div class="table-wrap">
            <table class="table">
                <thead><tr><th class="hide-sm">${t('Date')}</th><th>${t('Description')}</th><th class="hide-sm">${t('Type')}</th><th class="num">${t('Amount')}</th><th class="num">${t('Balance')}</th></tr></thead>
                <tbody>${await eachAsync(activity, async (r) => html`
                    <tr data-key="${r.kind}${r.ref_id}"${r.scheduled && html` class="is-scheduled"`}>
                        <td class="text-2 hide-sm" style="white-space:nowrap">${fmtDate(r.date)}</td>
                        <td class="has-link"><a class="fw-700" href="${entryUrl(r)}">${dn(r.title)}</a><div class="text-xs text-3 show-sm">${fmtDate(r.date)}</div>${r.category && html`<div class="text-xs text-3">${dn(r.category)}</div>`}</td>
                        <td class="hide-sm">${r.scheduled ? badge(t('Scheduled'), 'neutral', 'clock') : badge(r.kind_label, r.delta >= 0 ? 'income' : 'expense')}</td>
                        <td class="num">${amount(r.delta, 'auto', cur)}${await amountNote(uid, r)}</td>
                        <td class="num fw-700">${curMoney(r.running, cur)}</td>
                    </tr>`)}
                </tbody>
            </table>
        </div>`}
    </div>
</div>`);
}
