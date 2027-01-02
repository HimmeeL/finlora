/**
 * Saving forms, so that nothing typed gets lost and nothing is saved twice.
 *
 * The other half is src/page/forms.ts. On the app's pages it sends the forms itself and leaves the page, and everything typed
 * on it, as it is until it knows from one of these answers what happened (JSON, always with "finote": 1):
 *
 *   200  go: "/...", say: [{type, message}]         done: open this page and show these messages
 *   422  error: "..."     nothing was saved, and why (a handler has thrown a Refused);
 *        fix: {label, go}   and the page where that can be put right
 *   401  login: "/..."    not signed in (any more)
 *   419  key: "..."       the form key of an older sign-in; this is the new one
 *   409  other: 1         somebody else is signed in here now, so this form isn't theirs
 *   500  down: "..."      something broke, or (503) the database can't be reached
 *
 * No answer at all means: nobody knows. The form is then sent again until one comes. So that this never saves anything twice,
 * every form carries a key of its own (_once): saveOnce() writes it down together with what the form saves. (Browsers repeat a
 * form by themselves too when its answer gets lost.) Should the person have changed the form in between, it is told that the
 * first one was saved. Without JavaScript the same pages answer with a redirect, as always.
 *
 * Such a form has its form key (CSRF) in the header X-Finote-Form instead of in a field. The first Finlora of all, which didn't
 * know these answers, then refused the form instead of saving it again each time it was sent.
 */
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { currentUser, REMEMBER_DAYS, userId } from './auth.ts';
import { VERSION } from './config.ts';
import { answerJson, ctx, input, isPost, known, onlyAhead, perRequest, Refused, type Flash } from './ctx.ts';
import { alreadyThere, isDbError, q, scalar, transaction } from './db.ts';
import { withinBalances } from './entries.ts';
import { html, type Html } from './html.ts';
import { t } from './i18n.ts';
import { announce } from './live.ts';
import { session } from './session.ts';
import { nowText, today } from './time.ts';
import { redirect, redirectBack } from './web.ts';

export const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
/** Compares two secrets without giving away by the time it takes how much of them is the same. */
export const sameText = (a: string, b: string): boolean => {
    const [x, y] = [Buffer.from(a), Buffer.from(b)];
    return x.length === y.length && timingSafeEqual(x, y);
};

// ---------------------------------------------------------------------------
// The form key (CSRF), and messages for the next page
// ---------------------------------------------------------------------------
export const csrfToken = (): string => session().csrf ??= randomBytes(32).toString('hex');
export const csrfField = (): Html => html`<input type="hidden" name="_csrf" value="${csrfToken()}">`;

/** At the top of every handler of a form. */
export async function verifyCsrf(): Promise<void> {
    const c = ctx();
    const good = sameText(csrfToken(), c.header('x-finote-form') || (c.form._csrf ?? c.header('x-csrf-token')));
    if (formRequest()) return formCheck(good);
    // Signing in (or up) on a page that was open while the server restarted: the server forgot that page's key. The browser
    // itself says which site a form comes from; no page can fake that header.
    if (!good && !await userId() && c.header('sec-fetch-site') === 'same-origin') return;
    if (!good) throw new Refused(t('Your session expired. Try again.'));
}

/**
 * Handles a form of the app's pages: does what its "action" names, and goes on to the page that says so (otherwise to back).
 */
export async function handleForm(does: Record<string, (uid: number) => Promise<string | void>>, uid: number, back: string): Promise<never> {
    await verifyCsrf();
    const action = input('action') || 'save';   // (the form for a new debt named none before 2.1.0, and one may still be open or waiting on a device)
    return redirect(known(does, action) && await does[action](uid) || back);
}

/** What the form that is being handled has come to so far. */
const now = perRequest(() => ({ errors: [] as string[], said: false, claimed: false, fix: null as Refused['fix'] }));

/** A message for the next page. */
export function flash(type: Flash['type'], message: string): void {
    if (type === 'error') {
        now().errors.push(message);
        if (formRequest()) return;   // the page is still there and shows it in its form
    }
    now().said = true;
    (session().flash ??= []).push({ type, message });
}

export function takeFlashes(): Flash[] {
    if (onlyAhead()) return [];   // they wait for a page that is really opened
    const all = session().flash ?? [];
    delete session().flash;
    return all;
}

/** Keeps what was sent, so that a form can be filled in again after an error. */
export const rememberOld = (values: Record<string, string>): void => { session().old = values; };
export const old = (name: string, otherwise = ''): string => session().old?.[name] ?? otherwise;
export const clearOld = (): void => { delete session().old; };

// ---------------------------------------------------------------------------
// The answers
// ---------------------------------------------------------------------------
/** The form was sent by src/page/forms.ts, which waits for one of the answers above. */
export const formRequest = (): boolean => isPost() && ctx().header('x-finote-form') !== '';

export function formJson(status: number, answer: object): never {
    return answerJson(status, { finote: 1, ...answer });
}

/** The end of a form's handler, instead of a redirect. */
export async function formAnswer(go: string): Promise<never> {
    const { errors, claimed, said, fix } = now();
    if (!errors.length && !claimed && !said) {
        // The handler had nothing to do and nothing to say: what the form belongs to is gone.
        errors.push(t('Nothing was saved: this is no longer in Finlora. It may have been deleted on another device.'));
    }
    if (errors.length) {
        // It could have been saved, but then wasn't. Or it was sent twice at the same moment, and the other one did it.
        if (claimed) await q('DELETE FROM form_keys WHERE user_id = ? AND form_key = ?', [await userId(), formOnce()]);
        else await formRepeated();
        formJson(422, { error: errors.join(' '), ...(fix && { fix }) });
    }
    return formJson(200, { go, say: takeFlashes() });
}

/** The end of a form whose handler has thrown a Refused. */
export function refused({ message, fix }: Refused): Promise<never> {
    flash('error', message);
    now().fix = fix;
    return redirectBack();
}

/** Before a form's handler starts. good: its form key is the one of this sign-in. */
async function formCheck(good: boolean): Promise<void> {
    const from = ctx().header('x-finote-who');
    if (from && !await userId()) formJson(401, { login: '/login' });
    if (from !== await who()) formJson(409, { other: 1 });
    if (!good) formJson(419, { key: csrfToken() });
    await formRepeated();
}

/** Tells the forms and notes of this account from those of others who use the same browser. Says nothing about the person. */
export async function who(): Promise<string> {
    const user = await currentUser();
    return user ? sha256(`finote who ${user.id} ${user.created_at}`).slice(0, 16) : '';
}

/** The form's own key, '' when it has none. */
function formOnce(): string {
    const key = ctx().form._once ?? '';
    return /^[0-9a-f]{32}$/.test(key) ? key : '';
}

/** What is in the form, as a hash: tells a form that is sent again from one that was changed first. (Never of a password.) */
function formContent(): string {
    const said = (text: string) => `s:${Buffer.byteLength(text)}:"${text}";`;
    const names = Object.keys(ctx().form).filter((name) => !name.startsWith('_') && !name.includes('password')).sort();
    return sha256(`a:${names.length}:{${names.map((name) => said(name) + said(ctx().form[name])).join('')}}`).slice(0, 32);
}

/**
 * Was this very form saved already? Then this is the answer, and nothing is saved again.
 */
async function formRepeated(): Promise<void> {
    const id = await userId();
    if (!formOnce() || !id) return;
    const saved = await scalar('SELECT detail FROM form_keys WHERE user_id = ? AND form_key = ?', [id, formOnce()]);
    if (saved === null) return;
    if (saved !== formContent()) formJson(422, { error: t('This was already saved before you changed it. Look it up in Finlora and change it there.') });
    now().errors.length = 0;
    if (!session().flash?.length) flash('success', t(input('action').startsWith('delete') ? 'Deleted.' : 'Saved.'));
    await redirectBack();
}

class FormSavedBefore extends Error {}

/**
 * Runs what a form writes: all of it or nothing (a transaction), and once, however often the form arrives. Two that arrive
 * together wait for each other at the INSERT, and the later one saves nothing.
 */
export async function saveOnce<T>(write: () => Promise<T>): Promise<T> {
    const key = formOnce(), id = await userId();
    try {
        const result = await transaction(async () => {
            if (key) {
                try {
                    await q('INSERT INTO form_keys (user_id, form_key, detail, created_at) VALUES (?, ?, ?, ?)', [id, key, formContent(), nowText()]);
                } catch (e) {
                    throw alreadyThere(e) ? new FormSavedBefore() : e;
                }
                if (randomInt(100) === 0) {   // tidy up: no browser asks for these any more
                    await q("DELETE FROM form_keys WHERE user_id = ? AND form_key NOT IN ('notes', 'changed') AND created_at < ?", [id, nowText(-REMEMBER_DAYS * 86400)]);
                }
            }
            return write();
        });
        now().claimed = key !== '';
        return result;
    } catch (e) {
        if (e instanceof FormSavedBefore) await formRepeated();
        throw e;
    }
}

/**
 * saveOnce() for everything that moves money: refused, with the reason, when an account would be left with less than nothing.
 * removes: the form deletes an entry.
 */
export async function saveMoney<T>(write: () => Promise<T>, removes = false): Promise<T> {
    const id = await userId();
    return saveOnce(() => withinBalances(id, write, removes));
}

/**
 * What is typed but not saved yet is kept on the device, locked with this random key of the account. Only a page that its owner
 * is signed in to gets the key, so on a shared computer nobody else can read it. '' when there is none: then nothing is kept.
 */
export async function noteKey(): Promise<string> {
    const id = await userId(), kept = session().noteKey;
    if (!id) return '';
    if (kept?.[0] === id) return kept[1];
    const find = (): Promise<string | null> => scalar("SELECT detail FROM form_keys WHERE user_id = ? AND form_key = 'notes'", [id]);
    let key = await find();
    if (!key) {   // (another page of the same person may be a moment earlier)
        await q("INSERT INTO form_keys (user_id, form_key, detail, created_at) VALUES (?, 'notes', ?, ?) ON CONFLICT DO NOTHING", [id, randomBytes(32).toString('base64url'), nowText()]);
        key = await find();
    }
    session().noteKey = [id, key ?? ''];
    return key ?? '';
}

// ---------------------------------------------------------------------------
// Changes that show up by themselves on every open page (src/page/live.ts)
// ---------------------------------------------------------------------------
/**
 * Something of this account was saved, changed or deleted, by a form or by an AI app: its pages that are open on another device
 * or in another tab hear it at once (live.ts). One row per account, form_key 'changed', holds a random mark that is another one
 * after every change. Saving never depends on it.
 */
export async function markChanged(id: number): Promise<void> {
    const mark = randomBytes(16).toString('hex');
    try {
        await q(`INSERT INTO form_keys (user_id, form_key, detail, created_at) VALUES (?, 'changed', ?, ?)
                 ON CONFLICT (user_id, form_key) DO UPDATE SET detail = EXCLUDED.detail, created_at = EXCLUDED.created_at`, [id, mark, nowText()]);
        announce(id, mark);
    } catch (e) {
        if (!isDbError(e)) throw e;
        console.error('Finlora forms: ' + e.message);
    }
}

/** The end of every form of the app's pages (redirect()). When it was refused, nothing has changed. */
export async function formSaved(): Promise<void> {
    const id = session().userId;   // (nobody any more after "Delete my account")
    if (id && ctx().app && !now().errors.length) await markChanged(id);
}

const changedMark = async (id: number): Promise<string> => await scalar("SELECT detail FROM form_keys WHERE user_id = ? AND form_key = 'changed'", [id]) ?? '';

/**
 * What a page has seen: its account, the mark, the day ("today" and "yesterday" are other days tomorrow) and the version of
 * Finlora: a page that is open when a new one starts fetches itself. requireLogin() asks for it before the page reads its
 * figures: what is saved in between then counts as new.
 */
export async function seenNow(id: number): Promise<string> {
    let mark = await changedMark(id);
    if (!mark) {
        await markChanged(id);
        mark = await changedMark(id);
    }
    return mark && `${id}-${mark}-${today()}-${VERSION}`;
}

/** Is a page that has seen this still up to date? Without the right mark the answer is always no, whoever asks. */
export async function stillSeen(seen: string): Promise<boolean> {
    const [, id, mark, rest] = /^(\d{1,9})-([0-9a-f]{32})-([\w.-]+)$/.exec(seen) ?? [];
    return rest === `${today()}-${VERSION}` && sameText(await changedMark(Number(id)), mark);
}
