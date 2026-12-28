/** Sign in, with an email address or a username and the password, or with Google; and sign out. */
import {
    currentUser, guestOnly, hasPassword, keepPassword, loginLooksRight, loginUser, logoutUser, PASSWORD_OF_NOBODY, redirectAfterLogin, rightPassword, userByLogin, weakPassword,
} from '../auth.ts';
import { ctx, input, isPost } from '../ctx.ts';
import { q } from '../db.ts';
import { csrfField, flash, verifyCsrf } from '../forms.ts';
import { connectWaiting, googleButton, googleReady, googleWaiting, startGoogle } from '../google.ts';
import { html, type Html } from '../html.ts';
import { t, th } from '../i18n.ts';
import { authPage, authTitle } from '../layout.ts';
import { noteTry, tooManySignIns } from '../limits.ts';
import { callout, eyed } from '../ui.ts';
import { redirect } from '../web.ts';

/** Signs in and goes on, or says why not. */
async function signIn(login: string, password: string, remember: boolean): Promise<string> {
    if (await tooManySignIns(login)) return t('Too many attempts. Wait 15 minutes and try again.');
    if (!login || !password) return t('Enter your email or username, and your password.');
    if (!loginLooksRight(login)) return t("That email or username doesn't look right.");
    // The same work whether or not there is such an account (or it has a password: one made with Google may not), so that the
    // time it takes doesn't tell who has one.
    const user = await userByLogin(login), kept = user && hasPassword(user.password) ? user.password : PASSWORD_OF_NOBODY;
    const right = await rightPassword(password, kept);
    if (!user || !right || kept === PASSWORD_OF_NOBODY) {
        await noteTry(login);
        return t('Email, username, or password is incorrect.') + (googleReady ? ' ' + t('Signed up with Google? Use the Google button.') : '');   // (the same for both)
    }
    await q('DELETE FROM login_attempts WHERE email = ?', [login]);
    if (weakPassword(kept)) await q('UPDATE users SET password = ? WHERE id = ?', [await keepPassword(password), user.id]);
    await loginUser(user.id, remember);
    flash('success', t('Welcome back, {name}.', { name: user.fullname.split(' ')[0] }));
    await connectWaiting(user.id, user.email);   // a Google account was waiting for this password
    return redirectAfterLogin();
}

export async function login(): Promise<Html> {
    await guestOnly();
    const { form } = ctx(), remember = !!form.remember;
    let typed = '', error = '';   // typed: an email address or a username (the field is called "email")
    if (isPost()) {
        await verifyCsrf();
        if (form.google) await startGoogle({ page: 'login' }, remember);
        typed = input('email').toLowerCase();
        error = await signIn(typed, form.password ?? '', remember);
    }

    const waiting = googleWaiting();   // Google found a Finlora account with this email: its password is needed once
    return authPage({ title: t('Sign in'), googleFont: googleReady, agree: true }, html`${authTitle(t('Welcome back'), t('Sign in to continue to Finlora.'))}

        <div class="callout callout--income" role="status" data-notes-wait hidden><i class="ti ti-shield-check"></i><span>${t('What you typed is safe on this device. Sign in and Finlora goes on with it.')}</span></div>
        ${error ? callout('expense', 'alert-circle', error, 'alert') : waiting && callout('', 'link',
        th('{email} already has a Finlora account. Sign in with its password once, and your Google account will be connected to it.', { email: html`<strong>${waiting.email}</strong>` }), 'status')}

        <form method="post" class="form" novalidate>
            ${csrfField()}
            <div class="field">
                <label class="label" for="email">${t('Email or username')}</label>
                <input class="input" type="text" inputmode="email" id="email" name="email" value="${typed || waiting?.email}" maxlength="150" placeholder="${t('Your email or username')}" autocomplete="username" autocapitalize="none" spellcheck="false" required${!waiting && html` autofocus`}>
            </div>
            <div class="field">
                <label class="label" for="password">${t('Password')}</label>
                ${eyed(html`<input class="input" type="password" id="password" name="password" placeholder="${t('Your password')}" autocomplete="current-password" required${waiting && html` autofocus`}>`)}
                <div class="auth__row">
                    <label class="checkbox text-sm"><input type="checkbox" name="remember" value="1"${remember && html` checked`}${!isPost() && html` data-on-in-app`}> ${t('Keep me signed in')}</label>
                    <a class="text-sm fw-600" href="/forgot-password">${t('Forgot password?')}</a>
                </div>
            </div>
            <button type="submit" class="btn btn-primary btn-lg btn-block">${t('Sign in')}</button>${googleReady && html`
            <div class="auth__or">${t('or')}</div>
            ${googleButton()}`}
        </form>
        <p class="auth__switch">${t('New to Finlora?')} <a class="fw-700" href="/signup">${t('Create an account')}</a></p>`);
}

/** Only with a form of Finlora itself, so that no link or picture can sign anybody out. */
export async function logout(): Promise<never> {
    if (!isPost()) return redirect('/dashboard');
    await currentUser();   // a remembered device whose session ended gets it back first, and with it its form key
    await verifyCsrf();
    await logoutUser();
    flash('success', t('You signed out.'));
    return redirect('/login');
}
