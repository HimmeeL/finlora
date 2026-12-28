/**
 * The demo account: a student with a part-time job and seven months of notes, counted back from today, so that it always looks
 * like now. "npm run demo" shows it, and tests/pages.test.ts reads its pages.
 */
import { keepPassword, saveUsername } from '../server/auth.ts';
import { insertId, q, rows, scalar, transaction } from '../server/db.ts';
import { seedUserDefaults } from '../server/entries.ts';
import { addDays, addMonths, dayOf, nowText, shiftMonth, today, ym, yearMonth } from '../server/time.ts';

export const DEMO = { login: 'demo', email: 'demo@finlora.test', password: 'demo12345' };

let dice = 20261118;
/** A number from ... to ..., as if by chance, but the same ones every time. */
const chance = (from: number, to: number): number => from + (dice = dice * 48271 % 2147483647) % (to - from + 1);
const oneOf = (list: readonly string[]): string => list[chance(0, list.length - 1)];

const FOOD = ['Nasi padang', 'Kopi susu', 'Bakso', 'Sate ayam', 'Mie ayam', 'Groceries Superindo', 'Martabak', 'Lunch with friends'];
const SHOPPING = ['Kemeja', 'Sepatu', 'Shopee checkout', 'Tokopedia order', 'Skincare'];

const insert = (table: string, its: Record<string, unknown>): Promise<number> =>
    insertId(`INSERT INTO ${table} (${Object.keys(its).join(', ')}) VALUES (${Object.keys(its).map(() => '?').join(', ')})`, Object.values(its));

export const makeDemoAccount = (): Promise<void> => transaction(async () => {
    const now = today(), began = addMonths(now, -7) + ' 09:00:00';
    const uid = await insert('users', { fullname: 'Demo Student', email: DEMO.email, password: await keepPassword(DEMO.password), created_at: began });
    await saveUsername(uid, DEMO.login);
    await seedUserDefaults(uid);
    const category = new Map((await rows('SELECT id, name FROM categories WHERE user_id = ?', [uid])).map((c) => [c.name as string, c.id as number]));

    const account = (name: string, type: string, initial_balance: number, color: string): Promise<number> =>
        insert('accounts', { user_id: uid, name, type, initial_balance, color, created_at: began });
    const cash: number = await scalar("SELECT id FROM accounts WHERE user_id = ? AND name = 'Cash'", [uid]);
    await q('UPDATE accounts SET initial_balance = 350000, created_at = ? WHERE id = ?', [began, cash]);
    const bca = await account('BCA', 'bank', 6500000, 'green');
    const gopay = await account('GoPay', 'ewallet', 250000, 'teal');
    const bibit = await account('Bibit', 'investment', 2000000, 'violet');

    /** Written down on the evening of its day (today, and what is still to come: just now). */
    const written = (date: string): { date: string; created_at: string } => ({ date, created_at: date < now ? date + ' 20:15:00' : nowText() });
    const entry = (account_id: number, type: 'income' | 'expense', name: string, amount: number, description: string, date: string): Promise<number> =>
        insert('transactions', { user_id: uid, account_id, category_id: category.get(name), type, amount, description, ...written(date) });
    const transfer = (from: number, to: number, amount: number, description: string, date: string): Promise<number> =>
        insert('transfers', { user_id: uid, from_account_id: from, to_account_id: to, amount, description, ...written(date) });

    // Six whole months, and this one until today
    for (let ago = 6; ago >= 0; ago--) {
        const month = ym(...shiftMonth(...yearMonth(now), -ago));
        const day = (n: number): string => `${month}-${String(n).padStart(2, '0')}`;
        const over = (date: string): boolean => date <= now;
        await entry(bca, 'income', 'Salary', 4500000 + 100000 * (6 - ago), 'Monthly allowance + part-time', day(1));
        if (over(day(2))) {
            await entry(bca, 'expense', 'Housing', 1500000, 'Kos rent', day(2));
            await transfer(bca, gopay, 600000, 'Top up GoPay', day(2));
            await entry(bca, 'expense', 'Fees & charges', 2500, 'Transfer fee (BI-FAST)', day(2));
        }
        if (over(day(3))) await transfer(bca, cash, 300000, 'ATM withdrawal', day(3));
        if (over(day(5))) await entry(bca, 'expense', 'Bills & utilities', 350000 + chance(0, 6) * 10000, 'Listrik + internet', day(5));
        if (ago % 2 === 0 && over(day(12))) await entry(bca, 'income', 'Freelance', 1500000 + chance(0, 10) * 100000, 'Design project', day(12));
        if (over(day(20))) await entry(bca, 'expense', 'Education', 250000, 'Course subscription', day(20));
        const sometimes = async (times: number, [first, last]: [number, number], spend: (date: string) => Promise<number>): Promise<void> => {
            for (let i = 0; i < times; i++) {
                const date = day(chance(first, last));
                if (over(date)) await spend(date);
            }
        };
        await sometimes(14, [3, 28], (date) => entry(chance(0, 2) ? gopay : cash, 'expense', 'Food & drinks', 10000 + chance(2, 9) * 5000, oneOf(FOOD), date));
        await sometimes(5, [3, 28], (date) => entry(gopay, 'expense', 'Transport', chance(3, 9) * 3000, 'Gojek', date));
        await sometimes(1, [8, 26], (date) => entry(bca, 'expense', 'Shopping', chance(15, 60) * 10000, oneOf(SHOPPING), date));
        await sometimes(1, [10, 25], (date) => entry(gopay, 'expense', 'Entertainment', chance(5, 12) * 10000, 'Bioskop', date));
    }
    await entry(cash, 'expense', 'Food & drinks', 18000, 'Kopi susu', now);
    await entry(bca, 'expense', 'Bills & utilities', 189000, 'Phone plan (scheduled)', addDays(now, 5));
    await entry(bibit, 'income', 'Investment return', 85000, 'Reksa dana return', addDays(now, -10));

    // Budgets, this month and the one before
    for (const ago of [0, 1]) {
        const [year, month] = shiftMonth(...yearMonth(now), -ago);
        for (const [name, amount] of [['Food & drinks', 1500000], ['Transport', 300000], ['Shopping', 400000], ['Entertainment', 150000], ['Bills & utilities', 450000]] as const) {
            await insert('budgets', { user_id: uid, category_id: category.get(name), amount, year, month });
        }
    }

    // Savings goals
    const goal = (name: string, target_amount: number, target_date: string | null, kept_in: string | null, icon: string, color: string): Promise<number> =>
        insert('savings_goals', { user_id: uid, name, target_amount, target_date, kept_in, icon, color, created_at: began });
    const move = (goal_id: number, type: 'deposit' | 'withdraw', amount: number, date: string, note: string | null = null): Promise<number> =>
        insert('savings_entries', { goal_id, user_id: uid, account_id: bca, type, amount, note, ...written(date) });
    const laptop = await goal('New laptop', 12000000, addMonths(now, 8), 'BCA savings', 'device-laptop', 'violet');
    const emergency = await goal('Emergency fund', 10000000, null, 'Deposito', 'shield-check', 'teal');
    const trip = await goal('Bali trip', 4000000, addMonths(now, 3), null, 'plane', 'teal');
    for (let ago = dayOf(now) < 3 ? 6 : 5; ago >= (dayOf(now) < 3 ? 1 : 0); ago--) {
        const date = ym(...shiftMonth(...yearMonth(now), -ago)) + '-03';
        await move(laptop, 'deposit', 800000, date);
        await move(emergency, 'deposit', 500000, date);
    }
    await move(trip, 'deposit', 1500000, addDays(now, -40));
    await move(trip, 'withdraw', 250000, addDays(now, -12), 'Paid ferry deposit');

    // Money borrowed and lent
    const debt = async (type: 'debt' | 'receivable', person_name: string, description: string, due_date: string | null, account_id: number, amount: number, ago: number, paid: number, paidAgo: number): Promise<number> => {
        const id = await insert('debts', { user_id: uid, type, person_name, description, due_date, created_at: written(addDays(now, -ago)).created_at });
        await insert('debt_entries', { debt_id: id, user_id: uid, kind: 'principal', amount, account_id, ...written(addDays(now, -ago)) });
        await insert('debt_entries', { debt_id: id, user_id: uid, kind: 'payment', amount: paid, account_id, ...written(addDays(now, -paidAgo)) });
        return id;
    };
    await debt('debt', 'Kak Rina', 'Borrowed for semester fee', addDays(now, 20), bca, 2000000, 50, 500000, 20);
    await debt('receivable', 'Budi', 'Concert ticket', addDays(now, -3), bca, 750000, 30, 250000, 15);
    const settled = await debt('receivable', 'Sari', 'Lunch split', null, cash, 120000, 70, 120000, 60);
    await q("UPDATE debts SET status = 'settled', settled_at = ? WHERE id = ?", [addDays(now, -60), settled]);
});
