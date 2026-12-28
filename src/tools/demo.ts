/**
 * Finlora on this computer, with a database in memory and the demo account in it: nothing has to be set up, nothing leaves this
 * computer, and everything written there is gone when it stops. After a change in src/ or assets/ just reload the page.
 *
 *   npm run demo
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { watch } from 'node:fs';
import { make } from './build.ts';
import { memoryDb } from './memory-db.ts';

const { settings } = await memoryDb();
// This database and nothing else, even when .env names a real one, a Gmail account or a Google client
Object.assign(process.env, settings, { MAIL_SCRIPT_URL: '', GOOGLE_CLIENT_ID: '', HYPERLIQUID_OWNER_ID: '', APP_URL: '', TRUST_PROXY: '' });

const { closeDb } = await import('../server/db.ts');   // (these read the settings above)
const { makeReady } = await import('../server/start.ts');
const { DEMO, makeDemoAccount } = await import('./demo-account.ts');
await makeReady();
await makeDemoAccount();
await closeDb();

let server: ChildProcess | undefined, soon: NodeJS.Timeout;
async function start(): Promise<void> {
    try { await make(); } catch { return; }   // (esbuild has said what is wrong)
    server?.kill();
    server = spawn(process.execPath, ['src/server/main.ts'], { stdio: 'inherit' });
}
for (const folder of ['src', 'assets/css', 'assets/images']) watch(folder, { recursive: true }, () => { clearTimeout(soon); soon = setTimeout(start, 150); });
console.log(`Sign in as  ${DEMO.login}  with the password  ${DEMO.password}`);
await start();
