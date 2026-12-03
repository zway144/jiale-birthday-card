import * as T from 'three';
import { generator } from './terrain.js';

const TAU = Math.PI * 2;
function canvasTexture(draw) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.lineCap = ctx.lineJoin = 'round';
  draw(ctx);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
function stroke(ctx, ax, ay, bx, by, color, width) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.stroke();
}
function oval(ctx, x, y, rx, ry, rotation, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rotation, 0, TAU);
  ctx.fill();
}

function spruceSpray(ctx) {
  const random = generator(861);
  const tones = ['#3c5841', '#526c47', '#698554', '#7a9460', '#8aa46d', '#5b7850'];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 29; i++) {
      const t = (i + 0.7) / 30,
        x = 11 + 216 * t,
        y = 131 - 8 * t * t;
      const spread = Math.pow(Math.sin(Math.PI * t), 0.81) * (91 - 32 * t);
      const tipX = x + 12 + 38 * (1 - t) + random() * 8;
      const tipY = y + side * spread * (0.73 + 0.29 * random());
      stroke(ctx, x, y, tipX, tipY, '#536447', 2.35 - t * 1.2);
      const needles = 9 + Math.round(spread * 0.23);
      for (let j = 0; j < needles; j++) {
        const u = j / needles,
          bx = x + (tipX - x) * u,
          by = y + (tipY - y) * u;
        const reach = (4 + 13 * (1 - t)) * Math.pow(1 - u, 0.52) * (0.65 + 0.63 * random());
        stroke(
          ctx,
          bx,
          by,
          bx + reach,
          by + side * (3 + 5 * (1 - u)),
          tones[Math.floor(random() * tones.length)],
          1.34 + random() * 1.3,
        );
        stroke(
          ctx,
          bx,
          by,
          bx + reach * 0.85,
          by - side * (4 + 8 * (1 - u)),
          tones[Math.floor(random() * tones.length)],
          1.19 + random() * 1.19,
        );
      }
    }
  }
  ctx.strokeStyle = '#69704c';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(7, 131);
  ctx.quadraticCurveTo(145, 131, 241, 121);
  ctx.stroke();
  for (let i = 0; i < 35; i++) {
    const x = 16 + i * 6.4,
      y = 131 - 8 * (i / 35) ** 2;
    stroke(ctx, x, y, x + 7 + 10 * random(), y + (random() - 0.5) * 24, tones[i % tones.length], 1.4);
  }
}

function leaf(ctx, x, y, length, width, angle, variant) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  const g = ctx.createLinearGradient(0, -width, 0, width);
  const greens = ['#a6b17d', '#99ad77', '#8da76b', '#b0b985', '#7e9659'];
  g.addColorStop(0, greens[variant % greens.length]);
  g.addColorStop(0.51, '#738b54');
  g.addColorStop(1, '#4d683e');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(length * 0.16, -width, length * 0.74, -width * 0.99, length, 0);
  ctx.bezierCurveTo(length * 0.75, width * 0.72, length * 0.22, width * 0.89, 0, 0);
  ctx.fill();
  stroke(ctx, 2, 0, length * 0.87, 0, '#ced4a765', 1);
  for (let j = 2; j <= 5; j++) {
    stroke(ctx, length * j * 0.133, 0, length * (j * 0.133 + 0.17), -width * 0.49, '#bbcda94a', 0.75);
    stroke(ctx, length * j * 0.133, 0, length * (j * 0.133 + 0.17), width * 0.41, '#afc08a40', 0.7);
  }
  ctx.restore();
}
function leafCluster(ctx) {
  const random = generator(1851);
  for (let branch = 0; branch < 6; branch++) {
    const angle = (branch * TAU) / 6 + random() * 0.39;
    const length = 65 + random() * 28;
    const dx = Math.cos(angle),
      dy = Math.sin(angle);
    stroke(ctx, 127, 128, 127 + dx * length, 128 + dy * length, '#536348', 2.5);
    for (let j = 1; j < 5; j++) {
      const x = 127 + (dx * length * j) / 5,
        y = 128 + (dy * length * j) / 5;
      const side = j % 2 ? 1 : -1;
      leaf(
        ctx,
        x,
        y,
        49 - random() * 14,
        14 - random() * 3,
        angle + side * (0.55 + random() * 0.75),
        branch + j,
      );
    }
    leaf(ctx, 127 + dx * length * 0.72, 128 + dy * length * 0.72, 43, 12, angle, branch);
  }
}
function poppy(ctx) {
  const random = generator(297);
  ctx.translate(127, 125);
  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.rotate((i * TAU) / 6 + (random() - 0.5) * 0.13);
    const gradient = ctx.createLinearGradient(0, 0, 0, -109);
    gradient.addColorStop(0, '#942d2d');
    gradient.addColorStop(0.44, '#d9483b');
    gradient.addColorStop(1, i % 2 ? '#f28a70' : '#ee715d');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(3, -6);
    ctx.bezierCurveTo(-40, -35, -63, -78, -33, -97);
    ctx.bezierCurveTo(-15, -111, 24, -119, 39, -87);
    ctx.bezierCurveTo(59, -53, 28, -20, 3, -6);
    ctx.fill();
    for (let j = -2; j <= 2; j++) stroke(ctx, 1, -12, j * 12, -86, '#ffb39c23', 1.8);
    ctx.restore();
  }
  oval(ctx, 0, 0, 24, 24, 0, '#712f28');
  for (let i = 0; i < 34; i++) {
    const a = random() * TAU,
      r = 10 + 14 * random();
    oval(ctx, Math.cos(a) * r, Math.sin(a) * r, 2.2, 2.9, a, '#f0be67');
  }
  oval(ctx, 0, 0, 10, 10, 0, '#687448');
}

function umbel(ctx) {
  const random = generator(593);
  for (let i = 0; i < 25; i++) {
    const a = i * 2.39996 + 0.1,
      r = 82 * Math.sqrt(i / 25);
    const x = 127 + Math.cos(a) * r,
      y = 126 + Math.sin(a) * r;
    stroke(ctx, 127, 129, x, y, '#8a905b', 2.1);
    for (let j = 0; j < 8; j++) {
      const b = random() * TAU,
        radius = Math.sqrt(random()) * 16;
      const px = x + Math.cos(b) * radius,
        py = y + Math.sin(b) * radius;
      const size = 4.8 + random() * 4.5;
      oval(ctx, px, py, size, size * 0.86, b, j % 3 ? '#f7f1de' : '#fff9ea');
      if (j % 3 === 0) oval(ctx, px + 1, py, size * 0.38, size * 0.38, 0, '#dec17b');
    }
  }
}
function cornflower(ctx) {
  ctx.translate(127, 127);
  const random = generator(612);
  for (let i = 0; i < 19; i++) {
    ctx.save();
    ctx.rotate((i * TAU) / 19 + (random() - 0.5) * 0.13);
    const gradient = ctx.createLinearGradient(0, -20, 0, -106);
    gradient.addColorStop(0, '#383d91');
    gradient.addColorStop(0.68, '#4b7fd1');
    gradient.addColorStop(1, '#a3b6ef');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(-5, 0);
    const h = 67 + random() * 44;
    ctx.bezierCurveTo(-26, -h * 0.51, -22, -h * 0.85, -18, -h);
    ctx.lineTo(-7, -h * 0.93);
    ctx.lineTo(0, -h - 5);
    ctx.lineTo(7, -h * 0.91);
    ctx.lineTo(15, -h);
    ctx.bezierCurveTo(23, -h * 0.57, 14, -h * 0.32, 5, 0);
    ctx.fill();
    ctx.restore();
  }
  oval(ctx, 0, 0, 28, 28, 0, '#46457e');
  for (let i = 0; i < 26; i++) {
    const a = random() * TAU,
      r = 27 * Math.sqrt(random());
    oval(ctx, Math.cos(a) * r, Math.sin(a) * r, 2.8, 3.8, a, '#bfc4dd');
  }
}

let cached;
export function botanicalTextures() {
  if (!cached) {
    cached = {
      spruce: canvasTexture(spruceSpray),
      leaves: canvasTexture(leafCluster),
      flowers: [canvasTexture(umbel), canvasTexture(poppy), canvasTexture(cornflower)],
    };
  }
  return cached;
}
export function cutoutMaterial(map, alphaTest = 0.42) {
  return new T.MeshLambertMaterial({
    map,
    alphaTest,
    side: T.DoubleSide,
    alphaToCoverage: true,
  });
}
