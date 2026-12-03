import * as T from 'three';
import {
  W,
  H,
  WATER,
  NAME_BOUNDS,
  LETTER_SITE,
  generator,
  lakeRadius,
  letterRadius,
  noise,
  normalAt,
  tableRadius,
  sampleTerrainHeight,
  smooth,
} from './terrain.js';
import { botanicalTextures, cutoutMaterial } from './botanicalTextures.js';
import { contactGLSL } from './contactShadows.js';
import { windGLSL } from './wind.js';

const TAU = Math.PI * 2;
const up = new T.Vector3(0, 0, 1);
const underside = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), Math.PI);
const upright = new T.Quaternion();
const colorAt = (from, to, t) => new T.Color(from).lerp(new T.Color(to), t);

export function createNameField(name) {
  const canvas = document.createElement('canvas');
  canvas.width = 760;
  canvas.height = 258;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.font = 'bold italic 186px Georgia, serif';
  ctx.letterSpacing = '16px';
  const bounds = ctx.measureText(name);
  const width = Math.max(1, bounds.actualBoundingBoxLeft + bounds.actualBoundingBoxRight);
  const height = Math.max(1, bounds.actualBoundingBoxAscent + bounds.actualBoundingBoxDescent);
  ctx.setTransform((canvas.width - 28) / width, 0, 0, (canvas.height - 25) / height, 14, 12);
  ctx.lineWidth = 4.5;
  ctx.lineJoin = 'round';
  ctx.strokeText(name, bounds.actualBoundingBoxLeft, bounds.actualBoundingBoxAscent);
  ctx.fillText(name, bounds.actualBoundingBoxLeft, bounds.actualBoundingBoxAscent);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const blurred = document.createElement('canvas');
  blurred.width = canvas.width;
  blurred.height = canvas.height;
  const blur = blurred.getContext('2d', { willReadFrequently: true });
  blur.filter = 'blur(14px)';
  blur.drawImage(canvas, 0, 0);
  const halos = blur.getImageData(0, 0, canvas.width, canvas.height).data;
  return {
    image,
    at(x, y) {
      const u = Math.floor(((x - NAME_BOUNDS.x) / NAME_BOUNDS.width) * image.width);
      const v = Math.floor((1 - (y - NAME_BOUNDS.y) / NAME_BOUNDS.height) * image.height);
      if (u < 0 || u >= image.width || v < 0 || v >= image.height) return 0;
      const alpha = (v * image.width + u) * 4 + 3;
      return Math.max(image.data[alpha] / 255, smooth(0.075, 0.49, halos[alpha] / 255));
    },
  };
}
function zStem(top, bottom, segments, heightSegments = 1) {
  return new T.CylinderGeometry(top, bottom, 1, segments, heightSegments, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
}
function batch(group, geometry, material, count, castsShadow = false) {
  const mesh = new T.InstancedMesh(geometry, material, count);
  mesh.castShadow = castsShadow;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

const plantFlex = {
  pine: { lag: 0.16, flex: 'position.x*position.x', anchor: 'vec3(instanceMatrix[3].xy, length(instanceMatrix[0].xyz)*.16)' },
  crown: { lag: 0.11, flex: '1.', anchor: 'aWindRoot' },
  shrub: { lag: 0.13, flex: '1.', anchor: 'aWindRoot' },
  stem: { lag: 0.052, flex: 'position.z*position.z', anchor: 'vec3(instanceMatrix[3].xy, length(instanceMatrix[2].xyz)*.24)' },
  blossom: { lag: 0.052, flex: '1.', anchor: 'aWindRoot' },
};

function windMaterial(material, uniforms, kind) {
  const nameBloom = kind === 'nameBloom';
  const blossom = nameBloom || kind === 'blossom';
  const { lag, flex, anchor } = plantFlex[blossom ? 'blossom' : kind];
  const stem = kind === 'stem';
  const cutout = Boolean(material.map) && !material.isMeshDepthMaterial;
  material.customProgramCacheKey = () => `garden-wind-${kind}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `
      ${windGLSL}
      ${anchor === 'aWindRoot' ? 'attribute vec3 aWindRoot;' : ''}
      ${stem ? contactGLSL + 'varying float vStemShade;' : ''}
      ${cutout ? 'varying vec3 vLeafPoint, vLeafNormal;' : ''}
      ${nameBloom ? 'attribute float aPollen; varying float vPollen;' : ''}
      ${shader.vertexShader}
    `.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vec3 anchor = ${anchor};
      mat3 basis = mat3(instanceMatrix);
      float gust = gustAt(anchor.xy,${lag});
      float sway = .77*gust + .35*breezeAt(anchor.xy,${lag});
      float flutter = sin(uTime*5.4 + dot(instanceMatrix[3].xyz,vec3(19.6,24.2,48.7)));
      vec2 bend = windHeading*sway + vec2(-.24,.97)*flutter*.09;
      ${blossom || stem ? 'bend = windHeading*sway;' : ''}
      vec3 delta = vec3(bend,0.)*anchor.z*(${flex});
      // Apply the shared displacement in island coordinates through each instance basis.
      transformed += vec3(dot(delta,basis[0])/max(dot(basis[0],basis[0]),1.e-8),
                          dot(delta,basis[1])/max(dot(basis[1],basis[1]),1.e-8),
                          dot(delta,basis[2])/max(dot(basis[2],basis[2]),1.e-8));
      ${blossom ? 'transformed.z += position.x*(.055*flutter + .14*gust);' : ''}
      ${nameBloom ? 'vPollen = aPollen;' : ''}
      ${stem ? 'vStemShade = contactShade(anchor.xy,sign(instanceMatrix[3].z))*(1.-.79*position.z);' : ''}
      ${cutout ? `
        vLeafPoint = (modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;
        vLeafNormal = inverseTransformDirection(normalize(transformedNormal),viewMatrix);
      ` : ''}
    `);
    if (stem) {
      shader.fragmentShader = `varying float vStemShade;\n${shader.fragmentShader}`
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 1.-vStemShade;');
    }
    if (nameBloom) {
      shader.fragmentShader = `varying float vPollen;\n${shader.fragmentShader}`
        .replace('#include <color_fragment>', `
          #include <color_fragment>
          float center = smoothstep(.26,.81,vPollen);
          diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.92,.50,.032),center);
        `);
    }
    if (cutout) {
      shader.fragmentShader = `
        uniform vec3 uSunDirection;
        uniform float uNight;
        varying vec3 vLeafPoint, vLeafNormal;
        ${shader.fragmentShader}
      `.replace('#include <opaque_fragment>', `
        vec3 eye = normalize(cameraPosition-vLeafPoint);
        float rim = 1.-abs(dot(normalize(vLeafNormal),eye));
        float backlight = pow(max(0.,dot(eye,-uSunDirection)),1.65);
        float silhouette = max(rim,1.-smoothstep(.40,.9,diffuseColor.a));
        outgoingLight += diffuseColor.rgb*(.07+.28*silhouette)*backlight*(1.-.80*uNight);
        #include <opaque_fragment>
      `);
    }
  };
  return material;
}

function windDepth(mesh, uniforms, kind) {
  mesh.customDepthMaterial = windMaterial(new T.MeshDepthMaterial({
    depthPacking: T.RGBADepthPacking,
    map: mesh.material.map,
    alphaTest: mesh.material.alphaTest,
    side: T.DoubleSide,
  }), uniforms, kind);
}
function sprayGeometry() {
  const geometry = new T.PlaneGeometry(1, 1, 4, 1);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const t = position.getX(i) + 0.5;
    position.setXYZ(i, t, position.getY(i) * (1 - 0.25 * t), -0.18 * t * t + 0.022 * t);
  }
  geometry.computeVertexNormals();
  return geometry;
}

// The petal surface curves up around its throat. A textured lip gives each bloom a distinct outline.
export function flowerGeometry() {
  const g = new T.PlaneGeometry(2, 2, 3, 3);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i);
    const radius = Math.min(1, Math.hypot(x, y));
    p.setZ(i, 0.43 * radius ** 2 + 0.1 * x * y);
  }
  g.computeVertexNormals();
  return g;
}

function nameFlowerGeometry() {
  const petals = 8, slices = petals * 3;
  const positions = [0, 0, 0.27], shades = [1, 1, 1], pollen = [1], indices = [];
  for (const [ring, radius] of [0.25, 0.59, 1].entries()) {
    for (let i = 0; i < slices; i++) {
      const angle = TAU * i / slices;
      const lobe = 0.5 + 0.5 * Math.cos(petals * angle);
      const outline = radius * (1 - 0.29 * radius * (1 - lobe));
      const cup = ring === 0 ? 0.18 : radius * (0.10 + 0.28 * lobe);
      positions.push(outline * Math.cos(angle), outline * Math.sin(angle), cup);
      const brightness = 0.62 + 0.20 * radius + 0.16 * lobe;
      shades.push(brightness, brightness, brightness);
      pollen.push(ring === 0 ? 1 : 0);
      const a = 1 + ring * slices + i;
      const b = 1 + ring * slices + (i + 1) % slices;
      if (ring === 0) indices.push(0, a, b);
      else indices.push(a - slices, a, b, a - slices, b, b - slices);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(shades, 3));
  geometry.setAttribute('aPollen', new T.Float32BufferAttribute(pollen, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
const path = new T.CatmullRomCurve3(
  [
    [-1.6, 0.57],
    [-1.03, 0.36],
    [-0.55, -0.14],
    [-0.13, -0.111],
    [0.37, 0.16],
    [0.68, 0.21],
    [1.03, -0.08],
    [1.52, -0.59],
  ].map(([x, y]) => new T.Vector3(x, y, 0)),
);
const pathChecks = path.getSpacedPoints(38);
const pathDistance = (x, y) => Math.sqrt(Math.min(...pathChecks.map((p) => (x - p.x) ** 2 + (y - p.y) ** 2)));
export const envelopeSpot = LETTER_SITE;
// Back-face local x is mirrored by the overview camera.
const wreath = { x: 1.03, y: -0.65, radius: 0.158 };
const wreathDistance = (x, y) => Math.hypot(x - wreath.x, y - wreath.y);

function treeSites(profile, side, random, halo) {
  const trees = [],
    target = Math.round(profile.trees * (side === 1 ? 0.54 : 0.46));
  if (side === 1) {
    // The lakeside pines have clear silhouettes in the water as well as from the table.
    for (const [x, y, height] of [
      [0.64, 0.35, 0.45],
      [0.91, 0.395, 0.53],
      [1.17, 0.43, 0.48],
      [1.36, 0.37, 0.38],
    ]) {
      trees.push({ x, y, height, z: sampleTerrainHeight(x, y, side), pine: true });
    }
  }
  for (let attempt = 0; attempt < target * 80 && trees.length < target; attempt++) {
    const x = -1.64 + 3.28 * random(),
      y = -0.89 + 1.78 * random();
    if (side === 1) {
      if (tableRadius(x, y) < 0.43 || halo.at(x, y) > 0.11 || lakeRadius(x, y) < 1.29) continue;
      if (y < -0.12 && x < -0.36) continue;
      if (y < 0.2 && Math.abs(x) < 1.38) continue;
      if (y > 0.11 && Math.abs(x - 0.15) < 0.31) continue;
    } else if (pathDistance(x, y) < 0.146 || letterRadius(x, y) < 0.29 || wreathDistance(x, y) < 0.36) {
      continue;
    }
    if (trees.some((t) => (x - t.x) ** 2 + (y - t.y) ** 2 < 0.111 ** 2)) continue;
    const h = (0.21 + 0.41 * random()) * (side === 1 ? 1 : 0.88);
    trees.push({ x, y, z: sampleTerrainHeight(x, y, side), height: h, pine: random() < 0.79 });
  }
  return trees;
}

function buildCanopies(group, side, profile, random, halo, textures, uniforms, contacts) {
  const between = (a, b) => a + (b - a) * random();
  const trees = treeSites(profile, side, random, halo);
  const branchCards = [];
  const treeLeaves = [], shrubLeaves = [];
  const pose = side === 1 ? upright : underside;
  const bark = batch(
    group,
    zStem(0.19, 1, 8),
    new T.MeshLambertMaterial({ color: '#735641' }),
    trees.length,
    true,
  );
  const dummy = new T.Object3D();

  function leafCrown(cards, x, y, z, radius, vertical, count, flex) {
    for (let i = 0; i < count; i++) {
      const a = between(0, TAU),
        h = between(-1, 1),
        outer = i % 6 === 0 ? between(0.19, 0.53) : between(0.62, 1.02);
      const spread = Math.sqrt(1 - h * h) * radius * outer;
      cards.push({
        x: x + Math.cos(a) * spread,
        y: y + Math.sin(a) * spread,
        z: z + side * h * vertical * outer,
        scale: radius * between(0.53, 0.92),
        yaw: a + between(-1.1, 1.1),
        pitch: between(-1.12, 1.12),
        roll: between(-0.83, 0.83),
        anchor: [x, y, flex * (0.58 + 0.42 * outer)],
        tint: colorAt('#6b8050', '#e6eac0', Math.max(0, (outer + h * 0.35) * 0.77)),
      });
    }
  }

  trees.forEach(({ x, y, z, height, pine }, i) => {
    contacts.push({
      x, y, side, rx: height * 0.26 + 0.019, ry: height * 0.21 + 0.017, angle: -0.39, opacity: 0.96,
    });
    contacts.push({
      x: x + height * 0.13, y: y - height * 0.10, side,
      rx: height * 0.46, ry: height * 0.24, angle: -0.58, opacity: 0.52,
    });
    const trunk = 0.0045 + height * 0.017;
    dummy.position.set(x, y, z);
    dummy.quaternion.copy(pose);
    dummy.scale.set(trunk, trunk, height * (pine ? 0.91 : 0.78));
    dummy.updateMatrix();
    bark.setMatrixAt(i, dummy.matrix);
    bark.setColorAt(i, colorAt('#99876c', '#fff0cf', random()));
    if (!pine) {
      leafCrown(treeLeaves, x, y, z + side * height * 0.76, height * 0.3,
        height * 0.24, Math.floor(between(43, 65)), height * 0.058);
      return;
    }
    const layers = Math.floor(between(8, 12)),
      phase = between(0, TAU),
      radius = height * between(0.25, 0.35);
    for (let layer = 0; layer < layers; layer++) {
      const level = layer / (layers - 1);
      const branches = layer === layers - 1 ? 5 : Math.floor(between(8, 11));
      const whorl = radius * Math.max(0.18, (1 - level) ** 0.74);
      for (let b = 0; b < branches; b++) {
        const length = whorl * between(0.82, 1.21);
        branchCards.push({
          x,
          y,
          z: z + side * height * (0.16 + 0.77 * level + between(-0.026, 0.026)),
          length,
          width: length * between(0.94, 1.25),
          heading: phase + layer * 2.4 + (b * TAU) / branches + between(-0.18, 0.18),
          pitch: between(-0.23, 0.17) - 0.63 * level,
          roll: (b % 2 ? 1 : -1) * between(0.36, 0.93),
          tint: colorAt('#66815e', '#dce5ac', 0.17 + 0.63 * level + random() * 0.19),
        });
      }
    }
  });
  for (let i = 0; i < Math.round(profile.shrubs / 2); i++) {
    const x = between(-1.65, 1.65),
      y = between(-0.9, 0.9);
    if (side === 1 && (tableRadius(x, y) < 0.32 || lakeRadius(x, y) < 1.1 || halo.at(x, y) > 0.12)) continue;
    if (side === -1 && (letterRadius(x, y) < 0.24 || pathDistance(x, y) < 0.081 || wreathDistance(x, y) < 0.28)) {
      continue;
    }
    const radius = between(0.027, 0.095),
      z = sampleTerrainHeight(x, y, side);
    contacts.push({ x, y, side, rx: radius * 1.34, ry: radius * 1.08, angle: -0.4, opacity: 0.76 });
    leafCrown(shrubLeaves, x, y, z + side * radius * 0.44, radius,
      radius * 0.52, Math.floor(between(35, 47)), radius * 0.14);
  }

  const sprays = batch(group, sprayGeometry(),
    windMaterial(cutoutMaterial(textures.spruce, 0.35), uniforms, 'pine'), branchCards.length, true);
  branchCards.forEach(({ x, y, z, length, width, heading, pitch, roll, tint }, i) => {
    dummy.position.set(x, y, z);
    dummy.quaternion.copy(pose);
    dummy.rotateZ(heading);
    dummy.rotateY(pitch);
    dummy.rotateX(roll);
    dummy.scale.set(length, width, length);
    dummy.updateMatrix();
    sprays.setMatrixAt(i, dummy.matrix);
    sprays.setColorAt(i, tint);
  });
  windDepth(sprays, uniforms, 'pine');
  for (const [kind, cards] of [['crown', treeLeaves], ['shrub', shrubLeaves]]) {
    if (!cards.length) continue;
    const geometry = new T.PlaneGeometry(2, 2);
    geometry.setAttribute('aWindRoot', new T.InstancedBufferAttribute(new Float32Array(cards.flatMap((c) => c.anchor)), 3));
    const crowns = batch(group, geometry, windMaterial(cutoutMaterial(textures.leaves), uniforms, kind), cards.length, true);
    cards.forEach(({ x, y, z, scale, yaw, pitch, roll, tint }, i) => {
      dummy.position.set(x, y, z);
      dummy.quaternion.copy(pose);
      dummy.rotateZ(yaw);
      dummy.rotateY(pitch);
      dummy.rotateX(roll);
      dummy.scale.set(scale, scale * 0.88, scale);
      dummy.updateMatrix();
      crowns.setMatrixAt(i, dummy.matrix);
      crowns.setColorAt(i, tint);
    });
    windDepth(crowns, uniforms, kind);
  }
}
function plantFlowers(group, side, profile, random, halo, textures, uniforms) {
  const between = (a, b) => a + (b - a) * random();
  const plants = [],
    heads = [[], [], [], []];
  const cream = new T.Color('#fffbef'),
    gold = new T.Color('#f2c14e'),
    rose = new T.Color('#ffe9dd'),
    blue = new T.Color('#e4e8ff');
  const tip = new T.Vector3();

  function plant(x, y, radius, height, kind, tint, extra) {
    const ground = sampleTerrainHeight(x, y, side),
      normal = normalAt(x, y, side);
    const edgeDistance = Math.min(W / 2 - Math.abs(x), H / 2 - Math.abs(y));
    const stemLean = Math.hypot(normal.x, normal.y);
    const stemHeight = Math.min(height, (edgeDistance - 2.3 * radius - 0.014) / (stemLean + 0.34));
    if (stemHeight < 0.012) return;
    plants.push({ x, y, ground, normal, radius, height: stemHeight });
    tip.set(x, y, ground).addScaledVector(normal, stemHeight);
    const head = { x: tip.x, y: tip.y, z: tip.z, normal, radius, angle: between(0, TAU), tint,
      anchor: [x, y, stemHeight * 0.24] };
    heads[kind].push(head);
    if (extra) {
      heads[kind].push({
        ...head,
        x: head.x + radius * 0.34,
        y: head.y - radius * 0.25,
        z: head.z + side * radius * 0.24,
        radius: radius * 0.52,
        angle: head.angle + 0.8,
      });
    }
  }
  if (side === 1) {
    const { width, height, data } = halo.image;
    const nameRandom = generator(59310);
    const namePalette = [
      [0.30, new T.Color('#f6c21c')],
      [0.54, new T.Color('#e34d3e')],
      [0.74, new T.Color('#4c8ef2')],
      [0.90, new T.Color('#f078ad')],
      [1, new T.Color('#fffaf0')],
    ];
    for (let j = 4; j < height - 4; j += 4) {
      for (let i = 4; i < width - 4; i += 4) {
        const px = i + Math.floor(nameRandom() * 4),
          py = j + Math.floor(nameRandom() * 4);
        const alpha = data[(py * width + px) * 4 + 3] / 255;
        if (alpha < 0.5) continue;
        const x = NAME_BOUNDS.x + (px / width) * NAME_BOUNDS.width,
          y = NAME_BOUNDS.y + (1 - py / height) * NAME_BOUNDS.height;
        const roll = nameRandom();
        const [, tint] = namePalette.find(([limit]) => roll < limit);
        plant(
          x,
          y,
          0.011 + 0.008 * nameRandom(),
          0.042 + 0.026 * nameRandom(),
          3,
          tint,
          false,
        );
      }
    }
  } else {
    const total = profile.pathFlowers;
    for (let i = 0; i < total; i++) {
      const p = path.getPoint(random());
      const x = p.x + between(-0.051, 0.051),
        y = p.y + between(-0.045, 0.045);
      if (letterRadius(x, y) < 0.19) continue;
      plant(
        x,
        y,
        between(0.008, 0.0158),
        between(0.04, 0.085),
        0,
        random() < 0.7 ? cream : gold,
        random() < 0.38,
      );
    }
  }
  const quota = Math.round(profile.wildflowers * (side === 1 ? 0.61 : 0.39));
  for (let i = 0; i < quota; i++) {
    const x = between(-1.6, 1.6),
      y = between(-0.85, 0.85);
    if (
      side === 1 &&
      (halo.at(x, y) > 0.13 ||
        tableRadius(x, y) < 0.335 ||
        lakeRadius(x, y) < 1.01 ||
        (lakeRadius(x, y) < 1.12 && sampleTerrainHeight(x, y, 1) < WATER + 0.005))
    )
      continue;
    if (side === -1 && (letterRadius(x, y) < 0.205 || wreathDistance(x, y) < 0.228)) continue;
    if (noise(x * 8 + side * 10, y * 8) < 0.29) continue;
    const roll = random(),
      kind = roll < 0.57 ? 0 : roll < 0.75 ? 1 : 2;
    plant(
      x,
      y,
      between(0.007, 0.017),
      between(0.032, 0.095),
      kind,
      kind === 0 ? (roll < 0.43 ? cream : gold) : kind === 1 ? rose : blue,
      random() < 0.45,
    );
  }

  if (side === -1) {
    const wreathRandom = generator(15821);
    const blooms = 112;
    for (let i = 0; i < blooms; i++) {
      const angle = (i * TAU) / blooms + (wreathRandom() - 0.5) * 0.025;
      const strand = i % 2 ? 0.015 : -0.014;
      const radius = wreath.radius + strand + 0.006 * Math.sin(3 * angle) + (wreathRandom() - 0.5) * 0.009;
      const x = wreath.x + Math.cos(angle) * radius;
      const y = wreath.y + Math.sin(angle) * radius;
      const warm = wreathRandom() < 0.26 + 0.14 * Math.sin(2 * angle + 0.8);
      plant(
        x,
        y,
        0.011 + 0.005 * wreathRandom(),
        0.063 + 0.027 * wreathRandom(),
        0,
        warm ? gold : cream,
        i % 5 === 0,
      );
    }
  }

  const copy = new T.Object3D();
  const stems = batch(group, zStem(0.58, 1, 3, 3),
    windMaterial(new T.MeshLambertMaterial({ color: '#637c42' }), uniforms, 'stem'), plants.length);
  plants.forEach(({ x, y, ground, normal, radius, height }, i) => {
    copy.position.set(x, y, ground);
    copy.quaternion.setFromUnitVectors(up, normal);
    copy.scale.set(radius * 0.15, radius * 0.15, height);
    copy.updateMatrix();
    stems.setMatrixAt(i, copy.matrix);
  });
  heads.forEach((arr, kind) => {
    if (!arr.length) return;
    const nameBloom = kind === 3;
    const geometry = nameBloom ? nameFlowerGeometry() : flowerGeometry();
    geometry.setAttribute('aWindRoot', new T.InstancedBufferAttribute(new Float32Array(arr.flatMap((h) => h.anchor)), 3));
    const material = nameBloom
      ? new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })
      : cutoutMaterial(textures.flowers[kind], kind === 0 ? 0.29 : 0.36);
    const blossoms = batch(
      group,
      geometry,
      windMaterial(material, uniforms, nameBloom ? 'nameBloom' : 'blossom'),
      arr.length,
    );
    arr.forEach(({ x, y, z, normal, radius, angle, tint }, i) => {
      copy.position.set(x, y, z);
      copy.quaternion.setFromUnitVectors(up, normal);
      copy.rotateZ(angle);
      copy.rotateX(between(-0.42, 0.42));
      copy.scale.setScalar(radius);
      copy.updateMatrix();
      blossoms.setMatrixAt(i, copy.matrix);
      blossoms.setColorAt(i, tint);
    });
  });
}
export function makeGarden(root, profile, halo, uniforms, contacts) {
  const random = generator(825057);
  const textures = botanicalTextures();
  const reflectionExcluded = [];
  const groves = [1, -1].map((side) => {
    const garden = new T.Group();
    garden.userData.side = side;
    root.add(garden);
    buildCanopies(garden, side, profile, random, halo, textures, uniforms, contacts);
    const flowers = new T.Group();
    garden.add(flowers);
    plantFlowers(flowers, side, profile, random, halo, textures, uniforms);
    if (side === 1) reflectionExcluded.push(flowers);
    else reflectionExcluded.push(garden);
    return garden;
  });
  return { groves, reflectionExcluded };
}
