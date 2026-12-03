import * as T from 'three';
import { W, H } from './terrain.js';
import { createRoamController } from './roamRig.js';

const BASE_FOV = 35;
const OVERVIEW_FOV = 42;
const rad = T.MathUtils.degToRad;
const lerp = T.MathUtils.lerp;
export const FRONT_POSE = new T.Quaternion().setFromEuler(new T.Euler(-0.36, -0.16, 0.022));
export const BACK_POSE = FRONT_POSE.clone().multiply(
  new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI),
);
export const ROAM_POSE = new T.Quaternion();
const makeView = () => ({ position: new T.Vector3(), orientation: new T.Quaternion(), fov: BASE_FOV });

export function createCameraRig(camera, table, card) {
  const overview = makeView();
  const garden = makeView();
  const start = makeView();
  const target = new T.Vector3();
  const up = new T.Vector3();
  const rotation = new T.Matrix4();
  const roaming = makeView();
  const roam = createRoamController();
  const islandRotation = new T.Quaternion();
  const inverseIsland = new T.Matrix4();
  const futureIsland = new T.Matrix4();
  let portrait = false;

  function aim(view, focus, vertical) {
    rotation.lookAt(view.position, focus, vertical);
    view.orientation.setFromRotationMatrix(rotation);
  }

  function gardenView(pan, lift, seatedPan) {
    const lens = portrait ? 39 : BASE_FOV;
    const distance = Math.max(1.02, 0.216 / (Math.tan(rad(lens / 2)) * camera.aspect));
    const heading = rad(3 + lerp(pan.x, seatedPan.x, lift));
    const elevation = rad(28 + lerp(pan.y, seatedPan.y, lift));
    const horizontal = Math.cos(elevation) * distance + 0.06 * lift;
    const eyeX = Math.sin(heading) * horizontal;
    const eyeY = -Math.cos(heading) * horizontal;
    const eyeZ = 0.225 + Math.sin(elevation) * distance - 0.03 * lift;
    const viewHeading = rad(3 + pan.x);
    const pitch = rad(-28 - pan.y + (portrait ? 37 : 39) * lift);
    const forward = Math.cos(pitch);

    // Widen the lens during the tilt to keep the table and treetops at the bottom of frame.
    garden.fov = lerp(lens, portrait ? 80 : 72, lift);
    table.localToWorld(garden.position.set(eyeX, eyeY, eyeZ));
    table.localToWorld(
      target.set(
        eyeX - Math.sin(viewHeading) * forward,
        eyeY + Math.cos(viewHeading) * forward,
        eyeZ + Math.sin(pitch),
      ),
    );
    up.set(0, 0, 1).transformDirection(table.matrixWorld);
    aim(garden, target, up);
    return garden;
  }

  function toCardView(view, island = card.matrixWorld) {
    const local = makeView();
    local.position.copy(view.position).applyMatrix4(inverseIsland.copy(island).invert());
    local.orientation.copy(islandRotation.setFromRotationMatrix(inverseIsland)).multiply(view.orientation);
    local.fov = view.fov;
    local.side = local.position.z >= 0 ? 1 : -1;
    return local;
  }

  return {
    resize(width, height) {
      portrait = height > width;
      roam.resize(portrait);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      overview.fov = portrait ? BASE_FOV : OVERVIEW_FOV;
      const tan = Math.tan(rad(overview.fov / 2));
      const halfWidth = (portrait ? H : W) / 2;
      const halfHeight = (portrait ? W : H) / 2;
      const widthFit = portrait ? 0.76 : 0.57;
      const distance = Math.max(halfWidth / (widthFit * camera.aspect), halfHeight / 0.71) / tan + 0.34;
      overview.position.set(0, 0.01, distance);
      aim(overview, target.set(0, 0.03, 0.06), up.set(0, 1, 0));
    },
    capture() {
      start.position.copy(camera.position);
      start.orientation.copy(camera.quaternion);
      start.fov = camera.fov;
    },
    overview,
    roam,
    currentCardView() {
      return toCardView({ position: camera.position, orientation: camera.quaternion, fov: camera.fov });
    },
    overviewCardView(pose) {
      futureIsland.compose(card.position, pose, card.scale).premultiply(card.parent.matrixWorld);
      return toCardView(overview, futureIsland);
    },
    cakeCardView(pan) {
      return toCardView(gardenView(pan, 0, pan));
    },
    roamView(frame) {
      roaming.position.copy(frame.position).applyMatrix4(card.matrixWorld);
      islandRotation.setFromRotationMatrix(card.matrixWorld);
      roaming.orientation.multiplyQuaternions(islandRotation, frame.orientation);
      roaming.fov = frame.fov;
      return roaming;
    },
    cakeView(pan) {
      return gardenView(pan, 0, pan);
    },
    skyGazeView(pan, liftT, seatedPan = pan) {
      return gardenView(pan, liftT, seatedPan);
    },
    apply(view, amount = 1) {
      camera.position.lerpVectors(start.position, view.position, amount);
      camera.quaternion.slerpQuaternions(start.orientation, view.orientation, amount);
      const fov = lerp(start.fov, view.fov, amount);
      if (camera.fov !== fov) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      camera.updateMatrixWorld();
    },
  };
}
