/* Made from src/page/coin.ts: change that file, then "npm run build". */
"use strict";(()=>{window.FinloraCoin=async function(p){"use strict";let e=p.getContext("webgl2",{alpha:!0,premultipliedAlpha:!0,antialias:!1,powerPreference:"low-power"});if(!e)return null;let R=e.getExtension("WEBGL_debug_renderer_info");if(/swiftshader|software|basic render/i.test(R?e.getParameter(R.UNMASKED_RENDERER_WEBGL):"")&&!/[?&]coin=always/.test(location.search))return null;let P=`#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0, 1); }`,I=`#version 300 es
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
}`,T=(r,s)=>{let c=e.createShader(r);return e.shaderSource(c,s),e.compileShader(c),c},m=e.createProgram();e.attachShader(m,T(e.VERTEX_SHADER,P)),e.attachShader(m,T(e.FRAGMENT_SHADER,I)),e.linkProgram(m);let _=e.getExtension("KHR_parallel_shader_compile");for(;_&&!e.getProgramParameter(m,_.COMPLETION_STATUS_KHR);)await new Promise(r=>setTimeout(r,30));if(!e.getProgramParameter(m,e.LINK_STATUS))return null;e.useProgram(m);let t=256,u=1e12;function b(r,s){let c=document.createElement("canvas");c.width=c.height=t;let x=c.getContext("2d",{willReadFrequently:!0});x.translate(t/2,t/2),s(x,t/2);let E=x.getImageData(0,0,t,t).data,g=new Float64Array(t),y=new Int32Array(t),d=new Float64Array(t+1),A=(i,a,l)=>{for(let o=0;o<t;o++)g[o]=i[a+o*l];let n=0;y[0]=0,d[0]=-u,d[1]=u;for(let o=1;o<t;o++){let f;do{let w=y[n];f=(g[o]-g[w]+o*o-w*w)/(o-w)/2}while(f<=d[n]&&--n>-1);n++,y[n]=o,d[n]=f,d[n+1]=u}n=0;for(let o=0;o<t;o++){for(;d[n+1]<o;)n++;let f=y[n];i[a+o*l]=g[f]+(o-f)*(o-f)}},D=i=>{let a=Float64Array.from({length:t*t},(l,n)=>{let o=E[n*4+3]/255;return i?o>.5?u:o*o:o>.5?(1-o)*(1-o):u});for(let l=0;l<t;l++)A(a,l,t);for(let l=0;l<t;l++)A(a,l*t,1);return a},N=D(!0),S=D(!1),M=new Uint8Array(t*t);for(let i=0;i<t;i++)for(let a=0;a<t;a++)M[(t-1-i)*t+a]=Math.max(0,Math.min(255,Math.round((.5+(Math.sqrt(N[i*t+a])-Math.sqrt(S[i*t+a]))/(t/2))*255)));e.activeTexture(e.TEXTURE0+r),e.bindTexture(e.TEXTURE_2D,e.createTexture()),e.pixelStorei(e.UNPACK_ALIGNMENT,1),e.texImage2D(e.TEXTURE_2D,0,e.R8,t,t,0,e.RED,e.UNSIGNED_BYTE,M);for(let[i,a]of[[e.TEXTURE_MIN_FILTER,e.LINEAR],[e.TEXTURE_MAG_FILTER,e.LINEAR],[e.TEXTURE_WRAP_S,e.CLAMP_TO_EDGE],[e.TEXTURE_WRAP_T,e.CLAMP_TO_EDGE]])e.texParameteri(e.TEXTURE_2D,i,a)}await document.fonts.load('800 100px "Plus Jakarta Sans"').catch(()=>{}),b(0,(r,s)=>{r.scale(s/312,s/312),r.translate(-256,-256),r.fill(new Path2D("M112,212a124,124 0 0 1 124,-124H386a14,14 0 0 1 14,14a100,100 0 0 1 -100,100H230a24,24 0 0 0 -24,24V410a14,14 0 0 1 -14,14a80,80 0 0 1 -80,-80Z")),r.beginPath(),r.arc(292,288,60,0,7),r.fill()}),b(1,(r,s)=>{r.font="800 "+s*.86+'px "Plus Jakarta Sans", sans-serif',r.textAlign="center",r.fillText("Rp",0,s*.235)});let h=r=>e.getUniformLocation(m,r),v={size:h("size"),spin:h("spin"),tilt:h("tilt"),roll:h("roll"),zoom:h("zoom")};e.uniform1i(h("face"),0),e.uniform1i(h("back"),1),e.clearColor(0,0,0,0);let z=!1;return p.addEventListener("webglcontextlost",()=>{z=!0}),function(s,c=0,x=0,E=1.12){return z?!1:(e.viewport(0,0,p.width,p.height),e.uniform2f(v.size,p.width,p.height),e.uniform1f(v.spin,s),e.uniform1f(v.tilt,c),e.uniform1f(v.roll,x),e.uniform1f(v.zoom,E),e.clear(e.COLOR_BUFFER_BIT),e.drawArrays(e.TRIANGLES,0,3),!0)}};})();
