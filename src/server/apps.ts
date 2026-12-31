/**
 * Finlora as an app: on phones (manifest.webmanifest, src/sw/) and on Windows (desktop/, src/desktop/, pages/download.ts).
 * People find both in Settings -> App and on the front page.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { currentUser } from './auth.ts';
import { ROOT, SHORT_LINK } from './config.ts';
import { ctx } from './ctx.ts';
import { html, type Html, type Put } from './html.ts';
import { t, th } from './i18n.ts';
import { callout, icon } from './ui.ts';
import { asset } from './web.ts';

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

/** Where a phone gets the app (pages/get-app.ts). The QR code leads there, and it is short enough to type. */
export const PHONE_PAGE = SHORT_LINK + '/app';

/** On a computer: the way to a phone. The phone itself then shows what to press. */
export const scanForPhone = (): Html => html`<div class="scan">
    <img src="${asset('images/app/qr.svg')}" width="132" height="132" alt="${t('QR code for {site}', { site: PHONE_PAGE })}">
    <p><strong>${t("Point your phone's camera at this code")}</strong><br>${th('Your phone shows the rest. Or type {site} in its browser.', { site: html`<strong class="nowrap">${PHONE_PAGE}</strong>` })}</p>
</div>`;

/**
 * On a phone: puts Finlora among its apps. Chrome lets our button do it (app.ts), but only once somebody has been on the site for
 * half a minute and has touched it. Until then, and always on an iPhone, it is done by hand: two taps, in the words the phones use
 * themselves (Chrome's help "Use web apps", Apple's "Turn a website into an app").
 */
export function installHere(): Html {
    const byHand = (steps: Put[]): Html => html`<ol class="ai-steps">${steps.map((step) => html`<li>${step}</li>`)}</ol>`;
    if (/iPhone|iPad|iPod|Macintosh/.test(ctx().header('user-agent'))) {   // (an iPad says it is a Mac)
        return byHand([
            th('Tap ⋯ and then {icon} Share, or that button itself.', { icon: icon('share-2') }),
            th('Choose {icon} "Add to Home Screen", leave "Open as Web App" on, and tap Add.', { icon: icon('square-plus') })]);
    }
    return html`<div class="install">
    <button type="button" class="btn btn-primary btn-lg btn-block" data-install-now>${icon('download')} ${t('Install Finlora')}</button>
    <div data-by-hand role="status" hidden><p>${t('This browser needs two taps for it:')}</p>${byHand([
        t('Tap ⋮ next to the address, then "Install and create shortcut" (older phones: "Add to Home screen").'),
        t('Choose "Install". Finlora is now among your apps.')])}</div>
    <div data-installed hidden>${callout('income', 'circle-check', t('Finlora is installed. Open it from its own icon.'), 'status')}</div>
</div>`;
}
