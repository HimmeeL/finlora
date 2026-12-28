/**
 * Requests from Finlora's server to other services over HTTPS (the email script, Google sign-in, exchange rates, the owner's
 * Hyperliquid balance). They say nothing about Finlora or its users that the service doesn't need.
 */
export interface Reply {
    /** 0: no answer in time. */
    status: number;
    body: string;
    /** The answer when it is JSON, otherwise null. */
    data: any;
}
export interface Ask {
    /** What to send (then it is a POST): JSON, or the fields of a form. */
    json?: unknown;
    form?: Record<string, string>;
    /** A page is waiting for the answer, so it gets little time. */
    seconds?: number;
    /** Go along when the answer is another address. Off, so that nothing is ever sent anywhere unexpected. */
    follow?: boolean;
}

export async function http(address: string, { json, form, seconds = 5, follow = false }: Ask = {}): Promise<Reply> {
    const body = json !== undefined ? JSON.stringify(json) : form && new URLSearchParams(form).toString();
    const type = json !== undefined ? 'application/json' : 'application/x-www-form-urlencoded';
    try {
        const answer = await fetch(address, {
            method: body === undefined ? 'GET' : 'POST', body, headers: { Accept: 'application/json', ...(body !== undefined && { 'Content-Type': type }) },
            redirect: follow ? 'follow' : 'manual', signal: AbortSignal.timeout(seconds * 1000),
        });
        const text = await answer.text();
        return { status: answer.status, body: text, data: fromJson(text) };
    } catch (e: any) {
        console.error(`Finlora http: ${new URL(address).host}: ${e.cause?.message || e.message}`);   // the host only: an address may say something about the user
        return { status: 0, body: '', data: null };
    }
}

/** What JSON text says, or null when it isn't JSON. */
export function fromJson(text: string): any {
    try { return JSON.parse(text); } catch { return null; }
}
