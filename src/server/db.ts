/**
 * The database: PostgreSQL, with prepared statements only. What a query needs goes in as ? and a list of values, never into
 * its text, and every query names the owner of what it reads or changes (user_id = ?).
 *
 *   rows(sql, [..])      every row                    q(sql, [..])            anything that writes: how many rows it touched
 *   row(sql, [..])       the first one, or null       insertId(sql, [..])     INSERT, and the new id
 *   scalar(sql, [..])    one single value, or null    transaction(work)       all of it or nothing
 *
 * Numbers come back as numbers, days and moments as the text they are (time.ts).
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import pg, { type Client, type QueryResult } from 'pg';
import { config } from './config.ts';
import { ctxOrNull } from './ctx.ts';

/** One row: column name => value. */
export type Row = Record<string, any>;

/** The database can't be reached (offline, wrong settings, the Supabase project is paused). */
export class DbUnavailable extends Error {}

const [INT8, NUMERIC, DATE, TIMESTAMP, TIMESTAMPTZ] = [20, 1700, 1082, 1114, 1184];
for (const type of [INT8, NUMERIC]) pg.types.setTypeParser(type, Number);
for (const type of [DATE, TIMESTAMP, TIMESTAMPTZ]) pg.types.setTypeParser(type, (text) => text);

const { host, port, name, user, password, sslmode, sslrootcert } = config.db;
const checked = sslmode === 'verify-full' || sslmode === 'verify-ca';
// The connections stay open between pages, so a page doesn't wait for a new one. The free database lets in 15, and for a
// moment two Finloras run side by side while a new version starts.
const pool = new pg.Pool({
    host, port, database: name, user, password,
    ssl: sslmode === 'disable' ? false : { rejectUnauthorized: checked, ...(checked && { ca: readFileSync(sslrootcert, 'utf8') }) },
    max: 7, idleTimeoutMillis: 60_000, connectionTimeoutMillis: 10_000, keepAlive: true,
    onConnect: (client) => client.query("SET TIME ZONE 'Asia/Jakarta'"),   // WIB for CURRENT_TIMESTAMP and date maths
});
pool.on('error', (e) => console.error('Finlora database: ' + e.message));   // a connection nobody was using has ended

export const closeDb = (): Promise<void> => pool.end();

/** A connection. When every place is taken one is free again in a moment, so it is worth asking a few times. */
async function connect(): Promise<Client> {
    for (let attempt = 1; ; attempt++) {
        try {
            return await pool.connect();
        } catch (e: any) {
            if (attempt > 5 || !/max ?clients|too many (connections|clients)/i.test(e.message)) throw new DbUnavailable(e.message, { cause: e });
            await new Promise((done) => setTimeout(done, attempt * (80 + Math.random() * 80)));
        }
    }
}

/** ? to $1, $2, ... (not inside 'quotes'). The texts of the queries are always the same ones, so each is done once. */
const numbered = new Map<string, string>();
function numbers(sql: string): string {
    let done = numbered.get(sql);
    if (done === undefined) {
        let n = 0;
        done = sql.replace(/'(?:[^']|'')*'|\?/g, (found) => found === '?' ? '$' + ++n : found);
        if (numbered.size > 2000) numbered.clear();
        numbered.set(sql, done);
    }
    return done;
}

const LOST = /^(Connection terminated|read ECONNRESET|write EPIPE|Client has encountered)/;   // it was closed while nobody used it
const reads = (sql: string): boolean => /^\s*(SELECT|WITH)\b/i.test(sql) && !/\bFOR\s+UPDATE\b/i.test(sql);

/** The connection of the transaction this code runs in. */
const inside = new AsyncLocalStorage<Client>();
export const inTransaction = (): boolean => !!inside.getStore();

async function run(text: string, params: unknown[]): Promise<QueryResult> {
    const sql = params.length ? numbers(text) : text;
    const own = inside.getStore();
    if (own) return own.query(sql, params);
    for (let attempt = 1; ; attempt++) {
        const client = await connect();
        let lost = false;
        try {
            return await client.query(sql, params);
        } catch (e: any) {
            lost = LOST.test(e.message);
            if (!lost || attempt > 2 || !reads(sql)) throw lost ? new DbUnavailable(e.message, { cause: e }) : e;
        } finally {
            client.release(lost);
        }
    }
}

/**
 * Every row. A page often asks the same thing several times (balances, budgets, debts...): within one request the answer is
 * used again until anything is written. Each caller gets rows of its own, so it may change them.
 */
export async function rows(sql: string, params: unknown[] = []): Promise<Row[]> {
    const c = ctxOrNull();
    if (!reads(sql)) { c?.answers.clear(); return (await run(sql, params)).rows; }
    if (!c) return (await run(sql, params)).rows;
    const key = sql + '\0' + JSON.stringify(params);
    let answer = c.answers.get(key);
    if (!answer) {
        answer = run(sql, params).then((r) => r.rows);
        c.answers.set(key, answer);
        answer.catch(() => c.answers.delete(key));
    }
    return (await answer).map((r) => ({ ...r }));
}

export const row = async (sql: string, params: unknown[] = []): Promise<Row | null> => (await rows(sql, params))[0] ?? null;

export async function scalar(sql: string, params: unknown[] = []): Promise<any> {
    const first = await row(sql, params);
    return first ? Object.values(first)[0] : null;
}

/** Run something that writes. Returns how many rows it touched. */
export async function q(sql: string, params: unknown[] = []): Promise<number> {
    ctxOrNull()?.answers.clear();
    return (await run(sql, params)).rowCount ?? 0;
}

export async function insertId(sql: string, params: unknown[] = []): Promise<number> {
    ctxOrNull()?.answers.clear();
    return (await run(sql + ' RETURNING id', params)).rows[0].id;
}

/** All of it or nothing: whatever goes wrong inside undoes everything, and is thrown on. */
export async function transaction<T>(work: () => Promise<T>): Promise<T> {
    if (inTransaction()) throw new Error('A transaction inside another one');
    const client = await connect();
    let broken = false;
    try {
        await client.query('BEGIN');
        const result = await inside.run(client, work);
        await client.query('COMMIT');
        return result;
    } catch (e) {
        await client.query('ROLLBACK').catch(() => { broken = true; });
        ctxOrNull()?.answers.clear();
        throw e;
    } finally {
        client.release(broken);
    }
}

/** A value that must be unique is there already: somebody else was a moment earlier. */
export const alreadyThere = (e: unknown): boolean => (e as { code?: unknown })?.code === '23505';
/** An error that comes from the database, not from the code. */
export const isDbError = (e: unknown): e is Error => e instanceof DbUnavailable || typeof (e as { severity?: unknown })?.severity === 'string';

/** ORDER BY the position of a column's value in a fixed list. */
export const sqlOrder = (column: string, values: readonly string[]): string =>
    'CASE' + values.map((v, i) => ` WHEN ${column} = '${v.replaceAll("'", "''")}' THEN ${i}`).join('') + ` ELSE ${values.length} END`;
/** "Contains", in small letters, for LIKE ? ESCAPE '!': a % or _ that was typed means just that. */
export const likeParam = (text: string): string => '%' + text.toLowerCase().replace(/[!%_]/g, '!$&') + '%';
