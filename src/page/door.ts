/*
 * The pages in front of the app (sign in, sign up, ...): the coin in the corner of the big F (authSide() in
 * src/server/layout.ts). coin.ts draws it; here it sways, turns right round now and then, looks at the mouse and flies up
 * when it is clicked. Where it can't be drawn, or movement isn't wanted, the picture of it stays.
 */
import { $ } from './lib/dom';

const place = $('.auth__coin');
if (place && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const canvas = document.createElement('canvas'), TURN = 2 * Math.PI;
    window.FinloraCoin(canvas).then((draw) => {
        if (!draw) return;
        let seen = false, running = false, toss = 0, mx = 0, my = 0, sx = 0, sy = 0;
        const size = () => {
            const sharp = Math.min(640, Math.round(place.clientWidth * Math.min(2, window.devicePixelRatio || 1) * 1.25));
            if (sharp && canvas.width !== sharp) canvas.width = canvas.height = sharp;
        };
        const step = (now: number) => {
            running = seen && !document.hidden;
            if (!running) return;
            const t = now / 1000, part = (t % 6) / 6, e = Math.min(1, Math.max(0, (part - .7) / .27)), flip = e < .5 ? 4 * e ** 3 : 1 - (2 - 2 * e) ** 3 / 2;
            sx += (mx - sx) * .12;
            sy += (my - sy) * .12;
            let tilt = .12 * Math.sin(t * 1.4) - sy * .35, up = 0;
            if (toss) {
                const p = (now - toss) / 950;
                if (p >= 1) toss = 0;
                else { up = 4 * p * (1 - p) * place.clientWidth * .55; tilt += TURN * 3 * (1 - (1 - p) ** 1.6); }
            }
            if (!draw(.34 * Math.sin(t * 1.05) + flip * TURN + sx * .5, tilt, 0, 1.12)) { canvas.remove(); place.classList.remove('is-live'); running = false; return; }
            canvas.style.transform = up ? 'translateY(' + (-up).toFixed(1) + 'px)' : '';
            if (toss) requestAnimationFrame(step);
            else setTimeout(() => requestAnimationFrame(step), 20);   // playing: 30 pictures a second are enough
        };
        const go = () => { if (!running) { running = true; requestAnimationFrame(step); } };
        size();
        place.append(canvas);
        place.classList.add('is-live');
        new ResizeObserver(size).observe(place);
        new IntersectionObserver((s) => { seen = s[s.length - 1].isIntersecting; go(); }).observe(place);
        document.addEventListener('visibilitychange', go);
        window.addEventListener('pointermove', (e) => { mx = e.clientX / window.innerWidth - .5; my = e.clientY / window.innerHeight - .5; }, { passive: true });
        place.addEventListener('click', () => { if (!toss) toss = performance.now(); });
    }).catch(() => { /* the picture stays */ });
}
