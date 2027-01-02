/**
 * Finlora as an app, on phones and computers: the browser installs the website itself (manifest.webmanifest, src/sw/). Nothing is
 * downloaded, so nothing warns. People find it in Settings -> App, on the front page, and on a phone at /app.
 * The program for Windows (desktop/, src/desktop/) goes on for whoever has it, and for the Microsoft Store.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, SHORT_LINK } from './config.ts';
import { ctx, origin } from './ctx.ts';
import { html, type Html, type Put } from './html.ts';
import { t, th } from './i18n.ts';
import { callout, icon } from './ui.ts';
import { asset } from './web.ts';

/** This page is for the Windows app's own window (src/desktop/main.ts puts its name in the User-Agent). */
export const inWindowsApp = (): boolean => ctx().header('user-agent').includes(' FinoteApp/');

/** What the browser says it runs on. An iPad says it is a Mac, Samsung's browser on a tablet says Linux, and Huawei's newest phones run OpenHarmony. */
export function visitorDevice(): 'android' | 'iphone' | 'windows' | 'computer' {
    const ua = ctx().header('user-agent');
    return /Android|OpenHarmony|Linux .*SamsungBrowser/i.test(ua) ? 'android' : /iPhone|iPad|iPod/.test(ua) ? 'iphone' : ua.includes('Windows NT') ? 'windows' : 'computer';
}
export const onPhone = (): boolean => ['android', 'iphone'].includes(visitorDevice());

/** Made by desktop/build.ps1, together with latest.json. Only for the program that is installed already (pages/download.ts). */
export const WINDOWS_SETUP = path.join(ROOT, 'desktop/Finlora-Setup.exe');
const NEWS = path.join(ROOT, 'desktop/latest.json');
/** The newest program for Windows, or null when this copy of Finlora has none. */
export const windowsApp = (): { version: string; sha256: string; signature: string } | null =>
    existsSync(WINDOWS_SETUP) && existsSync(NEWS) ? JSON.parse(readFileSync(NEWS, 'utf8')) : null;

/** Where a phone gets the app (pages/get-app.ts). The QR code leads there, and it is short enough to type. */
export const PHONE_PAGE = SHORT_LINK + '/app';

/** On a computer: the way to a phone, with its camera or without one. The phone itself then shows what to press. */
export const scanForPhone = (): Html => html`<div class="scan">
    <img src="${asset('images/app/qr.svg')}" width="152" height="152" alt="${t('QR code for {site}', { site: PHONE_PAGE })}">
    <div>
        <p><strong>${t("Point your phone's camera at this code, then tap the link it shows")}</strong></p>
        <p>${t('No camera? Send the link to your phone:')}</p>
        <div class="scan__send">
            <a class="btn btn-secondary btn-sm" href="https://wa.me/?text=${encodeURIComponent(`${t('Finlora on your phone')}: https://${PHONE_PAGE}`)}" target="_blank" rel="noopener noreferrer">${icon('brand-whatsapp')} WhatsApp</a>
            <button type="button" class="btn btn-secondary btn-sm" data-copy="phone-page">${icon('copy')} ${t('Copy link')}</button>
        </div>
        <p>${th('Or type {site} in its browser.', { site: html`<data class="nowrap" id="phone-page" value="https://${PHONE_PAGE}">${PHONE_PAGE}</data>` })}</p>
    </div>
</div>`;

/**
 * A browser on Android that isn't Chrome: the one that Samsung, Xiaomi, OPPO, vivo, Infinix or Huawei put on their phones, Opera,
 * Firefox, the ones inside other apps. Each adds a name of its own to what Chrome says. An app is wrapped by the browser that
 * installs it, and Samsung's wrapping is so old that the phone calls the app unsafe; Chrome's is Google's own and new. So with these
 * browsers there is no manifest (layout.ts), with that nothing to install, and our button goes on in Chrome.
 */
export const besideChrome = (): boolean => visitorDevice() === 'android'
    && !/\(KHTML, like Gecko\) Chrome\/[\d.]+( Mobile)? Safari\/[\d.]+$/.test(ctx().header('user-agent'));

/**
 * Puts Finlora among the apps of this device: one button, and the browser asks with a window of its own (src/page/app.ts,
 * "Finlora as an app"). Chrome and Edge on a computer do that at once. Chrome on a phone does it once somebody has been on the site
 * for a while and has touched it; until then the button shows the two taps by hand, in the words of Chrome's help ("Use web apps").
 * Apple lets no website ask, so Safari has two steps instead of a button (Apple's help: "Turn a website into an app").
 *
 * phone: it is one, or a tablet. (That often says it is a Mac or runs Linux, so /app takes it for one.)
 */
export function installHere(look = 'btn btn-primary btn-lg', phone = onPhone()): Html {
    const ua = ctx().header('user-agent'), site = html`<strong class="nowrap">${PHONE_PAGE}</strong>`;
    const byHand = (steps: Put[]): Html => html`<ol class="ai-steps">${steps.map((step) => html`<li>${step}</li>`)}</ol>`;
    if (visitorDevice() === 'iphone') {
        return byHand([
            ...ua.includes(' Safari/') ? [] : [th('Open {site} in Safari.', { site })],   // (a browser inside another app can't do it)
            th('Tap ⋯ and then {icon} Share, or that button itself.', { icon: icon('share-2') }),
            th('Choose {icon} "Add to Home Screen", leave "Open as Web App" on, and tap Add.', { icon: icon('square-plus') })]);
    }
    if (/Macintosh.* Version\/[\d.]+ Safari/.test(ua)) {
        return byHand([
            th('Open {icon} Share in Safari.', { icon: icon('share-2') }),
            th('Choose {icon} "Add to Home Screen" on an iPad or "Add to Dock" on a Mac, and then Add.', { icon: icon('square-plus') })]);
    }
    if (besideChrome()) {
        // Without Chrome a phone ends up at ?here. What a browser's own menu puts on the screen there is only a link, so nothing warns either.
        if ('here' in ctx().query || ua.includes('OpenHarmony')) return html`<div class="install">
    <p>${th('Is Chrome on this phone? Type {site} there.', { site })}</p>
    <p>${t('No Chrome? Open the menu of this browser and choose "Add to Home screen".')}</p>
</div>`;
        const here = origin(), back = encodeURIComponent(here + '/app?here');
        return html`<div class="install">
    <a class="${look}" href="intent://${here.replace(/^\w+:\/\//, '')}/app#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${back};end">${icon('brand-chrome')} ${t('Install with Chrome')}</a>
    <p>${t('Finlora opens in Chrome and is installed from there.')} <a href="/app?here">${t("Chrome doesn't open?")}</a></p>
</div>`;
    }
    return html`<div class="install">
    <button type="button" class="${look}" data-install-now>${icon('download')} ${t('Install Finlora')}</button>
    <div data-by-hand role="status" hidden>${phone ? html`<p><strong>${t('This browser needs two taps for it:')}</strong></p>${byHand([
        t('Tap ⋮ next to the address, then "Install and create shortcut" (older phones: "Add to Home screen").'),
        t('Choose "Install". Finlora is now among your apps.')])}` : html`<p>${t('Click the install icon at the right end of the address bar. No icon there? Open Finlora in Chrome or Edge.')}</p>`}</div>
    <p data-ready role="status" hidden><strong>${t('Ready now. Tap the button once more.')}</strong></p>
    <div data-installed hidden>${callout('income', 'circle-check', t('Finlora is installed. Open it from its own icon.'), 'status')}</div>
</div>`;
}
