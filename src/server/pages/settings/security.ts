/** Settings -> Security: Google, the password, and the two buttons that delete something. */
import { hasPassword, keepPassword, logoutUser, newPasswordError, passwordOf, refreshSessionAuth, type User } from '../../auth.ts';
import { ctx, input, Refused } from '../../ctx.ts';
import { q } from '../../db.ts';
import { buttonForm } from '../../dialogs.ts';
import { clearUserData } from '../../entries.ts';
import { csrfField, flash } from '../../forms.ts';
import { connectGoogle, GOOGLE_G, googleButtonIn, googleReady, googleWaiting, startGoogle } from '../../google.ts';
import { html, type Html, type Put } from '../../html.ts';
import { hyperliquidAllowed } from '../../hyperliquid.ts';
import { t, th } from '../../i18n.ts';
import { session } from '../../session.ts';
import { cardHead, icon, newPasswordField, passwordAgain } from '../../ui.ts';
import type { Tab } from './index.ts';
import { askYou, onlyYou, youAre, type You } from './you.ts';

// ---------------------------------------------------------------------------
// The forms
// ---------------------------------------------------------------------------
async function changePassword(uid: number): Promise<void> {
    const { new_password: password = '', confirm_password: again = '' } = ctx().form, had = hasPassword(await passwordOf(uid));
    await onlyYou(uid, 'current_password', ['Your current password is not correct.', 'Confirm with Google first, then set your password.']);
    const wrong = newPasswordError(password, again);
    if (wrong) throw new Refused(wrong);
    await q('UPDATE users SET password = ? WHERE id = ?', [await keepPassword(password), uid]);
    await refreshSessionAuth(uid);
    flash('success', t(had ? 'Password changed. Other devices were signed out.' : 'Password set. You can now also sign in with your email and password.'));
}

/** Another Google account than the one with this email waited for the password. */
async function finishGoogle(uid: number): Promise<void> {
    const its = googleWaiting(uid);
    if (!its) throw new Refused(t('That Google sign-in expired. Please try again.'));
    await onlyYou(uid, 'password', ['Password is not correct. Google was not connected.', 'Password is not correct. Google was not connected.']);
    if (!await connectGoogle(uid, its)) throw new Refused(t("Google couldn't be connected. Please try again."));
    flash('success', t('Google is connected. Next time you can sign in with Google.'));
}

async function disconnectGoogle(uid: number): Promise<void> {
    if (!hasPassword(await passwordOf(uid))) throw new Refused(t('Set a password first: Google is how you sign in now.'));
    await q('DELETE FROM google_accounts WHERE user_id = ?', [uid]);
    delete session().googleOk;
    flash('success', t('Google is disconnected. Sign in with your email and password.'));
}

/** Start over like a new account; the sign-in stays. */
async function clearData(uid: number): Promise<string> {
    await onlyYou(uid, 'password', ['Password is not correct. Nothing was deleted.', 'Confirm with Google first. Nothing was deleted.']);
    await clearUserData(uid);
    flash('success', t('All your data is cleared. You start again with the starting categories and an empty Cash account.'));
    return '/dashboard';
}

async function deleteAccount(uid: number): Promise<string> {
    await onlyYou(uid, 'password', ['Password is not correct. Your account was not deleted.', 'Confirm with Google first. Your account was not deleted.']);
    await q('DELETE FROM users WHERE id = ?', [uid]);   // (everything of theirs goes with it: ON DELETE CASCADE)
    await logoutUser();
    flash('success', t('Your account and all its data were deleted.'));
    return '/';
}

// ---------------------------------------------------------------------------
// The tab
// ---------------------------------------------------------------------------
async function show({ id: uid, email }: User): Promise<Html> {
    const you = await youAre(uid), canShow = you.password || you.fresh;   // that it is them, in a form
    const danger = (id: string, sign: string, name: string, does: string, ask: Html, about: Put, button: Html): Html => html`<div class="card card--danger" id="${id}">
            <div class="card__head"><h2 class="card__title"><span class="text-expense">${icon(sign)}</span> ${name}</h2></div>
            <form method="post" class="card__body form" ${ask}>
                ${csrfField()}<input type="hidden" name="action" value="${does}"><input type="hidden" name="tab" value="security">
                ${about}
                ${askYou(you, id + '-pw', { card: id })}
                <div><button class="btn btn-danger" type="submit"${!canShow && html` disabled`}>${button}</button></div>
            </form>
        </div>`;
    return html`${(googleReady || you.google) && googleCard(uid, you)}
    <div class="grid grid-2">
        <div class="card" id="set-password">
            ${cardHead(t(you.password ? 'Change password' : 'Set a password'), { sign: 'key' })}
            ${canShow ? html`<form method="post" class="card__body form">
                ${csrfField()}<input type="hidden" name="action" value="password"><input type="hidden" name="tab" value="security">
                ${askYou(you, 'pw-cur', { card: 'set-password', name: 'current_password', label: t('Current password'), ok: t('Confirmed with Google. Choose your password.'),
        hint: !you.google && googleReady ? t('Forgot your password? First connect the Google account for {email} above.', { email }) : '' })}
                ${newPasswordField('pw-new', t('New password'), { name: 'new_password' })}
                ${passwordAgain('pw-again', 'confirm_password')}
                <div><button class="btn btn-primary" type="submit">${t(you.password ? 'Change password' : 'Set password')}</button></div>
            </form>` : html`<div class="card__body stack">
                <p class="text-2">${t("Your account signs in with Google. Add a password to also sign in with your email. First, confirm it's you with Google.")}</p>
                ${googleReady ? html`<div>${googleButtonIn('set-password')}</div>` : html`<p class="hint">${t('Or sign out and use "Forgot password?" on the sign-in page.')}</p>`}
            </div>`}
        </div>
        <div class="stack">
        ${danger('clear-data', 'eraser', t('Clear all data'), 'clear_data',
        html`data-confirm="${t('This permanently deletes all your accounts, transactions, transfers, budgets, savings goals, debts and the categories you added. This cannot be undone.')}" data-confirm-label="${t('Clear all data')}"`,
        html`<p class="text-2">${t('Start fresh, like a new account: everything you recorded is removed, and you get the starting categories and an empty Cash account again.')}</p>
                <p class="hint">${t('Your sign-in, profile, Google link, AI apps and settings stay.')}</p>`,
        html`${icon('eraser')} ${t('Clear all my data')}`)}
        ${danger('delete-account', 'alert-triangle', t('Delete account'), 'delete_account',
        html`data-confirm="${t('This permanently deletes your account, accounts, transactions, budgets, goals and debts. This cannot be undone.')}"`,
        html`<p class="text-2">${t('Everything you recorded in Finlora will be removed.')}</p>${hyperliquidAllowed(uid) && html`
                <p class="text-2">${t("To start over, clear your data instead: Hyperliquid belongs to this account, a new one won't have it.")}</p>`}`,
        html`${icon('trash')} ${t('Delete my account')}`)}
        </div>
    </div>`;
}

function googleCard(uid: number, { password, google }: You): Html {
    const waiting = google ? null : googleWaiting(uid);
    return html`<div class="card">
        ${cardHead(html`<span class="google-g">${GOOGLE_G}</span> ${t('Sign in with Google')}`, {
        about: google ? th('Connected to {email}. You can sign in with Google.', { email: html`<strong>${google.email}</strong>` }) : t('Sign in to Finlora with one click, using your Google account.') })}
        <div class="card__body">
            ${waiting ? html`<form method="post" class="form">
                ${csrfField()}<input type="hidden" name="action" value="google_connect"><input type="hidden" name="tab" value="security">
                <p>${th('To connect {email}, type your Finlora password once.', { email: html`<strong>${waiting.email}</strong>` })}</p>
                ${askYou({ password: true, google: null, fresh: false }, 'g-pw', { hint: t('It is another address than your Finlora email, so this makes sure nobody else connects their Google account.') })}
                <div class="or-google"><button class="btn btn-primary" type="submit">${icon('plug-connected')} ${t('Connect Google')}</button>
                    <button class="btn btn-ghost" type="submit" form="google-form" name="google" value="1" formnovalidate>${t('Use another Google account')}</button></div>
            </form>` : !google ? googleButtonIn()
        : password ? buttonForm({ action: 'google_disconnect', tab: 'security' }, html`<button class="btn btn-secondary" type="submit">${icon('unlink')} ${t('Disconnect Google')}</button>`,
            { ask: t('Disconnect Google? You will then sign in with your email and password.') })
            : html`<p class="text-2 text-sm">${t('Google is how you sign in now. To disconnect it, set a password first.')}</p>`}
        </div>
    </div>`;
}

export const security: Tab = {
    name: 'Security', sign: 'lock', show,
    forms: {
        password: changePassword, google_connect: finishGoogle, google_disconnect: disconnectGoogle, clear_data: clearData, delete_account: deleteAccount,
        google: () => startGoogle({ page: 'settings', tab: input('tab'), card: input('google') }),   // connect Google, or a check with it (from any tab)
    },
};
