/**
 * Languages: English (the default) and Indonesian.
 *
 * Finlora's text is written in English in the code. With Indonesian chosen, t() looks the text up in id/*.ts (one file per part
 * of the app, each a list of 'English': 'Indonesian'). A text that isn't there yet simply stays in English, so nothing ever
 * shows up blank.
 *
 *   t('Save')                                      "Simpan"
 *   t('Welcome back, {name}.', { name })           {name} is filled in after translating
 *   th('Open {site}.', { site: html`<b>…</b>` })   the same with HTML in it; everything else in it is escaped
 *   tn(n, '{n} transaction', '{n} transactions')   English picks one or many; {n} is filled in
 *   dn(name)                                       a name Finlora gave something itself (see DATA_NAMES)
 *
 * The choice is kept in a cookie (one year), so it also holds on the sign-in pages and needs nothing in the database. Any page
 * switches it with ?lang=en or ?lang=id.
 */
import { Answer, ctx, onlyAhead, setCookie, url } from './ctx.ts';
import { each, html, type Html, type Put } from './html.ts';
import { ID } from './id/index.ts';
import { addDays, dayOf, today, weekday, yearMonth } from './time.ts';

export type Lang = 'en' | 'id';
export const LANGS: Record<Lang, string> = { en: 'English', id: 'Bahasa Indonesia' };
const COOKIE = 'finote_lang';
const isLang = (code: string | undefined): code is Lang => code === 'en' || code === 'id';

const MONTHS: Record<Lang, string[]> = {
    en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    id: ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'],
};
const MONTHS_SHORT: Record<Lang, string[]> = {
    en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    id: ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'],
};
const DAYS_SHORT: Record<Lang, string[]> = {
    en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    id: ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'],
};

/**
 * Names Finlora gives things itself: the default categories and the first account (made at sign-up), and the labels the database
 * fills in for a row without its own text. They stay in English in the database, because Finlora looks for some of them by name
 * there (transfer fees go to "Fees & charges", Money health counts needs by category name), and are shown in the chosen
 * language. Whatever a user typed is shown exactly as typed.
 */
const DATA_NAMES = [
    'Salary', 'Bonus', 'Freelance', 'Gift', 'Investment return', 'Other income',
    'Food & drinks', 'Transport', 'Shopping', 'Bills & utilities', 'Housing', 'Health', 'Education',
    'Entertainment', 'Family', 'Fees & charges', 'Other expense',
    'Cash', 'Uncategorized', 'Balance adjustment', 'Transfer', 'Transfer fee',
];

export function lang(): Lang {
    const chosen = ctx().cookies[COOKIE];
    return isLang(chosen) ? chosen : 'en';
}

type Words = Record<string, string | number>;
/** The text in the chosen language, with {name} filled in from words. */
export function t(text: string, words?: Words): string {
    const said = lang() === 'id' ? ID.get(text) || text : text;
    return words ? said.replace(/\{(\w+)\}/g, (found, name: string) => Object.hasOwn(words, name) ? String(words[name]) : found) : said;
}

/** t() for a text with HTML in it, such as a link. */
export const th = (text: string, words: Record<string, Put>): Html =>
    html`${t(text).split(/\{(\w+)\}/).map((part, i) => i % 2 === 0 ? part : Object.hasOwn(words, part) ? words[part] : `{${part}}`)}`;

/** One or many: English needs both forms, Indonesian uses one. {n} is the number. */
export const tn = (n: number, one: string, many: string, words: Words = {}): string => t(n === 1 ? one : many, { n, ...words });

/** A name for display: Finlora's own names (DATA_NAMES) in the chosen language, a user's text as typed. */
export const dn = (name: string | null | undefined): string => name && DATA_NAMES.includes(name) ? t(name) : name ?? '';

/**
 * A name typed into a form, for keeping: one of Finlora's own names typed in the chosen language (e.g. "Tunai" for the Cash
 * account) is kept under its English name, so it stays the same thing.
 */
export function dataNameIn(name: string): string {
    const typed = name.trim().toLowerCase();
    return lang() !== 'en' && DATA_NAMES.find((own) => t(own).toLowerCase() === typed) || name;
}

/** Finlora's own names (English, as kept) whose shown name contains this. */
export function dataNamesMatching(search: string): string[] {
    const wanted = search.trim().toLowerCase();
    return wanted && lang() !== 'en' ? DATA_NAMES.filter((own) => t(own).toLowerCase().includes(wanted)) : [];
}

/** For sort(): by letters, small and capital ones alike. */
export function byText(a: string, b: string): number {
    const [x, y] = [a.toLowerCase(), b.toLowerCase()];
    return x < y ? -1 : x > y ? 1 : 0;
}

/**
 * Rows sorted again by the name people see, when that differs from the kept English one (the database sorted them by that).
 * The columns in groupBy keep their order first.
 */
export function sortByShownName<T extends Record<string, any>>(list: T[], key = 'name', groupBy: string[] = []): T[] {
    if (lang() === 'en') return list;
    return [...list].sort((a, b) => {
        const group = groupBy.find((g) => String(a[g]) !== String(b[g]));
        return group ? (String(a[group]) < String(b[group]) ? -1 : 1) : byText(dn(a[key]), dn(b[key]));
    });
}

// ---------------------------------------------------------------------------
// Choosing the language
// ---------------------------------------------------------------------------
/** ?lang=en|id: remember the choice for a year, then show the same address without it (so a shared link doesn't switch again). */
export function langSwitchRequest(): void {
    const c = ctx(), { lang: wanted, ...others } = c.query;
    if (!isLang(wanted) || c.method !== 'GET') return;
    if (onlyAhead()) throw new Answer(503);   // nobody has clicked yet, so the language stays
    setCookie(COOKIE, wanted, 365 * 86400);
    throw new Answer(302, '', { Location: url(c.path, others) });
}

/** This page in another language. */
export const inLanguage = (code: string): string => url(ctx().path, { ...ctx().query, lang: code });

/** The EN | ID switch. */
export const langSwitch = (extra = ''): Html => html`<nav class="lang-switch${extra && ' ' + extra}" aria-label="${t('Language')}">${each(LANGS, (name, code) =>
    html`<a href="${inLanguage(code)}" hreflang="${code}" lang="${code}" aria-label="${code.toUpperCase()}: ${name}"${lang() === code && html` class="is-active" aria-current="true"`}>${code.toUpperCase()}</a>`)}</nav>`;

/**
 * Texts that the scripts of the pages show. The page carries them as JSON (a data block, which the Content-Security-Policy lets
 * through because it never runs) and Finote.t() in app.ts reads them.
 */
const JS_TEXTS = [
    'Dismiss', 'Please confirm', 'Are you sure?', 'Delete', 'From account', 'Account', 'Show password',
    'Hide password', 'Choose one.', 'Fill this in.', 'Enter a valid email address.', 'Use at least 8 characters.',
    'Weak', 'Fair', 'Good', 'Strong', 'A {price} laptop in {n} months.', 'Copied.', "At today's rate: {amount}",
    'Finlora is waking up. What you typed is safe and is sent as soon as it is ready.',
    'You are offline. Nothing was sent; what you typed is still here.',
    'No answer from Finlora, so it may not be saved yet. What you typed is still here.',
    'You are offline, so nothing was changed.', 'Finlora does not answer. Try again in a moment.',
    'No connection. What you typed is safe on this device and is saved by itself once you are connected again.',
    'Finlora does not answer yet. What you typed is safe on this device and is saved by itself as soon as it does.',
    'Still waiting for Finlora. Leave this page open.', 'This is what you typed before.', 'Start over',
    'Not saved yet. What you typed is kept.', 'Not saved.', 'Not changed.', 'Undo', 'Continue', 'Open', 'Sign in', 'Throw away',
    'Throw away "{what}"? It is not saved in Finlora.', 'Throw away "{what}"? Finlora stops trying to save it.', 'Not saved yet', 'Being saved…', 'Not saved: {what}',
    '{what}: it can no longer be opened, because what it belongs to is not in Finlora any more.',
    'Saved by itself once you are connected', 'Saved by itself as soon as Finlora answers', 'Saved by itself after you sign in again',
    'Someone else is signed in here now. What you typed is kept until you sign in again.',
    'Someone else is signed in here now, so nothing was saved.',
    'Something went wrong on the server, so this could not be saved.',
    'Finlora does not answer. Nothing was sent; what you typed is still here. Try again in a moment.',
    'Finlora is installed. Open it from its own icon.', 'That entry is not in this list.',
    'Go on in your browser. Finlora comes back here by itself.', 'Updated with what was just saved somewhere else.',
    'Close', 'Search', 'Nothing found.', 'Previous month', 'Next month', 'Previous year', 'Next year', 'Today', 'Yesterday', 'In a week', 'In a month', 'No date',
];
export const jsStrings = (): Record<string, string> => lang() === 'en' ? {} : Object.fromEntries(JS_TEXTS.map((text) => [text, t(text)]));

// ---------------------------------------------------------------------------
// Days and moments in the chosen language (time.ts says how they are kept)
// ---------------------------------------------------------------------------
export const monthName = (month: number, short = false): string => (short ? MONTHS_SHORT : MONTHS)[lang()][Math.max(1, Math.min(12, month)) - 1];
/** Mon / Sen */
export const dayNameShort = (day: string): string => DAYS_SHORT[lang()][weekday(day)];

/** 16 Dec / 16 Des */
export const fmtDayMonth = (day: string): string => `${dayOf(day)} ${monthName(yearMonth(day)[1], true)}`;
/** 16 Dec 2026 / 16 Des 2026 */
export const fmtDate = (day: string | null | undefined): string => day ? `${fmtDayMonth(day)} ${day.slice(0, 4)}` : '-';
/** Wed, 16 Dec 2026 / Rab, 16 Des 2026 */
export const fmtWeekdayDate = (day: string): string => `${dayNameShort(day)}, ${fmtDate(day)}`;
/** A moment: 09:41 when it was today, otherwise 21 Dec 09:41. */
export const fmtClock = (moment: string): string => (moment.slice(0, 10) === today() ? '' : fmtDayMonth(moment) + ' ') + moment.slice(11, 16);
/** Today / Yesterday / Tomorrow / Mon, 16 Dec 2026 */
export function fmtDay(day: string): string {
    const its = day.slice(0, 10), now = today();
    return its === now ? t('Today') : its === addDays(now, -1) ? t('Yesterday') : its === addDays(now, 1) ? t('Tomorrow') : fmtWeekdayDate(its);
}
