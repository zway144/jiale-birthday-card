import * as T from 'three';

export const W = 3.5,
  H = 2,
  THICKNESS = 0.006,
  NX = 144,
  NY = 84;
export const TABLE = { x: 0.15, y: -0.02 };
export const LETTER_SITE = { x: 0.095, y: 0.09 };
export const LAKE = { x: 0.92, y: -0.05, rx: 0.42, ry: 0.34 };
export const WATER = 0.068;
export const NAME_BOUNDS = { x: -1.54, y: -0.76, width: 1.26, height: 0.58 };
export const SHADOW_FLOOR = 1.35;
const mix = T.MathUtils.lerp;
export function smooth(a, b, x) {
  const t = T.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
export function generator(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
function hash(x, y) {
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return h - Math.floor(h);
}
export function noise(x, y) {
  const i = Math.floor(x),
    j = Math.floor(y);
  const u = smooth(0, 1, x - i),
    v = smooth(0, 1, y - j);
  return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v);
}
const bankShape = (a) => 1 + 0.065 * Math.sin(3 * a + 0.4) + 0.04 * Math.cos(5 * a);
export function lakeBoundary(angle, radius) {
  const r = radius * bankShape(angle);
  return [LAKE.x + LAKE.rx * r * Math.cos(angle), LAKE.y + LAKE.ry * r * Math.sin(angle)];
}
export function lakeRadius(x, y) {
  const dx = (x - LAKE.x) / LAKE.rx,
    dy = (y - LAKE.y) / LAKE.ry;
  return Math.hypot(dx, dy) / bankShape(Math.atan2(dy, dx));
}
export const tableRadius = (x, y) => Math.hypot(x - TABLE.x, y - TABLE.y);
export const letterRadius = (x, y) => Math.hypot(x - LETTER_SITE.x, y - LETTER_SITE.y);
function relief(x, y, side) {
  const edge = smooth(0, 0.17, Math.min(W / 2 - Math.abs(x), H / 2 - Math.abs(y)));
  const bend = 0.22 * noise(x * 2 + 8, y * 2 - 6);
  const a = x + side * 4 + bend;
  let height =
    0.023 +
    0.115 * noise(a * 1.76, y * 2.1) +
    0.048 * noise((a - y * 0.31) * 3.8, y * 5.2) +
    0.016 * noise(a * 9.2, y * 9.1);
  const hill = (cx, cy, sx, sy) => Math.exp(-((x - cx) ** 2 / sx + (y - cy) ** 2 / sy));
  if (side === 1) {
    height +=
      0.407 * hill(-1.2, 0.52, 0.24, 0.12) +
      0.36 * hill(1.25, 0.62, 0.23, 0.1) +
      0.114 * hill(-0.6, 0.29, 0.22, 0.22) +
      0.112 * hill(1.38, -0.56, 0.21, 0.18);
    const textDistance = Math.max(-1.48 - x, x + 0.26, -0.72 - y, y + 0.18, 0);
    height = mix(0.089 + 0.019 * (x + 1) + 0.011 * (y + 0.45) ** 2, height, smooth(0, 0.19, textDistance));
    height = mix(0.106, height, smooth(0.22, 0.39, tableRadius(x, y)));
    const r = lakeRadius(x, y);
    const basin = 0.019 + 0.119 * smooth(0.54, 1.36, r);
    height = mix(basin, height, smooth(0.99, 1.44, r));
  } else {
    height +=
      0.295 * hill(0.94, 0.47, 0.29, 0.19) +
      0.259 * hill(-1.15, -0.39, 0.3, 0.2) +
      0.11 * hill(1.29, -0.58, 0.16, 0.18);
    height = mix(0.12, height, smooth(0.14, 0.3, letterRadius(x, y)));
  }
  return side * (THICKNESS / 2 + edge * Math.min(height, side === 1 ? 0.537 : 0.417));
}

// Use exactly the same triangle diagonal as the rendered PlaneGeometry.
const fields = new Map();
for (const side of [1, -1]) {
  const z = new Float32Array((NX + 1) * (NY + 1));
  for (let j = 0; j <= NY; j++) {
    for (let i = 0; i <= NX; i++) z[j * (NX + 1) + i] = relief(W * (i / NX - 0.5), H * (0.5 - j / NY), side);
  }
  fields.set(side, z);
}
export function sampleTerrainHeight(x, y, side = 1) {
  const u = T.MathUtils.clamp((x / W + 0.5) * NX, 0, NX),
    v = T.MathUtils.clamp((0.5 - y / H) * NY, 0, NY);
  const i = Math.min(NX - 1, Math.floor(u)),
    j = Math.min(NY - 1, Math.floor(v));
  const a = u - i,
    b = v - j,
    z = fields.get(side),
    n = j * (NX + 1) + i,
    stride = NX + 1;
  return a + b <= 1
    ? z[n] * (1 - a - b) + z[n + 1] * a + z[n + stride] * b
    : z[n + stride + 1] * (a + b - 1) + z[n + stride] * (1 - a) + z[n + 1] * (1 - b);
}
export function normalAt(x, y, side) {
  const e = 0.01;
  return new T.Vector3(
    sampleTerrainHeight(x - e, y, side) - sampleTerrainHeight(x + e, y, side),
    sampleTerrainHeight(x, y - e, side) - sampleTerrainHeight(x, y + e, side),
    2 * e,
  )
    .normalize()
    .multiplyScalar(side);
}
function mossTexture() {
  const random = generator(897),
    pixels = new Uint8Array(128 * 128 * 4);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const shade = 155 + 59 * noise(x * 0.33, y * 0.46) + 40 * random();
      pixels.set([shade, shade + 4, shade - 8, 255], (y * 128 + x) * 4);
    }
  }
  const grain = new T.DataTexture(pixels, 128, 128);
  grain.wrapS = grain.wrapT = T.RepeatWrapping;
  grain.repeat.set(11, 7);
  grain.magFilter = T.LinearFilter;
  grain.minFilter = T.LinearMipmapLinearFilter;
  grain.generateMipmaps = grain.needsUpdate = true;
  return grain;
}
export function createTerrain(root) {
  const moss = new T.Color('#435334'),
    sage = new T.Color('#84985b'),
    peat = new T.Color('#596343');
  const color = new T.Color();
  const material = new T.MeshLambertMaterial({ vertexColors: true, map: mossTexture() });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `
      #include <lights_fragment_end>
      reflectedLight.indirectDiffuse *= ${SHADOW_FLOOR};
    `);
  };
  const surfaces = [1, -1].map((side) => {
    const geometry = new T.PlaneGeometry(W, H, NX, NY);
    const position = geometry.attributes.position,
      colors = [];
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i),
        y = position.getY(i);
      const z = sampleTerrainHeight(x, y, side);
      position.setZ(i, z);
      const patches =
        noise(x * 3.8 + side * 12, y * 4.5) * 0.57 +
        noise(x * 15.1, y * 15.3) * 0.28 +
        noise(x * 48, y * 45) * 0.15;
      const slope = Math.abs(normalAt(x, y, side).z);
      const hollow = 1 - smooth(0.08, 0.24, Math.abs(z));
      color
        .copy(moss)
        .lerp(sage, patches)
        .multiplyScalar(0.83 + 0.14 * slope - 0.07 * hollow);
      if (side === 1) {
        const bank = lakeRadius(x, y);
        color.lerp(peat, 0.34 * (1 - smooth(0.96, 1.15, bank)));
      }
      colors.push(color.r, color.g, color.b);
    }
    if (side === -1) {
      const indices = geometry.index.array;
      for (let i = 0; i < indices.length; i += 3)
        [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
    }
    geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    const surface = new T.Mesh(geometry, material);
    surface.receiveShadow = true;
    surface.userData.side = side;
    root.add(surface);
    return surface;
  });
  const edge = new T.Mesh(new T.BoxGeometry(W, H, THICKNESS), new T.MeshLambertMaterial({ color: '#354122' }));
  edge.geometry.setDrawRange(0, 24);
  root.add(edge);
  return surfaces;
}
