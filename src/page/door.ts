/*
 * The pages in front of the app (sign in, sign up, ...): behind the card the colours of the logo flow like silk, and on its upper
 * edge lies the coin. It sways, turns right round now and then, looks at the mouse and flies up when it is clicked. The graphics
 * chip draws both (the coin: coin.ts), as often as the screen shows a new picture. In a browser without one the processor paints the
 * silk, coarser and less often, and the coin is a picture that turns. Where movement isn't wanted, both are pictures that lie still.
 * When nobody is there, all of it rests (app.ts).
 */
import { chip, chipWorks, picture } from './lib/chip';
import { $ } from './lib/dom';

const TURN = 2 * Math.PI;
const SILK = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 size, look; uniform float t;
vec3 logo(float x) {                                     // its green, blue and violet, from one side to the other
    vec3 green = vec3(.060, .760, .550), blue = vec3(.130, .530, .980), violet = vec3(.520, .340, .980);
    return x < .5 ? mix(green, blue, smoothstep(0., 1., x * 2.)) : mix(blue, violet, smoothstep(0., 1., x * 2. - 1.));
}
float cloth(vec2 p) {                                    // how high it lies: long folds, and finer ones on them
    p += .46 * vec2(sin(p.y * .95 + t * .24), cos(p.x * .8 - t * .19));
    p += .21 * vec2(sin(p.y * 2.3 - t * .29 + 1.3), cos(p.x * 1.7 + t * .25 + .7));
    float a = p.x * .95 + p.y * 1.9;
    return sin(a * 1.35 + t * .21) * .5 + sin(a * 2.9 - p.x * .8 - t * .16 + 1.7) * .22 + sin(a * 5.3 + p.x * 1.6 + t * .25) * .085 + sin(a * 9.1 - p.y * 1.2 - t * .2) * .026;
}
void main() {
    vec2 uv = gl_FragCoord.xy / size, p = (uv - .5) * vec2(size.x / size.y, 1.) * 1.7 + look * .14;
    float e = .01, h = cloth(p);
    vec3 n = normalize(vec3((h - vec2(cloth(p + vec2(e, 0)), cloth(p + vec2(0, e)))) / e * .36, 1.)), l = normalize(vec3(-.35, .75, .72)), l2 = normalize(vec3(.85, -.25, .55));
    float shine = pow(max(reflect(-l, n).z, 0.), 9.), warm = pow(max(reflect(-l2, n).z, 0.), 7.);
    vec3 c = logo(clamp(uv.x * .80 + (1. - uv.y) * .30 + h * .16 - .06, 0., 1.));
    c = mix(c * vec3(.62, .70, .86), c * 1.12 + .02, smoothstep(.12, .95, dot(n, l)));
    c = mix(mix(c, vec3(.90, .98, 1.), shine * .55), vec3(1., .88, .42), warm * .30);
    o = vec4(min(c, 1.), 1.);
}`;

/** The silk on this canvas: paints it as it lies at a moment (in seconds), seen a little from the side the mouse is on. */
function weave(canvas: HTMLCanvasElement) {
    const gl = chip(canvas, false), program = gl && picture(gl, SILK);
    if (!gl || !gl.getProgramParameter(program!, gl.LINK_STATUS)) return null;
    gl.useProgram(program);
    const [size, moment, look] = ['size', 't', 'look'].map((name) => gl.getUniformLocation(program!, name));
    return (t: number, x: number, y: number) => {
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform2f(size, canvas.width, canvas.height);
        gl.uniform1f(moment, t);
        gl.uniform2f(look, x, -y);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
}

/**
 * The same silk without a graphics chip: the processor works it out, the same sums as in SILK for far fewer points, and the browser
 * stretches them. It is soft, so that hardly shows.
 */
function weaveByHand(canvas: HTMLCanvasElement) {
    const pen = canvas.getContext('2d', { alpha: false }), FINE = 16384, sines = Float32Array.from({ length: FINE + 1 }, (_, i) => Math.sin(i / FINE * TURN));
    if (!pen) return null;
    /** Math.sin() from a list: several times as quick. */
    const sin = (x: number) => { const at = x * (FINE / TURN), i = Math.floor(at), a = sines[i & FINE - 1]; return a + (sines[(i & FINE - 1) + 1] - a) * (at - i); };
    const smooth = (x: number) => x * x * (3 - 2 * x), GREEN = [15.3, 193.8, 140.3], BLUE = [33.2, 135.2, 249.9], VIOLET = [132.6, 86.7, 249.9];
    const logo = Float32Array.from({ length: 257 * 3 }, (_, i) => { const x = Math.floor(i / 3) / 128, [a, b] = x < 1 ? [GREEN, BLUE] : [BLUE, VIOLET], k = smooth(x < 1 ? x : x - 1); return a[i % 3] + (b[i % 3] - a[i % 3]) * k; });
    let sheet = pen.createImageData(1, 1), high = new Float32Array(0), dip = high;
    return (t: number, lookX: number, lookY: number) => {
        const w = canvas.width, h = canvas.height, far = 1.7 / h, W = w + 1;   // far: from one point to the next
        if (sheet.width !== w || sheet.height !== h) { sheet = pen.createImageData(w, h); high = new Float32Array(W * (h + 1)); dip = new Float32Array(W); }
        // how high it lies: one row and one column more than there are points, for the slope towards the next one
        for (let i = 0; i < W; i++) dip[i] = .46 * sin(((i + .5 - w / 2) * far + lookX * .14) * .8 - t * .19 + Math.PI / 2);
        for (let j = 0, k = 0; j <= h; j++) {
            const y0 = (h / 2 + .5 - j) * far - lookY * .14, x0 = lookX * .14 + .46 * sin(y0 * .95 + t * .24);
            for (let i = 0; i < W; i++, k++) {
                const x1 = (i + .5 - w / 2) * far + x0, y1 = y0 + dip[i], x = x1 + .21 * sin(y1 * 2.3 - t * .29 + 1.3), y = y1 + .21 * sin(x1 * 1.7 + t * .25 + .7 + Math.PI / 2), a = x * .95 + y * 1.9;
                high[k] = sin(a * 1.35 + t * .21) * .5 + sin(a * 2.9 - x * .8 - t * .16 + 1.7) * .22 + sin(a * 5.3 + x * 1.6 + t * .25) * .085 + sin(a * 9.1 - y * 1.2 - t * .2) * .026;
            }
        }
        const out = sheet.data;
        for (let j = 0, d = 0; j < h; j++) for (let i = 0; i < w; i++, d += 4) {
            const k = (j + 1) * W + i, up = high[k], nx = (up - high[k + 1]) / far * .36, ny = (up - high[k - W]) / far * .36, nz = 1 / Math.sqrt(nx * nx + ny * ny + 1);
            const lit = (-.319 * nx + .6837 * ny + .6563) * nz, s1 = Math.max(0, 2 * lit * nz - .6563), s2 = Math.max(0, 2 * (.8151 * nx - .2397 * ny + .5274) * nz * nz - .5274);
            const q = Math.min(1, Math.max(0, (lit - .12) / .83)), day = q * q * (3 - 2 * q), s4 = s1 * s1 * s1 * s1, shine = s4 * s4 * s1 * .55, s3 = s2 * s2 * s2, warm = s3 * s3 * s2 * .3;
            const c = Math.round(Math.min(1, Math.max(0, (i + .5) / w * .8 + (j + .5) / h * .3 + up * .16 - .06)) * 256) * 3;
            const r = logo[c] * (.62 + .5 * day) + 5 * day, g = logo[c + 1] * (.7 + .42 * day) + 5 * day, b = logo[c + 2] * (.86 + .26 * day) + 5 * day;
            const r2 = r + (229.5 - r) * shine, g2 = g + (249.9 - g) * shine, b2 = b + (255 - b) * shine;
            out[d] = r2 + (255 - r2) * warm;   // (what is too bright for a point stops at 255 by itself)
            out[d + 1] = g2 + (224.4 - g2) * warm;
            out[d + 2] = b2 + (107.1 - b2) * warm;
            out[d + 3] = 255;
        }
        pen.putImageData(sheet, 0, 0);
    };
}

/** The coin by hand: a picture of each side, which the browser turns. */
function turnPictures(coin: HTMLElement, picture: HTMLImageElement): DrawCoin {
    const sides = [0, 1].map(() => picture.cloneNode() as HTMLImageElement);
    sides[1].src = picture.src.replace('coin.webp', 'coin-rp.webp');
    coin.append(...sides);
    return (spin, tilt = 0) => {
        sides.forEach((side, i) => { side.style.transform = 'perspective(' + Math.round(coin.clientWidth * 3.2) + 'px) rotateX(' + (-tilt).toFixed(3) + 'rad) rotateY(' + (spin + i * Math.PI).toFixed(3) + 'rad)'; });
        return true;
    };
}

/**
 * How much there is to do. points: of the silk, and the fewest it still looks good with; moving, swaying: the milliseconds between two
 * pictures while it all moves, and while it only sways; tired: a picture that takes this long, on average, is too much work.
 */
const CHIP = { points: 230400, fewest: 90000, moving: 6.5 /* every picture of the screen, not over 150 a second */, swaying: 12 /* 60 are enough */, tired: 24 };
const HAND = { points: 36000, fewest: 15000, moving: 31, swaying: 48, tired: 75 };

const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const scene = $('.auth__scene')!, place = $('.auth__coin')!;
let work = CHIP, points = work.points, pace = work.swaying;
let cloth = document.createElement('canvas'), silk = weave(cloth), metal: HTMLElement | null = null, coin: DrawCoin | null = null;
let running = false, seen = false, rests = false, painted = 0, rested = 0, late = 0, toss = 0, mx = 0, my = 0, sx = 0, sy = 0;

/** Seconds that go on from one of these pages to the next, so nothing jumps between them. late: how long it has rested on this one. */
const clock = (now: number) => (performance.timeOrigin + now) / 1000 % 86400 - late;
/** Lays the silk as it is at a moment. Every speed in cloth() is so many hundredths, so t may begin anew without a jump: the chip's
 *  numbers are too coarse for a whole day in seconds, and the silk got stripes. */
const lay = (t: number) => silk?.(t % (100 * TURN) - 50 * TURN, sx, sy);

const step = (now: number) => {
    const t = clock(now), part = (t % 6) / 6;
    if (document.hidden || (rests && !toss && part < .7)) { running = false; rested = now; return; }
    requestAnimationFrame(step);
    const gap = Math.min(2 * work.tired, now - painted), quick = toss || part >= .7 && part < .97 || Math.abs(mx - sx) + Math.abs(my - sy) > .01;
    if (gap < (quick ? work.moving : work.swaying)) return;
    painted = now;
    if ((pace += (gap - pace) * .03) > work.tired && now > 3000 && points > work.fewest) { points *= .6; pace = work.swaying; size(); }
    const follow = 1 - Math.exp(-gap / 280);
    sx += (mx - sx) * follow;
    sy += (my - sy) * follow;
    lay(t);
    if (coin && seen) {
        const e = Math.min(1, Math.max(0, (part - .7) / .27)), flip = e < .5 ? 4 * e ** 3 : 1 - (2 - 2 * e) ** 3 / 2;
        let tilt = .12 * Math.sin(t * 1.4) - sy * .35, up = 0;
        if (toss) {
            const p = (now - toss) / 950;
            if (p >= 1) toss = 0;
            else { up = 4 * p * (1 - p) * Math.min(place.clientWidth * .55, Math.max(0, place.getBoundingClientRect().top)); tilt += TURN * 3 * (1 - (1 - p) ** 1.6); }
        }
        if (coin(.34 * Math.sin(t * 1.05) + flip * TURN + sx * .5, tilt)) metal!.style.transform = up ? 'translateY(' + (-up).toFixed(1) + 'px)' : '';
        else coinByHand();   // the chip took its canvas away
    }
};
const go = () => {
    if (CALM || running || document.hidden) return;
    running = true;
    if (rested) late += (performance.now() - rested) / 1000;
    rested = 0;
    requestAnimationFrame(step);
};

/** As many points as are needed and no more: the silk is soft, so the browser may stretch it. */
const size = () => {
    const w = scene.clientWidth, h = scene.clientHeight, k = Math.min(1, Math.sqrt(points / (w * h)));
    if (!silk || !w || !h) return;
    cloth.width = Math.round(w * k);
    cloth.height = Math.round(h * k);
    lay(CALM ? 188 : clock(rested || performance.now()));
};
/** Where there is no chip, or when it takes its canvas away: the processor goes on. */
const silkByHand = () => {
    cloth.remove();
    cloth = document.createElement('canvas');   // (one is for the chip or for the processor, never for both)
    silk = weaveByHand(cloth);
    work = HAND;
    points = work.points;
    pace = work.swaying;
    size();
    scene.append(cloth);
};
chipWorks(!!silk);
if (silk) {
    cloth.addEventListener('webglcontextlost', () => { chipWorks(false); silkByHand(); });
    size();   // there from the first moment (this script is waited for: authPage() in src/server/layout.ts)
    scene.append(cloth);
} else silkByHand();
new ResizeObserver(() => size()).observe(scene);

const wear = (its: HTMLElement, draw: DrawCoin) => {
    metal?.remove();
    metal = its;
    coin = draw;
    place.append(its);
    draw(0);   // (in a tab nobody looks at, nothing else is drawn yet)
    place.classList.add('is-live');
};
const coinByHand = () => { const pair = document.createElement('span'); wear(pair, turnPictures(pair, $<HTMLImageElement>('img', place)!)); };
if (!CALM) {
    const canvas = document.createElement('canvas');
    window.FinloraCoin(canvas).then((draw) => {
        if (!draw) { coinByHand(); return; }
        const sharp = () => {
            const px = Math.min(640, Math.round(place.clientWidth * Math.min(2, window.devicePixelRatio || 1) * 1.25));
            if (px && canvas.width !== px) canvas.width = canvas.height = px;
        };
        sharp();
        wear(canvas, draw);
        new ResizeObserver(sharp).observe(place);
    }).catch(() => { /* the picture stays */ });
    new IntersectionObserver((s) => { seen = s[s.length - 1].isIntersecting; }).observe(place);
    place.addEventListener('click', () => { if (coin && !toss) toss = performance.now(); });
    document.addEventListener('visibilitychange', go);
    document.addEventListener('page:rest', (e) => { rests = e.detail; go(); });
    window.addEventListener('pointermove', (e) => { mx = e.clientX / window.innerWidth - .5; my = e.clientY / window.innerHeight - .5; }, { passive: true });
    go();
}
