/**
 * The small pieces pages are made of: icons, amounts, badges, bars, the fields of a form. The page around them is layout.ts,
 * drawings and charts are visuals.ts.
 */
import { ctx, known, url } from './ctx.ts';
import { accountCurrency, curMoney, fxRate } from './currency.ts';
import type { Account, Movement } from './finance.ts';
import { each, eachAsync, escape, html, Html, raw, type Put } from './html.ts';
import { dn, monthName, t } from './i18n.ts';
import { money, moneyPlain, round } from './money.ts';
import { shiftMonth, ym, yearMonth } from './time.ts';

// ---------------------------------------------------------------------------
// Colours and icons
// ---------------------------------------------------------------------------
/** The colours people choose from (the keys are what is kept; app.css has the colours themselves). hex: for charts, where CSS can't reach. */
export const PALETTE: Record<string, { label: string; hex: string }> = {
    orange: { label: 'Plum', hex: '#A4469B' },
    amber: { label: 'Sunflower', hex: '#F0B90B' },
    lime: { label: 'Lime', hex: '#86C232' },
    green: { label: 'Leaf', hex: '#2BAF62' },
    teal: { label: 'Mint', hex: '#12B5A5' },
    blue: { label: 'Blue', hex: '#2D8CF0' },
    rose: { label: 'Rose', hex: '#F0525F' },
    pink: { label: 'Pink', hex: '#EC5AA8' },
    violet: { label: 'Grape', hex: '#8A5CF0' },
    brown: { label: 'Mauve', hex: '#B393EA' },
    slate: { label: 'Stone', hex: '#7B88A6' },
};
export const paletteKey = (key: string | null | undefined, otherwise = 'slate'): string => key && known(PALETTE, key) ? key : otherwise;
export const paletteHex = (key: string | null | undefined): string => PALETTE[paletteKey(key)].hex;

/** Tabler icons (without "ti-") that categories and goals choose from. */
export const CATEGORY_ICONS = [
    'tools-kitchen-2', 'coffee', 'shopping-cart', 'shopping-bag', 'car', 'bus', 'gas-station',
    'home', 'bolt', 'wifi', 'device-mobile', 'heart-rate-monitor', 'pill', 'school', 'book',
    'movie', 'device-gamepad-2', 'plane', 'gift', 'shirt', 'paw', 'users', 'baby-carriage',
    'receipt', 'receipt-tax', 'building-bank', 'briefcase', 'cash', 'coin', 'trending-up',
    'award', 'heart-handshake', 'tag', 'dots',
];
export const GOAL_ICONS = [
    'pig-money', 'shield-check', 'home', 'car', 'plane', 'school', 'device-laptop',
    'device-mobile', 'gift', 'heart', 'diamond', 'beach', 'building-bank', 'target',
];

export const icon = (name: string, extra = ''): Html => html`<i class="ti ti-${name}${extra && ' ' + extra}" aria-hidden="true"></i>`;
/** An icon on a rounded tile in one of the colours. */
export const iconTile = (name: string, color: string | null, size: 'sm' | 'md' | 'lg' = 'md'): Html =>
    html`<span class="icon-tile icon-tile--${size} c-${paletteKey(color)}">${icon(name)}</span>`;

/** "SW" for Sari Wulandari */
export const initials = (name: string): string => name.trim().split(/\s+/).slice(0, 2).map((word) => [...word][0]?.toUpperCase() ?? '').join('') || 'U';

// ---------------------------------------------------------------------------
// Amounts
// ---------------------------------------------------------------------------
/** An amount in the colour of what it is, in its own currency. auto: its sign says what it is. */
export function amount(n: number, kind: 'auto' | 'income' | 'expense' | 'transfer' | 'neutral' = 'auto', cur = 'IDR', signed = true): Html {
    const is = kind !== 'auto' ? kind : n > 0 ? 'income' : n < 0 ? 'expense' : 'neutral';
    const sign = signed && is === 'income' ? '+' : signed && is === 'expense' ? '-' : n < 0 && (!signed || is === 'neutral') ? '-' : '';
    return html`<span class="amount amount--${is}">${sign}${curMoney(Math.abs(n), cur)}</span>`;
}

/**
 * Under the amount of a movement: what it was worth in rupiah, or for a transfer between currencies what arrived on the other
 * side. Nothing for rupiah.
 */
export async function amountNote(uid: number, r: Movement): Promise<Html | ''> {
    const cur = await accountCurrency(uid, r.account_id);
    const other = r.kind.startsWith('transfer') ? await accountCurrency(uid, r.other_account_id ?? 0) : cur;
    if (other !== cur) return html`<span class="amount-note num">${r.kind === 'transfer_in' ? '← ' : '→ '}${curMoney(Math.abs(r.other_amount ?? 0), other)}</span>`;
    return cur === 'IDR' ? '' : html`<span class="amount-note num">≈ ${money(Math.abs(r.rp ?? 0))}</span>`;
}

const textOnly = (what: string | Html): string => typeof what === 'string' ? what
    : what.text.replace(/<[^>]*>/g, '').replace(/&(?:amp|lt|gt|quot|#039);/g, (code) => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"' })[code] ?? "'");

/** The main figure of a card. A long amount gets smaller instead of leaving its card. */
export const figure = (what: string | Html, extra = '', tag: 'span' | 'div' = 'span'): Html =>
    html`<${raw(tag)} class="stat__value${extra && ' ' + extra}"${figureEms(what)}>${smallRp(what)}</${raw(tag)}>`;

/** An amount with its "Rp" smaller than the digits. Also in app.ts: Finote.figure(). */
export const smallRp = (what: string | Html): Html =>
    raw((typeof what === 'string' ? escape(what) : what.text).replace(/(?<!\w)Rp(?=[\u00A0 ])/, '<small class="rp">Rp</small>'));

/** style="--ems:9.35": about how wide a figure is, in em, worked out from its characters (theme.css, "Figures"; Finote.figure() in app.ts). */
export function figureEms(what: string | Html): Html {
    const text = textOnly(what), count = (pattern: RegExp): number => text.match(pattern)?.length ?? 0;
    const digits = count(/\d/g), marks = count(/[.,]/g), spaces = count(/\s/g), rp = /Rp\s/.test(text) ? 1 : 0;   // (the small one)
    const rest = [...text].length - digits - marks - spaces - 2 * rp;
    return html` style="--ems:${round(digits * .575 + marks * .39 + spaces * .21 + rp * .85 + rest * .74, 2)}"`;
}

// ---------------------------------------------------------------------------
// Badges, bars, and what stands where there is nothing yet
// ---------------------------------------------------------------------------
/** tone: neutral, primary, income, expense, warning, glass (on a green card), or a colour of the palette. */
export const badge = (text: string, tone = 'neutral', sign = ''): Html =>
    html`<span class="badge ${['neutral', 'primary', 'income', 'expense', 'warning', 'glass'].includes(tone) ? 'badge-' + tone : 'badge-color c-' + paletteKey(tone)}">${sign && html`${icon(sign)} `}${text}</span>`;

/** state: ok, warning, over, done, primary or color. mark: a thin line at that share of the bar, for example how much of the month is over. */
export function progressBar(pct: number, state = 'primary', label = '', mark: number | null = null): Html {
    const width = Math.max(0, Math.min(100, pct));
    return html`<div class="progress progress--${state}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${round(width)}"${label && html` aria-label="${label}"`}><div class="progress__bar" style="width:${width.toFixed(2)}%"></div>${mark !== null && html`<i class="progress__mark" style="left:${mark.toFixed(2)}%"></i>`}</div>`;
}

/** A message in the page. tone: income, expense, warning, or '' for plain information. role: "alert" or "status" when it says how something went. */
export const callout = (tone: string, sign: string, what: Put, role = ''): Html =>
    html`<div class="callout${tone && ' callout--' + tone}"${role && html` role="${role}"`}>${icon(sign)}<span>${what}</span></div>`;

export const emptyState = (sign: string, title: string, body = '', action: Put = ''): Html =>
    html`<div class="empty"><span class="empty__icon">${icon(sign)}</span><h3 class="empty__title">${title}</h3>${body && html`<p class="empty__text">${body}</p>`}${action && html`<div class="empty__action">${action}</div>`}</div>`;

/** The last one in a row of cards (.cards): opens the form for one more. fill: what the form starts with. */
export const addCard = (title: string, hint: string, modal: string, fill?: object): Html =>
    html`<button type="button" class="add-card" data-open="${modal}" data-title="${title}"${fill && html` data-fill="${JSON.stringify(fill)}"`}><span class="add-card__in"><span class="add-card__plus">${icon('plus')}</span><span><strong>${title}</strong><small>${hint}</small></span></span></button>`;

/** A card with one figure: an icon (tone: its colour) and a name, then whatever belongs to it. */
export const statCard = (tone: string, sign: string, name: string, ...rest: Put[]): Html =>
    html`<div class="card stat"><span class="stat__label"><span class="icon-tile icon-tile--sm is-${tone}">${icon(sign)}</span>${name}</span>${rest}</div>`;
/** The small line under the figure. */
export const statMeta = (what: Put, extra = ''): Html => html`<span class="stat__meta${extra && ' ' + extra}">${what}</span>`;

/** The green card at the top of a page: the main thing on the left, and four or five short facts beside it. */
export const heroCard = (main: Put, facts: { name: Put; value: Put; key?: string }[]): Html => html`<section class="card card-hero">
    <div class="hero-grid">
        <div class="stack-sm">${main}</div>
        <div class="hero-split">${each(facts, ({ name, value, key }) => html`<div${key && html` data-key="${key}"`}><span>${name}</span><strong class="num">${value}</strong></div>`)}</div>
    </div>
</section>`;

/** The top of a card: its title with an icon, a line about it, and what stands on the right. */
export function cardHead(title: Put, { sign = '', about, right }: { sign?: string; about?: Put; right?: Put } = {}): Html {
    const name = html`<h2 class="card__title">${sign && html`${icon(sign)} `}${title}</h2>`;
    return html`<div class="card__head">${about ? html`<div>${name}<p class="card__sub">${about}</p></div>` : name}${right}</div>`;
}
/** A row of tabs. count: how many things are behind it. */
export const tabs = (label: string, all: { to: string; name: Put; active: boolean; count?: number }[]): Html =>
    html`<nav class="tabs" aria-label="${label}">${each(all, ({ to, name, active, count }) =>
        html`<a class="tab${active && ' is-active'}" href="${to}">${name}${count !== undefined && html` <span class="count">${count}</span>`}</a>`)}</nav>`;
/** The ⋮ of a card and what it opens: links and buttons with the class dropdown__item. */
export const moreMenu = (...items: Put[]): Html => html`<div class="dropdown">
        <button type="button" class="btn btn-ghost btn-icon btn-sm" data-dropdown aria-label="${t('More options')}">${icon('dots-vertical')}</button>
        <div class="dropdown__menu">${items}</div>
    </div>`;
/** A quiet link to the whole of something: "All ›" */
export const allLink = (address: string, name = t('All')): Html => html`<a class="btn btn-ghost btn-sm" href="${address}">${name} ${icon('chevron-right')}</a>`;

// ---------------------------------------------------------------------------
// Fields
// ---------------------------------------------------------------------------
/** A field with its name above it, and what should be known about it below. */
export const field = (id: string, name: Put, input: Put, hint?: Put): Html =>
    html`<div class="field"><label class="label" for="${id}">${name}</label>${input}${hint && html`<span class="hint">${hint}</span>`}</div>`;
/** The name of a field that may stay empty. */
export const optional = (name: string): Html => html`${name} <small>${t('(optional)')}</small>`;
/** The amount a form is about: larger than other fields. */
export const bigMoney = (id: string, name = 'amount'): Html =>
    html`<div class="input-money input-money--lg"><span>Rp</span><input class="input" id="${id}" type="text" inputmode="numeric" autocomplete="off" name="${name}" data-money required></div>`;

/** The eye in a password's field, which shows what is typed (app.ts). */
export const eyed = (input: Html): Html =>
    html`<div class="password-field">${input}<button type="button" class="btn btn-ghost btn-icon btn-sm" data-toggle-password aria-label="${t('Show password')}">${icon('eye')}</button></div>`;
/** A new password. The bars under it say how strong it is (app.ts). */
export const newPasswordField = (id: string, label: string, { name = id, error = '', focus = false } = {}): Html => html`<div class="field">
        <label class="label" for="${id}">${label}</label>
        ${eyed(html`<input class="input${error && ' is-invalid'}" type="password" id="${id}" name="${name}" placeholder="${t('8+ characters')}" autocomplete="new-password" minlength="8" data-strength="${id}-meter" required${focus && html` autofocus`}>`)}
        <div class="strength" id="${id}-meter"><i></i><i></i><i></i><i></i></div><span class="hint" data-strength-label></span>${error && html`<span class="error-text">${error}</span>`}
    </div>`;
/** The same password once more. */
export const passwordAgain = (id: string, name = id): Html =>
    field(id, t('Repeat new password'), html`<input class="input" type="password" id="${id}" name="${name}" placeholder="${t('Type it again')}" autocomplete="new-password" required>`);

/** What stands before an option when its list is open: an icon in its colour (src/page/pick.ts). */
export const optionLook = (sign: string | null, color: string | null): Html => html` data-icon="${sign || 'dots'}" data-tone="${paletteKey(color)}"`;

export interface Choice { value: string | number; label: string; look?: Html | false }
/** The <option>s of a list. none: what is shown for no choice at all. */
export const options = (all: Choice[], selected: string | number = '', none?: string): Html =>
    html`${none !== undefined && html`<option value="">${none}</option>`}${each(all, ({ value, label, look }) =>
        html`<option value="${value}"${look}${String(value) === String(selected) && html` selected`}>${label}</option>`)}`;

/**
 * Accounts with what is in them now. An archived one can't be chosen, but an entry that is on it stays there when it is changed.
 * none: what is shown for no choice at all (null: there is no such line).
 */
export const accountOptions = async (accounts: Account[], selected: number | null = null, none: string | null = t('Choose account')): Promise<Html> =>
    html`${none !== null && html`<option value="">${none}</option>`}${await eachAsync(accounts, async (a) =>   // for other currencies app.ts also needs the rate
        html`<option value="${a.id}"${a.currency !== 'IDR' && html` data-cur="${a.currency}" data-rate="${await fxRate(a.currency)}"`}${optionLook(a.type_icon, a.color)}${a.id === selected && html` selected`}${!!a.is_archived && html` hidden`}>${dn(a.name)} · ${curMoney(a.balance, a.currency)}</option>`)}`;

/** Round samples to choose a colour. */
export const colorPicker = (name: string, selected = 'green'): Html =>
    html`<div class="swatches" role="radiogroup">${each(PALETTE, ({ label }, key) =>
        html`<label class="swatch c-${key}" data-tip="${t(label)}"><input type="radio" name="${name}" value="${key}"${key === selected && html` checked`}><span></span><span class="sr-only">${t(label)}</span></label>`)}</div>`;

export const iconPicker = (name: string, icons: string[], selected = icons[0]): Html =>
    html`<div class="icon-pick" role="radiogroup">${each(icons, (one) =>
        html`<label class="icon-pick__item"><input type="radio" name="${name}" value="${one}" aria-label="${one}"${one === selected && html` checked`}><span>${icon(one)}</span></label>`)}</div>`;

/** A field for an amount in rupiah. more: other attributes. */
export const moneyInput = (name: string, value: number | null = null, more?: Html): Html =>
    html`<div class="input-money"><span>Rp</span><input type="text" inputmode="numeric" autocomplete="off" class="input" name="${name}" value="${value !== null && moneyPlain(value)}" placeholder="0" data-money ${more}></div>`;

// ---------------------------------------------------------------------------
// Going through months and pages: the same address with another ?month= or ?page=
// ---------------------------------------------------------------------------
const again = (change: Record<string, string | number | null>): string => url(ctx().path, { ...ctx().query, ...change });

/** ‹ November 2026 › */
export function monthSwitcher(year: number, month: number): Html {
    const link = (months: number): string => again({ month: ym(...shiftMonth(year, month, months)), page: null });
    return html`<div class="month-switch"><a class="btn btn-ghost btn-icon btn-sm" href="${link(-1)}" aria-label="${t('Previous month')}">${icon('chevron-left')}</a><span class="month-switch__label">${monthName(month)} ${year}</span><a class="btn btn-ghost btn-icon btn-sm" href="${link(1)}" aria-label="${t('Next month')}">${icon('chevron-right')}</a>${ym(year, month) !== ym(...yearMonth()) && html`<a class="btn btn-ghost btn-sm" href="${again({ month: null, page: null })}">${t('This month')}</a>`}</div>`;
}

export function pagination(page: number, pages: number): Html | '' {
    if (pages <= 1) return '';
    return html`<nav class="pagination" aria-label="${t('Pages')}">${page > 1 ? html`<a class="btn btn-secondary btn-sm" href="${again({ page: page - 1 })}">${icon('chevron-left')} ${t('Previous')}</a>` : html`<span></span>`}<span class="pagination__info">${t('Page {page} of {pages}', { page, pages })}</span>${page < pages ? html`<a class="btn btn-secondary btn-sm" href="${again({ page: page + 1 })}">${t('Next')} ${icon('chevron-right')}</a>` : html`<span></span>`}</nav>`;
}
