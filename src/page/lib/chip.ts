/* Pictures that the graphics chip works out by itself, point by point: the coin (coin.ts), the silk behind the sign-in card
   (door.ts) and the sky of the front page (landing.ts). */

/** A line to the chip, to draw on this canvas; null where there is no chip, because the processor would have to paint it all. */
export function chip(canvas: HTMLCanvasElement, alpha: boolean): WebGL2RenderingContext | null {
    const gl = canvas.getContext('webgl2', { alpha, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' });
    const card = gl?.getExtension('WEBGL_debug_renderer_info');
    return card && /swiftshader|software|basic render/i.test(gl!.getParameter(card.UNMASKED_RENDERER_WEBGL)) && !/[?&]coin=always/.test(location.search) ? null : gl;
}

/** Has the chip taken this program? The page goes on while it is being made. */
export async function taken(gl: WebGL2RenderingContext, program: WebGLProgram): Promise<boolean> {
    const wait = gl.getExtension('KHR_parallel_shader_compile');
    while (wait && !gl.getProgramParameter(program, wait.COMPLETION_STATUS_KHR)) await new Promise((r) => setTimeout(r, 30));
    return !!gl.getProgramParameter(program, gl.LINK_STATUS);
}

/** The chip's program for one picture over the whole canvas. colours: what colour a point has (GLSL). taken() says if the chip took it. */
export function picture(gl: WebGL2RenderingContext, colours: string): WebGLProgram {
    const program = gl.createProgram();
    const corners = '#version 300 es\nvoid main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0, 1); }';
    for (const [type, text] of [[gl.VERTEX_SHADER, corners], [gl.FRAGMENT_SHADER, colours]] as const) {
        const part = gl.createShader(type)!;
        gl.shaderSource(part, text);
        gl.compileShader(part);
        gl.attachShader(program, part);
    }
    gl.linkProgram(program);
    return program;
}
