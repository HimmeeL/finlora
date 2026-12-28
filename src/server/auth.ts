/**
 * Who is signed in: passwords, sign-in and sign-out, usernames, and "Remember me".
 */
import { argon2, createHmac, randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import { config } from './config.ts';
import { ctx, input, isHttps, isPost, passOn, perRequest, setCookie } from './ctx.ts';
import { DbUnavailable, q, row, scalar, type Row } from './db.ts';
import { flash, formJson, formRequest, sameText, seenNow, sha256 } from './forms.ts';
import { t } from './i18n.ts';
import { endSession, renewSession, session, SESSION_IDLE, SESSION_MAX } from './session.ts';
import { nowText, secondsOf, textOf, unixTime } from './time.ts';
import { redirect } from './web.ts';

/** "Remember me" lasts until Sign out: use moves its end 400 days ahead again (the longest a browser keeps a cookie). */
export const REMEMBER_DAYS = 400;

// ---------------------------------------------------------------------------
// Passwords
// ---------------------------------------------------------------------------
// They are kept as Argon2id (19 MB, two rounds: what OWASP asks at least, and what a small server can do at once), written the
// way everybody writes it: $argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>
const COST = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 };
const hash = promisify(argon2);
const short = (bytes: Buffer): string => bytes.toString('base64').replace(/=+$/, '');

export async function keepPassword(password: string): Promise<string> {
    const nonce = randomBytes(16);
    return `$argon2id$v=19$m=${COST.memory},t=${COST.passes},p=${COST.parallelism}$${short(nonce)}$${short(await hash('argon2id', { message: password, nonce, ...COST }))}`;
}

export async function rightPassword(password: string, kept: string): Promise<boolean> {
    const m = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([\w+/]+)\$([\w+/]+)$/.exec(kept);
    if (!m) return false;
    const [memory, passes, parallelism] = m.slice(1, 4).map(Number), its = Buffer.from(m[5], 'base64');
    return sameText(short(await hash('argon2id', { message: password, nonce: Buffer.from(m[4], 'base64'), memory, passes, parallelism, tagLength: its.length })), m[5]);
}
/** Was it kept with less work than today's? Then it is kept again at the next sign-in. */
export const weakPassword = (kept: string): boolean => !kept.startsWith(`$argon2id$v=19$m=${COST.memory},t=${COST.passes},p=${COST.parallelism}$`);
/** Compared where there is no such user, so that the answer takes as long as for a wrong password. */
export const PASSWORD_OF_NOBODY = '$argon2id$v=19$m=19456,t=2,p=1$VHEya3hpei85WDRDVFdmbg$/eL0Z0nwAcV5gUc5Eb/F14mwlpBLbQHyTqQ/r+n7CnE';
/** Why this can't be a new password, or null when it can. again: what was typed into the second field. */
export function newPasswordError(password: string, again = password): string | null {
    if ([...password].length < 8 || Buffer.byteLength(password) > 72) return t('Use 8 to 72 characters for the password.');
    return password === again ? null : t("The two passwords don't match.");
}
/** False for an account made with Google that has no password yet (a marker starting with "!" is stored). */
export const hasPassword = (kept: string): boolean => kept !== '' && !kept.startsWith('!');

/**
 * Ties a sign-in to this database and to the user's current password: changing or resetting the password signs out every other
 * device, and a sign-in at another copy of Finlora (e.g. a test server on the same computer) is never accepted here.
 */
const fingerprint = (id: number, password: string): string => {
    const { host, port, name, user } = config.db;
    return sha256(['pgsql', host, port, name, user, id, password].join('|'));
};
/** The password of an account, as it is kept. */
export const passwordOf = async (id: number): Promise<string> => await scalar('SELECT password FROM users WHERE id = ?', [id]) ?? '';

// ---------------------------------------------------------------------------
// The visitor
// ---------------------------------------------------------------------------
export interface User { id: number; fullname: string; email: string; theme: string; created_at: string; last_login_at: string | null }
const userOf = ({ id, fullname, email, theme, created_at, last_login_at }: Row): User => ({ id, fullname, email, theme, created_at, last_login_at });

const visitor = perRequest(async (): Promise<User | null> => {
    const s = session(), now = unixTime();
    if (s.userId) {
        const found = await row('SELECT id, fullname, email, theme, created_at, last_login_at, password FROM users WHERE id = ?', [s.userId]);
        const live = now - (s.seenAt ?? 0) <= SESSION_IDLE && now - (s.loginAt ?? 0) <= SESSION_MAX;
        if (found && live && sameText(fingerprint(s.userId, found.password), s.authFp ?? '')) {
            s.seenAt = now;
            await rememberInUse(now);
            return userOf(found);
        }
    }
    for (const what of ['userId', 'authFp', 'loginAt', 'seenAt', 'remember'] as const) delete s[what];
    return await rememberTry(rememberResume) ?? null;   // the server restarted, or "Remember me": this browser is signed in again
});
export const currentUser = (): Promise<User | null> => visitor();
/** 0 when nobody is signed in. */
export const userId = async (): Promise<number> => (await currentUser())?.id ?? 0;

/** For the app's pages: who isn't signed in goes to the sign-in page. */
export async function requireLogin(): Promise<User> {
    const user = await currentUser();
    if (!user) {
        if (formRequest()) formJson(401, { login: '/login' });
        if (ctx().header('referer')) flash('info', t('Sign in to continue.'));   // (the app opened while signed out: the sign-in page says it by itself)
        return redirect('/login');
    }
    if (!isPost()) ctx().seen = await seenNow(user.id);   // before the page reads anything (forms.ts)
    return user;
}

/** For the sign-in pages: who is signed in already goes on. */
export async function guestOnly(): Promise<void> {
    if (await currentUser()) await redirectAfterLogin();
}

/**
 * Where a sign-in goes: the Dashboard, or back to the page that sent the visitor to sign in first (for 30 minutes): an AI app's
 * "Allow access" (pages/authorize.ts), or the Windows app (pages/download.ts).
 */
export async function redirectAfterLogin(): Promise<never> {
    const next = session().afterLogin;
    delete session().afterLogin;
    return redirect(next && unixTime() - next.at < 1800 ? next.path : '/dashboard');
}

/** After a password change: this browser stays signed in, every other one is signed out. */
export async function refreshSessionAuth(id: number): Promise<void> {
    const s = session(), remembered = !!s.remember;
    renewSession();
    s.authFp = fingerprint(id, await passwordOf(id));
    s.seenAt = unixTime();
    // "Remember me" tokens made with the old password stop working everywhere; this device gets a new one.
    await forgetEverywhere(id);
    await rememberTry(() => rememberIssue(id, remembered));
}

/** Password changed or reset: no other device stays signed in, and AI apps have to connect again (ai.ts). */
export async function forgetEverywhere(id: number): Promise<void> {
    await rememberTry(() => q('DELETE FROM remember_tokens WHERE user_id = ?', [id]));
    await rememberTry(() => q('DELETE FROM ai_grants WHERE user_id = ?', [id]));
}

export async function loginUser(id: number, remember = false): Promise<void> {
    await rememberTry(rememberForget);   // a token this browser kept from an earlier sign-in stops working
    renewSession();
    const s = session(), now = unixTime();
    delete s.csrf;   // a new form key for the signed-in browser
    Object.assign(s, { userId: id, authFp: fingerprint(id, await passwordOf(id)), loginAt: now, seenAt: now });
    await q('UPDATE users SET last_login_at = ? WHERE id = ?', [nowText(), id]);
    await rememberTry(() => rememberIssue(id, remember));
}

export async function logoutUser(): Promise<void> {
    await rememberTry(rememberForget);   // Sign out also ends "Remember me" on this device
    endSession();
}

// ---------------------------------------------------------------------------
// Usernames
// ---------------------------------------------------------------------------
// A short name to sign in with instead of a long email address. They have a table of their own, so an account made without one
// simply has none until its owner picks one in Settings. Kept in small letters; never an "@", so a username can't be mistaken
// for someone's email address.
const USERNAME_RULE = /^(?=.*[a-z0-9])[a-z0-9._]{3,20}$/;
const EMAIL_RULE = /^(?=.{3,150}$)[a-z0-9!#$%&'*+/=?^_`{|}~-]{1,64}(\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+(?!\d+$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/i;
export const validEmail = (text: string): boolean => EMAIL_RULE.test(text) && text.indexOf('@') <= 64;

/** What was typed as a username, ready to keep. (Only A-Z are made small: a sign that merely looks like a letter is refused.) */
export const usernameTyped = (): string => input('username').replace(/[A-Z]/g, (big) => big.toLowerCase());
/** Why this username can't be used, or null when it can. id: the account it is for (0: a new one). */
export async function usernameError(name: string, id = 0): Promise<string | null> {
    if (!USERNAME_RULE.test(name)) return t('Use 3 to 20 letters, numbers, dots, or underscores.');
    const owner = await scalar('SELECT user_id FROM usernames WHERE username = ?', [name]);
    return owner && owner !== id ? t('That username is taken. Try another one.') : null;
}
/** The username of an account, '' when it has none. */
export const usernameOf = async (id: number): Promise<string> => await scalar('SELECT username FROM usernames WHERE user_id = ?', [id]) ?? '';
/** Set or change it, or take it away with ''. Ask usernameError() first. */
export async function saveUsername(id: number, name: string): Promise<void> {
    await q('DELETE FROM usernames WHERE user_id = ?', [id]);
    if (name) await q('INSERT INTO usernames (user_id, username, created_at) VALUES (?, ?, ?)', [id, name, nowText()]);
}

/** Could this be an email address or a username at all? (Both in small letters.) */
export const loginLooksRight = (login: string): boolean => login.includes('@') ? validEmail(login) : USERNAME_RULE.test(login);
/** The account behind what was typed at sign-in, an email address or a username; null when there is none. */
export const userByLogin = (login: string): Promise<Row | null> => login.includes('@')
    ? row('SELECT * FROM users WHERE email = ?', [login])
    : row('SELECT u.* FROM usernames n JOIN users u ON u.id = n.user_id WHERE n.username = ?', [login]);

// ---------------------------------------------------------------------------
// "Remember me": stay signed in on this device until Sign out
// ---------------------------------------------------------------------------
// The browser keeps a random "selector.validator" in an HttpOnly cookie. The database keeps the selector and only the SHA-256
// hash of the validator, so a copy of the table can't sign anyone in. A token stops working on Sign out and when the password is
// changed or reset (it is tied to the password like a session). It has no fixed end: using it, at most once a day, moves its end
// REMEMBER_DAYS days ahead again. Only a device left unused for that long has to sign in again.
//
// Without "Remember me" the browser gets a token too, a short one: the website's server restarts after every quiet and forgets
// who was signed in, and nobody should have to sign in again (with a form half filled in) because of that. It ends exactly like
// the sign-in it belongs to: when the browser is closed, SESSION_IDLE after the last use, and SESSION_MAX after the start.

/**
 * Remember me is a convenience: if its database work fails, signing in and out still work (the error is logged). Failing is
 * safe: a token that can't be checked signs nobody in, and tokens of an old password never pass the password check even if they
 * couldn't be deleted. Only when the database can't be reached at all does the page say so: nobody is signed out by that.
 */
async function rememberTry<T>(work: () => Promise<T>): Promise<T | null> {
    try {
        return await work();
    } catch (e: any) {
        passOn(e);
        if (e instanceof DbUnavailable) throw e;
        console.error('Finlora remember-me: ' + e.message);
        return null;
    }
}

/** __Host-: over HTTPS the browser accepts this cookie only from this exact site. */
const cookieName = (): string => (isHttps() ? '__Host-' : '') + 'finote_remember';
/** [selector, validator] from this browser's cookie, or null. */
const token = (): string[] | null => /^([a-f0-9]{24})\.([a-f0-9]{64})$/.exec(ctx().cookies[cookieName()] ?? '')?.slice(1) ?? null;
const dropCookie = (): void => { if (ctx().cookies[cookieName()] !== undefined) setCookie(cookieName(), '', -1); };

/**
 * The form key (CSRF token) of a signed-in browser. It is made from the secret half of its cookie, so it is the same again after
 * the server restarted and forgot the session: what was being typed meanwhile can still be saved. Pages show only this hash; the
 * secret can't be worked out from it, and nobody without the secret can make it.
 */
const formKey = (validator: string): string => createHmac('sha256', validator).update('finote form key').digest('hex');

/** Give this browser a token for the signed-in user. long: "Remember me", until Sign out; otherwise see above. */
async function rememberIssue(id: number, long: boolean): Promise<void> {
    const selector = randomBytes(12).toString('hex'), validator = randomBytes(32).toString('hex');
    const lasts = long ? REMEMBER_DAYS * 86400 : SESSION_MAX;
    await q('INSERT INTO remember_tokens (user_id, selector, validator_hash, fp, expires_at, last_used_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id, selector, sha256(validator), fingerprint(id, await passwordOf(id)), nowText(lasts), nowText(), nowText()]);
    setCookie(cookieName(), `${selector}.${validator}`, long ? lasts : 0);
    Object.assign(session(), { remember: long, tokenAt: unixTime(), csrf: formKey(validator) });
    // Tidy up: tokens past their date, and any beyond the 10 newest of this account (of each kind, so that signing in on other
    // computers never signs out a phone that is remembered).
    await q('DELETE FROM remember_tokens WHERE expires_at < ?', [nowText()]);
    const kind = `user_id = ? AND expires_at ${long ? '>' : '<='} ?`, day = nowText(86400);
    const cut = await scalar(`SELECT id FROM remember_tokens WHERE ${kind} ORDER BY id DESC LIMIT 1 OFFSET 9`, [id, day]);
    if (cut) await q(`DELETE FROM remember_tokens WHERE ${kind} AND id < ?`, [id, day, cut]);
}

/** A short token is as old as the last use of its sign-in; that is written down every 10 minutes. */
async function rememberInUse(now: number): Promise<void> {
    const s = session(), its = token();
    if (its && s.remember === false && now - (s.tokenAt ?? 0) >= 600) {
        s.tokenAt = now;
        await rememberTry(() => q('UPDATE remember_tokens SET last_used_at = ? WHERE selector = ?', [nowText(), its[0]]));
    }
}

/**
 * No signed-in session, but maybe a token (the cookie): when it is good, this browser is signed in again with a new session.
 */
async function rememberResume(): Promise<User | null> {
    const its = token();
    if (!its) {
        dropCookie();   // a cookie that isn't a token at all
        return null;
    }
    const [selector, validator] = its, now = unixTime();
    const found = await row(`SELECT t.id AS token_id, t.user_id, t.validator_hash, t.fp, t.expires_at, t.last_used_at, t.created_at AS issued_at, u.password,
                                    u.id, u.fullname, u.email, u.theme, u.created_at, u.last_login_at
                               FROM remember_tokens t JOIN users u ON u.id = t.user_id WHERE t.selector = ?`, [selector]);
    const ends = secondsOf(found?.expires_at), used = secondsOf(found?.last_used_at), issued = secondsOf(found?.issued_at);
    const brief = ends - issued <= SESSION_MAX;
    const good = found && sameText(found.validator_hash, sha256(validator)) && ends > now
        && ends <= now + REMEMBER_DAYS * 86400 + 3600   // never further away than a renewal can put it
        && (!brief || used >= now - SESSION_IDLE - 600)
        && sameText(found.fp, fingerprint(found.user_id, found.password));
    if (!good) {
        dropCookie();
        if (found) await q('DELETE FROM remember_tokens WHERE id = ?', [found.token_id]);   // wrong, too old, or an old password
        return null;
    }
    if (brief) {
        await q('UPDATE remember_tokens SET last_used_at = ? WHERE id = ?', [nowText(), found.token_id]);
    } else if (!(used >= now - 86400)) {
        // In use: once a day the end moves REMEMBER_DAYS days ahead again, in the database and in the cookie.
        await q('UPDATE remember_tokens SET last_used_at = ?, expires_at = ? WHERE id = ?', [nowText(), textOf(now + REMEMBER_DAYS * 86400), found.token_id]);
        setCookie(cookieName(), `${selector}.${validator}`, REMEMBER_DAYS * 86400);
    }
    renewSession();
    Object.assign(session(), { userId: found.user_id, authFp: found.fp, loginAt: brief ? issued : now, seenAt: now, tokenAt: now, remember: !brief, csrf: formKey(validator) });
    return userOf(found);
}

/** This browser's token stops working and its cookie goes (Sign out, a new sign-in). */
async function rememberForget(): Promise<void> {
    const its = token();
    dropCookie();   // first, so that the cookie goes even if the database can't be reached
    delete session().remember;
    if (its) await q('DELETE FROM remember_tokens WHERE selector = ? AND validator_hash = ?', [its[0], sha256(its[1])]);
}
