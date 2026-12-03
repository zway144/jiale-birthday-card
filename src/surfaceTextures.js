import * as T from 'three';
import { generator, noise, smooth } from './terrain.js';

function fromPixels(size, pixel, srgb) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const data = ctx.createImageData(size, size);
  const random = generator(72425);
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const [r, g, b] = pixel(col / size, row / size, random());
      data.data.set([r, g, b, 255], (row * size + col) * 4);
    }
  }
  ctx.putImageData(data, 0, 0);
  const t = new T.CanvasTexture(canvas);
  if (srgb) t.colorSpace = T.SRGBColorSpace;
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
export function woodGrain() {
  return fromPixels(
    384,
    (u, v, jitter) => {
      const knot = Math.exp(-((u - 0.69) ** 2 * 17 + (v - 0.34) ** 2 * 68));
      const curve =
        v + 0.018 * Math.sin(u * 7.7) + 0.014 * Math.sin(u * 13 + 1.4) + knot * 0.065 * Math.sin(u * 22);
      const grain = curve * 173 + 10 * noise(u * 5, curve * 25);
      const pore = Math.sin(grain * 5.36);
      const rings = Math.sin(grain * 0.43) * 0.65 + Math.sin(grain * 1.83) * 0.21;
      const value =
        17 * rings - 7 * Math.pow(Math.max(0, pore), 6) + 3 * (jitter - 0.5) + 8 * noise(u * 3, v * 19);
      return [163 + value, 116 + value * 0.81, 78 + value * 0.62];
    },
    true,
  );
}
export function icingTexture() {
  return fromPixels(
    128,
    (u, v, jitter) => {
      const pass = v + 0.018 * Math.sin(u * Math.PI * 6) + 0.008 * Math.sin(u * Math.PI * 14);
      const spatula = 13 * Math.sin(pass * 48) + 5 * Math.sin(pass * 112);
      const gray = 127 + spatula + 23 * noise(u * 13, v * 17) + 5 * jitter;
      return [gray, gray, gray];
    },
    false,
  );
}
export function linenWeave() {
  return fromPixels(
    256,
    (u, v, jitter) => {
      const weave = Math.cos(u * Math.PI * 160) * Math.sin(v * Math.PI * 192) * 6;
      const seams =
        (u > 0.014 && u < 0.022) ||
        (u > 0.978 && u < 0.986) ||
        (v > 0.012 && v < 0.018) ||
        (v > 0.982 && v < 0.988);
      const thread = seams && Math.sin((u + v) * 340) > 0 ? -16 : 0;
      const c = 243 + weave + 6 * (jitter - 0.5) + thread;
      return [c, c - 6, c - 18];
    },
    true,
  );
}

export function crochetLace() {
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  ctx.strokeStyle = '#ffefd0';
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.lineWidth = 3.7;
  ctx.beginPath();
  for (const y of [8, 17]) {
    ctx.moveTo(0, y);
    ctx.lineTo(192, y);
  }
  ctx.moveTo(0, 29);
  ctx.bezierCurveTo(44, 25, 38, 89, 96, 89);
  ctx.bezierCurveTo(154, 89, 148, 25, 192, 29);
  ctx.moveTo(0, 35);
  ctx.bezierCurveTo(42, 33, 46, 81, 96, 81);
  ctx.bezierCurveTo(146, 81, 150, 33, 192, 35);
  ctx.stroke();
  ctx.lineWidth = 2.9;
  for (let x = 0; x <= 192; x += 16) {
    ctx.beginPath();
    ctx.moveTo(x - 8, 11);
    ctx.quadraticCurveTo(x, 30, x + 8, 11);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(96, 50, 6.3, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    const x = Math.cos(angle), y = Math.sin(angle);
    ctx.beginPath();
    ctx.ellipse(96 + 13 * x, 50 + 13 * y, 8.5, 4.8, angle, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(96 + x * 22, 50 + y * 22);
    ctx.quadraticCurveTo(96 + x * 30 + y * 4, 50 + y * 29, 96 + x * 37, 50 + y * 34);
    ctx.stroke();
  }
  for (const x of [24, 47, 145, 168]) {
    ctx.beginPath();
    ctx.moveTo(x, 16);
    ctx.quadraticCurveTo(x - 14, 40, x, 53);
    ctx.quadraticCurveTo(x + 14, 40, x, 16);
    ctx.stroke();
  }
  const lace = new T.CanvasTexture(canvas);
  lace.colorSpace = T.SRGBColorSpace;
  lace.wrapS = T.RepeatWrapping;
  lace.repeat.x = 24;
  lace.anisotropy = 4;
  return lace;
}

export function strawberryCut() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 160;
  const ctx = canvas.getContext('2d');
  const pulp = ctx.createRadialGradient(81, 59, 2, 79, 81, 84);
  pulp.addColorStop(0, '#fff2bc');
  pulp.addColorStop(0.26, '#ffd8af');
  pulp.addColorStop(0.58, '#f87560');
  pulp.addColorStop(0.88, '#d73233');
  pulp.addColorStop(1, '#a81828');
  ctx.fillStyle = pulp;
  ctx.fillRect(0, 0, 160, 160);
  const random = generator(741);
  for (let i = 0; i < 100; i++) {
    const angle = random() * Math.PI * 2;
    const x = Math.cos(angle), y = Math.sin(angle);
    const reach = 39 + 51 * random();
    ctx.strokeStyle = i % 3 ? 'rgba(255,229,188,0.27)' : 'rgba(158,24,37,0.24)';
    ctx.lineWidth = 0.5 + 1.3 * random();
    ctx.beginPath();
    ctx.moveTo(79 + x * (8 + 25 * random()), 56 + y * 15);
    ctx.quadraticCurveTo(79 + x * reach * 0.47, 63 + y * reach * 0.5, 80 + x * reach, 78 + y * reach);
    ctx.stroke();
  }
  ctx.fillStyle = '#fff2c796';
  ctx.beginPath();
  ctx.moveTo(81, 128);
  ctx.bezierCurveTo(71, 103, 56, 56, 80, 33);
  ctx.bezierCurveTo(104, 53, 92, 99, 81, 128);
  ctx.fill();
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export function paperGrain() {
  return fromPixels(
    128,
    (u, v, jitter) => {
      const fiber = 3 * Math.sin(u * 189 + 3 * Math.sin(v * 83));
      const gray = 235 + 11 * jitter + fiber + 7 * noise(u * 25, v * 7);
      return [gray, gray, gray - 2];
    },
    true,
  );
}
export function flameHalo() {
  const canvas = document.createElement('canvas');
  const size = 64;
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(size, size);
  const center = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const radius = Math.hypot(x + 0.5 - center, y + 0.5 - center) / center;
      const falloff = Math.exp(-4.9 * radius * radius) * (1 - smooth(0.65, 1, radius));
      const warm = Math.min(1, radius);
      image.data.set([255, 197 - warm * 88, 102 - warm * 81, 184 * falloff], (y * size + x) * 4);
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  return texture;
}
