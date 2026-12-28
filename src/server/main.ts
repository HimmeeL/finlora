/**
 * Starts Finlora:  npm start   (or: node src/server/main.ts)
 */
import type { AddressInfo } from 'node:net';
import { config } from './config.ts';
import { closeDb } from './db.ts';
import { endLines } from './live.ts';
import { makeReady } from './start.ts';
import { server } from './web.ts';

server.listen(config.port, config.host || undefined, () => {
    const { port } = server.address() as AddressInfo;
    console.log(`Finlora is ready: ${config.trustProxy ? 'port ' + port : 'http://127.0.0.1:' + port}`);
});
makeReady().catch((e) => console.error(e));

// A new version is coming, or the server goes to sleep: it finishes what it is doing and takes nothing new.
for (const word of ['SIGTERM', 'SIGINT'] as const) process.once(word, () => {
    server.close(async () => { await closeDb().catch(() => {}); process.exit(0); });
    server.closeIdleConnections();
    endLines();
    setTimeout(() => process.exit(0), 10_000).unref();
});
