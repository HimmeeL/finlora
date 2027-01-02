/**
 * Finlora from outside, the way a browser meets it: the pages open, private files stay private, somebody signs up and writes
 * something down, and another open page hears of it over the live line.
 *
 * On its own it starts a Finlora with a database in memory. With SITE it asks one that is running already, for example the
 * container in .github/workflows/check.yml. It writes test data there: never point it at the real website.
 *
 *   SITE=http://127.0.0.1:10000 SOON=3 node --test tests/outside.test.ts     (SOON: seconds a change may take)
 */
import assert from 'node:assert/strict';
import { createInterface } from 'node:readline';
import { before, test } from 'node:test';
import { signUp, startSite, Visitor, wordsOf } from './site.ts';

const given = process.env.SITE ?? '', SOON = Number(process.env.SOON ?? 3);
assert.match(given, /^$|^http:\/\/(127\.0\.0\.1|localhost):\d+$/, 'Only for a test server on this computer.');
const site = given || await startSite();
const guest = new Visitor(site);

before(async () => {
    for (let i = 0; ; i++) {   // the container and its database are still starting
        const { status, text } = await guest.open('/health').catch((e) => ({ status: 0, text: String(e) }));
        if (status === 200) return assert.equal(text.trim(), 'ok');
        assert.ok(i < 90, `Finlora doesn't start: ${status} ${text}`);
        await new Promise((ready) => setTimeout(ready, 1000));
    }
});

test('what everybody may see opens', async () => {
    for (const path of ['/', '/login', '/signup', '/forgot-password', '/privacy', '/terms']) {
        const { status, headers, text } = await guest.open(path);
        assert.equal(status, 200, path);
        assert.ok(wordsOf(text).length > 200, path);
        assert.match(String(headers['content-security-policy']), /default-src 'self'/, path);
        assert.ok(!headers['x-powered-by'] && !headers.server, path);
    }
    const front = (await guest.open('/')).text;
    const files = [...new Set([...front.matchAll(/(?:src|href)="(\/assets\/(?:js|css)\/[^"]+)"/g)].map((m) => m[1].replaceAll('&amp;', '&')))];
    assert.ok(files.length > 2, files.join(' '));
    for (const path of [...files, '/sw.js', '/manifest.webmanifest', '/manifest.id.webmanifest']) {
        const { status, text } = await guest.open(path);
        assert.ok(status === 200 && text.length > 200, path);
    }
    assert.equal((await guest.open('/health')).headers['access-control-allow-origin'], '*', 'the page behind the short link may ask whether Finlora is awake (firebase-link/public/go.js)');
});

test('an installed app is dark where Finlora is: the phone takes the colour of its buttons bar from the manifest', async () => {
    for (const name of ['/manifest', '/manifest.id']) {
        const [light, dark] = await Promise.all([name, name + '.dark'].map(async (path) => JSON.parse((await guest.open(path + '.webmanifest')).text) as Record<string, string>));
        assert.deepEqual([light.theme_color, light.background_color, dark.theme_color, dark.background_color], ['#E8F5F8', '#E8F5F8', '#17233C', '#0B1020']);
        assert.deepEqual({ ...dark, theme_color: '', background_color: '' }, { ...light, theme_color: '', background_color: '' }, 'the same app otherwise');
    }
    const someone = await signUp(site, 'dark' + Date.now() % 1e9), linked = async () => /rel="manifest" href="([^"]+)"/.exec((await someone.open('/dashboard')).text)![1];
    assert.equal(await linked(), '/manifest.webmanifest');
    await someone.save('/settings', { action: 'theme', theme: 'dark' });
    assert.equal(await linked(), '/manifest.dark.webmanifest');
});

test('private files stay private', async () => {
    for (const path of [
        '/.env', '/.env.example', '/.git/config', '/package.json', '/package-lock.json', '/README.md', '/Dockerfile', '/render.yaml', '/dist/server.mjs', '/src/server/web.ts', '/server.mjs',
        '/config/supabase-ca.crt', '/database/tables.sql', '/desktop/Finlora-Setup.exe', '/desktop/latest.json', '/node_modules/pg/package.json',
        '/assets/../package.json', '/assets/..%2fpackage.json', '/assets/%2e%2e/package.json', '/assets/js/../../config/supabase-ca.crt', '//etc/passwd', '/assets', '/assets/js/',
    ]) {
        const { status } = await guest.open(path);
        assert.ok(status === 404 || status === 400, `${path}: ${status}`);
    }
});

test('getting the app: every device its own way, and nowhere a file that makes a browser or a phone warn', async () => {
    const app = async (who: string, path = '/app') => guest.open(path, undefined, { 'User-Agent': 'Mozilla/5.0 ' + who });
    /** What a browser made from Chrome calls itself. Its own name stands before Chrome's, after it, or at the end. */
    const on = (device: string, before = '', after = ' Mobile', end = '') => `(${device}) AppleWebKit/537.36 (KHTML, like Gecko) ${before}Chrome/143.0.0.0${after} Safari/537.36${end}`;
    const apple = (device: string, name: string) => `(${device} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${name}`;
    const offers = (text: string) => [text.includes('data-install-now'), text.includes('href="intent://'), text.includes('rel="manifest"'), text.match(/<li>/g)?.length ?? 0];
    const BUTTON = [true, false, true, 2], GO_TO_CHROME = [false, true, false, 0], ONLY_WORDS = [false, false, false, 0];   // the button, the way to Chrome, something to install, steps
    const android = 'Linux; Android 10; K', samsung = 'SamsungBrowser/30.0 ';
    for (const [device, who, what] of [
        ['Chrome on a phone', on(android), BUTTON], ['Chrome on a tablet', on('X11; Linux x86_64', '', ''), BUTTON],
        ['Samsung', on(android, samsung), GO_TO_CHROME], ['Samsung tablet', on('X11; Linux x86_64', samsung, ''), GO_TO_CHROME],
        ['Xiaomi, Redmi, POCO', on('Linux; Android 16; Redmi 14C Build/BP2A.250605.031.A3', '', ' Mobile', ' XiaoMi/MiuiBrowser/14.62.1-gn'), GO_TO_CHROME],
        ['OPPO, realme, OnePlus', on('Linux; U; Android 14; id-id; CPH2205 Build/UP1A.231005.007', '', ' Mobile', ' HeyTapBrowser/45.14.6.1'), GO_TO_CHROME],
        ['vivo', on('Linux; Android 15; vivo 2015', 'Version/4.0 ', ' Mobile', ' VivoBrowser/14.1.2.1'), GO_TO_CHROME],
        ['Infinix', on('Linux; Android 15; en; Infinix X6728 Build/SP1A.210812.016', '', ' HiBrowser/v3.00.07.02;lang=id;nation=ID;locale=id_ID UWS/ Mobile', ' channel/GooglePlay'), GO_TO_CHROME],
        ['Tecno, itel', on('Linux; U; Android 14; en-us; TECNO BG6m Build/UP1A.231005.007', '', ' Mobile', ' PHX/22.2'), GO_TO_CHROME],
        ['Huawei', on('Linux; Android 10; JNY-LX1; HMSCore 6.16.2.342', '', ' HuaweiBrowser/17.0.6.313 Mobile'), GO_TO_CHROME],
        ['Huawei without Android', on('Phone; OpenHarmony 5.0', '', '', ' ArkWeb/4.1.6.1 Mobile HuaweiBrowser/5.0.4.300'), ONLY_WORDS],
        ['Opera', on(android, '', ' Mobile', ' OPR/101.0.0.0'), GO_TO_CHROME], ['Edge', on(android, '', ' Mobile', ' EdgA/152.0.0.0'), GO_TO_CHROME], ['Firefox', '(Android 16; Mobile; rv:155.0) Gecko/155.0 Firefox/155.0', GO_TO_CHROME],
        ['inside another app', on('Linux; Android 16; SM-A165F Build/BP4A.251205.006; wv', 'Version/4.0 '), GO_TO_CHROME],
        ['iPhone', apple('iPhone; CPU iPhone OS 18_7', 'Version/26.0 Mobile/15E148 Safari/604.1'), [false, false, true, 2]], ['iPad', '(Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15', [false, false, true, 2]],
        ['inside another app on an iPhone', apple('iPhone; CPU iPhone OS 18_7', 'Mobile/15E148 Instagram 400.0.0'), [false, false, true, 3]],   // (first it has to go on in Safari)
    ] as [string, string, (boolean | number)[]][]) {
        const { status, text } = await app(who);
        assert.deepEqual([status, ...offers(text)], [200, ...what], device);
        assert.match(text, /href="\/signup"[^]*href="\/login"/, device);
        if (what === GO_TO_CHROME) assert.deepEqual(offers((await app(who, '/app?here')).text), ONLY_WORDS, device + ' without Chrome');
    }
    const windows = on('Windows NT 10.0; Win64; x64', '', ''), front = (await app(windows, '/')).text;
    assert.deepEqual([(await app(windows)).headers.location, (await app(windows + ' FinoteApp/2.3.0')).headers.location], ['/#app', '/dashboard']);
    assert.match(front, /<section[^>]* id="app"[^]*data-install-now[^]*\/images\/app\/qr\.svg[^]*finlora-app\.web\.app\/app</);
    assert.match(front, /href="https:\/\/wa\.me\/\?text=[^"]*finlora-app\.web\.app%2Fapp"[^]*data-copy="phone-page"[^]*value="https:\/\/finlora-app\.web\.app\/app"/, 'and a way for a phone whose camera is broken');
    assert.match((await app(on(android), '/')).text, /lp-hero__ctas[^]*?href="\/app" data-install-link[^]*?<\/div>/, 'a phone has the button at the top of the front page');
    assert.ok(!front.includes('/download') && !front.includes('.exe'));
    assert.deepEqual(offers((await app(on('Windows NT 10.0; Win64; x64', samsung, ''), '/')).text).slice(0, 3), [true, false, true], "Samsung's browser on a laptop");
});

test("the program for Windows still fetches its own updates, and a browser never gets that file", async () => {
    const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36', program = windows + ' FinoteApp/2.2.0';
    const sent = async (who: Visitor, ua: string, path = '/download') => {
        const answer = await who.ask(path, undefined, { 'User-Agent': ua }), { location, 'content-type': type, 'content-length': size } = answer.headers;
        answer.destroy();   // (it is almost 100 MB)
        return answer.statusCode === 200 ? [type, Number(size) > 5e7] : [answer.statusCode, location];
    };
    const someone = await signUp(site, 'program' + Date.now() % 1e9);
    assert.deepEqual([await sent(guest, windows), await sent(guest, program), await sent(guest, program, '/download?news')], [[302, '/#app'], [302, '/#app'], [404, undefined]]);
    assert.deepEqual(await sent(someone, windows), [302, '/settings?tab=app']);
    const news = JSON.parse((await someone.open('/download?news')).text) as Record<string, string>;
    assert.deepEqual(Object.keys(news).sort(), ['sha256', 'signature', 'version']);
    for (let i = 0; i < 3; i++) assert.deepEqual(await sent(someone, program), ['application/octet-stream', true]);
    assert.deepEqual(await sent(someone, program), [404, undefined], 'three a day');
});

test('an unknown address: a page for people, a word for programs', async () => {
    const shown = await guest.open('/nothing-here', undefined, { Accept: 'text/html,application/xhtml+xml' }), told = await guest.open('/nothing-here');
    assert.deepEqual([shown.status, told.status, told.text], [404, 404, 'Not found']);
    assert.match(shown.headers['content-type']!, /^text\/html/);
    assert.match(shown.text, /<html lang="en"[^]*href="\/dashboard"/);
});

test('strangers learn nothing', async () => {
    for (const path of ['/dashboard', '/transactions', '/settings']) assert.equal((await guest.open(path)).headers.location, '/login', path);
    assert.equal((await guest.open('/live')).status, 400);
    assert.equal((await guest.open('/live', undefined, { 'X-Finote-Seen': '1-' + '0'.repeat(32) + '-2026-01-01' })).text, 'data: old\n\n');
    assert.equal((await guest.open('/mcp', {})).status, 401);
    assert.ok(!await guest.signIn('nobody', 'a password'));
});

test('addresses of the earlier Finlora still work', async () => {
    for (const [old, now] of [['/index.php', '/'], ['/auth/login.php', '/login'], ['/pages/account-detail.php?id=3', '/account?id=3'], ['/pages/profile.php?tab=ai', '/settings?tab=ai'], ['/pages/health.php', '/money-health'], ['/health.php', '/health']]) {
        const { status, headers } = await guest.open(old);
        assert.deepEqual([status, headers.location], [301, now]);
    }
});

test('a page that was opened before a new version hears that it is out of date, and the menu says which version it is', async () => {
    const { VERSION } = await import('../src/server/config.ts');   // (not at the top: the site sets its settings first)
    const me = await signUp(site, 'old' + Date.now() % 1e9), page = (await me.open('/dashboard')).text, seen = /<meta name="seen" content="([^"]+)"/.exec(page)![1];
    assert.ok(seen.endsWith('-' + VERSION) && page.includes(`<span class="sidebar__version">Version ${VERSION}</span>`));
    const changed = async (from: string): Promise<number> => (JSON.parse((await me.open('/changes', undefined, { 'X-Finote-Seen': from })).text) as { changed: number }).changed;
    assert.equal(await changed(seen), 0);
    for (const before of [seen.replace(/[^-]+$/, '2.8.0'), seen.replace(/-[^-]+$/, '')]) {   // (until 2.8.0 there was no version in it)
        assert.equal(await changed(before), 1);
        assert.equal((await me.open('/live', undefined, { 'X-Finote-Seen': before })).text, 'data: old\n\n');
    }
});

test('somebody signs up and writes something down, and their other open page hears of it', async () => {
    const me = new Visitor(site), name = 'test' + String(Date.now()).slice(-9), password = 'only for this test';
    assert.equal((await me.send('/signup', 'name="username"', { fullname: 'Test Person', username: name, email: name + '@example.com', password })).headers.location, '/dashboard');
    const seenOf = (page: string): string => /<meta name="seen" content="([^"]+)"/.exec(page)![1];
    const page = (await me.open('/dashboard')).text;
    const line = await me.ask('/live', undefined, { 'X-Finote-Seen': seenOf(page) });
    assert.equal(line.statusCode, 200);
    let hear = (_line: string): void => {};
    const heard = new Promise<string>((ok) => { hear = ok; });
    line.on('error', () => {});   // (it is cut below)
    createInterface(line).on('line', (words) => { if (words.startsWith('data:')) hear(words); });

    const income = { kind: 'income', amount: '250.000', date: /id="tx-date" name="date" value="([^"]+)"/.exec(page)![1], description: 'Found on the street', account_id: /id="tx-account"[\s\S]*?<option value="(\d+)"/.exec(page)![1] };
    const start = Date.now();
    assert.equal((await me.open('/transactions', { ...await me.form('/dashboard', 'id="tx-date"'), ...income })).status, 302);
    const words = await Promise.race([heard, new Promise<string>((late) => setTimeout(late, SOON * 1000, 'nothing').unref())]), took = Date.now() - start;
    line.destroy();
    const after = (await me.open('/dashboard')).text;
    assert.equal(words, 'data: ' + seenOf(after).split('-')[1].slice(0, 8));
    console.log(`The other page heard of it after ${took} ms, saving included.`);
    assert.match(wordsOf(after), /Found on the street/);
    assert.match(wordsOf(after), /Rp 250\.000/);
    for (const [seen, changed] of [[seenOf(page), 1], [seenOf(after), 0]] as const) {
        assert.deepEqual(JSON.parse((await me.open('/changes', undefined, { 'X-Finote-Seen': seen })).text), { finote: 1, changed });
    }

    const phone = new Visitor(site);
    assert.ok(!await phone.signIn(name, 'not the password'));
    assert.ok(await phone.signIn(name, password));
    assert.match((await phone.open('/transactions')).text, /Found on the street/);
});
