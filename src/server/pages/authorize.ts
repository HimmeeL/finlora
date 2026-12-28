/**
 * "Allow access": an AI app asks to use somebody's Finlora (OAuth 2.1 authorization endpoint, PKCE with S256 only; ai.ts).
 *
 * What the app asks for is checked first. An unknown app, or one with a wrong return address, gets a page here that says so: the
 * browser is never sent there. Other mistakes go back to the app as an OAuth error. Whoever isn't signed in does that first and
 * then comes back. The page says who asks, what it may do and where the browser goes next; Allow sends it there with a one-time
 * code, Cancel with "access_denied".
 */
import { randomBytes } from 'node:crypto';
import { allow, appOf, isLocal, mayReturnTo, mcpUrl, ourResource, returnHost, sameReturn } from '../ai.ts';
import { currentUser } from '../auth.ts';
import { ctx, input, isPost, origin, setStatus, url } from '../ctx.ts';
import { csrfField, flash, verifyCsrf } from '../forms.ts';
import { html, type Html } from '../html.ts';
import { t, th } from '../i18n.ts';
import { authPage, authTitle } from '../layout.ts';
import { session } from '../session.ts';
import { unixTime } from '../time.ts';
import { callout, icon } from '../ui.ts';
import { redirect, sendCsp } from '../web.ts';

const WAITS = 900;   // seconds until the question is too old to answer

function problem(why: string): Html {
    setStatus(400);
    return authPage({ title: t('Allow access') }, html`${authTitle(t("This connection link isn't valid"), why)}
        <a class="btn btn-secondary btn-lg btn-block" href="/dashboard">${t('Back to Finlora')}</a>`);
}
/** Back to the app: its return address with these values, what it gave along (state), and who answers (iss, RFC 9207). */
const back = ({ returnTo, state }: { returnTo: string; state: string }, values: Record<string, string>): Promise<never> =>
    redirect(url(returnTo, { ...values, state: state || null, iss: origin() }));

export async function authorize(): Promise<Html> {
    if (!origin()) return problem(t('Start connecting again from your AI app.'));
    return isPost() ? decide() : ask();
}

async function ask(): Promise<Html> {
    const { path, query, url: asked } = ctx(), app = appOf(query.client_id ?? '');
    if (!app) return problem(t("Finlora doesn't know this app. Start connecting again from your AI app."));
    const returnTo = query.redirect_uri || (app.returns.length === 1 ? app.returns[0] : ''), state = query.state ?? '', challenge = query.code_challenge ?? '';
    if (!mayReturnTo(returnTo) || !app.returns.some((one) => sameReturn(one, returnTo))) {
        return problem(t("The app asked to go back to an address it didn't register. Start connecting again from your AI app."));
    }
    if (state.length > 1000) return problem(t('Start connecting again from your AI app.'));
    const no = (error: string, error_description: string): Promise<never> => back({ returnTo, state }, { error, error_description });
    if (query.response_type !== 'code') return no('unsupported_response_type', 'Use response_type=code.');
    if (query.code_challenge_method !== 'S256' || !/^[\w.~-]{43,128}$/.test(challenge)) return no('invalid_request', 'PKCE with code_challenge_method=S256 is required.');
    const resource = query.resource || mcpUrl();
    if (!ourResource(resource)) return no('invalid_target', `Finlora only gives access to ${mcpUrl()}.`);

    const user = await currentUser(), s = session();
    if (!user) {
        s.afterLogin = { path: path + asked.search, at: unixTime() };
        flash('info', t('Sign in to connect {app} to Finlora.', { app: app.name }));
        return redirect('/login');
    }

    const asks = s.aiAsks ??= new Map(), key = randomBytes(12).toString('hex'), host = returnHost(returnTo), strong = html`<strong>${host}</strong>`;
    if (asks.size > 4) asks.delete([...asks.keys()][0]);   // a few tabs at once at most
    asks.set(key, { app, returnTo, challenge, state, resource, uid: user.id, at: unixTime() });
    sendCsp([new URL(returnTo).origin]);   // the form below sends the browser on to the app
    return authPage({ title: t('Allow access') }, html`<div class="consent__head">
            <span class="consent__icon" aria-hidden="true">${icon('sparkles')}</span>
            <h1 class="auth__title">${th('Allow {app} to use your Finlora?', { app: html`<span class="consent__app">${app.name}</span>` })}</h1>
            <p class="auth__sub">${th('Signed in as {email}', { email: html`<strong>${user.email}</strong>` })}</p>
        </div>

        <div class="stack-sm">
            <p class="fw-700">${t('It will be able to:')}</p>
            <ul class="consent__list">
                <li>${icon('eye')}<span>${t('See your accounts, balances, transactions, budgets, savings goals and debts')}</span></li>
                <li>${icon('pencil')}<span>${t('Add, change and delete your income, expenses and transfers')}</span></li>
            </ul>
        </div>

        ${isLocal(returnTo)
        ? callout('warning', 'alert-triangle', th('Next you go to {host}, an app on this computer. Allow it only if you just started connecting from an app such as Claude Code.', { host: strong }), 'note')
        : callout('', 'external-link', th('Next you go back to {host}.', { host: strong }), 'note')}

        <form method="post" class="consent__actions">
            ${csrfField()}<input type="hidden" name="request" value="${key}">
            <button type="submit" name="decision" value="deny" class="btn btn-secondary btn-lg">${t('Cancel')}</button>
            <button type="submit" name="decision" value="allow" class="btn btn-primary btn-lg">${icon('check')} ${t('Allow')}</button>
        </form>
        <p class="auth__note">${t('You can disconnect it any time in Settings → AI.')}</p>`);
}

async function decide(): Promise<Html> {
    await verifyCsrf();
    const asks = session().aiAsks, its = asks?.get(input('request')), user = await currentUser();
    asks?.delete(input('request'));
    if (!its || unixTime() - its.at > WAITS || user?.id !== its.uid) return problem(t('This request has expired. Start connecting again from your AI app.'));
    return back(its, input('decision') === 'allow' ? { code: await allow(its.uid, its) } : { error: 'access_denied', error_description: 'The user did not allow access.' });
}
