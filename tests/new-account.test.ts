/**
 * A new account: Finlora says nothing about somebody's money before there is something to go by, and counts only the days
 * since they began to write things down.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { signUp, startSite, wordsOf } from './site.ts';

const TODAY = '2026-12-20', A_WEEK_OF_NOTES = '2026-12-14';
Date.now = () => Date.parse(TODAY + 'T10:00:00+07:00');

const site = await startSite(), { scalar } = await import('../src/server/db.ts');
const me = await signUp(site, 'dewi'), account_id: number = await scalar("SELECT id FROM accounts WHERE name = 'Cash'");
const reads = async (path: string): Promise<string> => '\n' + wordsOf((await me.open(path)).text);
const write = (kind: string, amount: string, date = TODAY) => me.save('/transactions', { action: 'save', kind, amount, date, account_id, description: 'A test' });

test('a new account has no score, no points and no advice', async () => {
    const health = await reads('/money-health'), dashboard = await reads('/dashboard');
    assert.match(health, /\nNo score yet\n/);
    assert.match(health, /\nA week of notes 0 of 7 days\n/);
    assert.equal(health.match(/\nNot counted yet\n/g)?.length, 4);
    assert.doesNotMatch(health, /\/(20|25|30)\n|months of spending covered|Recommended/);
    assert.match(dashboard, /\nMoney health No score yet\n/);
    assert.match(dashboard, /\nNo estimate yet\n/);
    assert.match(dashboard, /\nNo patterns yet\n/);
    assert.doesNotMatch(dashboard + await reads('/reports'), /\(chart\)|no-spend days/);
});

test('one day with income and spending is not enough for a score either', async () => {
    assert.match(await reads('/transactions'), /No transactions this month/);
    assert.deepEqual([await write('income', '700.000'), await write('expense', '70.000')], [{ done: 'Income of Rp 700.000 saved.' }, { done: 'Expense of Rp 70.000 saved.' }]);
    const health = await reads('/money-health');
    assert.match(health, /\nNo score yet\n/);
    assert.match(health, /\nA week of notes 1 of 7 days\n/);
    assert.equal(health.match(/\nKnown after a week of notes\n/g)?.length, 2);
    assert.match(await reads('/reports'), /\nAverage per day\nRp 70\.000 2 transactions\n[^]*\n0 no-spend days so far\n/);
});

test('after a week there is one, and only the days since the first note count', async () => {
    assert.deepEqual(await write('income', '100.000', A_WEEK_OF_NOTES), { done: 'Income of Rp 100.000 saved.' });
    const health = await reads('/money-health');
    assert.match(health, /\n100\nExcellent\n/);
    assert.match(health, /So far it rests on 7 days of notes, so it can still change a lot\./);
    assert.match(health, /\nSaving rate\n91% of income kept since 14 Dec 2026\n30 \/30\n/);
    assert.match(health, /\nNo budgets this month\nNot counted yet\n/);   // without budgets the others make the score
    assert.match(await reads('/reports'), /\nAverage per day\nRp 10\.000 3 transactions\n[^]*\n6 no-spend days so far\n/);
});
