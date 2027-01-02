/**
 * Every page, as somebody reads it: the words and numbers of the demo account on one and the same morning, in both languages,
 * are the ones in tests/pages/. So a change in the money maths, a text or a translation shows up as a difference there.
 *
 *   npm run accept     the new words and numbers are right: writes them down (git diff shows what is different)
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import { Visitor, startSite, wordsOf } from './site.ts';

Date.now = () => Date.parse('2026-12-28T10:00:00+07:00');   // for Finlora and its database (before either of them starts)
const site = await startSite();
const { DEMO, makeDemoAccount } = await import('../src/tools/demo-account.ts');
await makeDemoAccount();

const EVERYBODY = ['/', '/login', '/signup', '/forgot-password', '/privacy', '/terms'];
const DEMO_PAGES = ['/dashboard', '/transactions', '/transactions?month=2026-11&type=expense&q=kopi', '/accounts', '/account?id=2', '/budgets', '/savings', '/debts', '/debts?tab=receivable', '/debt?id=1',
    '/reports', '/reports?view=year', '/money-health', ...['profile', 'categories', 'security', 'app', 'ai'].map((tab) => '/settings?tab=' + tab)];

const guest = new Visitor(site), demo = new Visitor(site);
await demo.signIn(DEMO.login, DEMO.password);

for (const lang of ['en', 'id']) {
    test(`every page in ${lang === 'en' ? 'English' : 'Indonesian'}`, async (t) => {
        for (const [who, pages] of [[guest, EVERYBODY], [demo, DEMO_PAGES]] as const) {
            await who.open('/?lang=' + lang);
            for (const page of pages) await t.test(page, async (t: TestContext) => {
                const { status, text } = await who.open(page);
                assert.equal(status, 200);
                assert.doesNotMatch(text, /<(?!iframe|abbr)[a-z][^>]*\stitle="/, 'the browser would show its own box: use data-tip');
                const file = page.slice(1).replace(/[^\w-]+/g, '-') || 'front-page';
                const words = wordsOf(text).replaceAll(site, 'https://finlora.example').replace(/^Versi(on)? \d.*\n.*\n/m, '').replace(/(versi(?:on)?) \d[\d.]*\d/g, '$1 (this one)');   // (every release has another version and commit)
                t.assert.fileSnapshot(words, `tests/pages/${lang}/${file}.txt`, { serializers: [(it) => it] });
            });
        }
    });
}

test('the window on the front page shows nothing that is gone from the app', () => {   // assets/show/ is recorded from it: README.md, "The landing page"
    const read = (folder: string, kind: string): string[] => (readdirSync(folder, { recursive: true }) as string[]).filter((file) => file.endsWith(kind)).map((file) => readFileSync(`${folder}/${file}`, 'utf8'));
    const app = [...read('src', '.ts'), ...read('assets/css', '.css')].join('\n'), recordings = read('assets/show', '.js');
    assert.equal(recordings.length, 4);
    for (const recording of recordings) {
        const looks = new Set([...recording.matchAll(/class=\\"([^"\\]*)/g)].flatMap(([, names]) => names.split(/\s+/)).filter((name) => name && !name.startsWith('ti-')));
        assert.ok(looks.size > 200);
        assert.deepEqual([...looks].filter((name) => !app.includes(name.replace(/--.*/, '--'))), [], 'record it again');
    }
});
