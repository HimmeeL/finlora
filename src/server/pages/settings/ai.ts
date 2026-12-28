/** Settings -> AI: how to connect an AI app such as Claude (ai.ts, mcp.ts), and the ones that are connected. */
import { connections, disconnect, isLocal, mcpUrl, returnHost } from '../../ai.ts';
import type { User } from '../../auth.ts';
import { inputId } from '../../ctx.ts';
import type { Row } from '../../db.ts';
import { buttonForm } from '../../dialogs.ts';
import { flash } from '../../forms.ts';
import { html, type Html } from '../../html.ts';
import { fmtDate, t, th } from '../../i18n.ts';
import { callout, cardHead, emptyState, icon, iconTile } from '../../ui.ts';
import type { Tab } from './index.ts';

async function end(uid: number): Promise<void> {
    if (await disconnect(uid, inputId('id'))) flash('success', t('Disconnected. That app can no longer use your Finlora.'));
    else flash('info', t('That app was already disconnected.'));
}

async function show({ id: uid }: User): Promise<Html> {
    const address = mcpUrl(), apps = await connections(uid), strong = (text: string): Html => html`<strong>${text}</strong>`;
    return html`<div class="grid grid-main">
        <div class="card">
            ${cardHead(t('Use Finlora from an AI app'), { sign: 'sparkles',
        about: t('Ask Claude to record your income and expenses, or to answer questions about your money. It works only after you allow it, and only on your Finlora.') })}
            <div class="card__body stack-lg">
                <div class="field">
                    <label class="label" for="mcp-url">${t('Connector address')}</label>
                    <div class="copy-field">
                        <input class="input" id="mcp-url" value="${address}" readonly spellcheck="false">
                        <button type="button" class="btn btn-secondary" data-copy="mcp-url">${icon('copy')} ${t('Copy')}</button>
                    </div>${isLocal(address) && html`
                    <span class="hint">${t('This Finlora runs on your computer, so only apps on this computer, such as Claude Code, can reach it.')}</span>`}
                </div>
                <div class="stack-sm">
                    <h3 class="ai-steps__title">${t('Claude on the web, desktop or phone')}</h3>
                    <ol class="ai-steps">
                        <li>${th('Open {settings} and choose {add}.', { settings: strong('Settings → Connectors'), add: strong('Add custom connector') })}</li>
                        <li>${t('Name it Finlora, paste the address above and add it.')}</li>
                        <li>${t('Press Connect, sign in to Finlora if asked, then press Allow.')}</li>
                        <li>${t('In a chat, turn on Finlora and ask, for example:')} <q>${t('Record lunch, 35,000 from Cash.')}</q></li>
                    </ol>
                </div>
                <div class="stack-sm">
                    <h3 class="ai-steps__title">Claude Code</h3>
                    <div class="copy-field">
                        <code class="code-line" id="mcp-command">claude mcp add --transport http finlora ${address}</code>
                        <button type="button" class="btn btn-secondary" data-copy="mcp-command" aria-label="${t('Copy the command')}">${icon('copy')} ${t('Copy')}</button>
                    </div>
                    <span class="hint">${t('Then type /mcp in Claude Code and choose Authenticate.')}</span>
                </div>
                ${returnHost(address).endsWith('.onrender.com') && callout('', 'moon',   // Render's free plan
        t("Finlora's free server sleeps after 15 minutes without visitors. If the AI app can't reach Finlora, open the Finlora website in your browser, wait a minute, and try again."), 'note')}
            </div>
        </div>
        <div class="card">
            ${cardHead(t('Connected apps'), { sign: 'plug-connected',
        about: t('They can see your accounts, transactions, budgets, goals and debts, and add, change or delete income, expenses and transfers. Changing your password disconnects them all.') })}
            ${apps.length ? html`<div class="list">${apps.map(connected)}</div>` : emptyState('plug-connected-x', t('No AI app is connected yet'), t('Follow the steps to connect Claude.'))}
        </div>
    </div>`;
}

function connected({ id, client_name: name, redirect_uri: returnTo, connected_at, last_used_at }: Row): Html {
    const local = isLocal(returnTo);
    return html`<div class="list-row ai-app" data-key="ai${id}">
        ${iconTile(local ? 'terminal-2' : 'sparkles', local ? 'slate' : 'teal')}
        <div class="list-row__main">
            <span class="list-row__title">${name}</span>
            <span class="ai-app__where">${local ? t('On your computer') : returnHost(returnTo)}</span>
            <span class="list-row__meta">${t('Connected {date}', { date: fmtDate(connected_at.slice(0, 10)) })}</span>${last_used_at && html`
            <span class="list-row__meta">${t('Last used {date}', { date: fmtDate(last_used_at.slice(0, 10)) })}</span>`}
            <div class="ai-app__action">${buttonForm({ action: 'ai_disconnect', tab: 'ai', id }, html`<button class="btn btn-secondary btn-sm" type="submit">${icon('unlink')} ${t('Disconnect')}</button>`,
        { ask: t('Disconnect {app}? It will no longer be able to use your Finlora.', { app: name }), yes: t('Disconnect') })}</div>
        </div>
    </div>`;
}

export const ai: Tab = { name: 'AI', sign: 'sparkles', forms: { ai_disconnect: end }, show };
