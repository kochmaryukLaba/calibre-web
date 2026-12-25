import * as THREE from 'three';
import type { WatchClassId, ZoneId } from '../../domain/types.ts';

export interface ProceduralWatchRig {
  root: THREE.Group;
  layers: Record<ZoneId, THREE.Group>;
  animated: {
    balanceWheel: THREE.Object3D;
    escapeWheel: THREE.Object3D;
    centerGear: THREE.Object3D;
    secondsHand: THREE.Object3D;
    minuteHand: THREE.Object3D;
    hourHand: THREE.Object3D;
  };
  assembledZ: Record<ZoneId, number>;
  explodedZ: Record<ZoneId, number>;
  dispose: () => void;
}

export interface BuildWatchOptions {
  /** Exposes an open-heart aperture at 6 o'clock so the balance wheel is visible through the dial (Hero macro mode) */
  openHeart?: boolean;
}

/**
 * High-contrast Swiss horology studio PMREM environment (sharp linear softboxes for crisp steel & brass bevel reflections).
 */
export function createStudioEnvironment(
  renderer: THREE.WebGLRenderer,
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#060709');

  const addSoftbox = (
    w: number,
    h: number,
    pos: [number, number, number],
    color: [number, number, number],
  ) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(color[0], color[1], color[2]),
      }),
    );
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(0, 0, 0);
    envScene.add(mesh);
  };

  // Overhead sharp specular strip (classic watch photography reflection)
  addSoftbox(20, 2.2, [0, 7.2, 4.8], [5.4, 5.1, 4.6]);
  // Secondary razor highlight overhead-left for crisp bevel glints
  addSoftbox(14, 1.4, [-4.5, 6.2, 5.5], [4.0, 4.3, 5.0]);
  // Diagonal warm brass bounce strip on right
  addSoftbox(3.4, 15, [8.2, 1.4, 3.8], [3.6, 2.85, 1.75]);
  // Cool silver rim strip on left
  addSoftbox(3.0, 15, [-8.2, 2.0, 3.4], [2.8, 3.1, 3.9]);
  // Subtle lower fill to catch chamfered lug undersides
  addSoftbox(14, 2.2, [0, -6.8, 4.2], [1.6, 1.45, 1.25]);
  // Top-back hairlight
  addSoftbox(16, 2.0, [0, 5.5, -7.2], [3.2, 3.2, 3.5]);

  const rt = pmrem.fromScene(envScene, 0.018);
  pmrem.dispose();
  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      if (Array.isArray(obj.material)) {
        obj.material.forEach((m) => m.dispose());
      } else {
        obj.material.dispose();
      }
    }
  });
  return rt.texture;
}

function tagZone(group: THREE.Group, zoneId: ZoneId): void {
  group.userData.zoneId = zoneId;
  group.traverse((child) => {
    child.userData.zoneId = zoneId;
  });
}

/**
 * Procedural Côtes de Genève (Geneva stripes) bump & color texture for movement bridges.
 */
function createGenevaStripesTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#9aa1ad';
  ctx.fillRect(0, 0, size, size);

  const stripes = 14;
  const stripeW = size / stripes;
  for (let i = 0; i < stripes; i++) {
    const x = i * stripeW;
    const g = ctx.createLinearGradient(x, 0, x + stripeW, 0);
    g.addColorStop(0, '#787f8c');
    g.addColorStop(0.22, '#cfd5df');
    g.addColorStop(0.55, '#a8b0bc');
    g.addColorStop(0.88, '#c5cbd6');
    g.addColorStop(1, '#6f7682');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, stripeW, size);
  }

  // Fine circular brushing arcs across stripes
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1;
  for (let y = -size; y < size * 2; y += 6) {
    ctx.beginPath();
    ctx.arc(size / 2, y, size * 0.85, 0, Math.PI * 2);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Procedural Perlage (circular graining) texture for the movement mainplate.
 */
function createPerlageTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#8d94a0';
  ctx.fillRect(0, 0, size, size);

  const step = 28;
  for (let y = 0; y <= size + step; y += step * 0.72) {
    for (let x = 0; x <= size + step; x += step * 0.72) {
      const g = ctx.createRadialGradient(x, y, 1, x, y, step * 0.55);
      g.addColorStop(0, '#c8ced8');
      g.addColorStop(0.5, '#8a919e');
      g.addColorStop(0.85, '#b6bdc9');
      g.addColorStop(1, 'rgba(130,136,148,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, step * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Procedural 904L satin-brushed steel grain texture (linear hairline striations for color, roughness & bump).
 */
function createBrushedSteelTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#c4cad4';
  ctx.fillRect(0, 0, size, size);

  // Fine directional brushed steel micro-grooves (high contrast so light pulls across the grain)
  for (let y = 0; y < size; y++) {
    const wave =
      Math.sin(y * 1.9) * 0.45 +
      Math.cos(y * 4.7) * 0.35 +
      Math.sin(y * 11.3) * 0.2;
    const v = Math.max(120, Math.min(248, Math.round(188 + wave * 52)));
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(0, y, size, 1);
  }
  for (let i = 0; i < 650; i++) {
    const y = (i * 13.7) % size;
    const x = (i * 71.3) % size;
    const len = 80 + ((i * 37) % 240);
    const bright = i % 2 === 0 ? 245 : 105;
    ctx.fillStyle = `rgba(${bright},${bright},${bright},0.42)`;
    ctx.fillRect(x, y, len, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = 8;
  return tex;
}

/**
 * Procedural radial satin-brushed steel texture for circular case tops & bezels.
 */
function createRadialSteelTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.fillStyle = '#cbd1db';
  ctx.fillRect(0, 0, size, size);

  // Concentric lathe-turned circular brushing grooves
  for (let r = 8; r < size * 0.72; r += 1.5) {
    const wave = Math.sin(r * 1.4) * 0.5 + Math.cos(r * 3.7) * 0.5;
    const v = Math.max(130, Math.min(248, Math.round(196 + wave * 44)));
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  // Subtle radial sunburst sheen bands
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 180; i++) {
    ctx.rotate((Math.PI * 2) / 180);
    ctx.fillStyle =
      i % 2 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(60,68,82,0.08)';
    ctx.fillRect(0, -1.5, size * 0.65, 3);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  return tex;
}

/**
 * Procedural fine alligator-grain leather bump texture for Dress strap.
 */
function createLeatherBumpTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#707070';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#303030';
  ctx.lineWidth = 3;
  for (let y = 16; y < size; y += 36) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(size * 0.33, y + 6, size * 0.66, y - 6, size, y);
    ctx.stroke();
    for (let x = 24; x < size; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x + ((y / 36) % 2) * 14, y);
      ctx.lineTo(x + ((y / 36) % 2) * 14, y + 36);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createGearGeometry(
  teeth: number,
  outerR: number,
  rootR: number,
  boreR: number,
  depth: number,
  spokes = 5,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const step = (Math.PI * 2) / teeth;

  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.2;
    const a2 = a0 + step * 0.48;
    const a3 = a0 + step * 0.7;

    const p0x = Math.cos(a0) * rootR;
    const p0y = Math.sin(a0) * rootR;
    if (i === 0) shape.moveTo(p0x, p0y);
    else shape.lineTo(p0x, p0y);

    shape.lineTo(Math.cos(a1) * outerR, Math.sin(a1) * outerR);
    shape.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
    shape.lineTo(Math.cos(a3) * rootR, Math.sin(a3) * rootR);
  }
  shape.closePath();

  // Skeletonized wheel cutouts between spokes for authentic watchmaking depth
  if (spokes > 0 && rootR > 0.2) {
    const innerHub = Math.max(boreR + 0.035, rootR * 0.28);
    const outerRim = rootR * 0.8;
    const sector = (Math.PI * 2) / spokes;
    const pad = 0.16;
    for (let s = 0; s < spokes; s++) {
      const sa = s * sector + pad;
      const ea = (s + 1) * sector - pad;
      if (ea <= sa) continue;
      const cutout = new THREE.Path();
      cutout.absarc(0, 0, outerRim, sa, ea, false);
      cutout.absarc(0, 0, innerHub, ea, sa, true);
      cutout.closePath();
      shape.holes.push(cutout);
    }
  }

  if (boreR > 0.01) {
    const hole = new THREE.Path();
    hole.absarc(0, 0, boreR, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: depth * 0.14,
    bevelSize: depth * 0.1,
    bevelSegments: 2,
    curveSegments: 16,
  });
  geo.center();
  return geo;
}

/**
 * Sculpted faceted Dauphine / Sword watch hand geometry.
 */
function createFacetedHandGeometry(
  length: number,
  tail: number,
  maxWidth: number,
  thickness: number,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, length);
  shape.lineTo(maxWidth / 2, length * 0.12);
  shape.lineTo(maxWidth * 0.34, -tail);
  shape.lineTo(-maxWidth * 0.34, -tail);
  shape.lineTo(-maxWidth / 2, length * 0.12);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: thickness * 0.65,
    bevelSize: maxWidth * 0.14,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -thickness / 2);
  return geo;
}

/**
 * Curved tapered watch lug geometry (replaces boxy cubes).
 */
function createSculptedLugGeometry(
  width: number,
  length: number,
  depth: number,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-width * 0.52, 0);
  shape.quadraticCurveTo(-width * 0.5, length * 0.55, -width * 0.34, length);
  shape.lineTo(width * 0.34, length);
  shape.quadraticCurveTo(width * 0.5, length * 0.55, width * 0.52, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.032,
    bevelSegments: 3,
    curveSegments: 16,
  });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

/**
 * Smooth beveled rounded bracelet link.
 */
function createRoundedLinkGeometry(
  w: number,
  h: number,
  d: number,
): THREE.ExtrudeGeometry {
  const r = Math.min(w, h) * 0.16;
  const hw = w / 2;
  const hh = h / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: d,
    bevelEnabled: true,
    bevelThickness: 0.028,
    bevelSize: 0.022,
    bevelSegments: 3,
  });
  geo.center();
  return geo;
}

/**
 * Archimedean hairspring spiral geometry in 3D space.
 */
function createHairspringGeometry(
  turns: number,
  innerR: number,
  outerR: number,
): THREE.TubeGeometry {
  const pts: THREE.Vector3[] = [];
  const steps = turns * 28;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = t * turns * Math.PI * 2;
    const r = innerR + (outerR - innerR) * t;
    pts.push(new THREE.Vector3(Math.cos(angle) * r, Math.sin(angle) * r, 0));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, steps, 0.007, 6, false);
}

function createDialTexture(
  watchClass: WatchClassId,
  openHeart: boolean,
): THREE.CanvasTexture {
  const size = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.save();
  ctx.scale(2, 2); // crisp 2048px HiDPI coordinate space mapped onto 1024 logical units
  const lSize = 1024;
  const lCx = lSize / 2;
  const lCy = lSize / 2;

  // Deep luxury enamel / sunburst finish
  const grad = ctx.createRadialGradient(lCx, lCy - 110, 30, lCx, lCy, lSize * 0.54);
  if (watchClass === 'dress') {
    grad.addColorStop(0, '#2c313d');
    grad.addColorStop(0.5, '#151820');
    grad.addColorStop(1, '#080a0e');
  } else if (watchClass === 'diver') {
    grad.addColorStop(0, '#162436');
    grad.addColorStop(0.55, '#0c131d');
    grad.addColorStop(1, '#06090e');
  } else {
    grad.addColorStop(0, '#262a34');
    grad.addColorStop(0.58, '#13161d');
    grad.addColorStop(1, '#07080b');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, lSize, lSize);

  // Fine sunburst brushed rays
  ctx.save();
  ctx.translate(lCx, lCy);
  for (let i = 0; i < 360; i++) {
    ctx.rotate((Math.PI * 2) / 360);
    ctx.fillStyle =
      i % 2 === 0 ? 'rgba(255,255,255,0.026)' : 'rgba(0,0,0,0.028)';
    ctx.fillRect(0, -0.8, lSize * 0.49, 1.6);
  }
  ctx.restore();

  // Subtle concentric engine-turned guilloché pattern in inner dial medallion
  ctx.save();
  ctx.translate(lCx, lCy);
  for (let r = 28; r <= 310; r += 6) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.strokeStyle =
      r % 12 === 0 ? 'rgba(255,255,255,0.026)' : 'rgba(0,0,0,0.035)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
  ctx.restore();

  // Precision railway minute track
  ctx.save();
  ctx.translate(lCx, lCy);
  const trackOuter = lSize * 0.455;
  const trackInner = lSize * 0.435;
  ctx.beginPath();
  ctx.arc(0, 0, trackOuter, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(212, 175, 106, 0.34)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const totalTicks = watchClass === 'chronograph' ? 300 : 60;
  for (let i = 0; i < totalTicks; i++) {
    const angle = (i / totalTicks) * Math.PI * 2 - Math.PI / 2;
    const isHour = i % (totalTicks / 12) === 0;
    const isMin = i % (totalTicks / 60) === 0;
    const r0 = isHour
      ? trackInner - 14
      : isMin
        ? trackInner - 4
        : trackInner + 4;
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * r0, Math.sin(angle) * r0);
    ctx.lineTo(Math.cos(angle) * trackOuter, Math.sin(angle) * trackOuter);
    ctx.strokeStyle = isHour
      ? 'rgba(242,240,235,0.92)'
      : isMin
        ? 'rgba(242,240,235,0.56)'
        : 'rgba(142,149,160,0.3)';
    ctx.lineWidth = isHour ? 2.8 : isMin ? 1.6 : 0.9;
    ctx.stroke();
  }
  ctx.restore();

  // Brand typography at 12 o'clock
  ctx.fillStyle = '#F2F0EB';
  ctx.font = '600 38px "Cormorant Garamond", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('CALIBRE', lCx, lCy - 172);

  // Subtle brass divider hairline under logo
  ctx.fillStyle = '#D4AF6A';
  ctx.fillRect(lCx - 34, lCy - 156, 68, 1.5);

  ctx.fillStyle = '#D4AF6A';
  ctx.font = '500 14px "JetBrains Mono", monospace';
  ctx.fillText(
    watchClass === 'dress'
      ? 'GENÈVE · AUTOMATIC'
      : watchClass === 'diver'
        ? '300M · CHRONOMETER'
        : 'CALIBRE 321 · CHRONOGRAPH',
    lCx,
    lCy - 132,
  );

  // Chronograph subdials (skip 6 o'clock if openHeart exposes the balance wheel there)
  if (watchClass === 'chronograph') {
    const subs = [
      { x: lCx - 182, y: lCy + 4, label: '60' },
      { x: lCx + 182, y: lCy + 4, label: '30' },
      ...(openHeart ? [] : [{ x: lCx, y: lCy + 184, label: '12' }]),
    ];
    for (const sub of subs) {
      ctx.beginPath();
      ctx.arc(sub.x, sub.y, 94, 0, Math.PI * 2);
      ctx.fillStyle = '#090b0f';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(212, 175, 106, 0.6)';
      ctx.stroke();

      for (let r = 18; r <= 84; r += 6) {
        ctx.beginPath();
        ctx.arc(sub.x, sub.y, r, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,255,255,0.05)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
      for (let t = 0; t < 12; t++) {
        const a = (t / 12) * Math.PI * 2 - Math.PI / 2;
        ctx.beginPath();
        ctx.moveTo(sub.x + Math.cos(a) * 68, sub.y + Math.sin(a) * 68);
        ctx.lineTo(sub.x + Math.cos(a) * 86, sub.y + Math.sin(a) * 86);
        ctx.strokeStyle = 'rgba(242,240,235,0.78)';
        ctx.lineWidth = t % 3 === 0 ? 2.8 : 1.4;
        ctx.stroke();
      }
      ctx.fillStyle = '#C4CBD6';
      ctx.font = '600 18px "JetBrains Mono", monospace';
      ctx.fillText(sub.label, sub.x, sub.y - 44);
    }
  }

  // Diver framed date window at 3 o'clock
  if (watchClass === 'diver') {
    ctx.fillStyle = '#080a0e';
    ctx.fillRect(lCx + 190, lCy - 30, 74, 60);
    ctx.strokeStyle = '#D4AF6A';
    ctx.lineWidth = 3.5;
    ctx.strokeRect(lCx + 190, lCy - 30, 74, 60);
    ctx.fillStyle = '#F2F0EB';
    ctx.font = '600 34px "JetBrains Mono", monospace';
    ctx.fillText('25', lCx + 227, lCy + 12);
  }

  ctx.fillStyle = '#8E95A0';
  ctx.font = '500 13px "JetBrains Mono", monospace';
  ctx.fillText('SWISS DEMO CALIBRE', lCx, lCy + 392);

  ctx.restore();
  void cx;
  void cy;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 16;
  return texture;
}

function createBezelTexture(watchClass: WatchClassId): THREE.CanvasTexture | null {
  if (watchClass === 'dress') return null;

  const size = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.save();
  ctx.scale(2, 2);
  const lSize = 1024;
  const cx = lSize / 2;
  const cy = lSize / 2;

  // Glossy ceramic bezel insert base
  const g = ctx.createRadialGradient(cx, cy, lSize * 0.35, cx, cy, lSize * 0.5);
  g.addColorStop(0, '#0b0e14');
  g.addColorStop(1, '#191f2a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, lSize, lSize);

  ctx.save();
  ctx.translate(cx, cy);
  const rMid = lSize * 0.445;

  if (watchClass === 'diver') {
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
      if (i === 0) {
        ctx.beginPath();
        ctx.moveTo(0, -rMid + 24);
        ctx.lineTo(-22, -rMid - 20);
        ctx.lineTo(22, -rMid - 20);
        ctx.closePath();
        ctx.fillStyle = '#D4AF6A';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, -rMid - 4, 8, 0, Math.PI * 2);
        ctx.fillStyle = '#F2F0EB';
        ctx.fill();
        continue;
      }
      if (i % 10 === 0) {
        ctx.save();
        ctx.rotate(a + Math.PI / 2);
        ctx.fillStyle = '#F2F0EB';
        ctx.font = '700 36px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(i), 0, -rMid);
        ctx.restore();
      } else if (i % 5 === 0 || i <= 15) {
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (rMid - 14), Math.sin(a) * (rMid - 14));
        ctx.lineTo(Math.cos(a) * (rMid + 14), Math.sin(a) * (rMid + 14));
        ctx.strokeStyle = i <= 15 ? '#D4AF6A' : '#F2F0EB';
        ctx.lineWidth = i % 5 === 0 ? 5 : 2.5;
        ctx.stroke();
      }
    }
  } else {
    const marks = [
      { deg: 0, text: '500' },
      { deg: 42, text: '400' },
      { deg: 90, text: '300' },
      { deg: 135, text: '240' },
      { deg: 180, text: '180' },
      { deg: 225, text: '140' },
      { deg: 270, text: '100' },
      { deg: 315, text: '75' },
    ];
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (rMid - 16), Math.sin(a) * (rMid - 16));
      ctx.lineTo(Math.cos(a) * (rMid - 3), Math.sin(a) * (rMid - 3));
      ctx.strokeStyle = 'rgba(212,175,106,0.82)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    for (const m of marks) {
      ctx.save();
      ctx.rotate((m.deg * Math.PI) / 180);
      ctx.fillStyle = '#F2F0EB';
      ctx.font = '600 25px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(m.text, 0, -rMid - 4);
      ctx.restore();
    }
  }

  ctx.restore();
  ctx.restore();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 16;
  return texture;
}

export function buildProceduralWatch(
  watchClass: WatchClassId,
  options: BuildWatchOptions = {},
): ProceduralWatchRig {
  const openHeart = options.openHeart ?? false;
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const isDress = watchClass === 'dress';
  const isDiver = watchClass === 'diver';
  const isChrono = watchClass === 'chronograph';

  const caseR = isDress ? 1.38 : isDiver ? 1.54 : 1.48;
  const dialR = isDress ? 1.22 : isDiver ? 1.15 : 1.24;
  const caseDepth = isDress ? 0.36 : isDiver ? 0.52 : 0.48;

  const brushedTex = track(createBrushedSteelTexture());
  const radialSteelTex = track(createRadialSteelTexture());

  const makeSteel = (
    roughness = 0.1,
    color = '#eef2f9',
    finish: 'mirror' | 'brushed' | 'radial' = 'mirror',
  ) =>
    track(
      new THREE.MeshPhysicalMaterial({
        color,
        metalness: 1.0,
        roughness:
          finish === 'mirror' ? roughness : finish === 'radial' ? 0.22 : 0.25,
        map:
          finish === 'brushed'
            ? brushedTex
            : finish === 'radial'
              ? radialSteelTex
              : undefined,
        roughnessMap:
          finish === 'brushed'
            ? brushedTex
            : finish === 'radial'
              ? radialSteelTex
              : undefined,
        bumpMap:
          finish === 'brushed'
            ? brushedTex
            : finish === 'radial'
              ? radialSteelTex
              : undefined,
        bumpScale: finish === 'mirror' ? 0 : 0.022,
        anisotropy: finish === 'mirror' ? 0.15 : 0.85,
        anisotropyRotation: finish === 'brushed' ? Math.PI / 2 : 0,
        clearcoat: finish === 'mirror' ? 0.65 : 0.3,
        clearcoatRoughness: finish === 'mirror' ? 0.05 : 0.14,
        envMapIntensity: finish === 'mirror' ? 2.15 : 1.9,
      }),
    );

  const makeBrass = (roughness = 0.16) =>
    track(
      new THREE.MeshPhysicalMaterial({
        color: '#dfbc74',
        metalness: 0.96,
        roughness,
        anisotropy: 0.5,
        clearcoat: 0.35,
        clearcoatRoughness: 0.08,
        envMapIntensity: 2.0,
      }),
    );

  const genevaTex = track(createGenevaStripesTexture());
  const perlageTex = track(createPerlageTexture());

  const bridgeRhodiumMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#cfd5df',
      map: genevaTex,
      bumpMap: genevaTex,
      bumpScale: 0.015,
      metalness: 0.9,
      roughness: 0.24,
      envMapIntensity: 1.4,
    }),
  );

  const mainplateMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#b8bfcc',
      map: perlageTex,
      bumpMap: perlageTex,
      bumpScale: 0.012,
      metalness: 0.88,
      roughness: 0.28,
      envMapIntensity: 1.3,
    }),
  );

  const bluedSteelMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#254e9c',
      metalness: 0.94,
      roughness: 0.14,
      clearcoat: 0.4,
      envMapIntensity: 1.6,
    }),
  );

  const rubyMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#a81834',
      metalness: 0.08,
      roughness: 0.08,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      emissive: '#4d0815',
      emissiveIntensity: 0.5,
    }),
  );

  // =========================================================================
  // LAYER 5: CASE & BRACELET (Radial-brushed case + mirror chamfers + satin lugs)
  // =========================================================================
  const caseGroup = new THREE.Group();
  const polishedSteel = makeSteel(0.06, '#f4f7fc', 'mirror');
  const radialSteel = makeSteel(0.2, '#dde2ec', 'radial');
  const brushedSteel = makeSteel(0.24, '#d8dde8', 'brushed');

  // Turned caseband profile via LatheGeometry (brushed 904L body + mirror chamfer rings)
  const halfD = caseDepth / 2;
  const caseProfile: THREE.Vector2[] = [
    new THREE.Vector2(dialR - 0.03, -halfD),
    new THREE.Vector2(caseR - 0.1, -halfD),
    new THREE.Vector2(caseR, -halfD + 0.07),
    new THREE.Vector2(caseR + 0.03, 0),
    new THREE.Vector2(caseR, halfD - 0.07),
    new THREE.Vector2(caseR - 0.08, halfD),
    new THREE.Vector2(dialR - 0.02, halfD),
    new THREE.Vector2(dialR - 0.03, -halfD),
  ];
  const caseLatheGeo = track(new THREE.LatheGeometry(caseProfile, 72));
  caseLatheGeo.rotateX(Math.PI / 2);
  caseGroup.add(new THREE.Mesh(caseLatheGeo, isDress ? polishedSteel : radialSteel));

  // Mirror-polished chamfer highlight rings around case top & bottom bevels
  const chamferGeo = track(new THREE.TorusGeometry(caseR - 0.02, 0.018, 12, 72));
  const topChamfer = new THREE.Mesh(chamferGeo, polishedSteel);
  topChamfer.position.z = halfD - 0.035;
  const botChamfer = new THREE.Mesh(chamferGeo, polishedSteel);
  botChamfer.position.z = -halfD + 0.035;
  caseGroup.add(topChamfer, botChamfer);

  // Inner angled rehaut (chapter ring) reflecting dial light
  const rehautGeo = track(
    new THREE.CylinderGeometry(dialR + 0.02, dialR - 0.03, 0.16, 64, 1, true),
  );
  rehautGeo.rotateX(Math.PI / 2);
  const rehautMesh = new THREE.Mesh(rehautGeo, brushedSteel);
  rehautMesh.position.z = halfD - 0.06;
  caseGroup.add(rehautMesh);

  // Stepped caseback
  const casebackGeo = track(
    new THREE.CylinderGeometry(caseR * 0.9, caseR * 0.82, 0.09, 64),
  );
  casebackGeo.rotateX(Math.PI / 2);
  const caseback = new THREE.Mesh(casebackGeo, brushedSteel);
  caseback.position.z = -halfD - 0.04;
  caseGroup.add(caseback);

  // 4 Sculpted curved lugs
  const lugGeo = track(createSculptedLugGeometry(0.28, 0.72, caseDepth * 0.7));
  const lugX = isDress ? 0.63 : isDiver ? 0.76 : 0.72;
  const lugPositions: Array<[number, number, number]> = [
    [-lugX, caseR - 0.22, -0.02],
    [lugX, caseR - 0.22, -0.02],
    [-lugX, -(caseR - 0.22), -0.02],
    [lugX, -(caseR - 0.22), -0.02],
  ];
  for (const [lx, ly, lz] of lugPositions) {
    const lug = new THREE.Mesh(lugGeo, isDress ? polishedSteel : brushedSteel);
    lug.position.set(lx, ly, lz);
    if (ly < 0) lug.rotation.z = Math.PI;
    lug.rotation.z += (lx > 0 ? -1 : 1) * (ly > 0 ? 1 : -1) * 0.12;
    lug.rotation.x = (ly > 0 ? 1 : -1) * 0.14;
    caseGroup.add(lug);
  }

  // Bracelet or textured alligator leather strap
  if (isDress) {
    const leatherBump = track(createLeatherBumpTexture());
    const leatherMat = track(
      new THREE.MeshStandardMaterial({
        color: '#4f3326',
        bumpMap: leatherBump,
        bumpScale: 0.025,
        roughness: 0.65,
        metalness: 0.06,
      }),
    );
    const stitchMat = makeBrass(0.35);
    const strapGeo = track(createRoundedLinkGeometry(1.06, 1.48, 0.12));
    const stitchGeo = track(new THREE.BoxGeometry(0.02, 1.32, 0.165));

    for (const dir of [1, -1]) {
      const strapGroup = new THREE.Group();
      strapGroup.position.set(0, dir * (caseR + 0.96), -0.15);
      strapGroup.rotation.x = dir * 0.2;
      strapGroup.add(new THREE.Mesh(strapGeo, leatherMat));
      for (const sx of [-0.42, 0.42]) {
        const st = new THREE.Mesh(stitchGeo, stitchMat);
        st.position.x = sx;
        strapGroup.add(st);
      }
      caseGroup.add(strapGroup);
    }
  } else {
    const sideLinkGeo = track(createRoundedLinkGeometry(0.35, 0.34, 0.12));
    const midLinkGeo = track(createRoundedLinkGeometry(0.42, 0.34, 0.135));

    for (const dir of [1, -1]) {
      for (let i = 0; i < 4; i++) {
        const y = dir * (caseR + 0.42 + i * 0.37);
        const z = -0.09 - i * 0.095;
        const tilt = dir * (0.1 + i * 0.075);

        const row = new THREE.Group();
        row.position.set(0, y, z);
        row.rotation.x = tilt;

        const left = new THREE.Mesh(sideLinkGeo, brushedSteel);
        left.position.x = -0.41;
        const mid = new THREE.Mesh(midLinkGeo, polishedSteel);
        const right = new THREE.Mesh(sideLinkGeo, brushedSteel);
        right.position.x = 0.41;

        row.add(left, mid, right);
        caseGroup.add(row);
      }
    }
  }
  tagZone(caseGroup, 'case_bracelet');

  // =========================================================================
  // LAYER 4: MECHANICAL MOVEMENT (Geneva stripes, skeleton gears, hairspring)
  // =========================================================================
  const movementGroup = new THREE.Group();
  const brassMat = makeBrass(0.18);

  const mainplateGeo = track(
    new THREE.CylinderGeometry(dialR * 0.95, dialR * 0.95, 0.09, 64),
  );
  mainplateGeo.rotateX(Math.PI / 2);
  const mainplate = new THREE.Mesh(mainplateGeo, mainplateMat);
  mainplate.position.z = -0.04;
  movementGroup.add(mainplate);

  // Upper Geneva-striped 3/4 bridge (cut out around 6 o'clock balance wheel)
  const bridgeShape = new THREE.Shape();
  bridgeShape.absarc(0, 0, dialR * 0.9, -0.35, Math.PI + 0.35, false);
  bridgeShape.quadraticCurveTo(-0.45, -0.05, 0, -0.08);
  bridgeShape.quadraticCurveTo(0.45, -0.05, Math.cos(-0.35) * dialR * 0.9, Math.sin(-0.35) * dialR * 0.9);
  bridgeShape.closePath();

  const bridgeGeo = track(
    new THREE.ExtrudeGeometry(bridgeShape, {
      depth: 0.065,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.015,
      bevelSegments: 3,
      curveSegments: 32,
    }),
  );
  const bridgeMesh = new THREE.Mesh(bridgeGeo, bridgeRhodiumMat);
  bridgeMesh.position.z = 0.02;
  movementGroup.add(bridgeMesh);

  // Skeletonized brass center gear
  const centerGear = new THREE.Mesh(
    track(createGearGeometry(30, 0.38, 0.32, 0.07, 0.042, 5)),
    brassMat,
  );
  centerGear.position.set(0.0, 0.06, 0.055);
  movementGroup.add(centerGear);

  // Escape wheel
  const escapeWheel = new THREE.Mesh(
    track(createGearGeometry(15, 0.24, 0.18, 0.045, 0.036, 4)),
    brassMat,
  );
  escapeWheel.position.set(0.46, -0.24, 0.072);
  movementGroup.add(escapeWheel);

  // Mainspring barrel
  const barrel = new THREE.Mesh(
    track(createGearGeometry(40, 0.44, 0.4, 0.09, 0.055, 0)),
    brushedSteel,
  );
  barrel.position.set(-0.38, 0.38, 0.055);
  movementGroup.add(barrel);

  // Oscillating balance wheel centered at 6 o'clock (0, -0.52) so Open-Heart shows it cleanly!
  const balancePos: [number, number, number] = openHeart
    ? [0, -0.5, 0.085]
    : [-0.36, -0.44, 0.085];

  const balanceWheel = new THREE.Group();
  balanceWheel.position.set(balancePos[0], balancePos[1], balancePos[2]);

  const rimGeo = track(new THREE.TorusGeometry(0.32, 0.028, 14, 48));
  balanceWheel.add(new THREE.Mesh(rimGeo, brassMat));

  // Micro timing weights around balance rim
  const weightGeo = track(new THREE.CylinderGeometry(0.018, 0.018, 0.045, 10));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const w = new THREE.Mesh(weightGeo, polishedSteel);
    w.position.set(Math.cos(a) * 0.34, Math.sin(a) * 0.34, 0);
    w.rotation.z = a + Math.PI / 2;
    balanceWheel.add(w);
  }

  // Three delicate balance spokes
  const spokeGeo = track(new THREE.BoxGeometry(0.62, 0.026, 0.018));
  for (let i = 0; i < 3; i++) {
    const sp = new THREE.Mesh(spokeGeo, brassMat);
    sp.rotation.z = (i * Math.PI) / 3;
    balanceWheel.add(sp);
  }

  // Real 3D spiral hairspring (blued steel)
  const hairspring = new THREE.Mesh(
    track(createHairspringGeometry(4, 0.04, 0.19)),
    bluedSteelMat,
  );
  hairspring.position.z = 0.022;
  balanceWheel.add(hairspring);
  movementGroup.add(balanceWheel);

  // Balance cock bridge arching over the balance wheel
  const cockGeo = track(new THREE.BoxGeometry(0.56, 0.09, 0.032));
  const cock = new THREE.Mesh(cockGeo, bridgeRhodiumMat);
  cock.position.set(balancePos[0] + 0.16, balancePos[1], balancePos[2] + 0.042);
  movementGroup.add(cock);

  // Synthetic ruby jewels in brass chatons
  const jewelGeo = track(new THREE.CylinderGeometry(0.056, 0.056, 0.038, 20));
  jewelGeo.rotateX(Math.PI / 2);
  const chatonGeo = track(new THREE.TorusGeometry(0.064, 0.015, 10, 24));
  const jewelCoords: Array<[number, number, number]> = [
    [balancePos[0], balancePos[1], balancePos[2] + 0.052],
    [0.0, 0.06, 0.105],
    [0.46, -0.24, 0.105],
    [-0.38, 0.38, 0.102],
    [0.36, 0.42, 0.1],
  ];
  for (const [jx, jy, jz] of jewelCoords) {
    const jewel = new THREE.Mesh(jewelGeo, rubyMat);
    jewel.position.set(jx, jy, jz);
    const chaton = new THREE.Mesh(chatonGeo, brassMat);
    chaton.position.set(jx, jy, jz + 0.008);
    movementGroup.add(jewel, chaton);
  }

  // Blued steel movement screws with slot lines
  const screwGeo = track(new THREE.CylinderGeometry(0.042, 0.042, 0.032, 16));
  screwGeo.rotateX(Math.PI / 2);
  for (const [sx, sy] of [
    [-0.72, 0.12],
    [0.68, 0.28],
    [0.14, 0.72],
    [balancePos[0] + 0.38, balancePos[1]],
  ]) {
    const screw = new THREE.Mesh(screwGeo, bluedSteelMat);
    screw.position.set(sx, sy, 0.105);
    movementGroup.add(screw);
  }
  tagZone(movementGroup, 'movement');

  // =========================================================================
  // LAYER 3: DIAL & HANDS (Faceted Dauphine/Sword hands + optional Open-Heart)
  // =========================================================================
  const dialGroup = new THREE.Group();
  const dialTex = track(createDialTexture(watchClass, openHeart));
  const dialPlateMat = track(
    new THREE.MeshPhysicalMaterial({
      map: dialTex,
      metalness: 0.25,
      roughness: 0.36,
      clearcoat: 0.35,
      clearcoatRoughness: 0.2,
    }),
  );

  if (openHeart) {
    // Dial shape with circular exhibition aperture at 6 o'clock showing the live balance wheel
    const dialShape = new THREE.Shape();
    dialShape.absarc(0, 0, dialR, 0, Math.PI * 2, false);
    const aperture = new THREE.Path();
    aperture.absarc(0, -0.5, 0.36, 0, Math.PI * 2, true);
    dialShape.holes.push(aperture);

    const dialGeo = track(
      new THREE.ExtrudeGeometry(dialShape, {
        depth: 0.036,
        bevelEnabled: false,
        curveSegments: 64,
      }),
    );
    // Normalize Planar UVs to [0..1] so dialTex maps upright & centered
    const posAttr = dialGeo.attributes.position;
    const uvAttr = dialGeo.attributes.uv;
    for (let i = 0; i < posAttr.count; i++) {
      const px = posAttr.getX(i);
      const py = posAttr.getY(i);
      uvAttr.setXY(i, px / (dialR * 2) + 0.5, py / (dialR * 2) + 0.5);
    }
    uvAttr.needsUpdate = true;
    dialGeo.translate(0, 0, -0.018);
    dialGroup.add(new THREE.Mesh(dialGeo, dialPlateMat));

    // Polished brass bezel frame around the Open-Heart window
    const heartRing = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.365, 0.022, 12, 48)),
      brassMat,
    );
    heartRing.position.set(0, -0.5, 0.024);
    dialGroup.add(heartRing);
  } else {
    const dialEdgeGeo = track(
      new THREE.CylinderGeometry(dialR, dialR, 0.04, 64),
    );
    dialEdgeGeo.rotateX(Math.PI / 2);
    dialGroup.add(new THREE.Mesh(dialEdgeGeo, makeSteel(0.4, '#1b1e24')));

    const dialFace = new THREE.Mesh(
      track(new THREE.CircleGeometry(dialR, 64)),
      dialPlateMat,
    );
    dialFace.position.z = 0.022;
    dialGroup.add(dialFace);
  }

  // Applied 3D faceted indices
  const indexMat = isDress ? makeBrass(0.14) : polishedSteel;
  const lumeMat = track(
    new THREE.MeshStandardMaterial({
      color: '#ece9da',
      emissive: '#9dc6a8',
      emissiveIntensity: 0.3,
      roughness: 0.25,
    }),
  );

  const batonGeo = track(createFacetedHandGeometry(0.18, 0.01, 0.052, 0.022));
  const diverDotGeo = track(new THREE.CylinderGeometry(0.062, 0.062, 0.03, 24));
  diverDotGeo.rotateX(Math.PI / 2);
  const diverDotRing = track(new THREE.TorusGeometry(0.066, 0.012, 8, 24));

  for (let i = 0; i < 12; i++) {
    if (isDiver && i === 3) continue;
    if (openHeart && i === 6) continue;
    const angle = (i / 12) * Math.PI * 2;
    const r = dialR * 0.81;
    const x = Math.sin(angle) * r;
    const y = Math.cos(angle) * r;

    if (isDiver && i !== 0 && i !== 6 && i !== 9) {
      const dot = new THREE.Mesh(diverDotGeo, lumeMat);
      dot.position.set(x, y, 0.03);
      const ring = new THREE.Mesh(diverDotRing, polishedSteel);
      ring.position.set(x, y, 0.034);
      dialGroup.add(dot, ring);
    } else {
      const idxMesh = new THREE.Mesh(batonGeo, isDiver ? lumeMat : indexMat);
      idxMesh.position.set(x, y, 0.032);
      idxMesh.rotation.z = -angle + Math.PI;
      if (i === 0) idxMesh.scale.set(1.35, 1.12, 1);
      dialGroup.add(idxMesh);
    }
  }

  // 3D metallic subdial rings & mini hands for Chronograph
  if (isChrono) {
    const subRingGeo = track(new THREE.TorusGeometry(dialR * 0.185, 0.014, 10, 40));
    const subHandGeo = track(createFacetedHandGeometry(dialR * 0.15, 0.03, 0.022, 0.01));
    const subCoords: Array<[number, number, number]> = [
      [-dialR * 0.355, -0.01, -0.4],
      [dialR * 0.355, -0.01, 0.9],
      ...(openHeart ? [] : [[0, -dialR * 0.36, 0.2] as [number, number, number]]),
    ];
    for (const [sx, sy, rot] of subCoords) {
      const sRing = new THREE.Mesh(subRingGeo, makeBrass(0.16));
      sRing.position.set(sx, sy, 0.026);
      const sHand = new THREE.Mesh(subHandGeo, polishedSteel);
      sHand.position.set(sx, sy, 0.038);
      sHand.rotation.z = rot;
      dialGroup.add(sRing, sHand);
    }
  }

  // Faceted Dauphine / Sword hands with luminous inlays
  const handMat = isDress ? makeBrass(0.1) : polishedSteel;
  const secondsMat = isChrono ? makeBrass(0.14) : handMat;

  const hourHand = new THREE.Group();
  hourHand.add(
    new THREE.Mesh(
      track(
        createFacetedHandGeometry(
          dialR * 0.56,
          0.16,
          isDiver ? 0.11 : 0.088,
          0.024,
        ),
      ),
      handMat,
    ),
  );
  if (!isDress) {
    const hourLume = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.032, dialR * 0.34, 0.012)),
      lumeMat,
    );
    hourLume.position.set(0, dialR * 0.28, 0.018);
    hourHand.add(hourLume);
  }
  hourHand.position.z = 0.056;
  hourHand.rotation.z = 0.92;
  dialGroup.add(hourHand);

  const minuteHand = new THREE.Group();
  minuteHand.add(
    new THREE.Mesh(
      track(
        createFacetedHandGeometry(
          dialR * 0.82,
          0.2,
          isDiver ? 0.09 : 0.072,
          0.022,
        ),
      ),
      handMat,
    ),
  );
  if (!isDress) {
    const minLume = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.026, dialR * 0.5, 0.012)),
      lumeMat,
    );
    minLume.position.set(0, dialR * 0.42, 0.017);
    minuteHand.add(minLume);
  }
  minuteHand.position.z = 0.088;
  minuteHand.rotation.z = -0.98;
  dialGroup.add(minuteHand);

  const secondsHand = new THREE.Group();
  secondsHand.add(
    new THREE.Mesh(
      track(createFacetedHandGeometry(dialR * 0.9, 0.28, 0.024, 0.014)),
      secondsMat,
    ),
  );
  if (isChrono) {
    const rubyTip = new THREE.Mesh(
      track(createFacetedHandGeometry(0.16, 0, 0.048, 0.018)),
      rubyMat,
    );
    rubyTip.position.y = dialR * 0.72;
    secondsHand.add(rubyTip);
  }
  secondsHand.position.z = 0.118;
  dialGroup.add(secondsHand);

  // Polished center pinion cap
  const pinion = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.068, 0.078, 0.095, 24)).rotateX(
      Math.PI / 2,
    ),
    handMat,
  );
  pinion.position.z = 0.092;
  dialGroup.add(pinion);
  tagZone(dialGroup, 'dial');

  // =========================================================================
  // LAYER 2: BEZEL & CROWN (Stepped / Coin-edge knurling + Mirror Rim + Pushers)
  // =========================================================================
  const bezelGroup = new THREE.Group();
  const bezelMetal = makeSteel(
    isDress ? 0.06 : 0.14,
    '#eef2f9',
    isDress ? 'mirror' : 'radial',
  );

  // Stepped bevelled bezel profile via LatheGeometry
  const bezelH = isDress ? 0.12 : 0.17;
  const bezelProfile: THREE.Vector2[] = [
    new THREE.Vector2(dialR - 0.01, -bezelH / 2),
    new THREE.Vector2(caseR * 0.99, -bezelH / 2),
    new THREE.Vector2(caseR * 0.99, bezelH * 0.15),
    new THREE.Vector2(caseR * 0.94, bezelH / 2),
    new THREE.Vector2(dialR + 0.02, bezelH / 2),
    new THREE.Vector2(dialR - 0.01, bezelH * 0.2),
    new THREE.Vector2(dialR - 0.01, -bezelH / 2),
  ];
  const bezelLathe = track(new THREE.LatheGeometry(bezelProfile, 72));
  bezelLathe.rotateX(Math.PI / 2);
  bezelGroup.add(new THREE.Mesh(bezelLathe, bezelMetal));

  // Coin-edge fluted bezel grip teeth on Diver
  if (isDiver) {
    const notchGeo = track(new THREE.BoxGeometry(0.036, 0.045, bezelH * 0.72));
    const notches = 60;
    for (let i = 0; i < notches; i++) {
      const a = (i / notches) * Math.PI * 2;
      const notch = new THREE.Mesh(notchGeo, bezelMetal);
      notch.position.set(
        Math.cos(a) * (caseR * 0.995),
        Math.sin(a) * (caseR * 0.995),
        -0.01,
      );
      notch.rotation.z = a;
      bezelGroup.add(notch);
    }
  }

  // Glossy ceramic insert ring
  const bezelTex = createBezelTexture(watchClass);
  if (bezelTex) {
    track(bezelTex);
    const insertGeo = track(
      new THREE.RingGeometry(dialR + 0.015, caseR * 0.94, 72),
    );
    const insertMat = track(
      new THREE.MeshPhysicalMaterial({
        map: bezelTex,
        metalness: 0.25,
        roughness: 0.12,
        clearcoat: 1,
        clearcoatRoughness: 0.06,
      }),
    );
    const insertMesh = new THREE.Mesh(insertGeo, insertMat);
    insertMesh.position.z = bezelH / 2 + 0.004;
    bezelGroup.add(insertMesh);
  }

  // Knurled winding crown at 3 o'clock
  const crownGroup = new THREE.Group();
  crownGroup.position.set(caseR + 0.12, 0, -0.06);
  const crownR = isDiver ? 0.18 : 0.145;
  const crownCore = new THREE.Mesh(
    track(new THREE.CylinderGeometry(crownR, crownR, 0.22, 24)).rotateZ(
      Math.PI / 2,
    ),
    bezelMetal,
  );
  crownGroup.add(crownCore);
  const crownRidgeGeo = track(new THREE.BoxGeometry(0.21, 0.02, 0.025));
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const ridge = new THREE.Mesh(crownRidgeGeo, bezelMetal);
    ridge.position.set(0, Math.cos(a) * crownR, Math.sin(a) * crownR);
    ridge.rotation.x = a;
    crownGroup.add(ridge);
  }
  bezelGroup.add(crownGroup);

  if (isDiver) {
    const guardGeo = track(createSculptedLugGeometry(0.22, 0.34, 0.24));
    for (const dir of [1, -1]) {
      const guard = new THREE.Mesh(guardGeo, bezelMetal);
      guard.position.set(caseR - 0.1, dir * 0.28, -0.06);
      guard.rotation.z = dir > 0 ? -Math.PI / 2 - 0.3 : -Math.PI / 2 + 0.3;
      bezelGroup.add(guard);
    }
  }

  if (isChrono) {
    const pusherStemGeo = track(
      new THREE.CylinderGeometry(0.065, 0.065, 0.18, 20),
    ).rotateZ(Math.PI / 2);
    const pusherCapGeo = track(
      new THREE.CylinderGeometry(0.115, 0.105, 0.1, 24),
    ).rotateZ(Math.PI / 2);

    for (const deg of [30, -30]) {
      const rad = (deg * Math.PI) / 180;
      const pGroup = new THREE.Group();
      pGroup.position.set(
        Math.cos(rad) * (caseR + 0.06),
        Math.sin(rad) * (caseR + 0.06),
        -0.06,
      );
      pGroup.rotation.z = rad;
      pGroup.add(new THREE.Mesh(pusherStemGeo, bezelMetal));
      const cap = new THREE.Mesh(pusherCapGeo, bezelMetal);
      cap.position.x = 0.11;
      pGroup.add(cap);
      bezelGroup.add(pGroup);
    }
  }
  tagZone(bezelGroup, 'bezel');

  // =========================================================================
  // LAYER 1: DOMED ANTI-REFLECTIVE SAPPHIRE CRYSTAL
  // =========================================================================
  const crystalGroup = new THREE.Group();
  const domePoints: THREE.Vector2[] = [];
  const domeR = dialR + 0.015;
  const domeH = isDress ? 0.18 : 0.14;
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const r = domeR * Math.sin((t * Math.PI) / 2);
    const y = domeH * Math.cos((t * Math.PI) / 2);
    domePoints.push(new THREE.Vector2(r, y));
  }
  const crystalGeo = track(new THREE.LatheGeometry(domePoints, 64));
  crystalGeo.rotateX(Math.PI / 2);

  const crystalMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#d8ecff',
      metalness: 0.02,
      roughness: 0.03,
      transparent: true,
      opacity: 0.22,
      reflectivity: 1,
      ior: 1.77, // real sapphire refractive index
      clearcoat: 1,
      clearcoatRoughness: 0.03,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  crystalGroup.add(new THREE.Mesh(crystalGeo, crystalMat));

  // Subtle blue AR edge sheen ring
  const gasketGeo = track(new THREE.TorusGeometry(domeR, 0.022, 12, 72));
  const gasketMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#7fb2e5',
      metalness: 0.4,
      roughness: 0.15,
      transparent: true,
      opacity: 0.52,
    }),
  );
  crystalGroup.add(new THREE.Mesh(gasketGeo, gasketMat));
  tagZone(crystalGroup, 'crystal');

  // =========================================================================
  // ASSEMBLE & EXPLODED OFFSETS
  // =========================================================================
  const assembledZ: Record<ZoneId, number> = {
    case_bracelet: -0.1,
    movement: -0.05,
    dial: 0.09,
    bezel: 0.21,
    crystal: 0.29,
  };

  const explodedZ: Record<ZoneId, number> = {
    case_bracelet: -1.48,
    movement: -0.62,
    dial: 0.22,
    bezel: 1.0,
    crystal: 1.75,
  };

  const layers: Record<ZoneId, THREE.Group> = {
    case_bracelet: caseGroup,
    movement: movementGroup,
    dial: dialGroup,
    bezel: bezelGroup,
    crystal: crystalGroup,
  };

  (Object.keys(layers) as ZoneId[]).forEach((zoneId) => {
    layers[zoneId].position.z = assembledZ[zoneId];
    root.add(layers[zoneId]);
  });

  return {
    root,
    layers,
    animated: {
      balanceWheel,
      escapeWheel,
      centerGear,
      secondsHand,
      minuteHand,
      hourHand,
    },
    assembledZ,
    explodedZ,
    dispose: () => {
      for (const item of disposables) {
        item.dispose();
      }
    },
  };
}
