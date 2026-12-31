/* =============================================================================
   Finlora for Windows: the Finlora website in a program of its own (Electron: the engine is inside,
   so neither Edge nor Chrome is opened). desktop/build.ps1 makes desktop/Finlora-Setup.exe from this
   file and desktop/page.html. The website no longer offers it, because browsers warn about such a file: there the browser
   makes the app (src/server/apps.ts). This program goes on for whoever has it, and for the Microsoft Store.

   Pages, numbers and new versions come from the website; this program is only their window. So a
   change of the website is in here at once, and a new Finlora-Setup.exe is needed only when this
   program changes or for a newer Electron (see "A newer program").

   The programs of 2.0.0 still ask for the addresses the website had then (/pages/dashboard.php). It answers those
   for ever: oldAddress() in src/server/routes.ts.

   It has nothing to do with the Finote program: both can be installed, each with its own sign-in.

   For working on Finlora: Finlora.exe --site=http://127.0.0.1:8090 shows the copy on this computer,
   with a sign-in of its own.
   ============================================================================= */
import { app, BrowserWindow, Menu, nativeTheme, screen, session, shell } from 'electron';
import type { AppEvent, MenuItem, Rectangle } from 'electron';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';
import { pipeline } from 'node:stream/promises';

/** window.json: what the program remembers from one time to the next. */
interface State {
    at?: Rectangle;      // size and place of the window
    max?: boolean;
    lang?: 'en' | 'id';
    dark?: boolean;
    met?: boolean;       // the website's sw.js is at work: it shows the waiting screens from then on
    tried?: string;      // the newer program it tried to install last, and how often
    tries?: number;
}
type Screen = 'start' | 'asleep' | 'offline' | 'done';   // page.html

const option = (name: string): string => process.argv.find((a) => a.startsWith('--' + name + '='))?.slice(name.length + 3) ?? '';
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(option('site'));
const SITE = LOCAL ? option('site') : 'https://finlora.onrender.com';
const STORE = !!process.windowsStore || (LOCAL && process.argv.includes('--store'));   // from the Microsoft Store (build.ps1 -Store), which renews it
const ID = 'Finlora.App';   // the taskbar knows the program by it
const PAGE = path.join(__dirname, 'page.html');

if (!STORE) app.setAppUserModelId(ID);   // Windows itself gives one to what comes from the Store
app.enableSandbox();
app.userAgentFallback = app.userAgentFallback.replace(/ (finlora|electron)\/\S+/gi, '') + ' FinoteApp/' + app.getVersion();
if (STORE) app.setPath('userData', app.getPath('userData') + ' (Store)');   // the downloaded Finlora may be on this computer too: in one folder they would spoil each other's sign-in
if (LOCAL) app.setPath('userData', option('data') || app.getPath('userData') + ' (local)');
else for (const door of ['remote-debugging-port', 'remote-debugging-pipe']) app.commandLine.removeSwitch(door);   // no other program may look inside

const DATA = (name: string): string => path.join(app.getPath('userData'), name);
const ours = (url: string): boolean => { try { return new URL(url).origin === SITE; } catch { return false; } };

let win: BrowserWindow | null = null;
let state: State = {};

if (process.argv.includes('--shortcuts')) app.whenReady().then(shortcuts);
else if (!app.requestSingleInstanceLock() || process.argv.includes('--quit')) app.exit();   // the open window hears of it (second-instance)
else app.whenReady().then(open);

app.on('second-instance', (_e: AppEvent, argv: string[]) => (argv.includes('--quit') ? app.quit() : front()));
app.on('window-all-closed', () => app.quit());

/** For the installer: Finlora in the Start menu and on the desktop, under the ID the taskbar knows. */
function shortcuts(): void {
    const link = { target: process.execPath, description: 'Finlora', appUserModelId: ID };
    for (const folder of [app.getPath('appData') + '/Microsoft/Windows/Start Menu/Programs', app.getPath('desktop')]) {
        shell.writeShortcutLink(path.join(folder, 'Finlora.lnk'), 'create', link);
    }
    app.exit();
}

/* ---- The window -------------------------------------------------------------------------- */
function open(): void {
    try { state = JSON.parse(fs.readFileSync(DATA('window.json'), 'utf8')) as State; } catch { /* the first time */ }
    state.lang ??= /^(id|in)\b/i.test(app.getLocale()) ? 'id' : 'en';
    nativeTheme.themeSource = state.dark ? 'dark' : 'light';
    session.defaultSession.setPermissionRequestHandler((_wc, what, done) => done(what === 'clipboard-sanitized-write'));
    session.defaultSession.setPermissionCheckHandler((_wc, what) => what === 'clipboard-sanitized-write');
    Menu.setApplicationMenu(keys());

    const w = win = new BrowserWindow({
        ...place(), minWidth: 360, minHeight: 480, show: false, title: 'Finlora', backgroundColor: color(),
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, devTools: LOCAL },
    });
    w.setMenuBarVisibility(false);   // the menu is only there for its keys
    w.setAccentColor(color());
    w.once('ready-to-show', () => { if (state.max) w.maximize(); w.show(); });
    for (const what of ['resize', 'move', 'maximize', 'unmaximize'] as const) w.on(what, remember);
    w.on('close', save);
    w.on('app-command', (_e, key) => { if (key === 'browser-backward') go(-1); if (key === 'browser-forward') go(1); });
    w.on('session-end', () => { fresh = ''; });   // Windows shuts down: no new program now

    const page = w.webContents;
    const leave = (e: AppEvent): void => { if (e.isMainFrame && !ours(e.url)) { e.preventDefault(); outside(e.url); } };
    page.on('will-navigate', (e) => { if (inside || !ours(e.url)) leave(e); else { e.preventDefault(); knock(); } });   // "Try again" in page.html
    page.on('will-redirect', leave);
    page.setWindowOpenHandler(({ url }) => { if (ours(url)) page.loadURL(url); else outside(url); return { action: 'deny' }; });
    page.on('did-fail-load', (_e, code, _text, url, main) => { if (main && code !== -3 && ours(url)) knock('offline'); });   // -3: another page was asked for
    page.on('did-navigate', (_e, url) => { if (ours(url) && !inside) page.navigationHistory.clear(); inside = ours(url); if (inside) knocking++; });
    page.on('did-finish-load', async () => {
        if (!ours(page.getURL())) return;
        const [lang, met] = await page.executeJavaScript('navigator.serviceWorker.getRegistration().then((r) => [document.documentElement.lang, !!r?.active])') as [string, boolean];
        Object.assign(state, { lang: lang === 'id' ? 'id' : 'en', met });
        setTimeout(renew, 15000);
    });
    page.on('did-change-theme-color', (_e, c) => {
        if (!c) return;
        state.dark = parseInt(c.slice(1, 3), 16) < 128;
        nativeTheme.themeSource = state.dark ? 'dark' : 'light';
        w.setBackgroundColor(color());
        w.setAccentColor(color());   // the title bar (Windows 11)
    });
    page.on('render-process-gone', (_e, why) => { if (why.reason !== 'clean-exit') page.reload(); });
    page.on('context-menu', (_e, at) => {
        const [cut, copy, paste, all] = state.lang === 'id' ? ['Potong', 'Salin', 'Tempel', 'Pilih semua'] : ['Cut', 'Copy', 'Paste', 'Select all'];
        const menu: MenuItem[] = at.isEditable
            ? [{ role: 'cut', label: cut }, { role: 'copy', label: copy }, { role: 'paste', label: paste }, { type: 'separator' }, { role: 'selectAll', label: all }]
            : (at.selectionText.trim() ? [{ role: 'copy', label: copy }] : []);
        if (menu.length) Menu.buildFromTemplate(menu).popup({ window: w });
    });

    // Finlora's own colours at once; the website takes their place as soon as it answers.
    screenOf('start').then(() => (state.met ? load('/dashboard') : knock()));
}

let inside = false;   // the window shows the website (not one of the screens in page.html)
const color = (): string => (state.dark ? '#17233C' : '#E8F5F8');   // the website's theme-color
const look = () => ({ lang: state.lang ?? 'en', theme: state.dark ? 'dark' : 'light', site: SITE });
const screenOf = async (kind: Screen): Promise<void> => { await win?.loadFile(PAGE, { query: { kind, ...look() } }); };
const load = async (where: string): Promise<void> => { try { await win?.loadURL(SITE + where); } catch { /* see did-fail-load */ } };
const go = (n: number): void => { const h = win?.webContents.navigationHistory; if (h?.canGoToOffset(n)) h.goToOffset(n); };

/** Asks the website until it answers, then opens it. Its server rests after 15 minutes without visitors and
    needs up to a minute to start; meanwhile its host answers with pages of its own (502, 503, 429). Only for
    the first visit and for a lost connection: after that the website's own sw.js does the same. */
let knocking = 0;
async function knock(kind: Screen = 'start'): Promise<void> {
    const me = ++knocking;
    if (kind !== 'start') screenOf(kind);
    for (let pause = kind === 'start' ? 0 : 4000; ; pause = 4000) {
        await new Promise((ready) => setTimeout(ready, pause));
        if (me !== knocking) return;
        const now: Screen | '' = await session.defaultSession.fetch(SITE + '/health', { cache: 'no-store', signal: AbortSignal.timeout(70000) }).then(
            (r) => (r.status === 502 || r.status === 504 || (r.status >= 400 && /hibernat/i.test(r.headers.get('x-render-routing') ?? '')) ? 'asleep' : ''),
            (e: Error) => (e.name === 'TimeoutError' ? 'asleep' : 'offline'));
        if (me !== knocking) return;
        if (!now) return load('/dashboard');
        if (now !== kind) screenOf(kind = now);
    }
}

function front(): void {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.setAlwaysOnTop(true);   // Windows lets a program in the background only blink; this puts it on top
    win.setAlwaysOnTop(false);
    win.focus();
}

/** Where the window was, when that still is on a screen; otherwise a good size for this one. */
function place(): Partial<Rectangle> {
    const at = state.at;
    if (at) {
        const area = screen.getDisplayMatching(at).workArea;
        const wide = Math.min(at.x + at.width, area.x + area.width) - Math.max(at.x, area.x);
        if (wide > 120 && at.y >= area.y - 8 && at.y < area.y + area.height - 60) return at;
    }
    const area = screen.getPrimaryDisplay().workArea;
    return { width: Math.min(1360, area.width), height: Math.min(860, area.height) };
}

let later: NodeJS.Timeout | undefined;
function remember(): void {
    clearTimeout(later);
    later = setTimeout(save, 600);
}
function save(): void {
    clearTimeout(later);
    if (win && !win.isMinimized()) Object.assign(state, { at: win.getNormalBounds(), max: win.isMaximized() });
    try { fs.writeFileSync(DATA('window.json'), JSON.stringify(state)); } catch { /* then not */ }
}

/** The keys people know from a browser. */
function keys(): Menu {
    return Menu.buildFromTemplate([{ label: 'Finlora', submenu: [
        { role: 'reload' }, { role: 'reload', accelerator: 'F5' },
        { role: 'zoomIn' }, { role: 'zoomIn', accelerator: 'CmdOrCtrl+=' }, { role: 'zoomOut' }, { role: 'resetZoom' },
        { role: 'togglefullscreen' }, { role: 'close' },
        { label: 'Back', accelerator: 'Alt+Left', click: () => go(-1) }, { label: 'Forward', accelerator: 'Alt+Right', click: () => go(1) },
    ] }]);
}

/* ---- The way to Google and back ------------------------------------------------------------
   Google doesn't show its sign-in page inside programs. So it opens in the normal browser, and the
   "state" that Finlora made gets this computer's own address behind it (127.0.0.1, a free port):
   auth/google.php then sends Google's answer there, and this window opens it. That answer is of no
   use to anybody else: Finlora takes it only from the window that asked for it. */
interface Desk { server: http.Server; port: Promise<number>; states: Set<string>; end?: NodeJS.Timeout }
let desk: Desk | null = null;   // listens only while somebody is signing in

async function outside(url: string): Promise<void> {
    const to = new URL(url);
    if (to.protocol !== 'https:' && to.protocol !== 'mailto:' && !(LOCAL && to.protocol === 'http:')) return;
    const asked = to.searchParams.get('state') ?? '';
    if (to.searchParams.get('redirect_uri') === SITE + '/auth/google.php' && /^[0-9a-f]{32}$/.test(asked)) {
        to.searchParams.set('state', asked + '.app.' + await listen(asked));
        win?.webContents.executeJavaScript("window.dispatchEvent(new Event('finote-in-browser'))");   // app.ts says so on the page
    }
    shell.openExternal(to.href);
}

function listen(asked: string): Promise<number> {
    if (!desk) {
        const server = http.createServer(answer);
        desk = { server, states: new Set(), port: new Promise((ok, no) => { server.once('error', no); server.listen(0, '127.0.0.1', () => ok((server.address() as AddressInfo).port)); }) };
    }
    desk.states.add(asked);
    clearTimeout(desk.end);
    desk.end = setTimeout(quiet, 10 * 60000);   // as long as Finlora waits for Google
    return desk.port;
}

function quiet(): void {
    desk?.server.close();
    desk?.server.closeAllConnections();
    desk = null;
}

function answer(ask: http.IncomingMessage, reply: http.ServerResponse): void {
    const at = URL.parse(ask.url ?? '', 'http://127.0.0.1');   // null: not an address
    const asked = ask.method === 'GET' && at?.pathname;
    if (at && asked === '/google' && desk?.states.delete(at.searchParams.get('state') ?? '')) {
        reply.writeHead(302, { Location: '/done?' + new URLSearchParams({ kind: 'done', ...look() }), 'Cache-Control': 'no-store' }).end();
        load('/auth/google.php' + at.search);
        front();
        clearTimeout(desk.end);
        desk.end = setTimeout(quiet, 5000);   // the browser still has to get its "done" page
    } else if (asked === '/done') {
        reply.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(fs.readFileSync(PAGE));
    } else reply.writeHead(404).end();
}

/* ---- A newer program -----------------------------------------------------------------------
   While Finlora is open and signed in, it asks the website whether there is a newer program, fetches
   it, and starts its silent installer once the window is closed. Only a file that was signed with
   Finlora's own key (key.pub, desktop/build.ps1) is ever started. Not in the Store's Finlora: there the
   Store brings new versions, and only the Store may. */
interface News { version: string; sha256: string; signature: string }
const newer = (a: string, b: string): boolean => a.localeCompare(b, 'en', { numeric: true }) > 0;
let fresh = '', lately = 0;   // the installer that is ready; when the website was asked last

async function renew(): Promise<void> {
    if (STORE || fresh || Date.now() - lately < 6 * 3600000) return;
    lately = Date.now();
    try {
        const site = session.defaultSession, file = DATA('Finlora-Setup.exe');
        const said = await site.fetch(SITE + '/download?news');
        if (!said.ok) { lately = 0; return; }   // nobody is signed in yet: asked again after the next page
        const news = await said.json() as News;
        const tries = state.tried === news.version ? state.tries ?? 0 : 0;
        if (!newer(news.version, app.getVersion()) || tries > 4) return fs.rmSync(file, { force: true });
        const key = crypto.createPublicKey({ key: Buffer.from(fs.readFileSync(path.join(__dirname, 'key.pub'), 'latin1'), 'base64'), format: 'der', type: 'spki' });
        const signed = crypto.verify('sha256', Buffer.from('Finlora ' + news.version + ' ' + news.sha256), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(news.signature, 'base64'));
        if (!signed) return;
        const good = async (): Promise<boolean> => {
            const sum = crypto.createHash('sha256');
            await pipeline(fs.createReadStream(file), sum);
            return sum.digest('hex') === news.sha256;
        };
        if (!fs.existsSync(file) || !await good()) {   // (it is there when its installer had to give up: Finlora was opened again)
            const got = await site.fetch(SITE + '/download');
            if (!got.ok || !got.body || !/^application\/octet-stream/.test(got.headers.get('content-type') ?? '')) return;
            await pipeline(Readable.fromWeb(got.body as ReadableStream), fs.createWriteStream(file));
            if (!await good()) return fs.rmSync(file, { force: true });
        }
        Object.assign(state, { tried: news.version, tries: tries + 1 });
        fresh = file;
    } catch { /* another time */ }
}
app.on('quit', () => { if (fresh) spawn(fresh, ['/S'], { detached: true, stdio: 'ignore' }).unref(); });
