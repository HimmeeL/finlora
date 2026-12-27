// Makes the files the browser, the Windows app and the server run from the TypeScript in this folder.
//   npm run build     check the types, then make everything once
//   npm run watch     make a file again whenever its source changes (without the check)
// The results are part of the repo, so the website runs from a plain checkout, without Node. Never edit them by hand.
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build, context } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
process.chdir(root);

const say = (from) => `/* Made from ${from}: change that file, then "npm run build". */`;
const page = readdirSync('src/page').filter((f) => f.endsWith('.ts') && !f.endsWith('.d.ts'));

const jobs = [
    // The pages: each script by itself, as small as it gets, for the browsers of the last few years.
    ...page.map((f) => ({
        entryPoints: ['src/page/' + f], outfile: 'assets/js/' + f.replace(/\.ts$/, '.js'),
        bundle: true, minify: true, format: 'iife', target: 'es2022', charset: 'utf8', legalComments: 'none', banner: { js: say('src/page/' + f) },
    })),
    {
        entryPoints: ['src/sw/sw.ts'], outfile: 'sw.js',
        bundle: true, minify: true, format: 'iife', target: 'es2022', charset: 'utf8', legalComments: 'none', banner: { js: say('src/sw/sw.ts') },
    },
    // The Windows app runs in Electron (its Node), the live line in the server's Node. Both stay readable.
    {
        entryPoints: ['src/desktop/main.ts'], outfile: 'desktop/main.js',
        bundle: true, platform: 'node', format: 'cjs', target: 'node24', charset: 'utf8', external: ['electron'], banner: { js: say('src/desktop/main.ts') },
    },
    {
        entryPoints: ['src/server/live.mts'], outfile: 'docker/live.mjs',
        bundle: true, platform: 'node', format: 'esm', target: 'node22', charset: 'utf8', banner: { js: say('src/server/live.mts') },
    },
];

if (process.argv.includes('--watch')) {
    for (const job of jobs) await (await context({ ...job, logLevel: 'info' })).watch();
} else {
    await Promise.all(jobs.map((job) => build({ ...job, logLevel: 'warning' })));
    console.log(jobs.map((job) => job.outfile).join('\n'));
}
