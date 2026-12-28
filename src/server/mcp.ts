/**
 * Finlora's MCP server (Model Context Protocol, https://modelcontextprotocol.io): the address AI apps such as Claude connect to,
 * https://<this site>/mcp. One POST for each JSON-RPC message, answered with JSON; no sessions and no event stream. How an app
 * gets in: ai.ts. What it can do there: mcp-tools.ts.
 *
 * Two generations of MCP are spoken:
 * - 2026-07-28: every request carries params._meta (the version, what the app can do), the headers MCP-Protocol-Version,
 *   Mcp-Method and Mcp-Name repeat the body, server/discover describes the server, and results say resultType "complete".
 * - 2025-03-26 to 2025-11-25: "initialize" comes first, then plain requests.
 */
import { bearer, connectionOf, SCOPE } from './ai.ts';
import { VERSION } from './config.ts';
import { Answer, answerJson, ctx, cut, known, origin, passOn, Refused } from './ctx.ts';
import { DbUnavailable, q, type Row } from './db.ts';
import { fromJson } from './http.ts';
import { isObject, TOOLS } from './mcp-tools.ts';
import { nowText, secondsOf, unixTime } from './time.ts';

const NEW = ['2026-07-28'], OLD = ['2025-11-25', '2025-06-18', '2025-03-26'];
const SERVER = { name: 'finlora', version: VERSION };
const CALLS = 200;   // a connection may use the tools so often in 10 minutes

const INSTRUCTIONS = "Finlora is the user's own money notebook, in Indonesian rupiah (IDR). Start with get_overview: it gives today's date "
    + "and the accounts and categories with their IDs, plus this month's totals, budgets, savings goals and debts. "
    + 'Amounts are whole rupiah, without decimals or separators (25rb = 25000, 1,5 juta = 1500000). An account with a '
    + '"currency" (such as USD, SGD or USDC) is different: amounts in it are in that currency, decimals allowed '
    + '(12.5), and Finlora works out the rupiah value itself. Dates are YYYY-MM-DD '
    + 'in Asia/Jakarta time; a date after today makes an entry scheduled. To record several entries, send them together '
    + 'in one add_transactions call. Use the account and category the user named; when that is unclear, ask instead of '
    + 'guessing. list_transactions gives each entry a ref (transaction:ID or transfer:ID) for update_transaction and '
    + 'delete_transaction. Savings, debts and balance adjustments are read-only here: the user manages them in Finlora.';

const VERSION_META = 'io.modelcontextprotocol/protocolVersion', CAN_META = 'io.modelcontextprotocol/clientCapabilities';

type Id = string | number | null;
interface Message { id: string | number; method: string; params: Record<string, unknown>; meta: Record<string, unknown> }

/** An error of the protocol (JSON-RPC), sent with this HTTP status. */
const wrong = (status: number, id: Id, code: number, message: string, data?: object): never => answerJson(status, { jsonrpc: '2.0', id, error: { code, message, data } });

export async function mcp(): Promise<never> {
    let id: Id = null;
    try {
        const connection = await comesIn(), message = read();
        ({ id } = message);
        if (message.method === 'initialize') return initialize(message);
        return await (VERSION_META in message.meta ? inNew(message, connection) : inOld(message, connection));
    } catch (e) {
        passOn(e);
        console.error('Finlora MCP:', e);
        return wrong(e instanceof DbUnavailable ? 503 : 500, id, -32603, 'Finlora had a problem and could not finish. Try again in a moment.');
    }
}

// ---------------------------------------------------------------------------
// Who asks, and what
// ---------------------------------------------------------------------------
/** The connection (a row of ai_grants) this request belongs to. */
async function comesIn(): Promise<Row> {
    const c = ctx(), from = c.header('origin'), here = origin();
    // Pages of other sites must not use this (the MCP spec asks servers to look at Origin): only Claude, and developers' tools on this computer.
    if (from && ![here, 'https://claude.ai', 'https://claude.com'].includes(from) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(from)) {
        return wrong(403, null, -32600, 'Requests from this origin are not allowed.');
    }
    if (!here) return wrong(400, null, -32600, 'Unknown host name.');
    if (c.method !== 'POST') return answerJson(405, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Send MCP messages with POST.' } }, { Allow: 'POST' });

    const token = bearer(), its = await connectionOf(token);
    if (!its) {   // not signed in, or the token ended: with this answer the app starts to sign in
        const about = `${here}/.well-known/oauth-protected-resource/mcp${c.path.endsWith('/') ? '/' : ''}`;
        return answerJson(401, { error: 'invalid_token', error_description: 'Sign in to Finlora to use it.' }, {
            'WWW-Authenticate': `Bearer resource_metadata="${about}", scope="${SCOPE}"${token && ', error="invalid_token", error_description="The token is not valid or has expired"'}`,
        });
    }
    // It is written down that the app is used: every 5 minutes at most, and once with each new token (ai.ts, tokensAgain()).
    if (its.access_used_at === null || secondsOf(its.last_used_at) < unixTime() - 300) {
        await q('UPDATE ai_grants SET access_used_at = COALESCE(access_used_at, ?), last_used_at = ? WHERE id = ?', [nowText(), nowText(), its.id]);
    }
    return its;
}

/** The message; one that needs no answer is accepted here. */
function read(): Message {
    const sent = fromJson(ctx().body.toString()), accepted = (): never => { throw new Answer(202, '', { 'Cache-Control': 'no-store' }); };
    if (Array.isArray(sent)) return wrong(400, null, -32600, 'Batches are not supported: send one message per request.');
    if (!isObject(sent)) return wrong(400, null, -32700, 'Parse error: send one JSON-RPC message.');
    if (sent.jsonrpc !== '2.0') return wrong(400, null, -32600, 'Not a JSON-RPC 2.0 message.');
    const { id, method, params = {} } = sent;
    if (method === undefined) return 'result' in sent || 'error' in sent ? accepted() : wrong(400, null, -32600, 'Invalid request.');   // (an answer: Finlora never asks anything)
    if (typeof method !== 'string') return wrong(400, null, -32600, 'The method must be text.');
    if (id === undefined) return accepted();   // a notification, such as notifications/initialized
    if (typeof id !== 'string' && !Number.isInteger(id)) return wrong(400, null, -32600, 'The id must be a string or a whole number.');
    if (!isObject(params)) return wrong(400, id as Id, -32602, 'params must be an object.');
    return { id: id as string | number, method, params, meta: isObject(params._meta) ? params._meta : {} };
}

// ---------------------------------------------------------------------------
// The two generations
// ---------------------------------------------------------------------------
/** Sends a result, in the words of its generation. */
type Send = (what: object) => never;
const sendOld = (id: Id): Send => (result) => answerJson(200, { jsonrpc: '2.0', id, result });
const sendNew = (id: Id): Send => (what) => answerJson(200, { jsonrpc: '2.0', id, result: { resultType: 'complete', ...what, _meta: { 'io.modelcontextprotocol/serverInfo': SERVER } } });

/** How apps from 2025 begin. Nothing is remembered of it: every request stands on its own. */
const initialize = ({ id, params: { protocolVersion: asked } }: Message): never => sendOld(id)({
    protocolVersion: OLD.includes(String(asked)) ? asked : OLD[0], capabilities: { tools: { listChanged: false } }, serverInfo: { ...SERVER, title: 'Finlora' }, instructions: INSTRUCTIONS,
});

async function inOld(message: Message, connection: Row): Promise<never> {
    const { id } = message, version = ctx().header('mcp-protocol-version');   // (without it: 2025-03-26)
    if (NEW.includes(version)) return wrong(400, id, -32602, `params._meta must carry ${VERSION_META} and ${CAN_META}.`);
    if (version && !OLD.includes(version)) return wrong(400, id, -32022, 'Unsupported protocol version.', { supported: [...NEW, ...OLD], requested: version });
    return await inBoth(message, connection, sendOld(id)) ?? wrong(200, id, -32601, 'Method not found: ' + cut(message.method, 80));
}

/** A header as the new generation writes it: what isn't plain text comes as =?base64?...?= */
const said = (header: string): string => ctx().header(header).replace(/^=\?base64\?([A-Za-z0-9+/]*={0,2})\?=$/, (_, text) => Buffer.from(text, 'base64').toString());

async function inNew(message: Message, connection: Row): Promise<never> {
    const { id, method, params, meta } = message, version = meta[VERSION_META];
    if (!NEW.includes(String(version))) return wrong(400, id, -32022, 'Unsupported protocol version.', { supported: NEW, requested: version });
    if (!isObject(meta[CAN_META])) return wrong(400, id, -32602, `params._meta must carry ${CAN_META}.`);
    // The headers must say the same as the body, so that nobody can fool a proxy that reads only them.
    const differs = (what: string): never => wrong(400, id, -32020, 'Header mismatch: ' + what);
    if (said('mcp-protocol-version') !== version) return differs(`the MCP-Protocol-Version header must be ${version}.`);
    if (said('mcp-method') !== method) return differs(`the Mcp-Method header must be ${cut(method, 80)}.`);
    const named = { 'tools/call': 'name', 'prompts/get': 'name', 'resources/read': 'uri' }[method], name = named && params[named];
    if (typeof name === 'string' && said('mcp-name') !== name) return differs(`the Mcp-Name header must match params.${named}.`);

    const send = sendNew(id);
    if (method === 'server/discover') return send({ supportedVersions: NEW, capabilities: { tools: {} }, instructions: INSTRUCTIONS });
    return await inBoth(message, connection, send) ?? wrong(404, id, -32601, 'Method not found: ' + cut(method, 80));
}

/** What both know. null: neither does. */
async function inBoth({ id, method, params }: Message, connection: Row, send: Send): Promise<null> {
    if (method === 'ping') return send({});
    if (method === 'tools/list') return send({ tools: Object.entries(TOOLS).map(([name, { run, ...its }]) => ({ name, ...its })) });
    if (method !== 'tools/call') return null;

    const { name } = params, args = params.arguments ?? {};
    if (typeof name !== 'string' || !known(TOOLS, name)) return wrong(200, id, -32602, 'Unknown tool: ' + (typeof name === 'string' ? cut(name, 80) : '(none)'));
    if (!isObject(args)) return wrong(200, id, -32602, 'arguments must be an object.');
    let data: object;
    try {
        if (!await mayCall(connection)) throw new Refused('Too many requests from this app. Wait a few minutes, then try again.');
        data = await TOOLS[name].run(connection.user_id, args);
    } catch (e) {
        if (!(e instanceof Refused)) throw e;
        return send({ content: [{ type: 'text', text: e.message }], isError: true });   // the AI reads what was wrong and can put it right
    }
    return send({ content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data, isError: false });
}

/** Counts a call; false when there were too many. */
async function mayCall({ id, window_at: since, window_calls: calls }: Row): Promise<boolean> {
    const fresh = !since || secondsOf(since) < unixTime() - 600;
    if (!fresh && calls >= CALLS) return false;
    if (fresh) await q('UPDATE ai_grants SET window_at = ?, window_calls = 1 WHERE id = ?', [nowText(), id]);
    else await q('UPDATE ai_grants SET window_calls = window_calls + 1 WHERE id = ?', [id]);
    return true;
}
