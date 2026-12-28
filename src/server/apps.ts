/**
 * Finlora as an app: on phones (manifest.webmanifest, src/sw/) and on Windows (desktop/, src/desktop/, pages/download.ts).
 * People find both in Settings -> App and on the front page.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { currentUser } from './auth.ts';
import { ROOT, SHORT_LINK } from './config.ts';
import { ctx } from './ctx.ts';
import { each, html, type Html } from './html.ts';
import { t, th } from './i18n.ts';
import { icon } from './ui.ts';

/** This page is for the Windows app's own window (src/desktop/main.ts puts its name in the User-Agent). */
export const inWindowsApp = (): boolean => ctx().header('user-agent').includes(' FinoteApp/');

/** What the browser says it runs on (an iPad says it is a Mac). */
export function visitorDevice(): 'android' | 'iphone' | 'windows' | 'computer' {
    const ua = ctx().header('user-agent');
    return /Android/i.test(ua) ? 'android' : /iPhone|iPad|iPod/.test(ua) ? 'iphone' : ua.includes('Windows NT') ? 'windows' : 'computer';
}
export const onPhone = (): boolean => ['android', 'iphone'].includes(visitorDevice());

/** Made by desktop/build.ps1, together with latest.json; people get it from /download. */
export const WINDOWS_SETUP = path.join(ROOT, 'desktop/Finlora-Setup.exe');
const NEWS = path.join(ROOT, 'desktop/latest.json');
/** The Windows app that can be downloaded, or null when this copy of Finlora has none. */
export const windowsApp = (): { version: string; sha256: string; signature: string } | null =>
    existsSync(WINDOWS_SETUP) && existsSync(NEWS) ? JSON.parse(readFileSync(NEWS, 'utf8')) : null;

/** The button that downloads the Windows app and what comes after it, with the names Chrome, Edge and Windows give their buttons. */
export async function windowsAppSteps(button: string): Promise<Html> {
    const size = Math.round(statSync(WINDOWS_SETUP).size / 1048576) + ' MB';
    return html`<div class="get-app"><a class="${button}" href="/download" data-file>${icon('download')} ${t('Download for Windows')}</a><small>${
        t(await currentUser() ? 'Windows 10 or 11, {size}' : 'Windows 10 or 11, {size}. You sign in first.', { size })}</small></div>
<div class="how-to"><ol class="ai-steps"><li>${t('If your browser calls the file suspicious, choose "Download suspicious file" (Chrome) or "Keep" (Edge). Then open Finlora-Setup.exe.')}</li>
<li>${t('If Windows says it protected your PC, choose "More info" and then "Run anyway".')}</li>
<li>${t('Finlora opens by itself. Sign in once and you stay signed in.')}</li></ol>
<p class="hint">${t('They ask because Finlora is a student project without a paid certificate.')}</p></div>`;
}

/**
 * How to put Finlora on a phone, in the words the phones use themselves (Chrome's help "Use web apps", Apple's "Turn a website
 * into an app"). On a phone only the steps for that phone.
 */
export function phoneSteps(): Html {
    const site = html`<strong class="nowrap">${SHORT_LINK}</strong>`;
    const phones = {
        android: { name: 'Android', sign: 'brand-android', steps: [
            th('Open {site} in Chrome.', { site }),
            t('Tap ⋮ next to the address, then "Install and create shortcut" (older phones: "Add to Home screen").'),
            t('Choose "Install". Finlora is now among your apps.')] },
        iphone: { name: 'iPhone', sign: 'brand-apple', steps: [
            th('Open {site} in Safari.', { site }),
            t('Tap ⋯ and then Share, or the Share button itself.'),
            t('Choose "Add to Home Screen", leave "Open as Web App" on, and tap Add.')] },
    };
    const device = visitorDevice();
    return html`<div class="how-tos">${each(device === 'android' || device === 'iphone' ? [phones[device]] : Object.values(phones), ({ name, sign, steps }) =>
        html`<div class="how-to"><h3>${icon(sign)} ${name}</h3><ol class="ai-steps">${steps.map((step) => html`<li>${step}</li>`)}</ol></div>`)}</div>`;
}
