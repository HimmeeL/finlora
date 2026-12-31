/**
 * The newest program for Windows (desktop/), only for the program itself: it asks here whether there is a newer one (?news), and then
 * fetches it. A browser doesn't get the file. Browsers and Windows warn about every program without a paid certificate, and nobody
 * needs it any more: the browser makes an app of the website (installHere() in apps.ts).
 *
 * Only for people who are signed in, and counted: Render's free plan includes 5 GB of traffic a month and the file is almost
 * 100 MB, so the downloads must leave enough for the pages themselves.
 */
import { inWindowsApp, WINDOWS_SETUP, windowsApp } from '../apps.ts';
import { currentUser } from '../auth.ts';
import { answerJson, ctx } from '../ctx.ts';
import { insertId, q, scalar } from '../db.ts';
import { nowText, today } from '../time.ts';
import { Download, redirect } from '../web.ts';

const PER_MONTH = 40;   // everybody together, about 4 of the 5 GB
const PER_DAY = 3;      // each person

export async function download(): Promise<Download> {
    const user = await currentUser(), app = windowsApp();
    if ('news' in ctx().query) return user && app ? answerJson(200, app) : answerJson(404, {});
    if (!user || !inWindowsApp()) return redirect(user ? '/settings?tab=app' : '/#app');
    return app && !await tooMany('#app ' + user.id) ? new Download(WINDOWS_SETUP, 'Finlora-Setup.exe') : answerJson(404, {});
}

/** Counts this download (table login_attempts, see limits.ts), unless there can't be another one now. */
async function tooMany(me: string): Promise<boolean> {
    // This one is written down first and then counted with the others, so that many at the same moment can't slip through.
    const id = await insertId("INSERT INTO login_attempts (email, ip, attempted_at) VALUES (?, '', ?)", [me, nowText()]);
    const mine: number = await scalar('SELECT COUNT(*) FROM login_attempts WHERE email = ? AND attempted_at > ?', [me, nowText(-86400)]);
    const all: number = await scalar("SELECT COUNT(*) FROM login_attempts WHERE email LIKE '#app %' AND attempted_at >= ?", [today().slice(0, 8) + '01']);
    const no = mine > PER_DAY || all > PER_MONTH;
    if (no) await q('DELETE FROM login_attempts WHERE id = ?', [id]);
    return no;
}
