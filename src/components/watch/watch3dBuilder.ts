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
  /** Base Z offsets (assembled) and exploded Z offsets per layer */
  assembledZ: Record<ZoneId, number>;
  explodedZ: Record<ZoneId, number>;
  dispose: () => void;
}

/**
 * Generates an in-memory studio environment map for metallic steel, brass, and sapphire reflections.
 */
export function createStudioEnvironment(
  renderer: THREE.WebGLRenderer,
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#090a0d');

  // Overhead warm watchmaker bench lamp
  const topLight = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 14),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.25, 1.95) }),
  );
  topLight.position.set(0, 7, 3);
  topLight.lookAt(0, 0, 0);
  envScene.add(topLight);

  // Cool silver-blue rim softbox on left
  const leftSoftbox = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.3, 1.5, 1.9) }),
  );
  leftSoftbox.position.set(-8, 2, 4);
  leftSoftbox.lookAt(0, 0, 0);
  envScene.add(leftSoftbox);

  // Warm brass accent card on right
  const rightCard = new THREE.Mesh(
    new THREE.PlaneGeometry(7, 10),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.1, 1.65, 1.0) }),
  );
  rightCard.position.set(8, -1, 4);
  rightCard.lookAt(0, 0, 0);
  envScene.add(rightCard);

  // Back rim strip
  const backStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 4),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.1, 1.15, 1.25) }),
  );
  backStrip.position.set(0, 5, -7);
  backStrip.lookAt(0, 0, 0);
  envScene.add(backStrip);

  const rt = pmrem.fromScene(envScene, 0.04);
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

function createGearGeometry(
  teeth: number,
  outerR: number,
  rootR: number,
  boreR: number,
  depth: number,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const step = (Math.PI * 2) / teeth;

  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.22;
    const a2 = a0 + step * 0.48;
    const a3 = a0 + step * 0.72;

    const p0x = Math.cos(a0) * rootR;
    const p0y = Math.sin(a0) * rootR;
    if (i === 0) shape.moveTo(p0x, p0y);
    else shape.lineTo(p0x, p0y);

    shape.lineTo(Math.cos(a1) * outerR, Math.sin(a1) * outerR);
    shape.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
    shape.lineTo(Math.cos(a3) * rootR, Math.sin(a3) * rootR);
  }
  shape.closePath();

  if (boreR > 0.01) {
    const hole = new THREE.Path();
    hole.absarc(0, 0, boreR, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: depth * 0.12,
    bevelSize: depth * 0.1,
    bevelSegments: 1,
    curveSegments: 16,
  });
  geo.center();
  return geo;
}

function createDialTexture(watchClass: WatchClassId): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  // Base dial finish
  const grad = ctx.createRadialGradient(cx, cy - 80, 40, cx, cy, size * 0.52);
  if (watchClass === 'dress') {
    grad.addColorStop(0, '#272a32');
    grad.addColorStop(0.55, '#17191f');
    grad.addColorStop(1, '#0d0f13');
  } else if (watchClass === 'diver') {
    grad.addColorStop(0, '#161e29');
    grad.addColorStop(0.6, '#0f141c');
    grad.addColorStop(1, '#090c11');
  } else {
    grad.addColorStop(0, '#1f2228');
    grad.addColorStop(0.65, '#13151a');
    grad.addColorStop(1, '#0a0b0e');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle radial sunburst streaks
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 180; i++) {
    ctx.rotate((Math.PI * 2) / 180);
    ctx.fillStyle =
      i % 2 === 0 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.02)';
    ctx.fillRect(0, -1.5, size * 0.49, 3);
  }
  ctx.restore();

  // Outer minute track
  ctx.save();
  ctx.translate(cx, cy);
  const trackR = size * 0.44;
  for (let i = 0; i < 60; i++) {
    const angle = (i / 60) * Math.PI * 2 - Math.PI / 2;
    const isMajor = i % 5 === 0;
    const r0 = trackR - (isMajor ? 18 : 10);
    const r1 = trackR;
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * r0, Math.sin(angle) * r0);
    ctx.lineTo(Math.cos(angle) * r1, Math.sin(angle) * r1);
    ctx.strokeStyle = isMajor ? 'rgba(242,240,235,0.75)' : 'rgba(142,149,160,0.45)';
    ctx.lineWidth = isMajor ? 3 : 1.6;
    ctx.stroke();
  }
  ctx.restore();

  // Brand signature
  ctx.fillStyle = '#F2F0EB';
  ctx.font = '600 34px "Cormorant Garamond", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('CALIBRE', cx, cy - 155);

  ctx.fillStyle = '#D4AF6A';
  ctx.font = '500 15px "JetBrains Mono", monospace';
  ctx.fillText(
    watchClass === 'dress'
      ? 'GENÈVE · AUTOMATIC'
      : watchClass === 'diver'
        ? '300M / 1000FT · CHRONOMETER'
        : 'TACHYMÈTRE · CALIBRE 321',
    cx,
    cy - 125,
  );

  // Chronograph recessed subdials at 9, 3, 6
  if (watchClass === 'chronograph') {
    const subs = [
      { x: cx - 175, y: cy + 8, label: '60' },
      { x: cx + 175, y: cy + 8, label: '30' },
      { x: cx, y: cy + 178, label: '12' },
    ];
    for (const sub of subs) {
      ctx.beginPath();
      ctx.arc(sub.x, sub.y, 92, 0, Math.PI * 2);
      ctx.fillStyle = '#0d0f13';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(212, 175, 106, 0.45)';
      ctx.stroke();

      // Concentric snailed rings
      for (let r = 24; r <= 78; r += 12) {
        ctx.beginPath();
        ctx.arc(sub.x, sub.y, r, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,255,255,0.04)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Subdial ticks
      for (let t = 0; t < 12; t++) {
        const a = (t / 12) * Math.PI * 2 - Math.PI / 2;
        ctx.beginPath();
        ctx.moveTo(sub.x + Math.cos(a) * 68, sub.y + Math.sin(a) * 68);
        ctx.lineTo(sub.x + Math.cos(a) * 84, sub.y + Math.sin(a) * 84);
        ctx.strokeStyle = 'rgba(242,240,235,0.65)';
        ctx.lineWidth = t % 3 === 0 ? 2.8 : 1.4;
        ctx.stroke();
      }

      ctx.fillStyle = '#8E95A0';
      ctx.font = '500 18px "JetBrains Mono", monospace';
      ctx.fillText(sub.label, sub.x, sub.y - 44);
    }
  }

  // Diver date window at 3 o'clock
  if (watchClass === 'diver') {
    ctx.fillStyle = '#0a0c10';
    ctx.fillRect(cx + 185, cy - 28, 72, 56);
    ctx.strokeStyle = '#D4AF6A';
    ctx.lineWidth = 3;
    ctx.strokeRect(cx + 185, cy - 28, 72, 56);
    ctx.fillStyle = '#F2F0EB';
    ctx.font = '600 32px "JetBrains Mono", monospace';
    ctx.fillText('25', cx + 221, cy + 11);
  }

  // Swiss bottom mark
  ctx.fillStyle = '#8E95A0';
  ctx.font = '500 13px "JetBrains Mono", monospace';
  ctx.fillText('DEMO CALIBRE', cx, cy + 370);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function createBezelTexture(watchClass: WatchClassId): THREE.CanvasTexture | null {
  if (watchClass === 'dress') return null;

  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.fillStyle = watchClass === 'diver' ? '#12161e' : '#141519';
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.translate(cx, cy);
  const rMid = size * 0.445;

  if (watchClass === 'diver') {
    // 60-minute dive markings
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
      if (i === 0) {
        // Lume triangle at 12
        ctx.save();
        ctx.rotate(0);
        ctx.beginPath();
        ctx.moveTo(0, -rMid + 24);
        ctx.lineTo(-22, -rMid - 20);
        ctx.lineTo(22, -rMid - 20);
        ctx.closePath();
        ctx.fillStyle = '#D4AF6A';
        ctx.fill();
        ctx.restore();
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
    // Tachymeter markings
    const marks = [
      { deg: 0, text: '500' },
      { deg: 45, text: '400' },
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
      ctx.moveTo(Math.cos(a) * (rMid - 14), Math.sin(a) * (rMid - 14));
      ctx.lineTo(Math.cos(a) * (rMid - 2), Math.sin(a) * (rMid - 2));
      ctx.strokeStyle = 'rgba(242,240,235,0.65)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    for (const m of marks) {
      ctx.save();
      ctx.rotate((m.deg * Math.PI) / 180);
      ctx.fillStyle = '#F2F0EB';
      ctx.font = '600 26px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(m.text, 0, -rMid - 4);
      ctx.restore();
    }
  }

  ctx.restore();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function buildProceduralWatch(watchClass: WatchClassId): ProceduralWatchRig {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const isDress = watchClass === 'dress';
  const isDiver = watchClass === 'diver';
  const isChrono = watchClass === 'chronograph';

  // Proportions scaled cleanly in Three.js world units (case radius ~1.35..1.52)
  const caseR = isDress ? 1.36 : isDiver ? 1.52 : 1.46;
  const dialR = isDress ? 1.2 : isDiver ? 1.14 : 1.22;
  const caseDepth = isDress ? 0.34 : isDiver ? 0.5 : 0.46;

  // Shared PBR materials (cloned per layer where needed so highlight stays isolated)
  const makeSteel = (roughness = 0.22, color = '#d6dae2') =>
    track(
      new THREE.MeshStandardMaterial({
        color,
        metalness: 0.92,
        roughness,
        envMapIntensity: 1.35,
      }),
    );

  const makeBrass = (roughness = 0.24) =>
    track(
      new THREE.MeshStandardMaterial({
        color: '#d4af6a',
        metalness: 0.88,
        roughness,
        envMapIntensity: 1.4,
      }),
    );

  const makeRhodium = () =>
    track(
      new THREE.MeshStandardMaterial({
        color: '#aeb5c2',
        metalness: 0.85,
        roughness: 0.32,
        envMapIntensity: 1.2,
      }),
    );

  const rubyMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#9e1b32',
      metalness: 0.1,
      roughness: 0.12,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
      emissive: '#3a0610',
      emissiveIntensity: 0.35,
    }),
  );

  // =========================================================================
  // LAYER 5: CASE & BRACELET
  // =========================================================================
  const caseGroup = new THREE.Group();
  const caseSteel = makeSteel(isDress ? 0.14 : 0.28);
  const caseDarkSteel = makeSteel(0.38, '#9098a6');

  // Outer case barrel (hollow ring wall)
  const caseOuterShape = new THREE.Shape();
  caseOuterShape.absarc(0, 0, caseR, 0, Math.PI * 2, false);
  const caseInnerHole = new THREE.Path();
  caseInnerHole.absarc(0, 0, dialR - 0.04, 0, Math.PI * 2, true);
  caseOuterShape.holes.push(caseInnerHole);

  const caseBodyGeo = track(
    new THREE.ExtrudeGeometry(caseOuterShape, {
      depth: caseDepth,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.035,
      bevelSegments: 3,
      curveSegments: 64,
    }),
  );
  caseBodyGeo.center();
  caseGroup.add(new THREE.Mesh(caseBodyGeo, caseSteel));

  // Caseback plate
  const casebackGeo = track(
    new THREE.CylinderGeometry(caseR * 0.94, caseR * 0.88, 0.08, 64),
  );
  casebackGeo.rotateX(Math.PI / 2);
  const casebackMesh = new THREE.Mesh(casebackGeo, caseDarkSteel);
  casebackMesh.position.z = -caseDepth / 2 - 0.03;
  caseGroup.add(casebackMesh);

  // 4 Sculpted lugs
  const lugGeo = track(new THREE.BoxGeometry(0.24, 0.72, caseDepth * 0.78));
  const lugX = isDress ? 0.64 : isDiver ? 0.76 : 0.72;
  const lugY = caseR + 0.16;
  const lugPositions: Array<[number, number, number]> = [
    [-lugX, lugY, -0.02],
    [lugX, lugY, -0.02],
    [-lugX, -lugY, -0.02],
    [lugX, -lugY, -0.02],
  ];
  for (const [lx, ly, lz] of lugPositions) {
    const lug = new THREE.Mesh(lugGeo, caseSteel);
    lug.position.set(lx, ly, lz);
    lug.rotation.z = (lx > 0 ? -1 : 1) * (ly > 0 ? 1 : -1) * 0.14;
    caseGroup.add(lug);
  }

  // Bracelet or leather strap (top & bottom)
  if (isDress) {
    const leatherMat = track(
      new THREE.MeshStandardMaterial({
        color: '#4a3125',
        roughness: 0.72,
        metalness: 0.06,
      }),
    );
    const stitchMat = track(
      new THREE.MeshStandardMaterial({
        color: '#b89456',
        roughness: 0.5,
        metalness: 0.25,
      }),
    );
    const strapGeo = track(new THREE.BoxGeometry(1.04, 1.48, 0.16));
    const stitchGeo = track(new THREE.BoxGeometry(0.025, 1.32, 0.172));
    for (const dir of [1, -1]) {
      const strapGroup = new THREE.Group();
      strapGroup.position.set(0, dir * (caseR + 0.98), -0.14);
      strapGroup.rotation.x = dir * 0.18;
      strapGroup.add(new THREE.Mesh(strapGeo, leatherMat));
      for (const sx of [-0.42, 0.42]) {
        const stitch = new THREE.Mesh(stitchGeo, stitchMat);
        stitch.position.x = sx;
        strapGroup.add(stitch);
      }
      caseGroup.add(strapGroup);
    }
  } else {
    const linkCenterMat = makeSteel(0.16, '#dde1e8');
    const linkSideMat = makeSteel(0.32, '#bcc2ce');
    const sideLinkGeo = track(new THREE.BoxGeometry(0.34, 0.34, 0.16));
    const midLinkGeo = track(new THREE.BoxGeometry(0.42, 0.34, 0.17));

    for (const dir of [1, -1]) {
      for (let i = 0; i < 4; i++) {
        const y = dir * (caseR + 0.42 + i * 0.38);
        const z = -0.08 - i * 0.085;
        const tilt = dir * (0.08 + i * 0.06);

        const linkRow = new THREE.Group();
        linkRow.position.set(0, y, z);
        linkRow.rotation.x = tilt;

        const left = new THREE.Mesh(sideLinkGeo, linkSideMat);
        left.position.x = -0.4;
        const mid = new THREE.Mesh(midLinkGeo, linkCenterMat);
        const right = new THREE.Mesh(sideLinkGeo, linkSideMat);
        right.position.x = 0.4;

        linkRow.add(left, mid, right);
        caseGroup.add(linkRow);
      }
    }
  }
  tagZone(caseGroup, 'case_bracelet');

  // =========================================================================
  // LAYER 4: MECHANICAL MOVEMENT (Calibre inside)
  // =========================================================================
  const movementGroup = new THREE.Group();
  const rhodiumMat = makeRhodium();
  const brassMat = makeBrass(0.22);
  const bluedSteelMat = track(
    new THREE.MeshStandardMaterial({
      color: '#2b4f8c',
      metalness: 0.9,
      roughness: 0.2,
    }),
  );

  // Mainplate
  const mainplateGeo = track(
    new THREE.CylinderGeometry(dialR * 0.94, dialR * 0.94, 0.1, 48),
  );
  mainplateGeo.rotateX(Math.PI / 2);
  const mainplate = new THREE.Mesh(mainplateGeo, rhodiumMat);
  mainplate.position.z = -0.04;
  movementGroup.add(mainplate);

  // Upper 3/4 bridge plate
  const bridgeShape = new THREE.Shape();
  bridgeShape.absarc(0, 0, dialR * 0.88, -0.35, Math.PI * 1.15, false);
  bridgeShape.lineTo(-0.25, -0.1);
  bridgeShape.lineTo(0.25, -0.35);
  bridgeShape.closePath();
  const bridgeGeo = track(
    new THREE.ExtrudeGeometry(bridgeShape, {
      depth: 0.06,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2,
    }),
  );
  const bridgeMesh = new THREE.Mesh(bridgeGeo, rhodiumMat);
  bridgeMesh.position.z = 0.02;
  movementGroup.add(bridgeMesh);

  // Center brass gear train wheel
  const centerGear = new THREE.Mesh(
    track(createGearGeometry(28, 0.36, 0.3, 0.08, 0.045)),
    brassMat,
  );
  centerGear.position.set(0.02, 0.05, 0.06);
  movementGroup.add(centerGear);

  // Escape wheel (brass)
  const escapeWheel = new THREE.Mesh(
    track(createGearGeometry(15, 0.22, 0.16, 0.05, 0.04)),
    brassMat,
  );
  escapeWheel.position.set(0.46, -0.22, 0.075);
  movementGroup.add(escapeWheel);

  // Mainspring barrel
  const barrel = new THREE.Mesh(
    track(createGearGeometry(36, 0.42, 0.38, 0.1, 0.06)),
    makeSteel(0.25, '#c5cbd6'),
  );
  barrel.position.set(-0.36, 0.34, 0.055);
  movementGroup.add(barrel);

  // Oscillating balance wheel assembly
  const balanceWheel = new THREE.Group();
  balanceWheel.position.set(-0.36, -0.42, 0.09);

  const rimGeo = track(new THREE.TorusGeometry(0.32, 0.032, 12, 40));
  balanceWheel.add(new THREE.Mesh(rimGeo, brassMat));

  const spokeGeo = track(new THREE.BoxGeometry(0.62, 0.035, 0.022));
  balanceWheel.add(new THREE.Mesh(spokeGeo, brassMat));
  const spoke2 = new THREE.Mesh(spokeGeo, brassMat);
  spoke2.rotation.z = Math.PI / 2;
  balanceWheel.add(spoke2);

  // Hairspring coil (blued steel)
  const hairspringGeo = track(new THREE.TorusGeometry(0.14, 0.008, 8, 32));
  balanceWheel.add(new THREE.Mesh(hairspringGeo, bluedSteelMat));
  movementGroup.add(balanceWheel);

  // Synthetic ruby jewels in brass chatons
  const jewelGeo = track(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 18));
  jewelGeo.rotateX(Math.PI / 2);
  const chatonGeo = track(new THREE.TorusGeometry(0.062, 0.014, 8, 20));
  const jewelCoords: Array<[number, number, number]> = [
    [-0.36, -0.42, 0.11],
    [0.02, 0.05, 0.1],
    [0.46, -0.22, 0.105],
    [-0.36, 0.34, 0.1],
    [0.32, 0.4, 0.095],
  ];
  for (const [jx, jy, jz] of jewelCoords) {
    const jewel = new THREE.Mesh(jewelGeo, rubyMat);
    jewel.position.set(jx, jy, jz);
    const chaton = new THREE.Mesh(chatonGeo, brassMat);
    chaton.position.set(jx, jy, jz + 0.008);
    movementGroup.add(jewel, chaton);
  }

  // Blued steel movement screws
  const screwGeo = track(new THREE.CylinderGeometry(0.038, 0.038, 0.03, 14));
  screwGeo.rotateX(Math.PI / 2);
  for (const [sx, sy] of [
    [-0.65, 0.12],
    [0.62, 0.25],
    [0.12, 0.68],
    [-0.1, -0.68],
  ]) {
    const screw = new THREE.Mesh(screwGeo, bluedSteelMat);
    screw.position.set(sx, sy, 0.095);
    movementGroup.add(screw);
  }
  tagZone(movementGroup, 'movement');

  // =========================================================================
  // LAYER 3: DIAL & HANDS
  // =========================================================================
  const dialGroup = new THREE.Group();
  const dialTex = track(createDialTexture(watchClass));
  const dialPlateMat = track(
    new THREE.MeshStandardMaterial({
      map: dialTex,
      metalness: 0.28,
      roughness: 0.42,
    }),
  );

  const dialPlateGeo = track(
    new THREE.CylinderGeometry(dialR, dialR, 0.045, 64),
  );
  dialPlateGeo.rotateX(Math.PI / 2);
  const dialEdgeMat = makeSteel(0.35, '#252830');
  dialGroup.add(new THREE.Mesh(dialPlateGeo, dialEdgeMat));

  // Planar front disc guarantees upright UVs (12 o'clock top, 3 o'clock right)
  const dialFaceGeo = track(new THREE.CircleGeometry(dialR, 64));
  const dialFace = new THREE.Mesh(dialFaceGeo, dialPlateMat);
  dialFace.position.z = 0.024;
  dialGroup.add(dialFace);

  // Applied 3D indices
  const indexMat = isDress ? makeBrass(0.18) : makeSteel(0.14, '#f2f0eb');
  const lumeMat = track(
    new THREE.MeshStandardMaterial({
      color: '#eae7d6',
      emissive: '#9dc6a8',
      emissiveIntensity: 0.25,
      roughness: 0.3,
    }),
  );

  const batonGeo = track(new THREE.BoxGeometry(0.045, 0.16, 0.03));
  const diverDotGeo = track(new THREE.CylinderGeometry(0.058, 0.058, 0.028, 20));
  diverDotGeo.rotateX(Math.PI / 2);

  for (let i = 0; i < 12; i++) {
    if (isDiver && i === 3) continue; // date window
    const angle = (i / 12) * Math.PI * 2;
    const r = dialR * 0.82;
    const x = Math.sin(angle) * r;
    const y = Math.cos(angle) * r;

    if (isDiver && i !== 0 && i !== 6 && i !== 9) {
      const dot = new THREE.Mesh(diverDotGeo, lumeMat);
      dot.position.set(x, y, 0.032);
      dialGroup.add(dot);
    } else {
      const idxMesh = new THREE.Mesh(batonGeo, isDiver ? lumeMat : indexMat);
      idxMesh.position.set(x, y, 0.032);
      idxMesh.rotation.z = -angle;
      if (i === 0) idxMesh.scale.set(1.4, 1.15, 1);
      dialGroup.add(idxMesh);
    }
  }

  // Hands (Hour, Minute, Seconds)
  const handMat = isDress ? makeBrass(0.15) : makeSteel(0.12, '#f4f5f7');
  const secondsMat = isChrono
    ? track(
        new THREE.MeshStandardMaterial({
          color: '#d4af6a',
          metalness: 0.85,
          roughness: 0.2,
        }),
      )
    : handMat;

  const hourHand = new THREE.Group();
  const hourBlade = new THREE.Mesh(
    track(new THREE.BoxGeometry(isDiver ? 0.085 : 0.06, dialR * 0.52, 0.022)),
    handMat,
  );
  hourBlade.position.y = dialR * 0.22;
  hourHand.add(hourBlade);
  hourHand.position.z = 0.055;
  hourHand.rotation.z = 0.92; // ~10:10 aesthetic angle
  dialGroup.add(hourHand);

  const minuteHand = new THREE.Group();
  const minBlade = new THREE.Mesh(
    track(new THREE.BoxGeometry(isDiver ? 0.068 : 0.048, dialR * 0.78, 0.02)),
    handMat,
  );
  minBlade.position.y = dialR * 0.34;
  minuteHand.add(minBlade);
  minuteHand.position.z = 0.082;
  minuteHand.rotation.z = -0.98;
  dialGroup.add(minuteHand);

  const secondsHand = new THREE.Group();
  const secBlade = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.018, dialR * 0.94, 0.015)),
    secondsMat,
  );
  secBlade.position.y = dialR * 0.3;
  secondsHand.add(secBlade);

  if (isChrono) {
    // Signature ruby tip on chronograph central seconds
    const rubyTip = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.042, 0.14, 0.018)),
      rubyMat,
    );
    rubyTip.position.y = dialR * 0.72;
    secondsHand.add(rubyTip);
  }

  const pinion = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.055, 0.055, 0.07, 20)).rotateX(
      Math.PI / 2,
    ),
    handMat,
  );
  pinion.position.z = 0.08;
  dialGroup.add(pinion);

  secondsHand.position.z = 0.105;
  dialGroup.add(secondsHand);
  tagZone(dialGroup, 'dial');

  // =========================================================================
  // LAYER 2: BEZEL & CROWN (+ Pushers on Chronograph / Crown Guards on Diver)
  // =========================================================================
  const bezelGroup = new THREE.Group();
  const bezelMetal = makeSteel(isDress ? 0.1 : 0.22, '#dde1e8');

  const bezelShape = new THREE.Shape();
  bezelShape.absarc(0, 0, caseR * 0.99, 0, Math.PI * 2, false);
  const bezelHole = new THREE.Path();
  bezelHole.absarc(0, 0, dialR - 0.01, 0, Math.PI * 2, true);
  bezelShape.holes.push(bezelHole);

  const bezelGeo = track(
    new THREE.ExtrudeGeometry(bezelShape, {
      depth: isDress ? 0.11 : 0.16,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.02,
      bevelSegments: 3,
      curveSegments: 64,
    }),
  );
  bezelGeo.center();
  bezelGroup.add(new THREE.Mesh(bezelGeo, bezelMetal));

  // Bezel insert ring (Diver / Chronograph)
  const bezelTex = createBezelTexture(watchClass);
  if (bezelTex) {
    track(bezelTex);
    const insertGeo = track(
      new THREE.RingGeometry(dialR + 0.01, caseR * 0.95, 64),
    );
    const insertMat = track(
      new THREE.MeshStandardMaterial({
        map: bezelTex,
        metalness: 0.4,
        roughness: 0.22,
      }),
    );
    const insertMesh = new THREE.Mesh(insertGeo, insertMat);
    insertMesh.position.z = 0.106;
    bezelGroup.add(insertMesh);
  }

  // Winding crown at 3 o'clock
  const crownGeo = track(
    new THREE.CylinderGeometry(
      isDiver ? 0.18 : 0.14,
      isDiver ? 0.18 : 0.14,
      0.24,
      24,
    ),
  );
  crownGeo.rotateZ(Math.PI / 2);
  const crown = new THREE.Mesh(crownGeo, bezelMetal);
  crown.position.set(caseR + 0.1, 0, -0.06);
  bezelGroup.add(crown);

  if (isDiver) {
    const guardGeo = track(new THREE.BoxGeometry(0.24, 0.16, 0.24));
    for (const dir of [1, -1]) {
      const guard = new THREE.Mesh(guardGeo, bezelMetal);
      guard.position.set(caseR + 0.01, dir * 0.26, -0.06);
      guard.rotation.z = dir * -0.25;
      bezelGroup.add(guard);
    }
  }

  if (isChrono) {
    const pusherGeo = track(new THREE.CylinderGeometry(0.11, 0.11, 0.26, 20));
    pusherGeo.rotateZ(Math.PI / 2);
    for (const deg of [30, -30]) {
      const rad = (deg * Math.PI) / 180;
      const pusher = new THREE.Mesh(pusherGeo, bezelMetal);
      pusher.position.set(
        Math.cos(rad) * (caseR + 0.1),
        Math.sin(rad) * (caseR + 0.1),
        -0.06,
      );
      pusher.rotation.z = rad;
      bezelGroup.add(pusher);
    }
  }
  tagZone(bezelGroup, 'bezel');

  // =========================================================================
  // LAYER 1: DOMED SAPPHIRE CRYSTAL
  // =========================================================================
  const crystalGroup = new THREE.Group();
  const domePoints: THREE.Vector2[] = [];
  const domeR = dialR + 0.01;
  const domeH = isDress ? 0.18 : 0.14;
  for (let i = 0; i <= 18; i++) {
    const t = i / 18;
    const r = domeR * Math.sin((t * Math.PI) / 2);
    const y = domeH * Math.cos((t * Math.PI) / 2);
    domePoints.push(new THREE.Vector2(r, y));
  }
  const crystalGeo = track(new THREE.LatheGeometry(domePoints, 56));
  crystalGeo.rotateX(Math.PI / 2);

  const crystalMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#dceeff',
      metalness: 0.02,
      roughness: 0.04,
      transparent: true,
      opacity: 0.28,
      reflectivity: 0.95,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const crystalMesh = new THREE.Mesh(crystalGeo, crystalMat);
  crystalGroup.add(crystalMesh);

  // Subtle AR rim ring so crystal stays clearly visible in Exploded View
  const gasketGeo = track(new THREE.TorusGeometry(domeR, 0.024, 12, 64));
  const gasketMat = track(
    new THREE.MeshStandardMaterial({
      color: '#7fb2e5',
      metalness: 0.5,
      roughness: 0.25,
      transparent: true,
      opacity: 0.65,
    }),
  );
  crystalGroup.add(new THREE.Mesh(gasketGeo, gasketMat));
  tagZone(crystalGroup, 'crystal');

  // =========================================================================
  // ASSEMBLE & DEFINE EXPLODED OFFSETS
  // =========================================================================
  const assembledZ: Record<ZoneId, number> = {
    case_bracelet: -0.1,
    movement: -0.06,
    dial: 0.08,
    bezel: 0.2,
    crystal: 0.28,
  };

  const explodedZ: Record<ZoneId, number> = {
    case_bracelet: -1.45,
    movement: -0.62,
    dial: 0.22,
    bezel: 0.98,
    crystal: 1.72,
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
