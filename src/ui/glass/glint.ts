import { probeWebGLCapabilities } from '../../hooks/useDevicePerformance';
import { classifyGpuTier } from '../../three/quality';
import type { Highlight } from '../useGlassHighlight';

/** A single transparent, on-demand WebGL2 pass. SVG refracts the real
 * backdrop. The shader lights the curved glass edge without capturing DOM
 * pixels, reading a science canvas or loading a second copy of the sky. */
const vertex = `#version 300 es
void main() {
  vec2 uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`;

const fragment = `#version 300 es
precision highp float;
uniform vec2 size;
uniform vec2 pointer;
uniform float uDispersion;
uniform float uGlare;
out vec4 color;
void main() {
  vec2 p = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  float radius = size.y * .5;
  vec2 q = p - vec2(clamp(p.x, radius, size.x - radius), radius);
  float depth = radius - length(q);
  if (depth < 0.0 || depth > 13.0) discard;
  float slope = 1.0 - smoothstep(0.0, 13.0, depth);
  vec3 normal = normalize(vec3(normalize(q) * slope, 1.0 - .82 * slope));
  vec3 eye = vec3(0., 0., 1.);
  vec3 light = normalize(vec3((pointer - p) * .32, 42.));
  // Schlick Fresnel at the shared IOR (optics.ts GLASS_IOR = 1.46):
  // F0 = ((1.46-1)/(1.46+1))^2 ~= .035 head-on, rising to a mirror at grazing.
  float fresnel = .035 + .965 * pow(1. - normal.z, 5.);
  float specular = pow(max(dot(reflect(-light, normal), eye), 0.), 18.);
  float focus = exp(-length(pointer - p) / 145.);
  vec3 ray = refract(-eye, normal, 1. / 1.46);
  vec3 tint = mix(vec3(.48,.85,1.), vec3(.85,.75,1.), .5 + ray.y);
  // Chromatic dispersion at the rim, per material profile (optics.ts):
  // the colour channels bend by slightly different amounts where the surface
  // curves, so the edge fringes warm on one side and cool on the other.
  // It is exactly zero in the flat centre, like a real lens. uGlare scales
  // the specular light the same way (the adapted Studio preset asks for a
  // strong glare; hybrid keeps 1.0, liquid 1.35 — never its raw 90).
  vec3 dispersion = vec3(ray.x, 0., -ray.x) * slope * uDispersion;
  float alpha = focus * (.48 * fresnel + .36 * specular * uGlare + .15 * slope);
  color = vec4(mix(tint + dispersion, vec3(1.), specular), alpha);
}`;

export interface Glint {
  draw(width: number, height: number, point: Highlight | null): void;
  dispose(): void;
}

/** Per-material light tuning. Defaults are the house hybrid values, so
 * existing callers render exactly as before. */
export interface GlintOptics {
  dispersion?: number;
  glare?: number;
}

export function createGlint(layer: HTMLElement, cores: number, memoryGB: number | undefined, lost: () => void, optics: GlintOptics = {}): Glint | null {
  const { tier } = classifyGpuTier({
    ...probeWebGLCapabilities(), cores, memoryGB: memoryGB ?? null, isMobile: false,
  });
  if (tier !== 'tier-3') return null;
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', {
    alpha: true, depth: false, stencil: false, antialias: false, premultipliedAlpha: false,
    failIfMajorPerformanceCaveat: true, powerPreference: 'low-power',
  });
  if (!gl) return null;
  const program = gl.createProgram();
  const dispose = () => {
    canvas.removeEventListener('webglcontextlost', lost);
    canvas.remove();
    gl.deleteProgram(program);
    if (!gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
  };
  try {
    if (!program) throw new Error('No shader program');
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('No shader');
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('Glass shader link failed');
    gl.useProgram(program);
    const size = gl.getUniformLocation(program, 'size');
    const cursor = gl.getUniformLocation(program, 'pointer');
    gl.uniform1f(gl.getUniformLocation(program, 'uDispersion'), optics.dispersion ?? 0.22);
    gl.uniform1f(gl.getUniformLocation(program, 'uGlare'), optics.glare ?? 1);
    canvas.addEventListener('webglcontextlost', lost);
    layer.appendChild(canvas);
    return {
      dispose,
      draw(width, height, point) {
        canvas.hidden = !point;
        if (!point || gl.isContextLost()) return;
        const w = Math.min(1400, width);
        const h = Math.min(80, height);
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
          gl.viewport(0, 0, w, h);
        }
        gl.uniform2f(size, w, h);
        gl.uniform2f(cursor, point.x * w / width, point.y * h / height);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
    };
  } catch {
    dispose();
    return null;
  }
}
