import type { BallShape } from '../core/roster';
import { PALETTE } from '../rendering/palette';

export const SVG_NS = 'http://www.w3.org/2000/svg';

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function svgEl(tag: string, attrs: Record<string, string | number>): SVGElement {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

export function clearNode(node: Element): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

/** Inline SVG shape icon; shapes stay recognisable without colour. */
export function shapeSvg(shape: BallShape, color: string, size = 28): SVGSVGElement {
  const root = svgEl('svg', {
    viewBox: '0 0 32 32',
    width: size,
    height: size,
    'aria-hidden': 'true',
    class: 'shape-icon',
  }) as SVGSVGElement;
  const stroke = { stroke: PALETTE.ink, 'stroke-width': 2.5, 'stroke-linejoin': 'round' as const };
  let node: SVGElement;
  switch (shape) {
    case 'star': {
      const pts: string[] = [];
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 12.5 : 5.6;
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
        pts.push(`${(16 + Math.cos(a) * r).toFixed(2)},${(16 + Math.sin(a) * r).toFixed(2)}`);
      }
      node = svgEl('polygon', { points: pts.join(' '), fill: color, ...stroke });
      break;
    }
    case 'circle':
      node = svgEl('circle', { cx: 16, cy: 16, r: 10.5, fill: color, ...stroke });
      break;
    case 'triangle':
      node = svgEl('polygon', { points: '16,4.5 27.5,26.5 4.5,26.5', fill: color, ...stroke });
      break;
    case 'square':
      node = svgEl('rect', { x: 5.5, y: 5.5, width: 21, height: 21, rx: 4, fill: color, ...stroke });
      break;
  }
  root.appendChild(node);
  return root;
}

/** Small hazard pictogram for the stage intro card and help overlay. */
export function hazardSvg(kind: 'pin' | 'ram' | 'sun', accent: string, size = 58): SVGSVGElement {
  const root = svgEl('svg', {
    viewBox: '0 0 64 64',
    width: size,
    height: size,
    'aria-hidden': 'true',
    class: 'hazard-icon',
  }) as SVGSVGElement;
  const ink = PALETTE.ink;
  const hazard = PALETTE.hazard;
  if (kind === 'pin') {
    root.appendChild(svgEl('rect', { x: 18, y: 22, width: 28, height: 20, rx: 6, fill: accent, stroke: ink, 'stroke-width': 3 }));
    root.appendChild(svgEl('rect', { x: 6, y: 29, width: 12, height: 6, rx: 3, fill: hazard, stroke: ink, 'stroke-width': 3 }));
    root.appendChild(svgEl('rect', { x: 46, y: 29, width: 12, height: 6, rx: 3, fill: hazard, stroke: ink, 'stroke-width': 3 }));
    root.appendChild(svgEl('path', { d: 'M32 8v8 M24 12l4 4 M40 12l-4 4', stroke: hazard, 'stroke-width': 4, 'stroke-linecap': 'round', fill: 'none' }));
  } else if (kind === 'ram') {
    root.appendChild(svgEl('rect', { x: 4, y: 20, width: 34, height: 24, rx: 5, fill: hazard, stroke: ink, 'stroke-width': 3 }));
    root.appendChild(svgEl('rect', { x: 44, y: 26, width: 14, height: 12, rx: 3, fill: accent, stroke: ink, 'stroke-width': 3 }));
    root.appendChild(svgEl('path', { d: 'M24 26h14 M32 20l6 6 -6 6', stroke: PALETTE.paper, 'stroke-width': 4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', fill: 'none' }));
  } else {
    const petals = 8;
    for (let i = 0; i < petals; i++) {
      const a = (i / petals) * Math.PI * 2;
      root.appendChild(
        svgEl('ellipse', {
          cx: 32 + Math.cos(a) * 18,
          cy: 32 + Math.sin(a) * 18,
          rx: 9,
          ry: 5,
          fill: accent,
          stroke: ink,
          'stroke-width': 2.5,
          transform: `rotate(${(a * 180) / Math.PI} ${32 + Math.cos(a) * 18} ${32 + Math.sin(a) * 18})`,
        }),
      );
    }
    root.appendChild(svgEl('circle', { cx: 32, cy: 32, r: 12, fill: '#7B4B2A', stroke: ink, 'stroke-width': 3 }));
    root.appendChild(svgEl('path', { d: 'M32 32 m-24 0 a24 24 0 0 1 48 0', stroke: hazard, 'stroke-width': 4, 'stroke-dasharray': '6 6', fill: 'none' }));
  }
  return root;
}

export function makeButton(label: string, className = 'btn'): HTMLButtonElement {
  const b = el('button', className, label);
  b.type = 'button';
  return b;
}
