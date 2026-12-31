/**
 * Getting in, staying in and staying out: passwords, "Keep me signed in", the form key, links for a new password, and the
 * "Allow access" page with which an AI app gets a key of its own.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { signUp, startSite, Visitor, wordsOf } from './site.ts';

const PASSWORD = 'only for this test';   // (signUp())
let now = Date.parse('2026-12-28T10:00:00+07:00');
Date.now = () => now;
const site = await startSite();
const { scalar } = await import('../src/server/db.ts');

/** Is this browser signed in? */
const isIn = async (who: Visitor): Promise<boolean> => (await who.open('/dashboard')).status === 200;
const says = async (who: Visitor, path: string): Promise<string> => wordsOf((await who.open(path)).text);

const signOut = async (who: Visitor): Promise<unknown> => who.open('/logout', await who.form('/dashboard', 'action="/logout"'));

test('a new account: its rules, and nobody else in it', async () => {
    const rina = await signUp(site, 'rina');
    assert.ok(await isIn(rina));
    const again = new Visitor(site), form = { fullname: 'Somebody', username: 'rina', email: 'somebody@example.com', password: PASSWORD };
    for (const [change, error] of [
        [{}, 'taken'], [{ username: 'r!' }, '3 to 20'], [{ username: 'somebody', email: 'rina@example.com' }, 'already'], [{ username: 'somebody', password: 'short' }, '8 to 72'],
    ] as [Partial<typeof form>, string][]) {
        const { status, text } = await again.send('/signup', 'name="username"', { ...form, ...change });
        assert.equal(status, 200);
        assert.match(wordsOf(text), new RegExp(error, 'i'), JSON.stringify(change));
    }
    assert.equal(await scalar('SELECT COUNT(*) FROM users'), 1);
    assert.ok(!await isIn(again));
});

test('signing in with the username or the email, and out again', async () => {
    const phone = new Visitor(site);
    assert.ok(!await phone.signIn('rina', 'something else'));
    assert.ok(!await isIn(phone));
    assert.ok(await phone.signIn('RINA', PASSWORD));
    assert.ok(await isIn(phone));
    const laptop = new Visitor(site), before = new Map(phone.cookies);
    assert.ok(await laptop.signIn('rina@example.com', PASSWORD));
    await signOut(phone);
    assert.deepEqual([await isIn(phone), await isIn(laptop)], [false, true]);
    for (const [name, value] of before) phone.cookies.set(name, value);
    assert.ok(!await isIn(phone));   // the cookies of before are worth nothing any more
});

test('a restart of the server signs nobody out; a day later only "Keep me signed in" still counts', async () => {
    const phone = new Visitor(site), quick = new Visitor(site);
    await phone.send('/login', 'name="password"', { email: 'rina', password: PASSWORD, remember: '1' });
    await quick.signIn('rina', PASSWORD);
    const restart = (): void => { for (const who of [phone, quick]) who.cookies.delete('finote_session'); };   // (what the server only had in memory)
    restart();
    assert.deepEqual([await isIn(phone), await isIn(quick)], [true, true]);
    restart();
    now += 86_400_000;
    assert.deepEqual([await isIn(phone), await isIn(quick)], [true, false]);
    const kept = new Map(phone.cookies);
    await signOut(phone);
    for (const [name, value] of kept) phone.cookies.set(name, value);
    assert.ok(!await isIn(phone));
});

test('after too many wrong passwords it takes a while', async () => {
    await signUp(site, 'budi');
    const guesser = new Visitor(site);
    for (let i = 0; i < 8; i++) assert.ok(!await guesser.signIn('budi', 'guess number ' + i));
    assert.ok(!await guesser.signIn('budi', PASSWORD));   // even the right one
    now += 16 * 60_000;
    assert.ok(await guesser.signIn('budi', PASSWORD));
});

test('a form from another website changes nothing', async () => {
    const rina = new Visitor(site);
    await rina.signIn('rina', PASSWORD);
    const cash = await scalar("SELECT MIN(id) FROM accounts WHERE name = 'Cash'"), entry = { action: 'save', kind: 'income', amount: '1.000', account_id: String(cash), date: '2026-12-28' };
    for (const _csrf of ['', '0'.repeat(64)]) assert.equal((await rina.open('/transactions', { ...entry, _csrf })).status, 302);
    assert.equal((await rina.open('/transactions', entry)).status, 302);
    assert.equal(await scalar('SELECT COUNT(*) FROM transactions'), 0);
    await rina.send('/transactions', 'id="tx-date"', entry);
    assert.equal(await scalar('SELECT COUNT(*) FROM transactions'), 1);
});

test('a link for a new password works once, and signs out everywhere', async () => {
    const phone = new Visitor(site), helped = new Visitor(site);
    await phone.send('/login', 'name="password"', { email: 'rina', password: PASSWORD, remember: '1' });
    const { stdout } = await promisify(execFile)(process.execPath, ['src/tools/reset-link.ts', 'rina']), link = /\/reset-password\?token=[0-9a-f]{64}/.exec(stdout)![0];
    assert.equal(await scalar('SELECT COUNT(*) FROM password_resets WHERE token_hash = ?', [/[0-9a-f]{64}/.exec(link)![0]]), 0);   // only its hash is kept
    // (that program has a clock of its own, so its link may be over here already)
    await scalar("UPDATE password_resets SET expires_at = '2026-12-31 23:59:59' RETURNING id");
    const { status } = await helped.send(link, 'name="password"', { password: 'another one, also a test', confirm: 'another one, also a test' });
    assert.equal(status, 302);
    assert.ok(!await isIn(phone));
    assert.ok(!await new Visitor(site).signIn('rina', PASSWORD));
    assert.ok(await new Visitor(site).signIn('rina', 'another one, also a test'));
    assert.match(await says(new Visitor(site), link), /expired|used|valid/i);
});

test('an AI app gets in only after "Allow", and only until it is disconnected', async () => {
    const budi = new Visitor(site), app = new Visitor(site), returns = 'http://localhost:4321/callback', verifier = randomBytes(32).toString('base64url');
    const json = async (path: string, body: object, headers = {}) => {
        const answer = await fetch(site + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
        return { status: answer.status, body: await answer.json() as any };
    };
    const { client_id } = (await json('/oauth/register', { client_name: 'A test', redirect_uris: [returns] })).body;
    const ask = '/oauth/authorize?' + new URLSearchParams({
        client_id, redirect_uri: returns, response_type: 'code', state: 'xyz', code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    });
    assert.equal((await budi.open(ask)).headers.location, '/login');
    await budi.signIn('budi', PASSWORD);
    const allow = async (decision: string): Promise<URLSearchParams> => new URL((await budi.open('/oauth/authorize', { ...await budi.form(ask, 'name="decision"'), decision })).headers.location!).searchParams;
    assert.equal((await allow('deny')).get('error'), 'access_denied');
    const given = await allow('allow');
    assert.equal(given.get('state'), 'xyz');

    const token = async (more: Record<string, string>) => {
        const { status, text } = await app.open('/oauth/token', { client_id, ...more });
        return { status, ...JSON.parse(text) as { access_token: string; refresh_token: string } };
    };
    const code = { grant_type: 'authorization_code', code: given.get('code')!, redirect_uri: returns };
    assert.equal((await token({ ...code, code_verifier: randomBytes(32).toString('base64url') })).status, 400);   // whoever only has the code gets nothing
    const { access_token } = await token({ ...code, code: (await allow('allow')).get('code')!, code_verifier: verifier });
    const call = async (name: string, args: object, key = access_token) => {
        const { status, body } = await json('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, { Accept: 'application/json, text/event-stream', Authorization: 'Bearer ' + key });
        return { status, wrong: body.result?.isError ?? false, says: body.result?.structuredContent ?? body.result?.content?.[0]?.text };
    };
    const { status, says: overview } = await call('get_overview', {});
    assert.equal(status, 200);
    assert.deepEqual(overview.accounts.map((a: { name: string; balance: number }) => [a.name, a.balance]), [['Cash', 0]]);
    const account_id = overview.accounts[0].id;
    assert.ok((await call('add_transactions', { items: [{ type: 'expense', amount: 5000, account_id }] })).wrong);   // there is nothing in it
    assert.ok(!(await call('add_transactions', { items: [{ type: 'income', amount: 9000, account_id, description: 'Written by the AI' }] })).wrong);
    assert.match(await says(budi, '/transactions'), /Written by the AI/);
    // Sen are fine. 12.5 is what "12.500" on a receipt becomes when it is read as a number: that is asked about, not saved
    assert.ok(!(await call('add_transactions', { items: [{ type: 'expense', amount: 2500.75, account_id }] })).wrong);
    const meant = await call('add_transactions', { items: [{ type: 'expense', amount: 12.5, account_id }] });
    assert.ok(meant.wrong && /12500 rupiah/.test(meant.says), meant.says);
    assert.equal((await call('get_overview', {})).says.accounts[0].balance, 6499.25);
    assert.equal((await call('get_overview', {}, 'nonsense')).status, 401);
    await budi.send('/settings?tab=ai', 'ai_disconnect', {});
    assert.equal((await call('get_overview', {})).status, 401);
});
