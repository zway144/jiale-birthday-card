import * as T from 'three';
import { W, H, TABLE, LAKE, LETTER_SITE, WATER, sampleTerrainHeight, smooth, tableRadius } from './terrain.js';

const X_LIMIT = 1.62;
const Y_LIMIT = 0.92;
const MIN_HOVER = 0.24;
const MAX_HOVER = 1.35;
const TOUR_SECONDS = 40;
export const RIM_HEIGHT = 0.72;
export const FACE_FLIGHT_SECONDS = 3;
const TABLE_CLEARANCE = sampleTerrainHeight(TABLE.x, TABLE.y, 1) + 0.56;
const { clamp, damp, lerp, degToRad } = T.MathUtils;

function surfaceHeight(x, y, side) {
  const height = side * sampleTerrainHeight(x, y, side);
  return side === 1 ? Math.max(height, WATER) : height;
}

function cameraFloor(x, y, side) {
  const ground = surfaceHeight(x, y, side) + MIN_HOVER;
  if (side !== 1) return ground;
  const overTable = 1 - smooth(0.28, 0.52, tableRadius(x, y));
  return lerp(ground, Math.max(ground, TABLE_CLEARANCE), overTable);
}

export function roamVisibleSide(position) {
  const outside = Math.abs(position.x) > W / 2 || Math.abs(position.y) > H / 2;
  // Keep both banks of vegetation at the paper edge during the turn.
  return outside && Math.abs(position.z) < RIM_HEIGHT ? 0 : position.z >= 0 ? 1 : -1;
}

function liftAboveIsland(position, side, weight = 1) {
  const { x, y, z } = position;
  const rimDistance = Math.max(Math.abs(x) - W / 2, Math.abs(y) - H / 2);
  const influence = 1 - smooth(0, 0.28, rimDistance);
  if (influence === 0) return;
  const gap = cameraFloor(x, y, side) - side * z;
  const shoulder = 0.11;
  const blend = clamp(gap + shoulder, 0, 2 * shoulder);
  const lift = blend * blend / (4 * shoulder) + Math.max(0, gap - shoulder);
  position.z += side * influence * weight * lift;
}

const makeFrame = () => ({ position: new T.Vector3(), orientation: new T.Quaternion(), fov: 55, side: 1 });
function copyFrame(target, source) {
  target.position.copy(source.position);
  target.orientation.copy(source.orientation);
  target.fov = source.fov;
  target.side = source.side;
}

function stop([x, y, height], [lookX, lookY, lift], side = 1) {
  return {
    eye: new T.Vector3(x, y, side * (surfaceHeight(x, y, side) + height)),
    look: new T.Vector3(lookX, lookY, side * (surfaceHeight(lookX, lookY, side) + lift)),
  };
}
function edge(eye, look) {
  return { eye: new T.Vector3(...eye), look: new T.Vector3(...look) };
}

const cakeStop = stop([-0.26, -0.54, 0.47], [TABLE.x, TABLE.y, 0.32]);
const letterStop = stop([0.22, -0.41, 0.49], [LETTER_SITE.x, LETTER_SITE.y, 0.069], -1);
const stops = [
  // Front meadow, western pines, cake, then water.
  stop([-1.48, -0.79, 0.72], [-0.89, -0.42, 0.028]),
  stop([-1.26, -0.06, 0.69], [-1.08, 0.49, 0.18]),
  stop([-0.26, -0.63, 0.65], [TABLE.x, TABLE.y, 0.30]),
  stop([0.66, -0.68, 0.64], [LAKE.x + 0.08, LAKE.y + 0.03, 0.013]),
  stop([1.48, -0.63, 0.76], [1.09, -0.09, 0.024]),
  edge([2.15, -0.44, 0.79], [1.17, -0.23, 0.15]),
  edge([2.50, -0.27, 0], [1.02, -0.27, 0.012]),
  edge([2.17, -0.21, -0.79], [1.14, -0.39, -0.16]),
  // Back flower path, wreath, letter, and the western end of the path.
  stop([1.49, -0.31, 0.69], [0.91, -0.49, 0.043], -1),
  stop([1.23, -0.84, 0.65], [0.83, -0.57, 0.057], -1),
  stop([0.22, -0.55, 0.60], [LETTER_SITE.x, LETTER_SITE.y, 0.069], -1),
  stop([-0.92, -0.23, 0.71], [-1.10, 0.35, 0.057], -1),
  edge([-2.14, -0.25, -0.82], [-1.28, 0.05, -0.15]),
  edge([-2.50, -0.45, 0], [-1.13, -0.22, 0.02]),
  edge([-2.17, -0.66, 0.79], [-1.13, -0.37, 0.15]),
];
const rail = new T.CatmullRomCurve3(stops.map(({ eye }) => eye), true);
const samplesPerLeg = 48;
rail.arcLengthDivisions = stops.length * samplesPerLeg;
const sights = new T.CatmullRomCurve3(stops.map(({ look }) => look), true);
const distances = rail.getLengths();
const alongRail = (stopIndex) => distances[stopIndex * samplesPerLeg] / distances.at(-1);
const eastRollStart = alongRail(4), eastRollEnd = alongRail(8);
const westRollStart = alongRail(11);

export function createIslandFlight(from, to) {
  const start = makeFrame(), finish = makeFrame(), view = makeFrame();
  copyFrame(start, from);
  copyFrame(finish, to);
  const side = start.side;
  const crossing = side !== finish.side;
  const rim = start.position.x + finish.position.x < 0 ? -1 : 1;
  const rimX = rim * (W / 2 + 0.66);
  const rimY = clamp(lerp(start.position.y, finish.position.y, 0.5), -0.52, 0.52);
  const curve = crossing ? new T.CatmullRomCurve3([
    start.position,
    new T.Vector3(lerp(clamp(start.position.x, -W / 2, W / 2), rimX, 0.58), rimY, side * 1.03),
    new T.Vector3(rimX, rimY, side * 0.79),
    new T.Vector3(rimX + rim * 0.19, rimY, 0),
    new T.Vector3(rimX, rimY, -side * 0.79),
    new T.Vector3(lerp(clamp(finish.position.x, -W / 2, W / 2), rimX, 0.58), rimY, -side * 1.03),
    finish.position,
  ]) : null;
  let turnAt = 0.5;
  if (curve) {
    curve.arcLengthDivisions = 360;
    const lengths = curve.getLengths();
    turnAt = lengths[180] / lengths[360];
  }
  const matrix = new T.Matrix4(), focus = new T.Vector3(), vertical = new T.Vector3();
  const edgeOrientation = new T.Quaternion();
  return (t) => {
    view.fov = lerp(start.fov, finish.fov, t);
    if (!curve) {
      view.position.lerpVectors(start.position, finish.position, t);
      view.orientation.slerpQuaternions(start.orientation, finish.orientation, t);
      view.side = side;
    } else {
      const u = curve.getUtoTmapping(t);
      curve.getPoint(u, view.position);
      view.side = u < 0.5 ? side : -side;
      // Roll across the distance travelled, so the tightest point of the rim
      // turn does not concentrate most of the rotation into a few frames.
      const roll = Math.PI * smooth(Math.max(0, turnAt - 0.39), Math.min(1, turnAt + 0.39), t);
      vertical.set(0, rim * side * Math.sin(roll), side * Math.cos(roll));
      focus.set(rim * 0.38, rimY + 0.38, 0.14 * vertical.z);
      matrix.lookAt(view.position, focus, vertical);
      edgeOrientation.setFromRotationMatrix(matrix);
      view.orientation.slerpQuaternions(start.orientation, edgeOrientation, smooth(0, turnAt * 0.69, t));
      view.orientation.slerp(finish.orientation, smooth(0.30 + 0.70 * turnAt, 1, t));
    }
    if (t > 0 && t < 1) {
      const weight = smooth(0, 0.12, Math.min(t, 1 - t));
      liftAboveIsland(view.position, view.side, weight);
    }
    return view;
  };
}

export function createRoamController() {
  const frame = makeFrame();
  const cruiseTarget = makeFrame();
  const eyeTarget = new T.Vector3(), vertical = new T.Vector3(), forward = new T.Vector3();
  const matrix = new T.Matrix4();
  const center = new T.Vector2(), destination = new T.Vector2();
  let fov = 55, phase = 0, cruising = true, flight;
  let side, ground, hover, wantedHover, yaw, wantedYaw, pitch, wantedPitch;

  function aim(view, focus, up) {
    matrix.lookAt(view.position, focus, up);
    view.orientation.setFromRotationMatrix(matrix);
    view.fov = fov;
  }
  function tourView(at, view) {
    const t = rail.getUtoTmapping(at);
    rail.getPoint(t, view.position);
    sights.getPoint(t, eyeTarget);
    // Each half-roll spans an entire rim crossing in arc length.
    const roll = Math.PI * (smooth(eastRollStart, eastRollEnd, at) + smooth(westRollStart, 1, at));
    vertical.set(0, Math.sin(roll), Math.cos(roll));
    view.side = view.position.z >= 0 ? 1 : -1;
    aim(view, eyeTarget, vertical);
  }
  function scenicView(site) {
    const view = makeFrame();
    view.position.copy(site.eye);
    view.side = Math.sign(site.eye.z);
    aim(view, site.look, vertical.set(0, 0, view.side));
    return view;
  }
  function beginFlight(to, duration) {
    flight = { sample: createIslandFlight(frame, to), duration, elapsed: 0 };
  }
  function setManual(view) {
    side = view.side;
    center.set(clamp(view.position.x, -X_LIMIT, X_LIMIT), clamp(view.position.y, -Y_LIMIT, Y_LIMIT));
    destination.copy(center);
    ground = surfaceHeight(center.x, center.y, side);
    hover = wantedHover = clamp(side * view.position.z - ground, MIN_HOVER, MAX_HOVER);
    forward.set(0, 0, -1).applyQuaternion(view.orientation);
    yaw = wantedYaw = Math.atan2(forward.y, forward.x);
    pitch = wantedPitch = clamp(Math.asin(clamp(side * forward.z, -1, 1)), degToRad(-86), degToRad(78));
  }
  function walkView(view) {
    const { x, y } = center;
    const elevation = Math.min(ground + hover, surfaceHeight(x, y, side) + MAX_HOVER);
    view.position.set(x, y, side * elevation);
    liftAboveIsland(view.position, side);
    view.side = side;
    const level = Math.cos(pitch);
    eyeTarget.set(x + level * Math.cos(yaw), y + level * Math.sin(yaw), view.position.z + side * Math.sin(pitch));
    aim(view, eyeTarget, vertical.set(0, 0, side));
  }
  function pause() {
    if (!cruising) return;
    cruising = false;
    flight = undefined;
    setManual(frame);
    if (Math.hypot(center.x - frame.position.x, center.y - frame.position.y) > 0.001 ||
        Math.abs(frame.position.z) < cameraFloor(center.x, center.y, side)) {
      const landing = makeFrame();
      walkView(landing);
      beginFlight(landing, 0.88);
    }
  }
  function resume() {
    let best = Infinity;
    const candidate = makeFrame();
    for (let i = 0; i < 220; i++) {
      const at = i / 220;
      tourView(at, candidate);
      if (candidate.side !== frame.side || Math.abs(candidate.position.x) > X_LIMIT || Math.abs(candidate.position.y) > Y_LIMIT) continue;
      const cost = candidate.position.distanceToSquared(frame.position) + 0.045 * candidate.orientation.angleTo(frame.orientation);
      if (cost < best) {
        best = cost;
        phase = at;
      }
    }
    tourView(phase, candidate);
    cruising = true;
    beginFlight(candidate, 1.05);
  }
  function move(right, advance) {
    const c = Math.cos(wantedYaw), s = Math.sin(wantedYaw);
    destination.x = clamp(destination.x + side * s * right + c * advance, -X_LIMIT, X_LIMIT);
    destination.y = clamp(destination.y - side * c * right + s * advance, -Y_LIMIT, Y_LIMIT);
  }
  return {
    frame,
    get cruising() { return cruising; },
    get inFlight() { return Boolean(flight); },
    resize(portrait) { fov = portrait ? 63 : 55; },
    reset() {
      phase = 0;
      flight = undefined;
      cruising = true;
      tourView(phase, frame);
    },
    toggleCruise() {
      if (cruising) pause();
      else resume();
    },
    goOtherFace() {
      if (flight) return;
      const landing = scenicView(frame.side === 1 ? letterStop : cakeStop);
      cruising = false;
      setManual(landing);
      beginFlight(landing, FACE_FLIGHT_SECONDS);
    },
    pan(dx, dy, screenHeight) {
      pause();
      const units = 3.6 * Math.tan(degToRad(fov / 2)) * hover / Math.max(screenHeight, 320);
      move(dx * units, -dy * units);
    },
    turn(dx, dy) {
      pause();
      wantedYaw -= side * dx * 0.0065;
      wantedPitch = clamp(wantedPitch - dy * 0.0054, degToRad(-86), degToRad(78));
    },
    zoom(delta) {
      pause();
      wantedHover = clamp(wantedHover * Math.exp(delta), MIN_HOVER, MAX_HOVER);
    },
    update(dt, { right, advance, turn }) {
      if (right || advance || turn) pause();
      if (flight) {
        flight.elapsed += dt;
        copyFrame(frame, flight.sample(smooth(0, flight.duration, flight.elapsed)));
        if (flight.elapsed >= flight.duration) flight = undefined;
        return;
      }
      if (cruising) {
        phase = (phase + dt / TOUR_SECONDS) % 1;
        tourView(phase, cruiseTarget);
        frame.position.lerp(cruiseTarget.position, damp(0, 1, 13, dt));
        frame.orientation.slerp(cruiseTarget.orientation, damp(0, 1, 14, dt));
        frame.fov = cruiseTarget.fov;
        frame.side = frame.position.z >= 0 ? 1 : -1;
        return;
      }
      const speed = (0.66 + 0.34 * hover) * dt / Math.max(1, Math.hypot(right, advance));
      move(right * speed, advance * speed);
      wantedYaw -= side * turn * 1.35 * dt;
      center.lerp(destination, 1 - Math.exp(-10 * dt));
      hover = damp(hover, wantedHover, 9, dt);
      yaw = damp(yaw, wantedYaw, 12, dt);
      pitch = damp(pitch, wantedPitch, 12, dt);
      ground = damp(ground, surfaceHeight(center.x, center.y, side), 15, dt);
      walkView(frame);
    },
  };
}
