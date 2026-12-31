/**
 * Finlora's settings and version.
 *
 * Every setting comes from an environment variable (that is how Render sets them) or, on a laptop, from the file .env beside
 * package.json. That file is private: it is not uploaded to GitHub and never served. .env.example says what goes in it.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

// Finlora's version, shown at the bottom of Settings. Raise both with every release: README -> Versions.
export const VERSION = '2.4.0';
export const RELEASED = '2026-12-31';
/** The short address people type on their phone (firebase-link/: it only sends them on to the website). */
export const SHORT_LINK = 'finlora-app.web.app';
// (Finlora grew out of Finote, a website of its own with its own accounts: that is why the code still has the old name
// in many places. README, "Finlora and Finote".)

/** Finlora's folder, the one with the assets. The finished server is one file in dist/, this one lies deeper. */
export const ROOT = (() => {
    let folder = import.meta.dirname;
    while (!existsSync(path.join(folder, 'assets')) && folder !== path.dirname(folder)) folder = path.dirname(folder);
    return folder;
})();

if (existsSync(path.join(ROOT, '.env'))) process.loadEnvFile(path.join(ROOT, '.env'));   // (what the environment says already stays)
const env = (key: string, otherwise = ''): string => process.env[key]?.trim() || otherwise;
const CA = path.join(ROOT, 'config/supabase-ca.crt');

export const config = {
    port: Number(env('PORT', '8090')),
    host: env('FINLORA_HOST'),                       // tests listen on 127.0.0.1 only
    /** The public address, e.g. https://finlora.onrender.com */
    appUrl: env('APP_URL', env('RENDER_EXTERNAL_URL', 'http://127.0.0.1:8090')).replace(/\/+$/, ''),
    /** 1 behind Render's proxy, so that HTTPS and visitors' addresses are seen correctly. */
    trustProxy: env('TRUST_PROXY') === '1',
    /** 1 shows the technical message on error pages. */
    debug: env('APP_DEBUG') === '1',

    /** PostgreSQL. On Render: Supabase, "Session pooler" connection, Finlora's own project, which no other app uses. */
    db: {
        host: env('DB_HOST'),
        port: Number(env('DB_PORT', '5432')),
        name: env('DB_NAME', 'postgres'),
        user: env('DB_USER'),                        // finlora.xxxxxxxx: Finlora's own user, a dot, and the project's reference
        password: env('DB_PASSWORD'),                // made up by Render; start.ts tells how the database gets to know it
        // verify-full: the connection is encrypted AND the server must prove it is Supabase, with the certificate authority in
        // config/supabase-ca.crt. Without that check someone on the same Wi-Fi could pose as the database and catch its password.
        // Emergency switch should Supabase ever change its certificates: DB_SSLMODE=require. "disable" is for tests.
        sslmode: env('DB_SSLMODE', existsSync(CA) ? 'verify-full' : 'require'),
        sslrootcert: env('DB_SSLROOTCERT', CA),
    },

    // Email for "Forgot password" (a 6-digit code). Render's free plan blocks the email (SMTP) ports, so Finlora sends over
    // HTTPS through a Google Apps Script web app in a Gmail account (mail/finlora-mailer.gs, steps in README). Without these
    // two, the page explains how an admin makes a reset link instead. MAIL_DRIVER=log writes the email to MAIL_LOG_FILE (tests only).
    mail: { scriptUrl: env('MAIL_SCRIPT_URL'), secret: env('MAIL_SCRIPT_SECRET'), driver: env('MAIL_DRIVER'), logFile: env('MAIL_LOG_FILE') },

    // "Sign in with Google" (README): an OAuth client from Google Cloud. Without these two, no Google button is shown.
    google: { clientId: env('GOOGLE_CLIENT_ID'), clientSecret: env('GOOGLE_CLIENT_SECRET') },

    /** The owner's Hyperliquid balance (hyperliquid.ts): read-only, and only for the account with this id. 0: nobody has it. */
    hyperliquidOwner: Number(env('HYPERLIQUID_OWNER_ID', '0')),
};

/** Finlora's own tests only: a stand-in for a service, on this computer. Ignored unless it is http://127.0.0.1:port. */
export function testServer(service: 'google' | 'rates' | 'hyperliquid'): string {
    const address = env(service.toUpperCase() + '_TEST_SERVER');
    return /^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(address) ? address : '';
}

/** The commit this copy runs, 7 characters ('' when unknown): Render's deploy, or the Git checkout of this folder. */
export const BUILD = (() => {
    const read = (file: string) => { try { return readFileSync(path.join(ROOT, '.git', file), 'utf8').trim(); } catch { return ''; } };
    let sha = env('RENDER_GIT_COMMIT') || read('HEAD');
    const ref = /^ref: (refs\/[\w./-]+)$/.exec(sha)?.[1];
    if (ref) sha = read(ref) || read('packed-refs').split('\n').find((line) => line.endsWith(' ' + ref))?.split(' ')[0] || '';
    return /^[0-9a-f]{7,40}$/.test(sha) ? sha.slice(0, 7) : '';
})();
