import * as THREE from 'three';
import { shadeHex } from './palette';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('2D canvas context unavailable');
  return [canvas, g];
}

function finish(canvas: HTMLCanvasElement, repeat: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  return tex;
}

/** Wooden plank pattern for the chopping-block table (two wood tones). */
export function woodPlankTexture(base: string, light: string): THREE.CanvasTexture {
  const [canvas, g] = makeCanvas(512, 512);
  const seam = shadeHex(base, -0.34);
  const planks = 8;
  const ph = 512 / planks;
  g.fillStyle = base;
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < planks; i++) {
    g.fillStyle = i % 2 === 0 ? base : light;
    g.fillRect(0, i * ph, 512, ph);
    // seam between planks
    g.fillStyle = seam;
    g.globalAlpha = 0.55;
    g.fillRect(0, i * ph - 1.5, 512, 3);
    // butt joint
    const jointX = (i * 197 + 60) % 512;
    g.globalAlpha = 0.35;
    g.fillRect(jointX, i * ph, 3, ph);
    // knot
    g.globalAlpha = 0.3;
    g.beginPath();
    g.ellipse((i * 139 + 90) % 512, i * ph + ph * 0.5, 9, 5, 0, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 1;
  }
  return finish(canvas, false);
}

/** Kitchen tile checker pattern for the stone counter. Tiles in 1 UV unit. */
export function tileTexture(base: string, alt: string, grout: string): THREE.CanvasTexture {
  const [canvas, g] = makeCanvas(512, 512);
  const n = 4;
  const s = 512 / n;
  g.fillStyle = grout;
  g.fillRect(0, 0, 512, 512);
  const gap = 8;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      g.fillStyle = (i + j) % 2 === 0 ? base : alt;
      g.fillRect(i * s + gap / 2, j * s + gap / 2, s - gap, s - gap);
      // little corner dot
      g.fillStyle = shadeHex((i + j) % 2 === 0 ? base : alt, -0.12);
      g.beginPath();
      g.arc(i * s + s / 2, j * s + s / 2, s * 0.045, 0, Math.PI * 2);
      g.fill();
    }
  }
  return finish(canvas, false);
}

/** Sunflower turntable pattern: rings, radial petals and a seed hub. */
export function sunflowerTexture(petal: string, petalAlt: string, centre: string): THREE.CanvasTexture {
  const [canvas, g] = makeCanvas(1024, 1024);
  const cx = 512;
  const cy = 512;
  g.fillStyle = petalAlt;
  g.fillRect(0, 0, 1024, 1024);
  const wedges = 16;
  for (let i = 0; i < wedges; i++) {
    const a0 = (i / wedges) * Math.PI * 2;
    const a1 = ((i + 0.62) / wedges) * Math.PI * 2;
    g.fillStyle = i % 2 === 0 ? petal : petalAlt;
    g.beginPath();
    g.moveTo(cx, cy);
    g.arc(cx, cy, 512, a0, a1);
    g.closePath();
    g.fill();
  }
  // concentric rings
  const ring = (r: number, width: number, color: string, alpha = 1) => {
    g.globalAlpha = alpha;
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
    g.globalAlpha = 1;
  };
  const dark = shadeHex(petal, -0.35);
  ring(500, 16, dark, 0.8);
  ring(380, 10, dark, 0.55);
  ring(250, 20, petal, 0.9);
  ring(120, 8, dark, 0.6);
  // seed dots along the 250 ring
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    g.fillStyle = i % 2 === 0 ? centre : dark;
    g.beginPath();
    g.arc(cx + Math.cos(a) * 250, cy + Math.sin(a) * 250, 12, 0, Math.PI * 2);
    g.fill();
  }
  // hub
  g.fillStyle = centre;
  g.beginPath();
  g.arc(cx, cy, 95, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = shadeHex(centre, -0.35);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    g.beginPath();
    g.arc(cx + Math.cos(a) * 50, cy + Math.sin(a) * 50, 10, 0, Math.PI * 2);
    g.fill();
  }
  return finish(canvas, false);
}

/** Soft dark ellipse for low-quality blob shadows. */
export function blobShadowTexture(): THREE.CanvasTexture {
  const [canvas, g] = makeCanvas(128, 128);
  const grad = g.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(45,49,66,0.55)');
  grad.addColorStop(0.65, 'rgba(45,49,66,0.28)');
  grad.addColorStop(1, 'rgba(45,49,66,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return finish(canvas, false);
}

/** Diagonal warning stripes (used on hazard props as a flat canvas pattern). */
export function stripeTexture(a: string, b: string): THREE.CanvasTexture {
  const [canvas, g] = makeCanvas(128, 128);
  g.fillStyle = a;
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = b;
  for (let i = -128; i < 256; i += 48) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 24, 0);
    g.lineTo(i + 24 + 128, 128);
    g.lineTo(i + 128, 128);
    g.closePath();
    g.fill();
  }
  return finish(canvas, true);
}
