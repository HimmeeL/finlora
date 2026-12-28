/**
 * Finlora for AI apps: signing in (OAuth 2.1 with PKCE, as the MCP authorization spec asks).
 *
 * An AI app such as Claude connects to https://<this site>/mcp (mcp.ts). Without a token it gets "401", reads the documents
 * below, sends the user to Finlora's "Allow access" page, and then gets a token that works for that user's Finlora only:
 *
 *   /.well-known/oauth-protected-resource     what /mcp is and where to sign in for it (RFC 9728)
 *   /.well-known/oauth-authorization-server   the sign-in addresses (RFC 8414)
 *   /oauth/register    an app introduces itself (RFC 7591). Nothing is stored: its client_id carries its name and return
 *                      addresses, and they are checked on every use.
 *   /oauth/authorize   the "Allow access" page (pages/authorize.ts)
 *   /oauth/token       one-time code -> tokens; refresh token -> new tokens (each works once)
 *
 * Tokens are random; the database keeps only their SHA-256 (table ai_grants, one row per app the user allowed). Settings -> AI
 * lists the connected apps and disconnects them. Changing or resetting the password disconnects them all (auth.ts).
 */
import { createHash, randomBytes } from 'node:crypto';
import { answerJson, ctx, cut, origin } from './ctx.ts';
import { insertId, q, row, rows, type Row } from './db.ts';
import { markChanged, sameText, sha256 } from './forms.ts';
import { fromJson } from './http.ts';
import { nowText, secondsOf, unixTime } from './time.ts';

export const SCOPE = 'finote';
const ACCESS = 30 * 86400;      // seconds an access token works; then the app gets a new one with its refresh token
const IDLE = 400 * 86400;       // a connection not used for this long ends
const CODE = 300;               // the one-time code from the "Allow access" page: 5 minutes
const MOST = 20;                // connected apps per account (the ones unused for longest go first)
/**
 * Where an app may send the user back to after "Allow": Claude on the web, desktop and phone (claude.com is the address Anthropic
 * may move to). Apps on the user's own computer, such as Claude Code, use http://localhost or http://127.0.0.1 on any port.
 */
const RETURNS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];

/** The address AI apps connect to: what the user pastes into Claude. */
export const mcpUrl = (): string => origin() + '/mcp';
/** A token's "resource" (RFC 8707): that address, with or without a final slash. */
export const ourResource = (address: string): boolean => address === mcpUrl() || address === mcpUrl() + '/';

/** An OAuth error (RFC 6749 5.2). */
const wrong = (status: number, error: string, error_description: string): never => answerJson(status, { error, error_description });

// ---------------------------------------------------------------------------
// Apps and their return addresses
// ---------------------------------------------------------------------------
const ON_THIS_COMPUTER = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?(?=[/?]|$)[^#]*$/;
/** The address of an app on the user's own computer: http://localhost[:port]/... or http://127.0.0.1[:port]/... */
export const isLocal = (address: string): boolean => ON_THIS_COMPUTER.test(address);
/** A return address an app may register. */
export const mayReturnTo = (address: string): boolean => address.length <= 255 && !/[\x00-\x20\x7f"<>\\^`{|}]/.test(address) && (RETURNS.includes(address) || isLocal(address));

/** Is the address the app asks for the one it registered? Exactly; on this computer the port may be another one (RFC 8252 7.3). */
export function sameReturn(registered: string, asked: string): boolean {
    const portless = (address: string): string => address.replace(/^(http:\/\/[^/:?]+):\d+/, '$1');
    return registered === asked || isLocal(registered) && isLocal(asked) && portless(registered) === portless(asked);
}

/** What the "Allow access" page and Settings say about a return address. */
export const returnHost = (address: string): string => URL.parse(address)?.host ?? '';

/** An app that introduced itself. */
export interface App { name: string; returns: string[]; key: string }
const appName = (name: unknown): string => cut((typeof name === 'string' ? name : '').replace(/[\p{C}\s]+/gu, ' ').trim() || 'AI app', 60);

/** The app behind a client_id, checked again. null: there is no such app. */
export function appOf(id: string): App | null {
    const its = id.length <= 2000 && id.startsWith('fnc_') ? fromJson(Buffer.from(id.slice(4), 'base64url').toString()) : null, returns: unknown = its?.r;
    if (typeof its?.n !== 'string' || !Array.isArray(returns) || !returns.length || returns.length > 5 || !returns.every((one) => typeof one === 'string' && mayReturnTo(one))) return null;
    return { name: appName(its.n), returns, key: sha256(id) };
}

// ---------------------------------------------------------------------------
// Connections (table ai_grants)
// ---------------------------------------------------------------------------
const newToken = (prefix: string): string => prefix + randomBytes(32).toString('base64url');

/** What the request says in its Authorization header behind "Bearer", or ''. */
export const bearer = (): string => /^Bearer\s+([\w.~+/-]{1,200}=*)$/i.exec(ctx().header('authorization').trim())?.[1] ?? '';
/** The connection a token belongs to, as long as the token is good; otherwise null. */
export async function connectionOf(token: string): Promise<Row | null> {
    const its = token ? await row('SELECT * FROM ai_grants WHERE access_hash = ?', [sha256(token)]) : null;
    return its && secondsOf(its.access_expires_at) > unixTime() && ourResource(its.resource) ? its : null;
}

/** What an app asked for on the "Allow access" page. */
export interface Asked { app: App; returnTo: string; challenge: string; state: string; resource: string; uid: number; at: number }
/** "Allow" was pressed: a new connection that waits for its one-time code. That code is the result. */
export async function allow(uid: number, { app, returnTo, resource, challenge }: Asked): Promise<string> {
    const code = newToken('fnac_');
    await insertId(`INSERT INTO ai_grants (user_id, client_key, client_name, redirect_uri, resource, code_hash, code_challenge, code_expires_at, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [uid, app.key, app.name, returnTo, resource, sha256(code), challenge, nowText(CODE), nowText()]);
    // Tidy up: codes nobody used, connections nobody used for long, more than MOST of this account.
    await q('DELETE FROM ai_grants WHERE (connected_at IS NULL AND code_expires_at < ?) OR COALESCE(last_used_at, created_at) < ?', [nowText(), nowText(-IDLE)]);
    await q('DELETE FROM ai_grants WHERE id IN (SELECT id FROM ai_grants WHERE user_id = ? ORDER BY COALESCE(last_used_at, created_at) DESC, id DESC OFFSET ?)', [uid, MOST]);
    return code;
}

/** The AI apps connected to an account, last used first. */
export const connections = (uid: number): Promise<Row[]> => rows(`SELECT id, client_name, redirect_uri, connected_at, last_used_at FROM ai_grants
              WHERE user_id = ? AND connected_at IS NOT NULL ORDER BY COALESCE(last_used_at, connected_at) DESC, id DESC`, [uid]);
/** Settings -> AI -> Disconnect. True when there was such a connection. */
export const disconnect = async (uid: number, id: number): Promise<boolean> => await q('DELETE FROM ai_grants WHERE id = ? AND user_id = ?', [id, uid]) > 0;

// ---------------------------------------------------------------------------
// What programs ask for
// ---------------------------------------------------------------------------
/** Only asked with this method, and under a name that can be one. */
function only(method: 'GET' | 'POST'): void {
    const { method: asked } = ctx();
    if (asked !== method && !(method === 'GET' && asked === 'HEAD')) answerJson(405, { error: 'invalid_request', error_description: `Use ${method}.` }, { Allow: method });
    if (!origin()) wrong(400, 'invalid_request', 'Unknown host name.');
}

/** What /mcp is and where to sign in for it (RFC 9728). */
export async function resourceDocument(): Promise<never> {
    only('GET');
    return answerJson(200, {
        resource: mcpUrl() + (ctx().path.endsWith('/') ? '/' : ''), authorization_servers: [origin()], scopes_supported: [SCOPE], bearer_methods_supported: ['header'], resource_name: 'Finlora',
    });
}

/** The sign-in addresses and what they can do (RFC 8414). */
export async function serverDocument(): Promise<never> {
    only('GET');
    const here = origin();
    return answerJson(200, {
        issuer: here, authorization_endpoint: here + '/oauth/authorize', token_endpoint: here + '/oauth/token', registration_endpoint: here + '/oauth/register',
        scopes_supported: [SCOPE], response_types_supported: ['code'], response_modes_supported: ['query'], grant_types_supported: ['authorization_code', 'refresh_token'],
        token_endpoint_auth_methods_supported: ['none'], code_challenge_methods_supported: ['S256'], authorization_response_iss_parameter_supported: true,
        service_documentation: here + '/settings?tab=ai',
    });
}

/**
 * An app introduces itself before it sends the user to "Allow access" (Dynamic Client Registration, RFC 7591). Only public apps
 * (no secret; PKCE protects the sign-in), and only return addresses that mayReturnTo().
 */
export async function register(): Promise<never> {
    only('POST');
    const says = ctx().body.length <= 20_000 ? fromJson(ctx().body.toString()) : null, asked: unknown = says?.redirect_uris;
    if (!says || typeof says !== 'object' || Array.isArray(says)) return wrong(400, 'invalid_client_metadata', 'Send the client metadata as a JSON object.');
    if (!Array.isArray(asked) || !asked.length || asked.length > 5) return wrong(400, 'invalid_redirect_uri', 'Give one to five redirect_uris.');
    if (!asked.every((one) => typeof one === 'string' && mayReturnTo(one))) {
        return wrong(400, 'invalid_redirect_uri', `Finlora sends people back only to Claude (${RETURNS[0]}) or to an app on their own computer (http://localhost or http://127.0.0.1).`);
    }
    const returns = [...new Set(asked)], name = appName(says.client_name);
    return answerJson(201, {   // whatever else the app asked for, this is what it gets (RFC 7591 lets the server decide)
        client_id: 'fnc_' + Buffer.from(JSON.stringify({ n: name, r: returns })).toString('base64url'), client_id_issued_at: unixTime(), client_name: name, redirect_uris: returns,
        grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', scope: SCOPE,
    });
}

/** Tokens: for the one-time code from "Allow access" and the PKCE verifier, or for a refresh token, which then stops working. */
export async function token(): Promise<never> {
    only('POST');
    const c = ctx(), { body } = c, json = /json/i.test(c.header('content-type'));
    if (body.length > 65_536) return wrong(413, 'invalid_request', 'The request is too large.');
    const sent = new Map(Object.entries(json ? fromJson(body.toString()) ?? {} : Object.fromEntries(new URLSearchParams(body.toString()))));
    const said = (name: string): string => { const value = sent.get(name); return typeof value === 'string' ? value : ''; };
    // Which app asks: its client_id in the body, or as the user name of HTTP Basic (without a password).
    const basic = /^Basic\s+([\w+/]+=*)$/i.exec(c.header('authorization').trim())?.[1];
    const app = appOf(said('client_id') || (basic ? decodeURIComponent(Buffer.from(basic, 'base64').toString().split(':')[0]) : ''));
    if (!app) return wrong(401, 'invalid_client', 'Unknown client. Register again.');   // Claude then registers again
    if (said('resource') && !ourResource(said('resource'))) return wrong(400, 'invalid_target', `Tokens are only for ${mcpUrl()}.`);
    if (said('grant_type') === 'authorization_code') return tokensForCode(app, said('code'), said('redirect_uri'), said('code_verifier'));
    if (said('grant_type') === 'refresh_token') return tokensAgain(app, said('refresh_token'));
    return wrong(400, 'unsupported_grant_type', 'Use authorization_code or refresh_token.');
}

/** New tokens, and what of them the database keeps. */
function newTokens(): { access: string; refresh: string; kept: string[]; answer: object } {
    const access = newToken('fnat_'), refresh = newToken('fnrt_');   // (RFC 6749 5.1)
    return { access, refresh, kept: [sha256(access), nowText(ACCESS), sha256(refresh)], answer: { access_token: access, token_type: 'Bearer', expires_in: ACCESS, refresh_token: refresh, scope: SCOPE } };
}
const end = (its: Row): Promise<number> => q('DELETE FROM ai_grants WHERE id = ?', [its.id]);

async function tokensForCode(app: App, code: string, returnTo: string, verifier: string): Promise<never> {
    const no = (why: string): never => wrong(400, 'invalid_grant', why);
    const its = code && code.length <= 200 ? await row('SELECT * FROM ai_grants WHERE code_hash = ?', [sha256(code)]) : null;
    if (!its) return no('The code is not valid.');
    if (its.connected_at !== null) {
        await end(its);   // a code works once. Used again, someone else may have it: the connection it made ends too.
        return no('The code was already used.');
    }
    if (secondsOf(its.code_expires_at) < unixTime()) {
        await end(its);
        return no('The code has expired. Connect again.');
    }
    if (its.client_key !== app.key) return no('The code was given to another client.');
    if (returnTo && returnTo !== its.redirect_uri) return no('redirect_uri does not match the one used to ask for the code.');
    if (!/^[\w.~-]{43,128}$/.test(verifier) || !sameText(its.code_challenge, createHash('sha256').update(verifier).digest('base64url'))) return no('The code_verifier does not match (PKCE).');
    const { kept, answer } = newTokens();
    const done = await q(`UPDATE ai_grants SET connected_at = ?, last_used_at = ?, code_challenge = NULL, access_used_at = NULL, access_hash = ?, access_expires_at = ?, refresh_hash = ?
                           WHERE id = ? AND connected_at IS NULL`, [nowText(), nowText(), ...kept, its.id]);
    if (!done) return no('The code was already used.');
    await markChanged(its.user_id);   // Settings -> AI, open in another tab, shows it by itself
    return answerJson(200, answer);
}

async function tokensAgain(app: App, old: string): Promise<never> {
    const no = (why: string): never => wrong(400, 'invalid_grant', why);
    if (!old || old.length > 200) return no('The refresh token is not valid.');
    const { kept, answer } = newTokens(), hash = sha256(old);
    for (let attempt = 0; attempt < 2; attempt++) {
        let its = await row('SELECT * FROM ai_grants WHERE refresh_hash = ?', [hash]), where = 'refresh_hash = ?';
        if (!its) {
            // The refresh token before the newest one. The app may never have received the newest (a slow server wake-up can cut
            // the answer off), so it works again, but only while the access token given with the newest one was never used. After
            // that, someone else has it.
            its = await row('SELECT * FROM ai_grants WHERE prev_refresh_hash = ?', [hash]);
            if (!its) return no('The refresh token is not valid. Connect again.');
            if (its.access_used_at !== null) {
                await end(its);
                return no('This refresh token was already used. Connect again.');
            }
            where = 'prev_refresh_hash = ? AND access_used_at IS NULL';
        }
        if (its.client_key !== app.key) return no('The refresh token belongs to another client.');
        if (secondsOf(its.last_used_at ?? its.created_at) < unixTime() - IDLE) {
            await end(its);
            return no('This connection was not used for too long. Connect again.');
        }
        const done = await q(`UPDATE ai_grants SET access_hash = ?, access_expires_at = ?, refresh_hash = ?, access_used_at = NULL, prev_refresh_hash = ?, last_used_at = ?
                               WHERE id = ? AND ${where}`, [...kept, hash, nowText(), its.id, hash]);
        if (done) return answerJson(200, answer);
        // Another refresh with the same token got there first: look again.
    }
    return no('The refresh token is not valid. Connect again.');
}
