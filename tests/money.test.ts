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

test('the fee of a transfer comes out of the account it goes to, when that one is charged', async () => {
    assert.ok((await me.save('/accounts', { action: 'save', name: 'GoPay', type: 'ewallet', currency: 'IDR', initial_balance: '0', color: 'blue' })).done);
    const bca = await idOf('accounts', 'BCA'), gopay = await idOf('accounts', 'GoPay'), left = async (): Promise<string[]> => [await balance(me, 'BCA'), await balance(me, 'GoPay')];
    const topUp = (amount: string, fee: string, more: Record<string, string | number> = {}) => me.save('/transactions', entry('transfer', amount, { account_id: bca, to_account_id: gopay, fee, fee_from: 'to_account_id', ...more }));
    assert.deepEqual(await topUp('1.000', '1.000'), { wrong: 'The fee must be smaller than the amount transferred.' });
    assert.deepEqual(await topUp('15.000', '1.000'), { done: 'Transfer of Rp 15.000 saved.' });
    assert.deepEqual(await left(), ['Rp 985.000', 'Rp 14.000']);
    // it says so, and the form starts like that when it is changed
    const { id } = (await row('SELECT MAX(id) AS id FROM transfers'))!, page = (await me.open('/transactions')).text;
    assert.match(page, /&quot;fee&quot;:&quot;Rp\u00A01.000 · GoPay&quot;/);
    assert.match(page, /&quot;fee_from&quot;:&quot;to_account_id&quot;,&quot;amount&quot;:15000,&quot;received&quot;:&quot;&quot;,&quot;fee&quot;:1000/);
    // the other way round again, and a form that doesn't say who pays (an older one): the account the money comes from
    assert.ok((await topUp('15.000', '2.500', { transfer_id: id, fee_from: 'account_id' })).done);
    assert.deepEqual(await left(), ['Rp 982.500', 'Rp 15.000']);
    assert.ok((await me.save('/transactions', entry('transfer', '15.000', { transfer_id: id, account_id: bca, to_account_id: gopay, fee: '6.500' }))).done);
    assert.deepEqual(await left(), ['Rp 978.500', 'Rp 15.000']);
    assert.ok((await me.save('/transactions', { action: 'delete', transfer_id: id })).done);
    assert.deepEqual(await left(), ['Rp 1.000.000', 'Rp 0']);
});

test('an AI app can say which account pays the fee, and is told', async () => {
    const { TOOLS } = await import('../src/server/mcp-tools.ts'), uid: number = await scalar("SELECT id FROM users WHERE email LIKE 'rina%'");
    const bca = await idOf('accounts', 'BCA'), gopay = await idOf('accounts', 'GoPay'), left = async (): Promise<string[]> => [await balance(me, 'BCA'), await balance(me, 'GoPay')];
    const run = async (name: string, sent: object): Promise<any> => TOOLS[name].run(uid, sent as Record<string, unknown>);
    const { entries: [entry] } = await run('add_transactions', { items: [{ type: 'transfer', amount: 20000, account_id: bca, to_account_id: gopay, fee: 1000, fee_from: 'to_account_id', date: TODAY }] });
    assert.deepEqual([entry.amount, entry.fee, entry.fee_from, ...await left()], [20000, 1000, 'to_account_id', 'Rp 980.000', 'Rp 19.000']);
    // what isn't sent stays as it is
    const changed = async (more: object): Promise<any> => (await run('update_transaction', { ref: entry.ref, ...more })).updated;
    const later = await changed({ amount: 30000 });
    assert.deepEqual([later.fee, later.fee_from, ...await left()], [1000, 'to_account_id', 'Rp 970.000', 'Rp 29.000']);
    const other = await changed({ fee_from: 'account_id' });
    assert.deepEqual([other.fee, other.fee_from, ...await left()], [1000, undefined, 'Rp 969.000', 'Rp 30.000']);
    await assert.rejects(changed({ fee_from: 'GoPay' }), /fee_from must be account_id or to_account_id/);
    await run('delete_transaction', { ref: entry.ref });
    assert.deepEqual(await left(), ['Rp 1.000.000', 'Rp 0']);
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

test('Budgets: what there is, less what is still to pay, is what is left', async () => {
    const wati = await signUp(site, 'wati'), purse = await idOf('accounts', 'Cash'), uid: number = await scalar("SELECT id FROM users WHERE email LIKE 'wati%'");
    const write = async (kind: string, amount: string, category = '', date = TODAY) => assert.ok((await wati.save('/transactions',
        entry(kind, amount, { account_id: purse, date, category_id: category && await idOf('categories', category), description: kind === 'income' ? 'Salary' : 'Written down' }))).done);
    const limit = async (what: string, amount: string, { id = '' as string | number, month = '2026-12' } = {}) => wati.save('/budgets?month=' + month,
        { action: 'save', id, category_id: ['Tini', 'Tono'].includes(what) ? 'd' + await idOf('debts', what) : await idOf('categories', what), amount });
    /** The page as it is read: the sum at its top, and the cards in each of its parts with what their badge says. */
    const page = async (month = '2026-12') => {
        const { text } = await wati.open('/budgets?month=' + month), sums = /<section class="plan[\s\S]*?<\/section>/.exec(text)?.[0].match(/<div class="card[\s\S]*?(?=<div class="card|<\/section>)/g) ?? [];
        const parts = [...text.matchAll(/data-key="part-(\w+)"([\s\S]*?)<\/section>/g)].map(([, part, its]) => [part,
            [...its.matchAll(/<article[\s\S]*?<\/article>/g)].map(([card]) => [/class="two-lines">([^<]*)</.exec(card)![1], /class="badge[^>]*>(?:<i[^>]*><\/i> )?([^<]*)</.exec(card)?.[1]].filter(Boolean).join(': '))]);
        return { sums: sums.map((box) => wordsOf(`<main>${box}</main>`).split('\n').filter(Boolean).join(' | ')), ...Object.fromEntries(parts) };
    };
    const left = (amount: string, day: string, what = 'everything that has no budget', days = 4) => `Left over | ${amount} | ≈ ${day}/day ${days} days left | For ${what}.`;
    assert.deepEqual(await page(), { sums: [] });   // nothing is known yet
    await write('income', '1.000.000');
    assert.deepEqual(await page(), { sums: ['Your money | Rp 1.000.000 | Cash | Rp 1.000.000', 'Still to pay | Rp 0 | Nothing yet. Budgets and debts you plan are taken off here.', left('Rp 1.000.000', 'Rp 250 rb')] });

    // Three parts, one below the other: something left, at the limit, over it
    for (const [what, amount] of [['Food & drinks', '300.000'], ['Shopping', '200.000'], ['Transport', '100.000']]) assert.ok((await limit(what, amount)).done);
    await write('expense', '300.000,01', 'Food & drinks'); await write('expense', '200.000', 'Shopping'); await write('expense', '40.000,50', 'Transport');
    const parts: Record<string, string[]> = { left: ['Transport: On track'], limit: ['Shopping: Limit reached'], over: ['Food &amp; drinks: Over'] };
    const used = (spent: string, of = 'Rp 600.000') => `Budgets: ${spent} of ${of} used`;
    assert.deepEqual(await page(), { ...parts, sums: ['Your money | Rp 459.999,49 | Cash | Rp 459.999,49', 'Still to pay | Rp 59.999,50 | Transport | Rp 59.999,50 | ' + used('Rp 540.000,51'), left('Rp 399.999,99', 'Rp 100 rb')] });
    // Written down for later: that money is still in the account but it is promised, and a salary to come is money as well
    await write('expense', '50.000', 'Transport', '2026-12-29'); await write('income', '500.000', '', '2026-12-30');
    parts.left = ['Transport: Careful'];
    const money = 'Your money | Rp 959.999,49 | Cash | Rp 459.999,49 | Salary 30 Dec | Rp 500.000';
    assert.deepEqual(await page(), { ...parts, sums: [money, 'Still to pay | Rp 59.999,50 | Transport | Rp 9.999,50 | Written down 29 Dec | Rp 50.000 | ' + used('Rp 590.000,51'), left('Rp 899.999,99', 'Rp 225 rb')] });
    // What was spent without a budget is there too, and an investment isn't there to be spent
    await write('expense', '9.000', 'Health'); await write('expense', '999,49', 'Health');
    assert.ok((await wati.save('/accounts', { action: 'save', name: 'Gold', type: 'investment', currency: 'IDR', initial_balance: '5.000.000', color: 'pink' })).done);
    parts.bare = ['Health'];
    const have = 'Your money | Rp 950.000 | Cash | Rp 450.000 | Salary 30 Dec | Rp 500.000', health = 'Health and everything else without a budget';
    assert.deepEqual(await page(), { ...parts, sums: [have, 'Still to pay | Rp 59.999,50 | Transport | Rp 9.999,50 | Written down 29 Dec | Rp 50.000 | ' + used('Rp 590.000,51'), left('Rp 890.000,50', 'Rp 222,5 rb', health)] });
    assert.deepEqual(Object.keys(await page()), ['sums', 'left', 'bare', 'limit', 'over']);   // from the top down

    // A debt that is due this month is still to pay, all of it. With a plan it is as much as is planned; one that isn't due needs a plan.
    for (const [person, amount, due] of [['Tini', '100.000', '2026-12-31'], ['Tono', '25.000', '2027-01-10']]) {
        assert.ok((await wati.save('/debts', { action: 'save', type: 'debt', person_name: person, amount, description: '', date: TODAY, due_date: due, account_id: '' })).done);
    }
    const pays = (total: string, debts: string) => `Still to pay | ${total} | Transport | Rp 9.999,50 | ${debts} | Written down 29 Dec | Rp 50.000 | ` + used('Rp 590.000,51');
    assert.equal((await page()).sums[1], pays('Rp 159.999,50', 'Tini 31 Dec | Rp 100.000'));
    assert.deepEqual(await limit('Tini', '100.001'), { wrong: 'Only Rp 100.000 is left. Enter that amount or less.' });
    assert.deepEqual(await limit('Tini', '60.000'), { done: 'Plan for Tini set to Rp 60.000.' });
    assert.ok((await limit('Tono', '5.000')).done); assert.ok((await limit('Tono', '10.000')).done);   // the second one changes the first
    parts.left.splice(1, 0, 'Tini: Debt', 'Tono: Debt');
    assert.deepEqual(await page(), { ...parts, sums: [have, pays('Rp 129.999,50', 'Tini 31 Dec | Rp 60.000 | Tono | Rp 10.000'), left('Rp 820.000,50', 'Rp 205 rb', health)] });
    // Paid as planned: it stands with what is used up, and the rest of the debt is for another month
    const pay = async (person: string, amount: string) => assert.ok((await wati.save('/debt?id=' + await idOf('debts', person), { action: 'entry', kind: 'payment', amount, account_id: purse, date: TODAY, note: '' })).done);
    await pay('Tini', '60.000');
    parts.left.splice(1, 1); parts.limit.push('Tini: Paid');
    const paid = have.replace('950.000', '890.000').replace('450.000', '390.000');
    assert.deepEqual(await page(), { ...parts, sums: [paid, pays('Rp 69.999,50', 'Tono | Rp 10.000'), left('Rp 820.000,50', 'Rp 205 rb', health)] });

    // A month to come: first what the months before it still need, and no debt counts twice. A month that is over isn't planned any more.
    const january = ['December | Rp 19.999,50', 'Tini 31 Dec | Rp 40.000 | Tono 10 Jan | Rp 15.000', 'Written down 29 Dec | Rp 50.000'];
    assert.deepEqual(await page('2027-01'), { sums: [paid, `Still to pay | Rp 124.999,50 | ${january.join(' | ')}`, left('Rp 765.000,50', 'Rp 21,9 rb', undefined, 35)] });
    assert.deepEqual(await page('2026-11'), { sums: [] });
    assert.deepEqual(await wati.save('/budgets?month=2027-01', { action: 'copy' }), { done: 'Copied 5 budgets from December.' });
    assert.deepEqual(await wati.save('/budgets?month=2027-01', { action: 'copy' }), { done: 'Nothing new to copy from December.' });
    january[1] = 'Food &amp; drinks | Rp 300.000 | Shopping | Rp 200.000 | Transport | Rp 100.000 | Tini 31 Dec | Rp 40.000 | Tono 10 Jan | Rp 10.000';
    assert.deepEqual(await page('2027-01'), {
        left: ['Food &amp; drinks: On track', 'Shopping: On track', 'Transport: On track', 'Tini: Debt', 'Tono: Debt'],
        sums: [paid, `Still to pay | Rp 719.999,50 | ${january.join(' | ').replace('&amp;', '&')} | ` + used('Rp 0'), left('Rp 170.000,50', 'Rp 4,9 rb', undefined, 35)],
    });

    // Moving money between two accounts changes nothing, and what goes into an investment is not there any more
    assert.ok((await wati.save('/accounts', { action: 'save', name: 'Purse', type: 'cash', currency: 'IDR', initial_balance: '0', color: 'pink' })).done);
    const move = async (to: string, more = {}) => wati.save('/transactions', entry('transfer', '100.000', { account_id: purse, to_account_id: await idOf('accounts', to), date: '2026-12-31', description: '', ...more })), was = await page();
    assert.ok((await move('Purse')).done);
    assert.deepEqual(await page(), was);
    assert.ok((await move('Gold')).done);
    assert.match((await page()).sums[1], /^Still to pay \| Rp 169.999,50 \| .* \| Written down 29 Dec \| Rp 50.000 \| Transfer 31 Dec \| Rp 100.000 \| Budgets/);
    for (const account of ['Purse', 'Gold']) assert.ok((await wati.save('/transactions', { action: 'delete', transfer_id: await scalar('SELECT id FROM transfers WHERE to_account_id = ?', [await idOf('accounts', account)]) })).done);

    // A plan can become a budget and the other way round, and goes without its debt
    const plan = async (): Promise<string> => 'd' + await scalar("SELECT MAX(b.id) FROM debt_budgets b JOIN debts d ON d.id = b.debt_id WHERE d.person_name = 'Tono' AND b.month = 12");
    assert.deepEqual(await limit('Tini', '30.000', { id: await plan() }), { wrong: 'Tini already has a budget this month.' });
    assert.deepEqual(await limit('Education', '30.000', { id: await plan() }), { done: 'Education budget set to Rp 30.000.' });
    assert.deepEqual((await page()).left, ['Education: On track', 'Transport: Careful']);
    assert.deepEqual(await limit('Tono', '10.000', { id: await scalar("SELECT b.id FROM budgets b JOIN categories c ON c.id = b.category_id WHERE c.name = 'Education' AND b.user_id = ?", [uid]) }), { done: 'Plan for Tono set to Rp 10.000.' });
    assert.deepEqual(await page(), { ...parts, sums: [paid, pays('Rp 69.999,50', 'Tono | Rp 10.000'), left('Rp 820.000,50', 'Rp 205 rb', health)] });
    assert.deepEqual(await wati.save('/budgets?month=2026-12', { action: 'delete', id: await plan() }), { done: 'Plan removed. The debt itself stays.' });
    assert.equal(await scalar("SELECT COUNT(*) FROM debts WHERE person_name = 'Tono' AND user_id = ?", [uid]), 1);

    // What is left over is for what money goes to most often. "Other expense" says nothing about that.
    for (const amount of ['1', '2', '3']) await write('expense', amount, 'Other expense');
    const last = await page();
    assert.deepEqual([last.bare, last.sums[2].split(' | ').at(-1)], [['Health', 'Other expense'], `For ${health}.`]);

    // More is promised than there is
    assert.ok((await limit('Bills & utilities', '900.000')).done);
    assert.match((await page()).sums[2], /^Short by \| Rp 70.005,50 \| You still have to pay more than you have.$/);
    // Starting anew takes the plans along
    await (await import('../src/server/entries.ts')).clearUserData(uid);
    assert.equal(await scalar('SELECT COUNT(*) FROM debt_budgets WHERE user_id = ?', [uid]), 0);
});

test('a database of an earlier version gets the column that is new, and keeps what is in it', async () => {
    const { makeReady } = await import('../src/server/start.ts'), { q } = await import('../src/server/db.ts'), had = await count('debt_entries');
    const column = (): Promise<number> => scalar("SELECT COUNT(*) FROM information_schema.columns WHERE table_name = 'debt_entries' AND column_name = 'for_month'");
    await q('ALTER TABLE debt_entries DROP COLUMN IF EXISTS for_month');
    await makeReady();
    assert.ok(had > 0);
    assert.deepEqual([await column(), await count('debt_entries')], [1, had]);
});

test('a payment from the card of a debt on Budgets counts for the month of that card, whatever its day', async () => {
    const yuni = await signUp(site, 'yuni'), purse = await idOf('accounts', 'Cash');
    assert.ok((await yuni.save('/transactions', entry('income', '900.000', { account_id: purse, date: '2026-11-20' }))).done);
    assert.ok((await yuni.save('/debts', { action: 'save', type: 'debt', person_name: 'Yoga', amount: '500.000', description: '', date: '2026-11-20', due_date: '', account_id: '' })).done);
    const debt = await idOf('debts', 'Yoga'), plan = async (month: string, amount: string): Promise<string> => {
        assert.ok((await yuni.save('/budgets?month=' + month, { action: 'save', id: '', category_id: 'd' + debt, amount })).done);
        return 'd' + await scalar('SELECT MAX(id) FROM debt_budgets');
    };
    /** The card of a month: its part, what its badge says, and what is paid of the plan. */
    const card = async (month: string): Promise<string> => {
        const { text } = await yuni.open('/budgets?month=' + month), [, part, its] = [...text.matchAll(/data-key="part-(\w+)"([\s\S]*?)<\/section>/g)].find(([, , its]) => its.includes('Yoga'))!;
        const words = wordsOf(`<main>${its}</main>`).split('\n');
        return [part, words.find((w) => /^(Debt|Paid)$/.test(w)), words.find((w) => / of Rp/.test(w)) ?? words.filter((w) => /Rp/.test(w)).slice(0, 2).join(' ')].join(' | ');
    };
    const pay = (month: string, id: string, amount: string, date = TODAY) => yuni.save('/budgets?month=' + month, { action: 'pay', id, amount, account_id: purse, date, note: 'First part' });
    const december = await plan('2026-12', '200.000'), january = await plan('2027-01', '100.000');
    assert.deepEqual([await card('2026-12'), await card('2027-01')], ['left | Debt | Rp 0 of Rp 200.000', 'left | Debt | Rp 0 of Rp 100.000']);

    // Paid on the last day of November, for December
    assert.deepEqual(await pay('2026-12', december, '200.000', '2026-11-30'), { done: 'Rp 200.000 paid to Yoga.' });
    assert.deepEqual([await card('2026-12'), await card('2027-01')], ['limit | Paid | Rp 200.000 of Rp 200.000', 'left | Debt | Rp 0 of Rp 100.000']);
    // The part for January, paid in December already: it counts there, and not in December a second time
    assert.deepEqual(await pay('2027-01', january, '60.000'), { done: 'Rp 60.000 paid to Yoga.' });
    assert.deepEqual([await card('2026-12'), await card('2027-01')], ['limit | Paid | Rp 200.000 of Rp 200.000', 'left | Debt | Rp 60.000 of Rp 100.000']);
    // The record itself says what these two were for. One that is paid in its own month needs no word about it, and on the debt's page a payment counts by its day.
    assert.deepEqual(await pay('2026-12', december, '10.000'), { done: 'Rp 10.000 paid to Yoga.' });
    assert.ok((await yuni.save('/debt?id=' + debt, { action: 'entry', kind: 'payment', amount: '30.000', account_id: purse, date: TODAY, note: '' })).done);
    assert.equal(await card('2026-12'), 'limit | Paid | Rp 240.000 of Rp 200.000');
    const history = wordsOf((await yuni.open('/debt?id=' + debt)).text);
    assert.deepEqual([...new Set(history.match(/for \w+ 2\d{3}/g))], ['for January 2027', 'for December 2026']);

    // More than there is to pay back, and a plan that isn't there
    assert.deepEqual(await pay('2027-01', january, '200.000,01'), { wrong: 'Only Rp 200.000 is left. Enter that amount or less.' });
    assert.deepEqual(await pay('2026-12', january, '1.000'), { wrong: 'That budget no longer exists.' });
    assert.deepEqual(await pay('2027-01', january, '200.000'), { done: 'All settled! 🎉' });
    assert.equal(await balance(yuni, 'Cash'), 'Rp 400.000');
});

const categoryOf = (who: string, name: string): Promise<number> => scalar('SELECT c.id FROM categories c JOIN users u ON u.id = c.user_id WHERE u.email = ? AND c.name = ?', [who + '@example.com', name]);
test('a category goes, and its transactions go to another one of its type, or stay without one', async () => {
    const tuti = await signUp(site, 'tuti'), of = (name: string) => categoryOf('tuti', name), gone = (name: string, move_to: number | string) => of(name).then((id) => tuti.save('/settings', { action: 'delete_category', tab: 'categories', id, move_to }));
    assert.ok((await tuti.save('/accounts', { action: 'save', name: 'BNI', type: 'bank', currency: 'IDR', initial_balance: '500.000', color: 'blue' })).done);
    const account_id: number = await scalar("SELECT MAX(id) FROM accounts WHERE name = 'BNI'"), food = await of('Food & drinks');
    for (const [name, amount] of [['Entertainment', '20.000'], ['Entertainment', '15.000'], ['Food & drinks', '5.000'], ['Shopping', '9.000']]) assert.ok((await tuti.save('/transactions', entry('expense', amount, { account_id, category_id: await of(name) }))).done);
    assert.ok((await tuti.save('/budgets', { action: 'save', id: '', category_id: await of('Entertainment'), amount: '50.000' })).done);
    for (const wrong of [await of('Entertainment'), await of('Salary'), 999999]) assert.equal((await gone('Entertainment', wrong)).wrong, 'Choose another category.');
    assert.equal((await gone('Entertainment', food)).done, 'Category deleted. 2 transactions are now in Food & drinks.');
    assert.equal(Number(await scalar('SELECT SUM(amount) FROM transactions WHERE category_id = ?', [food])), 40000);
    assert.equal((await gone('Shopping', '')).done, 'Category deleted. 1 transaction is now uncategorized.');
    assert.deepEqual([await of('Entertainment') ?? null, await of('Shopping') ?? null, await scalar('SELECT COUNT(*) FROM budgets WHERE user_id = (SELECT user_id FROM accounts WHERE id = ?)', [account_id])], [null, null, 0]);
});

test("nobody gets at somebody else's notes", async () => {
    const other = await signUp(site, 'budi'), mine = (await row("SELECT id, amount FROM transactions WHERE description = 'Sent twice'"))!;
    const goal = await idOf('savings_goals', 'Laptop'), debt = await idOf('debts', 'Budi'), bca = await idOf('accounts', 'BCA'), things = ['accounts', 'transactions', 'transfers', 'savings_entries', 'debt_entries', 'debt_budgets'];
    assert.ok((await me.save('/debts', { action: 'save', type: 'debt', person_name: 'Sari', amount: '50.000', description: '', date: TODAY, due_date: '', account_id: '' })).done);
    const open = await idOf('debts', 'Sari');
    assert.ok((await me.save('/budgets', { action: 'save', id: '', category_id: 'd' + open, amount: '20.000' })).done);
    const plan: number = await scalar('SELECT MAX(id) FROM debt_budgets');
    const before = await Promise.all(things.map(count));
    for (const [path, form] of [
        ['/transactions', { ...entry('income', '1'), id: mine.id }], ['/transactions', { action: 'delete', id: mine.id }], ['/transactions', entry('income', '1', { account_id: bca })],
        ['/accounts', { action: 'delete', id: bca }], ['/accounts', { action: 'adjust', id: bca, actual: '0', date: TODAY }],
        ['/savings', { action: 'delete', id: goal }], ['/savings', { action: 'entry', id: goal, type: 'withdraw', amount: '1', account_id: '', date: TODAY }],
        ['/debt?id=' + debt, { action: 'delete' }], ['/budgets', { action: 'save', id: '', category_id: 'd' + open, amount: '1' }], ['/budgets', { action: 'delete', id: 'd' + plan }],
        ['/budgets', { action: 'pay', id: 'd' + plan, month: TODAY.slice(0, 7), amount: '1', account_id: '', date: TODAY, note: '' }],
        ['/settings', { action: 'delete_category', tab: 'categories', id: await categoryOf('budi', 'Shopping'), move_to: await categoryOf('rina', 'Shopping') }],
    ] as [string, Record<string, string | number>][]) {
        const { wrong } = await other.save(path, form);
        assert.ok(wrong, `${path} ${JSON.stringify(form)} was refused`);
    }
    assert.deepEqual(await Promise.all(things.map(count)), before);
    assert.equal(await scalar('SELECT amount FROM transactions WHERE id = ?', [mine.id]), mine.amount);
    for (const page of ['/account?id=' + bca, '/debt?id=' + debt]) assert.equal((await other.open(page)).status, 302);
    assert.doesNotMatch((await other.open('/transactions')).text, /Sent twice/);
});
