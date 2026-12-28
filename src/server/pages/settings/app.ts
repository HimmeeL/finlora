/** Settings -> App: Finlora on Windows (desktop/, pages/download.ts) and on phones (manifest.webmanifest, src/sw/, "Finlora as an app" in src/page/app.ts). */
import { inWindowsApp, onPhone, phoneSteps, visitorDevice, windowsApp, windowsAppSteps } from '../../apps.ts';
import { SHORT_LINK } from '../../config.ts';
import { html, type Html } from '../../html.ts';
import { t, th } from '../../i18n.ts';
import { cardHead, icon } from '../../ui.ts';
import { asset } from '../../web.ts';
import type { Tab } from './index.ts';

const inApp = (): Html => html`<div class="callout callout--income only-app" role="status">${icon('circle-check')}<span>${t('This is the app. It updates by itself.')}</span></div>`;

async function show(): Promise<Html> {
    const phone = onPhone();
    return html`<div class="grid grid-main">
        <div class="grid app-side">
        ${!phone && await onComputer()}
        <div class="card">
            ${cardHead(t('Finlora on your phone'), { sign: 'device-mobile', about: t('The same Finlora with its own icon, full screen, and always the newest version. No app store needed.') })}
            <div class="card__body stack-lg">
                ${phone ? html`${inApp()}
                <div class="only-browser" data-install hidden><button type="button" class="btn btn-primary btn-lg btn-block">${icon('download')} ${t('Install Finlora')}</button></div>` : html`<div class="scan">
                    <img src="${asset('images/app/qr.svg')}" width="132" height="132" alt="${t('QR code for {site}', { site: SHORT_LINK })}">
                    <p><strong>${t("Point your phone's camera at this code")}</strong><br>${th("or type {site} in your phone's browser.", { site: html`<strong class="nowrap">${SHORT_LINK}</strong>` })}</p>
                </div>`}
                <div${phone && html` class="only-browser"`}>${phoneSteps()}</div>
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

/** The Windows app where there is one; Chrome and Edge can also make a window of the website. */
async function onComputer(): Promise<Html> {
    const windows = visitorDevice() === 'windows' && windowsApp() !== null;
    return html`<div class="card">
            ${windows ? cardHead(t('Finlora for Windows'), { sign: 'brand-windows', about: t('A program of its own: it opens from the Start menu, stays signed in, and always shows the newest Finlora.') })
        : cardHead(t('Finlora on this computer'), { sign: 'device-laptop' })}
            <div class="card__body stack-lg">
                ${windows && !inWindowsApp() ? await windowsAppSteps('btn btn-primary btn-lg') : html`${inApp()}
                <p class="only-browser text-2">${t('Chrome and Edge can give Finlora its own window and icon too: use the install icon at the right end of the address bar.')}</p>
                <div class="only-browser" data-install hidden><button type="button" class="btn btn-secondary">${icon('download')} ${t('Install on this computer')}</button></div>`}
            </div>
        </div>`;
}

export const app: Tab = { name: 'App', sign: 'device-mobile', show };
