/**
 * What the figures say: the money health score, how the month will probably end, observations about it, and the calendar of
 * spending. Nothing here writes anything, and every figure comes from finance.ts.
 */
import { accountCurrencies } from './currency.ts';
import { row, rows, scalar, type Row } from './db.ts';
import { budgetStatus, categoryBreakdown, dailyExpense, debtsWithBalance, debtTotals, ledgerSql, monthlySeries, netWorth, periodTotals, sum } from './finance.ts';
import { each, html, type Html } from './html.ts';
import { dayNameShort, dn, fmtDate, t, th, tn } from './i18n.ts';
import { digits, money, moneyShort, NBSP, pct, round } from './money.ts';
import { addDays, addMonths, dayOf, daysBetween, daysIn, monthBounds, shiftMonth, today, weekday, ym, yearMonth } from './time.ts';

// ---------------------------------------------------------------------------
// Money health
// ---------------------------------------------------------------------------
/** What comes in and goes out in an average month, over the last months (this one counts as far as it has come). */
export async function monthlyAverages(uid: number, months = 3): Promise<{ income: number; expense: number; allIncome: number; allExpense: number }> {
    const series = await monthlySeries(uid, months, ...yearMonth());
    const allIncome = sum(series.map((m) => m.income)), allExpense = sum(series.map((m) => m.expense));
    const length = Math.max(1, months - 1 + dayOf() / daysIn());
    return { income: allIncome / length, expense: allExpense / length, allIncome, allExpense };
}

export interface HealthPart { label: string; icon: string; max: number; points: number; pct: number; value: string; tip: string }
export interface Health { score: number; grade: string; tone: string; parts: HealthPart[]; average: { income: number; expense: number }; cushion: number }

/**
 * A score of 0 to 100 from four parts, each with a short explanation and a tip:
 *   saving (30)    how much of the income was kept over the last 3 months (20 % or more: full marks)
 *   budget (25)    the budgets of this month that are still within their limit
 *   cushion (25)   months of spending that accounts and savings would cover (6 or more: full marks)
 *   debt (20)      what is owed compared with a month's income, minus what is overdue
 */
export async function financialHealth(uid: number): Promise<Health> {
    const average = await monthlyAverages(uid), worth = await netWorth(uid), debts = await debtTotals(uid), budgets = await budgetStatus(uid, ...yearMonth());
    const within = (points: number, max: number): number => Math.max(0, Math.min(max, points));

    const rate = average.allIncome > 0 ? (average.allIncome - average.allExpense) / average.allIncome * 100 : null;
    const saving = {
        label: t('Saving rate'), icon: 'pig-money', max: 30, points: rate === null ? 0 : within(rate / 20 * 30, 30),
        value: rate === null ? t('No income recorded yet') : t('{pct} of income kept (3 months)', { pct: pct(rate) }),
        tip: t(rate === null ? 'Record your income so Finlora can work out how much you keep.'
            : rate >= 20 ? 'Great, you keep at least a fifth of what you earn.'
                : rate > 0 ? 'Try to keep 20% of your income. Trimming one category goes a long way.'
                    : 'You spent more than you earned lately. Start with your biggest category.'),
    };

    const [ok, careful, over] = ['ok', 'warning', 'over'].map((state) => budgets.filter((b) => b.state === state).length);
    const budget = {
        label: t('Budget discipline'), icon: 'chart-donut', max: 25,
        ...!budgets.length ? { points: 10, value: t('No budgets this month'), tip: t('Set a budget for your top 3 spending categories.') } : {
            points: 25 * (ok + 0.5 * careful) / budgets.length, value: t('{ok} of {total} budgets on track', { ok, total: budgets.length }),
            tip: over > 0 ? tn(over, '{n} budget is over the limit. Slow down there for the rest of the month.', '{n} budgets are over the limit. Slow down there for the rest of the month.')
                : t(careful > 0 ? 'Some budgets are close to their limit. Keep an eye on them.' : 'Every budget is within its limit. Nice work.'),
        },
    };

    const atHand = Math.max(0, worth.accounts + worth.savings), months = average.expense > 0 ? atHand / average.expense : atHand > 0 ? 6 : 0;
    const cushion = {
        label: t('Emergency cushion'), icon: 'shield-check', max: 25, points: within(months / 6 * 25, 25), value: t('{n} months of spending covered', { n: digits(months, 1) }),
        tip: t(months >= 6 ? 'You could cover half a year of spending. Well protected.' : months >= 3 ? 'Good start. Keep building towards 6 months.' : 'Aim for at least 3 months of spending set aside.'),
    };

    const load = average.income > 0 ? debts.debt / average.income : debts.debt > 0 ? 3 : 0;
    const debt = {
        label: t('Debt load'), icon: 'file-invoice', max: 20, points: Math.max(0, 20 - load / 3 * 20 - 5 * debts.overdue),
        value: debts.debt > 0 ? t('{amount} still owed', { amount: money(debts.debt) }) : t('No debts'),
        tip: t(debts.overdue > 0 ? 'You have overdue items. Settle or reschedule them first.' : debts.debt > 0 ? 'Keep paying it down steadily.' : 'Debt-free. Keep it that way.'),
    };

    const parts = [saving, budget, cushion, debt].map((p) => ({ ...p, pct: p.points / p.max * 100 })), score = round(sum(parts.map((p) => p.points)));
    const [grade, tone] = score >= 80 ? ['Excellent', 'green'] : score >= 60 ? ['Good', 'lime'] : score >= 40 ? ['Fair', 'amber'] : ['Needs attention', 'rose'];
    return { score, grade: t(grade), tone, parts, average, cushion: months };
}

// ---------------------------------------------------------------------------
// How the month will end
// ---------------------------------------------------------------------------
export interface Outlook {
    /** The balance today, the estimate for the last day, that day, and the days left after today. */
    now: number; end: number; to: string; days: number;
    /** planned: written down already for the coming days. usual: what normally still comes on top of that. */
    income: { planned: number; usual: number }; spending: { planned: number; usual: number };
    /** Planned moves into savings (minus: out of them), and other planned changes (debts). */
    savings: number; other: number;
    /** What has to be paid back by then, overdue debts included. */
    debts: number;
    /** What others should have paid by then: not counted, it may not arrive. */
    owed: number;
    /**
     * Where "usual" comes from. months: the average of the same days in the last three months (as many as there are). days: this
     * month's average day without its largest expense, while there is no earlier month. null: under a week of notes.
     */
    basis: 'months' | 'days' | null; months: number;
    /** Everything spent this month once it is over. */
    spent: number;
}

/** Today's total balance and what is still to come until the last day of the month, all in rupiah. */
export async function monthOutlook(uid: number): Promise<Outlook> {
    const now = today(), day = dayOf(), [year, month] = yearMonth(), [from, to] = monthBounds(year, month), days = daysIn() - day;
    const so = await periodTotals(uid, from, now);

    // Written down already for the coming days (a transfer is on both sides, so it adds up to nothing)
    const [ledger, params] = await ledgerSql(uid), plan = { income: 0, expense: 0, savings: 0, other: 0 };
    for (const r of await rows(`SELECT l.kind, SUM(${(await accountCurrencies(uid)).size ? 'l.rp' : 'l.delta'}) AS total FROM (${ledger}) l
              WHERE l.date > ? AND l.date <= ? AND l.src <> 'transfer' GROUP BY l.kind`, [...params, now, to])) {
        plan[r.kind === 'income' || r.kind === 'expense' ? r.kind as 'income' | 'expense' : r.kind.startsWith('savings') ? 'savings' : 'other'] += r.total;
    }

    // What usually still happens in these days: the same days of the last three months in which Finlora was used
    const first: string | null = await scalar("SELECT MIN(date) FROM transactions WHERE user_id = ? AND type IN ('income', 'expense')", [uid]);
    const past = new Map((await rows(`SELECT TO_CHAR(date, 'YYYY-MM') AS ym, SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END) AS income,
                     SUM(CASE WHEN type = 'income' AND EXTRACT(DAY FROM date) > ? THEN amount ELSE 0 END) AS income_rest,
                     SUM(CASE WHEN type = 'expense' AND EXTRACT(DAY FROM date) > ? THEN amount ELSE 0 END) AS expense_rest
                FROM transactions WHERE user_id = ? AND type IN ('income', 'expense') AND date >= ? AND date < ?
               GROUP BY TO_CHAR(date, 'YYYY-MM')`, [day, day, uid, monthBounds(...shiftMonth(year, month, -3))[0], from])).map((r) => [r.ym, r]));
    const like: Row[] = [];   // the months that are like this one
    for (let i = 1; i <= 3 && first && days > 0; i++) {
        const [y, m] = shiftMonth(year, month, -i);
        if (day >= daysIn(ym(y, m) + '-01') || first > `${ym(y, m)}-${String(day + 1).padStart(2, '0')}`) continue;   // it had no such days, or Finlora wasn't used yet
        like.push(past.get(ym(y, m)) ?? { income: 0, income_rest: 0, expense_rest: 0 });
    }
    const average = (what: string): number => sum(like.map((m) => m[what])) / like.length;
    let basis: Outlook['basis'] = null, usualIn = 0, usualOut = 0;
    if (like.length) {
        basis = 'months';
        usualOut = average('expense_rest');
        usualIn = Math.min(average('income_rest'), Math.max(0, average('income') - so.income));   // money that already came in earlier this month doesn't come a second time
    } else if (first) {
        const noted = daysBetween(first > from ? first : from, now) + 1;
        if (noted >= 7) {
            basis = 'days';
            const largest: number = await scalar("SELECT MAX(amount) FROM transactions WHERE user_id = ? AND type = 'expense' AND date BETWEEN ? AND ?", [uid, from, now]) ?? 0;
            usualOut = (so.expense - largest) / noted * days;
        }
    }
    // Planned entries are part of the usual: only what goes beyond them is added, rounded because it is a guess
    const guess = (n: number): number => Math.max(0, round(n, n >= 1_000_000 ? -4 : -3));
    const income = { planned: plan.income, usual: guess(usualIn - plan.income) }, spending = { planned: -plan.expense, usual: guess(usualOut + plan.expense) };

    const due = (await debtsWithBalance(uid, { status: 'active' })).filter((d) => d.due_date && d.due_date <= to);
    const debts = sum(due.filter((d) => d.type === 'debt').map((d) => d.remaining)), owed = sum(due.filter((d) => d.type === 'receivable').map((d) => d.remaining));
    const { money: balance } = await netWorth(uid);
    return {
        now: balance, to, days, income, spending, savings: -plan.savings, other: plan.other, debts, owed, basis, months: like.length,
        spent: so.expense + spending.planned + spending.usual,
        end: balance + income.planned + income.usual - spending.planned - spending.usual + plan.savings + plan.other - debts,
    };
}

// ---------------------------------------------------------------------------
// Observations
// ---------------------------------------------------------------------------
export interface Insight { icon: string; tone: 'income' | 'expense' | 'warning' | 'neutral'; text: Html }

/** Observations about this month, in plain language. */
export async function spendingInsights(uid: number): Promise<Insight[]> {
    const found: Insight[] = [], add = (icon: string, tone: Insight['tone'], text: Html): void => { found.push({ icon, tone, text }); };
    const strong = (text: string): Html => html`<strong>${text}</strong>`;
    const now = today(), [from] = monthBounds(...yearMonth());
    const sameDay = addMonths(now, -1), [lastFrom] = monthBounds(...yearMonth(sameDay));   // last month, up to the same day
    const so = await periodTotals(uid, from, now), before = await periodTotals(uid, lastFrom, sameDay);

    if (before.expense > 0 && so.expense > 0) {
        const change = (so.expense - before.expense) / before.expense * 100, more = change > 0;
        if (Math.abs(change) >= 5) {
            add(more ? 'arrow-up-right' : 'arrow-down-right', more ? 'expense' : 'income',
                th(more ? 'You have spent {pct} more than by this day last month.' : 'You have spent {pct} less than by this day last month.', { pct: strong(pct(Math.abs(change))) }));
        }
    }

    // The category that grew the most compared with the same days last month, and the biggest one
    const cats = await categoryBreakdown(uid, 'expense', from, now), catsBefore = new Map((await categoryBreakdown(uid, 'expense', lastFrom, sameDay)).map((c) => [c.name, c.total]));
    const grown = cats.map((c) => ({ name: c.name, by: c.total - (catsBefore.get(c.name) ?? 0) })).reduce((x, y) => y.by > x.by ? y : x, { name: '', by: 0 });
    if (grown.by > 50_000 && catsBefore.size) {
        add('alert-triangle', 'warning', th('{category} is up by {amount} compared with the same days last month.', { category: strong(dn(grown.name)), amount: moneyShort(grown.by) }));
    }
    if (cats.length) {
        add(cats[0].icon, 'neutral', th("Your biggest category is {category}, {pct} of this month's spending.", { category: strong(dn(cats[0].name)), pct: pct(cats[0].share) }));
    }

    const largest = await row(`SELECT t.amount, COALESCE(NULLIF(t.description, ''), c.name, 'Uncategorized') AS title, t.date
              FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
             WHERE t.user_id = ? AND t.type = 'expense' AND t.date BETWEEN ? AND ? ORDER BY t.amount DESC LIMIT 1`, [uid, from, now]);
    if (largest) {
        add('receipt', 'neutral', th('Largest expense so far: {title} ({amount}, {date}).', { title: strong(dn(largest.title)), amount: money(largest.amount), date: fmtDate(largest.date) }));
    }

    const weekdays = await row(`SELECT CAST(EXTRACT(DOW FROM date) AS INTEGER) AS day, SUM(amount) AS total FROM transactions
             WHERE user_id = ? AND type = 'expense' AND date BETWEEN ? AND ? GROUP BY EXTRACT(DOW FROM date) ORDER BY total DESC LIMIT 1`, [uid, addDays(now, -90), now]);
    if (weekdays) {
        const names = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
        add('calendar-stats', 'neutral', th('You tend to spend the most on {day} (last 90 days).', { day: strong(t(names[weekdays.day])) }));
    }

    if (so.income > 0 && so.net > 0) {
        add('sparkles', 'income', th('So far you kept {amount} this month. Consider moving part of it to a savings goal.', { amount: strong(moneyShort(so.net)) }));
    }
    if (!found.length) add('notes', 'neutral', html`${t('Record a few transactions this month and Finlora will start spotting patterns for you.')}`);
    return found;
}

// ---------------------------------------------------------------------------
// The calendar of spending
// ---------------------------------------------------------------------------
export interface Heatmap { days: { date: string; amount: number; level: number }[]; total: number; free: number }

/** What was spent on each day of a month, and how dark its square is (0 to 4, compared with the biggest day). free: days without spending, up to today. */
export async function monthHeatmap(uid: number, year: number, month: number): Promise<Heatmap> {
    const [from, to] = monthBounds(year, month), spent = await dailyExpense(uid, from, to < today() ? to : today()), most = Math.max(0, ...spent.values());
    const days = Array.from({ length: daysIn(from) }, (_, i) => {
        const date = addDays(from, i), amount = spent.get(date) ?? 0;
        return { date, amount, level: amount > 0 ? Math.min(4, Math.max(1, Math.ceil(amount / most * 4))) : 0 };
    });
    return { days, total: sum(spent.values()), free: days.filter((d) => d.amount <= 0 && d.date <= today()).length };
}

export const heatmap = ({ days }: Heatmap): Html => html`<div class="heatmap">${Array.from({ length: 7 }, (_, i) =>
    html`<span class="heatmap__dow">${dayNameShort(addDays('2024-01-01', i))}</span>`)}${/* (that was a Monday) */
    Array.from({ length: (weekday(days[0].date) + 6) % 7 }, () => html`<span class="heatmap__day is-empty"></span>`)}${each(days, ({ date, amount, level }) =>
    html`<span class="heatmap__day${date === today() && ' is-today'}" data-l="${level}" title="${fmtDate(date)}: ${amount > 0 ? money(amount) : t('no spending')}">${dayOf(date)}${amount > 0
        && html`<span>${moneyShort(amount).replace('Rp', '').replaceAll(NBSP, '').replace(/^(\d{3}),\d/, '$1')}</span>`/* "250jt", not "250,2jt": the squares are small */}</span>`)}</div>`;
