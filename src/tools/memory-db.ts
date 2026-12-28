/**
 * A PostgreSQL in memory, for "npm run demo" and the tests: nothing to install, and gone when the program ends. It is the real
 * one (PGlite: PostgreSQL made to run inside Node), and Finlora reaches it like the one at Supabase, over a connection and in
 * PostgreSQL's own language. This file only carries the messages back and forth: PGlite serves one visitor at a time, so
 * whoever is in a transaction has it alone until the end of it.
 */
import net from 'node:net';
import { PGlite } from '@electric-sql/pglite';

export interface MemoryDb {
    /** What Finlora's settings (config.ts) have to say to use it. */
    settings: Record<string, string>;
    stop(): Promise<void>;
}

const text = (words: string): Buffer => Buffer.from(words + '\0');
const number = (n: number): Buffer => { const bytes = Buffer.alloc(4); bytes.writeInt32BE(n); return bytes; };
const message = (kind: string, ...body: Buffer[]): Buffer => Buffer.concat([Buffer.from(kind), number(4 + body.reduce((sum, b) => sum + b.length, 0)), ...body]);

// "Come in" (no password: it listens on this computer only), a few facts, and "your turn"
const WELCOME = Buffer.concat([
    message('R', number(0)),
    ...Object.entries({ server_version: '17', server_encoding: 'UTF8', client_encoding: 'UTF8', DateStyle: 'ISO, MDY', integer_datetimes: 'on', standard_conforming_strings: 'on' })
        .map(([name, value]) => message('S', text(name), text(value))),
    message('Z', Buffer.from('I')),
]);
const [ASKS_FOR_TLS, ASKS_FOR_GSS] = [80877103, 80877104];

/** What an answer ends with: I (nothing open), T (in a transaction) or E (in one that failed), and if there was an error. */
function outcome(answer: Buffer): { state: string; failed: boolean } {
    let state = '', failed = false;
    for (let i = 0; i < answer.length; i += 1 + answer.readInt32BE(i + 1)) {
        const kind = String.fromCharCode(answer[i]);
        if (kind === 'Z') state = String.fromCharCode(answer[i + 5]);
        if (kind === 'E') failed = true;
    }
    return { state, failed };
}

export async function memoryDb(): Promise<MemoryDb> {
    const db = await PGlite.create();
    await db.exec('CREATE ROLE anon; CREATE ROLE authenticated');   // Supabase has these two, and tables.sql locks them out

    let last: Promise<void> = Promise.resolve();
    /** Waits for its turn. Gives back what ends it. */
    const takeTurn = async (): Promise<() => void> => {
        const before = last;
        let done = (): void => {};
        last = new Promise((ok) => { done = ok; });
        await before;
        return done;
    };

    const server = net.createServer((line) => {
        let rest: Buffer = Buffer.alloc(0), welcome = false, group: Buffer[] = [], endTurn: (() => void) | null = null, work: Promise<void> = Promise.resolve();

        /** Messages that belong together, until the visitor wants to hear how it went. After an error the rest of them is skipped. */
        const answer = async (messages: Buffer[]): Promise<void> => {
            endTurn ??= await takeTurn();
            const answers: Buffer[] = [];
            let open = 'I', skip = false;
            for (const m of messages) {
                const kind = String.fromCharCode(m[0]);
                if (skip && kind !== 'S') continue;
                const its = Buffer.from(await db.execProtocolRaw(m)), { state, failed } = outcome(its);
                answers.push(its);
                open = state || open;
                skip ||= failed && kind !== 'Q';
            }
            if (open === 'I') { endTurn(); endTurn = null; }
            line.write(Buffer.concat(answers));
        };

        line.setNoDelay(true);
        line.on('error', () => {});
        line.on('close', () => { work = work.then(async () => { if (endTurn) { await db.exec('ROLLBACK'); endTurn(); } }); });
        line.on('data', (more) => {
            rest = Buffer.concat([rest, more as Buffer]);
            while (rest.length >= 8 || (welcome && rest.length >= 5)) {
                // Every message: its kind (one letter; the first one has none), its length, and the rest
                const length = welcome ? 1 + rest.readInt32BE(1) : rest.readInt32BE(0);
                if (rest.length < length) return;
                const m = Buffer.from(rest.subarray(0, length)), kind = welcome ? String.fromCharCode(m[0]) : '';
                rest = rest.subarray(length);
                if (!welcome) {
                    if ([ASKS_FOR_TLS, ASKS_FOR_GSS].includes(m.readInt32BE(4))) { line.write('N'); continue; }   // no
                    welcome = true;
                    line.write(WELCOME);
                    continue;
                }
                if (kind === 'X') { line.end(); return; }
                group.push(m);
                if (kind === 'S' || kind === 'Q') {
                    const messages = group;
                    group = [];
                    work = work.then(() => answer(messages)).catch((e) => { console.error('Database in memory:', e); line.destroy(); });
                }
            }
        });
    });
    await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));

    return {
        settings: { DB_HOST: '127.0.0.1', DB_PORT: String((server.address() as net.AddressInfo).port), DB_NAME: 'postgres', DB_USER: 'postgres', DB_PASSWORD: 'none', DB_SSLMODE: 'disable' },
        stop: async () => { server.close(); await db.close(); },
    };
}
