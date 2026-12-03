import * as THREE from 'three';
import { CARD_CONFIG } from './src/config.js';
import { createTerrain, smooth, generator, TABLE } from './src/terrain.js';
import { createNameField, makeGarden, envelopeSpot } from './src/foliage.js';
import { makeGrass, makeTurf } from './src/turf.js';
import { createPond } from './src/pond.js';
import { createCakeTable, createEnvelope, WICK_HEIGHT } from './src/cakeTable.js';
import { createFireflies, createSmoke, RELIGHT_TIME } from './src/fireflies.js';
import { createCameraRig, FRONT_POSE, BACK_POSE, ROAM_POSE } from './src/cameraRig.js';
import { createIslandFlight, FACE_FLIGHT_SECONDS, RIM_HEIGHT, roamVisibleSide } from './src/roamRig.js';
import { bakeContactShadows } from './src/contactShadows.js';

const State = Object.freeze({
  OVERVIEW: 'overview',
  ROAM_ENTERING: 'roam entering',
  ROAMING: 'roaming',
  CLOSEUP_FLYING: 'close-up flying',
  CLOSEUP_AT_CAKE: 'at cake',
  RETURNING: 'returning',
  WISH_CINEMATIC: 'wish cinematic',
  NIGHT_GARDEN: 'night garden',
  RELIGHTING: 'relighting',
});
const SHOT_TIME = 1.6,
  TURN_TIME = 1.3,
  RETURN_TIME = 1.55,
  ROAM_TIME = 1.4;
const DAY_KEY = 2.38, DAY_SKY = 1.15, DAY_FILL = 0.55;
const clamp = THREE.MathUtils.clamp;
const clock = () => performance.now() / 1000;
const $ = (id) => document.getElementById(id);
const canvas = $('stage'),
  loading = $('loading'),
  hint = $('hint'),
  wish = $('wish');
const frontButton = $('front'),
  backButton = $('back'),
  breezeButton = $('wind');
const closeButton = $('close-up'),
  blowButton = $('blow-btn'),
  letter = $('letter');
const roamButton = $('roam'),
  roamControls = $('roam-controls'),
  cruiseButton = $('roam-cruise'),
  roamFaceButton = $('roam-face');

document.title = `${CARD_CONFIG.recipient} 的 3D 生日花园`;
$('letter-title').textContent = CARD_CONFIG.letterTitle;
const letterBody = $('letter-body');
for (const text of CARD_CONFIG.letterBody.split('\n\n')) {
  const paragraph = document.createElement('p');
  for (const [i, line] of text.split('\n').entries()) {
    const phrase = document.createElement('span');
    phrase.textContent = line;
    if (i) paragraph.append('\n');
    paragraph.append(phrase);
  }
  letterBody.append(paragraph);
}
$('letter-sign').textContent = CARD_CONFIG.letterSign;
wish.textContent = `心愿随萤火飞向远方 · ${CARD_CONFIG.recipient}，生日快乐`;

let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
} catch (error) {
  loading.textContent = '这座花园需要能运行 WebGL 2 的浏览器。';
  throw error;
}
renderer.setClearColor(0, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;

const profile = matchMedia('(max-width: 600px), (pointer: coarse)').matches
  ? CARD_CONFIG.mobile
  : CARD_CONFIG.desktop;
const scene = new THREE.Scene();
const orientationGroup = new THREE.Group(),
  cardGroup = new THREE.Group();
scene.add(orientationGroup);
orientationGroup.add(cardGroup);
const camera = new THREE.PerspectiveCamera(35, 1, 0.035, 60);

const sunlight = new THREE.DirectionalLight('#ffe9a8', DAY_KEY);
sunlight.position.set(0.63, 0.57, 0.53).normalize().multiplyScalar(6.5);
sunlight.castShadow = true;
sunlight.shadow.mapSize.set(profile.shadowSize, profile.shadowSize);
Object.assign(sunlight.shadow.camera, {
  left: -2.65,
  right: 2.65,
  top: 2.65,
  bottom: -2.65,
  near: 0.1,
  far: 12,
});
sunlight.shadow.normalBias = 0.008;
sunlight.shadow.bias = -0.00014;
const skyLight = new THREE.HemisphereLight('#c4d4e1', '#8a946c', DAY_SKY);
const bounce = new THREE.DirectionalLight('#e2e6ca', DAY_FILL);
bounce.position.set(-2.8, 2.3, -4.0);
scene.add(sunlight, skyLight, bounce);
const dayKey = sunlight.color.clone(),
  duskKey = new THREE.Color('#a1b0da');
const daySky = new THREE.Color('#c4d4e1'),
  duskSky = new THREE.Color('#a9bde5');
const dayEarth = new THREE.Color('#8a946c'),
  duskEarth = new THREE.Color('#424a60'),
  duskColor = new THREE.Color('#17283f');

const wind = {
  uTime: { value: 0 },
  uGustStrength: { value: 0 },
  uGustProgress: { value: 0 },
  uNight: { value: 0 },
  uSunDirection: { value: sunlight.position.clone().normalize() },
  uFillDirection: { value: bounce.position.clone().normalize() },
  uSunShadowMap: { value: null },
  uSunShadowMatrix: { value: sunlight.shadow.matrix },
  uSunShadowTexel: { value: new THREE.Vector2() },
  uSunShadowBias: { value: new THREE.Vector2(sunlight.shadow.bias, sunlight.shadow.normalBias) },
  uSunShadowReady: { value: 0 },
  uCandleAt: { value: new THREE.Vector3(TABLE.x, TABLE.y, 0) },
  uCandleLevel: { value: 0 },
  uContactShadow: { value: null },
};
const land = createTerrain(cardGroup);
const flowerHalo = createNameField(CARD_CONFIG.recipient);
const contacts = [];
const { groves, reflectionExcluded } = makeGarden(cardGroup, profile, flowerHalo, wind, contacts);
const cake = createCakeTable(cardGroup, contacts);
wind.uContactShadow.value = bakeContactShadows(contacts);
const turf = makeTurf(cardGroup, land, profile, wind, flowerHalo);
const grass = makeGrass(cardGroup, profile, wind, flowerHalo);
wind.uCandleAt.value.z = cake.table.position.z + WICK_HEIGHT;
const envelope = createEnvelope(cardGroup, envelopeSpot);
const fireflies = createFireflies(cardGroup, profile);
const smoke = createSmoke(cake.table);
const pond = createPond(cardGroup, wind, {
  samples: profile.reflectionSamples,
  shells: turf.shells,
  excluded: [...grass, ...reflectionExcluded, envelope.base, smoke.object, fireflies.object],
});
const groundCover = [...grass, ...turf.shells];
const rig = createCameraRig(camera, cake.table, cardGroup);
const roam = rig.roam;

const pose = FRONT_POSE.clone(),
  pan = new THREE.Vector2(),
  seatedPan = new THREE.Vector2();
const breath = new THREE.Euler(),
  breathQuat = new THREE.Quaternion();
const axis = new THREE.Vector3(),
  inverse = new THREE.Quaternion(),
  step = new THREE.Quaternion();
const clicked = new THREE.Vector2(),
  ray = new THREE.Raycaster();
const facing = new THREE.Vector3(),
  envelopeCenter = new THREE.Vector3();
const random = generator(98731);
const roamPointers = new Map();
const roamKeys = new Set();
const movementKeys = new Set(['w', 'a', 's', 'd', 'q', 'e', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight']);

let state = State.OVERVIEW,
  transitionStarted = 0,
  wishStarted = -Infinity,
  turn,
  pointer,
  viewFlight,
  flightDuration = 0;
let lit = true,
  relitAt = -Infinity,
  night = 0,
  startingNight = 0,
  startFlame = 1;
let fragmentHeight = 0,
  pointScale = 0,
  previousFrame = clock(),
  breathing = 1;
const normal = new THREE.Vector3(),
  eyeFromIsland = new THREE.Vector3(),
  islandEye = new THREE.Vector3();
const currentShadowPose = new THREE.Quaternion(),
  bakedShadowPose = new THREE.Quaternion();
const islandShadowMatrix = new THREE.Matrix4(),
  shadowInverse = new THREE.Matrix4();

let gust = { start: 0, duration: 1.65, strength: 0, begin: 0 };
let nextBreeze = clock() + 8 + random() * 6;

function resize() {
  const portrait = window.innerHeight > window.innerWidth;
  orientationGroup.rotation.z = portrait ? -Math.PI / 2 : 0;
  const { clientWidth: width, clientHeight: height } = canvas;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, profile.pixelRatio));
  renderer.setSize(width, height, false);
  rig.resize(width, height);
  fragmentHeight = height * renderer.getPixelRatio();
}
window.addEventListener('resize', resize);
resize();

function triggerWind(time, strength, begin = 0) {
  gust = { start: time, duration: 1.65, strength, begin };
  nextBreeze = time + 8 + random() * 6;
}
function updateWind(time) {
  if (time >= nextBreeze) triggerWind(time, 0.58);
  const progress = clamp((time - gust.start) / gust.duration, 0, 1);
  wind.uTime.value = time;
  wind.uGustProgress.value = gust.begin + (1 - gust.begin) * progress;
  wind.uGustStrength.value = gust.strength * (1 - smooth(0.81, 1, progress));
  breezeButton.classList.toggle('active', gust.strength >= 1 && progress < 1);
}

function showBlow(visible) {
  blowButton.disabled = !visible;
  blowButton.classList.toggle('visible', visible);
}
function setCloseStyle(enabled) {
  closeButton.setAttribute('aria-pressed', String(enabled));
}
function changeAmbience(value) {
  if (night === value) return;
  night = value;
  wind.uNight.value = value;
  renderer.setClearColor(duskColor, value);
  document.body.style.setProperty('--night', value.toFixed(4));
  sunlight.color.copy(dayKey).lerp(duskKey, value);
  sunlight.intensity = THREE.MathUtils.lerp(DAY_KEY, 0.3, value);
  skyLight.color.copy(daySky).lerp(duskSky, value);
  skyLight.groundColor.copy(dayEarth).lerp(duskEarth, value);
  skyLight.intensity = THREE.MathUtils.lerp(DAY_SKY, 1.2, value);
  bounce.intensity = THREE.MathUtils.lerp(DAY_FILL, 0.38, value);
}
function canLookAround() {
  return state === State.CLOSEUP_AT_CAKE || state === State.NIGHT_GARDEN;
}
function inRoam() {
  return state === State.ROAM_ENTERING || state === State.ROAMING;
}
function updateRoamControls() {
  const enabled = inRoam();
  if (roamControls.hidden === enabled) {
    roamControls.hidden = !enabled;
    roamButton.setAttribute('aria-pressed', String(enabled));
  }
  if (!enabled) return;
  const cruise = roam.cruising ? '暂停巡航' : '自动巡航';
  const face = roam.frame.side === 1 ? '去背面漫游' : '去正面漫游';
  if (cruiseButton.textContent !== cruise) cruiseButton.textContent = cruise;
  if (roamFaceButton.textContent !== face) roamFaceButton.textContent = face;
  roamFaceButton.disabled = state !== State.ROAMING || roam.inFlight;
}
function clearMovement() {
  pointer = undefined;
  roamPointers.clear();
  roamKeys.clear();
}
function turnTo(destination, start, duration = TURN_TIME) {
  turn = { from: pose.clone(), destination, start, duration };
}
function enterRoam(time) {
  const from = rig.currentCardView();
  transitionStarted = time;
  startingNight = night;
  state = State.ROAM_ENTERING;
  clearMovement();
  roam.reset();
  viewFlight = createIslandFlight(from, roam.frame);
  flightDuration = from.side === roam.frame.side ? ROAM_TIME : FACE_FLIGHT_SECONDS;
  turnTo(ROAM_POSE, time, 1.02);
  showBlow(false);
  wish.classList.remove('visible');
  setCloseStyle(false);
  updateRoamControls();
}
function enterCake(time) {
  const from = inRoam() || viewFlight ? rig.currentCardView() : null;
  startingNight = night;
  transitionStarted = time;
  state = State.CLOSEUP_FLYING;
  pan.set(0, 0);
  clearMovement();
  viewFlight = from ? createIslandFlight(from, rig.cakeCardView(pan)) : undefined;
  flightDuration = from?.side === -1 ? FACE_FLIGHT_SECONDS : SHOT_TIME;
  showBlow(false);
  setCloseStyle(true);
  blowButton.textContent = lit ? '吹蜡烛' : '重新点亮蜡烛';
  turnTo(FRONT_POSE, time, 0.98);
  rig.capture();
  updateRoamControls();
}
function leaveGarden(destination, time) {
  showBlow(false);
  setCloseStyle(false);
  wish.classList.remove('visible');
  const inside = state !== State.OVERVIEW && state !== State.RETURNING;
  const from = inRoam() || viewFlight ? rig.currentCardView() : null;
  const to = from ? rig.overviewCardView(destination) : null;
  turnTo(destination, time + (inside ? 0.29 : 0));
  if (state !== State.OVERVIEW) {
    startingNight = night;
    transitionStarted = time;
    state = State.RETURNING;
    viewFlight = from ? createIslandFlight(from, to) : undefined;
    flightDuration = from && from.side !== to.side ? FACE_FLIGHT_SECONDS : RETURN_TIME;
    rig.capture();
  }
  clearMovement();
  updateRoamControls();
}
function blowAtCake() {
  if (blowButton.disabled) return;
  const time = clock();
  if (!lit) {
    lit = true;
    if (state === State.NIGHT_GARDEN) {
      showBlow(false);
      startingNight = night;
      transitionStarted = time;
      relitAt = time + 0.77;
      state = State.RELIGHTING;
      pan.copy(seatedPan);
      rig.capture();
    } else {
      relitAt = time;
      blowButton.textContent = '吹蜡烛';
    }
    return;
  }
  if (state !== State.CLOSEUP_AT_CAKE && state !== State.CLOSEUP_FLYING) return;
  showBlow(false);
  state = State.WISH_CINEMATIC;
  wishStarted = time;
  seatedPan.copy(pan);
  startFlame = wind.uCandleLevel.value;
  lit = false;
  rig.capture();
  triggerWind(time, 1.83, 0.31);
}

frontButton.addEventListener('click', () => leaveGarden(FRONT_POSE, clock()));
backButton.addEventListener('click', () => leaveGarden(BACK_POSE, clock()));
breezeButton.addEventListener('click', () => triggerWind(clock(), 1.44));
roamButton.addEventListener('click', () => {
  const time = clock();
  if (inRoam()) leaveGarden(roam.frame.side === 1 ? FRONT_POSE : BACK_POSE, time);
  else enterRoam(time);
});
cruiseButton.addEventListener('click', () => {
  roam.toggleCruise();
  updateRoamControls();
});
roamFaceButton.addEventListener('click', () => {
  if (state !== State.ROAMING) return;
  clearMovement();
  roam.goOtherFace();
  updateRoamControls();
});
closeButton.addEventListener('click', () => {
  const time = clock();
  if (state === State.OVERVIEW || state === State.RETURNING || inRoam()) enterCake(time);
  else leaveGarden(FRONT_POSE, time);
});
blowButton.addEventListener('click', blowAtCake);
$('dismiss').addEventListener('click', () => letter.close());
function openLetter() {
  clearMovement();
  letter.showModal();
  $('letter-scroll').scrollTop = 0;
}
letter.addEventListener('click', (e) => {
  if (e.target !== letter) return;
  const bounds = letter.getBoundingClientRect();
  if (
    e.clientX < bounds.left ||
    e.clientX > bounds.right ||
    e.clientY < bounds.top ||
    e.clientY > bounds.bottom
  )
    letter.close();
});

const hintStorageKey = 'jiale-garden-has-dragged';
try {
  if (localStorage.getItem(hintStorageKey)) hint.classList.add('gone');
} catch {
  // The hint can still be dismissed when browser storage is unavailable.
}
function hideHint() {
  if (hint.classList.contains('gone')) return;
  hint.classList.add('gone');
  try {
    localStorage.setItem(hintStorageKey, '1');
  } catch {
    // The current view already has the hint hidden.
  }
}
function rotateDrag(dx, dy) {
  const distance = Math.hypot(dx, dy);
  if (!distance) return;
  turn = undefined;
  inverse.copy(orientationGroup.quaternion).invert();
  axis.set(dy, dx, 0).normalize().applyQuaternion(inverse);
  step.setFromAxisAngle(axis, distance * 0.0085);
  pose.premultiply(step).normalize();
}
function panDrag(dx, dy) {
  pan.x = clamp(pan.x - 0.065 * dx, -8, 8);
  pan.y = clamp(pan.y + 0.055 * dy, -8, 8);
}
function envelopeFacingCamera() {
  facing.set(0, 0, 1).transformDirection(envelope.base.matrixWorld);
  envelope.target.getWorldPosition(envelopeCenter);
  return facing.dot(envelopeCenter.sub(camera.position).normalize()) < -0.12;
}
function pick(x, y) {
  const rect = canvas.getBoundingClientRect();
  clicked.set(((x - rect.left) / rect.width) * 2 - 1, 1 - ((y - rect.top) / rect.height) * 2);
  ray.setFromCamera(clicked, camera);
  if ((state === State.CLOSEUP_AT_CAKE || state === State.CLOSEUP_FLYING) && lit) {
    if (ray.intersectObject(cake.clickTarget, true).length) blowAtCake();
  } else if (state === State.ROAMING && roam.frame.side === 1) {
    const hit = ray.intersectObject(cake.clickTarget, true)[0];
    const obstruction = hit && ray.intersectObjects(land)[0];
    if (hit && (!obstruction || hit.distance < obstruction.distance)) enterCake(clock());
  } else if ((state === State.OVERVIEW || state === State.ROAMING) && envelopeFacingCamera()) {
    const hit = ray.intersectObject(envelope.target)[0];
    const obstruction = hit && ray.intersectObjects(land)[0];
    if (hit && (!obstruction || hit.distance < obstruction.distance)) openLetter();
  }
}
function pinchSpan() {
  if (roamPointers.size !== 2) return 0;
  const [first, second] = roamPointers.values();
  if (!first.touch || !second.touch) return 0;
  return Math.hypot(first.x - second.x, first.y - second.y);
}
function startRoamPointer(e) {
  if (state !== State.ROAMING || (e.button !== 0 && e.button !== 2)) return;
  roamPointers.set(e.pointerId, {
    x: e.clientX, y: e.clientY, originX: e.clientX, originY: e.clientY,
    turn: e.button === 2 || e.shiftKey, touch: e.pointerType === 'touch', dragging: false, combined: false,
  });
  canvas.setPointerCapture(e.pointerId);
  if (roamPointers.size > 1) {
    for (const touch of roamPointers.values()) touch.combined = true;
    if (pinchSpan() > 0) roam.zoom(0);
  }
}
function moveRoamPointer(e) {
  const drag = roamPointers.get(e.pointerId);
  if (!drag) return;
  const before = pinchSpan();
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.x = e.clientX;
  drag.y = e.clientY;
  if (roamPointers.size > 1) {
    const after = pinchSpan();
    if (before > 4 && after > 4) roam.zoom(Math.log(before / after));
    return;
  }
  const totalX = drag.x - drag.originX, totalY = drag.y - drag.originY;
  const started = drag.dragging;
  if (!started && Math.hypot(totalX, totalY) <= (drag.turn ? 2 : 6)) return;
  drag.dragging = true;
  if (drag.turn || e.shiftKey) roam.turn(started ? dx : totalX, started ? dy : totalY);
  else roam.pan(started ? dx : totalX, started ? dy : totalY, canvas.clientHeight);
}
function endRoamPointer(e) {
  const drag = roamPointers.get(e.pointerId);
  roamPointers.delete(e.pointerId);
  if (!drag) return;
  const distance = Math.hypot(e.clientX - drag.originX, e.clientY - drag.originY);
  if (!drag.turn && !drag.combined && !drag.dragging && distance <= 6) pick(e.clientX, e.clientY);
  for (const remaining of roamPointers.values()) {
    remaining.originX = remaining.x;
    remaining.originY = remaining.y;
  }
}
canvas.addEventListener('pointerdown', (e) => {
  if (inRoam()) {
    startRoamPointer(e);
    return;
  }
  if (!e.isPrimary || e.button !== 0 || state === State.WISH_CINEMATIC) return;
  pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, originX: e.clientX, originY: e.clientY, moved: 0 };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (state === State.ROAMING) {
    moveRoamPointer(e);
    return;
  }
  if (pointer?.id !== e.pointerId) return;
  pointer.moved = Math.max(pointer.moved, Math.hypot(e.clientX - pointer.originX, e.clientY - pointer.originY));
  if (pointer.moved > 2) hideHint();
  const dx = e.clientX - pointer.x,
    dy = e.clientY - pointer.y;
  if (canLookAround()) panDrag(dx, dy);
  else if (state === State.OVERVIEW) rotateDrag(dx, dy);
  pointer.x = e.clientX;
  pointer.y = e.clientY;
});
canvas.addEventListener('pointerup', (e) => {
  if (state === State.ROAMING) {
    endRoamPointer(e);
    return;
  }
  if (pointer?.id !== e.pointerId) return;
  const distance = Math.max(
    pointer.moved,
    Math.hypot(e.clientX - pointer.originX, e.clientY - pointer.originY),
  );
  pointer = undefined;
  if (distance <= 6) pick(e.clientX, e.clientY);
});
canvas.addEventListener('lostpointercapture', (e) => {
  if (pointer?.id === e.pointerId) pointer = undefined;
  roamPointers.delete(e.pointerId);
});
canvas.addEventListener('contextmenu', (e) => {
  if (inRoam()) e.preventDefault();
});
canvas.addEventListener('wheel', (e) => {
  if (state !== State.ROAMING) return;
  e.preventDefault();
  const units = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : 1;
  roam.zoom(clamp(e.deltaY * units, -310, 310) * 0.0026);
}, { passive: false });
const movementKey = (e) => e.key.length === 1 ? e.key.toLowerCase() : e.key;
window.addEventListener('keydown', (e) => {
  if (state !== State.ROAMING || letter.open || e.altKey || e.metaKey || e.ctrlKey) return;
  const key = movementKey(e);
  if (!movementKeys.has(key)) return;
  e.preventDefault();
  roamKeys.add(key);
});
window.addEventListener('keyup', (e) => roamKeys.delete(movementKey(e)));
window.addEventListener('blur', clearMovement);
canvas.addEventListener('keydown', (e) => {
  if (state === State.WISH_CINEMATIC) return;
  if (e.key === 'Enter' || e.key === ' ') {
    if (canLookAround()) blowAtCake();
    else if ((state === State.OVERVIEW || state === State.ROAMING) && envelopeFacingCamera()) openLetter();
    e.preventDefault();
    return;
  }
  const movement = { ArrowLeft: [-21, 0], ArrowRight: [21, 0], ArrowUp: [0, -21], ArrowDown: [0, 21] }[e.key];
  if (!movement || inRoam()) return;
  e.preventDefault();
  if (state === State.OVERVIEW) rotateDrag(...movement);
  else if (canLookAround()) panDrag(...movement);
  hideHint();
});

function updatePose(time, dt) {
  if (turn) {
    const t = clamp((time - turn.start) / turn.duration, 0, 1);
    pose.slerpQuaternions(turn.from, turn.destination, smooth(0, 1, t));
    if (t === 1) turn = undefined;
  }
  breathing = THREE.MathUtils.damp(breathing, inRoam() ? 0 : 1, 8, dt);
  if (breathing < 0.0001) breathing = 0;
  orientationGroup.position.y = breathing * 0.03 * Math.sin((time * Math.PI * 2) / 4.2);
  breath.set(breathing * 0.018 * Math.sin((time * Math.PI * 2) / 6.1),
    breathing * 0.024 * Math.sin((time * Math.PI * 2) / 7.3), 0);
  cardGroup.quaternion.copy(pose).multiply(breathQuat.setFromEuler(breath));
  cardGroup.updateWorldMatrix(true, false);
}
function animateCandle(time, level, draft = 0, exhale = -Infinity) {
  wind.uCandleLevel.value = cake.animate(time, level, draft, exhale);
}
function updateWish(time) {
  const elapsed = time - wishStarted;
  const lift = smooth(0.8, 3, elapsed);
  const darkness = smooth(0.5, 2.6, elapsed);
  changeAmbience(darkness);
  rig.apply(rig.skyGazeView(pan, lift, seatedPan), smooth(0, 0.36, elapsed));
  animateCandle(time, startFlame, smooth(0, 0.24, elapsed), elapsed);
  smoke.update(elapsed, darkness);
  fireflies.update(elapsed);
  wish.classList.toggle('visible', elapsed >= 2.65 && elapsed < 7.95);
  if (elapsed >= RELIGHT_TIME) {
    state = State.NIGHT_GARDEN;
    blowButton.textContent = '重新点亮蜡烛';
    showBlow(true);
  }
}

function flyTo(view, progress) {
  if (!viewFlight) {
    rig.apply(view, progress);
    return;
  }
  const current = rig.roamView(viewFlight(progress));
  if (view) {
    const settle = smooth(0.83, 1, progress);
    current.position.lerp(view.position, settle);
    current.orientation.slerp(view.orientation, settle);
    current.fov = THREE.MathUtils.lerp(current.fov, view.fov, settle);
  }
  rig.apply(current);
}
function roamDrive() {
  const pressed = (first, second) => Number(roamKeys.has(first) || roamKeys.has(second));
  return {
    right: pressed('d', 'ArrowRight') - pressed('a', 'ArrowLeft'),
    advance: pressed('w', 'ArrowUp') - pressed('s', 'ArrowDown'),
    turn: Number(roamKeys.has('e')) - Number(roamKeys.has('q')),
  };
}
function fadeFromWish(time, progress) {
  changeAmbience(startingNight * (1 - progress));
  const age = startingNight > 0 || !lit ? time - wishStarted : -1;
  fireflies.update(age, 1 - progress);
  smoke.update(age, night, 1 - progress);
}
function updateView(time, dt) {
  const elapsed = time - transitionStarted;
  const candle = lit ? smooth(0, 0.48, time - relitAt) : 0;
  switch (state) {
    case State.WISH_CINEMATIC:
      updateWish(time);
      return;
    case State.NIGHT_GARDEN:
      rig.apply(rig.skyGazeView(pan, 1, seatedPan));
      fireflies.update(time - wishStarted);
      return;
    case State.RELIGHTING: {
      const t = smooth(0, RETURN_TIME, elapsed);
      rig.apply(rig.cakeView(pan), t);
      changeAmbience(startingNight * (1 - t));
      animateCandle(time, candle);
      fireflies.update(time - wishStarted, 1 - t);
      if (elapsed >= RETURN_TIME) {
        blowButton.textContent = '吹蜡烛';
        showBlow(true);
        state = State.CLOSEUP_AT_CAKE;
      }
      return;
    }
    case State.RETURNING: {
      const duration = viewFlight ? flightDuration : RETURN_TIME;
      const t = smooth(0, duration, elapsed);
      flyTo(rig.overview, t);
      fadeFromWish(time, t);
      if (lit) animateCandle(time, candle);
      else animateCandle(time, startFlame, smooth(0, 0.24, time - wishStarted), time - wishStarted);
      if (elapsed >= duration) {
        viewFlight = undefined;
        state = State.OVERVIEW;
      }
      return;
    }
    case State.ROAM_ENTERING: {
      const t = smooth(0, flightDuration, elapsed);
      flyTo(null, t);
      fadeFromWish(time, t);
      animateCandle(time, candle);
      if (elapsed >= flightDuration) {
        viewFlight = undefined;
        state = State.ROAMING;
        updateRoamControls();
      }
      return;
    }
    case State.ROAMING:
      if (!letter.open) roam.update(dt, roamDrive());
      rig.apply(rig.roamView(roam.frame));
      updateRoamControls();
      break;
    case State.CLOSEUP_FLYING: {
      const duration = viewFlight ? flightDuration : SHOT_TIME;
      const t = smooth(0, duration, elapsed);
      flyTo(rig.cakeView(pan), t);
      changeAmbience(startingNight * (1 - t));
      if (elapsed >= 0.8 * duration && blowButton.disabled) showBlow(true);
      if (elapsed >= duration) {
        viewFlight = undefined;
        state = State.CLOSEUP_AT_CAKE;
      }
      break;
    }
    case State.CLOSEUP_AT_CAKE:
      rig.apply(rig.cakeView(pan));
      break;
    default:
      rig.apply(rig.overview);
  }
  fireflies.update(-1);
  smoke.update(-1);
  animateCandle(time, candle);
}

function render() {
  const time = clock();
  const dt = clamp(time - previousFrame, 0, 0.06);
  previousFrame = time;
  updatePose(time, dt);
  updateWind(time);
  updateView(time, dt);
  const pixels = fragmentHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  if (pointScale !== pixels) {
    pointScale = pixels;
    fireflies.pointScale(pixels);
    smoke.pointScale(pixels);
  }

  const roaming = inRoam() || Boolean(viewFlight);
  const close = !roaming && state !== State.OVERVIEW && state !== State.RETURNING &&
    camera.position.distanceTo(rig.overview.position) > 2;
  turf.setLayers(roaming ? profile.roamShellLayers : close ? profile.closeShellLayers : profile.shellLayers);
  normal.set(0, 0, 1).transformDirection(cardGroup.matrixWorld);
  eyeFromIsland.copy(camera.position).sub(orientationGroup.position).normalize();
  const facing = eyeFromIsland.dot(normal);
  const visibleRoamSide = roaming ? roamVisibleSide(cardGroup.worldToLocal(islandEye.copy(camera.position))) : 0;
  for (const object of groundCover) {
    const side = object.userData.side;
    object.visible = roaming
      ? visibleRoamSide === 0 || side === visibleRoamSide
      : facing * side > -0.26;
    const count = object.userData.fullCount;
    if (count && object.visible) {
      const density = roaming && visibleRoamSide === 0 ? smooth(-RIM_HEIGHT, RIM_HEIGHT, side * islandEye.z) : 1;
      object.geometry.instanceCount = Math.round(count * density);
    }
  }
  groves[0].visible = !roaming || visibleRoamSide >= 0;
  groves[1].visible = roaming ? visibleRoamSide <= 0 : !close || facing < 0.26;
  currentShadowPose.multiplyQuaternions(orientationGroup.quaternion, pose);
  const shadow = sunlight.shadow;
  if (shadow.map) {
    // Static plants can reuse the island-space shadow map as the island gently floats.
    shadow.matrix.copy(islandShadowMatrix).multiply(shadowInverse.copy(cardGroup.matrixWorld).invert());
  }
  const rebake = !shadow.map || 1 - Math.abs(currentShadowPose.dot(bakedShadowPose)) > 1e-12;
  renderer.shadowMap.needsUpdate = rebake;
  pond.update(renderer, scene, camera, close || roaming);
  if (!rebake) {
    renderer.render(scene, camera);
    return;
  }

  // Bake both caster groups so camera-only face changes can use the same map.
  const frontGrove = groves[0].visible, backGrove = groves[1].visible;
  groves[0].visible = groves[1].visible = true;
  try {
    renderer.render(scene, camera);
  } finally {
    groves[0].visible = frontGrove;
    groves[1].visible = backGrove;
  }
  islandShadowMatrix.copy(shadow.matrix).multiply(cardGroup.matrixWorld);
  bakedShadowPose.copy(currentShadowPose);
  if (wind.uSunShadowMap.value !== shadow.map.texture) {
    wind.uSunShadowMap.value = shadow.map.texture;
    wind.uSunShadowTexel.value.set(1 / shadow.map.width, 1 / shadow.map.height);
    wind.uSunShadowReady.value = 1;
  }
}

render();
loading.hidden = true;
renderer.setAnimationLoop(render);
