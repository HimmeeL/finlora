<?php
/**
 * Public landing page. Guests see Sign in / Get started; a signed-in user sees "Open dashboard".
 * Every figure is illustrative sample data (it never reads the user's finances).
 * Look: assets/css/landing.css. What moves: src/page/landing.ts, and the coin in src/page/coin.ts.
 * Without scripts, or with "reduce motion", everything stands there finished.
 */
require __DIR__ . '/app/bootstrap.php';

$user = current_user();
$signedIn = $user !== null;
$dash = url('pages/dashboard.php');
$signup = url('auth/signup.php');
$login = url('auth/login.php');

// One sample month: income = every flow added up.
$flows = [
    [t('Housing'), 1500000, '#9C4A7F'],
    [t('Food & drinks'), 1280000, '#E2569B'],
    [t('Bills'), 735000, '#DDB521'],
    [t('Transport'), 410000, '#84B814'],
    [t('Shopping'), 310000, '#16A08A'],
    [t('You keep'), 3265000, '#1E7F5C'],
];
$income = array_sum(array_column($flows, 1));

$heat = [0, 1, 0, 2, 1, 0, 3, 1, 0, 1, 4, 0, 1, 2, 0, 1, 1, 0, 2, 3, 1, 0, 0, 1, 2, 1, 0, 1];
$steps = [
    ['user-plus', t('Create your account'), t('Name, email, password. A Cash account and everyday categories are ready for you.')],
    ['pencil', t('Write down what happens'), t('Add your accounts, then record income, spending and transfers as they happen.')],
    ['chart-arcs', t('See where it goes'), t('Budgets, goals and reports fill themselves in from what you recorded.')],
];

/** A heading: a word with a hyphen in it ("lama-lama") never breaks there. */
$heading = static fn (string $text): string => preg_replace('/[^\s<>]+-[^\s<>]+/u', '<span class="nowrap">$0</span>', te($text));

// ---- The headline: the o of "coin" is a coin --------------------------------------------------------------
$coinWord = t('coin');
$sentence = t('Make every {coin} count.');
[$before, $after] = array_map('trim', explode('{coin}', $sentence, 2) + ['', '']);
$rise = 0;
$word = static function (string $text, string $class = '') use (&$rise): string {
    return '<span class="lp-word' . $class . '" style="--n:' . $rise++ . '"><b>' . e($text) . '</b></span>';
};
[$c, $in] = explode('o', $coinWord, 2) + ['', ''];
$headline = '<span class="lp-title__line">' . implode(' ', array_map($word, preg_split('/\s+/u', $before))) . '</span> '
    . '<span class="lp-title__line"><span class="nowrap">' . $word($c, ' lp-word--a') . '<i class="lp-o" data-dock="word"><img src="' . asset('images/landing/coin.webp') . '" width="320" height="320" alt="" fetchpriority="high"></i>' . $word($in, ' lp-word--b') . '</span> '
    . implode(' ', array_map($word, preg_split('/\s+/u', $after))) . '</span>';

// ---- Finlora using itself, in the window under the headline (src/page/show.ts): real pages with sample data ---
$show = static fn (string $kind): string => asset('show/' . lang() . '-' . $kind . '.js');
$first = static fn (string $kind): string => asset('images/landing/app-' . lang() . '-' . $kind . '.webp');
$chapters = [
    [t('At a glance'), t('Your balance, and what is left')],
    [t('Write it down'), t('Lunch, saved in seconds')],
    [t('Budgets'), t('How much, and until when')],
    [t('Savings goals'), t('Set aside, closer to Bali')],
    [t('Reports'), t('Where it all went')],
];

// ---- Four ways to write something down: the screens on the phone --------------------------------------------
$entry = static fn (string $icon, string $color, string $name, string $small, string $amount, string $class = ''): string
    => '<div class="ph-row' . $class . '"><i class="ti ti-' . $icon . ' c-' . $color . '"></i><span>' . $name . '<small>' . $small . '</small></span><b class="num">' . $amount . '</b></div>';
$lunch = $entry('tools-kitchen-2', 'pink', te('Lunch'), 'GoPay', '-' . e(money(35000)), ' is-new');
$older = $entry('coffee', 'pink', te('Iced coffee'), 'GoPay', '-' . e(money(18000)))
    . $entry('basket', 'lime', te('Groceries'), 'BCA', '-' . e(money(142500)))
    . $entry('cash', 'green', te('Part-time work'), 'BCA', '+' . e(money(1250000)), ' is-in');
$screens = [
    '<div class="ph-form"><h4>' . te('New transaction') . '</h4>'
        . '<div class="ph-seg"><b>' . te('Expense') . '</b><span>' . te('Income') . '</span><span>' . te('Transfer') . '</span></div>'
        . '<small>' . te('Amount') . '</small><div class="ph-amount">Rp <b data-type>35.000</b></div>'
        . '<div class="ph-chips"><i>+10 rb</i><i>+25 rb</i><i>+50 rb</i></div>'
        . '<small>' . te('Account') . '</small><div class="ph-field" data-fill><span>GoPay</span></div>'
        . '<small>' . te('Category') . '</small><div class="ph-field" data-fill><span>' . te('Food & drinks') . '</span></div>'
        . '<div class="ph-save" data-press>' . icon('check') . ' ' . te('Save') . '</div></div>'
        . '<div class="ph-toast" data-toast>' . icon('circle-check') . ' ' . te('Expense of {amount} saved.', ['amount' => money(35000)]) . '</div>',
    '<div class="ph-chat"><h4>' . icon('sparkles') . ' ' . te('Your AI') . '</h4>'
        . '<p class="ph-me" data-show>' . te('Lunch 35k, paid with GoPay') . '</p>'
        . '<p class="ph-ai ph-dots" data-dots><i></i><i></i><i></i></p>'
        . '<p class="ph-ai" data-show>' . te('Done. It is in Food & drinks.') . '</p>'
        . '<div data-show>' . $lunch . '</div>'
        . '<div class="ph-ask">' . te('Write a message') . icon('arrow-up') . '</div></div>',
    '<div class="ph-list"><div class="ph-net" data-net><span>' . icon('wifi-off') . ' ' . te('No connection') . '</span><span>' . icon('wifi') . ' ' . te('Connected again') . '</span></div>'
        . '<h4>' . te('Recent activity') . '</h4>'
        . $entry('parking', 'blue', te('Parking'), '<em>' . icon('clock') . ' ' . te('Waiting on this device') . '</em><em>' . icon('check') . ' ' . te('Saved') . '</em>', '-' . e(money(5000)), ' is-new is-waiting')
        . $lunch . $older . '</div>',
    '<div class="ph-list"><div class="ph-total"><small>' . te('Total balance') . '</small><b class="num">' . e(money(18465000)) . '</b></div>'
        . '<h4>' . te('Recent activity') . '</h4>' . $lunch . $older . '</div>',
];
$phone = static fn (int $n): string => '<div class="ph" data-screen="' . $n . '"><div class="ph-bar"><span>12.30</span><span>' . icon('antenna-bars-5') . icon('wifi') . icon('battery-3') . '</span></div>' . $screens[$n] . '</div>';
$ways = [
    ['keyboard', t('Type it in seconds'), t('One button on every page, one-tap amounts, and the N key when you are on a laptop.')],
    ['sparkles', t('Or just tell your AI'), t('Connect Claude once. After that one sentence is enough, and the entry is in Finlora.')],
    ['wifi-off', t('No signal? No problem'), t('What you type stays on your device and is saved by itself once you are connected again.')],
    ['devices', t('There on every screen'), t('Save it on your phone and it appears on your laptop, without a refresh.')],
];

// ---- Other money (HYPE is only for its owner's balance, see app/hyperliquid.php) ------------------------------
$signs = ['IDR' => 'Rp', 'USD' => '$', 'SGD' => 'S$', 'MYR' => 'RM', 'EUR' => '€', 'GBP' => '£', 'JPY' => '¥', 'CNY' => '元', 'KRW' => '₩', 'TWD' => 'NT', 'HKD' => 'H$', 'THB' => '฿', 'PHP' => '₱',
    'VND' => '₫', 'INR' => '₹', 'SAR' => 'SR', 'AED' => 'Dh', 'AUD' => 'A$', 'NZD' => 'N$', 'CAD' => 'C$', 'CHF' => 'Fr', 'BTC' => '₿', 'ETH' => 'Ξ'];
$money = array_diff_key(CURRENCIES, ['HYPE' => 1]);
$strip = static function (array $codes) use ($signs, $money): string {
    $h = '';
    foreach ($codes as $i => $code) {
        $h .= '<span class="lp-cur"><i class="c-' . ['green', 'blue', 'pink', 'violet', 'amber', 'teal'][$i % 6] . '">' . e($signs[$code] ?? mb_substr($code, 0, 1)) . '</i><b>' . e($code) . '</b>' . te($money[$code]['label']) . '</span>';
    }
    return '<div class="lp-strip__row"><div>' . $h . '</div><div>' . $h . '</div></div>';
};

html_head(t('Personal finance, made clear'), ['styles' => ['css/landing.css']]);
?>
<body class="lp-body">
<script nonce="<?= csp_nonce() ?>">
    document.documentElement.classList.add('lp-js');
    document.addEventListener('DOMContentLoaded', () => { if (!window.FinloraLanding) document.documentElement.classList.remove('lp-js'); });   // landing.ts did not arrive: the page stands there finished
</script>
<a class="lp-skip btn btn-primary btn-sm" href="#main"><?= te('Skip to content') ?></a>

<header class="lp-nav" id="top">
    <div class="lp-nav__pill">
        <?= brand_html('#top', 'brand lp-brand') ?>
        <nav class="lp-nav__links" aria-label="<?= te('Page sections') ?>">
            <a href="#features"><?= te('Features') ?></a>
            <a href="#simulator"><?= te('Simulator') ?></a>
            <a href="#how"><?= te('How it works') ?></a>
            <a href="#app"><?= te('App') ?></a>
        </nav>
        <div class="lp-nav__actions">
            <?= lang_switch_html('lp-hide-sm') ?>
            <?php if ($signedIn): ?>
                <a class="lp-btn lp-btn--sm" href="<?= $dash ?>"><?= te('Open dashboard') ?></a>
            <?php else: ?>
                <a class="btn btn-ghost lp-hide-sm" href="<?= $login ?>"><?= te('Sign in') ?></a>
                <a class="lp-btn lp-btn--sm" href="<?= $signup ?>"><?= te('Get started') ?></a>
            <?php endif; ?>
            <div class="dropdown lp-show-sm">
                <button type="button" class="btn btn-ghost btn-icon" data-dropdown aria-expanded="false" aria-label="<?= te('Open menu') ?>"><?= icon('menu-2') ?></button>
                <div class="dropdown__menu">
                    <a class="dropdown__item" href="#features"><?= icon('layout-grid') ?> <?= te('Features') ?></a>
                    <a class="dropdown__item" href="#simulator"><?= icon('calculator') ?> <?= te('Simulator') ?></a>
                    <a class="dropdown__item" href="#how"><?= icon('list-numbers') ?> <?= te('How it works') ?></a>
                    <a class="dropdown__item" href="#app"><?= icon('device-mobile') ?> <?= te('App') ?></a>
                    <?php if (!$signedIn): ?><div class="dropdown__sep"></div><a class="dropdown__item" href="<?= $login ?>"><?= icon('login-2') ?> <?= te('Sign in') ?></a><?php endif; ?>
                    <div class="dropdown__sep"></div>
                    <div class="dropdown__lang"><span><?= icon('language') ?> <?= te('Language') ?></span><?= lang_switch_html() ?></div>
                </div>
            </div>
        </div>
        <i class="lp-nav__line" aria-hidden="true"></i>
    </div>
</header>

<main id="main" tabindex="-1">
    <section class="lp-hero">
        <div class="lp-sky" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
        <div class="lp-float" aria-hidden="true">
            <div><div class="lp-float__c lp-float__c--worth">
                <span><?= te('Net worth') ?></span><b class="num"><?= e(money(28945500)) ?></b>
                <?= spark_line([18.2, 19.1, 18.7, 20.4, 21.9, 21.5, 23.8, 24.6, 26.9, 28.9]) ?>
            </div></div>
            <div><div class="lp-float__c lp-float__c--budget">
                <span><?= te('Food & drinks') ?><b>64%</b></span>
                <i><em></em></i>
            </div></div>
            <div><div class="lp-float__c lp-float__c--goal">
                <div class="ring ring--icon c-teal" style="--p:60"><?= icon('device-laptop') ?></div>
                <div><span><?= te('New laptop') ?></span><b class="num"><?= e(money(6000000)) ?></b></div>
            </div></div>
            <div><div class="lp-float__c lp-float__c--debt">
                <em>R</em>
                <div><span><?= te('Rani owes you') ?></span><b class="num">+<?= e(money(150000)) ?></b></div>
            </div></div>
        </div>
        <div class="lp-container lp-hero__copy">
            <h1><span class="sr-only"><?= e(strtr($sentence, ['{coin}' => $coinWord])) ?></span><span class="lp-title" aria-hidden="true"><?= $headline ?></span></h1>
            <p><?= te('Accounts, budgets, savings goals and debts in one calm place. You write it down, Finlora does the math.') ?></p>
            <div class="lp-hero__ctas">
                <?php if ($signedIn): ?>
                    <a class="lp-btn" href="<?= $dash ?>"><?= te('Open dashboard') ?> <?= icon('arrow-right') ?></a>
                    <a class="lp-btn lp-btn--glass" href="#tour" data-tour><?= te('See it in action') ?> <?= icon('arrow-down') ?></a>
                    <span class="text-2 lp-hero__who"><?= t('Signed in as {name}', ['name' => '<strong>' . e($user['fullname']) . '</strong>']) ?></span>
                <?php else: ?>
                    <a class="lp-btn" href="<?= $signup ?>"><?= te('Get started') ?> <?= icon('arrow-right') ?></a>
                    <a class="lp-btn lp-btn--glass" href="#tour" data-tour><?= te('See it in action') ?> <?= icon('arrow-down') ?></a>
                <?php endif; ?>
            </div>
        </div>
        <div class="lp-container">
            <figure class="lp-show" id="tour" data-show="<?= asset('js/show.js') ?>" data-styles="<?= asset('css/show.css') ?>" data-wide="<?= $show('wide') ?>" data-tall="<?= $show('tall') ?>">
                <div class="lp-show__box">
                    <div class="lp-show__frame">
                        <div class="lp-show__bar" aria-hidden="true"><img src="<?= asset('images/favicon.svg') ?>" width="16" height="16" alt="">Finlora<span><i></i><i></i><i></i></span></div>
                        <div class="lp-show__screen" role="img" aria-label="<?= te('Finlora in use, with sample data') ?>">
                            <picture><source media="(max-width: 45em)" srcset="<?= $first('tall') ?>" width="780" height="1560"><img src="<?= $first('wide') ?>" width="1600" height="1000" alt="" fetchpriority="high"></picture>
                        </div>
                    </div>
                </div>
                <figcaption>
                    <ol class="lp-chapters">
                        <?php foreach ($chapters as $i => [$name, $text]): ?>
                            <li><button type="button" data-chapter="<?= $i ?>"><i aria-hidden="true"><em></em></i><b><?= e($name) ?></b><span><?= e($text) ?></span></button></li>
                        <?php endforeach; ?>
                    </ol>
                    <small><?= te('This is Finlora itself, with sample data') ?></small>
                </figcaption>
            </figure>
        </div>
    </section>

    <section class="lp-section" aria-labelledby="flow-title">
        <div class="lp-container">
            <div class="lp-head" data-reveal>
                <h2 id="flow-title"><?= $heading('Follow your money for a month') ?></h2>
                <p><?= te('One income, six ways to go. The last one is what you keep.') ?></p>
            </div>
            <figure class="lp-flow" data-reveal data-draw>
                <figcaption class="lp-flow__head">
                    <span><strong><?= te('One month of money') ?></strong><small><?= te('Sample data') ?></small></span>
                    <span class="lp-flow__in"><small><?= te('Income') ?></small><strong class="num"><?= e(money($income)) ?></strong></span>
                </figcaption>
                <?= flow_html($flows) ?>
                <i class="lp-dock lp-dock--in" data-dock="in" aria-hidden="true"></i><i class="lp-dock lp-dock--keep" data-dock="keep" aria-hidden="true"></i>
            </figure>
        </div>
    </section>

    <section class="lp-section lp-ways" aria-labelledby="ways-title">
        <div class="lp-container">
            <div class="lp-head" data-reveal>
                <h2 id="ways-title"><?= $heading('Write it down, your way') ?></h2>
                <p><?= te('It takes seconds, wherever you are.') ?></p>
            </div>
            <div class="lp-ways__in">
                <ol class="lp-ways__steps">
                    <?php foreach ($ways as $i => [$ico, $name, $text]): ?>
                        <li data-way-step="<?= $i ?>"<?= $i === 0 ? ' class="is-on"' : '' ?>>
                            <div><?= icon($ico) ?><h3><?= $heading($name) ?></h3><p><?= e($text) ?></p></div>
                            <div class="lp-ways__own lp-ways__own--<?= $i ?>" aria-hidden="true"><div class="lp-phone"><?= $phone($i) ?></div></div>
                        </li>
                    <?php endforeach; ?>
                </ol>
                <div class="lp-ways__stage" data-stage="0" aria-hidden="true">
                    <div class="lp-ways__light"><i></i><i></i><i></i><i></i></div>
                    <div class="lp-laptop">
                        <div class="lp-laptop__screen">
                            <div class="lp-laptop__side"><img src="<?= asset('images/favicon.svg') ?>" width="20" height="20" alt="" loading="lazy"><i></i><i></i><i></i><i></i></div>
                            <div class="lp-laptop__page"><div class="ph-total"><small><?= te('Total balance') ?></small><b class="num"><?= e(money(18465000)) ?></b></div><h4><?= te('Recent activity') ?></h4><?= $lunch . $older ?></div>
                        </div>
                        <div class="lp-laptop__foot"></div>
                    </div>
                    <div class="lp-phone lp-phone--stage"><?php for ($i = 0; $i < 4; $i++) { echo $phone($i); } ?></div>
                    <i class="lp-dock lp-dock--phone" data-dock="phone"></i>
                </div>
            </div>
        </div>
    </section>

    <section class="lp-section" id="features" aria-labelledby="features-title">
        <div class="lp-container">
            <div class="lp-head" data-reveal>
                <h2 id="features-title"><?= $heading('Everything your money touches') ?></h2>
                <p><?= te('What came in, what went out, where it sits now and what is coming next.') ?></p>
            </div>
            <div class="lp-bento">
                <article class="lp-tile lp-tile--accounts" data-reveal>
                    <div class="lp-tile__text"><h3><?= te('All your accounts, one balance') ?></h3><p><?= te('Bank, e-wallet, cash and investments. Every balance is worked out from its own history.') ?></p></div>
                    <div class="lp-cards" data-shuffle aria-hidden="true">
                        <div class="lp-cards__c lp-cards__c--lime" data-at="0"><span><?= icon('cash') ?> <?= te('Cash') ?></span><b class="num"><?= e(money(650000)) ?></b><?= spark_line([7.1, 6.2, 8.4, 7.7, 6.9, 5.2, 8.8, 8.1, 7.5, 6.5]) ?></div>
                        <div class="lp-cards__c lp-cards__c--pink" data-at="1"><span><?= icon('device-mobile') ?> GoPay</span><b class="num"><?= e(money(865000)) ?></b><?= spark_line([3.2, 5.9, 4.8, 4.1, 7.6, 6.9, 5.8, 9.7, 9.1, 8.6]) ?></div>
                        <div class="lp-cards__c lp-cards__c--blue" data-at="2"><span><?= icon('building-bank') ?> BCA</span><b class="num"><?= e(money(16950000)) ?></b><?= spark_line([9.2, 9.0, 8.1, 7.6, 14.9, 14.2, 13.1, 12.7, 12.2, 17.6, 17.1, 16.9]) ?></div>
                    </div>
                </article>

                <article class="lp-tile lp-tile--health" data-reveal>
                    <div class="lp-gauge" aria-hidden="true">
                        <svg viewBox="0 0 200 116"><defs><linearGradient id="gg"><stop stop-color="#E89AC0"/><stop offset=".5" stop-color="#C9DE6A"/><stop offset="1" stop-color="#1E9A6B"/></linearGradient></defs>
                            <path d="M14 104a86 86 0 0 1 172 0" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="18" stroke-linecap="round"/>
                            <path class="lp-gauge__arc" pathLength="100" d="M14 104a86 86 0 0 1 172 0" fill="none" stroke="url(#gg)" stroke-width="18" stroke-linecap="round"/></svg>
                        <b class="num" data-count>82</b>
                    </div>
                    <div class="lp-tile__text"><h3><?= te('Money health score') ?></h3><p><?= te('Saving rate, budgets, emergency cushion and debts in one number, with a tip for each.') ?></p></div>
                </article>

                <article class="lp-tile lp-tile--goal" data-reveal>
                    <div class="lp-ring" aria-hidden="true"><svg viewBox="0 0 120 120"><defs><linearGradient id="gr" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#16A08A"/><stop offset="1" stop-color="#2D8CF0"/></linearGradient></defs><circle cx="60" cy="60" r="50"/><circle class="lp-ring__v" pathLength="100" cx="60" cy="60" r="50"/></svg><i class="ti ti-device-laptop"></i><b class="num"><span data-count>60</span>%</b></div>
                    <div class="lp-tile__text"><h3><?= te('Savings goals') ?></h3><p><?= te('Give it a target and a date. Finlora tells you how much to put aside each month.') ?></p></div>
                </article>

                <article class="lp-tile lp-tile--budget" data-reveal>
                    <div class="lp-tile__text"><h3><?= te('Budgets that answer back') ?></h3><p><?= te('What is spent, what is left and how much a day you can still use.') ?></p></div>
                    <div class="lp-bars" aria-hidden="true">
                        <?php foreach ([[t('Food & drinks'), 64], [t('Transport'), 91], [t('Shopping'), 41]] as $i => [$nm, $p]): ?>
                            <div<?= $p > 80 ? ' class="is-near"' : '' ?>><span><?= e($nm) ?><b class="num"><span data-count><?= $p ?></span>%</b></span><i><em style="--w:<?= $p ?>%;--i:<?= $i ?>"></em></i></div>
                        <?php endforeach; ?>
                    </div>
                </article>

                <article class="lp-tile lp-tile--cal" data-reveal>
                    <div class="lp-heat" aria-hidden="true"><?php foreach ($heat as $i => $l): ?><i data-l="<?= $l ?>" style="--i:<?= $i ?>"></i><?php endforeach; ?></div>
                    <div class="lp-tile__text"><h3><?= te('Spending calendar') ?></h3><p><?= te('Spot expensive days and celebrate the no-spend ones.') ?></p></div>
                </article>

                <article class="lp-tile lp-tile--ahead" data-reveal>
                    <div class="lp-tile__text"><h3><?= te('See the end of the month early') ?></h3><p><?= te('From your balance, what is planned and what you usually spend, Finlora estimates how the month ends.') ?></p></div>
                    <div class="lp-ahead" aria-hidden="true">
                        <svg viewBox="0 0 480 150"><defs><linearGradient id="ga" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#2590E0" stop-opacity=".32"/><stop offset="1" stop-color="#2590E0" stop-opacity="0"/></linearGradient></defs>
                            <path class="lp-ahead__area" fill="url(#ga)" d="M0 96C28 96 34 30 62 32S108 70 140 74 176 92 206 94 246 64 274 66 304 82 318 84V150H0Z"/>
                            <path class="lp-ahead__line" pathLength="100" d="M0 96C28 96 34 30 62 32S108 70 140 74 176 92 206 94 246 64 274 66 304 82 318 84"/>
                            <path class="lp-ahead__next" d="M318 84C352 88 372 104 402 106S446 112 470 114"/>
                            <circle class="lp-ahead__now" cx="318" cy="84" r="7"/><circle class="lp-ahead__end" cx="470" cy="114" r="6"/></svg>
                        <span class="lp-ahead__tag"><small><?= te('End of the month') ?></small><b class="num">≈ <?= e(money(17800000)) ?></b></span>
                    </div>
                </article>

                <article class="lp-tile lp-tile--debt" data-reveal>
                    <div class="lp-tile__text"><h3><?= te('Debts and receivables') ?></h3><p><?= te('Partial payments, due dates and what is still left, for both sides.') ?></p></div>
                    <div class="lp-people" aria-hidden="true">
                        <div><b>R</b><span><?= te('Rani owes you') ?><small><?= te('Due in 3 days') ?></small></span><em class="text-income"><?= e(money(150000)) ?></em></div>
                        <div><b>D</b><span><?= te('You owe Dimas') ?><small><?= te('2 of 3 paid') ?></small></span><em class="text-expense"><?= e(money(200000)) ?></em></div>
                    </div>
                </article>

                <article class="lp-tile lp-tile--money" data-reveal>
                    <div class="lp-tile__text"><h3><?= te('Dollars, yen, Bitcoin: one total') ?></h3><p><?= te('Keep an account in its own currency. Finlora shows what it is worth in rupiah today.') ?></p></div>
                    <div class="lp-strip" aria-hidden="true"><?= $strip(array_slice(array_keys($money), 0, 18)) . $strip(array_slice(array_keys($money), 18)) ?></div>
                </article>
            </div>
        </div>
    </section>

    <section class="lp-section" id="simulator" aria-labelledby="sim-title">
        <div class="lp-container">
            <div class="lp-sim" data-reveal>
                <div class="lp-sim__copy">
                    <h2 id="sim-title"><?= $heading('A little each month adds up') ?></h2>
                    <p><?= te('Drag to see what a year of saving looks like.') ?></p>
                    <label for="lp-range"><?= te('Every month') ?> <output for="lp-range" data-sim-month><?= e(money(1000000)) ?></output></label>
                    <input class="lp-range" id="lp-range" type="range" min="100000" max="2000000" step="100000" value="1000000">
                    <p class="lp-sim__note" data-sim-note aria-live="polite"><?= te('A {price} laptop in {n} months.', ['price' => money(10000000), 'n' => 10]) ?></p>
                </div>
                <div class="lp-sim__chart">
                    <div class="lp-sim__sum"><span><?= te('After 12 months') ?></span><strong class="num" data-sim-year><?= e(money(12000000)) ?></strong>
                        <small><img src="<?= asset('images/landing/coin.webp') ?>" width="320" height="320" alt="" loading="lazy"> = <?= e(money(500000)) ?></small></div>
                    <div class="lp-stacks" aria-hidden="true"><b><span><?= icon('device-laptop') ?> <?= e(money(10000000)) ?></span></b><?php for ($i = 1; $i <= 12; $i++): ?><i data-m="<?= $i ?>" style="--c:<?= $i ?>;--i:<?= $i ?>"><em></em></i><?php endfor; ?></div>
                    <i class="lp-dock lp-dock--stack" data-dock="stack" aria-hidden="true"></i>
                </div>
            </div>
        </div>
    </section>

    <section class="lp-section" id="how" aria-labelledby="how-title">
        <div class="lp-container">
            <div class="lp-head" data-reveal>
                <h2 id="how-title"><?= $heading('Ready in three steps') ?></h2>
                <p><?= te('No bank connection and no spreadsheet.') ?></p>
            </div>
            <ol class="lp-steps">
                <?php foreach ($steps as $i => [$ico, $title, $body]): ?>
                    <li data-reveal style="--d:<?= $i ?>"><span class="lp-steps__dot" aria-hidden="true"><?= icon($ico) ?></span><h3><?= e($title) ?></h3><p><?= e($body) ?></p></li>
                <?php endforeach; ?>
                <li class="lp-steps__line" aria-hidden="true"><i></i><b class="lp-dock lp-dock--from" data-dock="from"></b><b class="lp-dock lp-dock--to" data-dock="to"></b></li>
            </ol>
        </div>
    </section>

    <section class="lp-section" id="app" aria-label="<?= te('Finlora as an app') ?>">
        <div class="lp-container">
            <?php $windows = visitor_device() === 'windows' && windows_app(); if ($windows): ?>
            <div class="lp-app lp-app--windows only-browser" data-reveal>
                <div class="lp-app__copy">
                    <h2><?= $heading('Finlora for Windows') ?></h2>
                    <p><?= te('A program of its own: it opens from the Start menu, stays signed in, and always shows the newest Finlora.') ?></p>
                    <?= windows_app_html('lp-btn') ?>
                </div>
                <div class="lp-app__window" data-lean aria-hidden="true">
                    <div><img src="<?= asset('images/favicon.svg') ?>" width="16" height="16" alt="" loading="lazy">Finlora</div>
                    <img src="<?= asset('images/app/window-' . lang() . '.webp') ?>" width="1600" height="1000" alt="" loading="lazy">
                </div>
            </div>
            <?php endif; ?>
            <div class="lp-app" data-reveal>
                <div class="lp-app__copy">
                    <h2><?= $heading('Finlora on your phone') ?></h2>
                    <p><?= te('The same Finlora with its own icon, full screen, and always the newest version. No app store needed.') ?></p>
                    <?php if (on_phone()): ?>
                    <div class="only-browser" data-install hidden><button type="button" class="lp-btn"><?= icon('download') ?> <?= te('Install Finlora') ?></button></div>
                    <?= install_steps_html() ?>
                    <?php else: ?>
                    <div class="scan">
                        <img src="<?= asset('images/app/qr.svg') ?>" width="132" height="132" alt="<?= te('QR code for {site}', ['site' => FINOTE_LINK]) ?>">
                        <p><strong><?= te('Point your phone\'s camera at this code') ?></strong><br><?= t('or type {site} in your phone\'s browser.', ['site' => '<strong class="nowrap">' . FINOTE_LINK . '</strong>']) ?></p>
                    </div>
                    <?= install_steps_html() ?>
                    <?php if (!$windows): ?><div class="only-browser" data-install hidden><button type="button" class="lp-btn lp-btn--sm lp-btn--glass"><?= icon('download') ?> <?= te('Install on this computer') ?></button></div><?php endif; ?>
                    <?php endif; ?>
                </div>
                <div class="lp-app__phone" data-lean aria-hidden="true"><img src="<?= asset('images/app/phone-1-' . lang() . '.webp') ?>" width="780" height="1560" alt="" loading="lazy"></div>
            </div>
        </div>
    </section>

    <section class="lp-container lp-cta-wrap" aria-labelledby="cta-title">
        <div class="lp-cta" data-reveal>
            <canvas class="lp-pile" data-pile data-f="<?= asset('images/landing/coin.webp') ?>" data-rp="<?= asset('images/landing/coin-rp.webp') ?>" aria-hidden="true"></canvas>
            <div class="lp-cta__sign" aria-hidden="true">
                <svg viewBox="88 80 336 352"><path fill="#fff" d="M112,212a124,124 0 0 1 124,-124H386a14,14 0 0 1 14,14a100,100 0 0 1 -100,100H230a24,24 0 0 0 -24,24V410a14,14 0 0 1 -14,14a80,80 0 0 1 -80,-80Z"/><circle cx="292" cy="288" r="57"/></svg>
                <i class="lp-dock lp-dock--sign" data-dock="sign"><img src="<?= asset('images/landing/coin.webp') ?>" width="320" height="320" alt="" loading="lazy"></i>
            </div>
            <h2 id="cta-title"><?= te($signedIn ? 'Pick up where you left off' : 'Start with your first coin') ?></h2>
            <p><?= te($signedIn ? 'Your accounts, budgets and goals are waiting for you.' : 'Setting up takes about a minute.') ?></p>
            <div class="lp-hero__ctas">
                <?php if ($signedIn): ?>
                    <a class="lp-btn lp-btn--white" href="<?= $dash ?>"><?= te('Open dashboard') ?> <?= icon('arrow-right') ?></a>
                <?php else: ?>
                    <a class="lp-btn lp-btn--white" href="<?= $signup ?>"><?= te('Create your account') ?></a>
                    <a class="lp-btn lp-btn--clear" href="<?= $login ?>"><?= te('Sign in') ?></a>
                <?php endif; ?>
            </div>
        </div>
    </section>
</main>

<footer class="lp-footer">
    <div class="lp-container lp-footer__inner">
        <?= brand_html('#top', 'brand lp-brand') ?>
        <p>© <?= e(date('Y')) ?> Finlora · <a class="lp-footer__link" href="<?= url('terms.php') ?>"><?= te('Terms') ?></a> · <a class="lp-footer__link" href="<?= url('privacy.php') ?>"><?= te('Privacy') ?></a></p>
    </div>
</footer>

<?php render_shared_overlays(); ?>
<script src="<?= asset('js/app.js') ?>"></script>
<script src="<?= asset('js/coin.js') ?>"></script>
<script src="<?= asset('js/landing.js') ?>"></script>
</body>
</html>
