/** Money health: a score with tips, a savings simulator, and how long the money would last. */
import { requireLogin } from '../auth.ts';
import { html, type Html } from '../html.ts';
import { t, th } from '../i18n.ts';
import { netWorth } from '../finance.ts';
import { financialHealth, WEEK, type Health, type HealthPart } from '../insights.ts';
import { appPage } from '../layout.ts';
import { digits, money, moneyAbout, round } from '../money.ts';
import { badge, cardHead, emptyState, field, figure, icon, moneyInput, progressBar } from '../ui.ts';
import { gauge, monthBlocks } from '../visuals.ts';

export async function moneyHealth(): Promise<Html> {
    const { id: uid } = await requireLogin(), health = await financialHealth(uid), { score, average } = health, { accounts, savings } = await netWorth(uid);

    return appPage({ title: t('Money health'), active: 'health', subtitle: t('A quick check-up of your finances, with tips to improve'), scripts: ['js/simulator.js'] }, html`
<section class="card health-top">
    <div class="hero-grid health-hero">
        ${gauge(score)}
        <div class="stack-sm">
            <span class="health-badge">${badge(health.grade, health.tone, 'heart-rate-monitor')}</span>
            <h2 style="font-size:1.5rem;font-weight:800;letter-spacing:-0.03em">${t(score === null ? 'Your score starts with a week of notes.' : score >= 80 ? 'Your finances are in great shape.'
        : score >= 60 ? 'You are doing well, with room to grow.' : score >= 40 ? 'A fair start. A few habits will lift this.' : "Let's get things back on track.")}</h2>
            ${score === null ? firstSteps(health) : html`<p class="text-2">${t('The score combines how much you save, how well you keep to budgets, how long your savings would last, and how much you owe. It updates every time you record something.')}${health.early && ' ' + t('So far it rests on {n} days of notes, so it can still change a lot.', { n: health.early })}</p>`}
        </div>
    </div>
</section>

<div class="grid grid-2">${health.parts.map(partCard)}</div>

<div class="grid grid-main">
    ${simulator(Math.max(100_000, round(Math.max(0, average.income - average.expense) / 2, -4)))}
    ${cushionCard(health, Math.max(0, accounts + savings))}
</div>`);
}

/** What a score still needs, each with a coin as soon as it is there. */
function firstSteps({ has }: Health): Html {
    const write = (type: string, name: string): Html => html`<button type="button" class="btn btn-soft btn-sm" data-open="tx-modal" data-title="${t('New transaction')}" data-fill="${JSON.stringify({ type })}" aria-label="${name}">${icon('plus')} ${t('Add')}</button>`;
    const step = (done: boolean, name: string, rest: Html): Html => html`<li class="${done && 'is-done'}"><span class="health-steps__coin">${done && icon('check')}</span><strong>${name}</strong>${rest}</li>`;
    return html`<p class="text-2">${t('It is worked out from what you write down, so there is nothing to judge yet. It still needs:')}</p>
            <ul class="health-steps">
                ${step(has.income, t('Some income'), has.income ? html`` : write('income', t('Add income')))}
                ${step(has.spending, t('Some spending'), has.spending ? html`` : write('expense', t('Add spending')))}
                ${step(has.days >= WEEK, t('A week of notes'), html`<span class="health-steps__week"><span aria-hidden="true">${Array.from({ length: WEEK }, (_, i) => html`<i class="${i < has.days && 'is-over'}"></i>`)}</span>${t('{n} of {total} days', { n: has.days, total: WEEK })}</span>`)}
            </ul>`;
}

function partCard(p: HealthPart): Html {
    const [state, tone] = p.points === null ? ['none', 'neutral'] : p.pct >= 75 ? ['ok', 'income'] : p.pct >= 40 ? ['warning', 'warning'] : ['over', 'expense'];
    return html`
    <div class="card card__body stack">
        <div class="row">
            <span class="icon-tile icon-tile--md is-${tone}">${icon(p.icon)}</span>
            <div class="grow">
                <strong style="display:block">${p.label}</strong>
                <span class="text-sm text-2">${p.value}</span>
            </div>
            ${p.points === null ? badge(t('Not counted yet')) : html`<span class="fw-800 text-lg">${round(p.points)}<span class="text-3 text-sm">/${p.max}</span></span>`}
        </div>
        ${progressBar(p.pct, state)}
        <p class="text-sm text-2">${icon('bulb')} ${p.tip}</p>
    </div>`;
}

/** What a monthly habit grows into. The sums are done in the page: src/page/simulator.ts. */
const simulator = (monthly: number): Html => html`<div class="card card--warm">
        ${cardHead(t('Savings simulator'), { sign: 'calculator', about: t('See what a monthly habit grows into') })}
        <div class="card__body"><div class="sim">
            <div class="grid grid-4" data-sim>
                ${field('sim-start', t('Starting amount'), moneyInput('sim_start', 0, html`id="sim-start"`))}
                ${field('sim-monthly', t('Each month'), moneyInput('sim_monthly', monthly, html`id="sim-monthly"`))}
                ${field('sim-years', t('Years'), html`<input class="input" type="number" id="sim-years" min="1" max="40" value="3">`)}
                ${field('sim-rate', html`${t('Return per year')} <small>(%)</small>`, html`<input class="input" type="number" id="sim-rate" min="0" max="30" step="0.5" value="5">`)}
            </div>
            <div class="grid grid-3">
                <div class="card stat"><span class="stat__label">${t('You put in')}</span><span class="stat__value" data-sim-in>-</span></div>
                <div class="card stat"><span class="stat__label">${t('Growth')}</span><span class="stat__value text-income" data-sim-growth>-</span></div>
                <div class="card stat card-hero"><span class="stat__label">${t('Total at the end')}</span><span class="stat__value" data-sim-total>-</span></div>
            </div>
            <p class="hint">${t('Illustration only. Returns are compounded monthly and are not guaranteed (e.g. deposito about 3-5%, reksa dana pasar uang about 4-6% a year).')}</p>
        </div></div>
    </div>`;

const cushionCard = ({ average, cushion }: Health, atHand: number): Html => html`<div class="card card--fill">
        ${cardHead(t('Emergency fund'), { sign: 'shield-check' })}
        <div class="card__body stack">${cushion === null ? emptyState('shield-check', t('Not known yet'), t('After a week of notes you see here how long your money would last.')) : html`
            <div>
                <span class="text-xs text-3 fw-600">${t('Recommended (6 months of spending)')}</span>
                ${figure(moneyAbout(average.expense * 6), '', 'div')}
            </div>
            ${monthBlocks(cushion)}
            <div class="row-between text-sm"><span class="text-2">${t('You have {amount}', { amount: money(atHand) })}</span><span class="fw-700">${t('{n} months', { n: digits(cushion, 1) })}</span></div>
            <p class="text-sm text-2">${th('Average spending is about {expense} a month and income about {income}.', { expense: html`<strong>${moneyAbout(average.expense)}</strong>`, income: html`<strong>${moneyAbout(average.income)}</strong>` })}</p>`}
        </div>
    </div>`;
