/** Reports: how the money moved in one month, or in one year. */
import { requireLogin } from '../auth.ts';
import { input } from '../ctx.ts';
import { rows, type Row } from '../db.ts';
import { categoryBreakdown, dailyExpense, entryUrl, monthlySeries, periodTotals, type MonthOf, type Movement, type Slice, type Totals, sum } from '../finance.ts';
import { html, type Html, type Put } from '../html.ts';
import { dn, fmtDate, fmtDayMonth, monthName, t, tn } from '../i18n.ts';
import { firstNote, heatmap, monthHeatmap } from '../insights.ts';
import { appPage } from '../layout.ts';
import { money, moneyAbout, moneyShort, pct } from '../money.ts';
import { addMonths, dayOf, daysBetween, daysIn, monthBounds, parseYm, shiftMonth, today, yearMonth } from '../time.ts';
import { amount, cardHead, emptyState, figure, icon, iconTile, monthSwitcher, paletteHex, paletteKey, progressBar, statMeta, tabs } from '../ui.ts';
import { chart, sparkBars } from '../visuals.ts';

/** The month or the year that is shown. */
interface Period {
    whole: 'month' | 'year';
    year: number; month: number;
    from: string; to: string;
    /** "December 2026" or "2026" */
    name: string;
}

function periodAsked(): [shown: Period, before: Period] {
    const months = (year: number, month: number): Period => {
        const [from, to] = monthBounds(year, month);
        return { whole: 'month', year, month, from, to, name: `${monthName(month)} ${year}` };
    };
    const years = (year: number): Period => ({ whole: 'year', year, month: 12, from: `${year}-01-01`, to: `${year}-12-31`, name: String(year) });
    if (input('view') === 'year') {
        const asked = Number(input('year')), year = Number.isInteger(asked) && asked > 1970 && asked <= 2100 ? asked : yearMonth()[0];
        return [years(year), years(year - 1)];
    }
    const [year, month] = parseYm(input('month')), before = shiftMonth(year, month, -1);
    return [months(year, month), { ...months(...before), name: monthName(before[1]) }];
}

/** What the figures are compared with: the period before, and of one that isn't over yet only as many days of it. */
function sameDays(shown: Period, before: Period): Period {
    const now = today(), to = addMonths(now, shown.whole === 'year' ? -12 : -1);
    if (now < shown.from || now >= shown.to || to >= before.to) return before;
    return { ...before, to, name: shown.whole === 'year' ? `${fmtDayMonth(before.from)} – ${fmtDate(to)}` : (dayOf(to) > 1 ? '1–' : '') + fmtDayMonth(to) };
}

export async function reports(): Promise<Html> {
    const { id: uid } = await requireLogin(), [shown, before] = periodAsked(), past = sameDays(shown, before), yearly = shown.whole === 'year';
    // Only what has happened counts; scheduled entries wait for their day.
    const upTo = (day: string): string => day < today() ? day : today(), until = upTo(shown.to);
    const totals = await periodTotals(uid, shown.from, until), old = await periodTotals(uid, past.from, upTo(past.to));
    const spent = await categoryBreakdown(uid, 'expense', shown.from, until), spentBefore = await categoryBreakdown(uid, 'expense', past.from, upTo(past.to));

    return appPage({
        title: t('Reports'), active: 'reports', subtitle: t('How your money moved in {period}', { period: shown.name }), charts: true,
        actions: html`<button type="button" class="btn btn-ghost btn-icon" data-print aria-label="${t('Print')}" data-tip>${icon('printer')}</button>`,
    }, html`
<div class="row-between wrap">
    ${tabs(t('Period'), [
        { to: '?view=month', name: html`${icon('calendar')} ${t('Monthly')}`, active: !yearly },
        { to: '?view=year', name: html`${icon('calendar-stats')} ${t('Yearly')}`, active: yearly },
    ])}
    ${yearly ? yearSwitcher(shown.year) : monthSwitcher(shown.year, shown.month)}
</div>

${figures(shown, past, totals, old, yearly ? [] : await monthlySeries(uid, 6, shown.year, shown.month), await firstNote(uid))}

<div class="grid grid-main">
    ${yearly ? await yearChart(uid, shown, totals) : await paceChart(uid, shown, before)}
    ${yearly ? sources(await categoryBreakdown(uid, 'income', shown.from, until)) : await calendar(uid, shown)}
</div>

<div class="grid grid-main grid-main--split">
    ${byCategory(shown, past, spent, new Map(spentBefore.map((c) => [c.name, c.total])), totals, old)}
    <div class="stack">
        ${spent.length > 0 && shares(spent)}
        ${biggest(await rows(`SELECT 'tx' AS src, t.id AS ref_id, t.amount, t.date, COALESCE(NULLIF(t.description, ''), c.name, 'Uncategorized') AS title,
                    COALESCE(c.color, 'slate') AS color, COALESCE(c.icon, 'tag') AS icon, a.name AS account
               FROM transactions t JOIN accounts a ON a.id = t.account_id LEFT JOIN categories c ON c.id = t.category_id
              WHERE t.user_id = ? AND t.type = 'expense' AND t.date BETWEEN ? AND ?
              ORDER BY t.amount DESC, t.date DESC, t.id DESC LIMIT 8`, [uid, shown.from, until]),
        Math.max(3, Math.min(8, spent.length - 4)))/* as many as stand beside the categories without leaving a hole under them */}
    </div>
</div>`);
}

const yearSwitcher = (year: number): Html => html`<div class="month-switch"><a class="btn btn-ghost btn-icon btn-sm" href="?view=year&year=${year - 1}" aria-label="${t('Previous year')}">${icon('chevron-left')}</a><span class="month-switch__label">${year}</span><a class="btn btn-ghost btn-icon btn-sm" href="?view=year&year=${year + 1}" aria-label="${t('Next year')}">${icon('chevron-right')}</a></div>`;

/** How much more or less than before, green where that is good. */
function trend(now: number, before: number, moreIsGood: boolean): Html {
    if (before <= 0) return html`<span class="text-3">${t('new')}</span>`;
    if (now === before) return html`<span class="text-3">0%</span>`;
    const change = (now - before) / before * 100, good = moreIsGood ? change >= 0 : change <= 0;
    return html`<span class="trend ${good ? 'trend--good' : 'trend--bad'}">${icon(change >= 0 ? 'trending-up' : 'trending-down')}${pct(Math.abs(change))}</span>`;
}

/** The four figures at the top. months: for the small bars beside income and spending. */
function figures(shown: Period, before: Period, now: Totals, old: Totals, months: MonthOf[], since: string | null): Html {
    const card = (name: string, ...rest: Put[]): Html => html`<div class="card stat">
        <span class="stat__label">${name}</span>
        ${rest}
    </div>`;
    const bars = (what: 'income' | 'expense'): Html | '' => sparkBars(months.map((m) => ({ month: m.month, amount: m[what] })), what);
    const versus = (what: Html, past: number): Put => past > 0 ? html`${what} ${t('vs {period}', { period: before.name })}` : t('Nothing to compare yet'), begin = since && since > shown.from ? since : shown.from;   // (days before the first note are no days without spending)
    const days = Math.max(1, daysBetween(begin, shown.to < today() ? shown.to : today()) + 1);
    return html`<div class="grid grid-4">
    ${card(t('Income'), bars('income'), figure(money(now.income), 'text-income'), statMeta(versus(trend(now.income, old.income, true), old.income)))}
    ${card(t('Spending'), bars('expense'), figure(money(now.expense), 'text-expense'), statMeta(versus(trend(now.expense, old.expense, false), old.expense)))}
    ${card(t('Kept (net)'), figure(amount(now.net)), statMeta(now.savings_rate === null ? t('No income') : t('{pct} of income', { pct: pct(now.savings_rate) })))}
    ${card(t('Average per day'), figure(moneyAbout(shown.from <= today() ? now.expense / days : 0)), statMeta(tn(now.count, '{n} transaction', '{n} transactions')))}
</div>`;
}

/** A large chart with what its colours mean, or what there is to say when nothing happened. */
const chartCard = (sign: string, title: string, about: string, legend: [key: string, name: string][], drawing: Html | '', nothing: string): Html => html`<div class="card card--chart">
        ${cardHead(title, { sign, about, right: html`<span class="legend"${!drawing && html` hidden`}>${legend.map(([key, name]) => html`<span><i class="key ${key}"></i>${name}</span>`)}</span>` })}
        <div class="card__body">${drawing ? html`<div class="chart-box">${drawing}</div>` : emptyState(sign, nothing)}</div>
    </div>`;

async function yearChart(uid: number, { year, name }: Period, { income, expense }: Totals): Promise<Html> {
    const months = await monthlySeries(uid, 12, year, 12);
    return chartCard('chart-bar', t('Income vs spending by month'), t('All of {year}', { year }), [['key--income', t('Income')], ['key--expense', t('Spending')]],
        income + expense > 0 ? chart('chart-main', t('Chart'), { type: 'bar', labels: months.map((m) => monthName(m.month, true)), datasets: [
            { label: t('Income'), data: months.map((m) => m.income), color: 'income' },
            { label: t('Spending'), data: months.map((m) => m.expense), color: 'expense' }] }) : '',
        t('Nothing recorded in {period}', { period: name }));
}

/** What was spent up to each day of the month, beside the month before. */
async function paceChart(uid: number, shown: Period, before: Period): Promise<Html> {
    const length = Math.max(daysIn(shown.from), daysIn(before.from)), name = monthName(shown.month);
    const running = async ({ from, to }: Period): Promise<(number | null)[]> => {
        const perDay = await dailyExpense(uid, from, to);
        let all = 0;
        return Array.from({ length }, (_, i) => {
            const day = from.slice(0, 8) + String(i + 1).padStart(2, '0');
            return day > to || day > today() ? null : all += perDay.get(day) ?? 0;
        });
    };
    const now = await running(shown), earlier = await running(before), compare = earlier.some((n) => n);
    return chartCard('chart-line', t('Spending pace'), compare ? t('Running total this month compared with {period}', { period: before.name }) : t('Running total this month'),
        [['key--expense', name], ...compare ? [['c-slate', before.name] as [string, string]] : []],
        compare || now.some((n) => n) ? chart('chart-main', t('Chart'), { type: 'line', running: true, labels: Array.from({ length }, (_, i) => String(i + 1)), titles: Array.from({ length }, (_, i) => t('Day {n}', { n: i + 1 })), datasets: [
            { label: name, data: now, color: 'expense', fill: true },
            ...compare ? [{ label: before.name, data: earlier, color: paletteHex('slate'), dashed: true }] : []] }) : '',
        t('No spending in {period}', { period: shown.name }));
}

async function calendar(uid: number, { year, month }: Period): Promise<Html> {
    const days = await monthHeatmap(uid, year, month);
    return html`<div class="card">
        ${cardHead(t('Spending calendar'), { sign: 'calendar-heart', about: days.free === null ? '' : tn(days.free, '{n} no-spend day so far', '{n} no-spend days so far') })}
        <div class="card__body stack">
            ${heatmap(days)}
            <div class="heatmap-legend">${t('Less')} <i></i><i></i><i></i><i></i><i></i> ${t('More')}</div>
        </div>
    </div>`;
}

const sources = (all: Slice[]): Html => html`<div class="card">
        ${cardHead(t('Income sources'), { sign: 'coin' })}
        <div class="card__body stack">${!all.length && emptyState('coin', t('No income recorded'))}${all.map((c) => html`
            <div class="stack-sm c-${paletteKey(c.color)}" data-key="c${c.category_id ?? 0}">
                <div class="row-between text-sm"><span class="row-sm"><span class="dot"></span>${dn(c.name)}</span><span class="fw-700">${moneyShort(c.total)}</span></div>
                ${progressBar(c.share, 'color')}
            </div>`)}
        </div>
    </div>`;

function byCategory(shown: Period, before: Period, all: Slice[], old: Map<string, number>, now: Totals, then: Totals): Html {
    return html`<div class="card">
        ${cardHead(t('Spending by category'), { sign: 'category', about: t('Compared with {period}', { period: before.name }) })}
        <div class="card__body--flush">${!all.length ? emptyState('chart-pie', t('No spending in {period}', { period: shown.name })) : html`
            <div class="table-wrap">
                <table class="table">
                    <thead><tr><th>${t('Category')}</th><th class="num">${t('Amount')}</th><th class="num hide-sm">${t('Share')}</th><th class="num">${t('vs {period}', { period: before.name })}</th></tr></thead>
                    <tbody>${all.map((c) => html`
                        <tr data-key="c${c.category_id ?? 0}">
                            <td><div class="row">${iconTile(c.icon, c.color, 'sm')}<div><strong>${dn(c.name)}</strong><div class="text-xs text-3">${tn(c.count, '{n} transaction', '{n} transactions')}</div></div></div></td>
                            <td class="num fw-700">${money(c.total)}</td>
                            <td class="num hide-sm" style="min-width:7.5rem"><div class="c-${paletteKey(c.color)}">${progressBar(c.share, 'color')}</div><span class="text-xs text-3">${pct(c.share, 1)}</span></td>
                            <td class="num">${trend(c.total, old.get(c.name) ?? 0, false)}</td>
                        </tr>`)}
                    </tbody>
                    <tfoot><tr><td>${t('Total')}</td><td class="num">${money(now.expense)}</td><td class="num hide-sm">100%</td><td class="num">${trend(now.expense, then.expense, false)}</td></tr></tfoot>
                </table>
            </div>`}
        </div>
    </div>`;
}

/** A ring of at most nine parts: thirty slivers would be pebbles. The table beside it names them all. */
function shares(all: Slice[]): Html {
    const own = all.length > 9 ? 8 : 9, rest = sum(all.slice(own).map((c) => c.total));
    const parts = [...all.slice(0, own).map((c) => ({ name: dn(c.name), total: c.total, color: paletteHex(c.color) })), ...rest > 0 ? [{ name: t('Everything else'), total: rest, color: 'rest' }] : []];
    return html`<div class="card">
            ${cardHead(t('Share'), { sign: 'chart-pie' })}
            <div class="card__body"><div class="donut-wrap chart-box--sm">${chart('chart-cats', t('Spending share by category'), {
    type: 'doughnut', labels: parts.map((p) => p.name), data: parts.map((p) => p.total), colors: parts.map((p) => p.color) })}
                <div class="donut-center"><div><strong>${all.length}</strong><small>${t(all.length === 1 ? 'category' : 'categories')}</small></div></div></div></div>
        </div>`;
}

/** The largest expenses. beside: how many of them stand there while the categories are next to them; the others only where the card is alone. */
const biggest = (all: Row[], beside: number): Html => html`<div class="card">
            ${cardHead(t('Biggest expenses'), { sign: 'receipt' })}
            <div class="card__body--flush">${!all.length && emptyState('receipt', t('Nothing yet'))}
                <div class="list">${all.map((r, i) => html`
                    <a class="list-row${i >= beside && ' only-alone'}" href="${entryUrl(r as Movement)}">
                        ${iconTile(r.icon, r.color, 'sm')}
                        <div class="list-row__main"><span class="list-row__title">${dn(r.title)}</span><span class="list-row__meta">${fmtDate(r.date)}<span class="sep"></span>${dn(r.account)}</span></div>
                        ${amount(r.amount, 'expense')}
                    </a>`)}
                </div>
            </div>
        </div>`;
