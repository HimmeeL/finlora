/**
 * Makes the files the browser, the Windows app and the finished server run from the TypeScript in src/. They are made
 * whenever they are needed and not kept in the repository.
 *
 *   npm run build     checks the types, then makes everything
 *   npm start         makes everything, and starts Finlora with the database in .env
 *   npm run demo      makes everything, and starts Finlora with a database in memory (demo.ts)
 */
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { build, type BuildOptions } from 'esbuild';

process.chdir(path.join(import.meta.dirname, '../..'));

const made = (from: string, to: string, more: BuildOptions): BuildOptions => ({
    entryPoints: [from], outfile: to, bundle: true, charset: 'utf8', legalComments: 'none', logLevel: 'warning',
    banner: { js: `/* Made from ${from} by src/tools/build.ts */` }, ...more,
});
// For the browsers of the last few years, as small as it gets
const browser: BuildOptions = { minify: true, format: 'iife', target: 'es2022' };

const all = (): BuildOptions[] => [
    // The pages: each script by itself
    ...readdirSync('src/page').filter((f) => f.endsWith('.ts') && !f.endsWith('.d.ts'))
        .map((f) => made('src/page/' + f, 'assets/js/' + f.replace(/\.ts$/, '.js'), browser)),
    made('src/sw/sw.ts', 'sw.js', browser),
    // The Windows app (it runs in Electron's Node)
    made('src/desktop/main.ts', 'desktop/main.js', { platform: 'node', format: 'cjs', target: 'node24', external: ['electron'] }),
    // The server in one file, with the one package it needs: it starts faster than from its 80 files
    made('src/server/main.ts', 'dist/server.mjs', {
        platform: 'node', format: 'esm', target: 'node24', external: ['pg-native', 'pg-cloudflare'],   // (never used here)
        banner: { js: "/* Made from src/server/ by src/tools/build.ts */\nimport { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);" },
    }),
];
export const make = async (): Promise<void> => { await Promise.all(all().map((one) => build(one))); };

if (import.meta.main) await make();
