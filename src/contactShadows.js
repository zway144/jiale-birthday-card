import * as T from 'three';
import { W, H, smooth } from './terrain.js';

const SIZE = 1024;
const STRENGTH = 0.38;

export function bakeContactShadows(contacts) {
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  for (const { x, y, side, rx, ry, angle = 0, opacity } of contacts) {
    const channel = side === 1 ? 0 : 1;
    const c = Math.cos(angle), s = Math.sin(angle);
    const width = Math.hypot(c * rx, s * ry);
    const height = Math.hypot(s * rx, c * ry);
    const left = Math.max(0, Math.floor(((x - width) / W + 0.5) * SIZE));
    const right = Math.min(SIZE, Math.ceil(((x + width) / W + 0.5) * SIZE));
    const bottom = Math.max(0, Math.floor(((y - height) / H + 0.5) * SIZE));
    const top = Math.min(SIZE, Math.ceil(((y + height) / H + 0.5) * SIZE));
    for (let j = bottom; j < top; j++) {
      const dy = ((j + 0.5) / SIZE - 0.5) * H - y;
      for (let i = left; i < right; i++) {
        const dx = ((i + 0.5) / SIZE - 0.5) * W - x;
        const distance = ((dx * c + dy * s) / rx) ** 2 + ((dy * c - dx * s) / ry) ** 2;
        const shade = opacity * (1 - smooth(0.07, 1, distance)) ** 1.65;
        const offset = (j * SIZE + i) * 4 + channel;
        pixels[offset] += Math.round((255 - pixels[offset]) * shade);
      }
    }
  }
  const map = new T.DataTexture(pixels, SIZE, SIZE);
  map.name = 'Contact shadows · front R / back G';
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

export const contactGLSL = `
  uniform sampler2D uContactShadow;
  float contactShade(vec2 at, float side) {
    vec2 uv = at / vec2(${W.toFixed(1)}, ${H.toFixed(1)}) + .5;
    vec2 ink = texture2D(uContactShadow, uv).rg;
    return ${STRENGTH} * (side > 0. ? ink.r : ink.g);
  }
`;

export const sunShadowVertexGLSL = `
  uniform mat4 uSunShadowMatrix;
  uniform vec2 uSunShadowBias;
  vec3 sunShadowPoint(vec3 world, vec3 normal) {
    return (uSunShadowMatrix * vec4(world + normal*uSunShadowBias.y, 1.)).xyz;
  }
`;

export const sunShadowFragmentGLSL = `
  #include <packing>
  uniform sampler2D uSunShadowMap;
  uniform vec2 uSunShadowTexel, uSunShadowBias;
  uniform float uSunShadowReady;

  float sunDepthCompare(vec2 uv, float depth) {
    return step(depth, unpackRGBAToDepth(texture2D(uSunShadowMap, uv)));
  }
  float sunVisibility(vec3 point, vec2 ripple) {
    if (uSunShadowReady < .5 || point.z < 0. || point.z > 1.) return 1.;
    vec2 uv = point.xy + ripple;
    if (any(lessThan(uv, vec2(0.))) || any(greaterThan(uv, vec2(1.)))) return 1.;
    vec2 texel = uv / uSunShadowTexel - .5;
    vec2 weight = fract(texel);
    vec2 corner = (floor(texel) + .5) * uSunShadowTexel;
    float depth = point.z + uSunShadowBias.x;
    vec2 dx = vec2(uSunShadowTexel.x, 0.);
    vec2 dy = vec2(0., uSunShadowTexel.y);
    float lower = mix(sunDepthCompare(corner, depth), sunDepthCompare(corner+dx, depth), weight.x);
    float upper = mix(sunDepthCompare(corner+dy, depth), sunDepthCompare(corner+dx+dy, depth), weight.x);
    return mix(lower, upper, weight.y);
  }
`;
