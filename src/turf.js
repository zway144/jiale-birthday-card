import * as T from 'three';
import {
  W,
  H,
  LAKE,
  SHADOW_FLOOR,
  WATER,
  generator,
  lakeBoundary,
  lakeRadius,
  letterRadius,
  noise,
  normalAt,
  sampleTerrainHeight,
  smooth,
  tableRadius,
} from './terrain.js';
import { CARD_CONFIG } from './config.js';
import { contactGLSL, sunShadowFragmentGLSL, sunShadowVertexGLSL } from './contactShadows.js';
import { valueNoiseGLSL, windGLSL } from './wind.js';

const litGLSL = `
  uniform vec3 uSunDirection, uFillDirection, uCandleAt;
  uniform float uNight, uCandleLevel;
  const vec3 warmSun = vec3(1.,.86,.58);
  const float shadowFloor = ${SHADOW_FLOOR};
  vec3 warmLamp(vec3 at) {
    vec3 d = at - uCandleAt;
    return vec3(.23,.115,.027) * uCandleLevel * exp(-11.*dot(d,d)) * step(0.,at.z);
  }
  vec3 meadowAmbient(vec3 up) {
    float fill = max(0.,dot(up,uFillDirection));
    vec3 day = vec3(.38,.44,.33)*shadowFloor + vec3(.26,.31,.23)*fill;
    return mix(day,vec3(.18,.24,.36),uNight);
  }
`;
const outputGLSL = `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

function bladeGeometry(segments) {
  const positions = [], indices = [];
  for (let level = 0; level < segments; level++) {
    const t = level / segments;
    const width = (0.38 + 0.53 * t) * (1 - t ** 1.45);
    positions.push(-width, 0, t, width, 0, t);
    if (!level) continue;
    const i = level * 2;
    indices.push(i - 2, i - 1, i, i, i - 1, i + 1);
  }
  const tip = segments * 2;
  positions.push(0, 0, 1);
  indices.push(tip - 2, tip - 1, tip);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return geometry;
}

function plantingFactor(x, y, side, halo) {
  const edge = Math.min(W / 2 - Math.abs(x), H / 2 - Math.abs(y));
  let factor = 0.16 + 0.84 * smooth(0.012, 0.13, edge);
  if (side === 1) {
    factor *= 1 - 0.85 * halo.at(x, y);
    factor *= 0.075 + 0.925 * smooth(0.22, 0.35, tableRadius(x, y));
  } else {
    factor *= 0.23 + 0.77 * smooth(0.12, 0.23, letterRadius(x, y));
  }
  return factor;
}

function grassMaterial(uniforms, short) {
  const palette = CARD_CONFIG.grassPalette;
  return new T.ShaderMaterial({
    name: short ? 'Velvet undergrass' : 'Velvet meadow grass',
    defines: short ? {} : { LONG_GRASS: 1 },
    uniforms: {
      ...uniforms,
      grassRoot: { value: new T.Color(palette.grassRoot) },
      grassMid: { value: new T.Color(palette.grassMid) },
      grassTip: { value: new T.Color(palette.grassTip) },
      grassTipLit: { value: new T.Color(palette.grassTipLit) },
      bladeShade: { value: short ? 0.55 : 1 },
    },
    side: T.DoubleSide,
    vertexShader: `
      ${windGLSL}
      ${litGLSL}
      ${contactGLSL}
      ${sunShadowVertexGLSL}
      uniform vec3 grassRoot, grassMid, grassTip, grassTipLit;
      uniform float bladeShade;
      attribute vec3 aBase, aUp;
      attribute vec4 aBlade;
      varying vec3 bladeAmbient, bladeSun, shadowPoint;

      // Two-point quadrature of the quadratic centerline, then a Newton correction.
      float arcSpeed(float t, float lean2, float sink) {
        float vertical = 1. - 2.*sink*t;
        return sqrt(vertical*vertical + 4.*lean2*t*t);
      }
      float arcLength(float t, float lean2, float sink) {
        return .5*t*(arcSpeed(.211325*t,lean2,sink) + arcSpeed(.788675*t,lean2,sink));
      }

      void main() {
        vec3 base = aBase;
        float side = sign(aUp.z);
        float h = aBlade.x, yaw = aBlade.z;
        vec2 forward = vec2(cos(yaw),sin(yaw));
        vec2 across = vec2(-forward.y,forward.x);
        float gust = gustAt(base.xy,0.);
        float shore = step(1.,aBlade.w);
        vec2 lean = forward*aBlade.w + aUp.xy*.18
          + windHeading*(.19*breezeAt(base.xy,0.) + .53*gust);
        float t = position.z;
        float sink = .28 * min(dot(lean,lean),1.);
        #ifdef LONG_GRASS
          float lean2 = dot(lean,lean);
          t = clamp(t + (t*arcLength(1.,lean2,sink) - arcLength(t,lean2,sink))
                        / arcSpeed(t,lean2,sink),0.,1.);
        #endif
        float flex = t*t;
        float rise = t * (1.0 - 0.28 * min(dot(lean, lean), 1.0) * t);
        float ripple = sin(uTime*13.4 + dot(base.xy,vec2(149.,97.)) + yaw)
                      + .36*sin(uTime*21. + yaw*5.7);
        vec2 reach = lean*flex + .043*ripple*across*smoothstep(.54,1.,t);
        vec3 p = base + vec3(h*reach + across*position.x*aBlade.y,
                            side*h*(rise - .48*shore*flex*flex));

        // Roots and blades stay on the paper, clear of the pedestal and the hanging linen.
        p.xy = clamp(p.xy,vec2(-1.748,-.998),vec2(1.748,.998));
        vec2 tableOffset = base.xy-uCandleAt.xy;
        float tableDistance = length(tableOffset);
        if (side > 0. && tableDistance > .211 && tableDistance < .45) {
          vec2 outward = tableOffset / tableDistance;
          p.xy += outward*max(0.,.210-dot(p.xy-uCandleAt.xy,outward));
        }

        vec3 tangent = vec3(2.*t*lean,side*(1.-2.*sink*t-1.92*shore*t*flex));
        vec3 bladeNormal = normalize(mat3(modelMatrix)*cross(vec3(across,0.),tangent));
        vec3 terrainUp = normalize(mat3(modelMatrix)*aUp);
        vec3 world = (modelMatrix*vec4(p,1.)).xyz;
        vec3 viewDir = normalize(cameraPosition-world);
        float facing = 2.*smoothstep(-.19,.19,dot(bladeNormal,viewDir))-1.;
        vec3 n = normalize(bladeNormal*facing+terrainUp*.7);
        float tipKeep = mix(.35,1.,smoothstep(.208,.707,abs(dot(viewDir,terrainUp))));
        float diffuse = mix(max(0.,dot(terrainUp,uSunDirection)),max(0.,dot(n,uSunDirection)),.44);
        const float backlightStrength = .30;
        float againstSun = max(0.,dot(viewDir,-uSunDirection));
        float transmit = backlightStrength*againstSun*againstSun*abs(dot(bladeNormal,uSunDirection));
        float gustLightBand = smoothstep(.09,1.08,gust)*smoothstep(.5,1.,t);
        float colorVariation = .90 + .10*sin(dot(base.xy,vec2(7.2,-9.1))) + .07*sin(39.*yaw);
        float tip = smoothstep(.47,1.,t);
        vec3 tint = mix(grassRoot,grassMid,smoothstep(.02,.66,t));
        tint = mix(tint,grassTip,tip*mix(.40,.76,tipKeep));
        float shade = bladeShade*colorVariation*(1.-contactShade(base.xy,side)*mix(1.,.34,t));
        vec3 sunTint = mix(tint,grassTipLit,tip*tipKeep*(.64*diffuse+.23*gustLightBand));
        bladeAmbient = tint*shade*meadowAmbient(terrainUp) + warmLamp(p)*(.10+.25*t);
        bladeSun = sunTint*shade*(warmSun*(1.25*diffuse+.32*gustLightBand)
                     + vec3(.85,1.,.5)*transmit)*mix(.83,1.,tipKeep)*(1.-.87*uNight);
        shadowPoint = sunShadowPoint(world,terrainUp);
        gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `
      ${sunShadowFragmentGLSL}
      varying vec3 bladeAmbient, bladeSun, shadowPoint;
      void main() {
        float sunlight = sunVisibility(shadowPoint,vec2(0.));
        gl_FragColor = vec4(bladeAmbient + bladeSun*mix(.12,1.,sunlight),1.);
        ${outputGLSL}
      }`,
  });
}

function makeGrassLayer(root, count, uniforms, halo, short) {
  const blade = bladeGeometry(short ? 3 : 5);
  const material = grassMaterial(uniforms, short);
  const random = generator(short ? 73512 : 91822);
  const range = (a, b) => a + (b - a) * random();
  const meshes = [];
  const across = 7, down = 5;
  for (const side of [1, -1]) {
    // Cull whole patches when the camera moves down to table height.
    const tiles = Array.from({ length: across * down }, () => ({ roots: [], blades: [], normals: [] }));
    const frontCount = Math.round(count * 5 / 9);
    const bladeCount = side === 1 ? frontCount : count - frontCount;
    for (let i = 0; i < bladeCount; i++) {
      let x, y, z;
      // Distribute both varieties through the instance buffer for partial draws at the rim.
      const shore = !short && side === 1 && (i * 53 % 125) < 7;
      const tall = !short && i % 5 === 0;
      do {
        if (shore) {
          let angle;
          do {
            angle = range(0, Math.PI * 2);
          } while (random() > 0.59 + 0.23 * Math.sin(4 * angle + 0.9) + 0.16 * Math.cos(7 * angle));
          [x, y] = lakeBoundary(angle, range(0.91, 1.20));
        } else {
          x = range(-W / 2 + 0.013, W / 2 - 0.013);
          y = range(-H / 2 + 0.013, H / 2 - 0.013);
        }
        z = sampleTerrainHeight(x, y, side);
      } while (
        side === 1
          ? (lakeRadius(x, y) < 1.13 && z < WATER + 0.0035) || tableRadius(x, y) < 0.079
          : letterRadius(x, y) < 0.076
      );
      const col = Math.floor((x / W + 0.5) * across);
      const row = Math.floor((y / H + 0.5) * down);
      const tile = tiles[row * across + col];
      const inward = Math.atan2(LAKE.y - y, LAKE.x - x);
      const heading = shore
        ? inward + Math.sign(Math.sin(inward * 3.0 - 0.4)) * range(0.98, 1.60)
        : Math.sin(x * 2.8 + y * 2.3) * 1.86 + noise(x * 2.4 + 9, y * 2.6) * 3.95 + range(-1.05, 1.05);
      let height = range(0.028, 0.058);
      if (!short) height = tall ? range(0.17, 0.21) : range(0.075, 0.145);
      const width = short ? range(0.0027, 0.0054) : range(0.0016, 0.0046);
      const lean = shore ? range(1.01, 1.22) : short ? range(0.28, 0.49) : range(0.25, 0.77);
      const ground = normalAt(x, y, side);
      tile.roots.push(x, y, z);
      tile.blades.push(height * plantingFactor(x, y, side, halo), width, heading, lean);
      tile.normals.push(ground.x, ground.y, ground.z);
    }
    for (const tile of tiles) {
      if (!tile.roots.length) continue;
      const geometry = new T.InstancedBufferGeometry();
      geometry.setAttribute('position', blade.attributes.position);
      geometry.setIndex(blade.index);
      geometry.setAttribute('aBase', new T.InstancedBufferAttribute(new Float32Array(tile.roots), 3));
      geometry.setAttribute('aBlade', new T.InstancedBufferAttribute(new Float32Array(tile.blades), 4));
      geometry.setAttribute('aUp', new T.InstancedBufferAttribute(new Float32Array(tile.normals), 3));
      geometry.instanceCount = tile.roots.length / 3;
      const bounds = new T.Box3().setFromArray(tile.roots).expandByScalar(short ? 0.13 : 0.38);
      geometry.boundingSphere = bounds.getBoundingSphere(new T.Sphere());
      const mesh = new T.Mesh(geometry, material);
      mesh.userData.side = side;
      mesh.userData.fullCount = geometry.instanceCount;
      mesh.renderOrder = 3;
      root.add(mesh);
      meshes.push(mesh);
    }
  }
  return meshes;
}

export function makeGrass(root, profile, uniforms, halo) {
  return [
    ...makeGrassLayer(root, profile.underGrass, uniforms, halo, true),
    ...makeGrassLayer(root, profile.grass, uniforms, halo, false),
  ];
}

export function makeTurf(root, land, profile, uniforms, halo) {
  const layers = { value: profile.shellLayers };
  const palette = CARD_CONFIG.grassPalette;
  const material = new T.ShaderMaterial({
    name: 'Shell turf',
    alphaToCoverage: true,
    // Coverage masks color samples. Keep the opaque land's alpha underneath
    // so the gallery background cannot bleed into the grass between samples.
    blending: T.CustomBlending,
    blendSrc: T.OneFactor,
    blendDst: T.ZeroFactor,
    blendEquationAlpha: T.MaxEquation,
    uniforms: {
      ...uniforms,
      uLayers: layers,
      moss: { value: new T.Color(palette.grassRoot).lerp(new T.Color(palette.grassMid), 0.42) },
      tips: { value: new T.Color(palette.grassTip) },
    },
    vertexShader: `
      ${windGLSL}
      ${litGLSL}
      ${sunShadowVertexGLSL}
      uniform float uLayers;
      attribute vec2 aPlanting;
      varying vec2 turfXY;
      varying float shell, compression, haloShade, face, sightUp;
      varying vec3 turfAmbient, turfSun, turfLamp, shadowPoint;
      void main() {
        // Sample the pile inside [0,1) so the top layer still catches the tallest fibers.
        shell = instanceMatrix[3].z / uLayers;
        float rise = (.00065+.02435*shell)*aPlanting.x;
        float gust = gustAt(position.xy,0.);
        vec3 p = position + normalize(normal)*rise;
        p.xy += windHeading*rise*shell*(.25*breezeAt(position.xy,0.) + .57*gust);
        turfXY = position.xy;
        compression = aPlanting.x;
        haloShade = aPlanting.y;
        face = sign(position.z);
        vec3 up = normalize(mat3(modelMatrix)*normal);
        vec3 world = (modelMatrix*vec4(p,1.)).xyz;
        vec3 eye = normalize(cameraPosition-world);
        sightUp = abs(dot(up,eye));
        float diffuse = max(0.,dot(up,uSunDirection));
        turfAmbient = meadowAmbient(up);
        turfSun = warmSun*(1.49*diffuse+.16*gust*shell)*(1.-.86*uNight);
        turfLamp = warmLamp(p)*.28;
        shadowPoint = sunShadowPoint(world,up);
        gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `
      ${contactGLSL}
      ${sunShadowFragmentGLSL}
      ${valueNoiseGLSL}
      uniform vec3 moss, tips;
      varying vec2 turfXY;
      varying float shell, compression, haloShade, face, sightUp;
      varying vec3 turfAmbient, turfSun, turfLamp, shadowPoint;
      void main() {
        vec2 warp = vec2(sin(turfXY.y*31.+turfXY.x*13.),cos(turfXY.x*26.-turfXY.y*16.))*.36;
        vec2 grid = vec2(turfXY.x*106.+turfXY.y*13.,turfXY.y*112.)+warp;
        vec2 footprint = fwidth(grid);
        float aa = max(.01,.5*max(footprint.x,footprint.y));
        if (compression < .0001) discard;
        float alpha = 1.;
        if (shell > 0.) {
          vec2 tile = floor(grid);
          float seed = noiseHash(tile), seed2 = noiseHash(tile+37.4);
          float bladeH = mix(.5,1.,seed)*mix(.55,1.,vnoise(turfXY*6.));
          if (shell > bladeH) discard;
          float radius = mix(.28,.50,seed2)*mix(.15,1.,1.-shell/bladeH);
          vec2 cell = fract(grid)-.5+.28*(vec2(seed,seed2)-.5);
          float distanceToFiber = length(cell*vec2(1.12,.83));
          alpha = 1.-smoothstep(radius-aa,radius+aa,distanceToFiber);
          if (alpha < .002) discard;
        }
        float grazing = smoothstep(.16,.61,sightUp);
        float colorVariation = .92 + .045*sin(turfXY.x*12.+turfXY.y*10.) + .036*sin(turfXY.y*27.-turfXY.x*7.);
        vec3 ink = mix(moss,tips,shell*mix(.20,.52,grazing));
        ink *= (1.-.35*haloShade)*colorVariation*(1.-contactShade(turfXY,face));
        float sunlight = sunVisibility(shadowPoint,vec2(0.));
        gl_FragColor = vec4(ink*(turfAmbient+turfSun*mix(.12,1.,sunlight))+turfLamp*.68,alpha);
        ${outputGLSL}
      }`,
  });
  const matrix = new T.Matrix4();
  const shells = land.map((surface) => {
    const side = surface.userData.side;
    const geometry = surface.geometry;
    const coords = geometry.attributes.position;
    const planting = new Float32Array(coords.count * 2);
    for (let i = 0; i < coords.count; i++) {
      const x = coords.getX(i), y = coords.getY(i), z = coords.getZ(i);
      planting[i * 2] = plantingFactor(x, y, side, halo);
      if (side === 1) {
        planting[i * 2 + 1] = halo.at(x, y);
        if (lakeRadius(x, y) < 1.12) planting[i * 2] *= smooth(WATER, WATER + 0.017, z);
      }
    }
    geometry.setAttribute('aPlanting', new T.BufferAttribute(planting, 2));
    const shell = new T.InstancedMesh(geometry, material, profile.closeShellLayers);
    for (let i = 0; i < profile.closeShellLayers; i++) shell.setMatrixAt(i, matrix.makeTranslation(0, 0, i));
    // These matrices carry the shell indices. The physical offset stays just above land.
    geometry.computeBoundingSphere();
    shell.boundingSphere = geometry.boundingSphere.clone();
    shell.boundingSphere.radius += 0.035;
    shell.userData.side = side;
    shell.renderOrder = 2;
    root.add(shell);
    return shell;
  });
  return {
    shells,
    setLayers(count) {
      layers.value = count;
      for (const shell of shells) shell.count = count;
    },
  };
}
