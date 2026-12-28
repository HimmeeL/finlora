/**
 * One request: what was asked, by whose browser, and what goes along with the answer.
 *
 * ctx() gives it anywhere in the code that runs for this request. Node answers many visitors at the same time and keeps their
 * requests apart (AsyncLocalStorage), so whatever belongs to one visitor is kept here and never in a variable of a module,
 * where the next one would find it.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { IncomingMessage } from 'node:http';
import { isIP } from 'node:net';
import type { Asked } from './ai.ts';
import { config } from './config.ts';
import type { Row } from './db.ts';
import type { Trip, Waiting } from './google.ts';
import type { Html } from './html.ts';

/** What the server remembers of a browser between two requests (session.ts). It forgets it when it restarts. */
export interface Session {
    userId?: number; authFp?: string; loginAt?: number; seenAt?: number;
    remember?: boolean; tokenAt?: number;                                                  // auth.ts
    csrf?: string; flash?: Flash[]; old?: Record<string, string>; noteKey?: [number, string];   // forms.ts
    afterLogin?: { path: string; at: number };
    resetEmail?: string; resetSentAt?: number;
    googleTrips?: Map<string, Trip>; googleWaits?: Waiting; googleOk?: { uid: number; at: number };   // google.ts
    aiAsks?: Map<string, Asked>;                                                           // pages/authorize.ts
    shownBalance?: Record<string, number>;
}
/** "error" always means: nothing was saved. */
export interface Flash { type: 'success' | 'info' | 'warning' | 'error'; message: string }

/** The end of a request, wherever in the code it comes: throw one, and it is sent. */
export class Answer {
    readonly status: number;
    readonly body: string | Html;
    readonly headers: Record<string, string>;
    constructor(status: number, body: string | Html = '', headers: Record<string, string> = {}) {
        this.status = status;
        this.body = body;
        this.headers = headers;
    }
}
/** The answer to a program, as JSON. Never cached: it may carry tokens, or somebody's figures. */
export function answerJson(status: number, data: unknown, headers: Record<string, string> = {}): never {
    throw new Answer(status, JSON.stringify(data), { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
}
/**
 * What somebody asked for can't be done; the message says why, in their language. Thrown anywhere while a form is handled, it
 * ends there: nothing is saved, and the form shows the message (forms.ts). fix: a page where that can be put right.
 */
export class Refused extends Error {
    readonly fix: { label: string; go: string } | null;
    constructor(message: string, fix: { label: string; go: string } | null = null) {
        super(message);
        this.fix = fix;
    }
}
/** For a catch that means to catch errors: an Answer isn't one and goes on its way. */
export function passOn(e: unknown): void {
    if (e instanceof Answer) throw e;
}

/** An object without a prototype, so that no name somebody sends ("constructor") finds anything that isn't really there. */
const plain = <T>(entries: Iterable<[string, T]>): Record<string, T> => {
    const out: Record<string, T> = Object.create(null);
    for (const [k, v] of entries) out[k] = v;
    return out;
};

function cookiesOf(text: string): [string, string][] {
    return text.split(';').flatMap((one) => {
        const at = one.indexOf('=');
        try { return at > 0 ? [[one.slice(0, at).trim(), decodeURIComponent(one.slice(at + 1).trim())] as [string, string]] : []; } catch { return []; }
    });
}

export class Ctx {
    readonly method: string;
    readonly url: URL;
    /** The address without its ?..., e.g. /transactions */
    readonly path: string;
    readonly query: Record<string, string>;
    readonly form: Record<string, string>;
    readonly cookies: Record<string, string>;
    /** One of the app's own pages, for people who are signed in: what its forms save shows up on their other devices. */
    app = false;
    /** What this page has seen, for its line to the server (forms.ts, seenNow()). */
    seen = '';

    // what goes along with the answer
    status = 200;
    readonly headers = new Map<string, string>();
    readonly setCookies = new Map<string, string>();

    // what belongs to this request only
    session: Session | null = null;
    sessionId = '';
    readonly answers = new Map<string, Promise<Row[]>>();   // what the database said already (db.ts)
    readonly kept = new Map<object, unknown>();             // see perRequest()

    readonly req: IncomingMessage;
    readonly body: Buffer;
    constructor(req: IncomingMessage, body: Buffer = Buffer.alloc(0)) {
        this.req = req;
        this.body = body;
        this.method = req.method ?? 'GET';
        this.url = new URL('http://finlora' + (req.url ?? '/').replace(/^\/*/, '/').replaceAll('\\', '/'));   // ("//evil" and "/\evil" are paths too)
        this.path = this.url.pathname;
        this.query = plain(this.url.searchParams);
        this.form = plain(/^application\/x-www-form-urlencoded/i.test(this.header('content-type')) ? new URLSearchParams(body.toString('utf8')) : []);
        this.cookies = plain(cookiesOf(this.header('cookie')));
    }
    /** A header of the request, '' when it wasn't sent. */
    header(name: string): string {
        const value = this.req.headers[name];
        return Array.isArray(value) ? value.join(', ') : value ?? '';
    }
}

const store = new AsyncLocalStorage<Ctx>();
export const within = <T>(c: Ctx, work: () => T): T => store.run(c, work);
export const ctxOrNull = (): Ctx | null => store.getStore() ?? null;
export function ctx(): Ctx {
    const c = store.getStore();
    if (!c) throw new Error('This only works while a page is being made');
    return c;
}

/** A value that is made once per request, when it is first asked for: const nonce = perRequest(() => ...); nonce() */
export function perRequest<T>(make: () => T): () => T {
    const key = {};
    return () => {
        const { kept } = ctx();
        if (!kept.has(key)) kept.set(key, make());
        return kept.get(key) as T;
    };
}

export const setHeader = (name: string, value: string): void => { ctx().headers.set(name, value); };
export const setStatus = (status: number): void => { ctx().status = status; };

/** seconds: how long the browser keeps it; 0: until it is closed; negative: it is taken away. open: the page's scripts read and write it too. */
export function setCookie(name: string, value: string, seconds: number, open = false): void {
    const age = seconds === 0 ? '' : `; Max-Age=${Math.max(0, seconds)}; Expires=${new Date(Date.now() + seconds * 1000).toUTCString()}`;
    ctx().setCookies.set(name, `${name}=${encodeURIComponent(value)}${age}; Path=/${open ? '' : '; HttpOnly'}; SameSite=Lax${isHttps() ? '; Secure' : ''}`);
    if (seconds < 0) delete ctx().cookies[name]; else ctx().cookies[name] = value;
}

// ---------------------------------------------------------------------------
// What was asked
// ---------------------------------------------------------------------------
export const isPost = (): boolean => ctx().method === 'POST';

/** A value from the form or the address, without spaces around it. most: the characters that are kept of it. */
export function input(name: string, most = Infinity): string {
    const { form, query } = ctx();
    return cut((form[name] ?? query[name] ?? '').replaceAll('\0', '').trim(), most);
}
/** The beginning of a text: at most so many characters. */
export const cut = (text: string, most: number): string => text.length <= most ? text : [...text].slice(0, most).join('');

/** The largest id the database can hold (INTEGER). */
export const DB_INT_MAX = 2147483647;
/** A row's id from the form or the address: a whole number from 1 on, otherwise 0 (meaning none, or not found). */
export function inputId(name: string): number {
    const typed = input(name);
    const id = /^[0-9]{1,10}$/.test(typed) ? Number(typed) : 0;
    return id <= DB_INT_MAX ? id : 0;
}

/** Is this one of the names in a list such as ACCOUNT_TYPES? */
export const known = <T extends object>(list: T, name: string): name is Extract<keyof T, string> => Object.hasOwn(list, name);

/** The browser only asks for this page ahead of a click (app.ts, "The next page ahead of time"); maybe nobody will see it. */
export const onlyAhead = (): boolean => ctx().header('sec-purpose').includes('prefetch');

/** Does the visitor use HTTPS? Behind Render's proxy, which ends it, the proxy says so. */
export const isHttps = (): boolean => config.trustProxy && ctx().header('x-forwarded-proto').toLowerCase() === 'https';
/** The name this site was asked under, e.g. finlora.onrender.com */
export const hostName = (): string => ctx().header('host').toLowerCase();
/** Finlora runs on this very computer (not on the website). */
export const onThisComputer = (): boolean => /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(hostName());
/** This site: https://finlora.onrender.com. '' when it was asked under a name that can't be one. */
export const origin = (): string => /^[a-z0-9.-]+(:\d{1,5})?$/.test(hostName()) ? `http${isHttps() ? 's' : ''}://${hostName()}` : '';

/** The visitor's IP address. Behind the proxy the connection is the proxy's, so it is the one the proxy reports. */
export function clientIp(): string {
    const c = ctx();
    const told = config.trustProxy ? [c.header('cf-connecting-ip'), c.header('true-client-ip'), c.header('x-forwarded-for').split(',')[0]] : [];
    return (told.map((ip) => ip.trim()).find((ip) => isIP(ip)) ?? c.req.socket.remoteAddress ?? '').slice(0, 45);
}

// ---------------------------------------------------------------------------
// Addresses
// ---------------------------------------------------------------------------
export type Query = Record<string, string | number | null | undefined>;

/** An address of Finlora: url('/transactions', { month: '2026-12' }). What is null isn't mentioned. */
export function url(path: string, query: Query = {}): string {
    const text = new URLSearchParams(Object.entries(query).filter((q) => q[1] != null).map(([k, v]) => [k, String(v)])).toString();
    return text ? path + (path.includes('?') ? '&' : '?') + text : path;
}
