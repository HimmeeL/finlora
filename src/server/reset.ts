/**
 * "Forgot password" by email: a 6-digit code.
 *
 * - Kept only as a hash (Argon2id): a copy of the table doesn't give the codes away.
 * - Works for CODE_MINUTES and once. A new code ends the older ones.
 * - At most CODE_TRIES guesses per code. A guess is counted before the code is checked, so guesses sent at the same moment can't
 *   get past the limit.
 * - At most 3 codes per account per 15 minutes, and CODES_PER_DAY emails a day in total (Gmail's limit for Apps Script is 100).
 * - Changing the password ends every sign-in and "Remember me" of the account (they are tied to the password).
 *
 * Render's free plan blocks the email (SMTP) ports, so Finlora sends over HTTPS through a small Google Apps Script web app that
 * runs in a Gmail account (mail/finlora-mailer.gs, steps in README). The script writes the email itself and only accepts a
 * 6-digit code, so even someone who learned its secret could not send other mail from that Gmail account.
 */
import { randomInt } from 'node:crypto';
import { appendFile } from 'node:fs/promises';
import { forgetEverywhere, keepPassword, PASSWORD_OF_NOBODY, rightPassword } from './auth.ts';
import { config } from './config.ts';
import { insertId, q, row, scalar, transaction } from './db.ts';
import { http } from './http.ts';
import { lang } from './i18n.ts';
import { nowText } from './time.ts';

export const CODE_MINUTES = 10;
export const CODE_TRIES = 5;
export const CODES_PER_DAY = 90;
const { mail } = config;

/** Can Finlora send email? */
export const mailReady = (): boolean => mail.driver === 'log' ? mail.logFile !== ''
    : mail.scriptUrl.startsWith('https://script.google.com/macros/s/') && mail.secret.length >= 24;

/** Sends a code, in the chosen language. True when the mail service took it. */
export async function mailCode(to: string, code: string): Promise<boolean> {
    const letter = { to, code, minutes: CODE_MINUTES, lang: lang() };
    if (mail.driver === 'log') {   // tests on this computer: nothing leaves it
        await appendFile(mail.logFile, JSON.stringify({ ...letter, at: nowText() }) + '\n');
        return true;
    }
    // (Apps Script answers with another address, where the result waits)
    const { status, body, data } = await http(mail.scriptUrl, { json: { secret: mail.secret, ...letter }, seconds: 25, follow: true });
    if (status === 200 && data?.ok === true) return true;
    console.error(`Finlora mail: not sent (HTTP ${status}: ${data?.error ?? body.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 160)})`);
    return false;
}

/** Codes made in the last 24 hours, for everybody together. */
export const codesToday = (): Promise<number> => scalar('SELECT COUNT(*) FROM reset_codes WHERE created_at > ?', [nowText(-86400)]);

/**
 * A new code for this account (older ones stop working): its row and the code. null when the account asked too often; the page
 * then says nothing different, so it doesn't reveal who has an account.
 */
export async function newCode(userId: number): Promise<{ id: number; code: string } | null> {
    if (await scalar('SELECT COUNT(*) FROM reset_codes WHERE user_id = ? AND created_at > ?', [userId, nowText(-900)]) >= 3) return null;
    const code = String(randomInt(1_000_000)).padStart(6, '0');
    await q('UPDATE reset_codes SET expires_at = ? WHERE user_id = ? AND used_at IS NULL AND expires_at > ?', [nowText(), userId, nowText()]);
    const id = await insertId('INSERT INTO reset_codes (user_id, code_hash, expires_at, created_at) VALUES (?, ?, ?, ?)',
        [userId, await keepPassword(code), nowText(CODE_MINUTES * 60), nowText()]);
    await q('DELETE FROM reset_codes WHERE created_at < ?', [nowText(-2 * 86400)]);   // tidy up
    return { id, code };
}

/**
 * Checks a code and, when it is right, sets the new password. The code is claimed first inside the same transaction, so it works
 * once even if the form is sent twice at the same moment.
 */
export async function useCode(userId: number, code: string, newPassword: string): Promise<boolean> {
    const its = await row('SELECT id, code_hash FROM reset_codes WHERE user_id = ? AND used_at IS NULL AND expires_at > ? ORDER BY id DESC LIMIT 1', [userId, nowText()]);
    if (!its || !/^\d{6}$/.test(code)) return noCode();
    const counted = await q('UPDATE reset_codes SET attempts = attempts + 1 WHERE id = ? AND used_at IS NULL AND attempts < ?', [its.id, CODE_TRIES]);
    if (!counted || !await rightPassword(code, its.code_hash)) return false;
    const password = await keepPassword(newPassword);
    const done = await transaction(async () => {
        const now = nowText();
        if (!await q('UPDATE reset_codes SET used_at = ? WHERE id = ? AND used_at IS NULL AND expires_at > ?', [now, its.id, now])) return false;
        await q('UPDATE users SET password = ? WHERE id = ?', [password, userId]);
        await q('UPDATE reset_codes SET expires_at = ? WHERE user_id = ? AND used_at IS NULL', [now, userId]);   // any other code ends too
        return true;
    });
    if (done) await forgetEverywhere(userId);
    return done;
}

/** The same work as checking a real code, for an email without an account or a code: the answer takes as long. */
export async function noCode(): Promise<false> {
    await rightPassword('000000', PASSWORD_OF_NOBODY);
    return false;
}
