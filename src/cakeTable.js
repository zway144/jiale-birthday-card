import * as T from 'three';
import { TABLE, generator, sampleTerrainHeight, smooth } from './terrain.js';
import { botanicalTextures, cutoutMaterial } from './botanicalTextures.js';
import { flowerGeometry } from './foliage.js';
import {
  woodGrain, icingTexture, linenWeave, crochetLace, strawberryCut, paperGrain, flameHalo,
} from './surfaceTextures.js';

const TAU = Math.PI * 2;
const CAKE_TOP = 0.325;
const WAX_BASE = CAKE_TOP - 0.001;
const CANDLES = [
  { x: -0.028, y: -0.003, height: 0.073, radius: 0.0038, stripe: '#cb8670' },
  { x: 0.001, y: 0.018, height: 0.097, radius: 0.0039, stripe: '#d29d68' },
  { x: 0.031, y: -0.010, height: 0.060, radius: 0.0035, stripe: '#b97e67' },
];
export const CANDLE_OUT_AT = 0.72;
export const CANDLE_WICKS = CANDLES.map(({ x, y, height }, i) => ({
  x, y, z: WAX_BASE + height + 0.0047, delay: 0.05 * i,
}));
export const WICK_HEIGHT = CANDLE_WICKS.reduce((sum, wick) => sum + wick.z, 0) / CANDLE_WICKS.length;
const surface = (color, roughness = 0.78, options = {}) =>
  new T.MeshStandardMaterial({ color, roughness, ...options });

function mesh(group, geometry, material, x = 0, y = 0, z = 0) {
  const object = new T.Mesh(geometry, material);
  object.position.set(x, y, z);
  object.castShadow = object.receiveShadow = true;
  group.add(object);
  return object;
}
function disc(group, material, r, h, z, segments = 36) {
  return mesh(group, new T.CylinderGeometry(r, r, h, segments).rotateX(Math.PI / 2), material, 0, 0, z);
}
function revolve(group, material, profile, segments = 48) {
  return mesh(
    group,
    new T.LatheGeometry(
      profile.map(([r, h]) => new T.Vector2(r, h)),
      segments,
    ).rotateX(Math.PI / 2),
    material,
  );
}
function fillInstances(parent, geometry, material, samples) {
  const instances = new T.InstancedMesh(geometry, material, samples.length);
  const item = new T.Object3D();
  samples.forEach(([x, y, z, size, shade], i) => {
    item.position.set(x, y, z);
    item.scale.setScalar(size);
    item.updateMatrix();
    instances.setMatrixAt(i, item.matrix);
    if (shade) instances.setColorAt(i, shade);
  });
  instances.receiveShadow = true;
  parent.add(instances);
}

function ribbonGeometry(segments, rows, sample, reverse = false) {
  const positions = [], uv = [], indices = [];
  for (let row = 0; row < rows; row++) {
    for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      const p = sample(row, u * TAU);
      positions.push(...p);
      uv.push(u, 1 - row / (rows - 1));
      if (!row || !i) continue;
      const d = row * (segments + 1) + i;
      const c = d - 1, b = d - segments - 1, a = b - 1;
      if (reverse) indices.push(a, b, c, c, b, d);
      else indices.push(a, c, b, c, d, b);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function cloth(parent) {
  const rolls = [0.00001, 0.055, 0.112, 0.155, 0.174, 0.181, 0.184];
  function drape(angle, radius, drop) {
    const fold = Math.sin(10 * angle + 0.48 * Math.sin(3 * angle - 0.3))
      + 0.26 * Math.sin(17 * angle + 0.82);
    const atEdge = smooth(0.145, 0.184, radius);
    const r = radius + (0.009 * Math.sin(1.65 * drop) + fold * 0.0078 * drop) * atEdge;
    const z = 0.1881 - 0.053 * drop ** 1.16 + (0.0013 + 0.0052 * drop * drop) * fold * atEdge;
    return [r * Math.cos(angle), r * Math.sin(angle), z];
  }
  const fabric = ribbonGeometry(144, rolls.length + 12, (row, angle) => (
    row < rolls.length ? drape(angle, rolls[row], 0) : drape(angle, 0.184, (row - rolls.length + 1) / 12)
  ));
  mesh(parent, fabric, surface('#f8edd4', 0.94, { map: linenWeave(), side: T.DoubleSide }));
  const lace = ribbonGeometry(144, 7, (row, angle) => drape(angle, 0.1842, 0.94 + row * 0.065));
  mesh(parent, lace, surface('#ffedc8', 0.9, {
    map: crochetLace(), alphaTest: 0.36, alphaToCoverage: true, side: T.DoubleSide,
  })).castShadow = false;
}

const lowerTier = [
  [0, 0.198], [0.100, 0.198], [0.107, 0.203], [0.109, 0.211], [0.109, 0.242],
  [0.107, 0.253], [0.104, 0.259], [0.099, 0.264], [0.092, 0.266],
  [0.082, 0.2666], [0.073, 0.266], [0.062, 0.2672], [0, 0.267],
];
const upperTier = [
  [0, 0.264], [0.062, 0.264], [0.069, 0.27], [0.072, 0.28], [0.072, 0.305],
  [0.071, 0.314], [0.0685, 0.319], [0.065, 0.322], [0.059, 0.3247],
  [0.049, 0.3254], [0.040, 0.3248], [0.034, 0.3258], [0.026, 0.325], [0.018, 0.3256], [0, CAKE_TOP],
];

function frostingTier(parent, material, profile) {
  const tier = revolve(parent, material, profile, 84);
  const p = tier.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(y, x), r = Math.hypot(x, y);
    const sweep = Math.sin(a * 5 + z * 88) * 0.57 + Math.sin(a * 13 - z * 53) * 0.23;
    const scale = 1 + sweep * 0.015;
    p.setXYZ(i, x * scale, y * scale, z + Math.min(r, 0.075) * 0.011 * Math.sin(2 * a + r * 305));
  }
  tier.geometry.computeVertexNormals();
}

function frostingRadius(profile, z) {
  for (let i = 2; i < profile.length; i++) {
    const [r, h] = profile[i];
    if (z > h) continue;
    const [r0, h0] = profile[i - 1];
    return T.MathUtils.lerp(r0, r, (z - h0) / (h - h0));
  }
  return profile.at(-2)[0];
}

function glaze(parent, profile, material, random, count, top) {
  const drops = Array.from({ length: count }, (_, i) => ({
    center: (i * TAU) / count + (random() - 0.5) * 0.29,
    length: 0.007 + random() ** 1.12 * 0.027,
    width: 0.062 + random() * 0.118,
  }));
  const lip = frostingRadius(profile, top - 0.005);
  const geometry = ribbonGeometry(180, 12, (row, a) => {
    const drip = Math.max(...drops.map(({ center, length, width }) => {
      const angle = Math.atan2(Math.sin(a - center), Math.cos(a - center));
      return length * Math.exp(-((angle / width) ** 2));
    }));
    const t = row / 11;
    const hem = 0.0053 + 0.0016 * Math.sin(a * 6 + 1.2) + drip;
    const z = top + 0.0015 - t ** 1.4 * hem;
    const body = frostingRadius(profile, Math.min(z, top - 0.003));
    const r = t < 0.22
      ? T.MathUtils.lerp(lip - 0.014, body + 0.003, t / 0.22)
      : body + 0.0013 + 0.0021 * Math.sin(Math.PI * t) + drip * 0.14 * Math.sin(Math.PI * t) ** 1.5;
    return [Math.cos(a) * r, Math.sin(a) * r, z];
  });
  mesh(parent, geometry, material);
}

function pipeFrosting(group, random) {
  const profile = [0.045, 0.31, 0.455, 0.42, 0.31, 0.19, 0.085, 0.011];
  const shell = ribbonGeometry(16, profile.length, (row, a) => {
    const t = row / (profile.length - 1);
    const r = profile[row] * (1 + 0.15 * Math.cos(7 * a - 2.1 * t));
    return [t - 0.5, r * Math.cos(a), r * 0.86 * Math.sin(a) + 0.12 * Math.sin(Math.PI * t)];
  }, true);
  const rings = [
    [0.1075, 0.204, 43, 0.010], [0.0975, 0.2655, 44, 0.0094],
    [0.0696, 0.2722, 32, 0.009], [0.0595, 0.3251, 28, 0.0083],
  ];
  const piping = new T.InstancedMesh(
    shell, surface('#fff0d0', 0.66), rings.reduce((sum, [, , count]) => sum + count, 0),
  );
  const item = new T.Object3D();
  const tint = new T.Color();
  let index = 0;
  for (const [r, z, count, width] of rings) {
    for (let i = 0; i < count; i++) {
      const a = i * TAU / count;
      item.position.set(Math.cos(a) * r, Math.sin(a) * r, z + (random() - 0.5) * 0.0013);
      item.rotation.set(0.28, 0.13, a + Math.PI / 2 - 0.19, 'ZYX');
      item.scale.set(r * TAU / count * 1.44, width * (0.86 + random() * 0.26), width * 0.76);
      item.updateMatrix();
      piping.setMatrixAt(index, item.matrix);
      piping.setColorAt(index++, tint.setRGB(1, 0.91 + random() * 0.085, 0.81 + random() * 0.17));
    }
  }
  piping.receiveShadow = true;
  group.add(piping);
}

function decorateCake(group) {
  const random = generator(419);
  const red = [],
    blue = [],
    caps = [];
  pipeFrosting(group, random);
  const redTint = ['#9e293b', '#b23341', '#d25c62', '#bc3146'].map((hex) => new T.Color(hex));
  const blueTint = ['#3e4a7b', '#50638c', '#6276a0'].map((hex) => new T.Color(hex));
  function berries(count, r, z, big) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + random() * 0.21,
        rr = r + random() * 0.014 - 0.007;
      const x = Math.cos(a) * rr,
        y = Math.sin(a) * rr;
      const size = (0.0057 + random() * 0.0042) * (big ? 0.96 : 1.12);
      if (i % 3 === 0) {
        for (let j = 0; j < 14; j++) {
          const height = 1 - (j / 14) ** 1.15,
            spin = j * 2.39996,
            rad = size * 0.78 * Math.sqrt(1 - height * height);
          red.push([
            x + Math.cos(spin) * rad,
            y + Math.sin(spin) * rad,
            z + size * (0.21 + 0.91 * height),
            size * (0.26 + random() * 0.15),
            redTint[(i + j) % redTint.length],
          ]);
        }
      } else {
        blue.push([x, y, z + size * 0.29, size, blueTint[i % blueTint.length]]);
        caps.push([x - 0.0009, y + 0.0009, z + size * 1.16, size * 0.29]);
      }
    }
  }
  berries(14, 0.089, 0.267, true);
  berries(10, 0.047, CAKE_TOP, false);
  const round = new T.SphereGeometry(1, 9, 6);
  fillInstances(group, round, surface('#fffaf0', 0.64), red);
  fillInstances(group, round, surface('#f1f2ff', 0.72), blue);
  const cap = new T.CylinderGeometry(0.9, 1, 1, 5).rotateX(Math.PI / 2).scale(1, 1, 0.23);
  fillInstances(group, cap, surface('#343e66', 0.85), caps);
  strawberries(group);
  goldLeaf(group, random);
}

function strawberries(parent) {
  const berryWidth = (t) => Math.sin(Math.PI * t) ** 0.66 * (0.295 + 0.273 * t);
  const cheek = (t, a) => [berryWidth(t) * Math.cos(a), t - 0.5, -berryWidth(t) * 0.86 * Math.sin(a)];
  const outline = new T.Shape();
  outline.moveTo(0, -0.5);
  for (let i = 1; i <= 30; i++) outline.lineTo(berryWidth(i / 30), i / 30 - 0.5);
  for (let i = 29; i > 0; i--) outline.lineTo(-berryWidth(i / 30), i / 30 - 0.5);
  outline.closePath();
  const cut = new T.ShapeGeometry(outline);
  const p = cut.attributes.position, uv = cut.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) + 0.5, p.getY(i) + 0.5);
  const rind = ribbonGeometry(26, 18, (row, a) => cheek(0.0001 + row * 0.9998 / 17, a / 2), true);
  const moist = surface('#fff2e8', 0.43, { map: strawberryCut() });
  const skin = surface('#c42c37', 0.52);
  const achene = new T.SphereGeometry(1, 6, 4).scale(0.69, 1.28, 0.66);
  const seed = surface('#d99a51', 0.57);
  const samples = [];
  for (let row = 1; row <= 7; row++) {
    for (let i = 1; i <= 6; i++) {
      const a = (i + (row % 2 ? 0.21 : -0.13)) * Math.PI / 7;
      const [x, y, z] = cheek(row / 8.5, a);
      samples.push([x + 0.009 * Math.cos(a), y, z - 0.009 * Math.sin(a), 0.021]);
    }
  }
  for (const [x, y, z, tilt, heading, size] of [
    [-0.043, -0.028, CAKE_TOP + 0.005, 0.38, -0.86, 0.034],
    [0.040, 0.016, CAKE_TOP + 0.004, 0.46, 1.07, 0.031],
    [-0.062, -0.066, 0.270, 0.33, -0.98, 0.030],
  ]) {
    const berry = new T.Group();
    berry.position.set(x, y, z);
    berry.rotation.set(tilt, 0.14, heading, 'ZYX');
    berry.scale.setScalar(size);
    parent.add(berry);
    mesh(berry, rind, skin);
    mesh(berry, cut, moist, 0, 0, 0.001).castShadow = false;
    fillInstances(berry, achene, seed, samples);
  }
}

function goldLeaf(group, random) {
  const foil = surface('#dfad55', 0.33, { metalness: 0.57 });
  const vertices = [0.12, 0, 0.24, -1, -0.64, 0.02, 0.17, -0.86, 0.25,
    0.92, -0.18, 0.15, 0.54, 0.43, 0.01, -0.31, 0.83, 0.17];
  const flake = new T.BufferGeometry();
  flake.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  flake.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, 0, 5, 1]);
  flake.computeVertexNormals();
  const flakes = new T.InstancedMesh(flake, foil, 15);
  const item = new T.Object3D();
  for (let i = 0; i < flakes.count; i++) {
    const upper = i < 9;
    const a = (i + random() * 0.75) * 2.39996;
    const r = (upper ? 0.044 : 0.093) + 0.009 * random();
    item.position.set(Math.cos(a) * r, Math.sin(a) * r, upper ? CAKE_TOP + 0.0011 : 0.2678);
    item.rotation.z = a - random();
    item.scale.setScalar(0.0012 + 0.0015 * random());
    item.updateMatrix();
    flakes.setMatrixAt(i, item.matrix);
  }
  group.add(flakes);
}

function mint(parent, x, y, z, heading, size) {
  const verts = [],
    index = [];
  for (let row = 0; row <= 8; row++) {
    const t = row / 8,
      w = Math.sin(Math.PI * t) * 0.35 * (row % 2 ? 0.87 : 1);
    verts.push(
      t,
      -w,
      0.2 * Math.sin(t * Math.PI) - w * 0.15,
      t,
      0,
      0.22 * Math.sin(t * Math.PI) + 0.05,
      t,
      w,
      0.2 * Math.sin(t * Math.PI) - w * 0.17,
    );
    if (!row) continue;
    const a = row * 3;
    index.push(a - 3, a, a + 1, a - 3, a + 1, a - 2, a - 2, a + 1, a + 2, a - 2, a + 2, a - 1);
  }
  const shape = new T.BufferGeometry();
  shape.setAttribute('position', new T.Float32BufferAttribute(verts, 3));
  shape.setIndex(index);
  shape.computeVertexNormals();
  const leaf = mesh(parent, shape, surface('#708a46', 0.86, { side: T.DoubleSide }), x, y, z);
  leaf.scale.set(size, size, size);
  leaf.rotation.z = heading;
  leaf.castShadow = false;
  const veinPoints = [0, 0.2, 0.4, 0.6, 0.82].map(
    (t) => new T.Vector3(t, 0, 0.222 * Math.sin(t * Math.PI) + 0.057),
  );
  mesh(
    leaf,
    new T.TubeGeometry(new T.CatmullRomCurve3(veinPoints), 8, 0.016, 3),
    surface('#afbd69'),
  ).castShadow = false;
}

function rosemary(parent, x, y, z, heading, length) {
  const sprig = new T.Group();
  sprig.position.set(x, y, z);
  sprig.rotation.z = heading;
  parent.add(sprig);
  const branch = new T.CatmullRomCurve3([
    new T.Vector3(), new T.Vector3(length * 0.48, 0.001, 0.005), new T.Vector3(length, 0, 0.009),
  ]);
  mesh(sprig, new T.TubeGeometry(branch, 12, 0.00066, 5), surface('#777f42')).castShadow = false;
  const leaves = new T.InstancedMesh(new T.SphereGeometry(1, 9, 5), surface('#547753', 0.73), 16);
  const leaf = new T.Object3D();
  const tip = new T.Color();
  for (let i = 0; i < leaves.count; i++) {
    const t = 0.12 + 0.11 * Math.floor(i / 2);
    const side = i % 2 ? 1 : -1;
    leaf.position.copy(branch.getPoint(t));
    leaf.position.x += 0.0021;
    leaf.position.y += side * 0.0027 * (1.14 - t);
    leaf.position.z += 0.0013;
    leaf.rotation.set(0, -0.29, side * (0.93 - t * 0.47), 'ZYX');
    leaf.scale.set(0.0054 * (1.1 - t * 0.45), 0.00115, 0.00075);
    leaf.updateMatrix();
    leaves.setMatrixAt(i, leaf.matrix);
    leaves.setColorAt(i, tip.setRGB(0.69 + t * 0.25, 0.83 + t * 0.17, 0.63 + t * 0.22));
  }
  sprig.add(leaves);
}

function placeSetting(table, porcelain) {
  const saucer = new T.Group();
  saucer.position.set(0.141, -0.050, 0.1886);
  table.add(saucer);
  const rim = revolve(saucer, porcelain, [
    [0, 0], [0.013, 0], [0.018, 0.0012], [0.026, 0.0047], [0.0265, 0.006],
    [0.023, 0.0052], [0.016, 0.0035], [0.012, 0.0026], [0, 0.0026],
  ], 40);
  rim.castShadow = false;
  const enamel = surface('#638896', 0.54);
  mesh(saucer, new T.TorusGeometry(0.0234, 0.00064, 5, 40), enamel, 0, 0, 0.00545).castShadow = false;
  mesh(saucer, new T.TorusGeometry(0.0194, 0.00034, 5, 40), enamel, 0, 0, 0.00455).castShadow = false;

  const silver = surface('#c8b697', 0.34, { metalness: 0.62 });
  const handleShape = new T.SphereGeometry(1, 14, 8);
  const spoon = new T.Group();
  spoon.position.set(0.141, -0.052, 0.193);
  spoon.rotation.z = -0.61;
  table.add(spoon);
  const spoonBowl = revolve(spoon, silver, [
    [0, 0], [0.0035, 0.0005], [0.0062, 0.0026], [0.0062, 0.0032],
    [0.0052, 0.0029], [0.0031, 0.0013], [0, 0.0009],
  ], 24);
  spoonBowl.position.x = -0.006;
  spoonBowl.scale.x = 1.32;
  spoonBowl.castShadow = false;
  const spoonGrip = mesh(spoon, handleShape, silver, 0.014, 0, 0.002).scale;
  spoonGrip.set(0.0138, 0.0017, 0.00089);

  const fork = new T.Group();
  fork.position.set(0.099, -0.110, 0.190);
  fork.rotation.z = 0.52;
  table.add(fork);
  mesh(fork, handleShape, silver, 0.004, 0, 0).scale.set(0.016, 0.0021, 0.0009);
  mesh(fork, handleShape, silver, -0.011, 0, 0.0005).scale.set(0.0056, 0.0043, 0.0011);
  for (let i = 0; i < 4; i++) {
    const tine = mesh(fork, handleShape, silver, -0.017, (i - 1.5) * 0.00215, 0.0012);
    tine.scale.set(0.005, 0.00064, 0.00069);
    tine.rotation.y = 0.19;
  }
}

function makeCandles(table) {
  const wax = surface('#f8d89a', 0.57);
  const cooledWax = surface('#ffe5b1', 0.63);
  const wickMaterial = surface('#533b2c', 0.82);
  const halo = flameHalo();
  const emberShape = new T.SphereGeometry(1, 14, 9);
  const hitArea = new T.SphereGeometry(0.029, 12, 8);
  const clickTarget = new T.Group();
  clickTarget.visible = false;
  table.add(clickTarget);
  const flames = CANDLES.map(({ x, y, height, radius, stripe }, i) => {
    const wick = CANDLE_WICKS[i];
    const stem = new T.Group();
    stem.position.set(x, y, 0);
    table.add(stem);
    disc(stem, wax, radius, height, WAX_BASE + height / 2, 24);
    for (let j = 0; j < 3; j++) {
      const a = (j * TAU) / 3 + 0.73 * i;
      const drop = mesh(stem, emberShape, cooledWax, 0.0032 * Math.cos(a), 0.0032 * Math.sin(a), WAX_BASE + 0.0017);
      drop.scale.set(0.0048 - j * 0.0006, 0.0032, 0.0023 + j * 0.0007);
      drop.rotation.z = a;
      drop.castShadow = false;
    }
    const waxTear = mesh(stem, emberShape, cooledWax, radius * 0.75, -radius * 0.55, WAX_BASE + height * 0.21);
    waxTear.scale.set(0.0018, 0.0017, 0.0051);
    waxTear.castShadow = false;
    const helix = [];
    for (let step = 0; step <= 76; step++) {
      const t = step / 76;
      const a = t * TAU * (height / 0.019) + i * 0.9;
      helix.push(new T.Vector3(radius * Math.cos(a), radius * Math.sin(a), WAX_BASE + 0.004 + t * (height - 0.007)));
    }
    mesh(stem, new T.TubeGeometry(new T.CatmullRomCurve3(helix), 76, 0.00046, 4), surface(stripe, 0.65));
    disc(stem, wickMaterial, 0.00088, 0.008, wick.z - 0.0034, 8);

    const flame = new T.Group();
    flame.position.z = wick.z;
    stem.add(flame);
    const flameLayer = (color, opacity, profile, order) => {
      const layer = revolve(flame, new T.MeshBasicMaterial({
        color, opacity, transparent: true, depthWrite: false, toneMapped: false,
      }), profile, 18);
      layer.castShadow = false;
      layer.renderOrder = order;
      return layer;
    };
    const envelope = flameLayer('#f88c34', 0.88, [
      [0, 0], [0.0054, 0.004], [0.0078, 0.0105], [0.0073, 0.020],
      [0.0049, 0.032], [0.0023, 0.041], [0, 0.048],
    ], 5);
    const body = flameLayer('#ffb854', 0.91, [
      [0, 0.003], [0.0045, 0.007], [0.0059, 0.015], [0.0045, 0.026], [0, 0.041],
    ], 6);
    const heart = flameLayer('#fff1ba', 0.97, [
      [0, 0.004], [0.0029, 0.0097], [0.0035, 0.016], [0.0025, 0.025], [0, 0.032],
    ], 7);

    const aura = new T.Sprite(new T.SpriteMaterial({
      map: halo, blending: T.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false,
    }));
    aura.position.z = 0.016;
    aura.renderOrder = 4;
    flame.add(aura);
    const light = new T.PointLight('#ffbe67', 0.11, 0.78, 2);
    light.position.set(0, -0.007, wick.z + 0.017);
    stem.add(light);
    const hit = new T.Mesh(hitArea);
    hit.position.set(x, y, wick.z + 0.019);
    clickTarget.add(hit);
    return { flame, envelope, body, heart, aura, light, wick, phase: i * 2.23 };
  });
  return {
    clickTarget,
    animate(time, level, draft = 0, exhale = -Infinity) {
      let glow = 0;
      for (const { flame, envelope, body, heart, aura, light, wick, phase } of flames) {
        const age = exhale - wick.delay;
        const strength = level * (1 - smooth(0.08, CANDLE_OUT_AT, age));
        const flicker = 0.95 + 0.075 * Math.sin(time * 21.1 + phase) + 0.030 * Math.sin(time * 42.9 - phase);
        flame.visible = strength > 0.002;
        flame.scale.setScalar(strength);
        flame.rotation.y = 0.12 * Math.sin(time * 13 + phase) + draft * (1.20 + 0.18 * Math.sin(time * 38 + phase));
        flame.rotation.x = 0.087 * Math.sin(time * 17 - phase) - draft * 0.28;
        envelope.scale.z = flicker;
        body.scale.z = flicker * (0.94 + 0.04 * Math.sin(time * 28 + phase));
        heart.scale.z = flicker * (0.93 + 0.067 * Math.sin(time * 25 + phase));
        const auraSize = 0.98 + 0.09 * Math.sin(time * 17.2 + phase);
        aura.scale.set(0.14 * auraSize, 0.18 * auraSize, 1);
        aura.material.opacity = 0.22 * strength;
        light.intensity = 0.11 * strength * (0.90 + 0.10 * flicker);
        glow += strength;
      }
      return glow / flames.length;
    },
  };
}

export function createCakeTable(root, contacts) {
  const table = new T.Group();
  table.position.set(TABLE.x, TABLE.y, sampleTerrainHeight(TABLE.x, TABLE.y, 1));
  root.add(table);
  contacts.push(
    { ...TABLE, side: 1, rx: 0.137, ry: 0.113, angle: -0.40, opacity: 1 },
    { x: TABLE.x + 0.037, y: TABLE.y - 0.032, side: 1, rx: 0.249, ry: 0.182, angle: -0.42, opacity: 0.63 },
  );
  const wood = woodGrain();
  const walnut = surface('#bd9978', 0.91, { map: wood });
  const oak = surface('#f5d4a6', 0.83, { map: wood });
  const darkWood = surface('#977258', 0.9, { map: wood });
  const cream = surface('#fff1d3', 0.83, { bumpMap: icingTexture(), bumpScale: 0.00145 });
  const ganache = surface('#ffe1ac', 0.55);
  const porcelain = surface('#f3eee3', 0.48);
  const brass = surface('#c49352', 0.48, { metalness: 0.33 });

  revolve(table, walnut, [
    [0, 0], [0.071, 0], [0.076, 0.005], [0.076, 0.011], [0.068, 0.018], [0.046, 0.028],
    [0.034, 0.037], [0.024, 0.061], [0.031, 0.078], [0.03, 0.09], [0.024, 0.114],
    [0.035, 0.15], [0.051, 0.16], [0, 0.166],
  ]);
  revolve(table, darkWood, [
    [0, 0.157], [0.171, 0.157], [0.179, 0.162], [0.182, 0.169], [0.181, 0.178], [0, 0.178],
  ]);
  disc(table, oak, 0.181, 0.01, 0.18, 72);
  cloth(table);
  disc(table, porcelain, 0.122, 0.01, 0.194, 56);
  mesh(table, new T.TorusGeometry(0.119, 0.0018, 8, 64), brass, 0, 0, 0.199).castShadow = false;
  frostingTier(table, cream, lowerTier);
  frostingTier(table, cream, upperTier);
  const random = generator(243567);
  glaze(table, lowerTier, ganache, random, 11, 0.266);
  glaze(table, upperTier, ganache, random, 8, CAKE_TOP);
  decorateCake(table);
  mint(table, -0.026, -0.041, CAKE_TOP + 0.0011, -0.82, 0.025);
  mint(table, -0.025, -0.042, CAKE_TOP + 0.0014, -2.35, 0.020);
  mint(table, -0.133, -0.061, 0.188, 2.45, 0.020);
  rosemary(table, 0.030, 0.025, CAKE_TOP + 0.0015, 1.14, 0.028);
  rosemary(table, 0.052, -0.063, 0.267, -0.97, 0.030);
  placeSetting(table, porcelain);

  const blooms = botanicalTextures().flowers;
  for (const [kind, x, y, size, angle] of [
    [1, -0.137, -0.072, 0.011, 0.90],
    [0, -0.152, -0.050, 0.008, 1.72],
    [2, -0.134, -0.048, 0.0068, -0.85],
  ]) {
    const flower = mesh(table, flowerGeometry(), cutoutMaterial(blooms[kind], 0.35), x, y, 0.189);
    flower.scale.setScalar(size);
    flower.rotation.set(0.12, 0.08, angle);
    flower.castShadow = false;
  }
  return { table, ...makeCandles(table) };
}

function roundPaper() {
  const shape = new T.Shape();
  const w = 0.28,
    h = 0.17,
    r = 0.01;
  shape.moveTo(-w / 2 + r, -h / 2);
  shape.lineTo(w / 2 - r, -h / 2);
  shape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  shape.lineTo(w / 2, h / 2 - r);
  shape.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
  shape.lineTo(-w / 2 + r, h / 2);
  shape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
  shape.lineTo(-w / 2, -h / 2 + r);
  shape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  return new T.ExtrudeGeometry(shape, {
    depth: 0.023,
    steps: 1,
    bevelEnabled: true,
    bevelThickness: 0.002,
    bevelSize: 0.003,
    bevelSegments: 2,
    curveSegments: 6,
  }).translate(0, 0, -0.0115);
}
export function createEnvelope(root, spot) {
  const base = new T.Group();
  base.position.set(spot.x, spot.y, sampleTerrainHeight(spot.x, spot.y, -1));
  base.rotation.y = Math.PI;
  root.add(base);
  const grain = paperGrain();
  const stone = surface('#a39a80', 0.97, { map: grain });
  revolve(
    base,
    stone,
    [
      [0, 0],
      [0.073, 0],
      [0.082, 0.009],
      [0.078, 0.018],
      [0.064, 0.033],
      [0.048, 0.051],
      [0, 0.058],
    ],
    28,
  );
  const letter = new T.Group();
  letter.position.z = 0.07;
  letter.rotation.x = -0.14;
  base.add(letter);
  const target = mesh(letter, roundPaper(), surface('#f3e7c9', 0.93, { map: grain }));
  function fold(points, color, depth) {
    const shape = new T.Shape(points.map(([x, y]) => new T.Vector2(x, y)));
    mesh(letter, new T.ShapeGeometry(shape), surface(color, 0.95, { map: grain }), 0, 0, depth).castShadow =
      false;
  }
  fold(
    [
      [-0.135, -0.081],
      [0.135, -0.081],
      [0, 0.023],
    ],
    '#e1cfaa',
    0.0139,
  );
  fold(
    [
      [-0.134, 0.082],
      [0.134, 0.082],
      [0.008, -0.031],
      [-0.013, -0.029],
    ],
    '#fff3d6',
    0.0146,
  );
  function sealPart(material, r, h, z) {
    const seal = disc(letter, material, r, h, z, 20);
    seal.position.y = -0.028;
    return seal;
  }
  sealPart(surface('#943f37', 0.73), 0.024, 0.006, 0.0165);
  sealPart(surface('#b36352', 0.65), 0.019, 0.004, 0.0206);
  const emboss = mesh(
    letter,
    new T.TorusGeometry(0.015, 0.00125, 5, 20),
    surface('#9f5145', 0.66),
    0,
    -0.028,
    0.0231,
  );
  emboss.castShadow = false;
  const sprig = mesh(letter, new T.SphereGeometry(1, 8, 6), surface('#9f5145', 0.72), -0.001, -0.028, 0.023);
  sprig.scale.set(0.0032, 0.0106, 0.00145);
  sprig.rotation.z = -0.63;
  return { base, target };
}
