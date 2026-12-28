/**
 * The front page. A visitor finds "Get started" and "Sign in" there, somebody who is signed in "Open dashboard". Every figure on
 * it is an example: it never reads anybody's money.
 *
 * How it looks: assets/css/landing.css. What moves: src/page/landing.ts, and the coin src/page/coin.ts. Without scripts, or with
 * "reduce motion", everything stands there finished.
 */
import { onPhone, phoneSteps, visitorDevice, windowsApp, windowsAppSteps } from '../apps.ts';
import { currentUser, type User } from '../auth.ts';
import { SHORT_LINK } from '../config.ts';
import { cut } from '../ctx.ts';
import { CURRENCIES } from '../currency.ts';
import { sum } from '../finance.ts';
import { each, html, type Html } from '../html.ts';
import { lang, langSwitch, t, th } from '../i18n.ts';
import { brand, head, overlays, script } from '../layout.ts';
import { money } from '../money.ts';
import { today } from '../time.ts';
import { icon } from '../ui.ts';
import { flowDiagram, sparkLine, type Flow } from '../visuals.ts';
import { asset, nonce } from '../web.ts';

/** A heading: a word with a hyphen in it ("lama-lama") never breaks there. */
const heading = (text: string): Html => html`${text.split(/(\S+-\S+)/).map((part, i) => i % 2 ? html`<span class="nowrap">${part}</span>` : part)}`;
const sectionHead = (id: string, title: string, about: string): Html => html`<div class="lp-head" data-reveal>
                <h2 id="${id}">${heading(title)}</h2>
                <p>${about}</p>
            </div>`;
const coin = (more = html` loading="lazy"`): Html => html`<img src="${asset('images/landing/coin.webp')}" width="320" height="320" alt=""${more}>`;

export async function landing(): Promise<Html> {
    const user = await currentUser();
    return html`${head({ title: t('Personal finance, made clear'), styles: ['css/landing.css'] })}
<body class="lp-body">
<script nonce="${nonce()}">
    document.documentElement.classList.add('lp-js');
    document.addEventListener('DOMContentLoaded', () => { if (!window.FinloraLanding) document.documentElement.classList.remove('lp-js'); });   // landing.ts did not arrive: the page stands there finished
</script>
<a class="lp-skip btn btn-primary btn-sm" href="#main">${t('Skip to content')}</a>

${topBar(!!user)}

<main id="main" tabindex="-1">
    ${hero(user)}
    ${oneMonth()}
    ${fourWays()}
    ${features()}
    ${simulator()}
    ${threeSteps()}
    ${await asAnApp()}
    ${lastCall(!!user)}
</main>

<footer class="lp-footer">
    <div class="lp-container lp-footer__inner">
        ${brand('#top', 'brand lp-brand')}
        <p>© ${today().slice(0, 4)} Finlora · <a class="lp-footer__link" href="/terms">${t('Terms')}</a> · <a class="lp-footer__link" href="/privacy">${t('Privacy')}</a></p>
    </div>
</footer>

${overlays()}
${['js/app.js', 'js/coin.js', 'js/landing.js'].map(script)}</body>
</html>
`;
}

function topBar(signedIn: boolean): Html {
    const parts = { '#features': ['Features', 'layout-grid'], '#simulator': ['Simulator', 'calculator'], '#how': ['How it works', 'list-numbers'], '#app': ['App', 'device-mobile'] };
    return html`<header class="lp-nav" id="top">
    <div class="lp-nav__pill">
        ${brand('#top', 'brand lp-brand')}
        <nav class="lp-nav__links" aria-label="${t('Page sections')}">${each(parts, ([name], to) => html`
            <a href="${to}">${t(name)}</a>`)}
        </nav>
        <div class="lp-nav__actions">
            ${langSwitch('lp-hide-sm')}
            ${signedIn ? html`<a class="lp-btn lp-btn--sm" href="/dashboard">${t('Open dashboard')}</a>` : html`<a class="btn btn-ghost lp-hide-sm" href="/login">${t('Sign in')}</a>
            <a class="lp-btn lp-btn--sm" href="/signup">${t('Get started')}</a>`}
            <div class="dropdown lp-show-sm">
                <button type="button" class="btn btn-ghost btn-icon" data-dropdown aria-expanded="false" aria-label="${t('Open menu')}">${icon('menu-2')}</button>
                <div class="dropdown__menu">${each(parts, ([name, sign], to) => html`
                    <a class="dropdown__item" href="${to}">${icon(sign)} ${t(name)}</a>`)}
                    ${!signedIn && html`<div class="dropdown__sep"></div><a class="dropdown__item" href="/login">${icon('login-2')} ${t('Sign in')}</a>`}
                    <div class="dropdown__sep"></div>
                    <div class="dropdown__lang"><span>${icon('language')} ${t('Language')}</span>${langSwitch()}</div>
                </div>
            </div>
        </div>
        <i class="lp-nav__line" aria-hidden="true"></i>
    </div>
</header>`;
}

// ---------------------------------------------------------------------------
// The first screen
// ---------------------------------------------------------------------------
/** The headline, word by word; the o of "coin" is a coin. */
function headline(): Html {
    let n = 0;   // the words come up one after the other
    const word = (text: string, look = ''): Html => html`<span class="lp-word${look}" style="--n:${n++}"><b>${text}</b></span>`;
    const words = (text: string): Html => html`${text.trim().split(/\s+/).map((one, i) => html`${i > 0 && ' '}${word(one)}`)}`;
    const sentence = t('Make every {coin} count.'), [before, after] = sentence.split('{coin}'), [c, in_] = t('coin').split('o');
    return html`<h1><span class="sr-only">${sentence.replace('{coin}', t('coin'))}</span><span class="lp-title" aria-hidden="true"><span class="lp-title__line">${words(before)}</span> <span class="lp-title__line"><span class="nowrap">${
        word(c, ' lp-word--a')}<i class="lp-o" data-dock="word">${coin(html` fetchpriority="high"`)}</i>${word(in_, ' lp-word--b')}</span> ${words(after)}</span></span></h1>`;
}

/** Under the headline Finlora uses itself: real pages with sample data (src/page/show.ts). */
function show(): Html {
    const chapters = [
        [t('At a glance'), t('Your balance, and what is left')],
        [t('Write it down'), t('Lunch, saved in seconds')],
        [t('Budgets'), t('How much, and until when')],
        [t('Savings goals'), t('Set aside, closer to Bali')],
        [t('Reports'), t('Where it all went')],
    ];
    const pages = (shape: string): string => asset(`show/${lang()}-${shape}.js`), first = (shape: string): string => asset(`images/landing/app-${lang()}-${shape}.webp`);
    return html`<figure class="lp-show" id="tour" data-show="${asset('js/show.js')}" data-styles="${asset('css/show.css')}" data-wide="${pages('wide')}" data-tall="${pages('tall')}">
                <div class="lp-show__box">
                    <div class="lp-show__frame">
                        <div class="lp-show__bar" aria-hidden="true"><img src="${asset('images/favicon.svg')}" width="16" height="16" alt="">Finlora<span><i></i><i></i><i></i></span></div>
                        <div class="lp-show__screen" role="img" aria-label="${t('Finlora in use, with sample data')}">
                            <picture><source media="(max-width: 45em)" srcset="${first('tall')}" width="780" height="1560"><img src="${first('wide')}" width="1600" height="1000" alt="" fetchpriority="high"></picture>
                        </div>
                    </div>
                </div>
                <figcaption>
                    <ol class="lp-chapters">${chapters.map(([name, about], i) => html`
                        <li><button type="button" data-chapter="${i}"><i aria-hidden="true"><em></em></i><b>${name}</b><span>${about}</span></button></li>`)}
                    </ol>
                    <small>${t('This is Finlora itself, with sample data')}</small>
                </figcaption>
            </figure>`;
}

function hero(user: User | null): Html {
    return html`<section class="lp-hero">
        <div class="lp-sky" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
        <div class="lp-float" aria-hidden="true">
            <div><div class="lp-float__c lp-float__c--worth">
                <span>${t('Net worth')}</span><b class="num">${money(28945500)}</b>
                ${sparkLine([18.2, 19.1, 18.7, 20.4, 21.9, 21.5, 23.8, 24.6, 26.9, 28.9])}
            </div></div>
            <div><div class="lp-float__c lp-float__c--budget">
                <span>${t('Food & drinks')}<b>64%</b></span>
                <i><em></em></i>
            </div></div>
            <div><div class="lp-float__c lp-float__c--goal">
                <div class="ring ring--icon c-teal" style="--p:60">${icon('device-laptop')}</div>
                <div><span>${t('New laptop')}</span><b class="num">${money(6000000)}</b></div>
            </div></div>
            <div><div class="lp-float__c lp-float__c--debt">
                <em>R</em>
                <div><span>${t('Rani owes you')}</span><b class="num">+${money(150000)}</b></div>
            </div></div>
        </div>
        <div class="lp-container lp-hero__copy">
            ${headline()}
            <p>${t('Accounts, budgets, savings goals and debts in one calm place. You write it down, Finlora does the math.')}</p>
            <div class="lp-hero__ctas">
                <a class="lp-btn" href="${user ? '/dashboard' : '/signup'}">${t(user ? 'Open dashboard' : 'Get started')} ${icon('arrow-right')}</a>
                <a class="lp-btn lp-btn--glass" href="#tour" data-tour>${t('See it in action')} ${icon('arrow-down')}</a>${user && html`
                <span class="text-2 lp-hero__who">${th('Signed in as {name}', { name: html`<strong>${user.fullname}</strong>` })}</span>`}
            </div>
        </div>
        <div class="lp-container">
            ${show()}
        </div>
    </section>`;
}

// ---------------------------------------------------------------------------
// One month of money
// ---------------------------------------------------------------------------
function oneMonth(): Html {
    const flows: Flow[] = [
        { name: t('Housing'), amount: 1500000, color: '#8A5CF0' },
        { name: t('Food & drinks'), amount: 1280000, color: '#EC5AA8' },
        { name: t('Bills'), amount: 735000, color: '#F0B90B' },
        { name: t('Transport'), amount: 410000, color: '#2D8CF0' },
        { name: t('Shopping'), amount: 310000, color: '#A4469B' },
        { name: t('You keep'), amount: 3265000, color: '#17BF86' },
    ];
    return html`<section class="lp-section" aria-labelledby="flow-title">
        <div class="lp-container">
            ${sectionHead('flow-title', t('Follow your money for a month'), t('One income, six ways to go. The last one is what you keep.'))}
            <figure class="lp-flow" data-reveal data-draw>
                <figcaption class="lp-flow__head">
                    <span><strong>${t('One month of money')}</strong><small>${t('Sample data')}</small></span>
                    <span class="lp-flow__in"><small>${t('Income')}</small><strong class="num">${money(sum(flows.map((f) => f.amount)))}</strong></span>
                </figcaption>
                ${flowDiagram(flows)}
                <i class="lp-dock lp-dock--in" data-dock="in" aria-hidden="true"></i><i class="lp-dock lp-dock--keep" data-dock="keep" aria-hidden="true"></i>
            </figure>
        </div>
    </section>`;
}

// ---------------------------------------------------------------------------
// Four ways to write something down: beside each, what a phone shows
// ---------------------------------------------------------------------------
/** An entry in a list on the phone (and on the laptop behind it). */
const listed = (sign: string, color: string, name: string, about: string | Html, amount: string, look = ''): Html =>
    html`<div class="ph-row${look}"><i class="ti ti-${sign} c-${color}"></i><span>${name}<small>${about}</small></span><b class="num">${amount}</b></div>`;
const lunch = (): Html => listed('tools-kitchen-2', 'pink', t('Lunch'), 'GoPay', '-' + money(35000), ' is-new');
const older = (): Html => html`${listed('coffee', 'pink', t('Iced coffee'), 'GoPay', '-' + money(18000))}${
    listed('basket', 'lime', t('Groceries'), 'BCA', '-' + money(142500))}${listed('cash', 'green', t('Part-time work'), 'BCA', '+' + money(1250000), ' is-in')}`;
const total = (): Html => html`<div class="ph-total"><small>${t('Total balance')}</small><b class="num">${money(18465000)}</b></div>`;

const phoneScreens = (): Html[] => [
    html`<div class="ph-form"><h4>${t('New transaction')}</h4>
        <div class="ph-seg"><b>${t('Expense')}</b><span>${t('Income')}</span><span>${t('Transfer')}</span></div>
        <small>${t('Amount')}</small><div class="ph-amount">Rp <b data-type>35.000</b></div>
        <div class="ph-chips"><i>+10 rb</i><i>+25 rb</i><i>+50 rb</i></div>
        <small>${t('Account')}</small><div class="ph-field" data-fill><span>GoPay</span></div>
        <small>${t('Category')}</small><div class="ph-field" data-fill><span>${t('Food & drinks')}</span></div>
        <div class="ph-save" data-press>${icon('check')} ${t('Save')}</div></div>
        <div class="ph-toast" data-toast>${icon('circle-check')} ${t('Expense of {amount} saved.', { amount: money(35000) })}</div>`,
    html`<div class="ph-chat"><h4>${icon('sparkles')} ${t('Your AI')}</h4>
        <p class="ph-me" data-show>${t('Lunch 35k, paid with GoPay')}</p>
        <p class="ph-ai ph-dots" data-dots><i></i><i></i><i></i></p>
        <p class="ph-ai" data-show>${t('Done. It is in Food & drinks.')}</p>
        <div data-show>${lunch()}</div>
        <div class="ph-ask">${t('Write a message')}${icon('arrow-up')}</div></div>`,
    html`<div class="ph-list"><div class="ph-net" data-net><span>${icon('wifi-off')} ${t('No connection')}</span><span>${icon('wifi')} ${t('Connected again')}</span></div>
        <h4>${t('Recent activity')}</h4>
        ${listed('parking', 'blue', t('Parking'), html`<em>${icon('clock')} ${t('Waiting on this device')}</em><em>${icon('check')} ${t('Saved')}</em>`, '-' + money(5000), ' is-new is-waiting')}${lunch()}${older()}</div>`,
    html`<div class="ph-list">${total()}<h4>${t('Recent activity')}</h4>${lunch()}${older()}</div>`,
];

function fourWays(): Html {
    const ways = [
        ['keyboard', t('Type it in seconds'), t('One button on every page, one-tap amounts, and the N key when you are on a laptop.')],
        ['sparkles', t('Or just tell your AI'), t('Connect Claude once. After that one sentence is enough, and the entry is in Finlora.')],
        ['wifi-off', t('No signal? No problem'), t('What you type stays on your device and is saved by itself once you are connected again.')],
        ['devices', t('There on every screen'), t('Save it on your phone and it appears on your laptop, without a refresh.')],
    ];
    const phones = phoneScreens().map((screen, i) =>
        html`<div class="ph" data-screen="${i}"><div class="ph-bar"><span>12.30</span><span>${icon('antenna-bars-5')}${icon('wifi')}${icon('battery-3')}</span></div>${screen}</div>`);
    return html`<section class="lp-section lp-ways" aria-labelledby="ways-title">
        <div class="lp-container">
            ${sectionHead('ways-title', t('Write it down, your way'), t('It takes seconds, wherever you are.'))}
            <div class="lp-ways__in">
                <ol class="lp-ways__steps">${ways.map(([sign, name, about], i) => html`
                    <li data-way-step="${i}"${i === 0 && html` class="is-on"`}>
                        <div>${icon(sign)}<h3>${heading(name)}</h3><p>${about}</p></div>
                        <div class="lp-ways__own lp-ways__own--${i}" aria-hidden="true"><div class="lp-phone">${phones[i]}</div></div>
                    </li>`)}
                </ol>
                <div class="lp-ways__stage" data-stage="0" aria-hidden="true">
                    <div class="lp-ways__light"><i></i><i></i><i></i><i></i></div>
                    <div class="lp-laptop">
                        <div class="lp-laptop__screen">
                            <div class="lp-laptop__side"><img src="${asset('images/favicon.svg')}" width="20" height="20" alt="" loading="lazy"><i></i><i></i><i></i><i></i></div>
                            <div class="lp-laptop__page">${total()}<h4>${t('Recent activity')}</h4>${lunch()}${older()}</div>
                        </div>
                        <div class="lp-laptop__foot"></div>
                    </div>
                    <div class="lp-phone lp-phone--stage">${phones}</div>
                    <i class="lp-dock lp-dock--phone" data-dock="phone"></i>
                </div>
            </div>
        </div>
    </section>`;
}

// ---------------------------------------------------------------------------
// What there is in it
// ---------------------------------------------------------------------------
/** Every kind of money Finlora knows, in two rows that pass by. HYPE isn't one of them: it is only for its owner's balance (hyperliquid.ts). */
function currencies(): Html {
    const signs: Record<string, string> = {
        IDR: 'Rp', USD: '$', SGD: 'S$', MYR: 'RM', EUR: '€', GBP: '£', JPY: '¥', CNY: '元', KRW: '₩', TWD: 'NT', HKD: 'H$', THB: '฿', PHP: '₱',
        VND: '₫', INR: '₹', SAR: 'SR', AED: 'Dh', AUD: 'A$', NZD: 'N$', CAD: 'C$', CHF: 'Fr', BTC: '₿', ETH: 'Ξ',
    };
    const colors = ['green', 'blue', 'pink', 'violet', 'amber', 'teal'], all = Object.keys(CURRENCIES).filter((code) => code !== 'HYPE');
    return html`<div class="lp-strip" aria-hidden="true">${[all.slice(0, 18), all.slice(18)].map((codes) => {
        const row = html`<div>${codes.map((code, i) => html`<span class="lp-cur"><i class="c-${colors[i % 6]}">${signs[code] ?? cut(code, 1)}</i><b>${code}</b>${t(CURRENCIES[code].label)}</span>`)}</div>`;
        return html`<div class="lp-strip__row">${row}${row}</div>`;
    })}</div>`;
}

function features(): Html {
    const tile = (name: string, title: string, about: string, picture: Html, pictureFirst = false): Html => {
        const text = html`<div class="lp-tile__text"><h3>${title}</h3><p>${about}</p></div>`;
        return html`<article class="lp-tile lp-tile--${name}" data-reveal>
                    ${pictureFirst ? picture : text}
                    ${pictureFirst ? text : picture}
                </article>`;
    };
    const card = (at: number, color: string, sign: string, name: string, amount: number, days: number[]): Html =>
        html`<div class="lp-cards__c lp-cards__c--${color}" data-at="${at}"><span>${icon(sign)} ${name}</span><b class="num">${money(amount)}</b>${sparkLine(days)}</div>`;
    const calendar = [0, 1, 0, 2, 1, 0, 3, 1, 0, 1, 4, 0, 1, 2, 0, 1, 1, 0, 2, 3, 1, 0, 0, 1, 2, 1, 0, 1];
    return html`<section class="lp-section" id="features" aria-labelledby="features-title">
        <div class="lp-container">
            ${sectionHead('features-title', t('Everything your money touches'), t('What came in, what went out, where it sits now and what is coming next.'))}
            <div class="lp-bento">
                ${tile('accounts', t('All your accounts, one balance'), t('Bank, e-wallet, cash and investments. Every balance is worked out from its own history.'), html`<div class="lp-cards" data-shuffle aria-hidden="true">
                        ${card(0, 'mint', 'cash', t('Cash'), 650000, [7.1, 6.2, 8.4, 7.7, 6.9, 5.2, 8.8, 8.1, 7.5, 6.5])}
                        ${card(1, 'gold', 'device-mobile', 'GoPay', 865000, [3.2, 5.9, 4.8, 4.1, 7.6, 6.9, 5.8, 9.7, 9.1, 8.6])}
                        ${card(2, 'blue', 'building-bank', 'BCA', 16950000, [9.2, 9.0, 8.1, 7.6, 14.9, 14.2, 13.1, 12.7, 12.2, 17.6, 17.1, 16.9])}
                    </div>`)}
                ${tile('health', t('Money health score'), t('Saving rate, budgets, emergency cushion and debts in one number, with a tip for each.'), html`<div class="lp-gauge" aria-hidden="true">
                        <svg viewBox="0 0 200 116"><defs><linearGradient id="gg"><stop stop-color="#8A5CF0"/><stop offset=".5" stop-color="#2D8CF0"/><stop offset="1" stop-color="#17BF86"/></linearGradient><radialGradient id="gauge-c" cx=".34" cy=".28" r=".8"><stop stop-color="#FFF4B8"/><stop offset=".5" stop-color="#FFDC4A"/><stop offset="1" stop-color="#F3BC1C"/></radialGradient></defs>
                            <path d="M14 104a86 86 0 0 1 172 0" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="18" stroke-linecap="round"/>
                            <path class="lp-gauge__arc" pathLength="100" d="M14 104a86 86 0 0 1 172 0" fill="none" stroke="url(#gg)" stroke-width="18" stroke-linecap="round"/>
                            <g class="lp-gauge__coin"><circle cx="14" cy="104" r="12" fill="url(#gauge-c)" stroke="#fff" stroke-width="3"/></g></svg>
                        <b class="num" data-count>82</b>
                    </div>`, true)}
                ${tile('goal', t('Savings goals'), t('Give it a target and a date. Finlora tells you how much to put aside each month.'), html`<div class="lp-ring" aria-hidden="true"><svg viewBox="0 0 120 120"><defs><linearGradient id="gr" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#17BF86"/><stop offset="1" stop-color="#2D8CF0"/></linearGradient></defs><circle cx="60" cy="60" r="50"/><circle class="lp-ring__v" pathLength="100" cx="60" cy="60" r="50"/><circle class="lp-ring__coin" cx="110" cy="60" r="9"/></svg><i class="ti ti-device-laptop"></i><b class="num"><span data-count>60</span>%</b></div>`, true)}
                ${tile('budget', t('Budgets that answer back'), t('What is spent, what is left and how much a day you can still use.'), html`<div class="lp-bars" aria-hidden="true">${([[t('Food & drinks'), 64], [t('Transport'), 91], [t('Shopping'), 41]] as const).map(([name, used], i) => html`
                        <div${used > 80 && html` class="is-near"`}><span>${name}<b class="num"><span data-count>${used}</span>%</b></span><i><em style="--w:${used}%;--i:${i}"></em></i></div>`)}
                    </div>`)}
                ${tile('cal', t('Spending calendar'), t('Spot expensive days and celebrate the no-spend ones.'), html`<div class="lp-heat" aria-hidden="true">${calendar.map((level, i) => html`<i data-l="${level}" style="--i:${i}"></i>`)}</div>`, true)}
                ${tile('ahead', t('See the end of the month early'), t('From your balance, what is planned and what you usually spend, Finlora estimates how the month ends.'), html`<div class="lp-ahead" aria-hidden="true">
                        <svg viewBox="0 0 480 150"><defs><linearGradient id="ga" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#2D8CF0" stop-opacity=".32"/><stop offset="1" stop-color="#2D8CF0" stop-opacity="0"/></linearGradient></defs>
                            <path class="lp-ahead__area" fill="url(#ga)" d="M0 96C28 96 34 30 62 32S108 70 140 74 176 92 206 94 246 64 274 66 304 82 318 84V150H0Z"/>
                            <path class="lp-ahead__line" pathLength="100" d="M0 96C28 96 34 30 62 32S108 70 140 74 176 92 206 94 246 64 274 66 304 82 318 84"/>
                            <path class="lp-ahead__next" d="M318 84C352 88 372 104 402 106S446 112 470 114"/>
                            <circle class="lp-ahead__now" cx="318" cy="84" r="7"/><circle class="lp-ahead__end" cx="470" cy="114" r="6"/></svg>
                        <span class="lp-ahead__tag"><small>${t('End of the month')}</small><b class="num">≈ ${money(17800000)}</b></span>
                    </div>`)}
                ${tile('debt', t('Debts and receivables'), t('Partial payments, due dates and what is still left, for both sides.'), html`<div class="lp-people" aria-hidden="true">
                        <div><b>R</b><span>${t('Rani owes you')}<small>${t('Due in 3 days')}</small></span><em class="text-income">${money(150000)}</em></div>
                        <div><b>D</b><span>${t('You owe Dimas')}<small>${t('2 of 3 paid')}</small></span><em class="text-expense">${money(200000)}</em></div>
                    </div>`)}
                ${tile('money', t('Dollars, yen, Bitcoin: one total'), t('Keep an account in its own currency. Finlora shows what it is worth in rupiah today.'), currencies())}
            </div>
        </div>
    </section>`;
}

// ---------------------------------------------------------------------------
// The rest
// ---------------------------------------------------------------------------
/** A year of saving, as stacks of coins. A coin is Rp 500.000 (landing.ts counts along). */
function simulator(): Html {
    return html`<section class="lp-section" id="simulator" aria-labelledby="sim-title">
        <div class="lp-container">
            <div class="lp-sim" data-reveal>
                <div class="lp-sim__copy">
                    <h2 id="sim-title">${heading(t('A little each month adds up'))}</h2>
                    <p>${t('Drag to see what a year of saving looks like.')}</p>
                    <label for="lp-range">${t('Every month')} <output for="lp-range" data-sim-month>${money(1000000)}</output></label>
                    <input class="lp-range" id="lp-range" type="range" min="100000" max="2000000" step="100000" value="1000000">
                    <p class="lp-sim__note" data-sim-note aria-live="polite">${t('A {price} laptop in {n} months.', { price: money(10000000), n: 10 })}</p>
                </div>
                <div class="lp-sim__chart">
                    <div class="lp-sim__sum"><span>${t('After 12 months')}</span><strong class="num" data-sim-year>${money(12000000)}</strong>
                        <small>${coin()} = ${money(500000)}</small></div>
                    <div class="lp-stacks" aria-hidden="true"><b><span>${icon('device-laptop')} ${money(10000000)}</span></b>${Array.from({ length: 12 }, (_, i) => html`<i data-m="${i + 1}" style="--c:${i + 1};--i:${i + 1}"><em></em></i>`)}</div>
                    <i class="lp-dock lp-dock--stack" data-dock="stack" aria-hidden="true"></i>
                </div>
            </div>
        </div>
    </section>`;
}

function threeSteps(): Html {
    const steps = [
        ['user-plus', t('Create your account'), t('Name, email, password. A Cash account and everyday categories are ready for you.')],
        ['pencil', t('Write down what happens'), t('Add your accounts, then record income, spending and transfers as they happen.')],
        ['chart-arcs', t('See where it goes'), t('Budgets, goals and reports fill themselves in from what you recorded.')],
    ];
    return html`<section class="lp-section" id="how" aria-labelledby="how-title">
        <div class="lp-container">
            ${sectionHead('how-title', t('Ready in three steps'), t('No bank connection and no spreadsheet.'))}
            <ol class="lp-steps">${steps.map(([sign, title, about], i) => html`
                <li data-reveal style="--d:${i}"><span class="lp-steps__dot" aria-hidden="true">${icon(sign)}</span><h3>${title}</h3><p>${about}</p></li>`)}
                <li class="lp-steps__line" aria-hidden="true"><i></i><b class="lp-dock lp-dock--from" data-dock="from"></b><b class="lp-dock lp-dock--to" data-dock="to"></b></li>
            </ol>
        </div>
    </section>`;
}

/** Finlora on Windows, for a visitor who has it, and on a phone. */
async function asAnApp(): Promise<Html> {
    const windows = visitorDevice() === 'windows' && windowsApp() !== null;
    return html`<section class="lp-section" id="app" aria-label="${t('Finlora as an app')}">
        <div class="lp-container">
            ${windows && html`<div class="lp-app lp-app--windows only-browser" data-reveal>
                <div class="lp-app__copy">
                    <h2>${heading(t('Finlora for Windows'))}</h2>
                    <p>${t('A program of its own: it opens from the Start menu, stays signed in, and always shows the newest Finlora.')}</p>
                    ${await windowsAppSteps('lp-btn')}
                </div>
                <div class="lp-app__window" data-lean aria-hidden="true">
                    <div><img src="${asset('images/favicon.svg')}" width="16" height="16" alt="" loading="lazy">Finlora</div>
                    <img src="${asset(`images/app/window-${lang()}.webp`)}" width="1600" height="1000" alt="" loading="lazy">
                </div>
            </div>`}
            <div class="lp-app" data-reveal>
                <div class="lp-app__copy">
                    <h2>${heading(t('Finlora on your phone'))}</h2>
                    <p>${t('The same Finlora with its own icon, full screen, and always the newest version. No app store needed.')}</p>
                    ${onPhone() ? html`<div class="only-browser" data-install hidden><button type="button" class="lp-btn">${icon('download')} ${t('Install Finlora')}</button></div>
                    ${phoneSteps()}` : html`<div class="scan">
                        <img src="${asset('images/app/qr.svg')}" width="132" height="132" alt="${t('QR code for {site}', { site: SHORT_LINK })}">
                        <p><strong>${t("Point your phone's camera at this code")}</strong><br>${th("or type {site} in your phone's browser.", { site: html`<strong class="nowrap">${SHORT_LINK}</strong>` })}</p>
                    </div>
                    ${phoneSteps()}${!windows && html`
                    <div class="only-browser" data-install hidden><button type="button" class="lp-btn lp-btn--sm lp-btn--glass">${icon('download')} ${t('Install on this computer')}</button></div>`}`}
                </div>
                <div class="lp-app__phone" data-lean aria-hidden="true"><img src="${asset(`images/app/phone-1-${lang()}.webp`)}" width="780" height="1560" alt="" loading="lazy"></div>
            </div>
        </div>
    </section>`;
}

function lastCall(signedIn: boolean): Html {
    return html`<section class="lp-container lp-cta-wrap" aria-labelledby="cta-title">
        <div class="lp-cta" data-reveal>
            <canvas class="lp-pile" data-pile data-f="${asset('images/landing/coin.webp')}" data-rp="${asset('images/landing/coin-rp.webp')}" aria-hidden="true"></canvas>
            <div class="lp-cta__sign" aria-hidden="true">
                <svg viewBox="88 80 336 352"><path fill="#fff" d="M112,212a124,124 0 0 1 124,-124H386a14,14 0 0 1 14,14a100,100 0 0 1 -100,100H230a24,24 0 0 0 -24,24V410a14,14 0 0 1 -14,14a80,80 0 0 1 -80,-80Z"/><circle cx="292" cy="288" r="57"/></svg>
                <i class="lp-dock lp-dock--sign" data-dock="sign">${coin()}</i>
            </div>
            <h2 id="cta-title">${t(signedIn ? 'Pick up where you left off' : 'Start with your first coin')}</h2>
            <p>${t(signedIn ? 'Your accounts, budgets and goals are waiting for you.' : 'Setting up takes about a minute.')}</p>
            <div class="lp-hero__ctas">
                ${signedIn ? html`<a class="lp-btn lp-btn--white" href="/dashboard">${t('Open dashboard')} ${icon('arrow-right')}</a>` : html`<a class="lp-btn lp-btn--white" href="/signup">${t('Create your account')}</a>
                <a class="lp-btn lp-btn--clear" href="/login">${t('Sign in')}</a>`}
            </div>
        </div>
    </section>`;
}
