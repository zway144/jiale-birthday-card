import * as T from 'three';
import { W, H, LAKE, TABLE, generator, lakeBoundary, lakeRadius, sampleTerrainHeight, smooth } from './terrain.js';
import { CANDLE_OUT_AT, CANDLE_WICKS } from './cakeTable.js';

export const RELIGHT_TIME = 8.65;
const TAU = Math.PI * 2;
const FLIGHT_END = 9;
const SAMPLES = 44;
const streams = [
  [[0, 0, 0], [-0.20, 0.12, 0.28], [-0.51, 0.40, 0.69], [-0.85, 1, 1]],
  [[0, 0, 0], [0.15, 0.15, 0.24], [0.04, 0.53, 0.67], [-0.13, 1, 1]],
  [[0, 0, 0], [-0.10, 0.12, 0.30], [0.31, 0.48, 0.64], [0.52, 1, 1]],
  [[0, 0, 0], [0.25, 0.10, 0.23], [0.46, 0.39, 0.61], [0.95, 1, 1]],
].map((points) => new T.CatmullRomCurve3(points.map(([x, y, z]) => new T.Vector3(x, y, z))));

function makeField(parent, count, vertexShader, fragmentShader, additive = false) {
  const geometry = new T.BufferGeometry();
  const position = new T.Float32BufferAttribute(new Float32Array(count * 3), 3).setUsage(T.DynamicDrawUsage);
  const alpha = new T.Float32BufferAttribute(new Float32Array(count), 1).setUsage(T.DynamicDrawUsage);
  const size = new T.Float32BufferAttribute(new Float32Array(count), 1);
  geometry.setAttribute('position', position);
  geometry.setAttribute('aAlpha', alpha);
  geometry.setAttribute('aSize', size);
  const uniforms = { uPixelScale: { value: 1 }, uTime: { value: 0 }, uNight: { value: 0 } };
  const points = new T.Points(geometry, new T.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    toneMapped: false,
    depthWrite: false,
    blending: additive ? T.AdditiveBlending : T.NormalBlending,
  }));
  points.visible = false;
  points.frustumCulled = false;
  points.renderOrder = additive ? 12 : 11;
  parent.add(points);
  return { points, position, alpha, size, uniforms };
}

const projection = `
  vec4 eye = modelViewMatrix * vec4(position, 1.);
  float pixels = aSize * uPixelScale / max(.035, -eye.z);
  gl_PointSize = clamp(pixels, 1., 125.);
  gl_Position = projectionMatrix * eye;
`;

// Each component is independent of its own spatial axis. The two scales give a
// divergence-free, slowly evolving flow with smaller eddies riding on it.
function curlField(x, y, z, time, out) {
  const a = 0.81 * time, b = 1.54 * time;
  return out.set(
    0.57 * Math.sin(4.1 * y - 3.2 * z + a) + 0.25 * Math.sin(9.4 * y + 7.2 * z - b),
    0.51 * Math.sin(3.3 * z + 2.8 * x - a) + 0.24 * Math.sin(8.1 * z - 9.7 * x + b),
    0.24 * Math.sin(3.9 * x - 3.4 * y + a) + 0.13 * Math.sin(7.2 * x + 8.2 * y - b),
  );
}

function flightPath(fly) {
  const path = new Float32Array((SAMPLES + 1) * 3);
  const guide = new T.Vector3(), curl = new T.Vector3(), wander = new T.Vector3();
  const dt = (fly.finish - fly.delay) / SAMPLES;
  let x = fly.x, y = fly.y, z = fly.ground + 0.036;
  for (let i = 0; i <= SAMPLES; i++) {
    const clock = fly.delay + i * dt;
    const raw = i / SAMPLES;
    const pause = smooth(fly.pause - 0.13, fly.pause + 0.01, raw) * (1 - smooth(fly.pause + 0.02, fly.pause + 0.24, raw));
    const t = T.MathUtils.clamp(raw - 0.083 * pause
      + 0.14 * raw * (1 - raw) * Math.sin(TAU * raw * 1.25 + fly.phase), 0, 1);
    fly.current.getPoint(t, guide);
    curlField(x, y, z, clock, curl);
    wander.multiplyScalar(1 - 1.05 * dt).addScaledVector(curl, dt * fly.turbulence);
    x = fly.x + guide.x * fly.spread + fly.crosswind * t + wander.x;
    y = fly.y + guide.y * fly.travel + wander.y;
    z = fly.ground + 0.036 + guide.z * fly.height + wander.z;
    if (t < 0.34 && Math.abs(x) < W / 2 && Math.abs(y) < H / 2) {
      z = Math.max(z, sampleTerrainHeight(x, y, 1) + 0.024);
    }
    path.set([x, y, z], i * 3);
  }
  return path;
}

export function createFireflies(card, profile) {
  const { fireflies: count, lingering } = profile;
  const field = makeField(card, count, `
    attribute float aSize, aAlpha, aPhase, aSoftness, aRate;
    attribute vec3 aMotion;
    uniform float uPixelScale, uTime;
    varying float alpha, soft, trail;
    varying vec2 streak;
    void main() {
      float beat = fract(aPhase + uTime*aRate);
      float pulse = smoothstep(.045,.35,beat)*(1.-smoothstep(.46,.86,beat));
      float quiver = 0.94 + .06*sin(31.*beat + 42.*aPhase);
      alpha = aAlpha * pulse * quiver;
      soft = aSoftness;
      vec2 projected = (modelViewMatrix * vec4(aMotion,0.)).xy;
      trail = smoothstep(.012,.12,length(projected))*(1.-soft);
      streak = normalize(projected+vec2(.0001,0.));
      ${projection}
    }`, `
    uniform vec3 uCore, uGold, uAmber;
    varying float alpha, soft, trail;
    varying vec2 streak;
    void main() {
      vec2 p = gl_PointCoord*2.-1.;
      float r2 = dot(p,p);
      if (alpha < .002 || r2 > 1.) discard;
      float heart = exp(-r2*mix(51.,17.,soft));
      float glimmer = exp(-r2*mix(17.,6.,soft));
      float halo = exp(-r2*mix(5.1,2.9,soft));
      vec2 tail = p + streak*.34;
      float trace = exp(-dot(tail,tail)*18.) * trail;
      float edge = 1.-smoothstep(.56,1.,r2);
      vec3 color = mix(uAmber,uGold,glimmer);
      color = mix(color,uCore,heart*.62);
      gl_FragColor = vec4(color,alpha*edge*(heart*.60 + glimmer*.36 + halo*.27 + trace*.19));
      #include <colorspace_fragment>
    }`, true);
  field.points.name = 'Warm gold fireflies';
  Object.assign(field.uniforms, {
    uCore: { value: new T.Color('#ffd788') },
    uGold: { value: new T.Color('#ffb33d') },
    uAmber: { value: new T.Color('#ff7e1b') },
  });

  const random = generator(4297);
  const range = (a, b) => a + random() * (b - a);
  const nearCount = Math.round(count * 0.20);
  const farStart = nearCount + Math.round(count * 0.45);
  const phases = [], rates = [], focus = [];
  const motion = new T.Float32BufferAttribute(new Float32Array(count * 3), 3).setUsage(T.DynamicDrawUsage);
  const flies = Array.from({ length: count }, (_, i) => {
    const stays = i < lingering;
    const near = i >= lingering && i < lingering + nearCount;
    const far = i >= farStart;
    const packet = Math.floor(i / 4);
    const theta = range(0, TAU);
    const r = range(0.24, 0.68);
    let x = near ? TABLE.x + r * Math.cos(theta) : range(-W / 2 + 0.10, W / 2 - 0.10);
    let y = near ? TABLE.y - 0.19 + r * Math.sin(theta) : far ? range(0.31, 0.84) : range(-0.52, 0.76);
    if (lakeRadius(x, y) < 1.06) {
      [x, y] = lakeBoundary(Math.atan2((y - LAKE.y) / LAKE.ry, (x - LAKE.x) / LAKE.rx), range(1.04, 1.16));
    }
    if (Math.hypot(x - TABLE.x, y - TABLE.y) < 0.221) {
      x = TABLE.x + 0.228 * Math.cos(theta);
      y = TABLE.y + 0.228 * Math.sin(theta);
    }
    const phase = range(0, TAU);
    phases.push(phase / TAU);
    rates.push(range(0.38, 0.91));
    focus.push(near ? range(0.71, 1) : far ? range(0, 0.12) : range(0.14, 0.38));
    field.size.setX(i, near ? range(0.058, 0.124) : far ? range(0.031, 0.055) : range(0.035, 0.073));
    const wake = 0.88 + 1.48 * (0.5 + 0.5 * Math.sin(packet * 2.399963)) + range(0.015, 0.70);
    const direction = T.MathUtils.clamp(Math.floor((x / W + 0.5) * streams.length), 0, streams.length - 1);
    const group = random() < 0.77 ? direction : packet % streams.length;
    const fly = {
      x, y, ground: sampleTerrainHeight(x, y, 1),
      stays, wake, phase,
      delay: wake + range(0.28, 0.92),
      finish: stays ? range(6.25, 8.4) : range(6.5, FLIGHT_END),
      pause: range(0.23, 0.67),
      current: streams[group],
      turbulence: range(0.17, near ? 0.63 : 0.46),
      crosswind: range(-0.33, 0.31),
      spread: range(0.41, 1.06),
      height: stays ? range(0.32, 0.91) : far ? range(2.05, 3.67) : near ? range(0.86, 1.69) : range(1.26, 2.50),
      travel: stays ? range(0.23, 0.91) : far ? range(1.8, 4.45) : near ? range(0.11, 0.85) : range(0.90, 2.4),
    };
    return { ...fly, path: flightPath(fly) };
  });
  const geometry = field.points.geometry;
  geometry.setAttribute('aPhase', new T.Float32BufferAttribute(phases, 1));
  geometry.setAttribute('aRate', new T.Float32BufferAttribute(rates, 1));
  geometry.setAttribute('aSoftness', new T.Float32BufferAttribute(focus, 1));
  geometry.setAttribute('aMotion', motion);

  return {
    object: field.points,
    pointScale(pixels) {
      field.uniforms.uPixelScale.value = pixels;
    },
    update(elapsed, weight = 1) {
      field.points.visible = elapsed >= 0.9 && weight > 0.003;
      if (!field.points.visible) return;
      field.uniforms.uTime.value = elapsed;
      const active = elapsed >= FLIGHT_END ? lingering : count;
      geometry.setDrawRange(0, active);
      for (let i = 0; i < active; i++) {
        const fly = flies[i];
        if (elapsed <= fly.wake || (!fly.stays && elapsed >= fly.finish)) {
          field.alpha.setX(i, 0);
          continue;
        }
        const hum = smooth(fly.wake, fly.delay + 0.23, elapsed);
        const t = T.MathUtils.clamp((elapsed - fly.delay) / (fly.finish - fly.delay), 0, 1);
        const index = Math.min(SAMPLES - 1, Math.floor(t * SAMPLES));
        const fraction = t * SAMPLES - index;
        const a = index * 3, b = a + 3;
        const dx = fly.path[b] - fly.path[a];
        const dy = fly.path[b + 1] - fly.path[a + 1];
        const dz = fly.path[b + 2] - fly.path[a + 2];
        const rest = Math.max(0, elapsed - fly.finish);
        const hover = smooth(0, 1.7, rest);
        const scout = (1 - smooth(fly.delay, fly.delay + 0.7, elapsed)) * hum;
        const wing = Math.sin(elapsed * 8.8 + fly.phase) * 0.005 + Math.sin(elapsed * 3.7 - fly.phase) * 0.007;
        const x = fly.path[a] + dx * fraction + 0.052 * Math.sin(elapsed * 3.25 + fly.phase) * scout
          + hover * (Math.sin(rest * 0.92 + fly.phase) * 0.082 + Math.sin(rest * 1.39 - fly.phase) * 0.034);
        const y = fly.path[a + 1] + dy * fraction + 0.038 * Math.cos(elapsed * 2.33 + fly.phase) * scout
          + hover * Math.sin(rest * 0.77 - fly.phase * 1.42) * 0.067;
        const z = fly.path[a + 2] + dz * fraction + wing * hum
          + hover * Math.sin(rest * 1.51 + fly.phase) * 0.041;
        const fade = fly.stays ? 1 - 0.43 * smooth(0.63, 1, t) : 1 - smooth(0.57, 1, t);
        field.position.setXYZ(i, x, y, z);
        motion.setXYZ(i, dx, dy, dz);
        field.alpha.setX(i, hum * fade * weight);
      }
      field.position.needsUpdate = field.alpha.needsUpdate = motion.needsUpdate = true;
    },
  };
}

export function createSmoke(table) {
  const perWick = 11, random = generator(325);
  const wisps = CANDLE_WICKS.flatMap((wick) => Array.from({ length: perWick }, (_, i) => ({
    wick,
    birth: CANDLE_OUT_AT + wick.delay + i * 0.043,
    life: 1.03 + random() * 0.46,
    phase: random() * TAU,
  })));
  const field = makeField(table, wisps.length, `
    attribute float aSize, aAlpha, aPhase;
    uniform float uPixelScale, uTime;
    varying float alpha, phase;
    void main() {
      alpha = aAlpha;
      phase = aPhase + uTime * .86;
      ${projection}
    }`, `
    uniform float uNight;
    varying float alpha, phase;
    void main() {
      vec2 p = gl_PointCoord*2.-1.;
      float a = atan(p.y,p.x);
      float r = length(p);
      float tendrils = .72 + .10*sin(5.*a + r*7. + phase) + .11*sin(3.*a-phase);
      float f = exp(-3.7 * pow(r/tendrils,1.6))*(1.-smoothstep(.58,1.,r));
      vec3 slate = mix(vec3(.31,.44,.50), vec3(.35,.46,.57), uNight);
      gl_FragColor = vec4(slate, f*alpha);
      #include <colorspace_fragment>
    }`);
  field.points.name = 'Three wick smoke plumes';
  field.size.setUsage(T.DynamicDrawUsage);
  field.points.geometry.setAttribute('aPhase', new T.Float32BufferAttribute(wisps.map((p) => p.phase), 1));
  return {
    object: field.points,
    pointScale(pixels) {
      field.uniforms.uPixelScale.value = pixels;
    },
    update(elapsed, night = 0, weight = 1) {
      field.points.visible = elapsed >= CANDLE_OUT_AT && elapsed <= 2.83 && weight > 0.003;
      if (!field.points.visible) return;
      field.uniforms.uTime.value = elapsed;
      field.uniforms.uNight.value = night;
      wisps.forEach(({ birth, life, phase, wick }, i) => {
        const t = T.MathUtils.clamp((elapsed - birth) / life, 0, 1);
        const spiral = 8.9 * t + phase * 0.27;
        field.position.setXYZ(
          i,
          wick.x + 0.12 * t ** 1.16 + Math.sin(spiral) * 0.037 * t,
          wick.y + 0.027 * t + Math.cos(spiral) * 0.029 * t,
          wick.z + 0.005 + 0.30 * t,
        );
        field.alpha.setX(i, 0.46 * smooth(0, 0.13, t) * (1 - smooth(0.38, 1, t)) * weight);
        field.size.setX(i, 0.026 + 0.111 * t);
      });
      field.position.needsUpdate = field.alpha.needsUpdate = field.size.needsUpdate = true;
    },
  };
}
