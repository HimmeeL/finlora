# Finlora — personal finance tracker

**https://finlora.onrender.com** · free for everybody, in English and Indonesian, on the web and as an app on phones and computers.

**TypeScript** from one end to the other: the server (Node.js, without a framework), the pages in the browser, the phone app and
the Windows app. The data is in **PostgreSQL** at Supabase, the website runs at Render.

Finlora tracks where your money lives (accounts), what comes in and goes out (transactions and transfers), what you plan to
spend (monthly budgets), what you put aside (savings goals) and who owes whom (debts and receivables).

It is the new version of **[Finote](https://github.com/HimmeeL/finote)**, the final project for *Penerapan Kecerdasan Buatan*
(Applied AI), Universitas Internasional Batam, odd semester 2026/2027, by the group **Huawei**; its first version was made by a
student team in semester 3. Finote stays as it was handed in, with its plan and its tests, in that repository. What is new comes
to Finlora. The rules for the AI are in `CLAUDE.md`.

## Try it, change it

With [Node.js](https://nodejs.org) 24 or newer, in this folder:

```
npm install        once
npm run demo       Finlora on this computer, with sample data and a database in memory: http://127.0.0.1:8090
```

The demo needs no account anywhere, and nothing written in it leaves the computer or stays there. After a change in the code, load
the page again.

| Command | What it does |
|---|---|
| `npm run build` | checks every type (strict), then makes the files that run |
| `npm test` | the tests (see *Tests*) |
| `npm run accept` | after a change that is meant to change a page: writes down its new words and figures |
| `npm start` | Finlora with a database that stays: copy `.env.example` to `.env` and fill it in first |
| `npm run reset-link name` | a link for a new password, when Finlora can't send emails (with the database in `.env`) |

What the browser, the Windows app and the server in its container run is JavaScript, made from `src/` by `src/tools/build.ts`:
`assets/js/`, `sw.js`, `desktop/main.js` and `dist/server.mjs`. These four are not in the repository, and nobody edits them. On a
laptop Node runs the server from `src/` as it is. The server needs one package, `pg` (PostgreSQL); the others are tools.

```
src/server/               the server
  main.ts, web.ts           starts it; takes a request and sends the answer
  routes.ts                 every address, and the page behind it
  pages/                    the pages, one file each, with the forms they save
  finance.ts, entries.ts    every money calculation; what may be written down, and how
  currency.ts               other currencies and their rates
  insights.ts, visuals.ts   the money health score, observations, estimates; the drawings
  layout.ts, dialogs.ts     the page around the content; the forms that open over it
  ui.ts, html.ts            the small pieces pages are made of; HTML that is safe by itself
  forms.ts, live.ts         nothing gets lost or saved twice; other open pages hear of a change
  auth.ts, session.ts       passwords, who is signed in, "Keep me signed in"
  google.ts, reset.ts       Sign in with Google; codes for a new password
  ai.ts, mcp.ts             AI apps: how they get in, how they talk; mcp-tools.ts: what they can do
  hyperliquid.ts            the owner's Hyperliquid balance
  i18n.ts, id/              the two languages; the Indonesian texts, one file per part
  db.ts, start.ts           questions to the database; makes its tables
  config.ts                 settings and version
src/page/                 what runs in the browser: app.ts (dialogs, fields, menus), forms.ts, live.ts, pick.ts (lists and
                          calendar), charts.ts, landing.ts with coin.ts and show.ts, simulator.ts, wallet.ts, door.ts (the pages
                          in front of the app), and what several of them use (lib/)
src/sw/sw.ts              the phone app's waiting and "no connection" screens
src/desktop/main.ts       the Windows app's window
src/tools/                build, demo, reset link
database/tables.sql       the tables; new ones make themselves at the next start
assets/                   styles, pictures, and what the landing page's window plays (show/)
tests/                    see "Tests"
desktop/                  what the Windows app is built from, and the finished installer
mail/, firebase-link/     the script that sends emails; the short link
Dockerfile, render.yaml   the container, and what Render has to know
```

How a page is written: it is a function in `src/server/pages/` that gives back `` html`...` ``. Whatever is put into it is text and
can't break the page (`html.ts`). It asks `finance.ts` for figures and never calculates on its own. Texts are English and go through
`t()`; the Indonesian ones stand in `id/`. A form is saved by a small function beside the page, inside `saveOnce()` or, when
money moves, `saveMoney()`; what can't be saved is a `Refused` with the reason.

## Finlora and Finote

Finlora grew out of Finote, and since then the two have nothing in common any more: each has its own address, its own
repository, its own service at Render, its own Windows app, and **its own database with its own accounts**. Whoever has a Finote
account signs up for Finlora anew, and what is saved in one never appears in the other. Finote is written in PHP, and so was
Finlora up to 2.0.0.

Only two things are still used by both: the sign-in client at Google (its screen says Finote) and the Google script that
sends the reset codes. Neither knows anything about accounts or notes.

**The old name stays inside the code**, where only programmers see it: the cookies `finote_*`, the `finote-*` keys and the
`finote-notes` database in the browser, the object `Finote` in the scripts, the headers `X-Finote-*`, and the `FinoteApp/` a
Windows program says it is. Renaming them would only sign everybody out. The addresses of 2.0.0 (`/pages/dashboard.php`) work for
ever as well: Windows apps and bookmarks have them (`oldAddress()` in `routes.ts`).

## What it can do

- **Transactions**: press an entry and its details open, with *Edit* and *Delete* below; deposits, loans and payments
  can be changed there too. Recent activity, savings goals and biggest expenses elsewhere lead to the same place
  (`/transactions?month=2026-12#entry-tx-15`, see `entryUrl()`).
- **Quick add**: the *Add* button (or the `N` key) opens the transaction form on every page,
  with one-tap amount chips; a budget warning appears right after an expense that pushes a budget over 75%.
  Amounts can have sen: type a comma and the decimals follow (`12.500,75`). The fee of a transfer comes out of the account that
  is charged: topping up an e-wallet costs something there, a bank takes it from the sender; below it stands what each of them
  loses and gets.
- **Money health**: a 0-100 score from saving rate, budget discipline, emergency
  cushion and debt load, each with a tip; an emergency-fund target; a savings simulator.
- **Dashboard**: net worth month by month, where the money is (by account type), the balance expected
  at the end of the month, money-flow diagram (income splitting into categories), insights (change vs
  the same day last month, biggest category and expense), safe to spend per day.
- **Username or email**: a short username is chosen at sign-up and works wherever the email does.
- **Other countries' money and crypto** next to rupiah (see *Other currencies*), and for the owner the
  balance on Hyperliquid (see *Hyperliquid balance*).
- **Every screen size**, from a small phone to a 4K monitor (see *Screen sizes*).
- **An app on phones and computers**, with its own icon and window. One button, nothing to download, and nothing warns (see
  *Finlora as an app*).
- **English and Indonesian**: English by default; *Settings -> Language* inside the app, an *EN | ID*
  switch on the landing and sign-in pages. The choice is kept in a cookie for a year. Every sign-in opens the Dashboard.
- **Reports**: monthly/yearly view, spending-pace chart vs last month, spending calendar heatmap with
  no-spend days, category comparison, biggest expenses, print button (on paper always the light look). A month or a year that
  isn't over is compared with the same days of the one before.
- **Budgets**: at the top stands the month as a sum on paper (`moneyToPlan()`): the money in bank, e-wallet and cash with a
  salary that is written down for later, less what is still to pay (what the budgets still need, debts that are planned or due,
  what is scheduled), and what is left over, also per day. Below it, under a line, come the budgets in parts: what still has
  something left, *No budget yet* (spending in a category that has none), *Limit*, and *Over*. A debt can be planned for a month
  like a budget (`debt_budgets`): what is paid back fills it by itself. *Pay* on its card opens the form right there, and what is
  paid that way counts for the month of the card, whatever its day (`debt_entries.for_month`). Press a budget and its details open
  (what is left, six months against the limit, what the money went to), with *Edit* and *Remove* below; copy last month; suggested
  budgets from your 3-month average.
- **Categories** of your own (*Settings -> Categories*). When one goes, its transactions can go to another one.
- **Debts and receivables**: everybody has a colour of their own; what is due first is on top, then whom you owe most. Paid back
  in parts, on a day to come as well: that is *Scheduled*, and Budgets keep it apart. How much of a debt is for this month is
  planned on *Budgets*.
- **Accounts**: 90-day balance chart and running-balance history per account.
- **AI apps** such as Claude read and write your notes, if you allow it (see *AI apps*).
- **Clear all data** (*Settings -> Security*): start over like a new account. Everything the user
  recorded goes (accounts, transactions, transfers, budgets, goals, debts, own categories); the
  starting categories and an empty Cash account come back. The sign-in, profile, Google link, AI apps
  and settings stay. Needs the password, or a check with the connected Google account, and one more confirm.

## Money model (why the numbers always agree)

- **Balances are never stored.** An account balance is always computed from its history:
  opening balance + income − expense ± transfers ± savings moves ± loan moves ± adjustments.
  Every page and every AI app reads the same functions in `src/server/finance.ts`, so they cannot disagree.
- **Only real income and spending count as income and spending.** Transfers between your
  accounts, money moved into savings, and borrowing or lending are tracked, but they never
  inflate your income or expense totals, budgets or charts.
- **Rupiah has two decimals (sen)**, which show only where there are any. A comma is the decimal sign; a point groups thousands,
  except where one or two digits follow it (`12500.75`). What is worked out, like an average or another currency's value, is whole.
- **Scheduled items:** a transaction dated in the future is shown as *Scheduled* and only
  affects balances and reports once its date arrives.
- **Nothing goes below zero.** An entry that would leave an account with less than nothing, at the end of any day up to
  today, isn't saved, and the message says how much is missing; the same goes for deleting or changing the income that
  was spent. `withinBalances()` in `entries.ts` compares every day before and after, for the pages (`saveMoney()`) and
  for AI apps alike, so two devices can't spend the same rupiah. An account that starts below
  zero (credit card, overdraft) may go lower, and an entry for a day to come only gets a warning.
- **Adjustments** (Accounts → Adjust balance) fix a balance to match your real bank/e-wallet
  balance without counting as income or spending.
- Amounts go up to Rp 999.999.999.999 per entry.
- **Net worth by month** (Dashboard) is worked out from the same history: every account, savings and
  debt as it stood at each month's end, at that time's rates. The last point is today's net worth.
- **End of the month** (Dashboard) = balance now + what is already scheduled + what usually still
  happens in the remaining days (average of the same days in the last three months; with less history,
  this month's daily average without its largest expense, after a week of notes) - debts due by then.
  The card shows the sum line by line. Money others owe is mentioned, not counted.

## Other currencies

An account has one currency, chosen when it is made: rupiah, 20 other countries' money (USD, SGD, MYR,
EUR, GBP, JPY, CNY, KRW, TWD, HKD, THB, PHP, VND, INR, SAR, AED, AUD, NZD, CAD, CHF) or 16 kinds of
crypto (USDC, USDT, BTC, ETH, HYPE, SOL, BNB, XRP, DOGE, ADA, SUI, TON, LINK, AVAX, LTC, DOT):
`CURRENCIES` in `src/server/currency.ts`. It can't be changed later, because its history is written in it.

- What happens on such an account is kept in **its own currency** (`foreign_amounts`): 100 USDC stays
  100 USDC. Beside it, `transactions.amount` / `transfers.amount` hold what that was worth in rupiah
  on that day, so budgets, reports and insights keep adding up in rupiah.
- **Balances** are worked out in the account's currency and valued in rupiah at the newest rate. A
  transfer between two currencies asks for both amounts, so buying USDC keeps the price really paid.
- **Rates** come from a public price list without a key: Coinbase, or CoinGecko when that doesn't
  answer (some networks in Indonesia block Coinbase). The request says nothing about the user, one
  request serves everybody for ten minutes, and nobody with only rupiah causes one. A page waits two and a half
  seconds for new rates at most, then it uses the ones it has. One rate per day is kept (`exchange_rates`), so past
  months are valued with the rate of their time. Without any rate Finlora says so and leaves that money out of the total.
- Savings goals and debts use rupiah accounts, and a rupiah account has no row in these tables.
- Adding a currency: one row in `CURRENCIES` (a crypto also with its name at CoinGecko) and its
  Indonesian name in `src/server/id/currency.ts`. Check first that both price lists know it.

## Hyperliquid balance (one account, read-only)

*Settings -> Hyperliquid* exists for **one** Finlora account only: the user id in
`HYPERLIQUID_OWNER_ID` (Render -> Environment; without it nobody has it). For everybody else there is no tab and no button, and a
request made by hand does nothing: every function in `hyperliquid.ts` asks `hyperliquidAllowed()` first.

- It takes the wallet's **public address** and the Finlora password (or a fresh Google check). Finlora
  never asks for a private key or seed phrase: one pasted by mistake is stopped in the browser and
  refused by the server, and nothing in the code can sign, so it can't trade, transfer or withdraw.
- The balance (perps with open profit or loss, spot, vaults, staking, plus sub-accounts) shows in USDC
  and rupiah on Accounts and the Dashboard and counts in the total balance and net worth, but not in
  the emergency cushion of Money health. Money on HyperEVM or in other wallets isn't included.
- Read from `api.hyperliquid.xyz/info` when a page opens, at most every two minutes. When it doesn't
  answer, the last known balance is shown with its time.
- The address is shown shortened, is never logged and is not given to AI apps. (On Hyperliquid itself,
  anyone who knows an address can see its balance.)

## Design: "Koin"

Finlora wears its logo: the gradient from green over blue to violet on near-white pages, and the gold coin. The coin is no
decoration, it marks where you are (menu), today, and how far something has come (the end of a progress bar, the tip of the
gauge). A colour of money always means the same: green = income and goals reached, pink = spending, blue = what there is, now
or later (balance, net worth, forecast, transfers), gold = budgets and warnings. No orange (the old key `orange` is shown as
plum). **Dark mode**, a deep navy, is a per-account choice in Settings → Profile → Appearance; the landing page and sign-in
pages always stay light. Colour tokens live at the top of `assets/css/app.css` (light) and in `assets/css/theme.css`
(gradients, dark mode).

- Text on a gradient is white and stands on the darker version of it (`--g-brand`, `.card-hero`): at least 4.5 : 1 everywhere.
- Nothing that Finlora works out (the score, estimates, averages, advice) is shown before there is something to work it out
  from. A new account sees what is still missing instead: `financialHealth()` gives `score: null` until there are income,
  spending and a week of notes.

### Keeping it light

What moves has to be smooth on every screen, also on one that shows 120 pictures a second, and a page that just stands there
must not keep a laptop busy. So:

- what keeps moving is only shifted or faded, never painted again. The graphics chip does that by itself, with every picture
  of the screen, and the page has no work with it (`move()` in `app.ts`). What is so soft and slow that nobody can tell (the
  light on the large card, the cards of the front page) takes 30 steps a second instead, all of it at the same moments;
- the coin, the silk behind the sign-in card and the sky of the front page are drawn by the chip, point by point
  (`src/page/lib/chip.ts`): with every picture while they really move, 60 times a second while they only sway;
- a browser may have no graphics chip to draw with: the setting is off, or the chip's driver is too old for it. Then the processor
  paints every picture of every page, and a slow laptop comes to about 30 a second. Finlora finds out by itself
  (`askForChip()`), and the page wears `html.no-chip`: no blur behind a dialog, nothing large that fades, a backdrop that moves
  along with the page, larger steps for what moves by itself. It looks the same otherwise. To try it, start Chrome or Edge
  with `--disable-gpu`;
- what comes in with an animation lets go of it afterwards (`backwards`, never `both`): or every part of the page stays a layer
  of its own, on every device;
- all of it rests when it is out of sight, when a dialog is open, and when nobody has touched the page for three minutes
  (`page:rest`); with the next touch it goes on from where it was. It stays still when the device asks for less motion;
- a figure that counts changes nothing but its letters (`write()` in `src/page/lib/dom.ts`), and no style asks the whole page
  a question (`body:has(...)`; a class set by the script instead). Either makes the browser look at every element again,
  dozens of times a second, and then pictures are missing;
- no `backdrop-filter` on anything that is always visible; only an open dialog blurs the page behind it.
  While a page is scrolled, its top bar paints the page's own backdrop instead (`theme.css`);
- `app.ts` lets the browser fetch the next page while the mouse rests on its link (speculation rules, the app's own pages
  only). The server sees `Sec-Purpose: prefetch` (`onlyAhead()`), and such a request must not
  change anything: messages wait for a page that is really opened. Such pages are dropped after half a minute;
- `.page` keeps room at its end for the Add button; `app.ts` takes that room away when everything is in view
  anyway, so a page scrolls only when it has to. `overscroll-behavior: none` on `html` stops Edge's rubber
  effect, which let every page be pulled sideways.

### Screen sizes

Every size in the CSS is in `rem`, so one line in `assets/css/app.css` scales the whole site:
`html { font-size: max(100%, min(40% + .5vw, 1.6vh)); }`. Up to 1920 px wide nothing changes (16 px,
or whatever size the browser is set to); above that everything grows together: 19.2 px at 2560 x 1440,
25.6 px at 3840 x 2160. The height counts too, so a wide but low window doesn't get huge text.
Breakpoints are in `em`, charts and diagrams read the same root size (`unit()` in `charts.ts`), and
from 1680 px (`@media (min-width: 105em)`) the pages place more side by side instead of leaving a gap.
New CSS: use `rem`; `px` only for hairline borders and pill corners (`999px`).

Large amounts stay inside their card on every screen: print a card's main figure with `figure()`
(`ui.ts`; in the browser `Finote.figure()`). It notes about how wide the text is (`--ems`), and
the CSS (*Figures* in `theme.css`) makes a long one smaller to fit.

### Lists and dates

A `<select>` and an `<input type="date">` stay ordinary fields: they hold the value and are checked, kept and sent like
every other one. Only what opens from them is Finlora's instead of the browser's (`src/page/pick.ts`): a card beside the
field, on a phone a sheet from the bottom edge, with the mouse, a finger or the keyboard. A list shows icons and groups,
and from ten entries on it can be searched; a date can be typed as well as chosen.

A new list needs nothing but `class="select"`. `optionLook()` gives an option an icon in its colour, what follows the
last ` · ` of its text stands on the right, and `data-pick="code"` is for short codes and what they mean. Where the script
doesn't run, the browser's own list opens. The form of the "no connection" screen has small ones of its own (`sw.ts`),
as nothing can be loaded there.

### The pages in front of the app

Sign in, sign up, a forgotten password, *Allow access* and the app for a phone (`authPage()` in `src/server/layout.ts`): a white
card in the middle, the gold coin on its upper edge, and behind it silk in the logo's colours. `src/page/door.ts` lets both move.

- The silk is one small program for the graphics chip. It paints at most 230,000 points, and the browser stretches them: it is
  soft anyway. Where even that is too much, it takes fewer by itself. Without a chip the processor works out the same silk
  (`weaveByHand()`) with a sixth of the points, 20 to 30 times a second, and the coin is a picture that turns.
- From one of these pages to the next the silk and the coin go on, and only the card changes.
- The fields stand in one column, one under the other. Nothing has to be scrolled on a laptop, also when there is a mistake to
  tell: on a low window the long forms (`long`) get smaller spaces first (`--air`), then the coin gives way. Only several mistakes
  at once on a very low window make the page scroll a little.
- *Terms* and *Privacy* have the plain page (`wide`): they are there to be read.

### The landing page

`src/server/pages/landing.ts`, with its own `landing.css` and `src/page/landing.ts`. The *o* of "coin" in the headline is a coin
that the graphics chip draws (`src/page/coin.ts`, WebGL2). On wide screens it goes down the page with the reader: into the
month's income, out again at what is left, into the phone, onto the savings, over the three steps and into the sign at the end.
Its way is one list of places in `measureCoin()`. The sky behind the headline is one picture as well; its colours and places are in
`landing.css`, and without WebGL it is there too, but stands still.

- The window under the headline is Finlora itself, not a film: real pages with sample data, sharp at every size. `assets/show/`
  holds per language one recording for wide screens and one for phones (about 45 seconds, some 25 KB on the way): the HTML
  of a few pages and what then happens on them, step by step. `src/page/show.ts` does it again, over and over, in a frame
  that wears the app's own `app.css` and `theme.css`. Nothing in it can be clicked, and it asks the server for nothing.
  It runs while it is in sight. After a change to the look of those pages, check it, and record it again if it differs
  (`npm test` only notices when it shows something that is gone from the app).
- Without WebGL the headline keeps a ready-made picture of the coin, and the window a picture of the app until a chapter is
  clicked. With *reduce motion* the page stands still and
  finished; a click on a chapter shows it at its best moment. Without scripts, or when `landing.js` does not arrive,
  everything is there too.
- Everything that moves stops when it is out of sight, and the coins at the end lie still after a few seconds.

## Nothing typed gets lost

`src/page/forms.ts` sends every form of the app's pages itself and leaves the page as it is until the server has
said what happened; `src/server/forms.ts` is the server's half. Without JavaScript the forms work as they always did.

| What happens | What the person sees |
|---|---|
| The server finds a mistake | The form stays open with everything in it, and says what is wrong |
| Signed out while typing | The sign-in page says that it is safe; after signing in Finlora saves it by itself |
| A new version or a restart | Nothing: they stay signed in (see *Security*) and it is saved |
| No signal, server asleep, broken or without its database, a Wi-Fi with a sign-in page of its own | The entry goes to the list at the top of the page and is saved by itself later |
| The answer gets lost on the way | It is sent again and still saved once |
| Page closed, loaded again, or stopped by the phone; a crash or an empty battery | The form comes back as it was |
| A tap next to the dialog, *Back*, Cancel | Kept in the list; after Cancel, *Undo* |
| Somebody else signs in on that device | It waits, locked, for the person who typed it |
| No connection when Finlora is opened | *Write it down now* on the offline screen |
| Signing up or in: no signal, server asleep, another language | What was typed stays in the form (a password only as long as the page is open) |

- **Once.** Every form carries a key of its own (`_once`). `saveOnce()` writes it down (`form_keys`) in the same
  transaction as what the form saves, so a form that arrives again changes nothing. **Every function that saves a form
  wraps its writes in `saveOnce()`**, or in `saveMoney()` when money moves: that is `saveOnce()` plus
  the check that no account ends up below zero. A `Refused` means that nothing was saved, and the form shows its reason.
- **Kept on the device**: one `localStorage` item per entry, encrypted (AES-GCM) with a random key per account that only
  a signed-in page gets. Forms in dialogs are kept by themselves, one on the page itself needs `data-note="name"`.
  Passwords never. Drafts nobody came back for go after 30 days.
- **Two copies.** A browser writes `localStorage` to the disk only now and then, up to a minute later. So every change
  also goes to IndexedDB (`finote-notes`), which is on the disk within a third of a second. The changes are numbered; after
  a crash the next page takes over the ones `localStorage` doesn't know (`put()` and `restore()`, in forms.ts and sw.ts).
- The offline screen needs the key and the names of accounts and categories; they are in IndexedDB (the key can be used
  but not read there), only with *Keep me signed in*, and the sign-in page deletes them.
- Not covered: the browser's data being cleared, and a device that never gets a connection again.

## The page changes in place

After something is saved, changed or deleted, the page is not loaded again: `src/page/live.ts` asks the server for the
same page once more and changes only what is different in it. How far it is scrolled, what is typed and a dialog that is
open stay as they are. Pages are written as always; whatever a page shows is followed.

- **From elsewhere, at once.** What is saved on another device, in another tab or by an AI app appears by itself,
  as a rule within half a second. An open page keeps a line to the server (`GET /live`, server-sent events), and
  `src/server/live.ts` tells it as soon as something of its account was saved. Every account has a mark that is another one
  after each change (`form_keys`). Over the line go eight digits of it and nothing else; only who has the whole current mark
  gets a line. While a new version starts, two servers run for a moment, so the marks are also looked up every ten seconds.
- **Where there is no line** (an old proxy on the way, a server that is just starting) the page asks `/changes`: every 5
  seconds, every 20 after 15 minutes without a movement. With a line it does so once a minute, to be sure. Nothing at all goes
  on while nobody looks at the page or after two hours without a movement, so the free server can still sleep.
- **`redirect()` marks the account as changed** after every form. Code that writes in another way calls `markChanged()`,
  as `mcp.ts` does.
- **Loaded as usual** when it has to be: another page, account or language, or a new version of Finlora. Never while
  something is typed or a dialog is open. What a page has seen names the version as well (`seenNow()` in `forms.ts`), so one
  that is open when a new version starts comes over within seconds, or as soon as somebody looks at it again. On a phone the
  version stands in the menu, beside the name; everywhere it stands at the end of *Settings*.
- A card or row that is repeated and has no id or address of its own needs a `data-key`. A chart is a `chart()`. A
  script that draws something into the page does it again on `page:renewed`.

## Security

- **Every question to the database** is a prepared statement and names the owner (`user_id = ?`), also after the ownership
  check; ids from a request go through `inputId()` (whole numbers up to 2147483647, else 0).
- **What people typed is text**: `` html`...` `` escapes everything that is put into it, and data inside a script goes through
  `jsJson()`.
- **Only what is meant for browsers can be fetched**: the files in `assets/`, `sw.js` and the two manifests. The server knows no
  other files.
- **Content-Security-Policy with a nonce**: only Finlora's own scripts, Chart.js, and inline blocks
  that carry the answer's random nonce may run. Chart.js and the icon font load from jsDelivr with Subresource Integrity hashes
  (`CDN_*_SRI` in `web.ts`): with another version of either one, change its hash too. Forms can only be sent to Finlora itself
  and to `accounts.google.com`; the "Allow access" page of an AI app also to that app's return address.
- **Every form has a key** (CSRF), secure cookies and HSTS over HTTPS, and errors are logged, never shown.
- **Passwords** are kept with Argon2id. Sign-in is limited per email or username typed (8 wrong passwords in 15 minutes) and per
  network (30), and so are sign-ups (50 per network and hour).
- **Signed in** means 2 hours without activity or 12 in total. It is tied to the password, so changing or resetting that signs
  out every other device.
- **A restart or a new version signs nobody out.** Who is signed in is kept in the server's memory and gone with it, so
  every sign-in also gets a token like the one below: without *Keep me signed in* one that ends with
  the browser, and after the same 2 and 12 hours.
- **Keep me signed in** keeps that device signed in **until Sign out**: using it (at most once a day) moves its end 400 days
  ahead again, the longest a browser keeps a cookie. The browser holds a random `selector.validator` in an HttpOnly, SameSite=Lax
  cookie (`__Host-finote_remember` over HTTPS); the database only has the SHA-256 of the validator, compared in constant time.
  Changing or resetting the password ends every token (the device that changed it gets a new one). The form key of such a device is
  an HMAC of its token, so a form that was open while the free server restarted can still be sent.
- **A new sign-in email** needs the current password, or a fresh check with the connected Google account.
- **Links and codes for a new password** work once, even if they are sent several times at the same moment: they are claimed
  before the password changes.
- **Savings withdrawals** are checked against what the goal holds on that date *and every later
  date*, so scheduled (future) entries can't take out more than was put in.
- **The way to the database** is encrypted, and the server must prove with Supabase's root certificate that it is Supabase before
  the password is sent (`verify-full`, `config/supabase-ca.crt`, valid until 2031). If Supabase ever changes certificates and
  the site shows "database unavailable", set `DB_SSLMODE=require` in Render → Environment (still encrypted, just not checked).
  Row Level Security is on for every table, and Supabase's public keys have no access.
- **A copy on a laptop** only answers requests to `127.0.0.1` or `localhost`, which blocks DNS-rebinding tricks.
- **`/health`** answers `ok` when the database can be reached (503 otherwise), without a cookie; handy for an uptime monitor.

## Online: Render + Supabase

The public site runs on **Render** (free web service, Docker, region Singapore) and keeps its data in
**Supabase** (PostgreSQL, region Singapore), in a project of its own. Nothing secret is in this repository.

1. **Supabase** → New project (region *Southeast Asia (Singapore)*). *Connect* → *Session pooler* shows the host and the
   project's reference.
2. **Render** → New → *Blueprint* → this repository, and type in what it asks for: `DB_HOST` is that host, `DB_USER` is
   `finlora.` followed by the reference. The Google and email values are taken from the service `finote` in the same workspace
   (`fromService`); in another workspace replace those by `sync: false`, and Render asks for them as well.
3. **The password** is made up by Render, and nobody has to see or copy it. The first start writes one line `CREATE ROLE finlora …`
   to the log (Render → *Logs*): run it in Supabase's *SQL Editor*. It holds only what a database keeps to check a password. Half a
   minute later Finlora is in and makes its tables (`src/server/start.ts`, `database/tables.sql`).

The user `finlora` owns those tables and has no other rights. Every push to `main` becomes a new version by itself, in about a
minute (if it ever doesn't: *Manual Deploy* → *Deploy latest commit*). Render builds the container
(`Dockerfile`), which holds one file for Node and the files it hands out, and sends people there once it answers. A new table goes
into `tables.sql` and makes itself at the next start. A table that has data already is only ever added to: a new column stands
below its table as `ALTER TABLE ... ADD COLUMN IF NOT EXISTS ... NULL`, and makes itself as well.

Short link: **https://finlora-app.web.app** (Firebase Hosting) is a small page that is always awake (`firebase-link/`). It wakes
Finlora and goes on there, to the same path; with an awake server that takes a blink. Somebody new who came straight to a sleeping
server would get Render's own "502 Bad Gateway", and that page stays like that. After changing it, run
`npx firebase-tools deploy --only hosting:finlora-app` in that folder. (`finlora.web.app` belongs to somebody else's project, so
it cannot be used.)

Notes: Render's free service sleeps after 15 minutes without visitors (the first visit then takes
about a minute; whoever visited before sees Finlora's own waiting screen, see *Finlora as an app*). A free workspace has 750 hours a
month for all its services together (Finote's too), enough as long as they may sleep. A Supabase free project pauses
after a week without activity; open the Supabase dashboard to wake it.

## Tests

`npm test` starts Finlora with a database in memory and uses it like people do. It takes a few seconds and needs nothing but Node.

| File | What it makes sure of |
|---|---|
| `tests/pages.test.ts` | Every page of the demo account, on the same morning and in both languages, has exactly the words and figures that are written down in `tests/pages/`. So a change in the money maths, a text or a translation shows up as a difference there. The landing page's window shows nothing that is gone from the app |
| `tests/money.test.ts` | Nothing drops below zero, nothing is saved twice, other currencies keep their own amounts, and nobody gets at somebody else's notes |
| `tests/sign-in.test.ts` | Getting in, staying in and staying out: passwords, *Keep me signed in*, reset links, AI apps |
| `tests/outside.test.ts` | From outside, like a browser: pages open, private files stay private, every device gets the app its own way and never a file that warns, the program for Windows gets its updates, old addresses still work, and what one page saves another open page hears at once |

GitHub does all this after every push on its own computers, free for a public repository (`.github/workflows/check.yml`). It also
builds the container, starts it with an empty PostgreSQL, and lets the last of these tests visit it; once with no more than
Render's free plan gives, 512 MB and a tenth of a processor. None of this knows the live website or its data.

## Password reset email (free, through Gmail)

"Forgot password" emails a **6-digit code**; the code and a new password are then entered on the
same page. Render's free plan blocks the email (SMTP) ports, so Finlora sends over HTTPS through a
small **Google Apps Script** that runs in a Gmail account (free, about 100 emails a day). Until it is
set up, the page explains how an admin makes a reset link instead (`npm run reset-link`).

1. Choose the Gmail account the emails come from. Its address is what people see as the sender, so
   a separate Gmail just for Finlora is a good idea.
2. **script.google.com** → *New project* → paste `mail/finlora-mailer.gs`. Put a long random secret
   in `SECRET` (at least 24 characters; the same value goes into `MAIL_SCRIPT_SECRET`). Save.
3. *Deploy* → *New deployment* → *Web app*. Execute as: **Me**. Who has access: **Anyone**. →
   *Deploy* → *Authorize access* → your Gmail → *Advanced* → *Go to … (unsafe)* → *Allow* ("unsafe"
   only means Google hasn't reviewed your own script). Copy the *Web app URL* (it ends in `/exec`).
4. **Render** → finlora → *Environment*: `MAIL_SCRIPT_URL` = that URL, `MAIL_SCRIPT_SECRET` = the
   secret → *Save* (Render redeploys). For a copy on a laptop, put the same two in `.env`.

After editing the script: *Deploy* → *Manage deployments* → pencil → *Version: New version* → *Deploy*
(the URL stays the same).

How it is kept safe: codes are stored only as Argon2id hashes and work for 10 minutes, once; a new
code ends the older ones. Each code allows 5 guesses, counted before the check, so guesses sent at
the same moment can't get past the limit. At most 3 codes per account per 15 minutes, 10 code
requests and 30 wrong codes per network per hour, and 90 emails a day in total. The page answers the
same whether or not an email has an account. The script writes the email itself and takes nothing
but an address and 6 digits, so a leaked secret can't be used to send anything else. A new password
ends every session and "Keep me signed in" of the account.

## Sign in with Google

*Continue with Google* (Sign in) and *Sign up with Google* (Create account) appear once the two
settings below exist; until then the buttons stay hidden. Setting it up is free.

1. **console.cloud.google.com** → choose a project (the Firebase project `finote-web` works) →
   *Google Auth Platform* → *Get started*: app name **Finlora**, a support email, audience
   **External**. Then *Audience* → **Publish app** (status *In production*). Finlora asks only for
   `openid email profile`, which needs no review by Google; while the app is in *Testing*, only the
   test users listed there can sign in.
2. *Clients* → *Create client* → **Web application**, name `Finlora`. *Authorized redirect URIs*
   (exactly like this):
   - `https://finlora.onrender.com/auth/google.php` (the website; the short link only redirects
     here, so it needs no entry of its own)
   - `http://127.0.0.1:8090/auth/google.php` (only for a copy on a laptop; the Windows app uses the
     website's address)

   → *Create*, and copy the **Client ID** and **Client secret**.
3. **Render** → finlora → *Environment*: `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` → *Save*
   (Render redeploys). For a copy on a laptop, put the same two in `.env`.

How it is kept safe:

- Authorization code flow with **PKCE** (S256), a `state` that works once (10 minutes, at most 3
  open per browser) and a `nonce`. The client secret never leaves the server. The ID token comes
  straight from Google over HTTPS, and Finlora still checks its issuer, audience, expiry, nonce, and
  that Google verified the email address.
- People are matched by **Google's account ID** (`sub`), not by email, in `google_accounts` (one
  Google account per Finlora account).
- **A new email** gets a new Finlora account (with its Cash account and categories) and no password.
  A password can be added later in *Settings → Security*.
- **An email that already has a Finlora account is never opened by Google alone.** Sign in asks for
  that account's password once and then connects Google, so nobody can prepare an account in
  someone else's name and wait. Password accounts can also connect Google in *Settings → Security*:
  the Google account with the same email at once, one with another email only after the password, so
  nobody can add theirs on a laptop that was left open.
- **A check with the connected Google account counts like the password** (for 10 minutes, `pages/settings/you.ts`): to
  choose a new password, change the email, clear all data, delete the account or connect Hyperliquid. So
  whoever always comes in with Google and forgot the password, or never had one, isn't stuck. Google can
  be disconnected only once the account has a password.
- Google sign-ups count toward the same sign-up limit per network. *Keep me signed in* works the same way (until Sign out).
- Automated tests point Finlora at a fake Google with `GOOGLE_TEST_SERVER` (only accepted as
  `http://127.0.0.1:port`). Never set it on Render.

## AI apps (MCP): ask Claude to record your money

Finlora is an MCP server (Model Context Protocol), so an AI app such as Claude can read and add the
signed-in user's records: *"Catat makan siang 35rb pakai GoPay"*, *"How much did I spend on food
this month?"*. *Settings -> AI* shows the address and the steps, and lists the connected apps
with *Disconnect*.

- **Connect Claude** (web, desktop, phone): *Settings -> Connectors -> Add custom connector*, name
  Finlora, address `https://finlora.onrender.com/mcp`, then *Connect*: Finlora's "Allow access"
  page opens; sign in and press *Allow*. **Claude Code**:
  `claude mcp add --transport http finlora https://finlora.onrender.com/mcp`, then `/mcp`.
- **Tools** (`mcp-tools.ts`): `get_overview` (today's date, accounts with balances, categories with IDs, the month's
  totals, budgets, goals, debts), `list_transactions`, `add_transactions` (1 to 100 entries, all or
  none), `update_transaction`, `delete_transaction`. They save through the same functions as the Transactions page
  (`entries.ts`), so the rules are the same. Savings, debts and balance adjustments are read-only for AI apps.
- **Protocol** (`mcp.ts`): one POST per JSON-RPC message, JSON answers, no
  sessions. Both MCP generations work: 2026-07-28 (`server/discover`, `_meta` in every request,
  `MCP-Protocol-Version` / `Mcp-Method` / `Mcp-Name` headers checked against the body) and
  2025-03-26 to 2025-11-25 (`initialize` first).
- **Signing in** (`ai.ts`): OAuth 2.1 with PKCE (S256 only). `/mcp` without a token
  answers 401 with `WWW-Authenticate: Bearer resource_metadata=...`; the app reads
  `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server`,
  registers itself (`/oauth/register`, nothing stored: the client_id carries its name and return
  addresses), sends the user to `/oauth/authorize` and trades the one-time code at
  `/oauth/token`. Return addresses: only `https://claude.ai/api/mcp/auth_callback` (and the
  claude.com one) and apps on the user's own computer (`http://localhost` / `http://127.0.0.1`,
  any port, with a warning on the Allow page). Add another AI app's address to `RETURNS`.
- **Tokens**: random, only their SHA-256 is stored (`ai_grants`). Codes work once within 5 minutes (used twice, the connection
  ends); access tokens 30 days; refresh tokens change on every use. The one before the newest still works
  until the newest access token is used, because a slow wake-up of Render's free server can cut off
  the answer that carried it. A connection unused for 400 days ends. At most 200 tool calls per app
  per 10 minutes. Changing or resetting the password disconnects every app.
- **Render's free server sleeps** after 15 minutes; Claude waits only 10 seconds for the sign-in
  steps. Open Finlora in the browser first if connecting fails, then try again.

## Finlora as an app (phones and computers)

The browser makes an app of the website: its own icon, its own window (full screen on a phone), no app store, and always the
newest version. Nothing is downloaded, so **nothing warns**: the browser asks once whether to install Finlora, and that is all.

*Settings -> App* and the landing page (`#app`) have it for the device they are read on. For a phone, a computer shows a QR code
there that leads to **finlora-app.web.app/app** (`src/server/pages/get-app.ts`), without going past the landing page. Where the
camera can't read it, the same link goes to the phone by WhatsApp, or is copied. As long as the code is in view, that page keeps the
server awake, so that the phone doesn't have to wait. On a phone the landing page has the button at its top. Everywhere it is the same function that knows what each device needs: `installHere()` in `src/server/apps.ts`, with "Finlora as an app" in
`src/page/app.ts`.

- **Computer:** one button, *Install Finlora*. Chrome and Edge let a website ask for that at any time (`navigator.install()`, since
  version 158). In a browser that can't, the button says how it goes instead.
- **Android:** the same button. On a phone Chrome lets a website ask only once somebody has been there for half a minute and has
  touched it. Before that the button shows how it is done by hand, in two taps: ⋮ -> *Install and create shortcut* -> *Install*;
  and as soon as Chrome is ready, it says so.
- **Every other browser on Android** has *Install with Chrome*, which goes on there: the ones that Samsung, Xiaomi, OPPO, vivo,
  Infinix, Tecno and Huawei put on their phones, Opera, Edge, Firefox, and the ones inside other apps. An app is wrapped by the
  browser that installs it. Samsung's wrapping is made for an Android so old that
  [the phone blocks the app as unsafe](https://github.com/SamsungInternet/support/issues/123); Chrome's is
  [up to date](https://chromium.googlesource.com/chromium/src/+/main/chrome/android/webapk/shell_apk/BUILD.gn)
  (`target_sdk_version`). So these browsers get no manifest and offer nothing themselves (`besideChrome()`). Where Chrome doesn't
  open, or isn't there, `/app?here` says how to go on.
- **iPhone, iPad, Safari on a Mac:** Apple lets no website install itself, so there are two steps instead of a button: Share ->
  *Add to Home Screen*, with *Open as Web App* on, or *Add to Dock*. Inside another app it has to be opened in Safari first.
- The app opens the Dashboard, or the page to sign in (`start_url`), never the landing page.

How it works:

- `manifest.webmanifest` (English) and `manifest.id.webmanifest` (Indonesian): name, icons, colours, the
  three shortcuts behind a long press on the icon, and the pictures on the install screen
  (`assets/images/app/`, demo data only). Who has Finlora dark gets the same in dark colours (`manifest.dark.webmanifest`, made in
  `web.ts`): Chrome on Android paints the bar with the phone's own buttons in the `theme_color` of the installed app
  ([`getNavigationBarColor()`](https://chromium.googlesource.com/chromium/src/+/main/chrome/android/java/src/org/chromium/chrome/browser/webapps/WebappIntentDataProvider.java))
  and never asks the page. It looks once a day whether the manifest is another one, and changes the app while the phone charges on
  Wi-Fi. At once: `chrome://webapks` in Chrome on the phone, *Update Finlora*, then open the app and close it again (while the
  server is awake, or Chrome finds no manifest and forgets the request), or install it again.
- `sw.js`, the service worker, **stores no page**. It only steps in when a page can't come: while
  Render's free server wakes up (its answers then: 503 `hibernate-pending-wake`, 429
  `hibernate-rate-limited` or 502 `no-deploy`) or without internet, it shows Finlora's own screen, which
  opens the page by itself as soon as the server answers. Forms, files, the way back from Google, `/mcp`
  and `/health` never pass through it.
- On a device that stays signed in, that screen has *Write it down now*: an expense or income that Finlora
  saves by itself later (see *Nothing typed gets lost*).
- **It updates by itself.** Because nothing is stored, the next page after a deploy already is the new
  version (a style or script that has changed has a new address, `?v=...`); an app that was in the background for half
  an hour shows it without a tap, unless something is being typed. Nobody has to install it again.
- A new name or icon arrives by itself on Android (Chrome may ask first). An iPhone keeps the old ones until the app is
  removed from the Home Screen and added again (let waiting entries be saved first; the rest is on the server).
- No copy of anyone's money is kept on the phone, so looking at it needs the internet.
- An iPhone keeps the app's sign-in apart from Safari's, so sign in once inside the app (*Keep me signed
  in* is ticked there to begin with).
- To take the worker away, replace `sw.js` by one whose `activate` calls
  `self.registration.unregister()`; only deleting the file leaves the old one on people's phones.

## Windows app

A program of its own ([Electron](https://www.electronjs.org): the engine is inside, so neither Edge nor Chrome is opened). It
installs for one Windows user, without an administrator, and shows the website.

**The website doesn't offer it any more.** Browsers and Windows warn about every program that comes from a website without a paid
certificate, and even with one until enough people have installed it, from the start again with every new version
([Microsoft](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)). The app that the browser
makes needs none of that. The program goes on for whoever has it, and for the Microsoft Store, where nothing warns either.

- **It updates by itself.** Pages, numbers and new versions come from the website, so every new version of that is in the
  app at once. The program around them changes rarely and renews itself: open and signed in, it asks
  the website for news, fetches a newer `Finlora-Setup.exe`, checks the signature with `desktop/key.pub`, and
  installs it silently once its window is closed.
- **Sign in with Google** goes through the normal browser, because Google doesn't show its page inside
  programs. The website hands Google's answer to the app on the same computer, and only the window that
  asked can use it (`src/desktop/main.ts`, "The way to Google and back").
- **Building it:** `powershell -ExecutionPolicy Bypass -File desktop\build.ps1` makes
  `desktop/Finlora-Setup.exe` and `latest.json`; commit both. Needed after a change in `src/desktop/` or `desktop/`, and every
  few months for a newer Electron, whose engine gets security fixes like any browser; the script says how.
  Not more often: every build stays in the repository's history for good, about 93 MB each.
  The signing key stays in the Windows account that built it first and can't be copied out.
- **Only the program itself gets the file** (`pages/download.ts`); a browser is sent to the button. It is counted, 3 a day per
  person and 40 a month for everybody, because Render's free plan includes 5 GB of traffic a month and the file is almost 100 MB.
- `Finlora.exe --site=http://127.0.0.1:8090` shows a copy on the laptop instead, with a sign-in of its own.
  To remove the app: Windows *Settings -> Apps*; its sign-in goes with it, the notes stay on the server.
- **Beside Finote:** it has a folder, a sign-in, a shortcut and an ID of its own (`ID` in `main.ts`), so both can be installed.
  Its updates are signed for the name Finlora, so neither program takes an update meant for the other.

### Microsoft Store

From the Store Finlora installs without a warning: Microsoft signs it and renews it. It is the same program;
three things differ when it runs from there (`STORE` in `src/desktop/main.ts`): it doesn't renew itself, it keeps
its sign-in in a folder of its own, and Windows gives it its ID.

- **Making the package:** `powershell -ExecutionPolicy Bypass -File desktop\build.ps1 -Store` makes
  `desktop/build/Finlora.msix` (not committed). It needs Microsoft's Windows SDK.
- **Once:** reserve the name in Partner Center (*New product -> MSIX or PWA app*), copy the three values under
  *Product management -> Product identity* into `desktop/store/identity.local.json` (a copy of `identity.json`, which has
  only test values; not committed), make the package, upload it.
- **Later:** only a change of the program itself needs a new package, with a higher `version` in
  `desktop/package.json`. New versions of the website need nothing.
- The Store's rules that shaped this: a test account for the reviewers (10.3.1), consent before notes are stored
  (10.5.5, the line under the sign-in form, with the rules in `/terms`), a privacy policy (10.5.1, `/privacy`). Every fact on
  those two pages has to stay true to the code.

## Versions

The bottom of *Settings* shows the version, its release date, where it runs (*Website*, *App* for the
phone and Windows app, or *On this computer* for a local copy) and the commit. With every release, raise `VERSION` and
`RELEASED` in `src/server/config.ts` and the version in `package.json`, and add a line here.

| Version | Released    | What changed |
|---------|-------------|--------------|
| 2.8.1   | 3 Jan 2027  | **A page that is open comes over to a new version by itself**, on the phone as well: within seconds instead of up to half an hour. On a phone the version stands in the menu, beside the name. The tabs on a phone are equally wide. On Debts *I owe* and *Owed to me* have the colours of their sums, and the row below them (*Active*, *Settled*, *Cancelled*) is a quieter one |
| 2.8.0   | 2 Jan 2027  | **A debt is paid on Budgets itself**: *Pay* opens its form there, and the payment counts for the month of that card, also when its day is in another one. *Back* on a debt leads to the page somebody came from. **The way to a phone**: the QR code also works while the server sleeps (a page that is always awake waits for it and goes on), without a camera the link goes there by WhatsApp, and a phone has the button to install at the top of the landing page. **The bar with an Android phone's own buttons is dark** where Finlora is. The transactions of a category that is deleted can go to another one |
| 2.7.1   | 1 Jan 2027  | **Budgets are easier to tell apart**: a line between the month's sum and the budgets below it, and spending without a budget stands in a part of its own, *No budget yet* |
| 2.7.0   | 1 Jan 2027  | **Budgets begin with the month as a sum**: your money, account by account and with the salary to come, less what is still to pay, and what is left for food, also per day. Below it the budgets stand in three parts, one under the other: something left, *Limit*, and *Over*. What was spent in a category without a budget is there too, and a debt can be planned for a month. **The fee of a transfer** can come out of the account it goes to, as with GoPay and OVO. **Reports** draw the first days of a month as well, and compare a month that isn't over with the same days of the one before |
| 2.6.1   | 1 Jan 2027  | **Smoother on computers whose browser draws without the graphics chip**, because that is switched off or not possible there. The silk behind the sign-in card moves there as well now instead of standing still. A dialog opens with about twice as many pictures, and a change of page with three times as many. Everywhere else it looks and moves as before |
| 2.6.0   | 31 Dec 2026 | **Installing Finlora never warns.** On a computer nothing has to be downloaded any more: with *Install Finlora*, in *Settings -> App* and on the landing page, Chrome or Edge make the app themselves, with its own window and icon. The program for Windows, which browsers warned about, is no longer offered; whoever has it keeps it, and it still renews itself. On Android, whatever the brand, every other browser goes on in Chrome, because a phone can block what they make as unsafe (Samsung's does); and the button says when Chrome is ready |
| 2.5.0   | 31 Dec 2026 | **Finlora on a phone with one button**: the QR code leads to a small page of its own with *Install Finlora* on it, and the way on in the browser below. An iPhone gets two short steps instead, because Apple allows no such button. On a computer the long lists of steps are gone. The window on the landing page shows *Budgets* and *Savings goals* the way they look now |
| 2.4.0   | 31 Dec 2026 | **Rupiah with sen**: type a comma and the decimals follow (12.500,75); they show only where there are any. **Budgets** say how much money there is, how much of it is promised already and what is left to plan with; a budget at its limit moves below the others, and one over it to the very end. **Debts** are easy to tell apart: everybody has a colour of their own, and one line says who, what for and how much. The form for a repayment starts at 0. Signing up is one straight column again, and the dashed "New ..." boxes are gone: the button at the top does the same |
| 2.3.0   | 30 Dec 2026 | Signing in, signing up and a new password have **a card in the middle** now, on silk that flows in the logo's colours, with the gold coin on its edge. From one of these pages to the next only the card changes. **Everything that moves is smooth**, also on a screen that shows 120 pictures a second, and rests when nobody has touched the page for three minutes. The Windows app is new as well: its waiting screen and its installer wear the logo's colours, and its engine is the newest (Electron 45.8.3). Whoever has it gets that by itself |
| 2.2.0   | 29 Dec 2026 | **A new look**: Finlora wears its logo now, outside and inside. The gradient runs from green over blue to violet, and a gold coin marks where you are, today, and how far something has come. Signing in and signing up have new pages, the charts have the same colours, and the dark mode is a deep navy. *Money health* gives no score before there are income, spending and a week of notes, and says what is still missing; averages, no-spend days and comparisons count only from the first note. A tap on a day of the spending calendar tells what was spent, and an old or mistyped address has a page with a way back |
| 2.1.0   | 29 Dec 2026 | The inside of Finlora is TypeScript now as well, so everything is one language. Accounts, notes and the look are the same, and nobody has to sign in again. Pages come faster, what is saved elsewhere appears at once, and addresses are shorter (`/dashboard`; the old ones keep working). `npm run demo` shows Finlora on any computer, and tests that stay in the project check it after every change |
| 2.0.0   | 28 Dec 2026 | **Finlora**: the new version of Finote, a website of its own with its own accounts (see *Finlora and Finote*), a new name and a new logo. What is saved somewhere else now appears within half a second instead of up to five seconds. The scripts are written in TypeScript and are less than half as large. The landing page is new: the app itself at work in a window, and a coin that goes down the page with you. New next to the privacy policy: the terms of use. The Windows app stands beside Finote's |
| *Finote* | | *Up to here Finlora and Finote are the same program* |
| 1.11.0  | 26 Dec 2026 | Whoever signs in with Google no longer needs the Finote password to clear the data, delete the account or choose a new password: a check with Google is enough. Finote's own lists and calendar instead of the browser's, with icons, groups and a search; on a phone they come up from the bottom edge. Press a budget and its details open: what is left, six months against the limit and what the money went to, with *Edit* and *Remove* below. The command for Claude Code has its own *Copy* button |
| 1.10.1  | 25 Dec 2026 | The sign-in and sign-up pages say what people agree to; signing in fits the shortest phones without scrolling, and signing up scrolls less; English says good evening; the Windows app can also be packaged for the Microsoft Store (see *Microsoft Store*) |
| 1.10.0  | 24 Dec 2026 | Nothing is loaded again after saving, changing or deleting: figures, lists and charts change in place, and the page stays where it was. What is saved on another device, in another tab or by an AI app appears by itself within a few seconds. The side menu folds to its icons and opens again, and stays the way it was left. Another month and the report table fit the smallest phones |
| 1.9.1   | 24 Dec 2026 | Press an entry in *Transactions* and its details open, with *Edit* and *Delete* below (deposits, withdrawals, loans and payments can be edited now as well); what the Dashboard and Reports show leads to that entry or goal; no account can end up below zero, neither on the pages nor through an AI app, and the message offers to put the balance right; a first step for somebody who has just signed up; the drawings keep moving by themselves |
| 1.9.0   | 24 Dec 2026 | A fresher look on every page, with the same figures as before: blue for what there is (balance, net worth, forecast); small drawings beside the figures (the last days of an account, the last six months, the days left, shares); debts as cards; a whole card can be pressed, and an empty place at the end of a list offers to add one; a livelier front page. Text is easier to read in light and dark mode, sign-up fits on a laptop without scrolling, and a report always prints in the light look and without an empty page |
| 1.8.0   | 23 Dec 2026 | Nothing typed gets lost: a form keeps what is in it until it is saved, whatever happens (signed out, no signal, server asleep, page closed), waiting entries are saved by themselves and never twice, and an expense or income can be written down without a connection; a new version signs nobody out any more |
| 1.7.0   | 23 Dec 2026 | A real Windows app, downloaded from the website, instead of the Edge window: it renews itself and signs in with Google through the browser; lighter: nothing keeps moving while a page just stands there, and the next page is asked for while the mouse rests on its link; pages no longer slide sideways, and scroll only when something is out of view; the Hyperliquid form says which password it means |
| 1.6.0   | 23 Dec 2026 | Sign in with a username or email; accounts in 20 other countries' money and 16 kinds of crypto; the owner's Hyperliquid balance; net worth by month, money by account type and end-of-month estimate on the Dashboard; adapts to every screen size up to 4K; installs as an app on Android and iPhone, with a tidier phone layout; the desktop app opens the website, so it always is the same version and signs in with Google; no more 50/30/20 check (it doesn't fit larger amounts) |
| 1.5.0   | 22 Dec 2026 | *Clear all data* in Settings -> Security: start over like a new account |
| 1.4.1   | 21 Dec 2026 | Version in Settings; the desktop app shows the website's AI address |
| 1.4.0   | 21 Dec 2026 | AI apps (MCP): Claude reads and records your money; *Keep me signed in* until Sign out |
| 1.3.0   | 19 Dec 2026 | English and Indonesian; every sign-in opens the Dashboard |
| 1.2.0   | 18 Dec 2026 | Sign in with Google, privacy page, phone layout with a bottom tab bar |
| 1.1.0   | 9 Dec 2026  | Security hardening, Remember me, password reset by email code, short link |
| 1.0.0   | 2 Dec 2026  | Aurora redesign, dark mode, online on Render + Supabase |
