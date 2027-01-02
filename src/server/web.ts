/**
 * The website's server: it takes a request, lets the right page (routes.ts) make the answer, and sends it.
 */
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, readdirSync, readFileSync, statSync } from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { config, ROOT, testServer } from './config.ts';
import { Answer, Ctx, ctx, isHttps, isPost, perRequest, Refused, setHeader, within } from './ctx.ts';
import { DbUnavailable } from './db.ts';
import { formAnswer, formJson, formRequest, formSaved, refused } from './forms.ts';
import { html, Html } from './html.ts';
import { lang, langSwitchRequest, t } from './i18n.ts';
import { line } from './live.ts';
import { missingPage, oldAddress, routes, type Route } from './routes.ts';
import { keepSession } from './session.ts';

const LARGEST = 1_000_000;   // bytes in a form; the largest one Finlora has is far below

// ---------------------------------------------------------------------------
// Security headers
// ---------------------------------------------------------------------------
// Files Finlora loads from the jsDelivr CDN: exact versions, checked with Subresource Integrity (the browser refuses a file
// whose content changed) and allowed one by one in the policy below.
export const CDN_FONTS = 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap';
const CDN_ICONS_DIR = 'https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@3.19.0/dist/';
export const CDN_ICONS = CDN_ICONS_DIR + 'tabler-icons.min.css';
export const CDN_ICONS_SRI = 'sha384-hs5SINUk7GPohxRis+rS7grpSWEbtOIJ3sRoseBKg3CDPIKpG55RfSenbvA6ALOt';
export const CDN_CHARTS = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.js';
export const CDN_CHARTS_SRI = 'sha384-G436+Z2nlA8+PNoeRvWdxKbvOf8E/y+lYxqht2iBwNHTQDV5CJr3+AGVj8fGZi5t';
/** The "Continue with Google" button's font (Google's guidelines), only the letters it uses. */
export const CDN_FONT_GOOGLE_BUTTON = 'https://fonts.googleapis.com/css2?family=Roboto:wght@500&text=ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz%20&display=swap';

/** A fresh random value for this answer; only <script> tags that carry it may run. */
export const nonce = perRequest(() => randomBytes(18).toString('base64'));

/**
 * The Content-Security-Policy. Scripts: only Finlora's own files, Chart.js, and inline blocks with this answer's nonce, so
 * markup that got in somehow could never run anything. formTargets: more sites a form on this page may send the browser to
 * (the "Allow access" page of an AI app sends it back to that app).
 */
export function sendCsp(formTargets: string[] = []): void {
    // form-action: Finlora's own forms, plus the redirect of "Continue with Google" to Google's sign-in page
    const forms = ["'self'", 'https://accounts.google.com', testServer('google'), ...formTargets].filter(Boolean).join(' ');
    setHeader('Content-Security-Policy', `default-src 'self'; script-src 'self' 'nonce-${nonce()}' ${CDN_CHARTS}; `
        + `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com ${CDN_ICONS_DIR}; font-src 'self' data: https://fonts.gstatic.com ${CDN_ICONS_DIR}; `
        + `img-src 'self' data:; connect-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action ${forms}; object-src 'none'`);
}

function securityHeaders(): void {
    if (isHttps()) setHeader('Strict-Transport-Security', 'max-age=15552000');
    setHeader('X-Frame-Options', 'DENY');
    setHeader('X-Content-Type-Options', 'nosniff');
    setHeader('Referrer-Policy', 'same-origin');
    setHeader('Cache-Control', 'no-store');   // pages show somebody's money: no copy stays behind anywhere
    sendCsp();
}

// ---------------------------------------------------------------------------
// Going to another page
// ---------------------------------------------------------------------------
/** The end of a form (or of a page that isn't for this visitor): the browser goes to that address. */
export async function redirect(to: string): Promise<never> {
    if (isPost()) await formSaved();
    if (formRequest()) await formAnswer(to);
    throw new Answer(302, '', { Location: to });
}

/** The page a form came from (never one of another site). When the browser doesn't say: the page it was sent to. */
export function cameFrom(): string {
    const { url } = ctx(), from = URL.parse(ctx().header('referer'));
    if (from && from.host === ctx().header('host')) return from.href;
    return isPost() ? url.pathname + url.search : '/dashboard';
}
export const redirectBack = (): Promise<never> => redirect(cameFrom());

// ---------------------------------------------------------------------------
// Files: styles, scripts, pictures
// ---------------------------------------------------------------------------
const TYPES: Record<string, string> = {
    '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json',
    '.png': 'image/png', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};
interface File { body: Buffer; type: string; version: string; packed: Partial<Record<'br' | 'gzip', Buffer>> }
/** Everything a browser may fetch, by address. What isn't here can't be fetched: no code, no settings, no logs. */
const files = new Map<string, File>();
function findFiles(): void {
    const inside = (folder: string): string[] => readdirSync(path.join(ROOT, folder), { withFileTypes: true })
        .flatMap((f) => f.isDirectory() ? inside(folder + '/' + f.name) : [folder + '/' + f.name]);
    for (const name of [...inside('assets'), 'sw.js', 'manifest.webmanifest', 'manifest.id.webmanifest']) {
        const type = TYPES[path.extname(name)], body = readFileSync(path.join(ROOT, name));
        const put = (as: string, body: Buffer) => files.set('/' + as, { body, type, version: createHash('sha256').update(body).digest('hex').slice(0, 10), packed: {} });
        if (type) put(name, body);
        if (type === TYPES['.webmanifest']) put(name.replace('.webmanifest', '.dark.webmanifest'), inTheDark(body));
    }
}
/**
 * The same app for who has Finlora dark. Chrome on Android paints the bar with the phone's own buttons in the theme_color of an
 * installed app, and never asks the page for it. It looks once a day whether the manifest of the page is another one, and then
 * changes the app while the phone is charging.
 */
const inTheDark = (manifest: Buffer): Buffer => Buffer.from(manifest.toString()
    .replace(/("background_color": )"#\w+"/, '$1"#0B1020"').replace(/("theme_color": )"#\w+"/, '$1"#17233C"'));

/** The address of a file in assets/. It carries the file's version: browsers may keep it for good, and a changed file is a new address. */
export const asset = (name: string): string => `/assets/${name}?v=${files.get('/assets/' + name)?.version ?? 1}`;

const pack = { br: promisify(zlib.brotliCompress), gzip: promisify(zlib.gzip) };
const quality = (n: number) => ({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: n } });
const wants = (req: IncomingMessage): 'br' | 'gzip' | '' => {
    const said = String(req.headers['accept-encoding'] ?? '');
    return /\bbr\b/.test(said) ? 'br' : /\bgzip\b/.test(said) ? 'gzip' : '';
};

async function sendFile(req: IncomingMessage, res: ServerResponse, file: File, versioned: boolean): Promise<void> {
    const head: Record<string, string | number> = {
        'Content-Type': file.type, ETag: `"${file.version}"`, 'X-Content-Type-Options': 'nosniff', Vary: 'Accept-Encoding',
        'Cache-Control': versioned ? 'public, max-age=31536000, immutable' : req.url!.startsWith('/assets/') ? 'public, max-age=604800' : 'no-cache',
    };
    if (req.headers['if-none-match']?.includes(file.version)) { res.writeHead(304, head).end(); return; }
    const how = /^(text|application|image\/svg)/.test(file.type) && file.body.length > 1000 ? wants(req) : '';
    let { body } = file;
    if (how) {
        body = file.packed[how] ??= how === 'br' ? await pack.br(body, quality(6)) : await pack.gzip(body);   // packed once, for everybody
        head['Content-Encoding'] = how;
    }
    res.writeHead(200, { ...head, 'Content-Length': body.length }).end(req.method === 'HEAD' ? undefined : body);
}

/** A file somebody downloads: it is sent in pieces, as fast as they take it. */
export class Download {
    readonly file: string;
    readonly name: string;
    constructor(file: string, name: string) {
        this.file = file;
        this.name = name;
    }
}

// ---------------------------------------------------------------------------
// One request
// ---------------------------------------------------------------------------
async function read(req: IncomingMessage): Promise<Buffer> {
    const parts: Buffer[] = [];
    let size = 0;
    for await (const part of req as AsyncIterable<Buffer>) {
        if ((size += part.length) > LARGEST) throw new Answer(413, 'Too large');
        parts.push(part);
    }
    return Buffer.concat(parts);
}

/** Sends what a page made. Headers and cookies that were set on the way go along. */
async function send(res: ServerResponse, c: Ctx, status: number, what: string | Buffer | Html | Download, more: Record<string, string> = {}): Promise<void> {
    if (res.destroyed) return;
    const head: Record<string, string | string[] | number> = { ...Object.fromEntries(c.headers), ...more };
    if (c.setCookies.size) head['Set-Cookie'] = [...c.setCookies.values()];
    if (what instanceof Download) {
        res.writeHead(status, { ...head, 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${what.name}"`, 'Content-Length': statSync(what.file).size });
        const file = createReadStream(what.file).on('error', () => res.destroy());
        res.on('close', () => file.destroy());
        if (c.method === 'HEAD') res.end(); else file.pipe(res);
        return;
    }
    let body = Buffer.isBuffer(what) ? what : Buffer.from(String(what));
    if (body.length || status === 200) head['Content-Type'] ??= what instanceof Html ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8';
    const how = body.length > 1000 ? wants(c.req) : '';
    if (how) {
        body = how === 'br' ? await pack.br(body, quality(4)) : await pack.gzip(body);
        Object.assign(head, { 'Content-Encoding': how, Vary: 'Accept-Encoding' });
    }
    if (status !== 204 && status !== 304) head['Content-Length'] = body.length;
    res.writeHead(status, head).end(c.method === 'HEAD' ? undefined : body);
}

/** An error is logged, never shown: a crash shows a friendly page. */
function troublePage(e: any): Answer {
    console.error(e instanceof DbUnavailable ? 'Finlora database: ' + e.message : e);
    const db = e instanceof DbUnavailable, status = db ? 503 : 500;
    const title = db ? "Finlora can't reach the database" : 'Something went wrong';
    if (formRequest()) {
        try { formJson(status, { down: t(title) }); } catch (answer) { return answer as Answer; }
    }
    return new Answer(status, html`<!doctype html><html lang="${lang()}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Finlora</title>
<style>html{overscroll-behavior:none;font-size:100%;font-size:max(100%,min(40% + .5vw,1.6vh))}</style>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;font-family:'Plus Jakarta Sans',system-ui,sans-serif;color:#121A33;background:radial-gradient(46vw 60vh at 100% 0,#c8baff8c,transparent 72%),radial-gradient(46vw 60vh at 0 100%,#96e4ca80,transparent 72%),#F8FAFF">
<div style="box-sizing:border-box;max-width:27.5rem;margin:1rem;padding:2rem;background:#fff;border-radius:2rem;box-shadow:0 1.75rem 3.75rem -1.875rem #14204c66;text-align:center">
<img src="/assets/images/favicon.svg" width="64" height="64" alt="" style="width:4rem;height:4rem;margin-bottom:.75rem">
<h1 style="font-size:1.375rem;letter-spacing:-.03em;margin:0 0 .5rem">${t(title)}</h1><p style="color:#4A5572;line-height:1.55;margin:0 0 1.25rem">${t(db
        ? 'Check your internet connection, then try again. If you use Supabase, open your project once to wake it up.'
        : 'Nothing was saved. Go back and try again.')}</p>${config.debug && html`<pre style="white-space:pre-wrap;font-size:.75rem;color:#5C6786">${e?.message}</pre>`}
<a href="/dashboard" style="display:inline-block;padding:.75rem 1.375rem;border-radius:99rem;background:linear-gradient(105deg,#0C7F57,#1B6BC9 56%,#6F3FDB 118%);color:#fff;text-decoration:none;font-weight:700">${t('Back to Finlora')}</a></div></body>`);
}

async function answer(route: Route, c: Ctx, res: ServerResponse): Promise<void> {
    let what: Html | Answer | Download | void;
    c.app = !!route.app;
    try {
        if (!route.bare) {
            securityHeaders();
            langSwitchRequest();
        }
        what = await route.page().catch((e) => e instanceof Refused ? refused(e) : Promise.reject(e));
    } catch (e) {
        what = e instanceof Answer ? e : troublePage(e);
    }
    keepSession();
    if (what instanceof Answer) await send(res, c, what.status, what.body, what.headers);
    else await send(res, c, c.status, what ?? '');
}

const plainly = (res: ServerResponse, status: number, text: string): void => {
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' }).end(text);
};

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // On a laptop only requests addressed to this computer by name are answered, so a page of another site can't reach this
    // server through a "DNS rebinding" trick (its requests carry its own name).
    if (!config.trustProxy && !/^(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?$/i.test(req.headers.host ?? '')) return plainly(res, 421, 'Misdirected request');
    const asked = new Ctx(req), looks = req.method === 'GET' || req.method === 'HEAD';
    if (asked.path === '/live' && req.method === 'GET') return line(req, res);
    const file = looks && files.get(asked.path);
    if (file) return sendFile(req, res, file, asked.query.v === file.version);

    let route = routes[asked.path];
    if (!route) {   // an address from before 2.1.0, when Finlora's server was PHP
        const now = oldAddress(asked.path);
        if (now && looks && !/ FinoteApp\/2\.0\./.test(req.headers['user-agent'] ?? '')) {   // (that Windows app looks at the address to know that it is signed in)
            res.writeHead(301, { Location: now + asked.url.search, 'Cache-Control': 'no-store' }).end();
            return;
        }
        if (now) route = routes[now];   // a form that waited on a phone, or an app that was connected then
    }
    if (!route && looks && /\btext\/html\b/.test(req.headers.accept ?? '')) route = missingPage;   // somebody's old link or a typo; programs get two words
    if (!route) return plainly(res, 404, 'Not found');
    if (!looks && req.method !== 'POST' && !route.bare) return plainly(res, 405, 'Not allowed');
    let body: Buffer | undefined;
    try { body = looks ? undefined : await read(req); } catch { return plainly(res, 413, 'Too large'); }
    const c = new Ctx(req, body);
    await within(c, () => answer(route, c, res));
}

export const server = http.createServer({ keepAliveTimeout: 120_000, headersTimeout: 30_000, requestTimeout: 60_000 }, (req, res) => {   // (longer than Render's proxy keeps a connection)
    handle(req, res).catch((e) => {
        console.error(e);
        if (res.headersSent) res.destroy(); else plainly(res, 500, 'Something went wrong');
    });
});
server.once('listening', findFiles);   // (only now: the small tools in src/tools use this code before anything is built)
server.on('clientError', (_, socket) => { if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); });
