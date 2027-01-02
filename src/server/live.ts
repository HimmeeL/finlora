/**
 * The live line: an open page hears at once when something of its account was saved anywhere, on the phone, on the laptop or by
 * an AI app.
 *
 *   the page asks    GET /live, with X-Finote-Seen: what it has seen (its meta "seen", see forms.ts)
 *   and hears        data: 3f9a01bc    how the account's mark begins now (src/page/live.ts compares it with its own)
 *                    data: old         it is out of date already, or Finlora is another version now: it fetches itself, and comes
 *                                      back with what it has seen then
 *                    :                 nothing new; it keeps the line open
 *
 * forms.ts calls announce() after everything that was saved. Eight of the mark's 32 digits are enough to compare it and too
 * little to ask anything with; nothing else of anybody passes through here.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { rows } from './db.ts';
import { stillSeen } from './forms.ts';

const BEAT = 20_000;              // a sign of life on every line, well within what proxies allow (100 seconds)
const LOOK = 10_000;              // between two looks at the database: while a new version starts, two servers run for a moment, and what is saved at the other one is found there
const MOST = 500;                 // lines at the same time, and for one account
const MOST_OF_ONE = 25;

const lines = new Map<number, { mark: string; pages: Set<ServerResponse> }>();   // by account
let open = 0;

/** Something of this account was saved, and this is its mark now. */
export function announce(account: number, mark: string): void {
    const its = lines.get(account), start = mark.slice(0, 8);
    if (!its || its.mark === start) return;
    its.mark = start;
    for (const page of its.pages) page.write(`data: ${start}\n\n`);
}

/** GET /live */
export async function line(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const no = (status: number): void => { if (!res.destroyed) res.writeHead(status, { 'Cache-Control': 'no-store', 'Retry-After': '30' }).end(); };
    const seen = String(req.headers['x-finote-seen'] ?? '');
    const [, id, mark] = /^(\d{1,9})-([0-9a-f]{32})-\d{4}-\d\d-\d\d(-[\w.]+)?$/.exec(seen) ?? [];
    if (!id) return no(400);
    const account = Number(id);
    if (open >= MOST || (lines.get(account)?.pages.size ?? 0) >= MOST_OF_ONE) return no(503);
    open += 1;
    res.on('close', () => { open -= 1; });

    let good: boolean;
    try { good = await stillSeen(seen); } catch { return no(503); }   // the database can't be asked now
    if (res.destroyed) return;
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff' });
    if (!good) { res.end('data: old\n\n'); return; }   // (or it isn't one of ours: nobody learns which)
    announce(account, mark);   // to the others of this account, if this one knows more than they do
    if (!lines.has(account)) lines.set(account, { mark: mark.slice(0, 8), pages: new Set() });
    const { pages } = lines.get(account)!;
    pages.add(res);
    res.on('close', () => { pages.delete(res); if (!pages.size && lines.get(account)?.pages === pages) lines.delete(account); });
    res.write(':\n\n');
}

setInterval(() => {
    for (const { pages } of lines.values()) for (const page of pages) if (page.writableLength > 4096) page.destroy(); else page.write(':\n\n');
}, BEAT).unref();

setInterval(async () => {
    const waiting = [...lines.keys()];
    if (!waiting.length) return;
    try {
        for (const r of await rows(`SELECT user_id, detail FROM form_keys WHERE form_key = 'changed' AND user_id = ANY(?)`, [waiting])) announce(r.user_id, r.detail);
    } catch { /* another time */ }
}, LOOK).unref();

/** This server stops: its pages come back to whoever answers then. */
export function endLines(): void {
    for (const { pages } of lines.values()) for (const page of pages) page.end();
}
