/*
 * The pages in front of the app (sign in, sign up, ...): behind the card the colours of the logo flow like silk, and on its upper
 * edge lies the coin. It sways, turns right round now and then, looks at the mouse and flies up when it is clicked. The graphics
 * chip draws both (the coin: coin.ts), as often as the screen shows a new picture. Without one the colours lie still (theme.css) and the
 * coin is a picture; where movement isn't wanted, the silk is one as well. When nobody is there, all of it rests (app.ts).
 */
import { chip, picture } from './lib/chip';
import { $ } from './lib/dom';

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
        gl.uniform1f(moment, t % (200 * Math.PI) - 100 * Math.PI);   // every speed in cloth() is so many hundredths, so it begins anew without a jump: the chip's numbers are too coarse for a whole day in seconds, and the silk got stripes
        gl.uniform2f(look, x, -y);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
}

const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches, TURN = 2 * Math.PI;
const scene = $('.auth__scene')!, place = $('.auth__coin')!, cloth = document.createElement('canvas'), metal = document.createElement('canvas');
let silk = weave(cloth), coin: DrawCoin | null = null, running = false, seen = false, rests = false, painted = 0, rested = 0, late = 0;
let toss = 0, mx = 0, my = 0, sx = 0, sy = 0, points = 230400, pace = 16;

/** Seconds that go on from one of these pages to the next, so nothing jumps between them. late: how long it has rested on this one. */
const clock = (now: number) => (performance.timeOrigin + now) / 1000 % 86400 - late;

const step = (now: number) => {
    const t = clock(now), part = (t % 6) / 6;
    if (document.hidden || (rests && !toss && part < .7)) { running = false; rested = now; return; }
    requestAnimationFrame(step);
    const gap = Math.min(50, now - painted), quick = toss || part >= .7 && part < .97 || Math.abs(mx - sx) + Math.abs(my - sy) > .01;
    if (gap < (quick ? 6.5 : 12)) return;   // with every picture of the screen (not over 150 a second); while it all only sways, 60 are enough
    painted = now;
    if ((pace += (gap - pace) * .03) > 24 && now > 3000 && points > 90000) { points *= .6; pace = 16; size(); }   // a weak chip gets less to do
    const follow = 1 - Math.exp(-gap / 280);
    sx += (mx - sx) * follow;
    sy += (my - sy) * follow;
    silk?.(t, sx, sy);
    if (coin && seen) {
        const e = Math.min(1, Math.max(0, (part - .7) / .27)), flip = e < .5 ? 4 * e ** 3 : 1 - (2 - 2 * e) ** 3 / 2;
        let tilt = .12 * Math.sin(t * 1.4) - sy * .35, up = 0;
        if (toss) {
            const p = (now - toss) / 950;
            if (p >= 1) toss = 0;
            else { up = 4 * p * (1 - p) * Math.min(place.clientWidth * .55, Math.max(0, place.getBoundingClientRect().top)); tilt += TURN * 3 * (1 - (1 - p) ** 1.6); }
        }
        if (coin(.34 * Math.sin(t * 1.05) + flip * TURN + sx * .5, tilt)) metal.style.transform = up ? 'translateY(' + (-up).toFixed(1) + 'px)' : '';
        else { metal.remove(); place.classList.remove('is-live'); coin = null; }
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
    silk(CALM ? 188 : clock(rested || performance.now()), sx, sy);
};
if (silk) {
    size();   // there from the first moment (this script is waited for: authPage() in src/server/layout.ts)
    scene.append(cloth);
    new ResizeObserver(size).observe(scene);
    cloth.addEventListener('webglcontextlost', () => { silk = null; cloth.remove(); });
}
if (!CALM) {
    window.FinloraCoin(metal).then((draw) => {
        if (!draw) return;
        coin = draw;
        const sharp = () => {
            const px = Math.min(640, Math.round(place.clientWidth * Math.min(2, window.devicePixelRatio || 1) * 1.25));
            if (px && metal.width !== px) metal.width = metal.height = px;
        };
        sharp();
        draw(0);   // (in a tab nobody looks at, nothing else is drawn yet)
        place.append(metal);
        place.classList.add('is-live');
        new ResizeObserver(sharp).observe(place);
        new IntersectionObserver((s) => { seen = s[s.length - 1].isIntersecting; }).observe(place);
        place.addEventListener('click', () => { if (!toss) toss = performance.now(); });
    }).catch(() => { /* the picture stays */ });
    document.addEventListener('visibilitychange', go);
    document.addEventListener('page:rest', (e) => { rests = e.detail; go(); });
    window.addEventListener('pointermove', (e) => { mx = e.clientX / window.innerWidth - .5; my = e.clientY / window.innerHeight - .5; }, { passive: true });
    go();
}
