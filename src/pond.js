import * as T from 'three';
import { LAKE, WATER, lakeBoundary, sampleTerrainHeight } from './terrain.js';
import { sunShadowFragmentGLSL, sunShadowVertexGLSL } from './contactShadows.js';
import { valueNoiseGLSL, windGLSL } from './wind.js';

function pondGeometry() {
  const slices = 112, rings = 19;
  const positions = [LAKE.x, LAKE.y, 0];
  const depths = [WATER - sampleTerrainHeight(LAKE.x, LAKE.y, 1)];
  const indices = [];
  for (let ring = 0; ring < rings; ring++) {
    for (let i = 0; i < slices; i++) {
      const [x, y] = lakeBoundary(i * Math.PI * 2 / slices, 1.11 * (ring + 1) / rings);
      positions.push(x, y, 0);
      depths.push(WATER - sampleTerrainHeight(x, y, 1));
      const a = 1 + ring * slices + i;
      const b = 1 + ring * slices + (i + 1) % slices;
      if (!ring) indices.push(0, a, b);
      else indices.push(a - slices, a, b, a - slices, b, b - slices);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aDepth', new T.Float32BufferAttribute(depths, 1));
  geometry.setIndex(indices);
  return geometry;
}

export function createPond(root, uniforms, { samples, shells, excluded }) {
  const reflection = new T.WebGLRenderTarget(384, 384, {
    minFilter: T.LinearFilter,
    magFilter: T.LinearFilter,
    generateMipmaps: false,
    stencilBuffer: false,
    samples,
  });
  const mirror = new T.PerspectiveCamera();
  const projection = new T.Matrix4();
  const reflectMatrix = new T.Matrix4();
  const bias = new T.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  const plane = new T.Plane(), frustum = new T.Frustum();
  const clip = new T.Vector4(), corner = new T.Vector4();
  const waterPoint = new T.Vector3(), normal = new T.Vector3(), direction = new T.Vector3();
  const offset = new T.Vector3(), target = new T.Vector3(), cleared = new T.Color();
  const ready = { value: 0 };
  const water = new T.Mesh(
    pondGeometry(),
    new T.ShaderMaterial({
      name: 'Liquid glass pond',
      transparent: true,
      depthWrite: false,
      uniforms: {
        ...uniforms,
        uReflection: { value: reflection.texture },
        uReflectMatrix: { value: reflectMatrix },
        uReflectionReady: ready,
        uSky: { value: new T.Color('#9abfdf') },
        uShore: { value: new T.Color('#9ad3e6') },
        uMid: { value: new T.Color('#5ca5d1') },
        uDepth: { value: new T.Color('#2d6ea3') },
        uTwilight: { value: new T.Color('#344d66') },
        uFlash: { value: new T.Color('#fff0bd') },
      },
      vertexShader: `
        ${sunShadowVertexGLSL}
        uniform mat4 uReflectMatrix;
        attribute float aDepth;
        varying vec4 reflected;
        varying vec2 at, flow;
        varying float depth;
        varying vec3 worldPoint, tangentX, tangentY, waterNormal, shadowPoint;
        void main() {
          at = position.xy;
          vec4 world = modelMatrix*vec4(position,1.);
          worldPoint = world.xyz;
          depth = aDepth;
          vec3 axisX = modelMatrix[0].xyz, axisY = modelMatrix[1].xyz;
          // Both axes use the same world units and travel with the card.
          flow = (at-vec2(${LAKE.x},${LAKE.y}))*vec2(length(axisX),length(axisY));
          tangentX = normalize(axisX);
          tangentY = normalize(axisY);
          waterNormal = normalize(cross(tangentX,tangentY));
          shadowPoint = sunShadowPoint(worldPoint,waterNormal);
          reflected = uReflectMatrix*vec4(position,1.);
          gl_Position = projectionMatrix*viewMatrix*world;
        }`,
      fragmentShader: `
        ${windGLSL}
        ${valueNoiseGLSL}
        ${sunShadowFragmentGLSL}
        uniform sampler2D uReflection;
        uniform float uReflectionReady, uNight;
        uniform vec3 uSky,uShore,uMid,uDepth,uTwilight,uSunDirection,uFlash;
        varying vec4 reflected;
        varying vec2 at, flow;
        varying float depth;
        varying vec3 worldPoint,tangentX,tangentY,waterNormal,shadowPoint;

        void main() {
          float gust = gustAt(at,0.);
          vec3 swell = vnoiseSlope(flow*12. + vec2(-.44,.29)*uTime);
          vec3 chop = vnoiseSlope(flow*29. + vec2(.63,-.36)*uTime + vec2(4.1,9.7));
          vec3 micro = vnoiseSlope(flow*115. + vec2(-1.1,.73)*uTime + 14.1);
          vec2 tilt = -(swell.yz*.090 + chop.yz*.047)*(1.+.45*gust);
          vec3 pn = normalize(waterNormal+tangentX*tilt.x+tangentY*tilt.y);
          vec3 viewDir = normalize(cameraPosition-worldPoint);
          float fresnel = pow(1.-clamp(dot(pn,viewDir),0.,1.),3.);
          float opticalDepth = depth + .003*(swell.x-.5);
          float shore = 1.-smoothstep(.003,.024,opticalDepth);
          vec3 liquid = mix(uMid,uDepth,smoothstep(.021,.049,opticalDepth));
          liquid = mix(liquid,uShore,shore);
          float bed = vnoise(flow*18.+8.6);
          liquid *= mix(.96,1.04,bed);
          liquid = mix(liquid,uTwilight,uNight*.91);

          vec2 st = reflected.xy/max(.001,reflected.w) + clamp(tilt*.12,-.045,.045);
          float frameEdge = min(min(st.x,st.y),min(1.-st.x,1.-st.y));
          float valid = smoothstep(0.,.035,frameEdge)*step(.001,reflected.w)*uReflectionReady;
          vec4 mirrorSample = texture2D(uReflection,clamp(st,0.,1.));
          // MSAA resolve and linear filtering average opaque reflections with transparent black.
          mirrorSample.rgb /= max(mirrorSample.a,.001);
          vec3 sky = mix(uSky,uTwilight*.66,uNight*.96);
          vec3 refl = mix(sky,mirrorSample.rgb,mirrorSample.a*valid);
          vec3 color = mix(liquid,refl,mix(.32,.76,fresnel));
          float sunlight = sunVisibility(shadowPoint,tilt*.014);
          color *= mix(.77,1.,mix(sunlight,1.,uNight));
          vec3 halfLight = normalize(uSunDirection+viewDir);
          vec3 microNormal = normalize(pn-.043*(tangentX*micro.y+tangentY*micro.z));
          float ndh = max(0.,dot(microNormal,halfLight));
          vec3 glint = uFlash*pow(ndh,180.)*(.27+1.28*smoothstep(.38,.83,micro.x))*sunlight;
          vec3 skylight = uSky*(.095*pow(max(0.,dot(pn,halfLight)),11.)+.024*smoothstep(.53,.85,swell.x));
          color += (glint+skylight)*(1.-.94*uNight)*(1.-.57*shore);
          float opacity = smoothstep(-.0006,.013,depth)*mix(1.,.88,shore);
          gl_FragColor = vec4(color,opacity);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  water.position.z = WATER;
  water.renderOrder = 1;
  root.add(water);
  const hidden = [water, ...excluded];
  const visibility = new Array(hidden.length);
  const counts = new Array(shells.length);
  let frames = 0;

  return {
    update(renderer, scene, camera, close) {
      water.updateWorldMatrix(true, false);
      normal.set(0, 0, 1).transformDirection(water.matrixWorld);
      water.getWorldPosition(waterPoint);
      offset.subVectors(camera.position, waterPoint);
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projection);
      if (offset.dot(normal) <= 0.005 || !frustum.intersectsObject(water)) {
        ready.value = 0;
        return;
      }
      const size = close ? 512 : 384;
      if (reflection.width !== size) {
        reflection.setSize(size, size);
        ready.value = 0;
      }
      if (++frames % 2 === 1 && ready.value) return;
      mirror.position.copy(offset).reflect(normal).add(waterPoint);
      camera.getWorldDirection(direction).reflect(normal);
      mirror.up.set(0, 1, 0).applyQuaternion(camera.quaternion).reflect(normal);
      mirror.lookAt(target.copy(mirror.position).add(direction));
      mirror.far = camera.far;
      mirror.updateMatrixWorld();
      mirror.projectionMatrix.copy(camera.projectionMatrix);
      reflectMatrix.copy(bias).multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse).multiply(water.matrixWorld);

      // Oblique near plane discards geometry behind the water surface in the mirror camera.
      // Based on Three.js r170 Reflector and Eric Lengyel's oblique clipping derivation.
      plane.setFromNormalAndCoplanarPoint(normal, waterPoint).applyMatrix4(mirror.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const p = mirror.projectionMatrix.elements;
      corner.set((Math.sign(clip.x) + p[8]) / p[0], (Math.sign(clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
      clip.multiplyScalar(2 / clip.dot(corner));
      p[2] = clip.x;
      p[6] = clip.y;
      p[10] = clip.z + 1 - 0.0018;
      p[14] = clip.w;
      mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();

      const oldTarget = renderer.getRenderTarget(), oldAlpha = renderer.getClearAlpha();
      const oldToneMapping = renderer.toneMapping;
      renderer.getClearColor(cleared);
      const shadows = renderer.shadowMap, oldAuto = shadows.autoUpdate, oldNeeds = shadows.needsUpdate;
      hidden.forEach((object, i) => {
        visibility[i] = object.visible;
        object.visible = false;
      });
      shells.forEach((shell, i) => {
        counts[i] = shell.count;
        shell.count = 1;
      });
      try {
        shadows.autoUpdate = false;
        shadows.needsUpdate = false;
        renderer.toneMapping = T.NoToneMapping;
        renderer.setClearColor(0, 0);
        renderer.setRenderTarget(reflection);
        renderer.state.buffers.depth.setMask(true);
        renderer.render(scene, mirror);
        ready.value = 1;
      } finally {
        renderer.setRenderTarget(oldTarget);
        renderer.setClearColor(cleared, oldAlpha);
        renderer.toneMapping = oldToneMapping;
        shadows.autoUpdate = oldAuto;
        shadows.needsUpdate = oldNeeds;
        hidden.forEach((object, i) => { object.visible = visibility[i]; });
        shells.forEach((shell, i) => { shell.count = counts[i]; });
      }
    },
  };
}
