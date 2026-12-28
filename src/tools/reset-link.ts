/**
 * Makes a link with which someone sets a new password: for a Finlora that can't send email, where "Forgot password" says that
 * whoever runs it has to help. No page ever shows such a link, because then anyone who knows an email could take over that
 * account. Hand it to the account's owner in person.
 *
 *   npm run reset-link you@email.com      (or a username)
 */
import { randomBytes } from 'node:crypto';
import { loginLooksRight, userByLogin } from '../server/auth.ts';
import { config } from '../server/config.ts';
import { closeDb, q } from '../server/db.ts';
import { sha256 } from '../server/forms.ts';
import { nowText } from '../server/time.ts';

const login = (process.argv[2] ?? '').trim().toLowerCase();
const user = loginLooksRight(login) ? await userByLogin(login) : null;
if (user) {
    const token = randomBytes(32).toString('hex');
    await q('DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL', [user.id]);   // (an older link ends)
    await q('INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, ?)', [user.id, sha256(token), nowText(30 * 60)]);
    console.log(`A link for ${user.fullname}, good for 30 minutes:\n${config.appUrl}/reset-password?token=${token}`);
} else {
    console.log('No account with that email or username.');
    process.exitCode = 1;
}
await closeDb();
