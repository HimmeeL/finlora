/** Make an account, with a name, a username, an email address and a password, or with Google. */
import { guestOnly, keepPassword, loginUser, newPasswordError, redirectAfterLogin, saveUsername, usernameError, usernameTyped, validEmail } from '../auth.ts';
import { ctx, input, isPost } from '../ctx.ts';
import { alreadyThere, insertId, scalar, transaction } from '../db.ts';
import { seedUserDefaults } from '../entries.ts';
import { csrfField, flash, verifyCsrf } from '../forms.ts';
import { googleButton, googleReady, startGoogle } from '../google.ts';
import { html, type Html } from '../html.ts';
import { t } from '../i18n.ts';
import { authPage, authTitle } from '../layout.ts';
import { noteTry, triedHere } from '../limits.ts';
import { newPasswordField } from '../ui.ts';

interface Typed { fullname: string; username: string; email: string }
/** What is wrong, by field. */
type Wrong = Partial<Record<keyof Typed | 'password', string | null>>;

/** Makes the account and goes on, or says what is wrong. */
async function makeAccount({ fullname, username, email }: Typed, password: string): Promise<Wrong> {
    // Every attempt counts, also one that fails, so that nobody can test thousands of emails here. 50 an hour still leaves room
    // for a whole class that signs up in the same network.
    const tried = await triedHere('#signup');
    await noteTry('#signup');
    if (tried >= 50) return { email: t('Too many sign-up attempts from this network. Try again in an hour.') };
    const taken = (): Promise<number> => scalar('SELECT COUNT(*) FROM users WHERE email = ?', [email]);
    const wrong: Wrong = {
        fullname: fullname ? null : t('Enter your name.'),
        username: await usernameError(username),
        email: !validEmail(email) ? t('Enter a valid email address.') : await taken() ? t('An account with this email already exists. Sign in instead.') : null,
        password: newPasswordError(password),
    };
    if (Object.values(wrong).some((one) => one)) return wrong;

    const kept = await keepPassword(password);
    let id: number;
    try {
        id = await transaction(async () => {
            const made = await insertId('INSERT INTO users (fullname, email, password) VALUES (?, ?, ?)', [fullname, email, kept]);
            await saveUsername(made, username);
            await seedUserDefaults(made);
            return made;
        });
    } catch (e) {
        if (!alreadyThere(e)) throw e;
        return { [await taken() ? 'email' : 'username']: t('That was taken just now. Try another one.') };   // by somebody else in the same moment
    }
    await loginUser(id);
    flash('success', t('Welcome to Finlora, {name}! Your Cash account and categories are ready.', { name: fullname.split(' ')[0] }));
    return redirectAfterLogin();
}

export async function signup(): Promise<Html> {
    await guestOnly();
    let typed: Typed = { fullname: '', username: '', email: '' }, wrong: Wrong = {};
    if (isPost()) {
        await verifyCsrf();
        const { form } = ctx();
        if (form.google) await startGoogle({ page: 'signup' });
        typed = { fullname: input('fullname', 100), username: usernameTyped(), email: input('email').toLowerCase() };
        wrong = await makeAccount(typed, form.password ?? '');
    }

    const field = (name: keyof Typed, label: string, more: Html, hint = ''): Html => html`<div class="field">
                <label class="label" for="${name}">${label}</label>
                <input class="input${wrong[name] && ' is-invalid'}" id="${name}" name="${name}" value="${typed[name]}" ${more} required>${wrong[name]
        ? html`<span class="error-text">${wrong[name]}</span>` : hint && html`<span class="hint">${hint}</span>`}
            </div>`;
    return authPage({ title: t('Create account'), googleFont: googleReady, agree: true, long: true }, html`${authTitle(t('Create your account'), t('Start tracking your money in a minute.'))}

        <form method="post" class="form" novalidate>
            ${csrfField()}
            ${field('fullname', t('Full name'), html`placeholder="${t('Your name')}" autocomplete="name" autofocus`)}
            ${field('username', t('Username'), html`maxlength="20" placeholder="${t('e.g. budi23')}" autocomplete="username" autocapitalize="none" spellcheck="false"`,
        t('Short and easy to type. You can sign in with it too.'))}
            ${field('email', t('Email'), html`type="email" placeholder="${t('you@email.com')}" autocomplete="email"`)}
            ${newPasswordField('password', t('Password'), { error: wrong.password ?? '' })}
            <button type="submit" class="btn btn-primary btn-lg btn-block">${t('Create account')}</button>${googleReady && html`
            <div class="auth__or">${t('or')}</div>
            ${googleButton(t('Sign up with Google'))}`}
        </form>

        <p class="auth__switch">${t('Already have an account?')} <a class="fw-700" href="/login">${t('Sign in')}</a></p>`);
}
