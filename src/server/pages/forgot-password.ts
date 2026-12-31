/**
 * Forgot password. Finlora emails a 6-digit code (reset.ts), and the code and a new password are then typed on this same page. It
 * never tells whether an email or a username has an account, nor the email behind a username: the answer is the same, there just
 * is no email.
 *
 * A Finlora without the settings for email explains how the person who runs it makes a link instead (npm run reset-link, which
 * leads to resetPassword() below).
 */
import { forgetEverywhere, guestOnly, keepPassword, loginLooksRight, newPasswordError, userByLogin } from '../auth.ts';
import { ctx, input, isPost } from '../ctx.ts';
import { q, row, transaction } from '../db.ts';
import { csrfField, flash, sha256, verifyCsrf } from '../forms.ts';
import { googleReady } from '../google.ts';
import { html, type Html } from '../html.ts';
import { t, th } from '../i18n.ts';
import { authPage, authTitle } from '../layout.ts';
import { noteTry, triedHere } from '../limits.ts';
import { CODE_MINUTES, CODES_PER_DAY, codesToday, mailCode, mailReady, newCode, noCode, useCode } from '../reset.ts';
import { session } from '../session.ts';
import { nowText, unixTime } from '../time.ts';
import { buttonForm } from '../dialogs.ts';
import { callout, icon, newPasswordField, passwordAgain } from '../ui.ts';
import { redirect } from '../web.ts';

const AGAIN = 60;   // seconds between two codes asked for in the same browser

/** Sends a code and shows the page for it, or says why not. */
async function send(login: string): Promise<string> {
    const s = session(), wait = AGAIN - (unixTime() - (s.resetSentAt ?? 0));
    if (!loginLooksRight(login)) return t('Enter the email or username of your Finlora account.');
    if (wait > 0) return t('Wait {n} seconds before asking for another code.', { n: wait });
    if (await triedHere('#reset') >= 10) return t('Too many codes were asked for from this network. Try again in an hour.');
    if (await codesToday() >= CODES_PER_DAY) return t("Finlora can't send more emails today. Try again tomorrow.");
    await noteTry('#reset');
    const user = await userByLogin(login), made = user && await newCode(user.id);   // null: this account asked too often; the page doesn't say so
    if (made && !await mailCode(user.email, made.code)) {
        await q('DELETE FROM reset_codes WHERE id = ?', [made.id]);
        return t("The email couldn't be sent just now. Try again in a few minutes.");
    }
    Object.assign(s, { resetEmail: login, resetSentAt: unixTime() });
    return redirect('/forgot-password');
}

/** Sets the new password when the code is right, or says what is wrong. */
async function change(login: string, code: string): Promise<string> {
    const { password = '', confirm = '' } = ctx().form;
    if (!login) return t('Enter your email or username again to get a new code.');
    if (await triedHere('#code') >= 30) return t('Too many wrong codes from this network. Try again in an hour.');
    if (code.length !== 6) return t('Enter the 6-digit code from the email.');
    const wrong = newPasswordError(password, confirm);
    if (wrong) return wrong;
    const user = await userByLogin(login);
    if (!(user ? await useCode(user.id, code, password) : await noCode())) {
        await noteTry('#code');
        return t('That code is wrong or has expired. Use the code from the newest email, or send a new one.');
    }
    forget();
    flash('success', t('Password changed. Sign in with your new password.'));
    return redirect('/login');
}
const forget = (): void => { delete session().resetEmail; delete session().resetSentAt; };

export async function forgotPassword(): Promise<Html> {
    await guestOnly();
    const canMail = mailReady(), does = input('action'), code = input('code').replace(/\D+/g, '');   // ("123 456" is fine too)
    let login = session().resetEmail ?? '', error = '';   // login: what was typed, an email address or a username
    if (isPost()) {
        await verifyCsrf();
        if (does === 'other') {
            forget();
            return redirect('/forgot-password');
        }
        if (does === 'send') login = input('email').toLowerCase();
        else login ||= input('login').toLowerCase();   // the server restarted while the email was on its way; the form still knows for whom it was
        if (canMail) error = does === 'reset' ? await change(login, code) : await send(login);
    }

    const sixDigit = html`<span class="nowrap">${t('6-digit')}</span>`, mistake = error && callout('expense', 'alert-circle', error, 'alert');
    const waits = canMail && loginLooksRight(login) && (does !== 'send' || !!session().resetEmail);   // for a code
    return authPage({ title: t('Forgot password'), long: waits }, html`${waits ? html`${authTitle(t('Check your email'),
        th('If {login} has a Finlora account, a {code} code is on its way to its email. It works for {n} minutes.', { login: html`<strong>${login}</strong>`, code: sixDigit, n: CODE_MINUTES }))}
        ${mistake}
        <form method="post" class="form" novalidate>
            ${csrfField()}<input type="hidden" name="action" value="reset"><input type="hidden" name="login" value="${login}">
            <div class="field">
                <label class="label" for="code">${t('Code from the email')}</label>
                <input class="input input--code" type="text" id="code" name="code" value="${code}" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000" required autofocus>
            </div>
            ${newPasswordField('password', t('New password'))}
            ${passwordAgain('confirm')}
            <button type="submit" class="btn btn-primary btn-lg btn-block">${t('Change password')}</button>
        </form>
        <div class="auth__row">
            ${buttonForm({ action: 'resend', login }, html`<button type="submit" class="link-btn">${t('Send a new code')}</button>`)}
            ${buttonForm({ action: 'other' }, html`<button type="submit" class="link-btn">${t('Use another account')}</button>`)}
        </div>
        <p class="auth__note">${t('No email after a minute? Look in Spam or Promotions.')}</p>` : html`${authTitle(t('Forgot your password?'), canMail
        ? th("Enter your email or username and we'll send a {code} code to your email.", { code: sixDigit }) : t('This Finlora has no settings for email yet.'))}
        ${canMail ? mistake : callout('', 'info-circle', th('Ask the person who runs this Finlora to make a reset link for you ({command}).', { command: html`<code>npm run reset-link you@email.com</code>` }))}
        ${canMail && html`<form method="post" class="form" novalidate>
            ${csrfField()}<input type="hidden" name="action" value="send">
            <div class="field">
                <label class="label" for="email">${t('Email or username')}</label>
                <input class="input" type="text" inputmode="email" id="email" name="email" value="${login}" maxlength="150" placeholder="${t('Your email or username')}" autocomplete="username" autocapitalize="none" spellcheck="false" required autofocus>
            </div>
            <button type="submit" class="btn btn-primary btn-lg btn-block">${t('Send code')}</button>
        </form>`}
        ${googleReady && html`<p class="auth__note auth__note--after">${t('Is your account connected to Google? Sign in with Google, then choose a new password in Settings, Security.')}</p>`}`}
        ${backToSignIn()}`);
}
const backToSignIn = (): Html => html`<p class="auth__switch"><a class="fw-700" href="/login">${icon('arrow-left')} ${t('Back to sign in')}</a></p>`;

/** /reset-password?token=...: the link that "npm run reset-link" makes. It works once, for 30 minutes. */
export async function resetPassword(): Promise<Html> {
    await guestOnly();
    const token = input('token'), { password = '', confirm = '' } = ctx().form;
    let its = /^[a-f0-9]{64}$/.test(token) ? await row('SELECT * FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?', [sha256(token), nowText()]) : null;
    let error: string | null = null;
    if (its && isPost()) {
        await verifyCsrf();
        error = newPasswordError(password, confirm);
        if (!error) {
            const { id, user_id } = its, kept = await keepPassword(password);
            // The link is claimed first: of several requests sent at once only one can turn used_at into a time.
            const done = await transaction(async () => await q('UPDATE password_resets SET used_at = ? WHERE id = ? AND used_at IS NULL AND expires_at > ?', [nowText(), id, nowText()]) > 0
                && await q('UPDATE users SET password = ? WHERE id = ?', [kept, user_id]) > 0);
            if (done) {
                await forgetEverywhere(user_id);
                flash('success', t('Password changed. Sign in with your new password.'));
                return redirect('/login');
            }
            its = null;
        }
    }
    return authPage({ title: t('Reset password') }, html`${authTitle(t('Choose a new password'), t("Make it something you haven't used before."))}
        ${!its ? html`${callout('expense', 'alert-circle', t('This reset link is invalid or has expired.'))}
        <a class="btn btn-primary btn-lg btn-block" href="/forgot-password">${t('Get a new link')}</a>` : html`${error && callout('expense', 'alert-circle', error, 'alert')}
        <form method="post" class="form" novalidate>
            ${csrfField()}<input type="hidden" name="token" value="${token}">
            ${newPasswordField('password', t('New password'), { focus: true })}
            ${passwordAgain('confirm')}
            <button type="submit" class="btn btn-primary btn-lg btn-block">${t('Save new password')}</button>
        </form>`}
        ${backToSignIn()}`);
}
