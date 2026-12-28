/**
 * Settings: the profile, categories, security, Finlora as an app, AI apps, and for the owner Hyperliquid. Each tab has a file of its
 * own with what its forms do and what it shows.
 */
import { requireLogin, type User } from '../../auth.ts';
import { BUILD, RELEASED, VERSION } from '../../config.ts';
import { input, isPost, known, onThisComputer, url } from '../../ctx.ts';
import { csrfField, handleForm } from '../../forms.ts';
import { googleReady } from '../../google.ts';
import { html, type Html } from '../../html.ts';
import { hyperliquidAllowed } from '../../hyperliquid.ts';
import { fmtDate, t } from '../../i18n.ts';
import { appPage } from '../../layout.ts';
import { icon, tabs } from '../../ui.ts';
import { ai } from './ai.ts';
import { app } from './app.ts';
import { categories } from './categories.ts';
import { profile } from './profile.ts';
import { security } from './security.ts';
import { wallet } from './wallet.ts';

export interface Tab {
    name: string;
    sign: string;
    /** What its forms do, by their "action". */
    forms?: Record<string, (uid: number) => Promise<string | void>>;
    show: (user: User) => Promise<Html>;
    /** A number beside its name. */
    count?: (uid: number) => Promise<number>;
    scripts?: string[];
}

export async function settings(): Promise<Html> {
    const user = await requireLogin();
    const all: Record<string, Tab> = { profile, categories, security, app, ai, ...hyperliquidAllowed(user.id) && { hyperliquid: wallet } };
    const key = known(all, input('tab')) ? input('tab') : 'profile', now = all[key];
    if (isPost()) return handleForm(Object.assign({}, ...Object.values(all).map((tab) => tab.forms)), user.id, url('/settings', { tab: key }));

    const list: Parameters<typeof tabs>[1] = [];
    for (const [one, { name, sign, count }] of Object.entries(all)) {
        list.push({ to: url('/settings', { tab: one }), name: html`${icon(sign)} ${t(name)}`, active: one === key, count: await count?.(user.id) });
    }
    return appPage({ title: t('Settings'), active: 'settings', subtitle: t('Your profile, categories, security and apps'), googleFont: googleReady, scripts: now.scripts }, html`
${googleReady && html`<form method="post" id="google-form" data-native hidden>${csrfField()}<input type="hidden" name="action" value="google"><input type="hidden" name="tab" value="${key}"></form>`}
${tabs(t('Settings sections'), list)}

${await now.show(user)}

<p class="app-version">
    <span>${icon('info-circle')} ${t('Version {version}', { version: VERSION })} <i class="sep"></i> ${t('Released {date}', { date: fmtDate(RELEASED) })}</span>
    <span>${onThisComputer() ? t('On this computer') : html`<span class="only-browser">${t('Website')}</span><span class="only-app">${t('App')}</span>`}${BUILD && html` <i class="sep"></i> ${t('build {code}', { code: BUILD })}`}</span>
</p>`);
}
