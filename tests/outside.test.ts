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
import { startSite, Visitor, wordsOf } from './site.ts';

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

test('getting the app: a button on Android, two steps on an iPhone, and on a computer the code for the phone', async () => {
    const app = async (device: string) => guest.open('/app', undefined, { 'User-Agent': `Mozilla/5.0 (${device}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36` });
    for (const [device, button] of [['Linux; Android 16; K', true], ['X11; Linux x86_64', true], ['iPhone; CPU iPhone OS 18_7 like Mac OS X', false], ['Macintosh; Intel Mac OS X 10_15_7', false]] as const) {   // (the second and the last are what tablets say)
        const { status, text } = await app(device);
        assert.equal(status, 200, device);
        assert.equal(text.includes('data-install-now'), button, device);   // on an iPhone no website can do it, so there is no button that does nothing
        assert.equal(text.match(/<li>/g)?.length, 2, device);
        assert.match(text, /href="\/signup"[^]*href="\/login"/, device);
    }
    assert.equal((await app('Windows NT 10.0; Win64; x64')).headers.location, '/#app');
    assert.equal((await guest.open('/app', undefined, { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) FinoteApp/2.3.0' })).headers.location, '/dashboard');
    assert.match((await guest.open('/')).text, /<section[^>]* id="app"[^]*\/images\/app\/qr\.svg[^]*finlora-app\.web\.app\/app</);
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
