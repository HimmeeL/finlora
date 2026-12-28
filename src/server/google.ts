/**
 * "Sign in with Google": OpenID Connect, authorization code flow with PKCE. No extra libraries.
 *
 * 1. startGoogle(): a random state, nonce and PKCE verifier are kept in the session, and the browser goes to Google's sign-in
 *    page.
 * 2. Google sends the browser back to /auth/google.php with a one-time code. googleAnswer() checks the state, then swaps the
 *    code for an ID token directly with Google (server to server, over HTTPS, with the client secret and the PKCE verifier, so
 *    the token comes from Google itself), and checks its issuer, audience, expiry and nonce, and that Google verified the email
 *    address.
 *
 * Accounts: a Google account is known by its "sub" (an ID that never changes) and is connected to at most one Finlora account
 * (table google_accounts).
 * - A connected Google account: signed in.
 * - An email Finlora doesn't know: a new Finlora account, without a password (one can be set later).
 * - An email that already has a Finlora account: NOT signed in by Google alone. The owner signs in with the password once and
 *   Google is then connected. Finlora doesn't check emails at sign-up, so someone could have made an account with another
 *   person's address earlier; this way that account can't catch the real owner (who would otherwise type their money data into it).
 * - Connecting one in Settings: the Google account with the same email right away, one with another email only with the
 *   password. From then on it signs in here, and a check with it counts like the password (onlyYou() in pages/settings/you.ts), so
 *   nobody may add theirs on a laptop that was left open.
 *
 * Settings: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (README: Sign in with Google). Without them no Google button is shown.
 */
import { createHash, randomBytes } from 'node:crypto';
import { hasPassword, loginUser, passwordOf, redirectAfterLogin, userId, validEmail } from './auth.ts';
import { config, testServer } from './config.ts';
import { Answer, ctx, cut, origin, url, type Flash } from './ctx.ts';
import { insertId, isDbError, q, row, scalar, transaction } from './db.ts';
import { seedUserDefaults } from './entries.ts';
import { flash, sameText } from './forms.ts';
import { html, raw, type Html } from './html.ts';
import { fromJson, http } from './http.ts';
import { t } from './i18n.ts';
import { noteTry, triedHere } from './limits.ts';
import { session } from './session.ts';
import { nowText, unixTime } from './time.ts';
import { redirect } from './web.ts';

const TRIP = 600;     // seconds to finish on Google's page
const WAIT = 1800;    // seconds to sign in with the password after Google found an existing account
const FRESH = 600;    // seconds a check with Google counts instead of the password (Settings)

/** Where a Google button stands, to come back there: the page, and in Settings its tab and card. */
export interface Place { page: 'login' | 'signup' | 'settings'; tab?: string; card?: string }
/** One way to Google's sign-in page and back. */
export interface Trip { place: Place; remember: boolean; uid: number; nonce: string; verifier: string; back: string; at: number }
/** A Google account, checked. */
interface Its { sub: string; email: string; name: string }
/** One that waits for a password. uid: the signed-in person who wants to connect it; 0: its email has a Finlora account already. */
export interface Waiting { sub: string; email: string; uid: number; at: number }

const { clientId, clientSecret } = config.google, test = testServer('google');
const SIGN_IN_PAGE = (test || 'https://accounts.google.com') + '/o/oauth2/v2/auth', TOKENS = test ? test + '/token' : 'https://oauth2.googleapis.com/token';
/** Is it set up? */
export const googleReady = /^[\w.-]+\.apps\.googleusercontent\.com$/.test(clientId) && clientSecret.length >= 10;

// ---------------------------------------------------------------------------
// To Google and back
// ---------------------------------------------------------------------------
/** Off to Google's sign-in page. */
export async function startGoogle(place: Place, remember = false): Promise<never> {
    const here = origin();
    if (!googleReady || !here) return goBack(place, 'error', t("Sign in with Google isn't available right now."));
    const uid = await userId(), s = session(), state = randomBytes(16).toString('hex');
    const trip = { place, remember, uid, nonce: randomBytes(16).toString('hex'), verifier: randomBytes(48).toString('base64url'), back: here + '/auth/google.php', at: unixTime() };
    s.googleTrips = new Map([...s.googleTrips ?? []].slice(-2)).set(state, trip);   // a few at once, so two tabs (or a double click) still work
    return redirect(url(SIGN_IN_PAGE, {
        client_id: clientId, redirect_uri: trip.back, response_type: 'code', scope: 'openid email profile', state, nonce: trip.nonce,
        code_challenge: createHash('sha256').update(trip.verifier).digest('base64url'), code_challenge_method: 'S256', prompt: 'select_account',
        login_hint: place.page === 'settings' ? (await googleOf(uid))?.email : null,   // the connected Google account comes first
    }));
}

/**
 * /auth/google.php: Google sends the browser back here. This exact address is listed in Google Cloud, so it keeps its old name.
 *
 * The Windows app (src/desktop/main.ts) asks Google in the normal browser and puts ".app.<port>" behind the state. This browser
 * then hands the answer to the app on the same computer, and the app opens it here again: only its window has the session that
 * knows the state, so nobody else can use the answer.
 */
export async function googleAnswer(): Promise<never> {
    const { query } = ctx(), app = /^([0-9a-f]{32})\.app\.(\d{4,5})$/.exec(query.state ?? '');
    if (app && Number(app[2]) >= 1024 && Number(app[2]) <= 65535) {
        throw new Answer(302, '', { Location: url(`http://127.0.0.1:${app[2]}/google`, { ...query, state: app[1] }), 'Referrer-Policy': 'no-referrer' });
    }
    const trips = session().googleTrips, trip = trips?.get(query.state ?? ''), again = "Google sign-in didn't work. Please try again.";
    trips?.delete(query.state ?? '');   // used up, whatever happens next
    if (!trip || unixTime() - trip.at > TRIP) return goBack(trip?.place ?? { page: await userId() ? 'settings' : 'login' }, 'error', t('That Google sign-in expired. Please try again.'));
    if (query.error === 'access_denied') return goBack(trip.place, 'info', t('Google sign-in was cancelled.'));
    const its = !query.error && query.code && query.code.length <= 2048 ? await ask(query.code, trip) : null;
    if (!its) return goBack(trip.place, 'error', t(again));
    return trip.place.page === 'settings' ? confirmed(trip, its) : signedIn(trip, its);
}

/** Swaps the code for the ID token and checks it. null: something about it is wrong; the log says what. */
async function ask(code: string, { verifier, back, nonce }: Trip): Promise<Its | null> {
    const { status, data } = await http(TOKENS, {
        seconds: 25, form: { code, client_id: clientId, client_secret: clientSecret, redirect_uri: back, grant_type: 'authorization_code', code_verifier: verifier } });
    const parts = typeof data?.id_token === 'string' ? data.id_token.split('.') : [], says = parts.length === 3 ? fromJson(Buffer.from(parts[1], 'base64url').toString()) : null;
    if (status !== 200 || !says) {
        console.error(`Finlora Google: sign-in failed (HTTP ${status}: ${String(data?.error ?? 'no ID token').slice(0, 80)})`);
        return null;
    }
    const wrong = wrongIn(says, nonce);
    if (wrong) {
        console.error(`Finlora Google: ID token refused (${wrong})`);
        return null;
    }
    const email: string = says.email.toLowerCase(), name = String(says.name ?? says.given_name ?? '').replace(/\s+/g, ' ').trim();
    return { sub: says.sub, email, name: cut(name || email.split('@')[0], 100) };
}

/** What isn't right in an ID token, or null. */
function wrongIn(says: any, nonce: string): string | null {
    const now = unixTime(), { iss, aud, azp, exp, iat, sub, email } = says;
    if (iss !== 'https://accounts.google.com' && iss !== 'accounts.google.com') return 'issuer';
    if (aud !== clientId && !(Array.isArray(aud) && aud.includes(clientId) && azp === clientId)) return 'audience';
    if (!Number.isInteger(exp) || exp < now - 300) return 'expired';
    if (!Number.isInteger(iat) || iat > now + 300) return 'issued later than now';
    if (typeof says.nonce !== 'string' || !sameText(nonce, says.nonce)) return 'nonce';
    if (typeof sub !== 'string' || !/^[\x21-\x7e]{1,255}$/.test(sub)) return 'subject';
    if (says.email_verified !== true && says.email_verified !== 'true') return 'email not verified by Google';
    return typeof email === 'string' && validEmail(email) ? null : 'email';
}

/** From the sign-in or sign-up page. */
async function signedIn({ place, remember }: Trip, its: Its): Promise<never> {
    const enter = async (uid: number, welcome: string): Promise<never> => {
        const s = session();
        delete s.googleWaits;
        delete s.googleTrips;
        await loginUser(uid, remember);
        s.googleOk = { uid, at: unixTime() };
        flash('success', welcome);
        return redirectAfterLogin();
    };
    const connected = await row('SELECT g.id, g.user_id, u.fullname FROM google_accounts g JOIN users u ON u.id = g.user_id WHERE g.google_sub = ?', [its.sub]);
    if (connected) {
        await q('UPDATE google_accounts SET email = ?, last_login_at = ? WHERE id = ?', [its.email, nowText(), connected.id]);
        return enter(connected.user_id, t('Welcome back, {name}.', { name: connected.fullname.split(' ')[0] }));
    }
    const owner = await scalar('SELECT id FROM users WHERE email = ?', [its.email]);
    if (owner) {
        if (await googleOf(owner)) return goBack(place, 'error', t('The Finlora account for this email is connected to a different Google account. Use that one, or your password.'));
        delete session().googleTrips;   // not connected yet: the owner signs in with the password once (see the top of this file)
        session().googleWaits = { sub: its.sub, email: its.email, uid: 0, at: unixTime() };
        return redirect('/login');
    }
    // A new Finlora account. It counts toward the same limit as the sign-up form.
    if (await triedHere('#signup') >= 50) return goBack(place, 'error', t('Too many sign-ups from this network. Try again in an hour.'));
    await noteTry('#signup');
    let made: number;
    try {
        made = await transaction(async () => {
            // No password yet: a marker that never matches one (hasPassword() is false).
            const uid = await insertId('INSERT INTO users (fullname, email, password) VALUES (?, ?, ?)', [its.name, its.email, '!google-' + randomBytes(16).toString('hex')]);
            await seedUserDefaults(uid);
            await keep(uid, its);
            return uid;
        });
    } catch (e) {   // the same Google account finishing twice at once: the other one won
        if (!isDbError(e)) throw e;
        console.error('Finlora Google: new account not made: ' + e.message);
        return goBack(place, 'error', t("Google sign-in didn't work. Please try again."));
    }
    return enter(made, t('Welcome to Finlora, {name}! Your Cash account and categories are ready.', { name: its.name.split(' ')[0] }));
}

/** From Settings (signed in): connects Google, or confirms with the connected Google account that it is really them. */
async function confirmed({ place, uid }: Trip, its: Its): Promise<never> {
    if (!uid || uid !== await userId()) return goBack({ page: 'login' }, 'error', t('Sign in first, then try again.'));
    const mine = await googleOf(uid);
    if (mine) {
        if (mine.google_sub !== its.sub) return goBack(place, 'error', t('Use the Google account connected to Finlora ({email}).', { email: mine.email }));
        await q('UPDATE google_accounts SET email = ?, last_login_at = ? WHERE user_id = ?', [its.email, nowText(), uid]);
        session().googleOk = { uid, at: unixTime() };
        return goBack(place, 'success', t('Confirmed with Google. You can go ahead now.'));
    }
    if (await scalar('SELECT COUNT(*) FROM google_accounts WHERE google_sub = ?', [its.sub])) return goBack(place, 'error', t('That Google account is already connected to another Finlora account.'));
    if (hasPassword(await passwordOf(uid)) && await scalar('SELECT email FROM users WHERE id = ?', [uid]) !== its.email) {
        // Another email than this account's: it waits for the password (see the top of this file).
        session().googleWaits = { sub: its.sub, email: its.email, uid, at: unixTime() };
        return goBack({ ...place, card: '' }, 'info', t('Type your Finlora password once to connect {email}.', { email: its.email }));
    }
    if (!await connectGoogle(uid, its)) return goBack(place, 'error', t("Google couldn't be connected. Please try again."));
    return goBack(place, 'success', t('Google is connected. Next time you can sign in with Google.'));
}

/** Back to the page the Google button was on, with a message. */
function goBack({ page, tab = '', card = '' }: Place, type: Flash['type'], message: string): Promise<never> {
    flash(type, message);
    if (page !== 'settings') return redirect('/' + page);
    return redirect(url('/settings', { tab: ['profile', 'hyperliquid'].includes(tab) ? tab : 'security' }) + (['set-password', 'clear-data', 'delete-account'].includes(card) ? '#' + card : ''));
}

// ---------------------------------------------------------------------------
// The connected Google account
// ---------------------------------------------------------------------------
/** The Google account connected to a Finlora account, or null. */
export const googleOf = async (uid: number): Promise<{ google_sub: string; email: string } | null> =>
    uid > 0 ? await row('SELECT google_sub, email FROM google_accounts WHERE user_id = ?', [uid]) as { google_sub: string; email: string } | null : null;

const keep = (uid: number, { sub, email }: Pick<Its, 'sub' | 'email'>): Promise<number> =>
    q('INSERT INTO google_accounts (user_id, google_sub, email, created_at, last_login_at) VALUES (?, ?, ?, ?, ?)', [uid, sub, email, nowText(), nowText()]);

/** Connects a Google account that was checked. False: one of the two has a connection already, or it didn't work. */
export async function connectGoogle(uid: number, its: Pick<Its, 'sub' | 'email'>): Promise<boolean> {
    try {
        if (await scalar('SELECT COUNT(*) FROM google_accounts WHERE google_sub = ? OR user_id = ?', [its.sub, uid])) return false;
        await keep(uid, its);
    } catch (e) {
        if (!isDbError(e)) throw e;
        console.error('Finlora Google: not connected: ' + e.message);
        return false;
    }
    delete session().googleWaits;
    session().googleOk = { uid, at: unixTime() };
    return true;
}

/** Was this browser checked with the connected Google account a moment ago? */
export function googleFresh(uid: number): boolean {
    const ok = session().googleOk;
    return !!ok && uid > 0 && ok.uid === uid && unixTime() - ok.at <= FRESH;
}

/** A Google account that waits for a password: the one from the sign-in page, or with uid the one this person wants to connect. */
export function googleWaiting(uid = 0): Waiting | null {
    const one = session().googleWaits;
    if (one && one.uid === uid && unixTime() - one.at <= WAIT) return one;
    delete session().googleWaits;
    return null;
}

/** After signing in with the password: connects the Google account that was waiting for that (only with the same email). */
export async function connectWaiting(uid: number, email: string): Promise<void> {
    const one = googleWaiting();
    delete session().googleWaits;
    if (one && one.email === email && await connectGoogle(uid, one)) flash('success', t('Google is connected. Next time you can sign in with Google.'));
}

// ---------------------------------------------------------------------------
// The button
// ---------------------------------------------------------------------------
/** Google's four-colour "G", unchanged (their branding guidelines). */
export const GOOGLE_G = raw('<svg viewBox="0 0 48 48" width="18" height="18" focusable="false" aria-hidden="true">'
    + '<path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>'
    + '<path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>'
    + '<path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>'
    + '<path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>');

/** It submits the form it stands in. In Settings that is another one (googleForm()), it is only as wide as it needs to be, and card is the card to come back to. */
export const googleButton = (label = t('Continue with Google')): Html => html`<button type="submit" class="btn-google" name="google" value="1" formnovalidate>${face(label)}</button>`;
export const googleButtonIn = (card = '1'): Html => html`<button type="submit" class="btn-google btn-google--inline" name="google" value="${card}" formnovalidate form="google-form">${face(t('Continue with Google'))}</button>`;
const face = (label: string): Html => html`<span class="btn-google__g">${GOOGLE_G}</span><span>${label}</span>`;
