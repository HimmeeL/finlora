/**
 * "Is it really you?" It is asked before something that can't be undone, or that changes how somebody signs in. Two answers count:
 * the password, typed into the form, or a check with the connected Google account a moment ago. So whoever always signs in with
 * Google, and forgot the password or never had one, can still clear the data, delete the account or choose a new password.
 */
import { hasPassword, passwordOf, rightPassword } from '../../auth.ts';
import { ctx, Refused } from '../../ctx.ts';
import { googleButtonIn, googleFresh, googleOf, googleReady } from '../../google.ts';
import { html, type Html } from '../../html.ts';
import { t } from '../../i18n.ts';
import { icon } from '../../ui.ts';

/** How somebody signs in, and whether a check with Google counts right now. */
export interface You { password: boolean; google: { email: string } | null; fresh: boolean }
export const youAre = async (uid: number): Promise<You> => ({ password: hasPassword(await passwordOf(uid)), google: await googleOf(uid), fresh: googleFresh(uid) });

/** Refuses the form when it isn't. field: where the password is. no: what to say about a wrong password, and to somebody who can only show it with Google. */
export async function onlyYou(uid: number, field: string, no: [password: string, google: string]): Promise<void> {
    const typed = ctx().form[field];
    if (googleFresh(uid) || typed !== undefined && await rightPassword(typed, await passwordOf(uid))) return;
    const { password, google } = await youAre(uid);
    throw new Refused(t(no[typed !== undefined || password && !google ? 0 : 1]));
}

export interface AskYou {
    /** The card the form is in, where the way back from Google ends. */
    card?: string;
    /** The password's field: its name, what stands above it and below it. */
    name?: string; label?: string; hint?: string;
    /** Instead of the field, when a check with Google counts. */
    ok?: string;
    /** To somebody without a password. */
    first?: string;
    /** false: the page's scripts say when it is needed (data-reveal-for). */
    required?: boolean;
}
/** The part of a form that asks it. */
export function askYou({ password, google, fresh }: You, id: string, ask: AskYou = {}): Html {
    const { card, name = 'password', label = t('Your Finlora password'), hint = '', ok = t('Confirmed with Google.'), first = t("First, confirm it's you with Google."), required = true } = ask;
    if (fresh) return html`<p class="hint text-income">${icon('circle-check')} ${ok}</p>`;
    return html`${password && html`<div class="field"><label class="label" for="${id}">${label}</label>
                    <input class="input" type="password" id="${id}" name="${name}" placeholder="${t('The one you sign in with')}" autocomplete="current-password"${required && html` required`}>${hint && html`
                    <span class="hint">${hint}</span>`}</div>`}${(!password || google && googleReady) && html`
                <div class="or-google"><p class="hint">${password ? t('Forgot your password? Confirm with Google instead.') : first}</p>${googleReady && googleButtonIn(card)}</div>`}`;
}
