/**
 * Finlora for Windows (desktop/): the front page and Settings -> App download Finlora-Setup.exe here. The installed app asks here
 * whether there is a newer one (?news), and then fetches it by itself.
 *
 * Only for people who are signed in, and counted: Render's free plan includes 5 GB of traffic a month and the file is almost
 * 100 MB, so the downloads must leave enough for the pages themselves.
 */
import { WINDOWS_SETUP, windowsApp } from '../apps.ts';
import { currentUser } from '../auth.ts';
import { answerJson, ctx } from '../ctx.ts';
import { insertId, q, scalar } from '../db.ts';
import { flash } from '../forms.ts';
import { t } from '../i18n.ts';
import { session } from '../session.ts';
import { nowText, today, unixTime } from '../time.ts';
import { Download, redirect } from '../web.ts';

const PER_MONTH = 40;   // everybody together, about 4 of the 5 GB
const PER_DAY = 3;      // each person
const SETTINGS = '/settings?tab=app';

export async function download(): Promise<Download> {
    const user = await currentUser(), app = windowsApp();
    if ('news' in ctx().query) return user && app ? answerJson(200, app) : answerJson(404, {});
    if (!user) {
        session().afterLogin = { path: SETTINGS, at: unixTime() };
        flash('info', t('Sign in first, then download the app.'));
        return redirect('/login');
    }
    const no = app ? await tooMany('#app ' + user.id) : t('The app is not here right now.');
    if (!no) return new Download(WINDOWS_SETUP, 'Finlora-Setup.exe');
    flash('error', no);
    return redirect(SETTINGS);
}

/** Counts this download (table login_attempts, see limits.ts), or says why there can't be another one now. */
async function tooMany(me: string): Promise<string | null> {
    // This one is written down first and then counted with the others, so that many at the same moment can't slip through.
    const id = await insertId("INSERT INTO login_attempts (email, ip, attempted_at) VALUES (?, '', ?)", [me, nowText()]);
    const mine: number = await scalar('SELECT COUNT(*) FROM login_attempts WHERE email = ? AND attempted_at > ?', [me, nowText(-86400)]);
    const all: number = await scalar("SELECT COUNT(*) FROM login_attempts WHERE email LIKE '#app %' AND attempted_at >= ?", [today().slice(0, 8) + '01']);
    const no = mine > PER_DAY ? t('You downloaded the app {n} times today. Look among your downloads, or try again tomorrow.', { n: PER_DAY })
        : all > PER_MONTH ? t("This month's downloads are used up. The app is back on the 1st; until then Finlora works the same in your browser.") : null;
    if (no) await q('DELETE FROM login_attempts WHERE id = ?', [id]);
    return no;
}
