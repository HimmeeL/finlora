/**
 * What somebody typed into a form, checked. What can't be used is a Refused, with the reason: a page goes on with good values
 * only.
 */
import { input, inputId, Refused } from './ctx.ts';
import { accountCurrency, moneyError } from './currency.ts';
import type { Row } from './db.ts';
import { owned } from './finance.ts';
import { t } from './i18n.ts';
import { parseMoney } from './money.ts';
import { today, validDate } from './time.ts';

/** An amount in rupiah, above zero. what: 'an amount', 'a budget amount', ... */
export function amountTyped(name = 'amount', what = 'an amount'): number {
    const typed = input(name), amount = parseMoney(typed);
    if (!amount) throw new Refused(moneyError(typed, what));
    return amount;
}

/** A day; null when there is none. */
export const dayOrNone = (name: string): string | null => validDate(input(name)) ? input(name) : null;
/** A day, today when nothing was chosen. */
export const dayTyped = (name = 'date'): string => dayOrNone(name) ?? today();

/** A text that may stay empty. */
export const noteTyped = (name = 'note', most = 255): string | null => input(name, most) || null;

/** The account a deposit, a loan or a payment goes through; null: none, it happens outside Finlora. Those are in rupiah. */
export async function rupiahAccountTyped(uid: number): Promise<Row | null> {
    const id = inputId('account_id');
    if (!id) return null;
    const account = await owned('accounts', id, uid);
    if (!account) throw new Refused(t('Choose a valid account.'));
    if (await accountCurrency(uid, id) !== 'IDR') throw new Refused(t('Savings and debts are in rupiah, so choose a rupiah account.'));
    return account;
}
