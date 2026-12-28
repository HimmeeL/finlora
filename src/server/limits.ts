/**
 * How often something was tried lately (table login_attempts), so that nobody can guess passwords and codes here, or test which
 * emails have an account. What is counted stands in the column "email": what was typed at sign-in, or one of
 *   #signup   a new account        #reset   a code was asked for        #code   a wrong code        #app <user>   a download of the Windows app
 */
import { clientIp } from './ctx.ts';
import { q, scalar } from './db.ts';
import { nowText, today } from './time.ts';

/** How often from the visitor's network in the last hour. */
export const triedHere = (what: '#signup' | '#reset' | '#code'): Promise<number> =>
    scalar('SELECT COUNT(*) FROM login_attempts WHERE email = ? AND ip = ? AND attempted_at > ?', [what, clientIp(), nowText(-3600)]);

/**
 * Too many wrong passwords in the last 15 minutes: for this email or username, or from the visitor's network. It is counted for
 * what was typed. One count for an account's email and username together would tell a stranger that the two belong to each other.
 */
export async function tooManySignIns(login: string): Promise<boolean> {
    const since = nowText(-900);
    return await scalar('SELECT COUNT(*) FROM login_attempts WHERE email = ? AND attempted_at > ?', [login, since]) >= 8
        || await scalar("SELECT COUNT(*) FROM login_attempts WHERE ip = ? AND email NOT IN ('#signup', '#reset', '#code') AND email NOT LIKE '#app %' AND attempted_at > ?", [clientIp(), since]) >= 30;
}

export async function noteTry(what: string): Promise<void> {
    await q('INSERT INTO login_attempts (email, ip, attempted_at) VALUES (?, ?, ?)', [what, clientIp(), nowText()]);
    // Tidy up: nothing asks for more than the last day, only the downloads are counted per month.
    await q("DELETE FROM login_attempts WHERE attempted_at < ? AND (email NOT LIKE '#app %' OR attempted_at < ?)", [nowText(-86400), today().slice(0, 8) + '01']);
}
