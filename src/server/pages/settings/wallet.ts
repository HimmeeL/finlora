/** Settings -> Hyperliquid, which only the owner has (hyperliquid.ts): connect the wallet's address, to read its balance. */
import type { User } from '../../auth.ts';
import { input, Refused } from '../../ctx.ts';
import { buttonForm } from '../../dialogs.ts';
import { csrfField, flash } from '../../forms.ts';
import { html, type Html } from '../../html.ts';
import { hyperliquidBalance, hyperliquidConnect, hyperliquidDisconnect, hyperliquidFigures, hyperliquidLink, shortAddress, textAddress, textSecret } from '../../hyperliquid.ts';
import { fmtClock, fmtDate, t } from '../../i18n.ts';
import { badge, callout, cardHead, icon } from '../../ui.ts';
import type { Tab } from './index.ts';
import { askYou, onlyYou, youAre } from './you.ts';

async function connect(uid: number): Promise<void> {
    await onlyYou(uid, 'password', ['Password is not correct. Nothing was connected.', 'Confirm with Google first. Nothing was connected.']);
    const wrong = await hyperliquidConnect(uid, input('address'));
    if (wrong) throw new Refused(wrong);
    flash('success', t('Hyperliquid is connected. Its balance now counts in your total.'));
}

async function end(uid: number): Promise<void> {
    await hyperliquidDisconnect(uid);
    flash('success', t('Hyperliquid is disconnected. Its address and balance were removed from Finlora.'));
}

async function show({ id: uid }: User): Promise<Html> {
    const can = (sign: string, text: string): Html => html`<li>${icon(sign)}<span>${text}</span></li>`;
    return html`<div class="grid grid-main plain-x">
        ${await hyperliquidLink(uid) ? await balance(uid) : await address(uid)}
        <div class="card card--warm">
            ${cardHead(t('What Finlora can do with it'), { sign: 'shield-lock' })}
            <ul class="card__body consent__list">
                ${can('eye', t("It only reads the balance. A wallet address can't be used for anything else."))}
                ${can('ban', t("It can't trade, transfer or withdraw."))}
                ${can('key-off', t('It never asks for a private key or seed phrase. Never type those here or on any other website.'))}
                ${can('user-shield', t("Only your Finlora account has this page. Other users can't see it and can't connect Hyperliquid."))}
                ${can('sparkles', t("AI apps connected to your Finlora don't get this balance."))}
                ${can('info-circle', t('Not counted: money on HyperEVM or in another wallet.'))}
            </ul>
        </div>
    </div>`;
}

async function balance(uid: number): Promise<Html> {
    const link = (await hyperliquidLink(uid))!, now = await hyperliquidBalance(uid);
    return html`<div class="card">
            ${cardHead(t('Your Hyperliquid balance'), { sign: 'chart-candle', right: badge(t('Read-only'), 'income', 'eye'),
        about: t('Wallet {address}, connected {date}', { address: shortAddress(link.address), date: fmtDate(link.created_at.slice(0, 10)) }) })}
            <div class="card__body stack-lg">
                ${now ? html`${hyperliquidFigures(now)}
                <span class="hint">${t('Updated {time}. Finlora reads it again when you open a page, at most every two minutes. It counts in your total balance and net worth, not in your emergency cushion.', { time: fmtClock(now.at) })}</span>`
        : callout('warning', 'cloud-off', t("Hyperliquid isn't answering right now. Try again in a few minutes."))}
                ${buttonForm({ action: 'hyperliquid_disconnect', tab: 'hyperliquid' }, html`<button class="btn btn-secondary" type="submit">${icon('unlink')} ${t('Disconnect')}</button>`,
        { ask: t('Disconnect Hyperliquid? Finlora forgets the address and its balance leaves your total. Your money on Hyperliquid is not touched.'), yes: t('Disconnect') })}
            </div>
        </div>`;
}

/** The form for the address. src/page/wallet.ts looks at it before it is sent: a private key pasted by mistake doesn't even leave the browser. */
async function address(uid: number): Promise<Html> {
    const you = await youAre(uid);
    return html`<div class="card">
            ${cardHead(t('Connect your Hyperliquid balance'), { sign: 'chart-candle', about: t('See it here in USDC and in rupiah, counted in your total balance and net worth.') })}
            <form method="post" class="card__body form" autocomplete="off" id="wallet-form" data-secret="${textSecret()}" data-wrong="${textAddress()}">
                ${csrfField()}<input type="hidden" name="action" value="hyperliquid_connect"><input type="hidden" name="tab" value="hyperliquid">
                <div class="field">
                    <label class="label" for="hl-address">${t('Wallet address')}</label>
                    <input class="input input--mono" id="hl-address" name="address" placeholder="0x…" autocomplete="off" autocapitalize="off" spellcheck="false" required>
                    <span class="hint">${t('The address of your main account: 0x and 40 characters. Sub-accounts are added by themselves.')}</span>
                </div>
                ${askYou(you, 'hl-pw', { hint: t("Only to make sure it's you. It is not a Hyperliquid password, and never a private key.") })}
                <div><button class="btn btn-primary" type="submit"${!you.password && !you.fresh && html` disabled`}>${icon('plug-connected')} ${t('Connect')}</button></div>
            </form>
        </div>`;
}

export const wallet: Tab = { name: 'Hyperliquid', sign: 'chart-candle', forms: { hyperliquid_connect: connect, hyperliquid_disconnect: end }, show, scripts: ['js/wallet.js'] };
