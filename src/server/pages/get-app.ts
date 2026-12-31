/**
 * Finlora on this phone: one button for the app, or straight on in the browser. The QR code that a computer shows leads here
 * (PHONE_PAGE), so nobody who only wants the app has to go past the front page. The app itself then opens where people sign in.
 */
import { installHere, inWindowsApp, visitorDevice } from '../apps.ts';
import { currentUser } from '../auth.ts';
import { html, type Html } from '../html.ts';
import { t } from '../i18n.ts';
import { authPage, authTitle } from '../layout.ts';
import { callout } from '../ui.ts';
import { redirect } from '../web.ts';

export async function getApp(): Promise<Html> {
    if (inWindowsApp()) return redirect('/dashboard');
    if (visitorDevice() === 'windows') return redirect('/#app');   // there is the code, and the button for a computer (a tablet often says it is a Mac or runs Linux: it stays here)
    const user = await currentUser();
    return authPage({ title: t('Finlora on your phone') }, html`${authTitle(t('Finlora on your phone'), t('Its own icon, full screen, always the newest version.'))}

        <div class="only-app">${callout('income', 'circle-check', t('This is the app. It updates by itself.'), 'status')}</div>
        <div class="only-browser">${installHere('btn btn-primary btn-lg btn-block', true)}</div>
        <div class="auth__or only-browser">${t('or go on in the browser')}</div>
        <div class="auth__ways">${user ? html`
            <a class="btn btn-secondary btn-lg" href="/dashboard">${t('Open Finlora')}</a>` : html`
            <a class="btn btn-secondary btn-lg" href="/signup">${t('Create an account')}</a>
            <a class="btn btn-secondary btn-lg" href="/login">${t('Sign in')}</a>`}
        </div>`);
}
