/**
 * The page around the content.
 *
 *   const user = await requireLogin();
 *   return appPage({ title: t('Debts'), active: 'debts' }, html`...`);       the app's pages: menu, top bar, the "Add" form
 *   return authPage({ title: t('Sign in') }, html`...`);                     sign-in and sign-up: a card in the middle
 *
 * The front page has its own markup (pages/landing.ts).
 */
import { besideChrome, inWindowsApp } from './apps.ts';
import { currentUser } from './auth.ts';
import { VERSION } from './config.ts';
import { ctx, setCookie } from './ctx.ts';
import { CURRENCIES } from './currency.ts';
import { scalar } from './db.ts';
import { entryDialog } from './dialogs.ts';
import { csrfField, csrfToken, noteKey, takeFlashes, who } from './forms.ts';
import { each, html, jsJson, type Html, type Put } from './html.ts';
import { fmtWeekdayDate, jsStrings, lang, langSwitch, monthName, t, th, type Lang } from './i18n.ts';
import { session } from './session.ts';
import { dayOfYear, today } from './time.ts';
import { icon, initials } from './ui.ts';
import { asset, CDN_CHARTS, CDN_CHARTS_SRI, CDN_FONT_GOOGLE_BUTTON, CDN_FONTS, CDN_ICONS, CDN_ICONS_SRI, nonce } from './web.ts';

/** The menu: its groups, and in each the pages by their key. */
const MENU: Record<string, Record<string, [name: string, icon: string, address: string]>> = {
    Overview: {
        dashboard: ['Dashboard', 'smart-home', '/dashboard'],
        transactions: ['Transactions', 'arrows-exchange', '/transactions'],
        accounts: ['Accounts', 'wallet', '/accounts'],
    },
    Planning: {
        budgets: ['Budgets', 'chart-donut', '/budgets'],
        savings: ['Savings goals', 'pig-money', '/savings'],
        debts: ['Debts', 'file-invoice', '/debts'],
    },
    Insights: {
        reports: ['Reports', 'chart-histogram', '/reports'],
        health: ['Money health', 'heart-rate-monitor', '/money-health'],
    },
};

/** One of these a day, in the menu. */
const TIPS = [
    ['Pay yourself first', 'Move money to savings on payday, before you start spending.'],
    ['Earn more, save more', 'When your income grows, let your savings grow with it, not only your spending.'],
    ['Emergency fund', 'Aim for 3 to 6 months of spending kept somewhere easy to reach.'],
    ['Small leaks add up', 'Rp 25.000 coffee a day is about Rp 750.000 a month.'],
    ['Wait 24 hours', 'For anything you did not plan to buy, sleep on it first.'],
    ['Review weekly', 'Five minutes every Sunday keeps your notes accurate.'],
    ['Name your goals', 'A goal with a name and a date is much easier to save for.'],
];

// ---------------------------------------------------------------------------
// What every page has
// ---------------------------------------------------------------------------
interface Head { title: string; dark?: boolean; /** in front of the app, on the silk: then the page begins with its colour, not with the app's pale blue */ door?: boolean; styles?: string[]; googleFont?: boolean; more?: Put }
/** Everything before <body>. */
export const head = ({ title, dark = false, door = false, styles = [], googleFont = false, more }: Head): Html => html`<!doctype html>
<html lang="${lang()}" data-theme="${dark ? 'dark' : 'light'}"${door && html` class="at-door"`}${inWindowsApp() && html` data-app`}>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <meta name="theme-color" content="${dark ? '#17233C' : door && !inWindowsApp() ? '#1E83B8' : '#E8F5F8'/* (the Windows app knows only the other two) */}">
    <meta name="csrf-token" content="${csrfToken()}">
    <meta name="base-url" content="/">${more/* (that one is for pages that were opened before 2.1.0) */}
    <title>${title} · Finlora</title>
    <script nonce="${nonce()}">try { if (sessionStorage.getItem('finote-chip') === 'no') document.documentElement.classList.add('no-chip'); } catch (e) { /* src/page/lib/chip.ts */ }</script>
    <link rel="icon" href="${asset('images/favicon.svg')}" type="image/svg+xml">
    <link rel="apple-touch-icon" href="${asset('images/app/apple-touch-icon.png')}">
    ${!besideChrome() && html`<link rel="manifest" href="/manifest${lang() === 'id' && '.id'}${dark && '.dark'}.webmanifest">`}
    <meta name="apple-mobile-web-app-title" content="Finlora">
    <style>@media (prefers-reduced-motion: no-preference) { @view-transition { navigation: auto; } }</style>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link rel="stylesheet" href="${CDN_FONTS}">${googleFont && html`
    <link rel="stylesheet" href="${CDN_FONT_GOOGLE_BUTTON}">`}
    <link rel="stylesheet" href="${CDN_ICONS}" integrity="${CDN_ICONS_SRI}" crossorigin="anonymous">${['css/app.css', 'css/theme.css', ...styles].map((css) => html`
    <link rel="stylesheet" href="${asset(css)}">`)}
</head>
`;

/** Logo and name. */
export const brand = (href: string, look = 'brand'): Html =>
    html`<a class="${look}" href="${href}"><span class="brand__mark" aria-hidden="true"></span><span class="brand__name">Finlora</span></a>`;

export const script = (name: string): Html => html`<script src="${asset(name)}"></script>\n`;

/** Messages, the texts of the scripts, and the question "Are you sure?". */
export const overlays = (): Html => html`<div class="toast-stack" id="toast-stack" aria-live="polite"></div>
<script type="application/json" id="finote-flash" nonce="${nonce()/* for the rules app.ts adds */}">${jsJson(takeFlashes())}</script>
${lang() !== 'en' && html`<script type="application/json" id="finote-i18n">${jsJson(jsStrings())}</script>`}
<div class="modal" id="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title" hidden>
    <div class="modal__dialog modal__dialog--sm">
        <div class="modal__body confirm">
            <span class="confirm__icon" aria-hidden="true"><i class="ti ti-alert-triangle"></i></span>
            <h2 id="confirm-title" class="confirm__title">${t('Are you sure?')}</h2>
            <p class="confirm__text" data-confirm-text></p>
        </div>
        <div class="modal__foot">
            <button type="button" class="btn btn-secondary" data-close>${t('Cancel')}</button>
            <button type="button" class="btn btn-danger" data-confirm-ok>${t('Delete')}</button>
        </div>
    </div>
</div>
`;

// ---------------------------------------------------------------------------
// The app's pages
// ---------------------------------------------------------------------------
export interface AppPage {
    title: string;
    /** Which item of the menu it belongs to. */
    active?: string;
    subtitle?: string;
    /** Buttons in the top bar. */
    actions?: Put;
    /** It has charts: Chart.js comes along. */
    charts?: boolean;
    /** Scripts of this page only. */
    scripts?: string[];
    /** It has a Google button. */
    googleFont?: boolean;
}

export async function appPage({ title, active = '', subtitle, actions, charts, scripts = [], googleFont }: AppPage, content: Put): Promise<Html> {
    const user = (await currentUser())!, folded = ctx().cookies.finote_menu === 'folded';   // a choice of this browser: app.ts, "Folding the menu"
    if (folded) setCookie('finote_menu', 'folded', 365 * 86400, true);   // again a year from now (Safari forgets a cookie written by a script after a week)
    const overdue: number = await scalar("SELECT COUNT(*) FROM debts WHERE user_id = ? AND status = 'active' AND due_date < ?", [user.id, today()]);
    const [tip, why] = TIPS[dayOfYear() % TIPS.length], on = html` is-active`;

    return html`${head({ title, dark: user.theme === 'dark', googleFont, more: html`
    <meta name="currencies" content="${JSON.stringify(Object.fromEntries(Object.entries(CURRENCIES).map(([code, c]) => [code, [c.min, c.max, c.input]])))}">
    <meta name="who" content="${await who()}">
    <meta name="note-key" content="${await noteKey()}">
    <meta name="seen" content="${ctx().seen}">${session().remember && html`
    <meta name="remembered" content="1">`}` })}
<body class="app-body${folded && ' is-folded'}">
<div class="app">
    <aside class="sidebar" id="sidebar" aria-label="${t('Main navigation')}">
        <div class="sidebar__head">
            ${brand('/dashboard')}
            <span class="sidebar__version">${t('Version {version}', { version: VERSION })}</span>
            <button type="button" class="sidebar__fold" data-fold="${JSON.stringify([t('Collapse menu'), t('Expand menu')])}" aria-controls="sidebar" aria-expanded="${String(!folded)}" aria-label="${t(folded ? 'Expand menu' : 'Collapse menu')}">${icon(`layout-sidebar-left-${folded ? 'expand' : 'collapse'}`)}</button>
        </div>
        <nav class="nav">${each(MENU, (pages, group) => html`
            <span class="nav__label">${t(group)}</span>${each(pages, ([name, sign, address], key) => html`
            <a href="${address}" class="nav__item${key === active && on}"${key === active && html` aria-current="page"`}>${icon(sign)}<span>${t(name)}</span>${key === 'debts' && overdue > 0 && html`<span class="nav__badge" data-tip="${t('Overdue')}">${overdue}</span>`}</a>`)}`)}
        </nav>
        <div class="sidebar__tip"><strong><i class="ti ti-bulb"></i>${t(tip)}</strong> ${t(why)}</div>
        <div class="sidebar__foot">
            <a href="/settings" class="nav__item${active === 'settings' && on}">${icon('settings')}<span>${t('Settings')}</span></a>
            <div class="user-card">
                <span class="avatar">${initials(user.fullname)}</span>
                <span class="user-card__text"><strong>${user.fullname}</strong><small>${user.email}</small></span>
                <form method="post" action="/logout" data-confirm="${t('Sign out of Finlora?')}" data-confirm-label="${t('Sign out')}" data-confirm-tone="primary">
                    ${csrfField()}
                    <button type="submit" class="btn btn-ghost btn-icon btn-sm" aria-label="${t('Sign out')}" data-tip><i class="ti ti-logout"></i></button>
                </form>
            </div>
        </div>
    </aside>
    <div class="sidebar-scrim" data-sidebar-close></div>

    <div class="main">
        <header class="topbar">
            <button type="button" class="btn btn-ghost btn-icon topbar__menu" data-sidebar-open aria-label="${t('Open menu')}"><i class="ti ti-menu-2"></i></button>
            <div class="topbar__title"><h1>${title}</h1>${subtitle && html`<p>${subtitle}</p>`}</div>
            <div class="topbar__actions">${actions}<span class="topbar__date"><i class="ti ti-calendar"></i>${fmtWeekdayDate(today())}</span></div>
        </header>
        <main class="page" id="main">
${content}
        </main>
    </div>
</div>
<button type="button" class="fab" data-open="tx-modal" data-title="${t('New transaction')}" aria-label="${t('Add a transaction')}"><i class="ti ti-plus"></i><span>${t('Add')}</span></button>
${tabBar(active)}
${await entryDialog(user.id, active === 'transactions')}
${overlays()}
${charts && html`<script src="${CDN_CHARTS}" integrity="${CDN_CHARTS_SRI}" crossorigin="anonymous"></script>\n`}${['js/app.js', 'js/pick.js', 'js/live.js', 'js/forms.js', ...charts ? ['js/charts.js'] : [], ...scripts].map(script)}</body>
</html>
`;
}

/**
 * Phones: the bar at the bottom (CSS shows it only on narrow screens, where it takes the place of the floating Add button and of
 * the menu button in the top bar): three places, Add in the middle, and Menu, which opens the menu with every page. Menu is lit on
 * pages that are not in the bar.
 */
function tabBar(active: string): Html {
    const places: Record<string, [string, string]> = { dashboard: ['Home', 'smart-home'], transactions: ['Activity', 'arrows-exchange'], budgets: ['Budgets', 'chart-donut'] };
    const [home, activity, budgets] = Object.entries(places).map(([key, [name, sign]]) =>
        html`<a class="tabbar__item${key === active && ' is-active'}" href="/${key}"${key === active && html` aria-current="page"`}>${icon(sign)}<span>${t(name)}</span></a>`);
    return html`<nav class="tabbar" aria-label="${t('Quick menu')}">${home}${activity}<button type="button" class="tabbar__add" data-open="tx-modal" data-title="${t('New transaction')}" aria-label="${t('Add a transaction')}">${icon('plus')}</button>${budgets}<button type="button" class="tabbar__item${!(active in places) && ' is-active'}" data-sidebar-open aria-label="${t('Open menu')}">${icon('menu-2')}<span>${t('Menu')}</span></button></nav>`;
}

// ---------------------------------------------------------------------------
// Sign-in, sign-up and the like
// ---------------------------------------------------------------------------
/** What the page is for, and a line about it. */
export const authTitle = (title: Put, about: Put): Html => html`<div><h1 class="auth__title">${title}</h1><p class="auth__sub">${about}</p></div>`;
/** agree: here people sign in or make an account, so they read what they agree to. long: many fields, which stand closer together on a laptop. */
export interface AuthPage { title: string; googleFont?: boolean; wide?: boolean; agree?: boolean; long?: boolean }

/**
 * One card in the middle of the window. Behind it flows the silk and on its upper edge lies the coin, both drawn by door.ts, for which
 * the first picture of the page waits: from one of these pages to the next the silk doesn't stop. Nothing of that is needed to
 * sign in, so screen readers pass it by. wide: a long text to read, on a page that keeps still.
 */
export function authPage({ title, googleFont, wide = false, agree = false, long = false }: AuthPage, content: Put): Html {
    const link = (address: string, name: string): Html => html`<a href="${address}">${t(name)}</a>`;
    return html`${head({ title, googleFont, door: !wide, more: !wide && html`
    <script src="${asset('js/door.js')}" defer blocking="render"></script>` })}
<body class="auth-body">
<main class="auth${wide && ' auth--wide'}">
    ${!wide && html`<div class="auth__scene" aria-hidden="true"></div>`}
    <div class="auth__main">
        <div class="auth__top">${brand('/')}${langSwitch()}</div>
        <section class="auth__panel${long && ' auth__panel--long'}">
            ${!wide && html`<span class="auth__coin" aria-hidden="true"><img src="${asset('images/landing/coin.webp')}" width="320" height="320" alt=""></span>`}
            <div class="auth__inner">
${content}
            <p class="auth__legal">${agree
        ? th('By continuing you agree to the {terms} and the {privacy}, and that Finlora stores what you record.', { terms: link('/terms', 'Terms'), privacy: link('/privacy', 'Privacy policy') })
        : html`${link('/terms', 'Terms')} · ${link('/privacy', 'Privacy')}`}</p>
            </div>
        </section>
    </div>
</main>
${overlays()}${script('js/app.js')}${script('js/forms.js')}${!wide && script('js/coin.js')}</body>
</html>
`;
}

/** The privacy policy and the terms: a long text in the visitor's language, and when it last changed. */
export const legalPage = (title: string, changed: string, texts: Record<Lang, Html>): Html => {
    const [y, m, d] = changed.split('-').map(Number);
    return authPage({ title, wide: true }, html`
        ${authTitle(title, t('Last updated {date}', { date: `${d} ${monthName(m)} ${y}` }))}

        <div class="legal">${texts[lang()]}
        </div>

        <p class="auth__switch"><a class="fw-700" href="/">${t('Back to Finlora')}</a></p>`);
};
