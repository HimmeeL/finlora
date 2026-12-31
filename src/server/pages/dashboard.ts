/** The Dashboard: how the money stands today, and what is coming. */
import { onPhone } from '../apps.ts';
import { requireLogin } from '../auth.ts';
import { url } from '../ctx.ts';
import { accountCurrencies, curMoney } from '../currency.ts';
import {
    accountsLately, accountsWithBalance, budgetDaysLeft, budgetStatus, budgetTotals, categoryBreakdown, entryUrl, goalsWithProgress, moneyByType, monthlySeries, monthTotals,
    netWorth, netWorthSeries, periodTotals, recentActivity, sum, upcomingItems, type Budget, type Goal, type MonthOf, type Place, type Totals, type Upcoming,
} from '../finance.ts';
import { html, type Html } from '../html.ts';
import { hyperliquidBalance } from '../hyperliquid.ts';
import { dn, fmtDate, fmtDay, fmtDayMonth, lang, monthName, t, th, tn } from '../i18n.ts';
import { financialHealth, monthOutlook, spendingInsights, type Insight, type Outlook } from '../insights.ts';
import { appPage } from '../layout.ts';
import { money, moneyAbout, moneyShort, pct, round } from '../money.ts';
import { session } from '../session.ts';
import { addMonths, daysUntil, hourNow, monthBounds, today, yearMonth } from '../time.ts';
import { allLink, amount, badge, cardHead, emptyState, figure, figureEms, icon, iconTile, paletteHex, paletteKey, progressBar, smallRp, statCard, statMeta } from '../ui.ts';
import { chart, dateTile, flowDiagram, gauge, monthLine, sparkBars, sparkDays, sparkLine, splitBar } from '../visuals.ts';
import { asset } from '../web.ts';

export async function dashboard(): Promise<Html> {
    const user = await requireLogin(), uid = user.id;
    const now = today(), [year, month] = yearMonth(), [from] = monthBounds(year, month);
    const sameDay = addMonths(now, -1), [lastYear, lastMonth] = yearMonth(sameDay), [lastFrom] = monthBounds(lastYear, lastMonth);

    const accounts = await accountsWithBalance(uid), worth = await netWorth(uid), wallet = await hyperliquidBalance(uid);
    const so = await periodTotals(uid, from, now), before = await periodTotals(uid, lastFrom, sameDay);
    const months = await monthlySeries(uid, 6, year, month), budgets = await budgetStatus(uid, year, month);
    const goals = (await goalsWithProgress(uid, 'active')).slice(0, 4);      // the 4th of these, the 6th that is coming and the 5th and 6th insight
    const planned = await upcomingItems(uid), recent = await recentActivity(uid, 7);   // only show on wide screens (.only-wide), where four lists stand side by side
    const health = await financialHealth(uid), line = await netWorthSeries(uid);
    const places = (await moneyByType(uid)).filter((p) => Math.abs(p.total) >= 1).sort((a, b) => b.total - a.total), whole = sum(places.map((p) => Math.max(0, p.total)));

    // The three biggest accounts lie on each other as cards; the one on top also shows its last 30 days.
    const cards = [
        ...accounts,
        ...wallet ? [{ id: 0, name: 'Hyperliquid', balance: wallet.total, currency: 'USDC', balance_rp: wallet.idr, type_icon: 'chart-candle' }] : [],   // the owner's only
    ].sort((a, b) => (b.balance_rp ?? 0) - (a.balance_rp ?? 0)).slice(0, 3).reverse();
    const front = cards.at(-1), its = accounts.find((a) => a.id === front?.id);
    const frontDays = its ? sparkLine((await accountsLately(uid, [its])).get(its.id)!.days.values()) : '';

    // The balance rolls on from what it was when this page last showed it (app.ts).
    const s = session(), rollFrom = s.shownBalance?.[uid] ?? 0;
    s.shownBalance = { [uid]: round(worth.money, 2) };

    const days = budgetDaysLeft(year, month), perDay = budgets.length && days > 0 ? Math.max(0, budgetTotals(budgets).remaining) / days : null;
    const change = before.expense > 0 ? (so.expense - before.expense) / before.expense * 100 : null;
    const bars = (what: 'income' | 'expense'): Html | '' => sparkBars(months.map((m) => ({ month: m.month, amount: m[what] })), what);

    return appPage({ title: t('Dashboard'), active: 'dashboard', subtitle: t('{greeting}, {name}. Here is your money today.', { greeting: greeting(), name: user.fullname.trim().split(' ')[0] }), charts: true }, html`
${!accounts.length && html`<div class="card card--warm">
    ${emptyState('wallet', t("Let's set up your first account"), t('Add the bank, e-wallet or cash you use with its current balance. Everything else builds on that.'),
        html`<a class="btn btn-primary" href="/accounts">${icon('plus')} ${t('Add account')}</a>`)}
</div>`}
${accounts.length > 0 && !recent.length && accounts.every((a) => !a.balance) && firstStep(accounts[0].id, dn(accounts[0].name))}
${onPhone() && html`<div class="card card--warm hint-card hint-card--short only-browser" id="install-hint" hidden>${/* app.ts shows it until it is closed; never in the app itself */''}
    <img src="${asset('images/app/finlora-192.png')}" width="44" height="44" alt="">
    <div><strong>${t('Finlora as an app')}</strong><span>${t('Its own icon, full screen.')}</span></div>
    <a class="btn btn-primary btn-sm" href="${url('/settings', { tab: 'app' })}" data-install-link>${t('Install')}</a>
    <button type="button" class="btn btn-ghost btn-icon btn-sm" data-hint-close aria-label="${t('Close')}">${icon('x')}</button>
</div>`}

<section class="dash-top">
    <div class="card card-hero dash-hero">
        ${sparkLine(line.map((p) => p.net), 'hero-line')}
        <div class="stack">
            <span class="text-2 fw-600">${t('Total balance')}</span>
            <div class="dash-hero__balance" data-roll="${rollFrom}"${figureEms(money(worth.money))}>${smallRp(money(worth.money))}</div>
            <p class="text-2">${th('Net worth {amount}, with savings and debts', { amount: html`<strong class="num">${money(worth.net)}</strong>` })}</p>
            <div class="row wrap">
                <span class="hero-chip">${icon('arrow-down-left')} ${t('{amount} in', { amount: moneyShort(so.income) })}</span>
                <span class="hero-chip">${icon('arrow-up-right')} ${t('{amount} out', { amount: moneyShort(so.expense) })}</span>
            </div>
        </div>
        ${cards.length > 0 && html`<div class="dash-cards">${cards.map((a) => html`
            <a href="${a.id ? url('/account', { id: a.id }) : '/accounts#hyperliquid'}">
                <span class="dash-cards__icon">${icon(a.type_icon)}</span>
                <span class="truncate">${dn(a.name)}</span>
                <b>${a.currency === 'IDR' && Math.abs(a.balance) >= 1e9 ? moneyShort(a.balance) : curMoney(a.balance, a.currency)}${a.currency !== 'IDR' && a.balance_rp !== null && html`<small>≈ ${money(a.balance_rp)}</small>`}</b>
                ${a === front && html`${whole > 0 && html`<small class="dash-cards__share">${t('{pct} of your money', { pct: pct(Math.max(0, a.balance_rp ?? 0) / whole * 100) })}</small>`}${frontDays}`}
            </a>`)}
        </div>`}
    </div>
    <a class="card dash-health card--interactive" href="/money-health">
        ${gauge(health.score)}
        <div>
            <h2 class="card__title" style="font-size:1.25rem">${t('Money health')} ${badge(health.grade, health.tone)}</h2>
            <p class="text-2" style="margin-top:.375rem">${t(health.score === null ? 'Your score appears after a week of notes. See what it still needs.' : 'Saving, budgets, cushion and debts in one number. See what would raise it.')}</p>
        </div>
    </a>
</section>

<div class="grid grid-3">
    ${statCard('income', 'arrow-down-left', t('Income this month'), bars('income'), figure(money(so.income), 'text-income'), statMeta(tn(so.incomes, '{n} transaction so far', '{n} transactions so far')))}
    ${statCard('expense', 'arrow-up-right', t('Spending this month'), bars('expense'), figure(money(so.expense), 'text-expense'), statMeta(change === null ? t('Nothing to compare yet')
        : html`<span class="trend ${change > 0 ? 'trend--bad' : 'trend--good'}">${icon(change > 0 ? 'trending-up' : 'trending-down')}${pct(Math.abs(change))}</span> ${t('vs same day last month')}`))}
    ${statCard('warning', 'coin', t('Safe to spend per day'), sparkDays(), figure(perDay === null ? '-' : moneyAbout(perDay)), statMeta(perDay !== null ? tn(days, 'from budgets · {n} day left', 'from budgets · {n} days left')
        : th('{link} to see this', { link: html`<a href="/budgets">${t('Set budgets')}</a>` })))}
</div>

<div class="grid grid-3">
    ${worthCard(line, monthName(lastMonth))}
    ${placesCard(places, whole)}
    ${endCard(await monthOutlook(uid), planned, (await monthTotals(uid, lastYear, lastMonth)).expense, !!wallet || (await accountCurrencies(uid)).size > 0)}
</div>

<div class="wide-split">
${await flowCard(uid, so, from, `${monthName(month)} ${year}`)}

<div class="grid grid-main">
    ${monthsCard(months)}
    ${budgetsCard(budgets)}
</div>
</div>

<div class="wide-4">
<div class="grid grid-3">
    ${insightsCard((await spendingInsights(uid)).slice(0, 6))}
    ${comingCard(planned.slice(0, 6))}
    ${goalsCard(goals)}
</div>

    ${recentCard(recent)}
</div>`);
}

/** Good morning. English has none for the night: "good night" says goodbye. */
function greeting(): string {
    const hour = hourNow();
    return lang() === 'en' ? hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
        : t(hour < 11 ? 'Good morning' : hour < 15 ? 'Good afternoon' : hour < 19 ? 'Good evening' : 'Good night');
}

/** Just signed up: spending needs money in the account. */
const firstStep = (id: number, account: string): Html => html`<div class="card card--warm first-step">
    <span class="icon-tile icon-tile--lg is-primary">${icon('wallet')}</span>
    <div><strong>${t('Start with the money you have')}</strong><span>${t('Fill in how much is in {account} now, and add your bank or e-wallet. Then you can write down what you spend.', { account })}</span></div>
    <a class="btn btn-primary" href="/accounts#adjust-${id}">${t('Set the balance of {account}', { account })}</a>
</div>`;

function worthCard(line: { label: string; date: string; net: number }[], lastMonth: string): Html {
    const title = t('Net worth by month'), steps = line.map((p, i) => i ? p.net - line[i - 1].net : 0), since = steps.at(-1) ?? 0, size = (n: number): string => moneyShort(Math.abs(n));
    const some = line.length > 1;
    return html`<div class="card card--chart dash-worth">
        <div class="card__head">
            <div>
                <h2 class="card__title">${icon('chart-line')} ${title}</h2>
                ${some && html`<p class="card__sub">${t(Math.abs(since) < 1000 ? 'About the same as at the end of {month}' : since > 0 ? '{amount} more than at the end of {month}' : '{amount} less than at the end of {month}',
                    { amount: size(since), month: lastMonth })}</p>`}
            </div>
        </div>
        <div class="card__body">
            ${some ? html`<div class="chart-box">${chart('chart-worth', title, {
                type: 'line', fit: true, labels: line.map((p) => p.label), titles: line.map((p) => fmtDate(p.date)),
                notes: steps.map((n, i) => i ? t(n >= 0 ? '{amount} more than a month earlier' : '{amount} less than a month earlier', { amount: size(n) }) : ''),   // in the tooltip of each month
                datasets: [{ label: t('Net worth'), data: line.map((p) => round(p.net, 2)), color: 'balance', fill: true }],
            })}</div>
                <table class="sr-only"><tbody>${line.map((p) => html`<tr><th scope="row">${fmtDate(p.date)}</th><td>${money(p.net)}</td></tr>`)}</tbody></table>`
                : emptyState('chart-line', t('Your line starts this month'), t('Every month adds a point: what you have, minus what you owe.'))}
        </div>
    </div>`;
}

const placesCard = (places: Place[], whole: number): Html => html`<div class="card dash-places">
        ${cardHead(t('Where your money is'), { sign: 'wallet', right: allLink('/accounts') })}
        <div class="card__body">
            ${!places.length && emptyState('wallet', t('No money recorded yet'), t('Give your accounts a balance and see here how it is spread.'))}
            ${splitBar(places.map((p) => ({ color: p.color, amount: p.total })))}${places.map((p) => {
    const share = whole > 0 ? p.total / whole * 100 : 0;
    return html`
            <a class="row dash-places__row" data-key="${p.label}" href="/accounts">
                ${iconTile(p.icon, p.color, 'sm')}
                <div class="grow row-between wrap" style="row-gap:0">
                    <span class="truncate"><strong>${p.label}</strong>${share > 0 && html` <span class="text-xs text-3">${share < 1 ? '<1%' : pct(share)}</span>`}</span>
                    <strong class="num ${p.total < 0 && 'text-expense'}" style="margin-left:auto">${money(p.total)}</strong>
                </div>
            </a>`;
})}
        </div>
    </div>`;

/** How the month will probably end. foreign: there is money in other currencies. */
function endCard(end: Outlook, planned: Upcoming[], lastMonth: number, foreign: boolean): Html {
    const { income, spending, days } = end, more = end.end - end.now, up = more > 0, usual = income.usual + spending.usual, short = (n: number): Html => html`<span class="nowrap">${moneyShort(n)}</span>`;
    const lines: [string, number][] = [
        [t('Scheduled income'), income.planned],
        [t(income.planned > 0 ? 'Other usual income' : 'Usual income'), income.usual],
        [t('Scheduled spending'), -spending.planned],
        [spending.planned > 0 ? tn(days, 'Other usual spending, {n} day', 'Other usual spending, {n} days') : tn(days, 'Usual spending, {n} day', 'Usual spending, {n} days'), -spending.usual],
        [t('Debts to pay'), -end.debts],
        [t(end.savings >= 0 ? 'Into savings' : 'Out of savings'), -end.savings],
        [t('Other scheduled changes'), end.other],
    ];
    const known = !days || !!end.basis || lines.some(([, n]) => Math.abs(n) >= 1);   // else it would only be today's balance, called an estimate
    const notes = [
        end.end < 0 && t('That is below zero: spend less, or move a payment to next month.'),
        usual > 0 && (end.basis === 'months' ? tn(end.months, '"Usual" is what happened on the same days last month.', '"Usual" is the average of the same days in the last {n} months.')
            : t('"Usual" is your daily average this month, without your largest expense.')),
        days > 0 && !end.basis && t("Finlora knows your usual spending after a week of notes. Until then it isn't counted."),
        end.owed >= 1 && t('Not counted: {amount} others still owe you.', { amount: money(end.owed) }),
        foreign && t("Money in other currencies keeps today's value."),
    ].filter(Boolean).join(' ');
    return html`<div class="card dash-end">
        ${cardHead(t('End of the month'), { sign: 'calendar-stats', about: html`${t('Estimate for {date}', { date: fmtDayMonth(end.to) })} · <span class="nowrap">${days ? tn(days, '{n} day left', '{n} days left') : t('Last day')}</span>` })}
        <div class="card__body dash-end__body">
            ${monthLine(planned.filter((p) => p.date > today() && p.date <= end.to).map((p) => ({ date: p.date, income: ['scheduled_income', 'receivable_due'].includes(p.kind) })))}
            ${known ? html`<div class="stack-sm">
                <span class="stat__value ${end.end < 0 && 'text-expense'}">≈ ${smallRp(moneyShort(end.end))}</span>
                <span class="text-sm text-2">${Math.abs(more) >= 1000 ? html`<span class="trend ${up ? 'trend--good' : 'trend--bad'}">${icon(up ? 'trending-up' : 'trending-down')}</span> ${t(up ? '{amount} more than now' : '{amount} less than now', { amount: moneyShort(Math.abs(more)) })}` : t('About the same as now')}</span>
                ${end.spent > 0 && html`<p class="text-sm text-2">${th(lastMonth > 0 ? 'Spending this month: about {amount} (last month {last}).' : 'Spending this month: about {amount}.', { amount: html`<strong class="nowrap">${moneyShort(end.spent)}</strong>`, last: short(lastMonth) })}</p>`}
            </div>
            <dl class="figures num">
                <div><dt>${t('Balance now')}</dt><dd>${money(end.now)}</dd></div>${lines.filter(([, n]) => Math.abs(n) >= 1).map(([label, n]) => html`
                <div><dt>${label}</dt><dd>${money(n, true)}</dd></div>`)}
            </dl>
            ${notes && html`<details class="fold dash-end__notes">
                <summary>${icon('info-circle')} ${t('How this is worked out')}${icon('chevron-down')}</summary>
                <p class="text-xs text-2">${notes}</p>
            </details>`}` : emptyState('calendar-stats', t('No estimate yet'), t('After a week of notes Finlora works out here how your month will probably end.'))}
        </div>
    </div>`;
}

/** The month so far as a stream: the biggest categories, the rest, and what is kept. */
async function flowCard(uid: number, so: Totals, from: string, month: string): Promise<Html> {
    const spent = await categoryBreakdown(uid, 'expense', from, today());
    const own = spent.length > 6 ? 5 : 6;   // (a rest of one category would only hide its name)
    const flows = [
        ...spent.slice(0, own).map((c) => ({ name: dn(c.name), amount: c.total, color: paletteHex(c.color) })),
        { name: t('Everything else'), amount: sum(spent.slice(own).map((c) => c.total)), color: paletteHex('slate') },
        { name: t('You keep'), amount: so.net, color: '#17BF86' },
    ];
    return html`<section class="card dash-flow">
    ${cardHead(t('Where your rupiah goes'), { about: so.net < 0 ? t('{month} so far, you spent {amount} more than you earned', { month, amount: money(-so.net) }) : t('{month} so far', { month }), right: allLink('/reports', t('Full report')) })}
    <div class="card__body">
        ${flowDiagram(flows, t(so.net >= 0 ? 'Income' : 'Spending')) || emptyState('chart-arcs', t('Nothing to show yet this month'), t('Record income or spending and watch it split into categories here.'))}
    </div>
</section>`;
}

const monthsCard = (months: MonthOf[]): Html => html`<div class="card dash-months">
        ${cardHead(t('Income vs spending'), { sign: 'chart-bar', about: t('Last 6 months'), right: html`<span class="legend"><span><i class="key key--income"></i>${t('Income')}</span><span><i class="key key--expense"></i>${t('Spending')}</span></span>` })}
        <div class="card__body">${!months.some((m) => m.income || m.expense) ? emptyState('chart-bar', t('Nothing to compare yet'), t('Your income and spending stand side by side here, month by month.')) : html`<div class="chart-box">${chart('chart-flow', t('Income and spending for the last six months'), {
    type: 'bar', labels: months.map((m) => m.label),
    datasets: [{ label: t('Income'), data: months.map((m) => m.income), color: 'income' }, { label: t('Spending'), data: months.map((m) => m.expense), color: 'expense' }],
})}</div>`}</div>
    </div>`;

function budgetsCard(budgets: Budget[]): Html {
    const all = budgetTotals(budgets);
    return html`<div class="card dash-budgets">
        ${cardHead(t('Budgets'), { sign: 'chart-donut', right: allLink('/budgets') })}
        <div class="card__body stack">
            ${!budgets.length ? emptyState('chart-donut', t('No budgets this month'), t('Give your main categories a monthly limit.'), html`<a class="btn btn-soft btn-sm" href="/budgets">${t('Set budgets')}</a>`) : html`<div>
                <div class="row-between text-sm"><span class="fw-700">${t('{spent} of {total}', { spent: money(all.spent), total: money(all.amount) })}</span><span class="text-3">${pct(all.pct)}</span></div>
                ${progressBar(all.pct, all.pct > 100 ? 'over' : all.pct >= 75 ? 'warning' : 'ok')}
            </div>${[...budgets].sort((a, b) => b.pct - a.pct).slice(0, 4).map((b) => html`
            <a class="row row-link" data-key="b${b.id}" href="/budgets#budget-${b.id}">
                ${iconTile(b.icon, b.color, 'sm')}
                <div class="grow stack-sm" style="gap:.25rem">
                    <div class="row-between text-sm"><strong class="truncate">${dn(b.name)}</strong><span class="text-xs fw-700 ${b.state === 'over' ? 'text-expense' : b.state === 'warning' ? 'text-warning' : 'text-3'}">${pct(b.pct)}</span></div>
                    ${progressBar(b.pct, b.state)}
                </div>
            </a>`)}`}
        </div>
    </div>`;
}

const insightsCard = (insights: Insight[]): Html => html`<div class="card dash-insights">
        ${cardHead(t('Insights'), { sign: 'bulb', right: allLink('/reports', t('Reports')) })}
        <div class="card__body--flush">${!insights.length && emptyState('bulb', t('No patterns yet'), t('Record a few transactions this month and Finlora will start spotting patterns for you.'))}${insights.map(({ icon: sign, tone, text }, i) => html`
            <div class="insight${i > 3 ? ' only-wide' : i > 2 && ' hide-sm'}">
                <span class="icon-tile icon-tile--sm is-${tone}">${icon(sign)}</span>
                <p>${text}</p>
            </div>`)}
        </div>
    </div>`;

const comingCard = (coming: Upcoming[]): Html => html`<div class="card dash-coming">
        ${cardHead(t('Coming up'), { sign: 'calendar-event', right: html`<span class="badge badge-neutral">${t('30 days')}</span>` })}
        <div class="card__body--flush">
            ${!coming.length ? emptyState('calendar-check', t('Nothing scheduled'), t('Future-dated transactions and debt due dates show up here.')) : html`<div class="list">${coming.map((it, i) => {
    const debt = it.kind.endsWith('_due'), days = daysUntil(it.date);
    return html`
                <a class="list-row${i > 4 ? ' only-wide' : i > 3 && ' hide-sm'}" href="${it.link}">
                    ${dateTile(it.date, !debt ? 'primary' : days < 0 ? 'expense' : 'warning')}
                    <div class="list-row__main">
                        <span class="list-row__title">${it.kind === 'receivable_due' ? t('{name} owes you', { name: it.title }) : it.kind === 'debt_due' ? t('Pay {name}', { name: it.title }) : dn(it.title)}</span>
                        <span class="list-row__meta">${days < 0 ? html`<span class="text-expense fw-700">${tn(-days, '{n} day overdue', '{n} days overdue')}</span>` : days === 0 ? t('Today') : tn(days, 'In {n} day', 'In {n} days')}${!debt && html`<span class="sep"></span>${dn(it.meta)}`}</span>
                    </div>
                    ${amount(it.amount, ['scheduled_income', 'receivable_due'].includes(it.kind) ? 'income' : 'expense')}
                </a>`;
})}
            </div>`}
        </div>
    </div>`;

const goalsCard = (goals: Goal[]): Html => html`<div class="card dash-goals">
        ${cardHead(t('Savings goals'), { sign: 'pig-money', right: allLink('/savings') })}
        <div class="card__body stack">
            ${!goals.length && emptyState('target', t('No goals yet'), t('A laptop, a trip, an emergency fund: give it a name and a target.'), html`<a class="btn btn-soft btn-sm" href="/savings">${t('Create a goal')}</a>`)}${goals.map((g, i) => html`
            <a class="row row-link c-${paletteKey(g.color)}${i > 2 && ' only-wide'}" href="${url('/savings', { goal: g.id })}">
                ${g.pct !== null ? html`<span class="ring ring--icon" style="--p:${round(g.pct, 1)}">${icon(g.icon)}</span>` : iconTile(g.icon, g.color)}
                <div class="grow">
                    <div class="row-between"><strong class="truncate">${g.name}</strong>${g.pct !== null && html`<span class="text-sm fw-800">${pct(g.pct)}</span>`}</div>
                    <div class="text-xs text-3 num">${g.target_amount ? t('{saved} of {target}', { saved: money(g.saved), target: money(g.target_amount) }) : money(g.saved)}</div>
                    ${!!g.monthly_needed && html`<div class="text-xs text-2">${t('Put aside {amount} a month to reach it on time', { amount: money(g.monthly_needed) })}</div>`}
                </div>
            </a>`)}
        </div>
    </div>`;

const recentCard = (recent: Awaited<ReturnType<typeof recentActivity>>): Html => html`<div class="card dash-recent">
        ${cardHead(t('Recent activity'), { sign: 'history', right: allLink('/transactions') })}
        <div class="card__body--flush">
            ${!recent.length ? emptyState('receipt', t('No activity yet'), t('Press the Add button to record your first transaction.')) : html`<div class="list">${recent.map((r, i) => {
    const transfer = r.kind === 'transfer_out';
    return html`
                <a class="list-row${i > 5 ? ' not-wide hide-sm' : i > 4 && ' hide-sm'}" href="${entryUrl(r)}">
                    ${transfer ? html`<span class="icon-tile icon-tile--md is-primary">${icon('arrows-exchange')}</span>` : iconTile(r.icon || (r.src === 'debt' ? 'file-invoice' : 'tag'), r.color)}
                    <div class="list-row__main">
                        <span class="list-row__title">${dn(r.title)}</span>
                        <span class="list-row__meta">${transfer ? `${dn(r.account_name)} → ${dn(r.other_account_name)}` : html`${dn(r.category ?? r.kind_label)}<span class="sep"></span>${dn(r.account_name)}`}</span>
                    </div>
                    <div class="list-row__end">
                        ${transfer ? amount(-r.delta, 'transfer', r.currency, false) : amount(r.delta, r.kind === 'income' || r.kind === 'expense' ? r.kind : 'neutral', r.currency)}
                        <span class="text-xs text-3">${fmtDay(r.date)}</span>
                    </div>
                </a>`;
})}
            </div>`}
        </div>
    </div>`;
