/** Two short answers for programs. No session, no cookie, and nothing about anybody. */
import { Answer, answerJson, ctx } from '../ctx.ts';
import { scalar } from '../db.ts';
import { stillSeen } from '../forms.ts';

/**
 * /health: does Finlora run, and does it reach its database? For whoever watches the site, for the apps (src/desktop/main.ts, app.ts),
 * and for the page behind the short link, which is on another address (firebase-link/): so any page may read the answer.
 */
export async function health(): Promise<Answer> {
    const good = await scalar('SELECT 1').then(() => true, () => false);
    return new Answer(good ? 200 : 503, good ? 'ok\n' : 'database unavailable\n', { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
}

/**
 * /changes: has anything changed since this page was sent, Finlora itself included? A page asks it every few seconds when it has no line to the server
 * (live.ts), and after a "yes" it fetches itself again and shows what is new.
 *
 * X-Finote-Seen: what the page has seen (its meta "seen"). Only who has the account's current mark, 32 random digits that are
 * other ones after every change, ever gets a "no".
 */
export async function changes(): Promise<never> {
    const seen = await stillSeen(ctx().header('x-finote-seen')).catch(() => null);
    return seen === null ? answerJson(503, { finote: 0 }) : answerJson(200, { finote: 1, changed: seen ? 0 : 1 });
}
