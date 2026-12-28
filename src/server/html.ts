/**
 * HTML, safe by itself.
 *
 *   html`<b>${name}</b>`                       whatever is put in is text, and < > & " ' in it are escaped
 *   html`<ul>${items}</ul>`                    unless it is html`...` itself, or a list of those
 *   html`${more ? html`<i>…</i>` : ''}`        null, undefined and false are nothing at all
 *
 * So nothing a person typed can ever become part of the page's code, and nobody has to remember to escape it.
 */

/** A piece of HTML that is ready to be sent. */
export class Html {
    readonly text: string;
    constructor(text: string) { this.text = text; }
    toString(): string { return this.text; }
}

export type Put = string | number | Html | null | undefined | false | readonly Put[];   // (not a Promise: a forgotten await is an error)

const CODES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' };
export const escape = (text: string): string => /[&<>"']/.test(text) ? text.replace(/[&<>"']/g, (c) => CODES[c]) : text;

function put(value: Put): string {
    if (value === null || value === undefined || value === false) return '';
    if (value instanceof Html) return value.text;
    if (typeof value === 'object') return value.map(put).join('');
    return escape(String(value));
}

export function html(parts: TemplateStringsArray, ...values: Put[]): Html {
    let out = parts[0];
    for (let i = 0; i < values.length; i++) out += put(values[i]) + parts[i + 1];
    return new Html(out);
}

/** Text that is HTML already: only for what Finlora itself has made (an SVG file of its own, the script of a page). */
export const raw = (text: string): Html => new Html(text);

/**
 * JSON for an inline <script> block: < > & ' and " are written as \u escapes, so text such as "</script>" or "<!--" in a
 * user's category name can never end or confuse the script tag. (In an attribute JSON.stringify() is enough: html`` escapes it.)
 */
export const jsJson = (data: unknown): Html =>
    raw(JSON.stringify(data).replace(/[<>&'\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')));

type Entries<K, V> = Map<K, V> | Record<string, V> | readonly V[];
/** [key, value] of everything in a list, a Map or an object. */
export function entriesOf<V>(all: Entries<any, V>): [any, V][] {
    return all instanceof Map ? [...all] : Array.isArray(all) ? all.map((v, i) => [i, v]) : Object.entries(all as Record<string, V>);
}

/** One piece of HTML per item. */
export const each = <V>(all: Entries<any, V>, make: (value: V, key: any) => Put): Html => new Html(entriesOf(all).map(([k, v]) => put(make(v, k))).join(''));

/** The same where a piece has to ask the database: one after the other. */
export async function eachAsync<V>(all: Entries<any, V>, make: (value: V, key: any) => Promise<Put>): Promise<Html> {
    let out = '';
    for (const [k, v] of entriesOf(all)) out += put(await make(v, k));
    return new Html(out);
}
