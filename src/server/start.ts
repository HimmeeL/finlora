/**
 * Makes the database ready for Finlora, at every start. As a rule there is nothing left to do.
 *
 *  1. The database has to know Finlora's password. Render makes it up (render.yaml: generateValue), so nobody ever sees it or
 *     copies it. While the database doesn't know it, the log shows what its administrator has to run there. That holds only what
 *     a database keeps to check a password (SCRAM), not the password, and it can't be worked out from that.
 *  2. A table or a column that isn't there yet is made: database/tables.sql. That file never changes or deletes anything.
 */
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { config, ROOT } from './config.ts';
import { DbUnavailable, q, scalar, transaction } from './db.ts';

const say = (text: string): void => console.error('Finlora: ' + text);

/** What PostgreSQL keeps of a password (RFC 5802): enough to check it, not enough to sign in with. */
function passwordCheck(password: string): string {
    const salt = randomBytes(16), rounds = 4096;
    const salted = pbkdf2Sync(password, salt, rounds, 32, 'sha256');
    const sign = (text: string) => createHmac('sha256', salted).update(text).digest();
    return `SCRAM-SHA-256$${rounds}:${salt.toString('base64')}$${createHash('sha256').update(sign('Client Key')).digest('base64')}:${sign('Server Key').toString('base64')}`;
}

/** Waits until the database lets Finlora in, and says in the log what is missing. */
async function reach(): Promise<boolean> {
    const { host, user, password } = config.db;
    if (!host || !user || !password) {
        say('no database is set up: DB_HOST, DB_USER and DB_PASSWORD are missing.');
        return false;
    }
    let told = false;
    for (let attempt = 1; attempt <= 60; attempt++) {
        try {
            await scalar('SELECT 1');
            return true;
        } catch (e) {
            if (!(e instanceof DbUnavailable)) throw e;
            const why = e.message.replace(/\s+/g, ' ').trim();
            if (!told && /password|user not found|role .* does not exist/i.test(why)) {
                const role = user.split('.')[0].replace(/\W/g, '');   // the pooler wants finlora.<project>, the database only finlora
                say("the database doesn't know Finlora yet. Whoever looks after it runs this there (it holds no password):\n"
                    + `CREATE ROLE ${role} LOGIN PASSWORD '${passwordCheck(password)}'; GRANT USAGE, CREATE ON SCHEMA public TO ${role};\n`
                    + `(If ${role} is there already, only the first line, with ALTER instead of CREATE.)`);
            } else if (!told) {
                say("the database doesn't answer: " + why);
            }
            told = true;
        }
        await new Promise((done) => setTimeout(done, 30_000).unref());   // Supabase shuts out an address for two minutes after 10 wrong passwords
    }
    say('the database still lets nobody in. Restart Finlora to try again.');
    return false;
}

export async function makeReady(): Promise<void> {
    if (!await reach()) return;
    const file = readFileSync(path.join(ROOT, 'database/tables.sql'), 'utf8');
    // "debts" for a table, "debt_entries.for_month" for a column that a table got later
    const parts = [...file.matchAll(/^(?:CREATE TABLE|ALTER TABLE (\w+) ADD COLUMN) IF NOT EXISTS (\w+)/gm)].map(([, table, name]) => table ? `${table}.${name}` : name);
    const missing = (): Promise<number> => scalar(`SELECT COUNT(*) FROM (SELECT to_regclass(split_part(part, '.', 1)) AS its_table, split_part(part, '.', 2) AS its_column FROM unnest(CAST(? AS text[])) AS part) p
              WHERE its_table IS NULL OR its_column <> '' AND NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = its_table AND attname = its_column AND NOT attisdropped)`, [parts]);
    if (!await missing()) return;
    await transaction(async () => {
        await scalar('SELECT pg_advisory_xact_lock(20261228)');   // two of these at the same moment: the second one waits, and finds the tables
        const some = await missing();
        if (!some) return;
        await q(file);
        say(some === parts.length ? 'the database was empty, its tables are ready now.' : 'what is new in its tables is ready.');
    });
}
