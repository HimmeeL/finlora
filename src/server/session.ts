/**
 * What the server remembers of a browser between two requests: who is signed in there, its form key, a message for the next
 * page. The browser only gets a random name for it, in a cookie that scripts can't read.
 *
 * It is kept in memory, so it is gone when the server restarts (a new version, or a quiet quarter of an hour on Render's free
 * plan). Nobody notices: the other cookie, the one of auth.ts, signs the browser in again by itself.
 */
import { randomBytes } from 'node:crypto';
import { ctx, setCookie, type Session } from './ctx.ts';

const COOKIE = 'finote_session';
export const SESSION_IDLE = 7200;    // a sign-in ends after 2 hours without activity
export const SESSION_MAX = 43200;    // and 12 hours after it began, whatever happens (with "Remember me" a new one then starts by itself)
const MOST = 20_000;                 // browsers at a time; beyond that the one that was away longest is forgotten

const all = new Map<string, { kept: Session; at: number }>();   // the ones used last are at the end

/** This browser's. Nothing is kept, and no cookie is sent, as long as nothing is written into it. */
export function session(): Session {
    const c = ctx();
    if (!c.session) {
        const id = c.cookies[COOKIE] ?? '', found = all.get(id);
        if (found && Date.now() - found.at < SESSION_IDLE * 1000) c.sessionId = id;
        c.session = c.sessionId ? found!.kept : {};
    }
    return c.session;
}

/** After signing in: the same content under a new name, so that a name somebody planted before is worth nothing. */
export function renewSession(): void {
    session();
    all.delete(ctx().sessionId);
    ctx().sessionId = '';
}

export function endSession(): void {
    renewSession();
    ctx().session = {};
}

/** At the end of a request: written down, with a name and a cookie if it is a new one. */
export function keepSession(): void {
    const c = ctx();
    if (!c.session) return;
    if (!Object.values(c.session).some((v) => v !== undefined)) {
        all.delete(c.sessionId);
        if (c.cookies[COOKIE] !== undefined) setCookie(COOKIE, '', -1);
        return;
    }
    if (!c.sessionId) {
        c.sessionId = randomBytes(24).toString('hex');
        setCookie(COOKIE, c.sessionId, 0);
    }
    all.delete(c.sessionId);
    all.set(c.sessionId, { kept: c.session, at: Date.now() });
    if (all.size > MOST) all.delete(all.keys().next().value!);
}

setInterval(() => {
    for (const [id, { at }] of all) {
        if (Date.now() - at < SESSION_IDLE * 1000) break;   // (all others were used later)
        all.delete(id);
    }
}, 600_000).unref();
