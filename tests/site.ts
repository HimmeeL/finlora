/**
 * For the tests: a Finlora of their own, with a database in memory, and somebody with a browser.
 *
 *   npm test                          all of them
 *   node --test tests/money.test.ts   one of them (after npm run build)
 */
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import http, { type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after } from 'node:test';
import { memoryDb } from '../src/tools/memory-db.ts';

export interface Answer { status: number; headers: IncomingHttpHeaders; text: string }

/** Starts Finlora in this process and gives its address back. Another website's services are never asked: .env doesn't count here. */
export async function startSite(more: Record<string, string> = {}): Promise<string> {
    const db = await memoryDb();
    Object.assign(process.env, { APP_URL: '', TRUST_PROXY: '', MAIL_SCRIPT_URL: '', GOOGLE_CLIENT_ID: '', HYPERLIQUID_OWNER_ID: '' }, db.settings, { PORT: '0', FINLORA_HOST: '127.0.0.1' }, more);
    const { server } = await import('../src/server/web.ts');
    const { closeDb } = await import('../src/server/db.ts');
    const { makeReady } = await import('../src/server/start.ts');
    await makeReady();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    after(async () => {
        server.close();
        server.closeAllConnections();
        await closeDb();
        await db.stop();
    });
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', '#39': "'", '#039': "'" };
/** &amp; -> & */
export const plain = (html: string): string => html.replace(/&(#?\w+);/g, (all, name: string) => NAMED[name] ?? (/^#\d+$/.test(name) ? String.fromCodePoint(Number(name.slice(1))) : all));

/** What somebody reads on a page: the title, the page itself and the dialogs that belong to it, one line per piece. */
export function wordsOf(html: string): string {
    const title = /<title>([^<]*)/.exec(html)?.[1] ?? '';
    const body = html.replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/g, '');
    const page = /<main\b[\s\S]*?<\/main>/.exec(body)?.[0] ?? body;
    const dialogs = [...body.matchAll(/<div class="modal[^"]*" id="([^"]+)"[\s\S]*?(?=<div class="modal|<nav class="tabbar|<div id="toast|$)/g)]
        .filter(([, id]) => !['tx-modal', 'plan-modal', 'confirm-modal'].includes(id)).map(([all, id]) => `\n[${id}]\n${all}`);
    const lines = (page + dialogs.join(''))
        .replace(/<canvas[^>]*? data-chart="([^"]*)"[^>]*>/g, '\n(chart) $1\n')
        .replace(/<input[^>]*? value="([^"]*)"[^>]*>/g, (all, value: string) => /type="(hidden|radio|checkbox)"/.test(all) ? '' : `\n(field) ${value}\n`)
        .replace(/<\/?(a|b|strong|em|i|small|span|abbr|time|label)\b[^>]*>/g, ' ')
        .replace(/<[^>]+>/g, '\n');
    return plain([title, ...lines.split('\n')].map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')) + '\n';
}

/** Somebody with a browser: keeps its cookies, and doesn't follow redirects. */
export class Visitor {
    readonly cookies = new Map<string, string>();
    readonly site: string;
    constructor(site: string) { this.site = site; }

    /** Asks for a page, or sends a form there. */
    async open(path: string, form?: Record<string, string>, headers: Record<string, string> = {}): Promise<Answer> {
        const answer = await this.ask(path, form && new URLSearchParams(form).toString(), headers);
        const parts: Buffer[] = [];
        for await (const part of answer) parts.push(part as Buffer);
        return { status: answer.statusCode!, headers: answer.headers, text: Buffer.concat(parts).toString() };
    }

    /** The same, but the answer is read by the caller (the live line has no end). */
    async ask(path: string, body?: string, headers: Record<string, string> = {}): Promise<http.IncomingMessage> {
        const request = http.request(this.site + path, {
            method: body === undefined ? 'GET' : 'POST', agent: false,
            headers: {
                ...(this.cookies.size && { Cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ') }),
                ...(body !== undefined && { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body), Origin: this.site, Referer: this.site + path }), ...headers,
            },
        });
        request.end(body);
        const [answer] = await once(request, 'response') as [http.IncomingMessage];
        for (const cookie of answer.headers['set-cookie'] ?? []) {
            const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie)!;
            if (value === '' || /max-age=0/i.test(cookie)) this.cookies.delete(name); else this.cookies.set(name, value);
        }
        return answer;
    }

    /** The hidden fields of the form with this in it, on this page: they go along with whatever is typed. */
    async form(path: string, mark: string): Promise<Record<string, string>> {
        const { text } = await this.open(path), form = [...text.matchAll(/<form\b[\s\S]*?<\/form>/g)].map((m) => m[0]).find((f) => f.includes(mark));
        if (!form) throw new Error(`No form with ${mark} on ${path}`);
        return Object.fromEntries([...form.matchAll(/<input type="hidden"[^>]*>/g)].map(([tag]) => [/name="([^"]*)"/.exec(tag)?.[1] ?? '', plain(/value="([^"]*)"/.exec(tag)?.[1] ?? '')]));
    }

    /** Fills in that form and sends it. */
    async send(path: string, mark: string, typed: Record<string, string>): Promise<Answer> {
        return this.open(path, { ...await this.form(path, mark), ...typed });
    }

    /** Saves a form the way the app's own pages do (src/page/forms.ts). Gives back what Finlora says: done, or what is wrong. */
    async save(path: string, typed: Record<string, string | number>, key = randomBytes(16).toString('hex')): Promise<{ done?: string; wrong?: string }> {
        const page = (await this.open('/dashboard')).text, meta = (name: string): string => new RegExp(`<meta name="${name}" content="([^"]*)"`).exec(page)?.[1] ?? '';
        const form = Object.fromEntries(Object.entries(typed).map(([name, value]) => [name, String(value)]));
        const { error, say } = JSON.parse((await this.open(path, { _once: key, ...form }, { 'X-Finote-Form': meta('csrf-token'), 'X-Finote-Who': meta('who') })).text.replaceAll('\u00a0', ' '));
        return error ? { wrong: error } : { done: say.map((s: { message: string }) => s.message).join(' ') };
    }

    /** Signs in, or doesn't. */
    async signIn(login: string, password: string): Promise<boolean> {
        const { status, headers } = await this.send('/login', 'name="password"', { email: login, password });
        return status === 302 && headers.location === '/dashboard';
    }
}

/** A new account, and its owner signed in with it. */
export async function signUp(site: string, username: string): Promise<Visitor> {
    const someone = new Visitor(site);
    const { status, headers, text } = await someone.send('/signup', 'name="username"', { fullname: 'Test Person', username, email: username + '@example.com', password: 'only for this test' });
    if (status !== 302 || headers.location !== '/dashboard') throw new Error(`Couldn't sign up as ${username}: ${status} ${wordsOf(text)}`);
    return someone;
}
