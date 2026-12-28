/** Every Indonesian text by its English one (t() in i18n.ts). One file per part of the app; what two files have, the later one says. */
import accounts from './accounts.ts';
import ai from './ai.ts';
import app from './app.ts';
import auth from './auth.ts';
import budgets from './budgets.ts';
import common from './common.ts';
import currency from './currency.ts';
import dashboard from './dashboard.ts';
import debts from './debts.ts';
import health from './health.ts';
import hyperliquid from './hyperliquid.ts';
import insights from './insights.ts';
import landing from './landing.ts';
import reports from './reports.ts';
import savings from './savings.ts';
import settings from './settings.ts';
import transactions from './transactions.ts';

export const ID = new Map<string, string>([accounts, ai, app, auth, budgets, common, currency, dashboard, debts, health, hyperliquid, insights, landing, reports, savings, settings, transactions].flatMap((part) => Object.entries(part)));
