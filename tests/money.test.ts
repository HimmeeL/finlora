/**
 * The rules about money, through the same forms people use: nothing drops below zero, nothing is saved twice, and nobody gets
 * at somebody else's notes. (The figures on the pages: pages.test.ts.)
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, test } from 'node:test';
import { signUp, startSite, wordsOf, type Visitor } from './site.ts';

const TODAY = '2026-12-28', YESTERDAY = '2026-12-27';
Date.now = () => Date.parse(TODAY + 'T10:00:00+07:00');

// A stand-in for the two price lists: a dollar is 16.000 rupiah, a euro 1,25 dollars
const prices = http.createServer((ask, answer) => answer.end(JSON.stringify(ask.url!.startsWith('/v2/') ? { data: { rates: { IDR: '16000', EUR: '0.8', USDC: '1' } } } : {}))).listen(0, '127.0.0.1');
await new Promise((ready) => prices.once('listening', ready));
after(() => { prices.close(); prices.closeAllConnections(); });

const site = await startSite({ RATES_TEST_SERVER: `http://127.0.0.1:${(prices.address() as AddressInfo).port}` });
const { row, scalar } = await import('../src/server/db.ts');

const count = (table: string): Promise<number> => scalar(`SELECT COUNT(*) FROM ${table}`);
const idOf = (table: string, name: string): Promise<number> => scalar(`SELECT MAX(id) FROM ${table} WHERE ${table === 'debts' ? 'person_name' : 'name'} = ?`, [name]);
/** What the Accounts page says is in an account. */
async function balance(who: Visitor, account: string): Promise<string> {
    const lines = wordsOf((await who.open('/accounts')).text).split('\n');
    return lines.slice(lines.indexOf(account)).find((line) => /\d$|[A-Z]{3}$/.test(line) && /^-?(Rp )?\d/.test(line))!;
}

const me = await signUp(site, 'rina'), cash = await idOf('accounts', 'Cash');
const entry = (kind: string, amount: string, more: Record<string, string | number> = {}) => ({ action: 'save', kind, amount, account_id: cash, date: TODAY, description: 'A test', ...more });

test('an account never drops below zero', async () => {
    assert.deepEqual(await me.save('/transactions', entry('expense', '25.000')),
        { wrong: 'Not enough in Cash: Rp 25.000 short. Write down the money that came in first, or correct the balance on the Accounts page.' });
    assert.equal(await count('transactions'), 0);
    assert.deepEqual(await me.save('/transactions', entry('income', '100.000')), { done: 'Income of Rp 100.000 saved.' });
    assert.deepEqual(await me.save('/transactions', entry('expense', '25.000')), { done: 'Expense of Rp 25.000 saved.' });
    assert.equal(await balance(me, 'Cash'), 'Rp 75.000');
    // nor on a day in between: the income came a day later than this
    assert.deepEqual(await me.save('/transactions', entry('expense', '10.000', { date: YESTERDAY })),
        { wrong: 'Not enough in Cash on 27 Dec 2026: Rp 10.000 short. Write down the money that came in before that day first.' });
    // nor by deleting what the money came from
    assert.deepEqual(await me.save('/transactions', { action: 'delete', id: await scalar("SELECT id FROM transactions WHERE type = 'income'") }),
        { wrong: 'That money has already been used: without it Cash would be Rp 25.000 short.' });
    assert.equal(await balance(me, 'Cash'), 'Rp 75.000');
});

test('a form that arrives twice is saved once', async () => {
    const before = await count('transactions'), key = 'a'.repeat(32), form = entry('income', '5.000', { description: 'Sent twice' });
    const answers = await Promise.all([me.save('/transactions', form, key), me.save('/transactions', form, key)]);
    assert.deepEqual(await me.save('/transactions', form, key), { done: 'Saved.' });   // and once more, later
    assert.ok(answers.every((a) => a.done), JSON.stringify(answers));
    assert.equal(await count('transactions'), before + 1);
    assert.deepEqual(await me.save('/transactions', entry('income', '6.000'), key), { wrong: 'This was already saved before you changed it. Look it up in Finlora and change it there.' });
    assert.equal(await count('transactions'), before + 1);
});

test('a transfer moves money, and its fee is spent', async () => {
    assert.ok((await me.save('/accounts', { action: 'save', name: 'BCA', type: 'bank', currency: 'IDR', initial_balance: '1.000.000', color: 'green' })).done);
    const bca = await idOf('accounts', 'BCA');
    assert.deepEqual(await me.save('/transactions', entry('transfer', '2.500', { account_id: bca, to_account_id: cash, fee: '2.500' })), { wrong: 'The fee must be smaller than the amount transferred.' });
    assert.ok((await me.save('/transactions', entry('transfer', '200.000', { account_id: bca, to_account_id: cash, fee: '2.500' }))).done);
    assert.deepEqual([await balance(me, 'BCA'), await balance(me, 'Cash')], ['Rp 797.500', 'Rp 280.000']);
    const { id } = (await row('SELECT id FROM transfers'))!;
    assert.ok((await me.save('/transactions', entry('transfer', '100.000', { transfer_id: id, account_id: bca, to_account_id: cash, fee: '' }))).done);
    assert.deepEqual([await balance(me, 'BCA'), await balance(me, 'Cash')], ['Rp 900.000', 'Rp 180.000']);
    assert.ok((await me.save('/transactions', { action: 'delete', transfer_id: id })).done);
    assert.deepEqual([await balance(me, 'BCA'), await balance(me, 'Cash')], ['Rp 1.000.000', 'Rp 80.000']);
});

test('a savings goal holds what was put into it, and no more comes out', async () => {
    const bca = await idOf('accounts', 'BCA');
    assert.ok((await me.save('/savings', { action: 'save', name: 'Laptop', target_amount: '500.000', target_date: '', kept_in: '', icon: 'device-laptop', color: 'violet', note: '' })).done);
    const id = await idOf('savings_goals', 'Laptop'), move = (type: string, amount: string) => me.save('/savings', { action: 'entry', id, type, amount, account_id: bca, date: TODAY, note: '' });
    assert.deepEqual(await move('deposit', '300.000'), { done: 'Rp 300.000 added to Laptop.' });
    assert.deepEqual(await move('withdraw', '300.001'), { wrong: 'This goal can only spare Rp 300.000 on that date.' });
    assert.deepEqual(await move('deposit', '700.001'), { wrong: 'Not enough in BCA: Rp 1 short. Write down the money that came in first, or correct the balance on the Accounts page.' });
    assert.deepEqual(await move('deposit', '200.000'), { done: '🎉 Goal reached! "Laptop" is fully funded.' });
    assert.deepEqual(await move('withdraw', '100.000'), { done: 'Rp 100.000 taken from Laptop.' });
    assert.equal(await balance(me, 'BCA'), 'Rp 600.000');
});

test('a debt is paid back until nothing is left', async () => {
    const bca = await idOf('accounts', 'BCA');
    assert.deepEqual(await me.save('/debts', { action: 'save', type: 'debt', person_name: 'Budi', amount: '150.000', description: '', date: TODAY, due_date: '', account_id: bca }), { done: 'Saved: you owe Budi Rp 150.000.' });
    assert.equal(await balance(me, 'BCA'), 'Rp 750.000');
    const id = await idOf('debts', 'Budi'), pay = (amount: string) => me.save('/debt?id=' + id, { action: 'entry', kind: 'payment', amount, account_id: bca, date: TODAY, note: '' });
    assert.doesNotMatch((await me.open('/debt?id=' + id)).text, /data-open="entry-modal" data-fill="[^"]*amount/);   // how much is for the person to say
    assert.deepEqual(await pay('200.000'), { wrong: 'Only Rp 150.000 is left. Enter that amount or less.' });
    assert.deepEqual(await pay('100.000'), { done: 'Rp 100.000 recorded. Rp 50.000 left.' });
    assert.deepEqual(await pay('50.000'), { done: 'All settled! 🎉' });
    assert.equal(await balance(me, 'BCA'), 'Rp 600.000');
});

test('rupiah has two decimals after a comma, where there are any', async () => {
    const { parseAmount } = await import('../src/server/currency.ts'), { money, moneyPlain } = await import('../src/server/money.ts');
    for (const [typed, is] of [
        ['12.500,75', 12500.75], ['12500,5', 12500.5], ['Rp 12.500,00', 12500], ['12.500,', 12500], ['12.500,-', 12500], ['0,05', 0.05], [',5', 0.5], ['12.500,759', 12500.76],
        ['12.500', 12500], ['1.250.000', 1250000], ['1250000', 1250000], ['1.250.000,5', 1250000.5], ['999.999.999.999,99', 999999999999.99],
        ['12,500.75', 12500.75], ['12500.75', 12500.75], ['1,250', 1250], ['1,250,000', 1250000],   // written elsewhere: three digits behind a comma can't be sen
        ['', null], ['rupiah', null], ['12,5,5', null], ['1.000.000.000.000', null],
    ] as [string, number | null][]) assert.equal(parseAmount(typed), is, JSON.stringify(typed));
    for (const [n, text] of [[12500, '12.500'], [12500.5, '12.500,50'], [0.05, '0,05'], [1234567.891, '1.234.567,89'], [99.999, '100'], [0.3 - 0.1, '0,20']] as [number, string][]) {
        assert.deepEqual([money(n), money(-n), money(n, true), moneyPlain(n)], ['Rp\u00A0' + text, '-Rp\u00A0' + text, '+Rp\u00A0' + text, text]);
        assert.equal(parseAmount(money(n)), Number(n.toFixed(2)), 'what is written can be read again');
    }

    assert.ok((await me.save('/accounts', { action: 'save', name: 'Sen', type: 'bank', currency: 'IDR', initial_balance: '1.000,10', color: 'green' })).done);
    const sen = await idOf('accounts', 'Sen'), from = (kind: string, amount: string) => me.save('/transactions', entry(kind, amount, { account_id: sen, description: 'Sen' }));
    assert.equal(await balance(me, 'Sen'), 'Rp 1.000,10');
    assert.deepEqual(await from('expense', '999,90'), { done: 'Expense of Rp 999,90 saved.' });
    assert.equal(await balance(me, 'Sen'), 'Rp 0,20');
    assert.deepEqual(await from('expense', '0,21'), { wrong: 'Not enough in Sen: Rp 0,01 short. Write down the money that came in first, or correct the balance on the Accounts page.' });
    assert.deepEqual(await from('expense', '0,20'), { done: 'Expense of Rp 0,20 saved.' });
    assert.equal(await balance(me, 'Sen'), 'Rp 0');
    assert.deepEqual(await from('income', '0,001'), { wrong: 'Enter an amount greater than zero.' });
    assert.deepEqual(await from('income', '12,5,5'), { wrong: "Finlora can't read that amount. Write it like Rp 1.234,50." });
    assert.deepEqual(await from('income', '1.000.000.000.000'), { wrong: 'That number is too large. The most Finlora can store is Rp 999.999.999.999.' });

    // Nothing is left over by the way a computer counts: 0,30 - 0,10 is exactly 0,20
    assert.ok((await me.save('/debts', { action: 'save', type: 'debt', person_name: 'Tono', amount: '0,30', description: '', date: TODAY, due_date: '', account_id: '' })).done);
    const pay = async (amount: string) => me.save('/debt?id=' + await idOf('debts', 'Tono'), { action: 'entry', kind: 'payment', amount, account_id: '', date: TODAY, note: '' });
    assert.deepEqual(await pay('0,10'), { done: 'Rp 0,10 recorded. Rp 0,20 left.' });
    assert.deepEqual(await pay('0,20'), { done: 'All settled! 🎉' });
    // nor of an amount in the billions
    assert.ok((await me.save('/debts', { action: 'save', type: 'debt', person_name: 'Tono', amount: '9.826.744.438,64', description: '', date: TODAY, due_date: '', account_id: sen })).done);
    assert.deepEqual(await from('expense', '9.224.872.306,04'), { done: 'Expense of Rp 9.224.872.306,04 saved.' });
    assert.equal(await balance(me, 'Sen'), 'Rp 601.872.132,60');
    assert.deepEqual(await from('expense', '601.872.132,60'), { done: 'Expense of Rp 601.872.132,60 saved.' });
    assert.equal(await balance(me, 'Sen'), 'Rp 0');
    assert.deepEqual(await pay('9.224.872.306,04'), { done: 'Rp 9.224.872.306,04 recorded. Rp 601.872.132,60 left.' });
    assert.deepEqual(await pay('601.872.132,60'), { done: 'All settled! 🎉' });
    // and an account can be set to a balance with sen
    assert.ok((await me.save('/accounts', { action: 'adjust', id: sen, actual: '35,12', date: TODAY, note: '' })).done);
    assert.equal(await balance(me, 'Sen'), 'Rp 35,12');
});

test('money in another currency is kept in it, and counted in rupiah', async () => {
    assert.ok((await me.save('/accounts', { action: 'save', name: 'Euros', type: 'cash', currency: 'EUR', initial_balance: '100', color: 'teal' })).done);
    const euros = await idOf('accounts', 'Euros');
    assert.ok((await me.save('/transactions', entry('expense', '12,50', { account_id: euros, description: 'Postcards' }))).done);
    assert.equal(await balance(me, 'Euros'), '87,50 EUR');
    assert.equal(await scalar("SELECT amount FROM transactions WHERE description = 'Postcards'"), 250000);   // 12,50 x 1,25 x 16.000
    assert.deepEqual(await me.save('/transactions', entry('expense', '87,51', { account_id: euros })), { wrong: 'Not enough in Euros: 0,01 EUR short. Write down the money that came in first, or correct the balance on the Accounts page.' });
    assert.ok((await me.save('/transactions', entry('transfer', '50', { account_id: euros, to_account_id: cash, received: '990.000' }))).done);
    assert.deepEqual([await balance(me, 'Euros'), await balance(me, 'Cash')], ['37,50 EUR', 'Rp 1.070.000']);
});

test('savings and debts go through rupiah accounts only', async () => {
    const euros = await idOf('accounts', 'Euros'), goal = await idOf('savings_goals', 'Laptop'), things = ['savings_entries', 'debt_entries', 'debts'];
    const loan = { action: 'save', type: 'debt', person_name: 'Siti', amount: '1.000', description: '', due_date: '' };
    assert.ok((await me.save('/debts', { ...loan, account_id: '', date: TODAY })).done);
    const saved = (await row('SELECT id FROM savings_entries ORDER BY id'))!.id, before = await Promise.all(things.map(count));
    for (const [path, form] of [
        ['/savings', { action: 'entry', id: goal, type: 'deposit', amount: '1.000', note: '' }],
        ['/debts', loan], ['/debt?id=' + await idOf('debts', 'Siti'), { action: 'entry', kind: 'addition', amount: '1.000', note: '' }],
        ['/transactions', { action: 'change', saving_id: saved, amount: '1.000', note: '' }],
    ] as [string, Record<string, string | number>][]) {
        assert.deepEqual(await me.save(path, { ...form, account_id: euros, date: TODAY }), { wrong: 'Savings and debts are in rupiah, so choose a rupiah account.' }, path);
    }
    assert.deepEqual(await Promise.all(things.map(count)), before);
    assert.equal(await balance(me, 'Euros'), '37,50 EUR');
});

test('Budgets: what is used up comes last, and what is not promised yet is left to plan with', async () => {
    const wati = await signUp(site, 'wati'), purse = await idOf('accounts', 'Cash');
    const write = async (kind: string, amount: string, category = '', date = TODAY) => assert.ok((await wati.save('/transactions',
        entry(kind, amount, { account_id: purse, date, category_id: category && await idOf('categories', category) }))).done);
    const limit = async (category: string, amount: string) => assert.ok((await wati.save('/budgets?month=2026-12', { action: 'save', id: '', category_id: await idOf('categories', category), amount })).done);
    /** The figures beside the month, by name; "order": the budgets as they stand on the page. */
    const page = async (month = '2026-12'): Promise<Record<string, string>> => {
        const { text } = await wati.open('/budgets?month=' + month), all = [...text.matchAll(/<dt>([^<]*)<\/dt><dd>([^<]*)<\/dd>/g)].map(([, name, n]) => [name, n.replaceAll('\u00a0', ' ')]);
        return { ...Object.fromEntries(all), order: [...text.matchAll(/data-open="budget-\d+"><span[^>]*>([^<]*)</g)].map(([, name]) => name).join(', ') };
    };
    assert.deepEqual(await page(), { order: '' });   // nothing is known yet
    await write('income', '1.000.000');
    assert.deepEqual(await page(), { 'Your money now': 'Rp 1.000.000', order: '' });

    await limit('Food & drinks', '300.000'); await limit('Shopping', '200.000'); await limit('Transport', '100.000');
    await write('expense', '300.000,01', 'Food & drinks'); await write('expense', '200.000', 'Shopping'); await write('expense', '40.000,50', 'Transport');
    const now = { 'Your money now': 'Rp 459.999,49', order: 'Transport, Shopping, Food &amp; drinks' };
    assert.deepEqual(await page(), { ...now, 'Still budgeted': '-Rp 59.999,50', 'Not planned yet': 'Rp 399.999,99' });
    // Written down for later: still in the account, but it is promised
    await write('expense', '50.000', 'Transport', '2026-12-29');
    assert.deepEqual(await page(), { ...now, 'Still budgeted': '-Rp 9.999,50', Scheduled: '-Rp 50.000', 'Not planned yet': 'Rp 399.999,99' });
    // So is a debt that is due this month; one for January counts from then on. An investment isn't there to be spent.
    for (const [person, amount, due] of [['Tini', '100.000', '2026-12-31'], ['Tono', '25.000', '2027-01-10']]) {
        assert.ok((await wati.save('/debts', { action: 'save', type: 'debt', person_name: person, amount, description: '', date: TODAY, due_date: due, account_id: '' })).done);
    }
    assert.ok((await wati.save('/accounts', { action: 'save', name: 'Gold', type: 'investment', currency: 'IDR', initial_balance: '5.000.000', color: 'pink' })).done);
    const then = { ...now, 'Still budgeted': '-Rp 9.999,50', Scheduled: '-Rp 50.000', 'Debts due': '-Rp 100.000' };
    assert.deepEqual(await page(), { ...then, 'Not planned yet': 'Rp 299.999,99' });
    assert.deepEqual(await page('2027-01'), { 'Your money now': 'Rp 459.999,49', Scheduled: '-Rp 50.000', 'Debts due': '-Rp 125.000', 'Not planned yet': 'Rp 284.999,49', order: '' });
    assert.deepEqual(await page('2026-11'), { order: '' });   // that month is over
    // Paying back a part on a day to come: that part is promised, and the rest is still due
    assert.ok((await wati.save('/debt?id=' + await idOf('debts', 'Tini'), { action: 'entry', kind: 'payment', amount: '40.000', account_id: purse, date: '2026-12-30', note: '' })).done);
    Object.assign(then, { Scheduled: '-Rp 90.000', 'Debts due': '-Rp 60.000' });
    assert.deepEqual(await page(), { ...then, 'Not planned yet': 'Rp 299.999,99' });
    // More is promised than there is
    await limit('Bills & utilities', '300.000');
    assert.deepEqual(await page(), { ...then, 'Still budgeted': '-Rp 309.999,50', 'Short by': 'Rp 0,01', order: 'Bills &amp; utilities, ' + now.order });
});

test("nobody gets at somebody else's notes", async () => {
    const other = await signUp(site, 'budi'), mine = (await row("SELECT id, amount FROM transactions WHERE description = 'Sent twice'"))!;
    const goal = await idOf('savings_goals', 'Laptop'), debt = await idOf('debts', 'Budi'), bca = await idOf('accounts', 'BCA'), things = ['accounts', 'transactions', 'transfers', 'savings_entries', 'debt_entries'];
    const before = await Promise.all(things.map(count));
    for (const [path, form] of [
        ['/transactions', { ...entry('income', '1'), id: mine.id }], ['/transactions', { action: 'delete', id: mine.id }], ['/transactions', entry('income', '1', { account_id: bca })],
        ['/accounts', { action: 'delete', id: bca }], ['/accounts', { action: 'adjust', id: bca, actual: '0', date: TODAY }],
        ['/savings', { action: 'delete', id: goal }], ['/savings', { action: 'entry', id: goal, type: 'withdraw', amount: '1', account_id: '', date: TODAY }],
        ['/debt?id=' + debt, { action: 'delete' }],
    ] as [string, Record<string, string | number>][]) {
        const { wrong } = await other.save(path, form);
        assert.ok(wrong, `${path} ${JSON.stringify(form)} was refused`);
    }
    assert.deepEqual(await Promise.all(things.map(count)), before);
    assert.equal(await scalar('SELECT amount FROM transactions WHERE id = ?', [mine.id]), mine.amount);
    for (const page of ['/account?id=' + bca, '/debt?id=' + debt]) assert.equal((await other.open(page)).status, 302);
    assert.doesNotMatch((await other.open('/transactions')).text, /Sent twice/);
});
