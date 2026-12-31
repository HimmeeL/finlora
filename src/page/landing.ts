/*
 * Finlora landing page: everything that moves on it. (coin.ts draws the coin, app.ts keeps the beat for what moves by itself.)
 * Each part stands alone: { find its elements; leave if they are not there; ... }. With "reduce motion" the page stands still
 * and finished.
 */
import { chip, chipWorks, picture, taken } from './lib/chip';
import { $, $$, target, write } from './lib/dom';

/** The coin on its way: where (x, y, radius), how it is turned, and how much it plays by itself (0 to 1). */
interface Pose { x: number; y: number; r: number; spin: number; tilt: number; idle: number }
/** Where it is at a scroll position s; arc: how high it hops on its way there. */
interface Place extends Pose { s: number; arc?: number }
/** A coin of the pile at the end. (qx, qy): where it was a moment ago; lies: for how long it has been lying. */
interface Coin { x: number; y: number; qx: number; qy: number; lies: number; r: number; vx: number; vy: number; a: number; va: number; face: HTMLImageElement }
type Wait = (ms: number) => Promise<void>;

(function () {
    'use strict';
    const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const WIDE = matchMedia('(min-width: 60.0625em)');   // the page has a margin for the coin, the phone stands beside the text
    const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
    const soft = (u: number) => u * u * (3 - 2 * u);
    const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize);
    const skyCanvas = document.createElement('canvas'), skyLine = CALM ? null : chip(skyCanvas, false);   // the line to the graphics chip for the sky
    if (!CALM) chipWorks(!!skyLine);
    const NO_CHIP = !CALM && !skyLine;   // the processor paints this page: the window below stands upright and waits for a click

    // ---- What comes into sight ------------------------------------------------------------------------------
    // Runs once per element: .is-visible (landing.css), then whatever else is waiting for it.
    const waiting = new Map<number, { todo: Map<Element, (() => void)[]>; io: IntersectionObserver }>();
    const whenSeen = (el: Element | null, then: () => void, part = .12) => {
        if (!el) return;
        if (!('IntersectionObserver' in window) || CALM) { then(); return; }
        if (!waiting.has(part)) {
            waiting.set(part, { todo: new Map(), io: new IntersectionObserver((seen) => seen.forEach((s) => {
                const { todo, io } = waiting.get(part)!;
                if (!s.isIntersecting) return;
                io.unobserve(s.target);
                todo.get(s.target)!.forEach((f) => f());
                todo.delete(s.target);
            }), { threshold: part, rootMargin: '0px 0px -6% 0px' }) });
        }
        const { todo, io } = waiting.get(part)!;
        todo.set(el, [...(todo.get(el) || []), then]);
        io.observe(el);
    };
    $$('[data-reveal]').forEach((el) => whenSeen(el, () => el.classList.add('is-visible'), el.matches('[data-draw]') ? .3 : .12));

    /** on(true) while the element is on the screen, on(false) while it is not. */
    const whileSeen = (el: Element, on: (seen: boolean) => void, part = 0) => new IntersectionObserver((s) => on(s[s.length - 1].isIntersecting), { threshold: part }).observe(el);

    // ---- One look at the scroll position per picture, for everything that follows it ------------------------------
    const followers: ((y: number, h: number) => void)[] = [];
    let queued = false;
    const follow = () => { queued = false; const y = window.scrollY, h = window.innerHeight; followers.forEach((f) => f(y, h)); };
    const look = () => { if (!queued) { queued = true; requestAnimationFrame(follow); } };
    window.addEventListener('scroll', look, { passive: true });
    /** Where an element lies in the page, whatever transforms are on it at the moment. */
    const lies = (el: HTMLElement) => { let x = 0, y = 0; for (let e: HTMLElement | null = el; e; e = e.offsetParent as HTMLElement | null) { x += e.offsetLeft; y += e.offsetTop; } return { x, y, w: el.offsetWidth, h: el.offsetHeight }; };
    const measures: (() => void)[] = [];   // done again whenever the page changes its size
    const measure = () => { measures.forEach((f) => f()); look(); };

    // ---- Navigation: a line that grows with the page, and where you are ---------------------------------------
    {
        const nav = $('.lp-nav')!, line = $('.lp-nav__line')!, links = $$('.lp-nav__links a');
        let tops: number[] = [], end = 1;
        measures.push(() => { tops = links.map((a) => lies($(a.hash)!).y); end = Math.max(1, document.documentElement.scrollHeight - window.innerHeight); });
        followers.push((y, h) => {
            nav.classList.toggle('is-scrolled', y > 8);
            line.style.transform = 'scaleX(' + clamp(y / end).toFixed(4) + ')';
            const at = tops.findLastIndex ? tops.findLastIndex((t) => y > t - h * .4) : -1;
            links.forEach((a, i) => a.classList.toggle('is-on', i === at));
        });
    }

    // ---- Finlora using itself: real pages with sample data in a window of their own (show.ts) --------------------
    {
        const box = $('[data-show]')!, frame = $('.lp-show__frame', box)!, screen = $('.lp-show__screen', box)!, tall = matchMedia('(max-width: 45em)');
        const tabs = $$('[data-chapter]', box), bars = tabs.map((b) => $('em', b));
        let win: HTMLIFrameElement | null = null, ready = false, seen = false, rests = false, wish: number | null = null, at = 0, ms = 0, fill: Animation | null = null;   // fill: how much of the chapter is over
        const say = (what: object) => { if (ready) win!.contentWindow!.postMessage({ finloraShow: what }, '*'); };
        const fit = () => { if (win) win.style.transform = 'scale(' + (screen.clientWidth / win.offsetWidth).toFixed(5) + ')'; };
        /** Its size is always that of a real screen, so it looks the same everywhere. It wears the app's own styles. */
        const build = () => {
            const kind = tall.matches ? 'tall' : 'wide', [w, h] = tall.matches ? [390, 780] : [1280, 800];
            const wear = $$('link[rel="stylesheet"]').filter((l) => !l.href.includes('landing.css')).map((l) => l.outerHTML).join('');
            ready = false;
            win?.remove();
            win = document.createElement('iframe');
            Object.assign(win, { width: String(w), height: String(h), tabIndex: -1, inert: true });
            win.setAttribute('aria-hidden', 'true');
            win.srcdoc = '<!DOCTYPE html><html class="' + (NO_CHIP ? 'no-chip' : '') + '"><head><meta charset="utf-8">' + wear + '<link rel="stylesheet" href="' + box.dataset.styles + '"></head><body><script src="' + box.dataset.show + '"></' + 'script><script src="' + box.dataset[kind] + '"></' + 'script></body></html>';
            screen.append(win);
            fit();
        };
        new ResizeObserver(fit).observe(screen);

        // the five chapters fill up one after the other; a click goes there
        const tell = () => {
            const on = seen && !rests && !CALM;
            say({ run: on });
            if (!fill || fill.playState === 'finished') return;
            if (on && ready && !document.hidden) window.Finote.play(fill); else fill.pause();
        };
        const show = (i: number) => {
            at = i;
            tabs.forEach((b, k) => { b.parentElement!.classList.toggle('is-on', k === i); if (k === i) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
            bars.forEach((em, k) => { em!.style.transform = 'scaleX(' + (k < i || (k === i && CALM && win) ? 1 : 0) + ')'; });
            fill?.cancel();
            fill = ms && !CALM ? bars[i]!.animate({ transform: ['scaleX(0)', 'scaleX(1)'] }, { duration: ms, fill: 'forwards', easing: 'steps(' + Math.round(ms / window.Finote.BEAT) + ')' }) : null;
            tell();
        };
        const go = (i: number) => {
            wish = i;
            if (!win) build();
            else if (ready) { say(CALM ? { end: i } : { go: i }); wish = null; }
        };
        window.addEventListener('message', (e) => {
            const m = win && e.source === win.contentWindow && e.data?.finloraShow;
            if (!m) return;
            if (m.ready) {
                ready = true;
                box.classList.add('is-live');
                if (wish !== null) go(wish);
                else if (CALM) return;
            }
            ms = m.ms;
            show(m.at);
        });
        tabs.forEach((b, i) => b.addEventListener('click', () => go(i)));
        $$('[data-tour]').forEach((a) => a.addEventListener('click', (e) => {
            e.preventDefault();
            box.scrollIntoView({ behavior: CALM ? 'auto' : 'smooth', block: 'start' });
            if (!CALM) go(0);
        }));
        // It runs on and on while it is in sight, and starts once the headline has come in.
        if (!CALM) whileSeen(screen, (on) => {
            seen = on;
            if (on && !win && !NO_CHIP) setTimeout(() => { if (!win) build(); }, Math.max(0, 1500 - performance.now()));
            tell();
        }, .1);
        document.addEventListener('page:rest', (e) => { rests = e.detail; tell(); });
        document.addEventListener('visibilitychange', tell);
        tall.addEventListener('change', () => { if (win) { box.classList.remove('is-live'); wish = at; build(); } });
        show(0);

        // leaning back at first, upright once it is what you look at
        if (!CALM && !NO_CHIP) {
            let top = 0;
            measures.push(() => { top = lies(box).y; if (tall.matches) frame.style.transform = ''; });
            followers.push((y, h) => {
                if (tall.matches || y > top + h * 2) return;
                const p = soft(clamp(y / Math.max(1, top - h * .16)));
                frame.style.transform = p === 1 ? '' : 'rotateX(' + (20 * (1 - p)).toFixed(2) + 'deg) scale(' + (.9 + .1 * p).toFixed(4) + ')';
            });
        }
    }

    // ---- Figures that count up when they come into sight ----------------------------------------------------------
    if (!CALM) {
        const count = (el: Element, wait = 0) => {
            const whole = el.textContent, to = Number(whole.replace(/\D/g, '')), grouped = /\d\.\d/.test(whole), head = /^\D*/.exec(whole)![0];
            const say = (v: number) => write(el, head + (grouped ? String(v).replace(/\B(?=(\d{3})+$)/g, '.') : v));
            say(0);
            let from = 0;
            const step = (now: number) => {
                from = from || now + wait;
                const x = clamp((now - from) / 1400);
                if (x < 1) { say(Math.round(to * (1 - (1 - x) ** 4))); requestAnimationFrame(step); } else write(el, whole);
            };
            requestAnimationFrame(step);
        };
        $$('[data-reveal]').forEach((box) => { const all = $$('[data-count]', box); if (all.length) whenSeen(box, () => all.forEach((el) => count(el, 200))); });
        whenSeen($('.lp-flow'), () => $$('.lp-flow .flow__amt').forEach((el, i) => count(el, 1000 + (i % 6) * 100)), .3);
    }

    // ---- The mouse: small cards beside the headline follow it, tiles lean towards it --------------------------------
    if (matchMedia('(hover: hover) and (pointer: fine)').matches && !CALM) {
        const cards = $$('.lp-float > div'), pace = [22, -18, 15, -26];
        let ready = true;
        $('.lp-hero')!.addEventListener('pointermove', (e) => {
            if (!ready) return;
            ready = false;
            requestAnimationFrame(() => {
                ready = true;
                cards.forEach((c, i) => { c.style.translate = ((e.clientX / window.innerWidth - .5) * pace[i]).toFixed(1) + 'px ' + ((e.clientY / window.innerHeight - .5) * pace[i]).toFixed(1) + 'px'; });
            });
        }, { passive: true });
        $$('.lp-tile').forEach((tile) => tile.addEventListener('pointermove', (e) => {
            const b = tile.getBoundingClientRect(), x = (e.clientX - b.left) / b.width - .5, y = (e.clientY - b.top) / b.height - .5, much = Math.min(1, 24 * rem() / b.width) * 7;
            tile.style.setProperty('--ry', (x * much).toFixed(2) + 'deg');
            tile.style.setProperty('--rx', (-y * much).toFixed(2) + 'deg');
        }, { passive: true }));
    }

    // ---- The accounts change places ----------------------------------------------------------------------------------
    {
        const box = $('[data-shuffle]')!;
        let timer: number | undefined;
        const next = () => {
            const at = (n: number) => $<HTMLElement>('[data-at="' + n + '"]', box)!, front = at(2), middle = at(1), back = at(0);
            front.classList.add('is-away');
            setTimeout(() => {
                middle.dataset.at = '2';
                back.dataset.at = '1';
                front.style.transition = 'none';
                front.dataset.at = '0';
                front.classList.remove('is-away');
                front.style.opacity = '0';
                front.getBoundingClientRect();
                front.style.transition = front.style.opacity = '';
            }, 330);
        };
        if (!CALM) whileSeen(box, (on) => { clearInterval(timer); if (on) timer = setInterval(next, 2800); }, .4);
    }

    // ---- Four ways to write something down: small scenes on the phone ---------------------------------------------------
    {
        const off = (el: Element, name: string, on: boolean) => el.classList.toggle(name, on);
        const scenes: ((ph: Element, wait: Wait, laptop: Element | null) => Promise<void>)[] = [
            async (ph, wait) => {   // typed
                const amount = $('[data-type]', ph)!, fields = $$('[data-fill]', ph), save = $('[data-press]', ph)!, toast = $('[data-toast]', ph)!;
                off(toast, 'is-off', true); fields.forEach((f) => off(f, 'is-empty', true)); amount.textContent = '0';
                await wait(800);
                for (const s of ['3', '35', '350', '3.500', '35.000']) { write(amount, s); await wait(150); }
                await wait(250);
                for (const f of fields) { off(f, 'is-empty', false); await wait(420); }
                off(save, 'is-down', true); await wait(170); off(save, 'is-down', false); await wait(120); off(toast, 'is-off', false);
                await wait(3400);
            },
            async (ph, wait) => {   // told to an AI
                const [me, answer, row] = $$('[data-show]', ph), dots = $('[data-dots]', ph)!;
                [me, answer, row].forEach((e) => off(e, 'is-off', true)); answer.style.display = 'none';
                await wait(650); off(me, 'is-off', false);
                await wait(750); off(dots, 'is-on', true);
                await wait(1300); off(dots, 'is-on', false); answer.style.display = ''; answer.getBoundingClientRect(); off(answer, 'is-off', false);
                await wait(420); off(row, 'is-off', false);
                await wait(3800);
            },
            async (ph, wait) => {   // no signal, and then it is back
                const list = $('.ph-list', ph)!, row = $('.is-waiting', ph)!;
                off(list, 'is-off', true); off(row, 'is-late', true);
                await wait(900); off(row, 'is-late', false);
                await wait(2300); off(list, 'is-off', false);
                await wait(3600);
            },
            async (ph, wait, laptop) => {   // on the phone, and at once on the laptop
                const rows = [$('.is-new', ph), laptop && $('.is-new', laptop)].filter((r) => r !== null);
                rows.forEach((r) => off(r, 'is-late', true));
                for (const r of rows) { await wait(r === rows[0] ? 1100 : 450); off(r, 'is-late', false); }
                await wait(4200);
            },
        ];
        /** Plays one screen again and again; the answer stops it (it is then left as it ends). */
        const run = (n: number, ph: Element, laptop: Element | null) => {
            let live = true;
            const wait: Wait = (ms) => new Promise((go, stop) => setTimeout(() => (live ? go() : stop()), ms));
            (async () => { while (live) await scenes[n](ph, wait, laptop); })().catch(() => {});
            return () => { live = false; };
        };
        const stage = $('.lp-ways__stage')!, steps = $$('[data-way-step]');
        let now = -1, stop = () => {}, near = false, tops: number[] = [];
        measures.push(() => { tops = steps.map((s) => lies(s).y + s.offsetHeight / 2); });
        const turn = (n: number) => {
            if (n === now) return;
            now = n;
            stage.dataset.stage = String(n);
            steps.forEach((s, i) => s.classList.toggle('is-on', i === n));
            stop();
            if (near && !CALM && WIDE.matches) stop = run(n, $('[data-screen="' + n + '"]', stage)!, $('.lp-laptop', stage));
        };
        followers.push((y, h) => { if (WIDE.matches && tops.length) turn(tops.reduce((best, t, i) => (Math.abs(t - y - h * .52) < Math.abs(tops[best] - y - h * .52) ? i : best), 0)); });
        if (!CALM) {
            whileSeen(stage, (on) => { near = on; const n = now; stop(); now = -1; if (on) turn(Math.max(0, n)); });
            // on a phone every step has its own small phone
            $$('.lp-ways__own').forEach((own, i) => { let end = () => {}; whileSeen(own, (on) => { end(); if (on) end = run(i, $('.ph', own)!, $('.lp-laptop', own)); }, .4); });
        }
    }

    // ---- A year of saving, coin by coin ----------------------------------------------------------------------------------
    let onStacks: { (): void; where?(): { x: number; y: number; r: number } } = () => {};   // tells the travelling coin how high the last stack is
    {
        const range = $<HTMLInputElement>('#lp-range')!, box = $('.lp-stacks')!, line = $('.lp-stacks > b')!, rp = window.Finote?.rp || ((v: number) => 'Rp ' + v), t = window.Finote?.t || ((s: string) => s);
        const TARGET = 10000000, COIN = 500000, MONTHS = 12, canvas = document.createElement('canvas'), pen = canvas.getContext('2d')!, coin = new Image();
        let value = Number(range.value), ready = false, open = CALM, last = 0, going = false, w = 0, gap = 0, pad = 0, height = 0, k = 1, small: HTMLCanvasElement;
        const columns = Array.from({ length: MONTHS }, (_, m) => Array.from({ length: Number(range.max) * (m + 1) / COIN }, (_, i) => ({ p: 0, aside: (Math.sin((m * 7 + i) * 12.9898) * 43758.5453 % 1) * .07, wait: 0 })));
        const wants = (m: number) => Math.floor(value * (m + 1) / COIN);
        const size = () => {
            const css = getComputedStyle(box!);
            gap = parseFloat(css.columnGap) || 8; height = box!.clientHeight; w = (box!.clientWidth - gap * (MONTHS - 1)) / MONTHS; k = Math.min(2, window.devicePixelRatio || 1);
            pad = Math.ceil(w * .12);   // coins lie a little aside, and a shadow is wider than its coin: at the edges nothing is cut off
            canvas.width = Math.round((box!.clientWidth + 2 * pad) * k); canvas.height = Math.round(height * k);
            canvas.style.width = box!.clientWidth + 2 * pad + 'px'; canvas.style.height = height + 'px'; canvas.style.left = -pad + 'px';
            // the coin once in the size it is drawn in: sharper, and quicker
            small = document.createElement('canvas'); small.width = Math.max(1, Math.round(w * k)); small.height = Math.max(1, Math.round(w * k * coin.naturalHeight / coin.naturalWidth));
            const s = small.getContext('2d')!; s.imageSmoothingQuality = 'high'; s.drawImage(coin, 0, 0, small.width, small.height);
        };
        const thick = () => Math.min(w * .125, (height - w * .53) / (MONTHS * Number(range.max) / COIN)), face = () => w * coin.naturalHeight / coin.naturalWidth;
        const paint = () => {
            if (w <= 0) return;
            pen.setTransform(1, 0, 0, 1, 0, 0);
            pen.clearRect(0, 0, canvas.width, canvas.height);   // all of it, or coins that leave would stay at the edge
            pen.setTransform(k, 0, 0, k, pad * k, 0);
            const step = thick(), tall = face();
            columns.forEach((column, m) => {
                pen.globalAlpha = .1; pen.fillStyle = '#5A3C00'; pen.beginPath(); pen.ellipse(m * (w + gap) + w / 2, height - w * .2, w * .56, w * .2, 0, 0, 7); pen.fill();
                column.forEach((c, i) => {
                    if (c.p <= 0) return;
                    const q = c.p < .72 ? 1 - (c.p / .72) ** 2 : .055 * Math.sin((c.p - .72) / .28 * Math.PI);   // falls, and hops once
                    pen.globalAlpha = Math.min(1, c.p * 5);
                    const y = height - tall - i * step;   // where it lies; it falls from no higher than the canvas is, or it would be cut off
                    pen.drawImage(small, m * (w + gap) + c.aside * w, y - q * Math.min(150, height * .6, y), w, tall);
                });
            });
            pen.globalAlpha = 1;
        };
        const tick = (now: number) => {
            const dt = Math.min(50, now - (last || now)); last = now;
            let busy = false;
            columns.forEach((column, m) => { const n = open ? wants(m) : 0; column.forEach((c, i) => {
                const to = i < n ? 1 : 0;
                if (c.p === to) return;
                busy = true;
                if (to && c.wait > 0) { c.wait -= dt; return; }
                c.p = clamp(c.p + (to ? dt / 420 : -dt / 170));
            }); });
            paint();
            going = busy;
            if (busy) requestAnimationFrame(tick); else last = 0;
        };
        const move = () => {
            columns.forEach((column, m) => { let extra = 0; const n = wants(m); column.forEach((c, i) => { if (c.p === 0 && i < n) c.wait = extra++ * 34 + m * 12; }); });
            if (CALM) { columns.forEach((column, m) => column.forEach((c, i) => { c.p = i < wants(m) ? 1 : 0; })); if (ready) paint(); return; }
            if (ready && !going) { going = true; requestAnimationFrame(tick); }
        };
        const say = () => {
            value = Number(range.value);
            range.style.setProperty('--v', (value - +range.min) / (+range.max - +range.min) * 100 + '%');
            write($('[data-sim-month]')!, rp(value));
            write($('[data-sim-year]')!, rp(value * MONTHS));
            write($('[data-sim-note]')!, t('A {price} laptop in {n} months.', { price: rp(TARGET), n: Math.ceil(TARGET / value) }));
            move();
            onStacks();
        };
        range.addEventListener('input', say);
        coin.onload = () => {
            box!.append(canvas);
            box!.classList.add('is-drawn');
            ready = true;
            const fit = () => { size(); line.style.bottom = (TARGET / COIN * thick() + face() * .5).toFixed(1) + 'px'; paint(); onStacks(); };
            measures.push(fit);
            fit();
            whenSeen(box, () => { open = true; move(); }, .4);
        };
        coin.src = $('.lp-sim__sum img')!.src.replace('coin.webp', 'coin-flat.webp');
        say();
        /** The top of the last stack, for the coin that lands there. */
        onStacks.where = () => { const b = lies(box!); return { x: b.x + b.w - w / 2, y: b.y + b.h - face() * .72 - Math.max(0, wants(MONTHS - 1) - 1) * thick(), r: w / 2 }; };
        const where = onStacks.where;
        onStacks = Object.assign(() => measureCoin(), { where });
    }

    // ---- The steps' line, windows that come upright --------------------------------------------------------------------------
    if (!CALM) {
        const line = $('.lp-steps__line i')!, list = $('.lp-steps')!;
        let top = 0, tall = 0, side = true;
        measures.push(() => { const b = lies(list); top = b.y; tall = b.h; side = getComputedStyle(list).gridTemplateColumns.split(' ').length > 1; });
        followers.push((y, h) => {
            const p = side ? clamp((y + h * .66 - top - 90) / (h * .3)) : clamp((y + h * .6 - top) / tall);
            line.style.transform = (side ? 'scaleX(' : 'scaleY(') + p.toFixed(4) + ')';
        });
        const leaning = $$('[data-lean]').map((el) => ({ el, y: 0 }));
        measures.push(() => leaning.forEach((l) => { l.y = lies(l.el).y; }));
        followers.push((y, h) => leaning.forEach((l) => {
            if (l.y > y + h * 1.2 || l.y < y - h) return;
            const p = soft(clamp((y + h - l.y) / (h * .62)));
            l.el.style.transform = p === 1 ? '' : 'perspective(75rem) translateY(' + ((1 - p) * 5).toFixed(2) + 'rem) rotateX(' + (16 * (1 - p)).toFixed(2) + 'deg) rotateY(' + ((l.el.matches('.lp-app__window') ? -16 : 14) * (1 - p)).toFixed(2) + 'deg)';
        }));
    }

    // ---- The sky behind the headline: five soft lights that drift ------------------------------------------------------------------
    // Their colours and places are in landing.css. The graphics chip paints them as one picture, 30 times a second (they are slow) and
    // together with the coin. As five layers, each of them nearly as large as the window and laid over the others again for every picture
    // of the screen, they were the most expensive thing on this page. Without a chip they stand still.
    const SKY = `#version 300 es
precision highp float;
out vec4 o;
uniform float tall, fine; uniform vec4 down[4], light[5], place[5];
void main() {
    vec2 p = vec2(gl_FragCoord.x, tall - gl_FragCoord.y) / fine;
    vec3 c = down[0].rgb;
    for (int i = 1; i < 4; i++) c = mix(c, down[i].rgb, clamp((p.y - down[i - 1].a) / (down[i].a - down[i - 1].a), 0., 1.));
    for (int i = 0; i < 5; i++) c = mix(c, light[i].rgb, light[i].a * max(0., 1. - length((p - place[i].xy) / place[i].zw)));
    o = vec4(c + (fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584)))) - .5) / 255., 1.);   // a little uneven: no line where one shade ends and the next begins
}`;
    /** Paints it as it is after so many seconds, unless the page has been scrolled past it. */
    let drift = (_seconds: number, _scrolled: number) => {};
    {
        const sky = $('.lp-sky')!, lights = $$('i', sky), canvas = skyCanvas, gl = skyLine;
        const begin = (gl: WebGL2RenderingContext, program: WebGLProgram) => {
            gl.useProgram(program);
            const [tall, fine, down, light, place] = ['tall', 'fine', 'down', 'light', 'place'].map((name) => gl.getUniformLocation(program, name));
            const numbers = (s: string) => (s.match(/[\d.]+/g) || []).map(Number), colour = ([r, g, b, a]: number[]) => [r / 255, g / 255, b / 255, a];
            const stops = () => [...getComputedStyle(sky).backgroundImage.matchAll(/rgb\(([^)]+)\) ([\d.]+)px/g)].flatMap(([, c, y]) => colour([...numbers(c), +y]));
            const colours = () => lights.flatMap((l) => colour(numbers(getComputedStyle(l).getPropertyValue('--k'))));
            if (![...stops(), ...colours()].every(Number.isFinite) || stops().length !== 16 || colours().length !== 20) return;   // a browser that writes them down in another way
            let at: number[][] = [], was = '', end = 0, u = 0, last = 0;
            const paint = () => {
                gl.uniform4fv(place, at.flatMap(([x, y, rx, ry], i) => {
                    const a = (last / (22 + i * 5) + i * .2) * 2 * Math.PI, far = u * (5 + i) * soft(clamp(last / 6));   // (they set out gently from where they stood)
                    return [x + Math.sin(a) * far * 1.6, y + Math.cos(a + i) * far, rx, ry];
                }));
                gl.drawArrays(gl.TRIANGLES, 0, 3);
            };
            measures.push(() => {
                const w = sky.clientWidth, h = sky.clientHeight, k = Math.min(1, Math.sqrt(9e5 / (w * h)));
                if (was === w + 'x' + h) return;   // (a phone's address bar comes and goes)
                was = w + 'x' + h;
                canvas.width = Math.round(w * k);
                canvas.height = Math.round(h * k);
                gl.viewport(0, 0, canvas.width, canvas.height);
                gl.uniform1f(tall, canvas.height);
                gl.uniform1f(fine, k);
                gl.uniform4fv(down, stops());
                gl.uniform4fv(light, colours());
                at = lights.map((l) => [l.offsetLeft + l.offsetWidth / 2, l.offsetTop + l.offsetHeight / 2, l.offsetWidth / 2, l.offsetHeight / 2]);
                end = lies(sky).y + h;
                u = rem();
                paint();
            });
            measure();
            drift = (seconds, scrolled) => { if (scrolled < end) { last = seconds; paint(); } };
            canvas.addEventListener('webglcontextlost', () => { drift = () => {}; sky.classList.remove('is-live'); canvas.remove(); });
            sky.append(canvas);
            sky.classList.add('is-live');
        };
        const program = gl && picture(gl, SKY);
        if (gl) taken(gl, program!).then((yes) => { if (yes) begin(gl, program!); }).catch(() => { /* they stand still */ });
    }

    // ---- The coin of the headline, and its way down the page ---------------------------------------------------------------------
    // Its way is a list of places, each at a scroll position: { s, x, y, r (radius; 0: not there), spin, tilt, idle (1: it plays) }.
    // Between two of them it follows the page; a spring makes it heavy. On small screens it only lives in the headline.
    let measureCoin = () => {};
    const home: (() => void)[] = [];   // what happens when it has arrived in the sign
    {
        const word = $('.lp-o')!, sign = $('.lp-dock--sign')!, picture = $('img', word)!;
        const TURN = 2 * Math.PI, LYING = -67 * Math.PI / 180;
        const travel = (draw: DrawCoin, canvas: HTMLCanvasElement) => {
            let box = 0, way: Place[] = [], turnSign = 0;
            const at: Pose = { x: 0, y: 0, r: 0, spin: 0, tilt: 0, idle: 1 }, speed: Pose = { x: 0, y: 0, r: 0, spin: 0, tilt: 0, idle: 0 }, parts = Object.keys(at) as (keyof Pose)[];
            let before = 0, drawn = 0, drifted = 0, played = 0, running = false, rests = false, toss = 0, mx = 0, my = 0, sx = 0, sy = 0, first = true, arrived = false;   // played: seconds

            measureCoin = () => {
                const h = window.innerHeight, w = document.documentElement.clientWidth, u = rem(), end = document.documentElement.scrollHeight - h - 4;
                const size = Math.round(u * 11), sharp = Math.min(640, Math.round(size * Math.min(3, window.devicePixelRatio || 1) * ((window.devicePixelRatio || 1) < 1.6 ? 2 : 1.4)));
                if (size !== box || canvas.width !== sharp) { box = size; canvas.width = canvas.height = sharp; canvas.style.width = canvas.style.height = box + 'px'; }
                const o = lies(word), start = { x: o.x + o.w / 2, y: o.y + o.h / 2, r: o.w / 2, spin: 0, tilt: 0, idle: 1 };
                way = [{ s: 0, ...start }];
                if (!WIDE.matches) return;
                const add = (s: number, p: Partial<Place>) => way.push({ ...way[way.length - 1], arc: 0, ...p, s: Math.max(s, way[way.length - 1].s + 1) });
                const side = (w - Math.min(w, 72.5 * u)) / 2, r = 2.6 * u, left = Math.max(r * 1.1, side - r * .4), right = w - left;
                /** Along the margin from where it is to (x, y), so that it is on the screen all the time. */
                const fly = (from: number, to: number, x: number, y: number, margin: number, turns: number, last: Partial<Place>) => {
                    const a = way[way.length - 1], spin = a.spin + turns * TURN, l = Math.max(60, to - from), mid = (p: number) => a.y + (y - a.y) * p;
                    add(from, {});
                    add(from + l * .18, { x: margin, y: mid(.18), r, spin: a.spin + turns * TURN * .22, tilt: .35, idle: 0 });
                    add(from + l * .5, { x: margin + (margin < w / 2 ? .7 : -.7) * u, y: mid(.5), spin: a.spin + turns * TURN * .5, tilt: -.3 });
                    add(from + l * .8, { x: margin, y: mid(.8), spin: a.spin + turns * TURN * .8, tilt: .3 });
                    add(to, { x, y, spin, tilt: 0, ...last });
                };

                // 1. into the month's income: the first bar of the drawing
                const flow = lies($('.lp-flow .flow')!), svg = $('.lp-flow .flow__draw--wide svg')!, bar = $('.lp-flow .flow__draw--wide svg > rect')!, cap = $('.lp-flow .flow__draw--wide .flow__part:last-of-type rect')!;
                const k = flow.w / svg.viewBox.baseVal.width, inSvg = (e: SVGRectElement, fx: number, fy: number) => ({ x: flow.x + (e.x.baseVal.value + e.width.baseVal.value * fx) * k, y: flow.y + (e.y.baseVal.value + e.height.baseVal.value * fy) * k });
                const income = inSvg(bar, .5, 0), keep = inSvg(cap, 1, 1);
                fly(Math.max(30, start.y - h * .3), income.y - h * .72, income.x, income.y - 3.6 * u, left, 3, { r: 2 * u });
                add(income.y - h * .63, { y: income.y + .5 * u, r: 0, spin: way[way.length - 1].spin + TURN / 4 });
                // 2. out again where "You keep" ends, and into the phone
                const base = way[way.length - 1].spin + TURN * .75, out = keep.y - h * .8, lying = { x: keep.x + 2 * u, y: keep.y - 1.7 * u };
                add(out, { ...keep, y: keep.y - 1.7 * u, r: 0, spin: base });
                add(out + h * .09, { ...lying, r: 1.4 * u, spin: base + TURN, idle: 1 });
                const stage = $('.lp-ways__stage')!, dock = $('.lp-dock--phone')!, inner = lies($('.lp-ways__in')!), side2 = lies(stage), phone = { x: side2.x + dock.offsetLeft + dock.offsetWidth / 2, y: inner.y + (stage.offsetHeight - $('.lp-phone--stage')!.offsetHeight) / 2 };
                fly(out + h * .26, phone.y - h * .7, phone.x, phone.y - 3.4 * u, right, 2, { r: 2 * u });
                add(phone.y - h * .6, { y: phone.y + 1.2 * u, r: 0 });
                // 3. onto the last stack of the simulator
                const spin = way[way.length - 1].spin, pile = onStacks.where?.();
                if (pile?.r) {
                    const s = pile.y - h * .5;
                    add(s - h * .2, { x: pile.x, y: pile.y - 15 * u, r: 0, spin, tilt: .5 });
                    add(s - h * .13, { y: pile.y - 12 * u, r: pile.r * 1.5, tilt: .2 });
                    add(s, { x: pile.x, y: pile.y, r: pile.r, tilt: LYING });
                    add(s + h * .035, {});
                    add(s + h * .04, { r: 0 });
                }
                // 4. over the three steps, one hop each
                const dots = $$('.lp-steps__dot').map((d) => { const b = lies(d); return { x: b.x + b.w / 2, y: b.y - 1.35 * u }; }), s0 = dots[0].y - h * .72;
                add(s0, { ...dots[0], y: dots[0].y + 1.4 * u, r: 0, tilt: 0 });
                add(s0 + h * .07, { ...dots[0], r: 1.6 * u });
                add(s0 + h * .1, {});
                add(s0 + h * .21, { ...dots[1], tilt: TURN, arc: 4.2 * u });
                add(s0 + h * .25, {});
                add(s0 + h * .36, { ...dots[2], tilt: 2 * TURN, arc: 4.2 * u });
                // 5. down to its place in the sign
                const g = lies(sign), c = { x: g.x, y: g.y }, land = Math.min(end, c.y - h * .56);   // (the sign's dock is centred by a transform: lies() gives its middle)
                add(s0 + h * .44, { tilt: 2 * TURN });
                const a = way[way.length - 1], l = Math.max(80, land - a.s), mid = (p: number) => a.y + (c.y - a.y) * p;
                add(a.s + l * .12, { x: right, y: mid(.12), r, spin: a.spin + TURN * .5, tilt: 2 * TURN + .3, idle: 0 });
                add(a.s + l * .5, { x: right - .7 * u, y: mid(.5), spin: a.spin + TURN * 2.2, tilt: 2 * TURN - .3 });
                add(a.s + l * .86, { x: right, y: mid(.86), spin: a.spin + TURN * 3.6, tilt: 2 * TURN + .3 });
                add(land, { x: c.x, y: c.y, r: g.w / 2, spin: a.spin + TURN * 4, tilt: 2 * TURN, arc: 5 * u, idle: .6 });
                turnSign = land;
            };

            const placeAt = (s: number): Pose => {
                let i = way.length - 1;
                while (i > 0 && way[i].s > s) i--;
                const a = way[i], b = way[i + 1];
                if (!b) return a;
                const u = clamp((s - a.s) / (b.s - a.s)), e = soft(u), mix = (n: keyof Pose, v: number) => a[n] + (b[n] - a[n]) * v;
                return { x: mix('x', e), y: mix('y', u) - (b.arc || 0) * 4 * u * (1 - u), r: mix('r', e), spin: mix('spin', u), tilt: mix('tilt', u), idle: mix('idle', e) };
            };
            const step = (now: number) => {
                const dt = Math.min(.05, (now - (before || now - 16)) / 1000), s = window.scrollY, h = window.innerHeight, to = placeAt(s);
                before = now;
                let moving = 0;
                for (const n of parts) {   // a critically damped spring
                    if (first) { at[n] = to[n]; speed[n] = 0; continue; }
                    const w = n === 'r' ? 16 : 13;
                    for (let i = 0; i < 2; i++) { const d = dt / 2; speed[n] += (w * w * (to[n] - at[n]) - 2 * w * speed[n]) * d; at[n] += speed[n] * d; }
                    moving = Math.max(moving, Math.abs(speed[n]) * (n === 'spin' || n === 'tilt' ? 40 : n === 'idle' ? 10 : 1));
                }
                first = false;
                const there = at.r > .6 && at.y > s - box && at.y < s + h + box;
                canvas.style.visibility = there ? '' : 'hidden';
                const here = way.length === 1 || s <= way[1].s + 2;
                word.classList.toggle('is-out', !here && way.length > 1);
                const inSign = way.length > 1 && s >= turnSign - 1;
                if (inSign !== arrived) { arrived = inSign; sign.classList.toggle('is-home', inSign); if (inSign) home.forEach((f) => f()); }
                played += dt;
                const beat = (played % 5) / 5;
                if (there && now - drawn > (moving > 1 || toss || beat >= .7 ? 6.5 : 12)) {   // with every picture of the screen (not over 150 a second); while it only sways, 60 are enough
                    // it plays: sways, and turns right round now and then; a click tosses it; it looks at the mouse
                    const t = played, e = clamp((beat - .7) / .27), flip = e < .5 ? 4 * e ** 3 : 1 - (2 - 2 * e) ** 3 / 2, follow = 1 - Math.exp(Math.max(-50, drawn - now) / 260);
                    drawn = now;
                    let spin = at.spin + at.idle * (.32 * Math.sin(t * 1.05) + flip * TURN + sx * .5), tilt = at.tilt + at.idle * (.12 * Math.sin(t * 1.4) - sy * .35), up = 0;
                    sx += (mx - sx) * follow; sy += (my - sy) * follow;
                    if (toss) { const p = (now - toss) / 950; if (p >= 1) toss = 0; else { up = 4 * p * (1 - p) * rem() * 6; tilt += TURN * 3 * (1 - (1 - p) ** 1.6); } }
                    if (now - drifted > 30) { drifted = now; drift(played, s); }
                    if (!draw(spin, tilt, 0, box / 2 / at.r)) { stopAll(); return; }
                    canvas.style.transform = 'translate3d(' + (at.x - box / 2).toFixed(1) + 'px,' + (at.y - box / 2 - up).toFixed(1) + 'px,0)';
                }
                running = there && !(rests && !toss && beat < .7) || moving > 1;
                if (running) requestAnimationFrame(step); else before = 0;
            };
            const go = () => { if (!running) { running = true; before = 0; requestAnimationFrame(step); } };
            const stopAll = () => { canvas.remove(); running = true; word.classList.remove('is-live', 'is-out'); sign.classList.remove('is-live'); };
            measures.push(measureCoin);
            followers.push(go);
            measureCoin();
            document.body.append(canvas);
            word.classList.add('is-live');
            if (WIDE.matches) sign.classList.add('is-live');
            WIDE.addEventListener('change', () => sign.classList.toggle('is-live', WIDE.matches));
            document.addEventListener('page:rest', (e) => { rests = e.detail; go(); });
            word.addEventListener('click', () => { if (!toss) { toss = performance.now(); go(); } });
            window.addEventListener('pointermove', (e) => { mx = e.clientX / window.innerWidth - .5; my = e.clientY / window.innerHeight - .5; }, { passive: true });
            go();
        };
        if (!CALM && window.FinloraCoin) {
            const canvas = document.createElement('canvas');
            canvas.className = 'lp-coin';
            canvas.setAttribute('aria-hidden', 'true');
            Promise.all([window.FinloraCoin(canvas), ...picture.getAnimations().map((a) => a.finished)]).then(([draw]) => { if (draw) travel(draw, canvas); }).catch(() => { /* the picture stays */ });
        }
    }

    // ---- The end: coins rain down and pile up; the mouse can push them ------------------------------------------------------------------
    {
        const canvas = $<HTMLCanvasElement>('[data-pile]')!, panel = canvas.parentElement!, pen = canvas.getContext('2d')!, faces = [new Image(), new Image()];
        let w = 0, h = 0, k = 1, round = 0, coins: Coin[] = [], on = false, since = 0, spots: number[][] = [], last = 0, born = 0, more = 0, mouse: { x: number; y: number; vx: number; vy: number } | null = null;
        const size = () => {
            const u = rem();
            if (panel!.clientWidth < 100) return;
            w = panel!.clientWidth; h = panel!.clientHeight; k = Math.min(2, window.devicePixelRatio || 1);
            canvas.width = Math.round(w * k); canvas.height = Math.round(h * k); round = parseFloat(getComputedStyle(panel!).borderBottomLeftRadius) || 0;
            coins.forEach((c) => { c.x = clamp(c.x, c.r, w - c.r); c.y = Math.min(c.y, h - c.r); });
            more = Math.max(0, Math.round(clamp(w / u / 2.3, 11, 34)) - coins.length);
        };
        const drop = (x = w * (.08 + .84 * Math.random()), y = -80) => coins.push({ x, y, qx: x, qy: y, lies: 0, r: rem() * (w < 34 * rem() ? 1.5 + Math.random() * .5 : 1.85 + Math.random() * .75), vx: (Math.random() - .5) * 160, vy: 60, a: Math.random() * 7, va: (Math.random() - .5) * 8, face: faces[coins.length % 3 === 1 ? 1 : 0] });
        /** One small step of time: weight, then every touch pushes both apart and brakes how they slide on each other. */
        const push = (dt: number) => {
            coins.forEach((c) => { c.vy += 2600 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.a += c.va * dt; });
            const touch = (c: Coin, nx: number, ny: number, deep: number, d: Coin | null) => {   // (nx, ny): from c to the other one; d: the other coin, or a wall
                const share = d ? .5 : 1, tx = -ny, ty = nx;
                c.x -= nx * deep * share * .8; c.y -= ny * deep * share * .8;
                if (d) { d.x += nx * deep * share * .8; d.y += ny * deep * share * .8; }
                const rvx = (d ? d.vx : 0) - c.vx, rvy = (d ? d.vy : 0) - c.vy, along = rvx * nx + rvy * ny;
                if (along < 0) { const j = -(1 + (along < -140 ? .28 : 0)) * along * share; c.vx -= nx * j; c.vy -= ny * j; if (d) { d.vx += nx * j; d.vy += ny * j; } }
                const slide = rvx * tx + rvy * ty - c.va * c.r - (d ? d.va * d.r : 0), f = clamp(slide * .3, -60, 60) * share;
                c.vx += tx * f; c.vy += ty * f; c.va += f / c.r * 1.6;
                if (d) { d.vx -= tx * f; d.vy -= ty * f; d.va += f / d.r * 1.6; }
            };
            coins.forEach((c, i) => {
                for (let j = i + 1; j < coins.length; j++) {
                    const d = coins[j], dx = d.x - c.x, dy = d.y - c.y, far = c.r + d.r, q = dx * dx + dy * dy;
                    if (q < far * far && q > 0) { const l = Math.sqrt(q); touch(c, dx / l, dy / l, far - l, d); }
                }
                if (mouse) { const dx = c.x - mouse.x, dy = c.y - mouse.y, l = Math.hypot(dx, dy) || 1, far = c.r + 26; if (l < far) { c.vx += dx / l * 900 * dt * 10 + mouse.vx * .12; c.vy += dy / l * 900 * dt * 10 + mouse.vy * .12; } }
                if (c.y > h - c.r) touch(c, 0, 1, c.y - h + c.r, null);
                if (c.x < c.r) touch(c, -1, 0, c.r - c.x, null);
                if (c.x > w - c.r) touch(c, 1, 0, c.x - w + c.r, null);
                const side = c.x < round ? round : c.x > w - round ? w - round : 0;   // the panel's round corners
                if (side && c.y > h - round) { const dx = c.x - side, dy = c.y - h + round, l = Math.hypot(dx, dy); if (l > round - c.r) touch(c, dx / l, dy / l, l - round + c.r, null); }
                c.vx *= .999; c.va *= .995;
                c.qx += (c.x - c.qx) * .03; c.qy += (c.y - c.qy) * .03;   // where it was a moment ago: one that lies does not turn on the spot
                c.lies = Math.hypot(c.x - c.qx, c.y - c.qy) < .3 ? c.lies + dt : 0;
                if (c.lies > .12) c.va = 0;
            });
        };
        const paint = () => {
            pen.setTransform(k, 0, 0, k, 0, 0);
            pen.clearRect(0, 0, w, h);
            coins.forEach((c) => { pen.save(); pen.translate(c.x, c.y); pen.rotate(c.a); pen.drawImage(c.face, -c.r, -c.r, c.r * 2, c.r * 2); pen.restore(); });
        };
        const tick = (now: number) => {
            const dt = Math.min(.034, (now - (last || now - 16)) / 1000);
            last = now;
            born -= dt;
            if (more > 0 && born <= 0) { more--; born = .085; drop(); }
            for (let i = 0; i < 4; i++) push(dt / 4);
            paint();
            if ((since += dt) > .4) {   // they lie, as far as anyone can see: nothing is drawn any more
                since = 0;
                if (!more && spots.length === coins.length && coins.every((c, i) => Math.hypot(c.x - spots[i][0], c.y - spots[i][1]) + Math.abs(c.a - spots[i][2]) * c.r < 1.5)) on = false;
                spots = coins.map((c) => [c.x, c.y, c.a]);
            }
            if (on) requestAnimationFrame(tick); else last = 0;
        };
        const wake = () => { spots = []; if (!on && inSight) { on = true; requestAnimationFrame(tick); } };
        let inSight = false, begun = false;
        const begin = () => { if (!begun) { begun = true; born = .1; wake(); } };
        Promise.all(faces.map((f, i) => new Promise((ok) => { f.onload = ok; f.src = (i ? canvas.dataset.rp : canvas.dataset.f)!; }))).then(() => {
            const lie = () => { coins = []; size(); while (more > 0) { more--; drop(undefined, -Math.random() * 900); } for (let i = 0; i < 1500; i++) push(1 / 240); paint(); };
            measures.push(() => { const before = w; size(); if (before === w) paint(); else if (CALM) lie(); else if (begun) wake(); });
            if (CALM) { lie(); return; }   // already lying there
            size();
            whileSeen(panel!, (seen) => { inSight = seen; if (!seen) on = false; else if (begun) wake(); });
            whenSeen(panel, () => setTimeout(begin, 1100), .45);
            home.push(() => setTimeout(begin, 350));
            panel!.addEventListener('pointermove', (e) => {
                const b = panel!.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
                mouse = { x, y, vx: mouse ? (x - mouse.x) * 18 : 0, vy: mouse ? (y - mouse.y) * 18 : 0 };
                if (begun && coins.some((c) => Math.hypot(c.x - x, c.y - y) < c.r + 40)) wake();
            }, { passive: true });
            panel!.addEventListener('pointerleave', () => { mouse = null; });
            panel!.addEventListener('click', (e) => {   // one more, where you click
                if (target(e).closest('a, button') || !begun || coins.length > 60) return;
                const b = panel!.getBoundingClientRect();
                drop(clamp(e.clientX - b.left, 40, w - 40), -60);
                wake();
            });
        });
    }

    // ---- What moves by itself: app.ts moves it ------------------------------------------------------------------------------------------------
    if (window.Finote?.MOVES) {
        const { move, MOVES } = window.Finote;
        MOVES['.lp-strip__row'] = (row) => {
            const w = row.scrollWidth / 2, back = !!row.previousElementSibling;
            return [move(row, w / 42, (x) => ({ transform: 'translateX(' + (-(back ? 1 - x : x) * w).toFixed(1) + 'px)' }), 0, false, 1)];
        };
    }

    new ResizeObserver(measure).observe(document.body);
    window.addEventListener('resize', measure);
    measure();
    document.fonts?.ready.then(measure);
    window.addEventListener('load', measure);
    window.FinloraLanding = true;   // everything above runs (the page asks for it: src/server/pages/landing.ts)
})();
