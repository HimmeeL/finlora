/*
 * The coin of the front page: Finlora's sign on one side, "Rp" on the other. The graphics chip draws it, so it is sharp at any
 * size, can turn any way and costs no download. FinloraCoin(canvas) answers with draw(), or with null where that isn't possible
 * (landing.ts then keeps the ready-made picture).
 */
window.FinloraCoin = async function (canvas) {
    'use strict';
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' });
    if (!gl) return null;
    const card = gl.getExtension('WEBGL_debug_renderer_info');
    if (/swiftshader|software|basic render/i.test(card ? gl.getParameter(card.UNMASKED_RENDERER_WEBGL) : '') && !/[?&]coin=always/.test(location.search)) return null;   // no graphics chip: the processor would have to paint it

    const vertex = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0, 1); }`;
    const fragment = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
out vec4 o;
uniform vec2 size; uniform float spin, tilt, roll, zoom; uniform sampler2D face, back;
const float T = .115, RIM = .845;                        // half the thickness, where the raised rim begins
float sign_(vec2 p, bool front) { vec2 q = p * .5 + .5; return (front ? textureLod(face, q, 0.).r : textureLod(back, q, 0.).r) - .5; }   // + inside the sign, in coin radii
float relief(vec2 p, bool front) {                       // how high the metal stands: rim, sign, a ring of beads
    float r = length(p), rim = smoothstep(RIM - .035, RIM + .012, r) - smoothstep(.965, 1., r) * .55;
    float a = atan(p.y, p.x) * 60. / 6.2831853, bead = length(vec2((fract(a) - .5) * 6.2831853 * .775 / 60., r - .775));
    return .046 * rim + .050 * smoothstep(-.002, .034, sign_(p, front)) + .030 * r * r + .016 * smoothstep(.026, .008, bead);
}
float map(vec3 p) {                                      // the distance to the coin
    float r = length(p.xy), z = abs(p.z), reed = .0065 * smoothstep(T + .03, T - .035, z) * cos(atan(p.y, p.x) * 96.);
    float side = r - (1. - .0065 + reed) + .055 * smoothstep(T - .02, T + .05, z) * smoothstep(.93, 1., r);
    float lid = z - (T - .038 + (p.z > 0. ? relief(p.xy, true) : relief(vec2(-p.x, p.y), false)));
    float e = max(.03 - abs(side - lid), 0.) / .03;
    return max(side, lid) + e * e * .0075;
}
vec3 normal(vec3 p) { vec2 h = vec2(.0024, -.0024); return normalize(h.xyy * map(p + h.xyy) + h.yyx * map(p + h.yyx) + h.yxy * map(p + h.yxy) + h.xxx * map(p + h.xxx)); }
mat3 turned() {
    float a = cos(tilt), b = sin(tilt), c = cos(spin), d = sin(spin), e = cos(roll), f = sin(roll);
    return mat3(e, f, 0, -f, e, 0, 0, 0, 1) * mat3(1, 0, 0, 0, a, b, 0, -b, a) * mat3(c, 0, -d, 0, 1, 0, d, 0, c);
}
float lamp(vec3 d, vec3 n, vec3 v, vec3 u, vec2 s, float soft) { float k = dot(d, n); if (k <= 0.) return 0.; vec2 e = smoothstep(s + soft, s - soft, abs(vec2(dot(d, u), dot(d, v)) / k)); return e.x * e.y; }
float room(vec3 d) {                                     // how bright the room is that the metal mirrors
    float c = mix(.50, 1.12, smoothstep(-.8, .8, d.y + .35 * sin(d.x * 2.6)));
    c += 1.53 * lamp(d, vec3(-.546, .634, .546), vec3(-.450, .378, -.809), vec3(.707, .674, -.215), vec2(.62, .30), .16);
    c += 1.08 * lamp(d, vec3(.869, .229, .439), vec3(-.451, 0., .893), vec3(-.204, .973, -.103), vec2(.95, .12), .07);
    return c + .45 * lamp(d, vec3(0., -.196, .981), vec3(0., .981, .196), vec3(1., 0., 0.), vec2(.30, .55), .3);
}
void main() {
    vec2 uv = (gl_FragCoord.xy - size * .5) / (size.y * .5);
    mat3 M = turned(); vec3 ray = normalize(vec3(uv * zoom, -7.)), O = vec3(0., 0., 7.) * M, D = ray * M;   // in the coin's own space
    // where the ray enters the box around the coin (a cylinder with a lid on each side)
    float A = dot(D.xy, D.xy), B = dot(O.xy, D.xy), C = dot(O.xy, O.xy) - 1.004, q = B * B - A * C;
    o = vec4(0); if (q < 0.) return;
    q = sqrt(q); vec2 z = (vec2(-1., 1.) * (T + .045) * sign(D.z) - O.z) / (abs(D.z) < 1e-5 ? 1e-5 : D.z);
    float t = max((-B - q) / A, z.x), end = min((-B + q) / A, z.y), d = 1.; if (t > end) return;
    for (int i = 0; i < 56; i++) { d = map(O + D * t); if (d < .0007 || t > end) break; t += d * .66; }
    if (d > .005) return;
    vec3 p = O + D * t, n = normal(p), N = M * n, V = -ray, R = reflect(ray, N);
    float ao = clamp(.55 + 9. * map(p + n * .05), 0., 1.) * clamp(.6 + 20. * map(p + n * .02), 0., 1.), light = dot(N, vec3(-.4369, .6752, .5957));
    float mirror = (room(R) * 2. + room(normalize(R + vec3(.15, .1, 0))) + room(normalize(R - vec3(.15, .1, 0))) + room(normalize(R + vec3(-.1, .15, 0))) + room(normalize(R - vec3(-.1, .15, 0)))) / 6.;
    float x = .25 + .25 * light + .5 * smoothstep(.45, 1.75, mirror);
    // the sheen of struck metal: two bright wings from the middle, which turn while the coin turns
    float r = length(p.xy); vec2 along = p.xy / max(r, 1e-3); bool front = p.z > 0.;
    vec2 h = normalize((normalize(vec3(-.547, .617, .597) + V) * M).xy + 1e-4);
    float wing = pow(abs(dot(along, h)), 5.), cross_ = pow(abs(dot(along, vec2(-h.y, h.x))), 4.);
    float raised = max(smoothstep(-.002, .034, sign_(front ? p.xy : vec2(-p.x, p.y), front)), smoothstep(RIM - .035, RIM + .012, r));
    x += smoothstep(.90, .985, abs(n.z)) * mix(-.17 + .34 * wing * smoothstep(0., .35, r) - .10 * cross_, .13 + .10 * wing, raised);
    x = clamp(x, 0., 1.) * mix(.62, 1., ao);
    vec3 c = mix(vec3(.780, .560, .040), vec3(1., .800, .120), smoothstep(0., .44, x));       // the logo's yellow, lighter and darker
    c = mix(c, vec3(1., .905, .46), smoothstep(.42, .74, x)); c = mix(c, vec3(1., .985, .86), smoothstep(.72, 1., x));
    vec3 glow = mix(mix(vec3(.10, .80, .58), vec3(.30, .52, 1.), smoothstep(-.35, .35, R.x)), vec3(.62, .42, 1.), smoothstep(.25, .85, R.x));   // green, blue and violet along the edge
    c = mix(c, glow, clamp(pow(1. - max(dot(N, V), 0.), 3.) * .5 * smoothstep(.45, -.55, R.y), 0., .5));
    c += vec3(1., .97, .85) * pow(max(dot(N, normalize(vec3(-.4369, .6752, .5957) + V)), 0.), 120.) * .55;
    o = vec4(min(c, 1.), 1.);
}`;
    const part = (type: number, text: string) => { const s = gl.createShader(type); gl.shaderSource(s!, text); gl.compileShader(s!); return s; };
    const program = gl.createProgram();
    gl.attachShader(program, part(gl.VERTEX_SHADER, vertex)!);
    gl.attachShader(program, part(gl.FRAGMENT_SHADER, fragment)!);
    gl.linkProgram(program);
    const wait = gl.getExtension('KHR_parallel_shader_compile');   // the page goes on while the chip's program is being made
    while (wait && !gl.getProgramParameter(program, wait.COMPLETION_STATUS_KHR)) await new Promise((r) => setTimeout(r, 30));
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);

    /** A sign as a picture of distances: .5 on its edge, more inside (in coin radii). Exact, after Felzenszwalb and Huttenlocher. */
    const N = 256, FAR = 1e12;
    function distances(unit: number, paint: (x: CanvasRenderingContext2D, r: number) => void) {
        const k = document.createElement('canvas');
        k.width = k.height = N;
        const x = k.getContext('2d', { willReadFrequently: true })!;
        x.translate(N / 2, N / 2);
        paint(x, N / 2);
        const seen = x.getImageData(0, 0, N, N).data, f = new Float64Array(N), v = new Int32Array(N), z = new Float64Array(N + 1);
        const line = (g: Float64Array, from: number, step: number) => {
            for (let i = 0; i < N; i++) f[i] = g[from + i * step];
            let q = 0;
            v[0] = 0; z[0] = -FAR; z[1] = FAR;
            for (let i = 1; i < N; i++) {
                let s;
                do { const r = v[q]; s = (f[i] - f[r] + i * i - r * r) / (i - r) / 2; } while (s <= z[q] && --q > -1);
                q++; v[q] = i; z[q] = s; z[q + 1] = FAR;
            }
            q = 0;
            for (let i = 0; i < N; i++) { while (z[q + 1] < i) q++; const r = v[q]; g[from + i * step] = f[r] + (i - r) * (i - r); }
        };
        const field = (inside: boolean) => {
            const g = Float64Array.from({ length: N * N }, (_, i) => { const a = seen[i * 4 + 3] / 255; return inside ? (a > .5 ? FAR : a * a) : (a > .5 ? (1 - a) * (1 - a) : FAR); });
            for (let i = 0; i < N; i++) line(g, i, N);
            for (let i = 0; i < N; i++) line(g, i * N, 1);
            return g;
        };
        const inner = field(true), outer = field(false), out = new Uint8Array(N * N);
        for (let y = 0; y < N; y++) for (let i = 0; i < N; i++) out[(N - 1 - y) * N + i] = Math.max(0, Math.min(255, Math.round((.5 + (Math.sqrt(inner[y * N + i]) - Math.sqrt(outer[y * N + i])) / (N / 2)) * 255)));
        gl!.activeTexture(gl!.TEXTURE0 + unit);
        gl!.bindTexture(gl!.TEXTURE_2D, gl!.createTexture());
        gl!.pixelStorei(gl!.UNPACK_ALIGNMENT, 1);
        gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.R8, N, N, 0, gl!.RED, gl!.UNSIGNED_BYTE, out);
        for (const [what, how] of [[gl!.TEXTURE_MIN_FILTER, gl!.LINEAR], [gl!.TEXTURE_MAG_FILTER, gl!.LINEAR], [gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE], [gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE]]) gl!.texParameteri(gl!.TEXTURE_2D, what, how);
    }
    await document.fonts.load('800 100px "Plus Jakarta Sans"').catch(() => {});
    distances(0, (x, r) => {   // the F of the logo (assets/images/favicon.svg) with its coin
        x.scale(r / 312, r / 312);
        x.translate(-256, -256);
        x.fill(new Path2D('M112,212a124,124 0 0 1 124,-124H386a14,14 0 0 1 14,14a100,100 0 0 1 -100,100H230a24,24 0 0 0 -24,24V410a14,14 0 0 1 -14,14a80,80 0 0 1 -80,-80Z'));
        x.beginPath(); x.arc(292, 288, 60, 0, 7); x.fill();
    });
    distances(1, (x, r) => { x.font = '800 ' + r * .86 + 'px "Plus Jakarta Sans", sans-serif'; x.textAlign = 'center'; x.fillText('Rp', 0, r * .235); });
    const at = (name: string) => gl.getUniformLocation(program, name), where = { size: at('size'), spin: at('spin'), tilt: at('tilt'), roll: at('roll'), zoom: at('zoom') };
    gl.uniform1i(at('face'), 0);
    gl.uniform1i(at('back'), 1);
    gl.clearColor(0, 0, 0, 0);
    let lost = false;
    canvas.addEventListener('webglcontextlost', () => { lost = true; });
    /** Angles in radians. zoom: half the height of the canvas, in coin radii. false when the graphics chip took the canvas away. */
    return function draw(spin: number, tilt = 0, roll = 0, zoom = 1.12) {
        if (lost) return false;
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform2f(where.size, canvas.width, canvas.height);
        gl.uniform1f(where.spin, spin);
        gl.uniform1f(where.tilt, tilt);
        gl.uniform1f(where.roll, roll);
        gl.uniform1f(where.zoom, zoom);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        return true;
    };
};
