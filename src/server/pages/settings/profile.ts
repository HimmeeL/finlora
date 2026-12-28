/** Settings -> Profile: name, username and email, how Finlora looks, and its language. */
import { currentUser, saveUsername, usernameError, usernameOf, usernameTyped, validEmail, type User } from '../../auth.ts';
import { ctx, input, Refused } from '../../ctx.ts';
import { alreadyThere, q, row, scalar } from '../../db.ts';
import { csrfField, flash, saveOnce } from '../../forms.ts';
import { each, html, type Html, type Put } from '../../html.ts';
import { fmtDate, inLanguage, lang, LANGS, t } from '../../i18n.ts';
import { cardHead, field, icon, initials, optional } from '../../ui.ts';
import type { Tab } from './index.ts';
import { askYou, onlyYou, youAre } from './you.ts';

async function save(uid: number): Promise<void> {
    const fullname = input('fullname', 100), email = input('email').toLowerCase(), had = await usernameOf(uid);
    const username = ctx().form.username === undefined ? had : usernameTyped();   // ('' takes it away)
    if (!fullname) throw new Refused(t('Enter your name.'));
    const wrong = username && username !== had ? await usernameError(username, uid) : null;
    if (wrong) throw new Refused(wrong);
    if (!validEmail(email)) throw new Refused(t("That email address doesn't look right."));
    // Your email is how you sign in, so changing it needs your password, like a password change.
    if (email !== (await currentUser())!.email.toLowerCase()) await onlyYou(uid, 'current_password', ['Enter your current password to change your email.', 'Confirm with Google first, then change your email.']);
    if (await scalar('SELECT COUNT(*) FROM users WHERE email = ? AND id <> ?', [email, uid])) throw new Refused(t('Another account already uses that email.'));
    try {
        await saveOnce(async () => {
            await q('UPDATE users SET fullname = ?, email = ? WHERE id = ?', [fullname, email, uid]);
            if (username !== had) await saveUsername(uid, username);
        });
    } catch (e) {
        throw alreadyThere(e) ? new Refused(t('That was taken just now. Try another one.')) : e;
    }
    flash('success', t('Profile saved.'));
}

async function theme(uid: number): Promise<void> {
    const dark = input('theme') === 'dark';
    await q('UPDATE users SET theme = ? WHERE id = ?', [dark ? 'dark' : 'light', uid]);
    flash('success', t(dark ? 'Dark mode is on.' : 'Light mode is on.'));
}

async function show(user: User): Promise<Html> {
    const { id: uid, fullname, email } = user, you = await youAre(uid);
    const has = (await row(`SELECT (SELECT COUNT(*) FROM transactions WHERE user_id = ?) AS entries, (SELECT COUNT(*) FROM accounts WHERE user_id = ?) AS accounts,
              (SELECT COUNT(*) FROM savings_goals WHERE user_id = ?) AS goals`, [uid, uid, uid]))!;
    const fact = (name: string, value: Put): Html => html`<div class="row-between"><span class="text-2">${name}</span><strong>${value}</strong></div>`;
    return html`<div class="grid grid-main">
        <div class="card">
            ${cardHead(t('Profile'), { sign: 'user' })}
            <form method="post" class="card__body form" data-note="profile" data-title="${t('Profile')}">
                ${csrfField()}<input type="hidden" name="action" value="profile">
                <div class="row"><span class="avatar avatar--lg">${initials(fullname)}</span>
                    <div><strong class="text-lg">${fullname}</strong><div class="text-sm text-3">${t('Member since {date}', { date: fmtDate(user.created_at) })}</div></div></div>
                <div class="form-row">
                    ${field('p-name', t('Full name'), html`<input class="input" id="p-name" name="fullname" value="${fullname}" maxlength="100" required>`)}
                    ${field('p-username', optional(t('Username')), html`<input class="input" id="p-username" name="username" value="${await usernameOf(uid)}" maxlength="20" pattern="[A-Za-z0-9._]{3,20}" data-invalid="${t('Use 3 to 20 letters, numbers, dots, or underscores.')}" placeholder="${t('e.g. budi23')}" autocomplete="off" autocapitalize="none" spellcheck="false">`,
        t(you.password ? 'Sign in with this instead of your email.' : 'To sign in with it you also need a password (Security).'))}
                </div>
                ${field('p-email', t('Email'), html`<input class="input" type="email" id="p-email" name="email" value="${email}" required>`)}
                <div class="stack-sm" data-reveal-for="p-email" hidden>${askYou(you, 'p-cur', {
        name: 'current_password', label: t('Current password'), hint: t('Needed because your email is how you sign in.'), ok: t('Confirmed with Google. You can change your email now.'),
        first: t("Your email is how you sign in, so confirm it's you with Google first."), required: false })}</div>
                <div><button class="btn btn-primary" type="submit">${icon('check')} ${t('Save profile')}</button></div>
            </form>
        </div>
        <div class="card card--warm">
            ${cardHead(t('Your Finlora'), { sign: 'chart-dots' })}
            <div class="card__body stack">
                ${fact(t('Transactions recorded'), has.entries)}
                ${fact(t('Accounts'), has.accounts)}
                ${fact(t('Savings goals'), has.goals)}
                ${fact(t('Last sign in'), fmtDate(user.last_login_at))}
            </div>
        </div>
    </div>

    <div class="wide-2">
    <div class="card">
        ${cardHead(t('Appearance'), { sign: 'palette', about: t('Choose how Finlora looks for you. It is saved to your account.') })}
        <form method="post" class="card__body">
            ${csrfField()}<input type="hidden" name="action" value="theme">
            <div class="theme-pick" role="radiogroup" aria-label="${t('Theme')}">${each({ light: ['Light', 'sun'], dark: ['Dark', 'moon'] }, ([name, sign], key) => html`
                <label class="theme-pick__opt">
                    <input type="radio" name="theme" value="${key}"${user.theme === key && html` checked`} data-autosubmit>
                    <span class="theme-pick__card">
                        <span class="theme-pick__preview theme-pick__preview--${key}" aria-hidden="true"><i></i><i></i><i></i></span>
                        <span class="theme-pick__label">${t(name)} ${icon(sign)}</span>
                    </span>
                </label>`)}
            </div>
            <noscript><button class="btn btn-primary" type="submit" style="margin-top:.875rem">${t('Save')}</button></noscript>
        </form>
    </div>

    <div class="card">
        ${cardHead(t('Language'), { sign: 'language', about: t('Choose the language Finlora uses. It is saved on this device.') })}
        <div class="card__body">
            <nav class="lang-pick" aria-label="${t('Language')}">${each(LANGS, (name, code) => html`
                <a class="lang-pick__opt${lang() === code && ' is-active'}" href="${inLanguage(code)}" hreflang="${code}" lang="${code}"${lang() === code && html` aria-current="true"`}>
                    <span class="lang-pick__code">${code.toUpperCase()}</span>
                    <span class="lang-pick__name">${name}</span>
                    ${lang() === code && icon('circle-check', 'lang-pick__check')}
                </a>`)}
            </nav>
        </div>
    </div>
    </div>`;
}

export const profile: Tab = { name: 'Profile', sign: 'user', forms: { profile: save, theme }, show };
