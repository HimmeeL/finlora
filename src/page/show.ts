/**
 * Finlora using itself, in the window on the front page. This script runs inside that window (landing.ts puts it there).
 *
 * assets/show/<language>-<wide|tall>.js holds pages of the running app with sample data, and what happened on them, step by step.
 * Here it happens again, over and over: real pages with the app's own styles, so they are as sharp as the rest of the site.
 * Nobody can click or type in here, and nothing is asked of the server.
 *
 * Every element that something happens to carries a number (data-n). A step is [milliseconds, what, ...]:
 *   a number, name, value: an attribute      t number, text      h number, html      v number, value: a field
 *   i parent, before, html: something new    d number: it goes   r number, top: a list scrolls
 *   s top, ms: the page scrolls              g number, x, y, ms: the hand goes there         p: it presses
 *   f number, by key: the focus              o number: what the hand is over
 * A scene: { name, ms: how long, still: it begins without what moves when a page opens, best: its best moment (for "reduce
 * motion"), n: the numbers of <html> and <body>, root, body: their attributes, html (or the scene that has the same page), steps }
 */
import { write } from './lib/dom';

(() => {
    'use strict';
    const root = document.documentElement, body = document.body, lighter = root.classList.contains('no-chip');   // (landing.ts says if there is no graphics chip)
    const tell = (what: object) => parent.postMessage({ finloraShow: what }, '*');
    let scenes: Scene[] = [], at = 0, steps: Step[] = [], next = 0, now = 0, last = 0, on = false, raf = 0, nap: number | undefined, due = 0;
    let all: Map<number, HTMLElement> = new Map(), way: { to: HTMLElement; x: number; y: number; ms: number; since: number; from: [number, number] } | null = null, slide: { from: number; to: number; ms: number; since: number } | null = null, place: [number, number] = [0, 0], lift = 0, charts: Element[] = [];

    // ---- What a page looks like under the mouse, or with the focus on a field --------------------------
    // Nothing here ever has the real focus (it would be taken from the page around it), so the styles for it are given
    // to a class instead: .input:focus -> .input.at-focus
    const OWN: [RegExp, string][] = [[/:hover/g, '.at-hover'], [/:focus-visible/g, '.at-key'], [/:focus-within/g, '.at-in'], [/:focus/g, '.at-focus']];
    const redo = (group: CSSStyleSheet | CSSGroupingRule) => {
        for (let i = group.cssRules.length - 1; i >= 0; i--) {
            const rule = group.cssRules[i] as CSSStyleRule;   // (or one that only holds others, like @media: then without a selector)
            if (rule.selectorText === undefined) { if (rule.cssRules) redo(rule); continue; }
            if (!/:(hover|focus)/.test(rule.selectorText)) continue;
            const text = OWN.reduce((s, [real, own]) => s.replace(real, own), rule.selectorText) + '{' + rule.style.cssText + '}';
            group.deleteRule(i);
            group.insertRule(text, i);
        }
    };
    const mark = (names: string[], el: HTMLElement | null | undefined) => {
        names.forEach((name) => document.querySelectorAll('.' + name).forEach((x) => x.classList.remove(name)));
        if (!el) return;
        const [self, around] = names;
        el.classList.add(self);
        for (let x = around ? el : el.parentElement; x && x !== root; x = x.parentElement) x.classList.add(around || self);
    };

    // ---- The hand: an arrow, or a fingertip on a phone ----------------------------------------------------------
    const hand = document.createElement('div');
    hand.className = 'hand';
    hand.innerHTML = '<i></i>' + (innerWidth < 720 ? '<b></b>' : '<svg width="30" height="36" viewBox="0 0 30 36"><path d="M4 2.5v24.2l6.3-5.6 4 9.6 5-2.1-4-9.4h8.6Z"/></svg>');
    const [ring, tip] = hand.children, TOUCH = tip.matches('b');
    const put = (x: number, y: number) => { place = [x, y]; hand.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)'; };
    const ease = (u: number) => u * u * u * (u * (u * 6 - 15) + 10);   // slow, fast, slow
    const goOn = () => {
        const { to, x, y, ms, since, from: [x0, y0] } = way!, u = Math.min(1, (now - since) / ms), e = ease(u), b = to.getBoundingClientRect();
        const dx = b.left + b.width * x - x0, dy = b.top + b.height * y - y0, far = Math.hypot(dx, dy) || 1;
        const bend = Math.min(40, far * .1) * Math.sin(Math.PI * e) / far;   // nobody moves in a straight line
        put(x0 + dx * e - dy * bend, y0 + dy * e + dx * bend);
        if (u === 1) way = null;
    };
    const roll = () => {
        const { from, to, ms, since } = slide!, u = Math.min(1, (now - since) / ms);
        scrollTo({ top: from + (to - from) * ease(u), behavior: 'instant' });
        if (u === 1) slide = null;
    };

    // ---- The steps ------------------------------------------------------------------------------------------------------
    const count = (from: ParentNode) => from.querySelectorAll('[data-n]').forEach((el) => all.set(+el.dataset.n!, el));
    const DO: Record<string, (...more: any[]) => void> = {
        a: (el: HTMLElement, name: string, value: string | null) => { if (value === null) el.removeAttribute(name); else el.setAttribute(name, value); },
        t: write,
        h: (el: HTMLElement, html: string) => { el.innerHTML = html; count(el); },
        v: (el: HTMLInputElement | HTMLSelectElement, value: string) => { if ('options' in el) el.replaceChildren(new Option(value)); else el.value = value; },
        d: (el: HTMLElement) => el.remove(),
        r: (el: HTMLElement, top: number) => { el.scrollTop = top; },
        i: (el: HTMLElement, before: number, html: string) => { el.insertBefore(document.createRange().createContextualFragment(html), all.get(before) || null); count(el); },
        g: (el: HTMLElement, x: number, y: number, ms: number) => {
            const b = el.getBoundingClientRect();   // a mouse comes from where it was, a finger from just below
            way = { to: el, x, y, ms, since: now, from: TOUCH ? [b.left + b.width * x + 14, b.top + b.height * y + 54] : place };
            if (TOUCH) put(...way.from);
            lift = 0;
            hand.classList.add('is-there');
        },
        f: (el: HTMLElement | undefined, key?: boolean) => { mark(['at-focus', 'at-in'], el); mark(['at-key'], null); if (key) el?.classList.add('at-key'); },
        o: (el: HTMLElement | undefined) => { if (!TOUCH) mark(['at-hover'], el); },
        s: (top: number, ms: number) => { slide = { from: scrollY, to: top, ms, since: now }; },
        p: () => {
            tip.animate({ transform: ['scale(1)', 'scale(.82)', 'scale(1)'] }, { duration: 260, easing: 'ease-out' });
            ring.animate({ opacity: [0, 1, 0], transform: ['scale(.3)', 'scale(.5)', 'scale(1.3)'], offset: [0, .1, 1] }, { duration: 500, delay: 110 });
            if (TOUCH) lift = now + 420;   // and it is gone again
        },
    };
    const step = ([, what, ...more]: Step) => {
        if (what === 's' || what === 'p') { DO[what](...more); return; }
        const el = all.get(more[0] as number);
        if (el || what === 'f' || what === 'o') DO[what](el, ...more.slice(1));
    };
    const settle = () => document.getAnimations().forEach((a) => { try { a.finish(); } catch { /* one that never ends */ } });

    /** A scene: another page, from its beginning. still: without what moves when it opens. */
    const open = (i: number, still?: boolean) => {
        const scene = scenes[i];
        at = i;
        steps = scene.steps;
        next = now = last = 0;
        way = slide = null;
        lift = 0;
        ([[root, scene.root], [body, scene.body]] as const).forEach(([el, has]) => {
            [...el.attributes].forEach((a) => { if (!(a.name in has)) el.removeAttribute(a.name); });
            Object.entries(has).forEach(([name, value]) => el.setAttribute(name, value));
        });
        if (lighter) root.classList.add('no-chip');
        body.innerHTML = (typeof scene.html === 'number' ? scenes[scene.html].html : scene.html) as string;
        all = new Map([[scene.n[0], root], [scene.n[1], body]]);
        count(body);
        if (TOUCH) hand.classList.remove('is-there');
        scrollTo({ top: 0, behavior: 'instant' });
        charts = still || scene.still ? [] : [...body.querySelectorAll('.show-chart')];
        charts.forEach((c) => c.classList.add('is-waiting'));
        if (still || scene.still) settle();
    };
    const begin = (i: number, still?: boolean) => { open(i, still); tell({ at: i, ms: scenes[i].ms }); };
    const tick = (time: number) => {
        raf = 0;
        if (!on) return;
        now += Math.min(due + 100, last ? time - last : 0);   // (after a while out of sight it goes on where it was)
        last = time;
        while (next < steps.length && steps[next][0] <= now) step(steps[next++]);
        if (way) goOn();
        if (slide) roll();
        if (lift && now > lift) { lift = 0; hand.classList.remove('is-there'); }
        if (charts.length) charts = charts.filter((c) => { const seen = c.getBoundingClientRect().top < innerHeight - 90; if (seen) c.classList.replace('is-waiting', 'is-growing'); return !seen; });
        if (now >= scenes[at].ms) begin((at + 1) % scenes.length);
        // the hand and the page move with every picture of the screen; in between nothing is done until the next step
        due = way || slide || !last ? 0 : Math.max(0, Math.min(steps[next]?.[0] ?? Infinity, scenes[at].ms, lift || Infinity) - now);
        if (due > 25) nap = setTimeout(wake, due - 12); else wake();
    };
    const wake = () => { clearTimeout(nap); if (!raf) raf = requestAnimationFrame(tick); };
    const run = (go: boolean) => {
        if (on === go) return;
        on = go;
        last = due = 0;
        if (on) wake(); else clearTimeout(nap);
    };

    addEventListener('message', (e) => {
        const m = e.source === parent && e.data?.finloraShow;
        if (!m || !scenes.length) return;
        if ('go' in m) { begin(m.go); if (on) wake(); }
        if ('run' in m) run(m.run);
        if ('end' in m) {   // "reduce motion": the scene at its best moment, at once
            open(m.end, true);
            steps.forEach((s) => { if (s[0] <= scenes[m.end].best && !'gpo'.includes(s[1])) step(s[1] === 's' ? [0, 's', s[2], 0] : s); if (slide) { scrollTo({ top: slide.to, behavior: 'instant' }); slide = null; } });
            settle();
            tell({ at: m.end, ms: 0 });
        }
    });

    /** Called by the recording. */
    window.finloraShow = (list) => {
        scenes = list;
        [...document.styleSheets].forEach((sheet) => { try { redo(sheet); } catch { /* letters and icons from elsewhere */ } });
        root.append(hand);
        if (!TOUCH) { put(innerWidth * .7, innerHeight * .76); hand.classList.add('is-there'); }
        open(0, true);
        document.fonts.ready.then(() => requestAnimationFrame(() => tell({ ready: true, at: 0, ms: scenes[0].ms })));
    };
})();
