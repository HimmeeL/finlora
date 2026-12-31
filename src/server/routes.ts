/** The addresses of Finlora, and the page behind each. */
import { register, resourceDocument, serverDocument, token } from './ai.ts';
import type { Answer } from './ctx.ts';
import { googleAnswer } from './google.ts';
import type { Html } from './html.ts';
import { mcp } from './mcp.ts';
import { account } from './pages/account.ts';
import { accounts } from './pages/accounts.ts';
import { authorize } from './pages/authorize.ts';
import { budgets } from './pages/budgets.ts';
import { dashboard } from './pages/dashboard.ts';
import { debt } from './pages/debt.ts';
import { debts } from './pages/debts.ts';
import { download } from './pages/download.ts';
import { forgotPassword, resetPassword } from './pages/forgot-password.ts';
import { getApp } from './pages/get-app.ts';
import { landing } from './pages/landing.ts';
import { login, logout } from './pages/login.ts';
import { missing } from './pages/missing.ts';
import { moneyHealth } from './pages/money-health.ts';
import { privacy } from './pages/privacy.ts';
import { reports } from './pages/reports.ts';
import { savings } from './pages/savings.ts';
import { settings } from './pages/settings/index.ts';
import { signup } from './pages/signup.ts';
import { changes, health } from './pages/status.ts';
import { terms } from './pages/terms.ts';
import { transactions } from './pages/transactions.ts';
import type { Download } from './web.ts';

export interface Route {
    page: () => Promise<Html | Answer | Download | void>;
    /** One of the app's own pages, for people who are signed in: what its forms save shows up on their other devices. */
    app?: boolean;
    /** Asked by programs, not by a browser window: no page headers, no language, any method. */
    bare?: boolean;
}
const app = (page: Route['page']): Route => ({ page, app: true }), bare = (page: Route['page']): Route => ({ page, bare: true });

/** What stands at every address that isn't one of these. */
export const missingPage: Route = { page: missing };

export const routes: Record<string, Route> = {
    '/': { page: landing },
    '/privacy': { page: privacy },
    '/terms': { page: terms },
    '/app': { page: getApp },

    '/signup': { page: signup },
    '/login': { page: login },
    '/logout': { page: logout },
    '/forgot-password': { page: forgotPassword },
    '/reset-password': { page: resetPassword },
    '/auth/google.php': { page: googleAnswer },   // (the name it is registered under at Google)

    '/dashboard': app(dashboard),
    '/transactions': app(transactions),
    '/accounts': app(accounts),
    '/account': app(account),
    '/budgets': app(budgets),
    '/savings': app(savings),
    '/debts': app(debts),
    '/debt': app(debt),
    '/reports': app(reports),
    '/money-health': app(moneyHealth),
    '/settings': app(settings),
    '/download': { page: download },

    // AI apps
    '/oauth/authorize': { page: authorize },
    '/oauth/register': bare(register),
    '/oauth/token': bare(token),
    '/.well-known/oauth-protected-resource': bare(resourceDocument),
    '/.well-known/oauth-protected-resource/mcp': bare(resourceDocument),
    '/.well-known/oauth-protected-resource/mcp/': bare(resourceDocument),
    '/.well-known/oauth-authorization-server': bare(serverDocument),
    '/.well-known/oauth-authorization-server/': bare(serverDocument),
    '/mcp': bare(mcp),
    '/mcp/': bare(mcp),

    '/health': bare(health),
    '/changes': bare(changes),
};   // (/live is not a page: web.ts)

/** Pages that had another name when Finlora was PHP. All others were /pages/debts.php, /auth/login.php, /terms.php and so on. */
const RENAMED: Record<string, string> = { index: '/', 'account-detail': '/account', 'debt-detail': '/debt', 'pages/health': '/money-health', profile: '/settings' };
/** Where the page of an old address is now. */
export function oldAddress(path: string): string | undefined {
    const [, folder, name] = /^\/(pages\/|auth\/|oauth\/|)([a-z-]+)\.php$/.exec(path) ?? [];
    if (!name) return undefined;
    const now = RENAMED[folder + name] ?? RENAMED[name] ?? (folder === 'oauth/' ? '/oauth/' : '/') + name;
    return routes[now] && now;
}
