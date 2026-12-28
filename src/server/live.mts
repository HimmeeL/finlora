/**
 * Finlora's front door, with the live line.
 *
 * PHP in Apache makes the pages. It can serve only a few visitors at the same moment, which is plenty for pages that are done
 * in no time, and useless for a line that stays open. So this small program stands in front of it. It passes everything on as
 * it is and keeps one address for itself: at GET /live an open page waits, and hears within a second when something of its
 * account was saved anywhere: on the phone, on the laptop, by an AI app, or through Finote, which has the same data.
 *
 *   the page asks    GET /live, with X-Finote-Seen: what it has seen (its meta "seen", see app/forms.php)
 *   and hears        data: 3f9a01bc    how the account's mark begins now (src/page/live.ts compares it with its own)
 *                    data: old         it is out of date already: it fetches itself, and comes back with what it has seen then
 *                    :                 nothing new; it keeps the line open
 *
 * The marks come from the database, by app/live.php: twice a second, one question for everybody who waits, and none when nobody
 * does. Nothing else of anybody passes through here. Without this program (Laragon, php -S) the pages ask by themselves.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';

if (process.getuid?.() === 0) {   // it needs no rights at all: the same user as the pages, before anything else
    process.setgroups!(['www-data']);
    process.setgid!('www-data');
    process.setuid!('www-data');
    delete process.env.HOME;      // root's folder is closed to it now, and PostgreSQL's library looks there first and gives up
}

const env = process.env;
const PORT = Number(env.PORT || 10000);
const HOST = env.FINLORA_HOST || undefined;                                     // tests listen on 127.0.0.1 only
const SITE = new URL(env.FINLORA_SITE || 'http://127.0.0.1:8080');              // Apache with the pages
const PHP = env.FINLORA_PHP || 'php';
const ASKS = env.FINLORA_ASKS || fileURLToPath(new URL('../app/live.php', import.meta.url));

const EVERY = 500;                // milliseconds between two looks at the marks
const BEAT = 20_000;              // a sign of life on every line, well within what proxies allow (100 seconds)
const MOST = 500;                 // lines at the same time, and for one account
const MOST_OF_ONE = 25;
const log = (what: string) => console.error('Finlora live: ' + what);
const rest = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms).unref(); });

// ---- Everything but /live goes to Apache and back, as it is ------------------------------------------------------------
const OWN = new Set(['connection', 'keep-alive', 'proxy-connection', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'expect']);   // these belong to one connection
const passed = (raw: string[]) => raw.filter((_, i) => !OWN.has(raw[i - i % 2].toLowerCase()));
const agent = new http.Agent({ keepAlive: false, maxSockets: 64 });

function forward(req: IncomingMessage, res: ServerResponse) {
    const up = http.request({ host: SITE.hostname, port: SITE.port, method: req.method, path: req.url, headers: passed(req.rawHeaders), agent, timeout: 180_000 });
    up.on('response', (answer) => {
        res.writeHead(answer.statusCode!, answer.statusMessage, passed(answer.rawHeaders));
        answer.on('error', () => res.destroy());
        answer.pipe(res);
    });
    up.on('timeout', () => up.destroy(new Error('no answer')));
    up.on('error', (e) => {
        if (res.destroyed) return;                 // the visitor has gone
        if (res.headersSent) { res.destroy(); return; }
        log(`${req.method} ${req.url?.split('?')[0]}: ${e.message}`);
        res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '5' });   // (sw.js shows "waking up" then, and opens the page as soon as it can)
        res.end('Finlora is starting. Try again in a moment.\n');
    });
    res.on('close', () => up.destroy());
    req.on('error', () => up.destroy());
    req.pipe(up);
}

// ---- What the marks are now: app/live.php, running as long as somebody waits --------------------------------------------
let php: ChildProcessWithoutNullStreams | null = null;
let asked: ((answer: string | null) => void)[] = [];   // whose answer comes next
let fails = 0;                                          // how often it ended by itself, and until when it is left alone then
let notBefore = 0;

function start(): ChildProcessWithoutNullStreams {
    const its = spawn(PHP, [ASKS], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let rests = '';
    const over = (why: string) => {
        if (php !== its) return;
        php = null;
        const open = asked;
        asked = [];
        if (open.length) {
            fails += 1;
            notBefore = Date.now() + Math.min(30_000, 500 * 2 ** fails);
            log(`app/live.php ended (${why})`);
        }
        open.forEach((tell) => tell(null));
    };
    its.stdout.setEncoding('utf8').on('data', (text: string) => {
        const lines = (rests + text).split('\n');
        rests = lines.pop()!;
        for (const line of lines) if (line.startsWith('= ')) { fails = 0; asked.shift()?.(line.slice(2).trim()); }
    });
    its.stderr.pipe(process.stderr, { end: false });
    its.stdin.on('error', () => {});
    its.on('error', (e) => over(e.message));
    its.on('exit', (code) => over('code ' + code));
    return its;
}
/** null: the database can't be asked now. */
function ask(question: string): Promise<string | null> {
    if (!php) {
        if (Date.now() < notBefore) return Promise.resolve(null);
        php = start();
    }
    const its = php;
    return new Promise((done) => {
        const late = setTimeout(() => its.kill(), 10_000);
        asked.push((answer) => { clearTimeout(late); done(answer); });
        its.stdin.write(question + '\n');
    });
}

// ---- The lines -------------------------------------------------------------------------------------------------------------
const lines = new Map<string, { mark: string; pages: Set<ServerResponse> }>();   // by account
let open = 0;

function tell(account: string, mark: string) {
    const its = lines.get(account);
    if (!its || its.mark === mark) return;
    its.mark = mark;
    its.pages.forEach((page) => page.write(`data: ${mark}\n\n`));
}

let watching = false;
async function watch() {
    if (watching) return;
    watching = true;
    for (let quiet = 0; quiet < 60_000;) {   // (a page that opens another one is away for a moment only)
        if (lines.size) {
            quiet = 0;
            const answer = await ask('marks ' + [...lines.keys()].join(','));
            answer?.split(',').forEach((one) => { const [account, mark] = one.split('-'); if (mark) tell(account, mark); });
        } else {
            quiet += EVERY;
        }
        await rest(EVERY);
    }
    watching = false;
    php?.stdin.end();   // nobody waits any more: it ends, and with it its connection to the database
    php = null;
}

async function line(req: IncomingMessage, res: ServerResponse) {
    const no = (code: number) => { if (!res.destroyed) res.writeHead(code, { 'Cache-Control': 'no-store', 'Retry-After': '30' }).end(); };
    const seen = String(req.headers['x-finote-seen'] ?? ''), account = seen.split('-')[0];
    if (!/^\d{1,9}-[0-9a-f]{32}-\d{4}-\d\d-\d\d$/.test(seen)) return no(400);
    if (open >= MOST || (lines.get(account)?.pages.size ?? 0) >= MOST_OF_ONE) return no(503);
    open += 1;
    res.on('close', () => { open -= 1; });
    const now = await ask('see ' + seen);
    if (res.destroyed) return;
    if (now === null) return no(503);
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff' });
    if (now === 'no') { res.end('data: old\n\n'); return; }   // (or it isn't one of ours: nobody learns which)
    const mark = now.split('-')[1];
    tell(account, mark);   // the others of this account, if this one knows more than they do
    if (!lines.has(account)) lines.set(account, { mark, pages: new Set() });
    const { pages } = lines.get(account)!;
    pages.add(res);
    res.on('close', () => { pages.delete(res); if (!pages.size && lines.get(account)?.pages === pages) lines.delete(account); });
    res.write(':\n\n');
    watch();
}
setInterval(() => lines.forEach(({ pages }) => pages.forEach((page) => { if (page.writableLength > 4096) page.destroy(); else page.write(':\n\n'); })), BEAT).unref();

// ---- The door ----------------------------------------------------------------------------------------------------------------
const server = http.createServer({ keepAliveTimeout: 120_000, headersTimeout: 125_000 }, (req, res) => {   // (longer than Render's proxy keeps a connection)
    if (req.url === '/live' && req.method === 'GET') void line(req, res); else forward(req, res);
});
server.on('clientError', (_, socket) => { if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); });
server.listen(PORT, HOST, () => log(`on port ${PORT}, the pages come from ${SITE.host}`));

// A new version is coming, or the server goes to sleep: the lines end, and the pages come back to whoever answers then.
for (const word of ['SIGTERM', 'SIGINT'] as const) process.on(word, () => {
    server.close(() => process.exit(0));
    server.closeIdleConnections();
    lines.forEach(({ pages }) => pages.forEach((page) => page.end()));
    php?.stdin.end();
    setTimeout(() => process.exit(0), 10_000).unref();
});
