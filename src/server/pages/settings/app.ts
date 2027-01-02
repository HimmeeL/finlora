/** Settings -> App: Finlora as an app, on this device and on a phone (../../apps.ts, and "Finlora as an app" in src/page/app.ts). */
import { installHere, onPhone, scanForPhone } from '../../apps.ts';
import { VERSION } from '../../config.ts';
import { html, type Html } from '../../html.ts';
import { t } from '../../i18n.ts';
import { cardHead, icon } from '../../ui.ts';
import type { Tab } from './index.ts';

const inApp = (): Html => html`<div class="callout callout--income only-app" role="status">${icon('circle-check')}<span>${t('This is the app, version {version}. It updates by itself.', { version: VERSION })}</span></div>`;

async function show(): Promise<Html> {
    const phone = onPhone();
    return html`<div class="grid grid-main">
        <div class="grid app-side">
        ${!phone && onComputer()}
        <div class="card">
            ${cardHead(t('Finlora on your phone'), { sign: 'device-mobile', about: t('The same Finlora with its own icon, full screen, and always the newest version. No app store needed.') })}
            <div class="card__body stack-lg">
                ${phone ? html`${inApp()}<div class="only-browser">${installHere('btn btn-primary btn-lg btn-block')}</div>` : scanForPhone()}
            </div>
        </div>
        </div>
        <div class="grid app-side">
            <div class="card">
                ${cardHead(t('Good to know'), { sign: 'info-circle' })}
                <ul class="card__body consent__list">
                    <li>${icon('login-2')}<span>${t('Sign in once. The app stays signed in until you sign out.')}</span></li>
                    <li>${icon('cloud-lock')}<span>${t('Your notes are on the server, not on the device, so a lost phone or laptop loses nothing.')}</span></li>
                    <li>${icon('cloud-up')}<span>${t('No connection? Write it down anyway: it is kept on this device and saved by itself once you are connected again.')}</span></li>
                    <li>${icon('moon')}<span>${t('After a quiet while the server needs up to a minute to wake up. The app waits for it and then goes on by itself.')}</span></li>
                </ul>
            </div>
        </div>
    </div>`;
}

/** The browser makes an app of the website, with a window of its own. */
const onComputer = (): Html => html`<div class="card">
            ${cardHead(t('Finlora on this computer'), { sign: 'device-laptop', about: t('Its own window and its own icon, and always the newest version. Nothing to download.') })}
            <div class="card__body stack-lg">${inApp()}<div class="only-browser">${installHere()}</div></div>
        </div>`;

export const app: Tab = { name: 'App', sign: 'device-mobile', show };
