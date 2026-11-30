// Shared material plumbing: every ShaderMaterial in the game gets the field's uniforms (by reference, so one
// change of hour reaches all of them), the tier's defines, and the common GLSL library.

import { GLSL_COMMON } from './glsl.js';

/**
 * makeMaterial(ctx, { vertexShader, fragmentShader, uniforms, defines, ...three material options })
 * The common library is prepended to both shaders. Pass `derivatives: true` if the shader uses fwidth/dFdx.
 */
export function makeMaterial(ctx, opts) {
  const THREE = ctx.THREE;
  const { vertexShader, fragmentShader, uniforms = {}, defines = {}, derivatives = false, ...rest } = opts;
  const mat = new THREE.ShaderMaterial({
    vertexShader: GLSL_COMMON + '\n' + vertexShader,
    fragmentShader: GLSL_COMMON + '\n' + fragmentShader,
    uniforms: Object.assign({}, ctx.field.uniforms, uniforms),
    defines: Object.assign({}, ctx.engine.defines, defines),
    ...rest,
  });
  if (derivatives) mat.extensions = { derivatives: true };
  mat.userData.owned = false;
  return mat;
}

/**
 * Blending presets that never touch the alpha channel (the ink/paint ids in tier A): pass as material options.
 *   ADD: colour += src (glowOut).   MIX: colour = mix(dst, src, a) (mixOut).
 */
export function blendPresets(THREE) {
  return {
    ADD: {
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    },
    MIX: {
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    },
  };
}

/** Standard varyings/world transform for most scenery: position in world space, normal in world space. */
export const VERT_WORLD = /* glsl */ `
varying vec3 vWorld;
varying vec3 vN;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

/** Healing's slope rule: how a slope stands to the sun, exaggerated so gentle land shows. */
export const GLSL_SLOPE = /* glsl */ `
float slopeRel(vec3 N) {
  vec3 n = normalize(vec3(N.x * 3.2, N.y, N.z * 3.2));
  vec3 L = normalize(vec3(uSunDir.x, max(uSunDir.y, 0.3), uSunDir.z));
  return clamp(0.5 + (dot(n, L) - L.y) * 1.5, 0.0, 1.0);
}
float slopeSun(float rel) { return mix(0.3, 1.0, smoothstep(0.04, 0.5, rel)); }
`;

/** The bare earth of roads and paths, and how it is lit (kept the lightest value in the picture at every hour). */
export const GLSL_DIRT = /* glsl */ `
vec3 dirtPaint(vec2 p) {
  float a = noiseAt(p / 4.0).r;
  float b = noiseAt(p / 16.0 + 0.3).g;
  return vec3(0.5, 0.43, 0.27) * (0.82 + 0.26 * a + 0.12 * (b - 0.5));
}
vec3 dirtLight(float shade) {
  // the meadow's light, with a sky lift so the road never sinks below the grass at a low sun
  return meadowLight(max(shade, 0.35)) + uSkyColor * 0.22 + vec3(0.03, 0.028, 0.02);
}
`;
